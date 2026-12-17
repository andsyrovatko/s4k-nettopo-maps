import React, { useState } from 'react';
import { NetworkMap } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';
import { X, FileJson, FileImage, FileText, Check } from 'lucide-react';
import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { generateOSMStitchedBase64, convertImgToBase64 } from './BackgroundModal';
import { computeRepeatLayout } from '../../utils/bgRepeatLayout';

interface DownloadMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  map: NetworkMap;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  scalableLayerRef: React.RefObject<HTMLDivElement | null>;
  cWidth: string;
  cHeight: string;
  effectiveBgColor: string;
  zoom: number;
  pan: { x: number; y: number };
}

export const DownloadMapModal: React.FC<DownloadMapModalProps> = ({
  isOpen,
  onClose,
  map,
  canvasRef,
  scalableLayerRef,
  cWidth,
  cHeight,
  effectiveBgColor,
  zoom,
  pan
}) => {
  const { user, language, token } = useAuth();
  const t = getTranslation(language);

  const [format, setFormat] = useState<'PNG' | 'JPG' | 'PDF' | 'JSON'>('PNG');
  const [visibleOnly, setVisibleOnly] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const isAdminOrSuperAdmin = 
    user?.role === 'SUPER_ADMIN' || 
    user?.role === 'ADMIN' || 
    user?.username === 'superadmin' || 
    user?.username === 'admin';

  const handleDownload = async () => {
    setIsDownloading(true);
    setErrorMsg('');
    let tempImg: HTMLElement | null = null;
    const targetElement = visibleOnly ? canvasRef.current : scalableLayerRef.current;

    try {
      if (format === 'JSON') {
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(map, null, 2));
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute("href", dataStr);
        downloadAnchor.setAttribute("download", `${map.name || 'map'}.json`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        onClose();
        return;
      }

      if (!targetElement) {
        throw new Error("Target element not found");
      }

      // Generate background snapshot dynamically on-the-fly if missing
      let currentSnapshot = map.leafletSnapshot || '';
      if (!currentSnapshot) {
        if (map.bgType === 'leaflet') {
          try {
            const lat = map.leafletCenter?.[0] || 48.4647;
            const lng = map.leafletCenter?.[1] || 35.0462;
            const osmZoom = map.leafletZoom || 14;
            const ar = map.bgAspectRatio || '16:9';

            const wVal = ar === '4:4' ? 2400 : ar === '4:3' ? 3200 : ar === '3:4' ? 2400 : ar === '16:9' ? 3200 : ar === '9:16' ? 1800 : 3200;
            const hVal = ar === '4:4' ? 2400 : ar === '4:3' ? 2400 : ar === '3:4' ? 3200 : ar === '16:9' ? 1800 : ar === '9:16' ? 3200 : 1800;

            const snapshotWidth = wVal;
            const snapshotHeight = hVal;

            let spanLon = 0.05;
            let spanLat = 0.025;

            if (map.leafletUseRadius) {
              const radH_m = (map.leafletRadiusH || 1000) * ((map.leafletUnitH || 'm') === 'km' ? 1000 : 1);
              const radV_m = (map.leafletRadiusV || 1000) * ((map.leafletUnitV || 'm') === 'km' ? 1000 : 1);
              spanLat = radV_m / 111320;
              const latRad = (lat * Math.PI) / 180;
              spanLon = radH_m / (111320 * Math.max(0.1, Math.cos(latRad)));
            } else {
              const zoomLevel = map.leafletZoom || 13;
              spanLon = (wVal * 360) / (512 * Math.pow(2, zoomLevel));
              const latRad = (lat * Math.PI) / 180;
              spanLat = (hVal * 360 * Math.max(0.1, Math.cos(latRad))) / (512 * Math.pow(2, zoomLevel));
            }

            currentSnapshot = await generateOSMStitchedBase64(
              Number(lat),
              Number(lng),
              Number(osmZoom),
              snapshotWidth,
              snapshotHeight,
              map.leafletUseRadius ? spanLon : undefined,
              map.leafletUseRadius ? spanLat : undefined,
              wVal,
              hVal,
              token || undefined
            );
          } catch (err) {
            console.error('Failed to dynamically stitch leaflet background for download:', err);
          }
        } else if (map.bgType === 'image' && map.bgImageUrl) {
          try {
            currentSnapshot = await convertImgToBase64(map.bgImageUrl);
          } catch (err) {
            console.error('Failed to dynamically convert background image to base64 for download:', err);
          }
        }
      }

      // Temporarily inject the base64 background to the DOM element directly as an img element so html-to-image can capture it flawlessly
      if (targetElement && (currentSnapshot || map.bgImageUrl)) {
        const src = currentSnapshot || map.bgImageUrl || '';
        const bgScaleFactor = (map.bgImageScale || 100) / 100;
        const repeatLayout =
          map.bgType === 'image' && !map.bgEnableCropAndZoom
            ? computeRepeatLayout(map.bgImageWidth || 3200, map.bgImageHeight || 1800, map.bgRepeat, bgScaleFactor)
            : null;

        if (repeatLayout && repeatLayout.isMultiTile) {
          const wrapper = document.createElement('div');
          wrapper.style.position = 'absolute';
          wrapper.style.left = `${(map.bgMarginLeft || 0) * bgScaleFactor}px`;
          wrapper.style.top = `${(map.bgMarginTop || 0) * bgScaleFactor}px`;
          wrapper.style.width = `${repeatLayout.totalWidth}px`;
          wrapper.style.height = `${repeatLayout.totalHeight}px`;
          wrapper.style.backgroundColor = repeatLayout.fillColor;
          wrapper.style.opacity = String((map.bgOpacity ?? 100) / 100);
          wrapper.style.zIndex = '0';
          wrapper.style.pointerEvents = 'none';

          for (const tile of repeatLayout.tiles) {
            const tileImg = document.createElement('img');
            tileImg.src = src;
            tileImg.style.position = 'absolute';
            tileImg.style.left = `${tile.x}px`;
            tileImg.style.top = `${tile.y}px`;
            tileImg.style.width = `${tile.width}px`;
            tileImg.style.height = `${tile.height}px`;
            tileImg.style.objectFit = 'contain';
            tileImg.style.pointerEvents = 'none';
            wrapper.appendChild(tileImg);
          }

          tempImg = wrapper;
          targetElement.insertBefore(wrapper, targetElement.firstChild);
        } else {
          const imgEl = document.createElement('img');
          imgEl.src = src;
          imgEl.style.position = 'absolute';
          imgEl.style.top = '0';
          imgEl.style.left = '0';
          imgEl.style.width = '100%';
          imgEl.style.height = '100%';
          if (map.bgType === 'leaflet') {
            imgEl.style.objectFit = 'fill';
          } else if (map.bgEnableCropAndZoom) {
            imgEl.style.objectFit = map.bgCropScale ? 'none' : 'cover';
            const cropX = map.bgCropPosition?.x ?? 50;
            const cropY = map.bgCropPosition?.y ?? 50;
            imgEl.style.objectPosition = `${cropX}% ${cropY}%`;
            if (map.bgCropScale && map.bgCropScale !== 100) {
              imgEl.style.transform = `scale(${map.bgCropScale / 100})`;
            }
          } else {
            const effectiveImgW = (map.bgImageWidth || 3200) * bgScaleFactor;
            const effectiveImgH = (map.bgImageHeight || 1800) * bgScaleFactor;
            imgEl.style.left = `${(map.bgMarginLeft || 0) * bgScaleFactor}px`;
            imgEl.style.top = `${(map.bgMarginTop || 0) * bgScaleFactor}px`;
            imgEl.style.width = `${effectiveImgW}px`;
            imgEl.style.height = `${effectiveImgH}px`;
            imgEl.style.objectFit = 'contain';
          }
          imgEl.style.opacity = String((map.bgOpacity ?? 100) / 100);
          imgEl.style.zIndex = '0';
          imgEl.style.pointerEvents = 'none';

          tempImg = imgEl;
          // Prepend it so it sits under everything
          targetElement.insertBefore(imgEl, targetElement.firstChild);
        }
      }

      const widthNum = parseInt(cWidth, 10) || 3200;
      const heightNum = parseInt(cHeight, 10) || 1800;

      const options: any = {
        cacheBust: true,
        backgroundColor: effectiveBgColor || (format === 'JPG' ? '#f8fafc' : undefined),
      };

      if (!visibleOnly) {
        options.style = {
          transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
          transformOrigin: 'top left',
          width: `${widthNum}px`,
          height: `${heightNum}px`,
          backgroundColor: effectiveBgColor,
        };
        options.width = widthNum;
        options.height = heightNum;
      }

      let dataUrl = '';
      if (format === 'PNG') {
        dataUrl = await toPng(targetElement, options);
      } else {
        dataUrl = await toJpeg(targetElement, { ...options, quality: 0.95 });
      }

      if (format === 'PDF') {
        const docW = visibleOnly ? targetElement.clientWidth : widthNum;
        const docH = visibleOnly ? targetElement.clientHeight : heightNum;
        
        const pdf = new jsPDF({
          orientation: docW > docH ? 'landscape' : 'portrait',
          unit: 'px',
          format: [docW, docH]
        });
        
        pdf.addImage(dataUrl, 'PNG', 0, 0, docW, docH);
        pdf.save(`${map.name || 'map'}.pdf`);
      } else {
        const link = document.createElement('a');
        link.download = `${map.name || 'map'}.${format.toLowerCase()}`;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      onClose();
    } catch (err: any) {
      console.error(err);
      setErrorMsg(
        language === 'UA'
          ? 'Помилка при скачуванні карти. Спробуйте ще раз.'
          : language === 'RU'
          ? 'Ошибка при скачивании карты. Попробуйте еще раз.'
          : 'Error downloading map. Please try again.'
      );
    } finally {
      // Restore the original background state of the DOM element
      if (tempImg && tempImg.parentNode) {
        tempImg.parentNode.removeChild(tempImg);
      }
      setIsDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-2 sm:p-4 overflow-y-auto animate-fade-in select-text">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden my-auto shrink-0 transform transition-all select-text">
        
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-3.5 sm:py-4 shrink-0">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5 min-w-0 truncate">
            {t.downloadMap || 'Скачати карту'}
          </h3>
          <button
            onClick={onClose}
            className="shrink-0 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3.5 sm:p-5 space-y-5 overflow-y-auto overscroll-contain flex-1 min-h-0 scrollbar-thin">
          {errorMsg && (
            <div className="bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs px-3 py-2 rounded-lg font-medium">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
              {t.downloadFormat || 'Оберіть формат для скачування'}
            </span>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              {/* PNG */}
              <button
                onClick={() => setFormat('PNG')}
                className={`flex items-center gap-2.5 p-3 rounded-lg border text-left cursor-pointer transition-all ${
                  format === 'PNG'
                    ? 'border-indigo-600 bg-indigo-500/5 dark:bg-indigo-600/10 text-indigo-700 dark:text-indigo-400'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                }`}
              >
                <FileImage className="w-5 h-5 shrink-0 text-indigo-500" />
                <div>
                  <div className="text-xs font-bold">PNG</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500">Lossless Image</div>
                </div>
              </button>

              {/* JPG */}
              <button
                onClick={() => setFormat('JPG')}
                className={`flex items-center gap-2.5 p-3 rounded-lg border text-left cursor-pointer transition-all ${
                  format === 'JPG'
                    ? 'border-indigo-600 bg-indigo-500/5 dark:bg-indigo-600/10 text-indigo-700 dark:text-indigo-400'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                }`}
              >
                <FileImage className="w-5 h-5 shrink-0 text-amber-500" />
                <div>
                  <div className="text-xs font-bold">JPG</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500">Compressed Image</div>
                </div>
              </button>

              {/* PDF */}
              <button
                onClick={() => setFormat('PDF')}
                className={`flex items-center gap-2.5 p-3 rounded-lg border text-left cursor-pointer transition-all ${
                  format === 'PDF'
                    ? 'border-indigo-600 bg-indigo-500/5 dark:bg-indigo-600/10 text-indigo-700 dark:text-indigo-400'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                }`}
              >
                <FileText className="w-5 h-5 shrink-0 text-rose-500" />
                <div>
                  <div className="text-xs font-bold">PDF</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500">Document Format</div>
                </div>
              </button>

              {/* JSON - restricted to admin */}
              <button
                onClick={() => {
                  if (isAdminOrSuperAdmin) setFormat('JSON');
                }}
                disabled={!isAdminOrSuperAdmin}
                className={`flex items-center gap-2.5 p-3 rounded-lg border text-left transition-all ${
                  !isAdminOrSuperAdmin
                    ? 'opacity-40 border-slate-100 dark:border-slate-900 cursor-not-allowed bg-slate-50 dark:bg-slate-900/20 text-slate-400'
                    : format === 'JSON'
                    ? 'border-indigo-600 bg-indigo-500/5 dark:bg-indigo-600/10 text-indigo-700 dark:text-indigo-400 cursor-pointer'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300 cursor-pointer'
                }`}
              >
                <FileJson className="w-5 h-5 shrink-0 text-emerald-500" />
                <div>
                  <div className="text-xs font-bold">JSON Backup</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500">
                    {!isAdminOrSuperAdmin ? 'Admin Only' : 'Map Transfer'}
                  </div>
                </div>
              </button>
            </div>

            {format === 'JSON' && (
              <p className="text-[10px] text-slate-400 dark:text-slate-500 italic mt-1 leading-normal">
                {t.downloadFormatHint}
              </p>
            )}
          </div>

          {/* Checkbox: Download visible area only */}
          {format !== 'JSON' && (
            <div className="flex items-start gap-2.5 p-3 bg-slate-50 dark:bg-slate-800/30 rounded-lg border border-slate-100 dark:border-slate-800">
              <input
                type="checkbox"
                id="visibleAreaOnly"
                checked={visibleOnly}
                onChange={(e) => setVisibleOnly(e.target.checked)}
                className="w-4 h-4 text-indigo-600 focus:ring-indigo-500 border-slate-300 rounded cursor-pointer mt-0.5"
              />
              <label htmlFor="visibleAreaOnly" className="text-xs text-slate-700 dark:text-slate-300 select-text cursor-pointer font-medium leading-relaxed">
                {t.visibleAreaOnly || 'Скачати лише видиму область (актуально для JPG/PNG)'}
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-end gap-3 px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer transition-all"
            disabled={isDownloading}
          >
            {t.downloadCancel || 'Скасувати'}
          </button>
          
          <button
            type="button"
            onClick={handleDownload}
            disabled={isDownloading}
            className="flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800 text-white rounded-lg shadow-lg shadow-emerald-500/25 cursor-pointer transition-all"
          >
            {isDownloading ? (
              <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : null}
            <span>
              {isDownloading 
                ? (language === 'UA' ? 'Скачування...' : language === 'RU' ? 'Скачивание...' : 'Downloading...') 
                : (t.downloadButton || 'Скачати')}
            </span>
          </button>
        </div>

      </div>
    </div>
  );
};
