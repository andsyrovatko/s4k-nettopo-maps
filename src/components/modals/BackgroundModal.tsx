import React, { useState, useEffect, useMemo } from 'react';
import { NetworkMap, MapBackgroundRepeatConfig, BottomRowAlign } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import {
  DEFAULT_BG_REPEAT,
  normalizeBgRepeat,
  computeRepeatLayout,
  detectImageCornerColor,
} from '../../utils/bgRepeatLayout';
import {
  X, Image as ImageIcon, Map as MapIcon, Palette, Upload, Crop, ZoomIn, Move, SunMoon,
  LayoutGrid, ChevronDown, ChevronRight, RotateCcw
} from 'lucide-react';

interface BackgroundModalProps {
  isOpen: boolean;
  onClose: () => void;
  map: NetworkMap;
  onSave: (bgData: {
    bgType: 'auto' | 'color' | 'image' | 'leaflet';
    bgColor?: string;
    bgImageUrl?: string;
    bgAspectRatio?: string;
    bgCropScale?: number;
    bgCropPosition?: { x: number; y: number };
    bgEnableCropAndZoom?: boolean;
    bgImageWidth?: number;
    bgImageHeight?: number;
    bgMarginLeft?: number;
    bgMarginRight?: number;
    bgMarginTop?: number;
    bgMarginBottom?: number;
    bgMarginColorType?: 'theme' | 'custom';
    bgMarginColor?: string;
    leafletCenter?: [number, number];
    leafletZoom?: number;
    leafletUseRadius?: boolean;
    leafletRadiusH?: number;
    leafletUnitH?: 'm' | 'km';
    leafletRadiusV?: number;
    leafletUnitV?: 'm' | 'km';
    leafletSnapshot?: string;
    bgImageScale?: number;
    bgOpacity?: number;
    bgDimming?: number;
    bgRepeat?: MapBackgroundRepeatConfig;
  }) => void;
}

const ASPECT_RATIOS = [
  { id: '4:4', label: '4:4 (1:1 Квадрат)', aspectClass: 'aspect-square' },
  { id: '4:3', label: '4:3 (Стандарт)', aspectClass: 'aspect-[4/3]' },
  { id: '3:4', label: '3:4 (Вертикальний 4:3)', aspectClass: 'aspect-[3/4]' },
  { id: '16:9', label: '16:9 (Широкоформатний)', aspectClass: 'aspect-[16/9]' },
  { id: '9:16', label: '9:16 (Портретний 16:9)', aspectClass: 'aspect-[9/16]' },
  { id: 'auto', label: 'Авто / Вільний', aspectClass: 'aspect-video' }
];

export function lon2tile(lon: number, zoom: number): number {
  return (lon + 180) / 360 * Math.pow(2, zoom);
}

export function lat2tile(lat: number, zoom: number): number {
  return (
    (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * Math.pow(2, zoom)
  );
}

export async function convertImgToBase64(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        } catch (e) {
          reject(e);
        }
      } else {
        reject(new Error('Canvas context failed'));
      }
    };
    img.onerror = (e) => reject(e);
  });
}

export async function generateOSMStitchedBase64(
  lat: number,
  lng: number,
  zoom: number,
  width: number,
  height: number,
  spanLon?: number,
  spanLat?: number,
  canvasWidth?: number,
  canvasHeight?: number,
  token?: string
): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Network is offline');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not get canvas context');

  // Fill white background initially
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  let startTileXFractional: number;
  let endTileXFractional: number;
  let startTileYFractional: number;
  let endTileYFractional: number;

  if (spanLon !== undefined && spanLat !== undefined) {
    const minLon = lng - spanLon;
    const maxLon = lng + spanLon;
    const minLat = lat - spanLat;
    const maxLat = lat + spanLat;

    startTileXFractional = lon2tile(minLon, zoom);
    endTileXFractional = lon2tile(maxLon, zoom);
    startTileYFractional = lat2tile(maxLat, zoom); // Note: Higher latitude has lower tile Y
    endTileYFractional = lat2tile(minLat, zoom);   // Note: Lower latitude has higher tile Y
  } else {
    const centerTileX = lon2tile(lng, zoom);
    const centerTileY = lat2tile(lat, zoom);
    const cWidthVal = canvasWidth || 3200;
    const cHeightVal = canvasHeight || 1800;

    startTileXFractional = centerTileX - (cWidthVal / 2) / 256;
    endTileXFractional = centerTileX + (cWidthVal / 2) / 256;
    startTileYFractional = centerTileY - (cHeightVal / 2) / 256;
    endTileYFractional = centerTileY + (cHeightVal / 2) / 256;
  }

  const minTileX = Math.floor(startTileXFractional);
  const maxTileX = Math.ceil(endTileXFractional);
  const minTileY = Math.floor(startTileYFractional);
  const maxTileY = Math.ceil(endTileYFractional);

  const tilePromises: Promise<void>[] = [];

  const xRange = endTileXFractional - startTileXFractional;
  const yRange = endTileYFractional - startTileYFractional;

  for (let tx = minTileX; tx <= maxTileX; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      const maxTiles = Math.pow(2, zoom);
      const wrappedX = (tx % maxTiles + maxTiles) % maxTiles;
      if (ty < 0 || ty >= maxTiles) continue;

      const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
      const tileUrl = `/api/tile-proxy?z=${zoom}&x=${wrappedX}&y=${ty}${tokenParam}`;
      
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = tileUrl;

      const promise = new Promise<void>((resolve, reject) => {
        img.onload = () => {
          const posX = ((tx - startTileXFractional) / xRange) * width;
          const posY = ((ty - startTileYFractional) / yRange) * height;
          const tileW = (1 / xRange) * width;
          const tileH = (1 / yRange) * height;

          ctx.drawImage(img, posX, posY, tileW + 0.5, tileH + 0.5);
          resolve();
        };
        img.onerror = () => {
          reject(new Error(`Failed to load tile at ${wrappedX}, ${ty}`));
        };
      });
      tilePromises.push(promise);
    }
  }

  await Promise.all(tilePromises);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export const BackgroundModal: React.FC<BackgroundModalProps> = ({ isOpen, onClose, map, onSave }) => {
  const { language, token, theme } = useAuth();
  const t = getTranslation(language);

  const [submitting, setSubmitting] = useState(false);
  const [bgType, setBgType] = useState<'auto' | 'color' | 'image' | 'leaflet'>(map.bgType || 'auto');
  const [bgColor, setBgColor] = useState(map.bgColor || '#18181b');
  const [bgImageUrl, setBgImageUrl] = useState(map.bgImageUrl || '');
  const [aspectRatio, setAspectRatio] = useState<string>(map.bgAspectRatio || '16:9');
  const [cropScale, setCropScale] = useState<number>(map.bgCropScale || 100);
  const [cropPosX, setCropPosX] = useState<number>(map.bgCropPosition?.x ?? 50);
  const [cropPosY, setCropPosY] = useState<number>(map.bgCropPosition?.y ?? 50);
  const [bgEnableCropAndZoom, setBgEnableCropAndZoom] = useState<boolean>(map.bgEnableCropAndZoom ?? false);
  const [bgImageWidth, setBgImageWidth] = useState<number>(map.bgImageWidth || 3200);
  const [bgImageHeight, setBgImageHeight] = useState<number>(map.bgImageHeight || 1800);
  const [bgMarginLeft, setBgMarginLeft] = useState<number>(map.bgMarginLeft || 0);
  const [bgMarginRight, setBgMarginRight] = useState<number>(map.bgMarginRight || 0);
  const [bgMarginTop, setBgMarginTop] = useState<number>(map.bgMarginTop || 0);
  const [bgMarginBottom, setBgMarginBottom] = useState<number>(map.bgMarginBottom || 0);
  const [bgMarginColorType, setBgMarginColorType] = useState<'theme' | 'custom'>(map.bgMarginColorType || 'theme');
  const [bgMarginColor, setBgMarginColor] = useState<string>(map.bgMarginColor || '#1e293b');
  const [bgImageScale, setBgImageScale] = useState<number>(map.bgImageScale || 100);
  const [bgOpacity, setBgOpacity] = useState<number>(map.bgOpacity ?? 100);
  const [bgDimming, setBgDimming] = useState<number>(map.bgDimming ?? 0);

  const [uploading, setUploading] = useState(false);
  const [lat, setLat] = useState<number>(map.leafletCenter?.[0] || 48.4647);
  const [lng, setLng] = useState<number>(map.leafletCenter?.[1] || 35.0462);
  const [zoom, setZoom] = useState<number>(map.leafletZoom || 14);

  const [useAutoRadius, setUseAutoRadius] = useState<boolean>(!(map.leafletUseRadius || false));
  const [radiusH, setRadiusH] = useState<number>(map.leafletRadiusH || 1000);
  const [unitH, setUnitH] = useState<'m' | 'km'>(map.leafletUnitH || 'm');
  const [radiusV, setRadiusV] = useState<number>(map.leafletRadiusV || 1000);
  const [unitV, setUnitV] = useState<'m' | 'km'>(map.leafletUnitV || 'm');

  // Tile / Floor Repeater state
  const initRepeat = normalizeBgRepeat(map.bgRepeat);
  const [repeatRight, setRepeatRight] = useState<number>(initRepeat.repeatRight);
  const [gapX, setGapX] = useState<number>(initRepeat.gapX);
  const [repeatDown, setRepeatDown] = useState<number>(initRepeat.repeatDown);
  const [bottomRowCount, setBottomRowCount] = useState<number>(initRepeat.bottomRowCount);
  const [bottomRowAlign, setBottomRowAlign] = useState<BottomRowAlign>(initRepeat.bottomRowAlign);
  const [bottomRowOffsetX, setBottomRowOffsetX] = useState<number>(initRepeat.bottomRowOffsetX);
  const [gapY, setGapY] = useState<number>(initRepeat.gapY);
  const [fillMode, setFillMode] = useState<'auto' | 'custom'>(initRepeat.fillMode);
  const [fillColor, setFillColor] = useState<string>(initRepeat.fillColor);
  const [detectedAutoFillColor, setDetectedAutoFillColor] = useState<string | null>(null);
  const [detectingFillColor, setDetectingFillColor] = useState<boolean>(false);
  const [isRepeatSectionOpen, setIsRepeatSectionOpen] = useState<boolean>(
    initRepeat.repeatRight > 0 || initRepeat.repeatDown > 0
  );

  useEffect(() => {
    if (map) {
      setBgType(map.bgType || 'auto');
      setBgColor(map.bgColor || '#18181b');
      setBgImageUrl(map.bgImageUrl || '');
      setAspectRatio(map.bgAspectRatio || '16:9');
      setCropScale(map.bgCropScale || 100);
      setCropPosX(map.bgCropPosition?.x ?? 50);
      setCropPosY(map.bgCropPosition?.y ?? 50);
      setBgEnableCropAndZoom(map.bgEnableCropAndZoom ?? false);
      setBgImageWidth(map.bgImageWidth || 3200);
      setBgImageHeight(map.bgImageHeight || 1800);
      setBgMarginLeft(map.bgMarginLeft || 0);
      setBgMarginRight(map.bgMarginRight || 0);
      setBgMarginTop(map.bgMarginTop || 0);
      setBgMarginBottom(map.bgMarginBottom || 0);
      setBgMarginColorType(map.bgMarginColorType || 'theme');
      setBgMarginColor(map.bgMarginColor || '#1e293b');
      setBgImageScale(map.bgImageScale || 100);
      setBgOpacity(map.bgOpacity ?? 100);
      setBgDimming(map.bgDimming ?? 0);
      setLat(map.leafletCenter?.[0] || 48.4647);
      setLng(map.leafletCenter?.[1] || 35.0462);
      setZoom(map.leafletZoom || 14);
      setUseAutoRadius(!(map.leafletUseRadius || false));
      setRadiusH(map.leafletRadiusH || 1000);
      setUnitH(map.leafletUnitH || 'm');
      setRadiusV(map.leafletRadiusV || 1000);
      setUnitV(map.leafletUnitV || 'm');

      const normRepeat = normalizeBgRepeat(map.bgRepeat);
      setRepeatRight(normRepeat.repeatRight);
      setGapX(normRepeat.gapX);
      setRepeatDown(normRepeat.repeatDown);
      setBottomRowCount(normRepeat.bottomRowCount);
      setBottomRowAlign(normRepeat.bottomRowAlign);
      setBottomRowOffsetX(normRepeat.bottomRowOffsetX);
      setGapY(normRepeat.gapY);
      setFillMode(normRepeat.fillMode);
      setFillColor(normRepeat.fillColor);
      setIsRepeatSectionOpen(normRepeat.repeatRight > 0 || normRepeat.repeatDown > 0);

      // Probe natural size if image is present
      const probeUrl = map.bgImageUrl || (map.bgType === 'image' ? map.leafletSnapshot : '');
      if (probeUrl) {
        const probeImg = new Image();
        probeImg.src = probeUrl;
        probeImg.onload = () => {
          if (probeImg.naturalWidth && probeImg.naturalHeight) {
            setBgImageWidth(probeImg.naturalWidth);
            setBgImageHeight(probeImg.naturalHeight);
          }
        };
      }
    }
  }, [map, isOpen]);

  // When user enters a new bgImageUrl, auto-detect its dimensions
  useEffect(() => {
    if (!bgImageUrl) return;
    const probeImg = new Image();
    probeImg.src = bgImageUrl;
    probeImg.onload = () => {
      if (probeImg.naturalWidth && probeImg.naturalHeight) {
        setBgImageWidth(probeImg.naturalWidth);
        setBgImageHeight(probeImg.naturalHeight);
      }
    };
  }, [bgImageUrl]);

  // Sample corner pixels when image loads or auto fill mode is selected
  useEffect(() => {
    if (!isOpen || bgType !== 'image') return;
    const targetUrl = bgImageUrl || map.leafletSnapshot || '';
    if (!targetUrl) {
      setDetectedAutoFillColor(null);
      return;
    }

    let cancelled = false;
    setDetectingFillColor(true);
    detectImageCornerColor(targetUrl)
      .then((detected) => {
        if (cancelled) return;
        setDetectedAutoFillColor(detected);
        if (fillMode === 'auto' && detected) {
          setFillColor(detected);
        }
      })
      .finally(() => {
        if (!cancelled) setDetectingFillColor(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, bgType, bgImageUrl, map.leafletSnapshot, fillMode]);

  const currentBgRepeat = useMemo(
    () =>
      normalizeBgRepeat({
        repeatRight,
        gapX,
        repeatDown,
        bottomRowCount,
        bottomRowAlign,
        bottomRowOffsetX,
        gapY,
        fillMode,
        fillColor,
      }),
    [repeatRight, gapX, repeatDown, bottomRowCount, bottomRowAlign, bottomRowOffsetX, gapY, fillMode, fillColor]
  );

  const repeatLayout = useMemo(
    () => computeRepeatLayout(bgImageWidth || 3200, bgImageHeight || 1800, currentBgRepeat, 1),
    [bgImageWidth, bgImageHeight, currentBgRepeat]
  );

  if (!isOpen) return null;

  const handleRepeatRightChange = (rawVal: number) => {
    const nextRight = Math.min(10, Math.max(0, Math.round(Number.isFinite(rawVal) ? rawVal : 0)));
    const oldMax = 1 + repeatRight;
    const newMax = 1 + nextRight;
    if (nextRight > 0 && bgEnableCropAndZoom) {
      setBgEnableCropAndZoom(false);
    }
    setRepeatRight(nextRight);
    setBottomRowCount((prev) => (prev === oldMax ? newMax : Math.min(newMax, Math.max(1, prev))));
  };

  const handleRepeatDownChange = (rawVal: number) => {
    const nextDown = Math.min(5, Math.max(0, Math.round(Number.isFinite(rawVal) ? rawVal : 0)));
    if (nextDown > 0 && bgEnableCropAndZoom) {
      setBgEnableCropAndZoom(false);
    }
    setRepeatDown(nextDown);
    setBottomRowCount((prev) => Math.min(1 + repeatRight, Math.max(1, prev)));
  };

  const handleSelectAutoFill = async () => {
    setFillMode('auto');
    if (detectedAutoFillColor) {
      setFillColor(detectedAutoFillColor);
      return;
    }
    const targetUrl = bgImageUrl || map.leafletSnapshot || '';
    if (!targetUrl) return;
    setDetectingFillColor(true);
    const detected = await detectImageCornerColor(targetUrl);
    setDetectingFillColor(false);
    if (detected) {
      setDetectedAutoFillColor(detected);
      setFillColor(detected);
    }
  };

  const handleResetRepeat = () => {
    setRepeatRight(DEFAULT_BG_REPEAT.repeatRight);
    setGapX(DEFAULT_BG_REPEAT.gapX);
    setRepeatDown(DEFAULT_BG_REPEAT.repeatDown);
    setBottomRowCount(DEFAULT_BG_REPEAT.bottomRowCount);
    setBottomRowAlign(DEFAULT_BG_REPEAT.bottomRowAlign);
    setBottomRowOffsetX(DEFAULT_BG_REPEAT.bottomRowOffsetX);
    setGapY(DEFAULT_BG_REPEAT.gapY);
    setFillMode('auto');
    setFillColor(detectedAutoFillColor || DEFAULT_BG_REPEAT.fillColor);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    const formData = new FormData();
    formData.append('image', file);

    try {
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(translateApiError(errData, t));
      }
      const data = await res.json();
      setBgImageUrl(data.url);
      
      // Auto-detect image natural size
      const img = new Image();
      img.src = data.url;
      img.onload = () => {
        setBgImageWidth(img.naturalWidth || img.width);
        setBgImageHeight(img.naturalHeight || img.height);
      };
    } catch (err: any) {
      alert(err?.message || t.failedToUploadImage || 'Не вдалося завантажити зображення');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);

    let finalSnapshot = map.leafletSnapshot || '';

    if (bgType === 'leaflet') {
      try {
        const wVal = aspectRatio === '4:4' ? 2400 : aspectRatio === '4:3' ? 3200 : aspectRatio === '3:4' ? 2400 : aspectRatio === '16:9' ? 3200 : aspectRatio === '9:16' ? 1800 : 3200;
        const hVal = aspectRatio === '4:4' ? 2400 : aspectRatio === '4:3' ? 2400 : aspectRatio === '3:4' ? 3200 : aspectRatio === '16:9' ? 1800 : aspectRatio === '9:16' ? 3200 : 1800;

        const snapshotWidth = wVal;
        const snapshotHeight = hVal;

        let spanLon = 0.05;
        let spanLat = 0.025;

        if (!useAutoRadius) {
          const radH_m = radiusH * (unitH === 'km' ? 1000 : 1);
          const radV_m = radiusV * (unitV === 'km' ? 1000 : 1);
          spanLat = radV_m / 111320;
          const latRad = (Number(lat) * Math.PI) / 180;
          spanLon = radH_m / (111320 * Math.max(0.1, Math.cos(latRad)));
        } else {
          const zoomLevel = Number(zoom) || 13;
          spanLon = (wVal * 360) / (512 * Math.pow(2, zoomLevel));
          const latRad = (Number(lat) * Math.PI) / 180;
          spanLat = (hVal * 360 * Math.max(0.1, Math.cos(latRad))) / (512 * Math.pow(2, zoomLevel));
        }

        finalSnapshot = await generateOSMStitchedBase64(
          Number(lat),
          Number(lng),
          Number(zoom),
          snapshotWidth,
          snapshotHeight,
          !useAutoRadius ? spanLon : undefined,
          !useAutoRadius ? spanLat : undefined,
          wVal,
          hVal,
          token || undefined
        );
      } catch (err) {
        console.error('Failed to generate leaflet snapshot:', err);
      }
    } else if (bgType === 'image' && bgImageUrl) {
      try {
        finalSnapshot = await convertImgToBase64(bgImageUrl);
      } catch (err) {
        console.error('Failed to create local snapshot of background image:', err);
      }
    } else {
      // Clear the temporary static fragment when the background type is changed
      finalSnapshot = '';
    }

    const bgRepeatPayload = currentBgRepeat;

    let savedSnapshotUrl = finalSnapshot;
    // Upload base64 image data to server endpoint to save as binary static file
    if (finalSnapshot && finalSnapshot.startsWith('data:image')) {
      try {
        const uploadRes = await fetch(`/api/maps/${map.id}/background`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            base64Data: finalSnapshot,
            ...(bgType === 'image' ? { bgRepeat: bgRepeatPayload } : {}),
          })
        });
        if (uploadRes.ok) {
          const uploadData = await uploadRes.json();
          if (uploadData.url) {
            savedSnapshotUrl = uploadData.url;
          }
        }
      } catch (uploadErr) {
        console.error('Failed to upload background snapshot to server, using base64:', uploadErr);
      }
    }

    onSave({
      bgType,
      bgColor,
      bgImageUrl,
      bgAspectRatio: aspectRatio,
      bgCropScale: cropScale,
      bgCropPosition: { x: cropPosX, y: cropPosY },
      bgEnableCropAndZoom,
      bgImageWidth,
      bgImageHeight,
      bgMarginLeft,
      bgMarginRight,
      bgMarginTop,
      bgMarginBottom,
      bgMarginColorType,
      bgMarginColor,
      leafletCenter: [Number(lat), Number(lng)],
      leafletZoom: Number(zoom),
      leafletUseRadius: !useAutoRadius,
      leafletRadiusH: Number(radiusH),
      leafletUnitH: unitH,
      leafletRadiusV: Number(radiusV),
      leafletUnitV: unitV,
      leafletSnapshot: savedSnapshotUrl,
      bgImageScale: Number(bgImageScale),
      bgOpacity: Number(bgOpacity),
      bgDimming: Number(bgDimming),
      ...(bgType === 'image' ? { bgRepeat: bgRepeatPayload } : {}),
    });
    setSubmitting(false);
    onClose();
  };

  const aspectRatios = [
    { id: '4:4', label: t.aspectRatio4_4 || '4:4 (1:1 Квадрат)', aspectClass: 'aspect-square' },
    { id: '4:3', label: t.aspectRatio4_3 || '4:3 (Стандарт)', aspectClass: 'aspect-[4/3]' },
    { id: '3:4', label: t.aspectRatio3_4 || '3:4 (Вертикальний 4:3)', aspectClass: 'aspect-[3/4]' },
    { id: '16:9', label: t.aspectRatio16_9 || '16:9 (Широкоформатний)', aspectClass: 'aspect-[16/9]' },
    { id: '9:16', label: t.aspectRatio9_16 || '9:16 (Портретний 16:9)', aspectClass: 'aspect-[9/16]' },
    { id: 'auto', label: t.aspectRatioAuto || 'Авто / Вільний', aspectClass: 'aspect-video' }
  ];

  const selectedAspect = aspectRatios.find(a => a.id === aspectRatio) || aspectRatios[3];

  const renderAdjustmentSliders = () => (
    <div className="pt-3.5 border-t border-slate-200 dark:border-slate-800 space-y-4">
      {/* Background Image Scale Slider */}
      <div className="space-y-2">
        <div className="flex justify-between items-center text-xs font-semibold text-indigo-500 dark:text-indigo-400">
          <span className="flex items-center gap-1.5"><ZoomIn className="w-4 h-4" /> {t.backgroundScaleLabel || 'Масштаб фону зображення'}</span>
          <span className="font-mono">{bgImageScale}%</span>
        </div>
        <input
          type="range"
          min="10"
          max="500"
          step="5"
          value={bgImageScale}
          onChange={(e) => setBgImageScale(Number(e.target.value))}
          className="w-full accent-indigo-500 cursor-pointer"
        />
        <div className="flex justify-between text-[10px] text-slate-400">
          <span>{t.scale10 || '10% (Зменшити)'}</span>
          <span>{t.scale100 || '100% (Оригінал)'}</span>
          <span>{t.scale500 || '500% (Збільшити)'}</span>
        </div>
      </div>

      {/* Background Opacity Slider */}
      <div className="space-y-2">
        <div className="flex justify-between items-center text-xs font-semibold text-indigo-500 dark:text-indigo-400">
          <span className="flex items-center gap-1.5"><SunMoon className="w-4 h-4" /> {t.backgroundOpacityLabel || 'Прозорість фону (Opacity)'}</span>
          <span className="font-mono">{bgOpacity}%</span>
        </div>
        <input
          type="range"
          min="10"
          max="100"
          step="5"
          value={bgOpacity}
          onChange={(e) => setBgOpacity(Number(e.target.value))}
          className="w-full accent-indigo-500 cursor-pointer"
        />
        <div className="flex justify-between text-[10px] text-slate-400">
          <span>10%</span>
          <span>50%</span>
          <span>{t.opacity100 || t.scale100 || '100% (Оригінал)'}</span>
        </div>
      </div>

      {/* Background Dimming Slider (located AFTER Opacity Slider) */}
      <div className="space-y-2">
        <div className="flex justify-between items-center text-xs font-semibold text-indigo-500 dark:text-indigo-400">
          <span className="flex items-center gap-1.5"><SunMoon className="w-4 h-4" /> {t.backgroundDimmingLabel || 'Затемнення фону (Dimming)'}</span>
          <span className="font-mono">{bgDimming}%</span>
        </div>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          value={bgDimming}
          onChange={(e) => setBgDimming(Number(e.target.value))}
          className="w-full accent-indigo-500 cursor-pointer"
        />
        <div className="flex justify-between text-[10px] text-slate-400">
          <span>{t.dimmingNone || '0% (Без затемнення)'}</span>
          <span>50%</span>
          <span>{t.dimmingFull || '100% (Повне затемнення)'}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/30 dark:bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto select-text">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden my-auto shrink-0 max-h-[92dvh] flex flex-col text-slate-800 dark:text-slate-100">
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 min-w-0">
            <ImageIcon className="w-5 h-5 shrink-0" />
            <span className="truncate">{t.mapBackground || 'Фон карти'}</span>
          </div>
          <button onClick={onClose} className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-3.5 sm:p-6 space-y-5 overflow-y-auto overscroll-contain flex-1 min-h-0 custom-scrollbar">
          {/* Type Switcher */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => setBgType('auto')}
              className={`p-3 rounded-lg border text-left flex flex-col items-center gap-2 transition-all cursor-pointer ${
                bgType === 'auto'
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <SunMoon className="w-5 h-5" />
              <span className="text-xs font-semibold text-center">{t.autoBackground || 'Автофон'}</span>
            </button>

            <button
              type="button"
              onClick={() => setBgType('color')}
              className={`p-3 rounded-lg border text-left flex flex-col items-center gap-2 transition-all cursor-pointer ${
                bgType === 'color'
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <Palette className="w-5 h-5" />
              <span className="text-xs font-medium text-center">{t.noneColor || 'Колір'}</span>
            </button>

            <button
              type="button"
              onClick={() => setBgType('image')}
              className={`p-3 rounded-lg border text-left flex flex-col items-center gap-2 transition-all cursor-pointer ${
                bgType === 'image'
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <ImageIcon className="w-5 h-5" />
              <span className="text-xs font-medium text-center">{t.staticImage || 'Зображення'}</span>
            </button>

            <button
              type="button"
              onClick={() => setBgType('leaflet')}
              className={`p-3 rounded-lg border text-left flex flex-col items-center gap-2 transition-all cursor-pointer ${
                bgType === 'leaflet'
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <MapIcon className="w-5 h-5" />
              <span className="text-xs font-medium text-center">{t.leafletMap || 'Leaflet'}</span>
            </button>
          </div>

          {/* Auto Background Explanation Banner */}
          {bgType === 'auto' && (
            <div className="p-3.5 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 rounded-xl space-y-1.5 text-xs">
              <div className="font-semibold text-indigo-700 dark:text-indigo-300 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <SunMoon className="w-4 h-4 text-indigo-500" />
                  <span>{t.autoBackground || 'Автоматичний фон за темою'}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-300 uppercase">
                  Default
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed">
                {t.autoBgDescription || 'Фон автоматично адаптується: темний (#0f172a) при темній темі, світлий (#f8fafc) при світлій темі.'}
              </p>
            </div>
          )}

          {/* Aspect Ratio Selector */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2 flex items-center gap-1.5">
              <Crop className="w-4 h-4 text-indigo-500" />
              <span>{t.aspectRatioLabel || 'Співвідношення сторін карти'}</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {aspectRatios.map((ar) => (
                <button
                  key={ar.id}
                  type="button"
                  onClick={() => setAspectRatio(ar.id)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-all text-center cursor-pointer ${
                    aspectRatio === ar.id
                      ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-bold'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {ar.label}
                </button>
              ))}
            </div>
          </div>

          {bgType === 'color' && (
            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">{t.backgroundColor}</label>

              {/* Default Theme Color Swatches */}
              <div className="flex flex-wrap gap-2">
                {[
                  { name: 'Системна темна (#0f172a)', hex: '#0f172a' },
                  { name: 'Slate Dark (#1e293b)', hex: '#1e293b' },
                  { name: 'Dark Blue (#0b1329)', hex: '#0b1329' },
                  { name: 'Steel Gray (#334155)', hex: '#334155' },
                  { name: 'Світла тема (#f8fafc)', hex: '#f8fafc' },
                ].map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() => setBgColor(swatch.hex)}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-all cursor-pointer ${
                      bgColor.toLowerCase() === swatch.hex.toLowerCase()
                        ? 'border-indigo-500 bg-indigo-500/10 font-bold text-indigo-600 dark:text-indigo-400'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 rounded-full border border-slate-400 shadow-xs shrink-0" style={{ backgroundColor: swatch.hex }} />
                    <span>{swatch.name}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 pt-1">
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="w-10 h-10 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {bgType === 'image' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">{t.uploadImage}</label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg cursor-pointer transition-colors shadow-md shadow-indigo-500/20">
                    <Upload className="w-4 h-4" />
                    <span>{uploading ? t.saving : t.selectFileFromPc}</span>
                    <input type="file" accept="image/*,.jpg,.jpeg,.png,.bmp,.gif,.webp,.tiff" onChange={handleFileUpload} className="hidden" />
                  </label>
                  {bgImageUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setBgImageUrl('');
                        setBgImageWidth(3200);
                        setBgImageHeight(1800);
                        setDetectedAutoFillColor(null);
                        setRepeatRight(DEFAULT_BG_REPEAT.repeatRight);
                        setGapX(DEFAULT_BG_REPEAT.gapX);
                        setRepeatDown(DEFAULT_BG_REPEAT.repeatDown);
                        setBottomRowCount(DEFAULT_BG_REPEAT.bottomRowCount);
                        setBottomRowAlign(DEFAULT_BG_REPEAT.bottomRowAlign);
                        setBottomRowOffsetX(DEFAULT_BG_REPEAT.bottomRowOffsetX);
                        setGapY(DEFAULT_BG_REPEAT.gapY);
                        setFillMode('auto');
                        setFillColor(DEFAULT_BG_REPEAT.fillColor);
                      }}
                      className="px-3 py-2 text-xs text-rose-500 hover:bg-rose-500/10 rounded-lg border border-rose-500/30"
                    >
                      {t.deletePhoto || 'Видалити фото'}
                    </button>
                  )}
                </div>
              </div>



              {bgImageUrl && (
                <div className="flex items-center gap-2 pt-1 pb-1">
                  <input
                    type="checkbox"
                    id="enableCropAndZoomCheckbox"
                    checked={bgEnableCropAndZoom}
                    onChange={(e) => setBgEnableCropAndZoom(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500 w-4 h-4 cursor-pointer"
                  />
                  <label htmlFor="enableCropAndZoomCheckbox" className="text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-text">
                    {t.cropAndZoomToAspect || 'Обрізати та масштабувати за форматом карти (Crop & Zoom)'}
                  </label>
                </div>
              )}

              {bgImageUrl && bgEnableCropAndZoom && (
                <div className="space-y-3 p-3 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-950/60">
                  <div className="text-xs font-semibold text-indigo-500 dark:text-indigo-400 flex items-center gap-1.5">
                    <Crop className="w-3.5 h-3.5" />
                    <span>{t.previewAndCrop || 'Попередній перегляд та кастомне обрізання'}</span>
                  </div>

                  {/* Scale & Offset Sliders */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span className="flex items-center gap-1"><ZoomIn className="w-3 h-3" /> Масштаб</span>
                        <span>{cropScale}%</span>
                      </div>
                      <input
                        type="range"
                        min="100"
                        max="250"
                        value={cropScale}
                        onChange={(e) => setCropScale(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span className="flex items-center gap-1"><Move className="w-3 h-3" /> Зсув X</span>
                        <span>{cropPosX}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={cropPosX}
                        onChange={(e) => setCropPosX(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span className="flex items-center gap-1"><Move className="w-3 h-3 rotate-90" /> Зсув Y</span>
                        <span>{cropPosY}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={cropPosY}
                        onChange={(e) => setCropPosY(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              )}

              {bgImageUrl && !bgEnableCropAndZoom && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-950/60 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIsRepeatSectionOpen(prev => !prev)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-slate-100/70 dark:hover:bg-slate-900/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <LayoutGrid className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span className="text-xs font-semibold text-indigo-500 dark:text-indigo-400 truncate">
                        {t.bgRepeatSectionTitle || 'Duplicate / Grid Layout'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                        repeatLayout.isMultiTile
                          ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30'
                          : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}>
                        {repeatLayout.isMultiTile
                          ? `${1 + repeatRight}×${1 + repeatDown} (${repeatLayout.tiles.length})`
                          : (t.bgRepeatOff || 'Single image')}
                      </span>
                      {isRepeatSectionOpen
                        ? <ChevronDown className="w-4 h-4 text-slate-400" />
                        : <ChevronRight className="w-4 h-4 text-slate-400" />}
                    </div>
                  </button>

                  {isRepeatSectionOpen && (
                    <div className="p-3.5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            {t.bgRepeatCopiesRight || 'Copies to the Right'} (0–10)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={repeatRight}
                            onChange={(e) => handleRepeatRightChange(parseInt(e.target.value, 10) || 0)}
                            className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            {t.bgRepeatGapX || 'Horizontal Gap (px)'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={5000}
                            value={gapX}
                            onChange={(e) => setGapX(Math.min(5000, Math.max(0, Number(e.target.value) || 0)))}
                            className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            {t.bgRepeatRowsDown || 'Rows Down'} (0–5)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            value={repeatDown}
                            onChange={(e) => handleRepeatDownChange(parseInt(e.target.value, 10) || 0)}
                            className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            {t.bgRepeatGapY || 'Vertical Gap (px)'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={5000}
                            value={gapY}
                            onChange={(e) => setGapY(Math.min(5000, Math.max(0, Number(e.target.value) || 0)))}
                            className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>

                      {repeatDown > 0 && (
                        <div className="p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                                {t.bgRepeatBottomRowCount || 'Bottom Row Images Count'} (1–{1 + repeatRight})
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={1 + repeatRight}
                                value={bottomRowCount}
                                onChange={(e) =>
                                  setBottomRowCount(
                                    Math.min(1 + repeatRight, Math.max(1, parseInt(e.target.value, 10) || 1))
                                  )
                                }
                                className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                                {t.bgRepeatOffsetX || 'X Offset (px)'}
                              </label>
                              <input
                                type="number"
                                min={-20000}
                                max={20000}
                                value={bottomRowOffsetX}
                                onChange={(e) =>
                                  setBottomRowOffsetX(
                                    Math.min(20000, Math.max(-20000, Number(e.target.value) || 0))
                                  )
                                }
                                className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                              {t.bgRepeatBottomRowAlign || 'Bottom Row Alignment'}
                            </label>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                              {([
                                { id: 'left', label: t.bgRepeatAlignLeft || 'Left' },
                                { id: 'center', label: t.bgRepeatAlignCenter || 'Center' },
                                { id: 'right', label: t.bgRepeatAlignRight || 'Right' },
                                { id: 'custom', label: t.bgRepeatAlignCustom || 'Custom' },
                              ] as const).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setBottomRowAlign(opt.id)}
                                  className={`px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                                    bottomRowAlign === opt.id
                                      ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-semibold'
                                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Gap & Empty Space Fill */}
                      <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                          {t.bgRepeatFillLabel || 'Gap & Empty Space Fill'}
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSelectAutoFill}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                              fillMode === 'auto'
                                ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-semibold'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                            }`}
                          >
                            {t.bgRepeatFillAuto || 'Auto (from image)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setFillMode('custom')}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                              fillMode === 'custom'
                                ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-semibold'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                            }`}
                          >
                            {t.bgRepeatFillCustom || 'Custom Color'}
                          </button>

                          {fillMode === 'auto' ? (
                            <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-mono">
                              <span
                                className="w-4 h-4 rounded border border-slate-300 dark:border-slate-600 shrink-0"
                                style={{ backgroundColor: fillColor }}
                              />
                              <span className="text-slate-700 dark:text-slate-300">
                                {detectingFillColor ? (t.bgRepeatDetectingColor || 'Detecting...') : fillColor}
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="color"
                                value={/^#[0-9a-fA-F]{6}$/.test(fillColor) ? fillColor : '#ffffff'}
                                onChange={(e) => setFillColor(e.target.value)}
                                className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                              />
                              <input
                                type="text"
                                value={fillColor}
                                onChange={(e) => setFillColor(e.target.value)}
                                placeholder="#ffffff"
                                className="w-24 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 font-mono"
                              />
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Compact Live Mini-Preview */}
                      <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-600 dark:text-slate-400">
                            {t.bgRepeatMiniPreview || 'Live Layout Preview'}
                          </span>
                          <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            <span>
                              {Math.round(repeatLayout.totalWidth)}×{Math.round(repeatLayout.totalHeight)} px
                            </span>
                            <span>•</span>
                            <span>
                              {(t.bgRepeatTilesCount || '{count} tiles').replace('{count}', String(repeatLayout.tiles.length))}
                            </span>
                            {repeatLayout.isMultiTile && (
                              <button
                                type="button"
                                onClick={handleResetRepeat}
                                className="inline-flex items-center gap-1 text-rose-500 hover:text-rose-400 font-sans font-medium cursor-pointer ml-1"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>{t.bgRepeatReset || 'Reset'}</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="w-full h-[152px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/70 flex items-center justify-center p-2">
                          {(() => {
                            const maxW = 280;
                            const maxH = 132;
                            const ratio = repeatLayout.totalWidth / Math.max(1, repeatLayout.totalHeight);
                            let boxW = maxW;
                            let boxH = Math.round(maxW / ratio);
                            if (boxH > maxH) {
                              boxH = maxH;
                              boxW = Math.max(24, Math.round(maxH * ratio));
                            }
                            return (
                              <div
                                className="relative rounded border border-indigo-500/40 shadow-sm overflow-hidden"
                                style={{
                                  width: `${boxW}px`,
                                  height: `${boxH}px`,
                                  backgroundColor: repeatLayout.fillColor,
                                }}
                              >
                                {repeatLayout.tiles.map((tile) => (
                                  <img
                                    key={`${tile.row}-${tile.col}`}
                                    src={bgImageUrl}
                                    alt={`Tile ${tile.row + 1}-${tile.col + 1}`}
                                    className="absolute select-none pointer-events-none"
                                    style={{
                                      left: `${(tile.x / repeatLayout.totalWidth) * 100}%`,
                                      top: `${(tile.y / repeatLayout.totalHeight) * 100}%`,
                                      width: `${(tile.width / repeatLayout.totalWidth) * 100}%`,
                                      height: `${(tile.height / repeatLayout.totalHeight) * 100}%`,
                                      objectFit: 'contain',
                                    }}
                                  />
                                ))}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {bgImageUrl && !bgEnableCropAndZoom && (
                <div className="space-y-3 p-3.5 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-950/60">
                  <div className="text-xs font-semibold text-indigo-500 dark:text-indigo-400">
                    📐 {t.marginSettingsTitle || 'Налаштування полів навколо зображення:'}
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t.marginSettingsDesc 
                      ? t.marginSettingsDesc.replace('{size}', `${Math.round(repeatLayout.totalWidth)}x${Math.round(repeatLayout.totalHeight)}`) 
                      : `Границі карти автоматично підлаштуються під розмір фото (${Math.round(repeatLayout.totalWidth)}x${Math.round(repeatLayout.totalHeight)} px). Тут можна додати пусте поле фону навколо для малювання:`}
                  </p>
                  
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">{t.marginLeftLabel || 'Зліва (px)'}</label>
                      <input
                        type="number"
                        min="0"
                        max="20000"
                        value={bgMarginLeft}
                        onChange={(e) => setBgMarginLeft(Math.max(0, parseInt(e.target.value) || 0))}
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">{t.marginRightLabel || 'Справа (px)'}</label>
                      <input
                        type="number"
                        min="0"
                        max="20000"
                        value={bgMarginRight}
                        onChange={(e) => setBgMarginRight(Math.max(0, parseInt(e.target.value) || 0))}
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">{t.marginTopLabel || 'Зверху (px)'}</label>
                      <input
                        type="number"
                        min="0"
                        max="20000"
                        value={bgMarginTop}
                        onChange={(e) => setBgMarginTop(Math.max(0, parseInt(e.target.value) || 0))}
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">{t.marginBottomLabel || 'Знизу (px)'}</label>
                      <input
                        type="number"
                        min="0"
                        max="20000"
                        value={bgMarginBottom}
                        onChange={(e) => setBgMarginBottom(Math.max(0, parseInt(e.target.value) || 0))}
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  {/* Margin Background Color Settings */}
                  <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">{t.marginColorLabel || '🎨 Колір додаткової зони (полів):'}</label>
                    <div className="flex items-center gap-4 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="marginColorType"
                          value="theme"
                          checked={bgMarginColorType === 'theme'}
                          onChange={() => setBgMarginColorType('theme')}
                          className="accent-indigo-600 cursor-pointer"
                        />
                        <span>{language === 'UA' ? 'Автоматично (за темою)' : (language === 'RU' ? 'Автоматически (по теме)' : 'Auto (by theme)')}</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="marginColorType"
                          value="custom"
                          checked={bgMarginColorType === 'custom'}
                          onChange={() => setBgMarginColorType('custom')}
                          className="accent-indigo-600 cursor-pointer"
                        />
                        <span>{language === 'UA' ? 'Кастомний колір' : (language === 'RU' ? 'Кастомный цвет' : 'Custom color')}</span>
                      </label>
                    </div>

                    {bgMarginColorType === 'custom' && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="color"
                          value={bgMarginColor}
                          onChange={(e) => setBgMarginColor(e.target.value)}
                          className="w-8 h-8 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          value={bgMarginColor}
                          onChange={(e) => setBgMarginColor(e.target.value)}
                          placeholder="#1e293b"
                          className="w-32 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 font-mono"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Adjustment Sliders (Scale, Opacity, Dimming) available for image with/without crop */}
              {bgImageUrl && renderAdjustmentSliders()}
            </div>
          )}

          {/* Interactive Live Aspect Ratio Preview Box */}
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t.bgPreview || 'Попередній перегляд'} ({aspectRatio}):
            </span>
            <div className="w-full max-w-[340px] h-[200px] border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-950/40 flex items-center justify-center p-3 select-none">
              {(() => {
                const isCustomImageWithMargins = bgType === 'image' && bgImageUrl && !bgEnableCropAndZoom;
                const compositeW = repeatLayout.totalWidth;
                const compositeH = repeatLayout.totalHeight;
                const totalW = compositeW + bgMarginLeft + bgMarginRight;
                const totalH = compositeH + bgMarginTop + bgMarginBottom;

                let aspectNumeric = 16 / 9;
                if (isCustomImageWithMargins) {
                  aspectNumeric = totalW / Math.max(1, totalH);
                } else if (selectedAspect.id === '4:4') {
                  aspectNumeric = 1;
                } else if (selectedAspect.id === '4:3') {
                  aspectNumeric = 4 / 3;
                } else if (selectedAspect.id === '3:4') {
                  aspectNumeric = 3 / 4;
                } else if (selectedAspect.id === '16:9') {
                  aspectNumeric = 16 / 9;
                } else if (selectedAspect.id === '9:16') {
                  aspectNumeric = 9 / 16;
                }

                // Fitted box inside available inner area (max 316 x 176)
                const maxAreaW = 316;
                const maxAreaH = 176;
                let boxW = maxAreaW;
                let boxH = Math.round(maxAreaW / aspectNumeric);

                if (boxH > maxAreaH) {
                  boxH = maxAreaH;
                  boxW = Math.round(maxAreaH * aspectNumeric);
                }

                return (
                  <div
                    className="rounded-lg overflow-hidden border border-indigo-500/40 relative shadow-xl transition-all flex items-center justify-center"
                    style={{
                      width: `${boxW}px`,
                      height: `${boxH}px`,
                      backgroundColor: bgType === 'auto'
                        ? (theme === 'light' ? '#f8fafc' : '#0f172a')
                        : (bgType === 'color' ? bgColor : (theme === 'light' ? '#f8fafc' : '#0f172a')),
                    }}
                  >
                    {/* Background Dimming Overlay in real-time preview */}
                    {bgDimming > 0 && (
                      <div
                        className="absolute inset-0 pointer-events-none z-10"
                        style={{
                          backgroundColor: '#000000',
                          opacity: bgDimming / 100
                        }}
                      />
                    )}
                    {(bgType === 'image' || bgType === 'leaflet') && (
                      <div className="absolute top-1.5 right-1.5 px-2 py-0.5 bg-indigo-600/90 text-white rounded text-[9px] font-mono shadow z-20 flex items-center gap-1.5">
                        <span>Scale: {bgImageScale}%</span>
                        <span>•</span>
                        <span>Opacity: {bgOpacity}%</span>
                        {bgDimming > 0 && (
                          <>
                            <span>•</span>
                            <span>Dim: {bgDimming}%</span>
                          </>
                        )}
                      </div>
                    )}
                    {bgType === 'auto' && (
                      <div className={`w-full h-full flex flex-col items-center justify-center text-xs font-medium gap-1.5 p-3 text-center ${
                        theme === 'light' ? 'text-slate-800' : 'text-slate-200'
                      }`}>
                        <SunMoon className="w-6 h-6 text-indigo-500" />
                        <span className="font-semibold">{t.autoBackground || 'Автофон (за темою)'}</span>
                        <span className="text-[10px] opacity-75">
                          ({theme === 'light' ? (t.bgActiveLight || 'Активний: Світлий #f8fafc') : (t.bgActiveDark || 'Активний: Темний #0f172a')})
                        </span>
                      </div>
                    )}
                    {bgType === 'image' && bgImageUrl && (
                      (() => {
                        const scaleFactor = bgImageScale / 100;
                        if (bgEnableCropAndZoom) {
                          return (
                            <div
                              className="w-full h-full"
                              style={{
                                backgroundImage: `url(${bgImageUrl})`,
                                backgroundSize: `${cropScale * scaleFactor}%`,
                                backgroundPosition: `${cropPosX}% ${cropPosY}%`,
                                backgroundRepeat: 'no-repeat',
                                opacity: bgOpacity / 100
                              }}
                            />
                          );
                        } else {
                          // Custom image mode with optional grid repeater + margins
                          const leftPct = (bgMarginLeft / totalW) * 100;
                          const topPct = (bgMarginTop / totalH) * 100;
                          const widthPct = (compositeW / totalW) * 100;
                          const heightPct = (compositeH / totalH) * 100;

                          const scaledWidthPct = widthPct * scaleFactor;
                          const scaledHeightPct = heightPct * scaleFactor;
                          const leftAdj = leftPct - (widthPct * (scaleFactor - 1)) / 2;
                          const topAdj = topPct - (heightPct * (scaleFactor - 1)) / 2;
                          
                          const isDarkTheme = theme === 'dark' || (theme === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
                          const marginColor = bgMarginColorType === 'custom' 
                            ? bgMarginColor 
                            : (isDarkTheme ? '#0f172a' : '#f8fafc');

                          return (
                            <div className="w-full h-full relative" style={{ backgroundColor: marginColor }}>
                              <div
                                className="absolute border border-indigo-500/10 shadow-xs"
                                style={{
                                  left: `${leftAdj}%`,
                                  top: `${topAdj}%`,
                                  width: `${scaledWidthPct}%`,
                                  height: `${scaledHeightPct}%`,
                                  backgroundColor: repeatLayout.isMultiTile ? repeatLayout.fillColor : 'transparent',
                                  opacity: bgOpacity / 100
                                }}
                              >
                                {repeatLayout.tiles.map((tile) => (
                                  <img
                                    key={`${tile.row}-${tile.col}`}
                                    src={bgImageUrl}
                                    alt="Preview"
                                    className="absolute"
                                    style={{
                                      left: `${(tile.x / compositeW) * 100}%`,
                                      top: `${(tile.y / compositeH) * 100}%`,
                                      width: `${(tile.width / compositeW) * 100}%`,
                                      height: `${(tile.height / compositeH) * 100}%`,
                                      objectFit: 'contain',
                                    }}
                                  />
                                ))}
                              </div>
                            </div>
                          );
                        }
                      })()
                    )}
                    {bgType === 'leaflet' && (
                      map.leafletSnapshot ? (
                        <div className="w-full h-full relative overflow-hidden" style={{ opacity: bgOpacity / 100 }}>
                          <img
                            src={map.leafletSnapshot}
                            alt="Map Preview"
                            className="w-full h-full object-cover"
                            style={{ transform: `scale(${bgImageScale / 100})` }}
                          />
                        </div>
                      ) : (
                        <div
                          className="w-full h-full bg-slate-800 flex flex-col items-center justify-center text-xs text-indigo-400 font-mono gap-1"
                          style={{ opacity: bgOpacity / 100 }}
                        >
                          <MapIcon className="w-6 h-6 animate-pulse" />
                          <span>GPS: {lat}, {lng}</span>
                        </div>
                      )
                    )}
                    {bgType === 'color' && (
                      <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 font-mono">
                        {bgColor}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          {bgType === 'leaflet' && (
            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">{t.gpsCoordinates}</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-xs text-slate-500 mb-1 block">{t.latitude}</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={lat}
                    onChange={(e) => setLat(Number(e.target.value))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <span className="text-xs text-slate-500 mb-1 block">{t.longitude}</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={lng}
                    onChange={(e) => setLng(Number(e.target.value))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 py-1.5 border-t border-b border-slate-100 dark:border-slate-800">
                <input
                  type="checkbox"
                  id="leafletUseRadius"
                  checked={useAutoRadius}
                  onChange={(e) => setUseAutoRadius(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <label htmlFor="leafletUseRadius" className="text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  {t.autoCoverageSizeMode || 'Auto Coverage Size Mode'}
                </label>
              </div>

              {!useAutoRadius ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 p-3 bg-indigo-50/40 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 rounded-xl">
                  <div>
                    <span className="text-xs text-slate-600 dark:text-slate-400 mb-1 block">
                      {t.horizontalSize || 'Horizontal size'}
                    </span>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={1}
                        value={radiusH}
                        onChange={(e) => setRadiusH(Number(e.target.value))}
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <select
                        value={unitH}
                        onChange={(e) => setUnitH(e.target.value as 'm' | 'km')}
                        className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                      >
                        <option value="m">{language === 'UA' ? 'м' : language === 'RU' ? 'м' : 'm'}</option>
                        <option value="km">{language === 'UA' ? 'км' : language === 'RU' ? 'км' : 'km'}</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <span className="text-xs text-slate-600 dark:text-slate-400 mb-1 block">
                      {t.verticalSize || 'Vertical size'}
                    </span>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={1}
                        value={radiusV}
                        onChange={(e) => setRadiusV(Number(e.target.value))}
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <select
                        value={unitV}
                        onChange={(e) => setUnitV(e.target.value as 'm' | 'km')}
                        className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                      >
                        <option value="m">{language === 'UA' ? 'м' : language === 'RU' ? 'м' : 'm'}</option>
                        <option value="km">{language === 'UA' ? 'км' : language === 'RU' ? 'км' : 'km'}</option>
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <span className="text-xs text-slate-500 mb-1 block">{t.zoomScale}</span>
                  <input
                    type="number"
                    min={1}
                    max={19}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {/* Adjustment Sliders (Scale, Opacity, Dimming) for Map type */}
              {renderAdjustmentSliders()}
            </div>
          )}
          </div>

          <div className="shrink-0 flex items-center justify-end gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-800 text-white rounded-lg shadow-lg shadow-indigo-500/25 cursor-pointer flex items-center gap-1.5"
            >
              {submitting && <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />}
              <span>{submitting ? (language === 'UA' ? 'Створення знімку...' : language === 'RU' ? 'Создание снимка...' : 'Generating snapshot...') : t.save}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
