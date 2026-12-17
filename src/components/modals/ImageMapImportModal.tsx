import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Device, EquipmentShape, LinkSpeed, MapCategory, MediumType, NetworkMap } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { 
  X, 
  Image as ImageIcon, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  Layers, 
  Server, 
  StickyNote, 
  Network, 
  ArrowRight, 
  Trash2, 
  Edit2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Search,
  Check,
  Unlink,
  Sparkles,
  Plus
} from 'lucide-react';
import { recognizeDudeMap, smartSearchDevices, RecognitionResult, RecognizedNode, RecognizedNote, RecognizedLink } from '../../utils/dudeMapRecognizer';

interface ImageMapImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageFile: File | null;
  mapCategories: MapCategory[];
  devices: Device[];
  onImportSuccess: (newMap: NetworkMap) => void;
}

export const ImageMapImportModal: React.FC<ImageMapImportModalProps> = ({
  isOpen,
  onClose,
  imageFile,
  mapCategories,
  devices,
  onImportSuccess
}) => {
  const { token, language, globalSettings } = useAuth();
  const t = getTranslation(language);

  const [mapName, setMapName] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [scaleFactor, setScaleFactor] = useState<number>(2.0);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [progressPct, setProgressPct] = useState(0);

  const [recognizedData, setRecognizedData] = useState<RecognitionResult | null>(null);
  const [nodes, setNodes] = useState<RecognizedNode[]>([]);
  const [notes, setNotes] = useState<RecognizedNote[]>([]);
  const [links, setLinks] = useState<RecognizedLink[]>([]);

  // Links editing and creation state
  const [editingLinkIdx, setEditingLinkIdx] = useState<number | null>(null);
  const [isAddingNewLink, setIsAddingNewLink] = useState(false);
  const [linkFromIdx, setLinkFromIdx] = useState<number>(0);
  const [linkToIdx, setLinkToIdx] = useState<number>(0);
  const [linkFromPort, setLinkFromPort] = useState<string>('');
  const [linkToPort, setLinkToPort] = useState<string>('');
  const [linkMedium, setLinkMedium] = useState<MediumType>('twisted_pair');
  const [linkSpeed, setLinkSpeed] = useState<LinkSpeed>('1G');
  const [linkCustomStyle, setLinkCustomStyle] = useState<'solid' | 'dashed'>('solid');

  // Switch picker state for fast, lag-free selection
  const [activePickerNodeIdx, setActivePickerNodeIdx] = useState<number | null>(null);
  const [pickerSearchQuery, setPickerSearchQuery] = useState('');

  const [activeTab, setActiveTab] = useState<'nodes' | 'notes' | 'links'>('nodes');
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<{
    message: string;
    reason?: string;
    recommendation?: string;
    missingType?: string;
    details?: string;
  } | null>(null);

  // Initialize and run analysis when modal opens with a file
  useEffect(() => {
    if (!isOpen || !imageFile) {
      setImagePreviewUrl(null);
      setRecognizedData(null);
      setNodes([]);
      setNotes([]);
      setLinks([]);
      setEditingLinkIdx(null);
      setIsAddingNewLink(false);
      setErrorMsg(null);
      return;
    }

    const isPdf = imageFile.name.toLowerCase().endsWith('.pdf') || imageFile.type === 'application/pdf';
    let previewUrl: string | null = null;
    if (!isPdf) {
      previewUrl = URL.createObjectURL(imageFile);
      setImagePreviewUrl(previewUrl);
    }

    // Initial map name from filename without extension
    const baseName = imageFile.name.replace(/\.[^/.]+$/, '');
    setMapName(baseName);
    setSelectedCategoryId(mapCategories[0]?.id || 'uncategorized');

    // Start recognition with the original File (preserves SVG / PDF format)
    runRecognition(imageFile, baseName);

    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [isOpen, imageFile]);

  const runRecognition = async (source: File | string, baseName: string) => {
    setIsAnalyzing(true);
    setErrorMsg(null);
    setErrorInfo(null);
    setProgressPct(5);
    setProgressMsg(
      language === 'UA' ? 'Завантаження та аналіз файлу карти...' : language === 'RU' ? 'Загрузка и анализ файла карты...' : 'Loading and analyzing map file...'
    );

    try {
      const result = await recognizeDudeMap(
        source,
        devices,
        mapCategories.map(c => ({ id: c.id, name: c.name })),
        scaleFactor,
        (msg, pct) => {
          setProgressMsg(msg);
          // Progress only moves forward
          setProgressPct(prev => Math.max(prev, pct));
        },
        language,
        globalSettings
      );

      setRecognizedData(result);
      if (result.previewUrl) {
        setImagePreviewUrl(result.previewUrl);
      }
      setNodes(result.nodes.map(n => ({
        ...n,
        matchedDeviceId: n.deviceId,
        isConfirmed: n.isConfirmed ?? false
      })));
      setNotes(result.notes);
      setLinks(result.links);

      if (result.suggestedName && !result.suggestedName.startsWith('Імпортована карта') && !result.suggestedName.startsWith('The Dude') && !result.suggestedName.startsWith('Импортированная')) {
        setMapName(result.suggestedName);
      } else {
        setMapName(baseName);
      }
    } catch (err: any) {
      console.error(err);
      const fallbackMsg = language === 'UA' ? 'Помилка під час оптичного розпізнавання карти' : language === 'RU' ? 'Ошибка оптического распознавания карты' : 'Error during optical map recognition';
      const msg = err.message || fallbackMsg;
      setErrorMsg(msg);
      setErrorInfo({
        message: msg,
        reason: err.reason,
        recommendation: err.recommendation,
        missingType: err.missingType,
        details: err.details
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleConfirmNode = (nodeIdx: number) => {
    setNodes(prev => {
      const updated = [...prev];
      updated[nodeIdx] = { ...updated[nodeIdx], isConfirmed: true };
      return updated;
    });
  };

  const handleUnlinkNode = (nodeIdx: number) => {
    setNodes(prev => {
      const updated = [...prev];
      const target = { ...updated[nodeIdx] };
      target.matchedDeviceId = undefined;
      target.matchedDevice = undefined;
      target.isConfirmed = false;
      updated[nodeIdx] = target;
      return updated;
    });
  };

  const handleSelectDeviceForNode = (nodeIdx: number, dev: Device | null) => {
    setNodes(prev => {
      const updated = [...prev];
      const target = { ...updated[nodeIdx] };
      if (!dev) {
        target.matchedDeviceId = undefined;
        target.matchedDevice = undefined;
        target.isConfirmed = true; // Confirmed as standalone new host
      } else {
        target.matchedDeviceId = dev.id;
        target.matchedDevice = dev;
        target.label = dev.name;
        target.type = (dev.type as any) || 'switch';
        if (dev.shape) target.shape = dev.shape;
        target.isConfirmed = true;
      }
      updated[nodeIdx] = target;
      return updated;
    });
    setActivePickerNodeIdx(null);
    setPickerSearchQuery('');
  };

  const handleConfirmAllMatched = () => {
    setNodes(prev => prev.map(n => n.matchedDeviceId ? { ...n, isConfirmed: true } : n));
  };

  const handleShapeChangeForNode = (nodeIdx: number, shape: EquipmentShape) => {
    setNodes(prev => {
      const updated = [...prev];
      updated[nodeIdx] = { ...updated[nodeIdx], shape };
      return updated;
    });
  };

  const handleDeleteNode = (idx: number) => {
    const deletedTempId = nodes[idx]?.tempId;
    setNodes(prev => prev.filter((_, i) => i !== idx));
    setLinks(prev => prev.filter(l => l.fromTempId !== deletedTempId && l.toTempId !== deletedTempId && l.fromNodeIdx !== idx && l.toNodeIdx !== idx));
    if (editingLinkIdx !== null) {
      setEditingLinkIdx(null);
      setIsAddingNewLink(false);
    }
  };

  const handleDeleteNote = (idx: number) => {
    setNotes(prev => prev.filter((_, i) => i !== idx));
  };

  const handleDeleteLink = (idx: number) => {
    setLinks(prev => prev.filter((_, i) => i !== idx));
    if (editingLinkIdx === idx) {
      setEditingLinkIdx(null);
      setIsAddingNewLink(false);
    }
  };

  const handleStartEditLink = (idx: number) => {
    const lnk = links[idx];
    setEditingLinkIdx(idx);
    setIsAddingNewLink(false);

    let fIdx = nodes.findIndex(n => n.tempId === lnk.fromTempId);
    if (fIdx === -1) fIdx = lnk.fromNodeIdx ?? 0;
    let tIdx = nodes.findIndex(n => n.tempId === lnk.toTempId);
    if (tIdx === -1) tIdx = lnk.toNodeIdx ?? (nodes.length > 1 ? 1 : 0);

    setLinkFromIdx(Math.max(0, Math.min(nodes.length - 1, fIdx)));
    setLinkToIdx(Math.max(0, Math.min(nodes.length - 1, tIdx)));
    setLinkFromPort(lnk.fromPort || '');
    setLinkToPort(lnk.toPort || '');
    const med: MediumType = lnk.medium || (lnk.customStyle === 'dashed' ? 'optics' : 'twisted_pair');
    setLinkMedium(med);
    setLinkSpeed(lnk.speed || '1G');
    setLinkCustomStyle(lnk.customStyle || (med === 'optics' ? 'dashed' : 'solid'));
  };

  const handleStartAddLink = () => {
    setIsAddingNewLink(true);
    setEditingLinkIdx(null);
    setLinkFromIdx(0);
    setLinkToIdx(nodes.length > 1 ? 1 : 0);
    setLinkFromPort('');
    setLinkToPort('');
    setLinkMedium('optics');
    setLinkSpeed('1G');
    setLinkCustomStyle('dashed');
  };

  const handleSaveLinkEdit = () => {
    if (nodes.length >= 2 && linkFromIdx === linkToIdx) {
      alert(
        language === 'UA' ? "Оберіть різні хости для з'єднання" :
        language === 'RU' ? "Выберите разные хосты для соединения" :
        "Please select different hosts for the connection"
      );
      return;
    }

    const fromNode = nodes[linkFromIdx];
    const toNode = nodes[linkToIdx];

    const linkPayload: RecognizedLink = {
      fromTempId: fromNode?.tempId || `node_temp_${linkFromIdx + 1}`,
      toTempId: toNode?.tempId || `node_temp_${linkToIdx + 1}`,
      fromNodeIdx: linkFromIdx,
      toNodeIdx: linkToIdx,
      fromPort: linkFromPort.trim() || undefined,
      toPort: linkToPort.trim() || undefined,
      medium: linkMedium,
      speed: linkSpeed,
      customStyle: linkCustomStyle,
      lacpCount: 1
    };

    if (isAddingNewLink) {
      setLinks(prev => [...prev, linkPayload]);
      setIsAddingNewLink(false);
    } else if (editingLinkIdx !== null) {
      setLinks(prev => {
        const updated = [...prev];
        updated[editingLinkIdx] = linkPayload;
        return updated;
      });
      setEditingLinkIdx(null);
    }
  };

  const handleCancelLinkEdit = () => {
    setEditingLinkIdx(null);
    setIsAddingNewLink(false);
  };

  const handleSaveMap = async () => {
    if (!mapName.trim()) {
      setErrorMsg(
        language === 'UA' ? 'Введіть назву карти' : language === 'RU' ? 'Введите название карты' : 'Please enter map name'
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const createdNodes = nodes.map((n, idx) => {
        const isGrayUnmanaged = n.status === 'gray' || n.type === 'unmanaged_switch';
        return {
          id: `node_imported_${Date.now()}_${idx}`,
          deviceId: n.matchedDeviceId,
          x: Math.round(n.x),
          y: Math.round(n.y),
          shape: n.shape || 'oval',
          type: n.matchedDevice?.type || n.type || (isGrayUnmanaged ? 'unmanaged_switch' : 'switch'),
          label: n.label || n.matchedDevice?.name || `Host_${idx + 1}`,
          disablePing: isGrayUnmanaged,
          customColor: isGrayUnmanaged ? '#6b7280' : undefined,
          icon: 'switch'
        };
      });

      const createdNotes = notes.map((nt, idx) => ({
        id: `note_imported_${Date.now()}_${idx}`,
        x: Math.round(nt.x),
        y: Math.round(nt.y),
        text: nt.text,
        color: nt.color || 'yellow',
        fontSize: '12px',
        textAlign: 'center' as const
      }));

      const createdLinks: any[] = [];
      for (let i = 0; i < links.length; i++) {
        const lnk = links[i];
        const fromNodeObj = createdNodes.find((_, nIdx) => nodes[nIdx]?.tempId === lnk.fromTempId) || createdNodes[lnk.fromNodeIdx];
        const toNodeObj = createdNodes.find((_, nIdx) => nodes[nIdx]?.tempId === lnk.toTempId) || createdNodes[lnk.toNodeIdx];

        if (fromNodeObj && toNodeObj) {
          const med = lnk.medium || (lnk.customStyle === 'dashed' ? 'optics' : 'twisted_pair');
          const isDashed = lnk.customStyle ? lnk.customStyle === 'dashed' : med === 'optics';
          createdLinks.push({
            id: `link_imported_${Date.now()}_${i}`,
            fromNodeId: fromNodeObj.id,
            toNodeId: toNodeObj.id,
            fromPort: lnk.fromPort || '',
            toPort: lnk.toPort || '',
            speed: lnk.speed || '1G',
            medium: med,
            lacpCount: 1,
            color: med === 'optics' || isDashed ? '#f59e0b' : '#10b981',
            customStyle: lnk.customStyle || (isDashed ? 'dashed' : 'solid'),
            waypoints: []
          });
        }
      }

      const newMapPayload: Partial<NetworkMap> = {
        name: mapName.trim(),
        categoryId: selectedCategoryId === 'uncategorized' ? undefined : selectedCategoryId,
        nodes: createdNodes as any,
        links: createdLinks,
        notes: createdNotes,
        bgType: 'auto',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const res = await fetch('/api/maps/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(newMapPayload)
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(
          translateApiError(errJson, t) ||
          (language === 'UA' ? 'Помилка при створенні карти' : language === 'RU' ? 'Ошибка при создании карты' : 'Error creating map')
        );
      }

      const createdMap: NetworkMap = await res.json();
      onImportSuccess(createdMap);
      onClose();
    } catch (err: any) {
      console.error(err);
      setErrorMsg(
        err.message || 
        (language === 'UA' ? 'Помилка імпортування карти' : language === 'RU' ? 'Ошибка импортирования карты' : 'Error importing map')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const unconfirmedNodesCount = nodes.filter(n => !n.isConfirmed).length;
  const hasUnconfirmedNodes = unconfirmedNodesCount > 0;
  const canCreateMap = !isSubmitting && !isAnalyzing && nodes.length > 0 && !hasUnconfirmedNodes;

  if (!isOpen) return null;

  const content = (
    <div className="fixed inset-0 z-[350] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto select-none">
      <div className="w-full max-w-7xl max-h-[92dvh] h-[92dvh] sm:h-[88dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 my-auto shrink-0 transition-all animate-in fade-in zoom-in-95 duration-200">
        
        {/* Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-purple-500/10 dark:bg-purple-500/20 text-purple-600 dark:text-purple-400 rounded-xl shrink-0">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 truncate">
                  {language === 'UA' ? "Імпорт карти The Dude із зображення" : language === 'RU' ? "Импорт карты The Dude с изображения" : "The Dude Map Import from Image"}
                </h3>
                <span className="shrink-0 text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded-full uppercase tracking-wider">
                  {language === 'UA' ? "Тестова функція" : language === 'RU' ? "Тестовая функция" : "Experimental"}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {language === 'UA'
                  ? "Автоматичне оптичне розпізнавання комутаторів, нотаток, зв'язків та портів без додавання фону"
                  : language === 'RU'
                  ? "Автоматическое оптическое распознавание коммутаторов, заметок, связей и портов без добавления фона"
                  : "Automatic optical recognition of switches, notes, links and ports without adding background"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-4">
          
          {/* Top Form Fields: Name & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-950/40 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                {language === 'UA' ? "Назва карти" : language === 'RU' ? "Название карты" : "Map Name"} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={mapName}
                onChange={(e) => setMapName(e.target.value)}
                placeholder={language === 'UA' ? "Введіть назву карти..." : language === 'RU' ? "Введите название карты..." : "Enter map name..."}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500 font-medium"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                {language === 'UA' ? "Категорія карти" : language === 'RU' ? "Категория карты" : "Map Category"} <span className="text-rose-500">*</span>
              </label>
              <select
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500 cursor-pointer"
              >
                <option value="uncategorized">
                  {language === 'UA' ? "Без категорії (Корінь)" : language === 'RU' ? "Без категории (Корень)" : "Uncategorized (Root)"}
                </option>
                {mapCategories.map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Progress / Status Bar */}
          {isAnalyzing && (
            <div className="p-4 bg-purple-50 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-800/40 rounded-xl space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-purple-700 dark:text-purple-300">
                <span className="flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-purple-600" />
                  {progressMsg}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="w-full h-2 bg-purple-200 dark:bg-purple-900/50 rounded-full overflow-hidden">
                <div
                  className="h-full bg-purple-600 transition-all duration-300 rounded-full"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex flex-col gap-2 p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl text-xs text-rose-800 dark:text-rose-200">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
                <div className="flex-1 space-y-1">
                  <div className="font-semibold text-rose-900 dark:text-rose-100">{errorMsg}</div>
                  {errorInfo?.reason && (
                    <div className="text-rose-700 dark:text-rose-300">
                      <span className="font-semibold">{language === 'UA' ? 'Причина: ' : language === 'RU' ? 'Причина: ' : 'Cause: '}</span>
                      <span>{errorInfo.reason}</span>
                    </div>
                  )}
                  {errorInfo?.recommendation && (
                    <div className="mt-1.5 p-2 bg-rose-100/70 dark:bg-rose-900/40 border border-rose-300/60 dark:border-rose-700/50 rounded-lg font-mono text-[11px] text-rose-900 dark:text-rose-200">
                      <span className="font-sans font-semibold block mb-0.5 text-[11px] text-rose-800 dark:text-rose-200">
                        {language === 'UA' ? 'Як виправити у Docker / VM:' : language === 'RU' ? 'Как исправить в Docker / VM:' : 'How to fix in Docker / VM:'}
                      </span>
                      <code className="select-all">{errorInfo.recommendation}</code>
                    </div>
                  )}
                </div>
              </div>

              {errorInfo?.details && (
                <details className="mt-1 text-[11px]">
                  <summary className="cursor-pointer text-rose-600 dark:text-rose-400 hover:underline font-medium select-none">
                    {language === 'UA' ? 'Технічні деталі (stderr / лог)' : language === 'RU' ? 'Технические детали (stderr / лог)' : 'Technical details (stderr / log)'}
                  </summary>
                  <pre className="mt-1.5 p-2 bg-slate-900 text-slate-100 rounded-lg overflow-x-auto max-h-36 whitespace-pre-wrap font-mono text-[10px]">
                    {errorInfo.details}
                  </pre>
                </details>
              )}
            </div>
          )}

          {/* Main 2-Column Section */}
          {!isAnalyzing && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:h-[calc(100%-110px)] lg:min-h-[380px]">
              
              {/* Left Column: Image Preview */}
              <div className="lg:col-span-5 flex flex-col bg-slate-50 dark:bg-slate-950/50 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-400">
                  <div className="flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>{language === 'UA' ? "Оригінал зображення" : language === 'RU' ? "Оригинал изображения" : "Original Image"}</span>
                  </div>
                  {imageFile && (
                    <span className="text-[11px] font-mono opacity-70">
                      {imageFile.name}
                    </span>
                  )}
                </div>
                <div className="flex-1 p-3 overflow-auto flex items-center justify-center bg-slate-100/50 dark:bg-slate-950/70">
                  {imagePreviewUrl ? (
                    <img
                      src={imagePreviewUrl}
                      alt="Map original preview"
                      className="max-w-full max-h-[460px] object-contain rounded-lg shadow-sm border border-slate-200 dark:border-slate-800"
                    />
                  ) : (
                    <div className="text-xs text-slate-400">
                      {language === 'UA' ? "Немає зображення для попереднього перегляду" : "No preview image"}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Recognized Elements & Inspector */}
              <div className="lg:col-span-7 flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                
                {/* Tabs bar */}
                <div className="flex items-center justify-between p-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab('nodes')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        activeTab === 'nodes'
                          ? 'bg-white dark:bg-slate-800 text-purple-600 dark:text-purple-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Server className="w-3.5 h-3.5" />
                      <span>{language === 'UA' ? "Хости" : language === 'RU' ? "Хосты" : "Hosts"} ({nodes.length})</span>
                      {hasUnconfirmedNodes && (
                        <span 
                          className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 ml-0.5"
                          title={language === 'UA' ? `Непідтверджених хостів: ${unconfirmedNodesCount}` : language === 'RU' ? `Неподтвержденных хостов: ${unconfirmedNodesCount}` : `Unconfirmed hosts: ${unconfirmedNodesCount}`}
                        >
                          !{unconfirmedNodesCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('notes')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        activeTab === 'notes'
                          ? 'bg-white dark:bg-slate-800 text-purple-600 dark:text-purple-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <StickyNote className="w-3.5 h-3.5" />
                      <span>{language === 'UA' ? "Нотатки" : language === 'RU' ? "Заметки" : "Notes"} ({notes.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('links')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        activeTab === 'links'
                          ? 'bg-white dark:bg-slate-800 text-purple-600 dark:text-purple-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Network className="w-3.5 h-3.5" />
                      <span>{language === 'UA' ? "Зв'язки" : language === 'RU' ? "Связи" : "Links"} ({links.length})</span>
                    </button>
                  </div>

                  {imagePreviewUrl && (
                    <button
                      type="button"
                      onClick={() => runRecognition(imagePreviewUrl, mapName)}
                      className="flex items-center gap-1 text-[11px] font-semibold text-purple-600 dark:text-purple-400 hover:underline cursor-pointer"
                      title={language === 'UA' ? "Повторити оптичне розпізнавання" : "Re-run recognition"}
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{language === 'UA' ? "Повторити аналіз" : language === 'RU' ? "Повторить анализ" : "Re-analyze"}</span>
                    </button>
                  )}
                </div>

                {/* Tab 1: Nodes list */}
                {activeTab === 'nodes' && (
                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                    {nodes.length > 0 && (
                      <div className="flex items-center justify-between pb-1 flex-wrap gap-2 border-b border-slate-100 dark:border-slate-800/80">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            {language === 'UA' ? "Виявлені хости" : language === 'RU' ? "Обнаруженные хосты" : "Detected Hosts"} ({nodes.length})
                          </span>
                          {hasUnconfirmedNodes ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                              {language === 'UA' ? `${unconfirmedNodesCount} не підтверджено` : language === 'RU' ? `${unconfirmedNodesCount} не подтверждено` : `${unconfirmedNodesCount} unconfirmed`}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>{language === 'UA' ? "Всі підтверджено" : language === 'RU' ? "Все подтверждены" : "All confirmed"}</span>
                            </span>
                          )}
                        </div>

                        {nodes.some(n => n.matchedDeviceId && !n.isConfirmed) && (
                          <button
                            type="button"
                            onClick={handleConfirmAllMatched}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-all shadow-xs cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{language === 'UA' ? "Підтвердити всі співпадіння" : language === 'RU' ? "Подтвердить все совпадения" : "Confirm all matches"}</span>
                          </button>
                        )}
                      </div>
                    )}

                    {nodes.length === 0 ? (
                      <div className="text-center py-12 text-xs text-slate-400">
                        {language === 'UA' ? "Хостів не виявлено" : language === 'RU' ? "Хостов не обнаружено" : "No hosts detected"}
                      </div>
                    ) : (
                      nodes.map((node, idx) => {
                        const isMatched = !!node.matchedDeviceId && !!node.matchedDevice;
                        const isConfirmed = !!node.isConfirmed;
                        const dev = node.matchedDevice;

                        return (
                          <div
                            key={idx}
                            className={`p-3.5 rounded-xl border transition-all ${
                              isConfirmed
                                ? isMatched
                                  ? 'bg-emerald-50/25 dark:bg-emerald-950/15 border-emerald-500/40 dark:border-emerald-500/30'
                                  : 'bg-amber-50/20 dark:bg-amber-950/15 border-amber-500/40 dark:border-amber-500/30'
                                : isMatched
                                ? 'bg-indigo-50/10 dark:bg-indigo-950/10 border-indigo-500/30 dark:border-indigo-500/20 shadow-2xs'
                                : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs"
                                  style={{ backgroundColor: node.detectedColor || '#10b981' }}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                      {node.label || `Host_${idx + 1}`}
                                    </span>
                                    {isMatched ? (
                                      isConfirmed ? (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                                          <CheckCircle2 className="w-3 h-3" />
                                          <span>{t.confirmedMatch || (language === 'UA' ? "✓ Підтверджено" : language === 'RU' ? "✓ Подтверждено" : "✓ Confirmed")}</span>
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30 shrink-0">
                                          <CheckCircle2 className="w-3 h-3" />
                                          <span>{t.matchedWithDb || (language === 'UA' ? "Співпало з базою" : language === 'RU' ? "Совпало с базой" : "Matched with DB")}</span>
                                        </span>
                                      )
                                    ) : (
                                      isConfirmed ? (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                                          <CheckCircle2 className="w-3 h-3" />
                                          <span>{language === 'UA' ? "✓ Підтверджено (Новий)" : language === 'RU' ? "✓ Подтверждено (Новый)" : "✓ Confirmed (New)"}</span>
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                                          <AlertCircle className="w-3 h-3" />
                                          <span>{language === 'UA' ? "Очікує вибору світча" : language === 'RU' ? "Ожидает выбора свитча" : "Select switch"}</span>
                                        </span>
                                      )
                                    )}
                                  </div>

                                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                                    <span>
                                      {language === 'UA' ? "Положення" : language === 'RU' ? "Положение" : "Pos"}: X={Math.round(node.x)}, Y={Math.round(node.y)}
                                    </span>
                                    {node.rawOcrText && node.rawOcrText !== node.label && (
                                      <span className="truncate max-w-[200px]" title={node.rawOcrText}>
                                        OCR: "{node.rawOcrText}"
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleDeleteNode(idx)}
                                className="text-slate-400 hover:text-rose-500 p-1 rounded transition-colors"
                                title={language === 'UA' ? "Видалити цей хост" : "Delete host"}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>

                            {/* Switch Link Info & Action Buttons */}
                            <div className="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                              {isMatched && dev ? (
                                <div className="flex flex-wrap items-center justify-between gap-2 bg-white/70 dark:bg-slate-900/70 p-2 rounded-lg border border-slate-200 dark:border-slate-800">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Server className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <div className="min-w-0 text-xs">
                                      <span className="font-bold text-slate-900 dark:text-slate-100 truncate block">
                                        {dev.name}
                                      </span>
                                      <span className="text-[11px] text-slate-500 font-mono">
                                        {dev.ip ? `IP: ${dev.ip}` : (language === 'UA' ? 'Без IP' : 'No IP')} {dev.model ? `• [${dev.model}]` : ''}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {!isConfirmed ? (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => handleConfirmNode(idx)}
                                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                                        >
                                          <Check className="w-3.5 h-3.5" />
                                          <span>{t.confirmMatch || (language === 'UA' ? "Підтвердити" : language === 'RU' ? "Подтвердить" : "Confirm")}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => { setActivePickerNodeIdx(idx); setPickerSearchQuery(''); }}
                                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition-all cursor-pointer"
                                        >
                                          {t.changeSwitch || (language === 'UA' ? "Змінити" : language === 'RU' ? "Изменить" : "Change")}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleUnlinkNode(idx)}
                                          className="px-2 py-1 text-slate-400 hover:text-rose-500 rounded text-xs transition-colors cursor-pointer"
                                          title={t.unlinkSwitch || (language === 'UA' ? "Не прив'язувати" : "Do not link")}
                                        >
                                          <Unlink className="w-3.5 h-3.5" />
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => { setActivePickerNodeIdx(idx); setPickerSearchQuery(''); }}
                                          className="px-2 py-1 text-purple-600 dark:text-purple-400 hover:underline text-xs font-semibold cursor-pointer"
                                        >
                                          {t.changeSwitch || (language === 'UA' ? "Змінити комутатор" : language === 'RU' ? "Изменить коммутатор" : "Change switch")}
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs text-slate-500">
                                      {isConfirmed 
                                        ? (language === 'UA' ? "Хост буде створено без прив'язки до бази" : language === 'RU' ? "Хост будет создан без привязки к базе" : "Host will be created standalone without DB link")
                                        : (language === 'UA' ? "Пристрій не знайдено автоматично. Оберіть світч для прив'язки:" : language === 'RU' ? "Устройство не найдено автоматически. Выберите свитч для привязки:" : "Device not auto-matched. Select switch to attach:")}
                                    </span>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {!isConfirmed && (
                                        <button
                                          type="button"
                                          onClick={() => { setActivePickerNodeIdx(idx); setPickerSearchQuery(node.rawOcrText || ''); }}
                                          className="px-3.5 py-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-purple-500/20 flex items-center gap-1.5 cursor-pointer"
                                        >
                                          <Search className="w-3.5 h-3.5" />
                                          <span>{language === 'UA' ? "Обрати світч для прив'язки..." : language === 'RU' ? "Выбрать свитч для привязки..." : "Attach switch..."}</span>
                                        </button>
                                      )}
                                      {!isConfirmed ? (
                                        <button
                                          type="button"
                                          onClick={() => handleConfirmNode(idx)}
                                          className="px-2.5 py-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer"
                                          title={language === 'UA' ? "Створити як новий хост без прив'язки" : "Create as standalone host without switch"}
                                        >
                                          <Check className="w-3.5 h-3.5 text-slate-400" />
                                          <span>{language === 'UA' ? "Залишити як новий" : language === 'RU' ? "Оставить как новый" : "Keep as new"}</span>
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => { setActivePickerNodeIdx(idx); setPickerSearchQuery(node.rawOcrText || ''); }}
                                          className="px-2 py-1 text-purple-600 dark:text-purple-400 hover:underline text-xs font-semibold cursor-pointer"
                                        >
                                          {t.changeSwitch || (language === 'UA' ? "Прив'язати до комутатора" : "Link to switch")}
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {/* Suggested devices chips */}
                                  {node.suggestedDevices && node.suggestedDevices.length > 0 && (
                                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                      <span className="text-[11px] text-slate-400 font-medium">
                                        {t.suggestedCandidates || (language === 'UA' ? "Схожі пристрої:" : language === 'RU' ? "Похожие устройства:" : "Suggested:")}
                                      </span>
                                      {node.suggestedDevices.map(sDev => (
                                        <button
                                          key={sDev.id}
                                          type="button"
                                          onClick={() => handleSelectDeviceForNode(idx, sDev)}
                                          className="px-2 py-0.5 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 dark:bg-slate-800 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400 border border-slate-200 dark:border-slate-700 rounded-md text-[11px] text-slate-700 dark:text-slate-300 transition-colors cursor-pointer flex items-center gap-1"
                                        >
                                          <span>+ {sDev.name}</span>
                                          {sDev.ip && <span className="font-mono text-[10px] text-slate-400">({sDev.ip})</span>}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Tab 2: Notes list */}
                {activeTab === 'notes' && (
                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {notes.length === 0 ? (
                      <div className="text-center py-12 text-xs text-slate-400">
                        {language === 'UA' ? "Нотаток не знайдено" : language === 'RU' ? "Заметок не найдено" : "No notes found"}
                      </div>
                    ) : (
                      notes.map((note, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between p-3 bg-amber-50/30 dark:bg-amber-950/15 border border-amber-200/60 dark:border-amber-800/40 rounded-xl text-xs"
                        >
                          <div className="space-y-1 min-w-0 pr-2">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {note.text}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              X={Math.round(note.x)}, Y={Math.round(note.y)} ({Math.round(note.width || 220)}x{Math.round(note.height || 60)})
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteNote(idx)}
                            className="text-slate-400 hover:text-rose-500 p-1 rounded transition-colors"
                            title={language === 'UA' ? "Видалити цю нотатку" : "Delete note"}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Tab 3: Links list */}
                {activeTab === 'links' && (
                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                    {/* Links Toolbar */}
                    <div className="flex items-center justify-between pb-1 flex-wrap gap-2 border-b border-slate-100 dark:border-slate-800/80">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          {language === 'UA' ? "З'єднання між комутаторами" : language === 'RU' ? "Соединения между коммутаторами" : "Switch Links"} ({links.length})
                        </span>
                      </div>

                      {!isAddingNewLink && editingLinkIdx === null && (
                        <button
                          type="button"
                          onClick={handleStartAddLink}
                          disabled={nodes.length < 2}
                          className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white rounded-lg transition-all shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{language === 'UA' ? "Додати з'єднання" : language === 'RU' ? "Добавить соединение" : "Add Link"}</span>
                        </button>
                      )}
                    </div>

                    {/* New Link Creation Form */}
                    {isAddingNewLink && (
                      <div className="p-3.5 bg-purple-50/60 dark:bg-purple-950/30 border border-purple-300 dark:border-purple-700/60 rounded-xl space-y-3 shadow-xs animate-in fade-in duration-150">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
                            <Plus className="w-3.5 h-3.5" />
                            <span>{language === 'UA' ? "Створення нового з'єднання" : language === 'RU' ? "Создание нового соединения" : "Create New Link"}</span>
                          </span>
                          <button
                            type="button"
                            onClick={handleCancelLinkEdit}
                            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* From Host & Port */}
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                              {language === 'UA' ? "Хост А (Джерело)" : language === 'RU' ? "Хост А (Источник)" : "Host A (Source)"}
                            </label>
                            <select
                              value={linkFromIdx}
                              onChange={(e) => setLinkFromIdx(Number(e.target.value))}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
                            >
                              {nodes.map((n, i) => (
                                <option key={i} value={i}>{n.label || `Host ${i + 1}`}</option>
                              ))}
                            </select>
                            <div className="pt-1">
                              <label className="text-[10px] text-slate-500 font-medium">
                                {language === 'UA' ? "Порт Хоста А" : language === 'RU' ? "Порт Хоста А" : "Host A Port"}
                              </label>
                              <input
                                type="text"
                                value={linkFromPort}
                                onChange={(e) => setLinkFromPort(e.target.value)}
                                placeholder="e.g. 1, ge1/0/1, 24(F)"
                                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
                              />
                            </div>
                          </div>

                          {/* To Host & Port */}
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                              {language === 'UA' ? "Хост Б (Призначення)" : language === 'RU' ? "Хост Б (Назначение)" : "Host B (Target)"}
                            </label>
                            <select
                              value={linkToIdx}
                              onChange={(e) => setLinkToIdx(Number(e.target.value))}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
                            >
                              {nodes.map((n, i) => (
                                <option key={i} value={i}>{n.label || `Host ${i + 1}`}</option>
                              ))}
                            </select>
                            <div className="pt-1">
                              <label className="text-[10px] text-slate-500 font-medium">
                                {language === 'UA' ? "Порт Хоста Б" : language === 'RU' ? "Порт Хоста Б" : "Host B Port"}
                              </label>
                              <input
                                type="text"
                                value={linkToPort}
                                onChange={(e) => setLinkToPort(e.target.value)}
                                placeholder="e.g. 2, 28, 1(C)"
                                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Medium, Speed & Style */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              {language === 'UA' ? "Тип з'єднання" : language === 'RU' ? "Тип соединения" : "Medium / Type"}
                            </label>
                            <select
                              value={linkMedium}
                              onChange={(e) => {
                                const med = e.target.value as MediumType;
                                setLinkMedium(med);
                                setLinkCustomStyle(med === 'optics' ? 'dashed' : 'solid');
                              }}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                            >
                              <option value="optics">{language === 'UA' ? "Оптика (Fiber)" : language === 'RU' ? "Оптика (Fiber)" : "Fiber (Optics)"}</option>
                              <option value="twisted_pair">{language === 'UA' ? "Вита пара (Copper)" : language === 'RU' ? "Витая пара (Copper)" : "Copper (Twisted Pair)"}</option>
                              <option value="wireless">{language === 'UA' ? "Бездротове (Wireless)" : language === 'RU' ? "Беспроводное (Wireless)" : "Wireless"}</option>
                              <option value="gpon">GPON</option>
                              <option value="epon">EPON</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              {language === 'UA' ? "Швидкість" : language === 'RU' ? "Скорость" : "Speed"}
                            </label>
                            <select
                              value={linkSpeed}
                              onChange={(e) => setLinkSpeed(e.target.value as LinkSpeed)}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                            >
                              <option value="100M">100 Mbps</option>
                              <option value="1G">1 Gbps</option>
                              <option value="2.5G">2.5 Gbps</option>
                              <option value="10G">10 Gbps</option>
                              <option value="40G">40 Gbps</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              {language === 'UA' ? "Стиль лінії" : language === 'RU' ? "Стиль линии" : "Line Style"}
                            </label>
                            <select
                              value={linkCustomStyle}
                              onChange={(e) => setLinkCustomStyle(e.target.value as 'solid' | 'dashed')}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                            >
                              <option value="dashed">{language === 'UA' ? "Пунктир (Dashed)" : language === 'RU' ? "Пунктир (Dashed)" : "Dashed"}</option>
                              <option value="solid">{language === 'UA' ? "Суцільна (Solid)" : language === 'RU' ? "Сплошная (Solid)" : "Solid"}</option>
                            </select>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-purple-200 dark:border-purple-800/40">
                          <button
                            type="button"
                            onClick={handleCancelLinkEdit}
                            className="px-3 py-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            {language === 'UA' ? "Скасувати" : language === 'RU' ? "Отмена" : "Cancel"}
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveLinkEdit}
                            className="px-3.5 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{language === 'UA' ? "Додати з'єднання" : language === 'RU' ? "Добавить соединение" : "Add Link"}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Links List */}
                    {links.length === 0 && !isAddingNewLink ? (
                      <div className="text-center py-12 text-xs text-slate-400">
                        {language === 'UA' ? "З'язків не виявлено" : language === 'RU' ? "Связей не обнаружено" : "No links detected"}
                      </div>
                    ) : (
                      links.map((link, idx) => {
                        const fromNode = nodes.find(n => n.tempId === link.fromTempId) || nodes[link.fromNodeIdx];
                        const toNode = nodes.find(n => n.tempId === link.toTempId) || nodes[link.toNodeIdx];
                        const fromLabel = fromNode?.label || (typeof link.fromNodeIdx === 'number' ? `Host ${link.fromNodeIdx + 1}` : 'Host');
                        const toLabel = toNode?.label || (typeof link.toNodeIdx === 'number' ? `Host ${link.toNodeIdx + 1}` : 'Host');

                        // Is this link currently being edited?
                        if (editingLinkIdx === idx) {
                          return (
                            <div key={idx} className="p-3.5 bg-purple-50/60 dark:bg-purple-950/30 border border-purple-300 dark:border-purple-700/60 rounded-xl space-y-3 shadow-xs">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
                                  <Edit2 className="w-3.5 h-3.5" />
                                  <span>{language === 'UA' ? "Редагування з'єднання" : language === 'RU' ? "Редактирование соединения" : "Edit Link"} #{idx + 1}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={handleCancelLinkEdit}
                                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {/* From Host & Port */}
                                <div className="space-y-1">
                                  <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                    {language === 'UA' ? "Хост А (Джерело)" : language === 'RU' ? "Хост А (Источник)" : "Host A (Source)"}
                                  </label>
                                  <select
                                    value={linkFromIdx}
                                    onChange={(e) => setLinkFromIdx(Number(e.target.value))}
                                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
                                  >
                                    {nodes.map((n, i) => (
                                      <option key={i} value={i}>{n.label || `Host ${i + 1}`}</option>
                                    ))}
                                  </select>
                                  <div className="pt-1">
                                    <label className="text-[10px] text-slate-500 font-medium">
                                      {language === 'UA' ? "Порт Хоста А" : language === 'RU' ? "Порт Хоста А" : "Host A Port"}
                                    </label>
                                    <input
                                      type="text"
                                      value={linkFromPort}
                                      onChange={(e) => setLinkFromPort(e.target.value)}
                                      placeholder="e.g. 1, ge1/0/1, 24(F)"
                                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
                                    />
                                  </div>
                                </div>

                                {/* To Host & Port */}
                                <div className="space-y-1">
                                  <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                    {language === 'UA' ? "Хост Б (Призначення)" : language === 'RU' ? "Хост Б (Назначение)" : "Host B (Target)"}
                                  </label>
                                  <select
                                    value={linkToIdx}
                                    onChange={(e) => setLinkToIdx(Number(e.target.value))}
                                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
                                  >
                                    {nodes.map((n, i) => (
                                      <option key={i} value={i}>{n.label || `Host ${i + 1}`}</option>
                                    ))}
                                  </select>
                                  <div className="pt-1">
                                    <label className="text-[10px] text-slate-500 font-medium">
                                      {language === 'UA' ? "Порт Хоста Б" : language === 'RU' ? "Порт Хоста Б" : "Host B Port"}
                                    </label>
                                    <input
                                      type="text"
                                      value={linkToPort}
                                      onChange={(e) => setLinkToPort(e.target.value)}
                                      placeholder="e.g. 2, 28, 1(C)"
                                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-purple-500"
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Medium, Speed & Style */}
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                    {language === 'UA' ? "Тип з'єднання" : language === 'RU' ? "Тип соединения" : "Medium / Type"}
                                  </label>
                                  <select
                                    value={linkMedium}
                                    onChange={(e) => {
                                      const med = e.target.value as MediumType;
                                      setLinkMedium(med);
                                      setLinkCustomStyle(med === 'optics' ? 'dashed' : 'solid');
                                    }}
                                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                                  >
                                    <option value="optics">{language === 'UA' ? "Оптика (Fiber)" : language === 'RU' ? "Оптика (Fiber)" : "Fiber (Optics)"}</option>
                                    <option value="twisted_pair">{language === 'UA' ? "Вита пара (Copper)" : language === 'RU' ? "Витая пара (Copper)" : "Copper (Twisted Pair)"}</option>
                                    <option value="wireless">{language === 'UA' ? "Бездротове (Wireless)" : language === 'RU' ? "Беспроводное (Wireless)" : "Wireless"}</option>
                                    <option value="gpon">GPON</option>
                                    <option value="epon">EPON</option>
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                    {language === 'UA' ? "Швидкість" : language === 'RU' ? "Скорость" : "Speed"}
                                  </label>
                                  <select
                                    value={linkSpeed}
                                    onChange={(e) => setLinkSpeed(e.target.value as LinkSpeed)}
                                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                                  >
                                    <option value="100M">100 Mbps</option>
                                    <option value="1G">1 Gbps</option>
                                    <option value="2.5G">2.5 Gbps</option>
                                    <option value="10G">10 Gbps</option>
                                    <option value="40G">40 Gbps</option>
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                    {language === 'UA' ? "Стиль лінії" : language === 'RU' ? "Стиль линии" : "Line Style"}
                                  </label>
                                  <select
                                    value={linkCustomStyle}
                                    onChange={(e) => setLinkCustomStyle(e.target.value as 'solid' | 'dashed')}
                                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                                  >
                                    <option value="dashed">{language === 'UA' ? "Пунктир (Dashed)" : language === 'RU' ? "Пунктир (Dashed)" : "Dashed"}</option>
                                    <option value="solid">{language === 'UA' ? "Суцільна (Solid)" : language === 'RU' ? "Сплошная (Solid)" : "Solid"}</option>
                                  </select>
                                </div>
                              </div>

                              {/* Actions */}
                              <div className="flex items-center justify-end gap-2 pt-2 border-t border-purple-200 dark:border-purple-800/40">
                                <button
                                  type="button"
                                  onClick={handleCancelLinkEdit}
                                  className="px-3 py-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                                >
                                  {language === 'UA' ? "Скасувати" : language === 'RU' ? "Отмена" : "Cancel"}
                                </button>
                                <button
                                  type="button"
                                  onClick={handleSaveLinkEdit}
                                  className="px-3.5 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{language === 'UA' ? "Зберегти" : language === 'RU' ? "Сохранить" : "Save"}</span>
                                </button>
                              </div>
                            </div>
                          );
                        }

                        const isOptics = (link.medium === 'optics' || link.customStyle === 'dashed');
                        return (
                          <div
                            key={idx}
                            className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-xl text-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all"
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                              <span className="font-bold text-slate-800 dark:text-slate-200 truncate max-w-[130px]" title={fromLabel}>
                                {fromLabel}
                              </span>
                              {link.fromPort && (
                                <span className="text-[10px] px-1.5 py-0.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded font-mono font-bold">
                                  {link.fromPort}
                                </span>
                              )}
                              <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="font-bold text-slate-800 dark:text-slate-200 truncate max-w-[130px]" title={toLabel}>
                                {toLabel}
                              </span>
                              {link.toPort && (
                                <span className="text-[10px] px-1.5 py-0.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded font-mono font-bold">
                                  {link.toPort}
                                </span>
                              )}

                              {/* Badges */}
                              <div className="flex items-center gap-1.5 ml-1 flex-wrap">
                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                  isOptics
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                    : link.medium === 'wireless'
                                    ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700'
                                }`}>
                                  {isOptics
                                    ? (language === 'UA' ? 'Оптика' : language === 'RU' ? 'Оптика' : 'Fiber')
                                    : link.medium === 'wireless'
                                    ? (language === 'UA' ? 'Бездротове' : language === 'RU' ? 'Беспроводное' : 'Wireless')
                                    : (language === 'UA' ? 'Мідь' : language === 'RU' ? 'Медь' : 'Copper')}
                                </span>

                                {link.speed && (
                                  <span className="text-[10px] px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800/80 text-slate-500 rounded font-mono">
                                    {link.speed}
                                  </span>
                                )}

                                {link.customStyle && (
                                  <span className="text-[9px] px-1 py-0.5 bg-slate-100 dark:bg-slate-800/50 text-slate-400 rounded">
                                    {link.customStyle === 'dashed' ? 'Dashed' : 'Solid'}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0 ml-2">
                              <button
                                type="button"
                                onClick={() => handleStartEditLink(idx)}
                                className="text-slate-400 hover:text-purple-600 dark:hover:text-purple-400 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                title={language === 'UA' ? "Редагувати це з'єднання" : language === 'RU' ? "Редактировать это соединение" : "Edit link"}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLink(idx)}
                                className="text-slate-400 hover:text-rose-500 p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                title={language === 'UA' ? "Видалити це з'єднання" : language === 'RU' ? "Удалить это соединение" : "Delete link"}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

              </div>
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            {t.cancel || 'Скасувати'}
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
            {hasUnconfirmedNodes && nodes.length > 0 && (
              <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 px-3 py-1.5 rounded-xl font-medium animate-pulse">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {language === 'UA'
                    ? `Підтвердіть або оберіть усі хости (залишилось: ${unconfirmedNodesCount})`
                    : language === 'RU'
                    ? `Подтвердите или выберите все хосты (осталось: ${unconfirmedNodesCount})`
                    : `Confirm or select all hosts (${unconfirmedNodesCount} remaining)`}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleSaveMap}
              disabled={!canCreateMap}
              title={
                hasUnconfirmedNodes
                  ? (language === 'UA' ? `Необхідно підтвердити всі хости (${unconfirmedNodesCount} непідтверджених)` : language === 'RU' ? `Необходимо подтвердить все хосты (${unconfirmedNodesCount} неподтвержденных)` : `All hosts must be confirmed (${unconfirmedNodesCount} unconfirmed)`)
                  : undefined
              }
              className="flex items-center gap-2 px-5 py-2 text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl shadow-lg shadow-purple-500/25 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{language === 'UA' ? "Створення карти..." : language === 'RU' ? "Создание карты..." : "Creating map..."}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {language === 'UA'
                      ? `Створити карту (${nodes.length} хостів, ${notes.length} нотаток)`
                      : language === 'RU'
                      ? `Создать карту (${nodes.length} хостов, ${notes.length} заметок)`
                      : `Create map (${nodes.length} hosts, ${notes.length} notes)`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>

      {/* Searchable Switch Picker Modal */}
      {activePickerNodeIdx !== null && activePickerNodeIdx < nodes.length && (() => {
        const currentNode = nodes[activePickerNodeIdx];
        const q = pickerSearchQuery.trim().toLowerCase();

        // Switches already present on this map (other than current node)
        const mapSwitches = Array.from(
          new Set(
            nodes
              .filter((_, i) => i !== activePickerNodeIdx && !!_.matchedDeviceId)
              .map(n => n.matchedDeviceId)
          )
        )
          .map(id => devices.find(d => d.id === id))
          .filter(Boolean) as Device[];

        // Suggested candidate devices for this node
        const suggestedList = [
          currentNode.matchedDevice,
          ...(currentNode.suggestedDevices || [])
        ].filter(Boolean) as Device[];

        // Smart DB search: any separators, partial words, small typos (e.g. "att-ngu-hostel1-et1-sw1")
        const dbFiltered = q
          ? smartSearchDevices(q, devices, 40)
          : devices.slice(0, 10);

        return (
          <div className="fixed inset-0 z-[600] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-2 sm:p-4 animate-fade-in select-none">
            <div className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden text-slate-800 dark:text-slate-100">
              
              {/* Header */}
              <div className="shrink-0 flex items-center justify-between gap-2 p-3.5 sm:p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {t.linkToSwitch || (language === 'UA' ? "Прив'язка до комутатора" : "Link to switch")}
                    </h3>
                    <p className="text-[11px] text-slate-500 truncate">
                      {language === 'UA' ? "Хост" : "Host"}: <span className="font-semibold text-slate-700 dark:text-slate-300">{currentNode.label}</span>
                      {currentNode.rawOcrText && currentNode.rawOcrText !== currentNode.label && ` (OCR: "${currentNode.rawOcrText}")`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePickerNodeIdx(null)}
                  className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Search Bar */}
              <div className="shrink-0 p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoFocus
                    value={pickerSearchQuery}
                    onChange={(e) => setPickerSearchQuery(e.target.value)}
                    placeholder={t.searchSwitchPlaceholder || (language === 'UA' ? "Пошук комутатора за назвою, IP або моделлю..." : "Search switch by name, IP, or model...")}
                    className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              </div>

              {/* Options Body */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3 divide-y divide-slate-100 dark:divide-slate-800/60">
                
                {/* 1. Unlink / New Host Option */}
                <div>
                  <button
                    type="button"
                    onClick={() => handleSelectDeviceForNode(activePickerNodeIdx, null)}
                    className="w-full text-left p-2.5 rounded-xl border border-dashed border-amber-300 dark:border-amber-700/60 bg-amber-50/40 dark:bg-amber-950/20 hover:bg-amber-100/50 dark:hover:bg-amber-900/40 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Unlink className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
                          {t.autoNotLinked || (language === 'UA' ? "Створити як новий хост (без прив'язки)" : "Create as new host (not linked)")}
                        </div>
                        <div className="text-[11px] text-amber-600/80 dark:text-amber-400/80">
                          {language === 'UA' ? "Буде створено самостійний хост на карті" : "Standalone host on map"}
                        </div>
                      </div>
                    </div>
                    {!currentNode.matchedDeviceId && (
                      <Check className="w-4 h-4 text-amber-600 shrink-0" />
                    )}
                  </button>
                </div>

                {/* 2. Detected & Suggested Switches */}
                {suggestedList.length > 0 && !q && (
                  <div className="pt-3 space-y-1.5">
                    <div className="text-[11px] font-bold uppercase text-slate-400 tracking-wider flex items-center gap-1 px-1">
                      <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                      <span>{t.detectedSwitch || (language === 'UA' ? "Оприділений або рекомендований комутатор" : "Detected or recommended switch")}</span>
                    </div>
                    {suggestedList.map(dev => {
                      const isCurrent = currentNode.matchedDeviceId === dev.id;
                      return (
                        <button
                          key={dev.id}
                          type="button"
                          onClick={() => handleSelectDeviceForNode(activePickerNodeIdx, dev)}
                          className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                            isCurrent
                              ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-400 dark:border-purple-600'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-purple-300 dark:hover:border-purple-700 hover:bg-purple-50/20'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {dev.name}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {dev.ip ? `IP: ${dev.ip}` : 'No IP'} {dev.model ? `• [${dev.model}]` : ''}
                            </div>
                          </div>
                          {isCurrent && <Check className="w-4 h-4 text-purple-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* 3. Existing Switches on this Map */}
                {mapSwitches.length > 0 && !q && (
                  <div className="pt-3 space-y-1.5">
                    <div className="text-[11px] font-bold uppercase text-slate-400 tracking-wider flex items-center gap-1 px-1">
                      <Network className="w-3.5 h-3.5 text-indigo-500" />
                      <span>{t.currentMapSwitches || (language === 'UA' ? "Комутатори з цієї карти" : "Switches on this map")}</span>
                    </div>
                    {mapSwitches.map(dev => (
                      <button
                        key={dev.id}
                        type="button"
                        onClick={() => handleSelectDeviceForNode(activePickerNodeIdx, dev)}
                        className="w-full text-left p-2.5 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/20 transition-all flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {dev.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {dev.ip ? `IP: ${dev.ip}` : 'No IP'} {dev.model ? `• [${dev.model}]` : ''}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* 4. Full DB Search Results */}
                <div className="pt-3 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase text-slate-400 tracking-wider px-1">
                    {q 
                      ? `${language === 'UA' ? "Результати пошуку" : "Search results"} (${dbFiltered.length})` 
                      : (t.allDbSwitches || (language === 'UA' ? "База обладнання" : "Equipment database"))}
                  </div>
                  {dbFiltered.length === 0 ? (
                    <div className="text-center py-6 text-xs text-slate-400">
                      {t.noSwitchesFound || (language === 'UA' ? "Комутаторів не знайдено" : "No switches found")}
                    </div>
                  ) : (
                    dbFiltered.map(dev => {
                      const isCurrent = currentNode.matchedDeviceId === dev.id;
                      return (
                        <button
                          key={dev.id}
                          type="button"
                          onClick={() => handleSelectDeviceForNode(activePickerNodeIdx, dev)}
                          className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                            isCurrent
                              ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-400 dark:border-purple-600'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-purple-300 dark:hover:border-purple-700 hover:bg-slate-50 dark:hover:bg-slate-850'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {dev.name}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {dev.ip ? `IP: ${dev.ip}` : 'No IP'} {dev.model ? `• [${dev.model}]` : ''}
                            </div>
                          </div>
                          {isCurrent && <Check className="w-4 h-4 text-purple-600 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>

              </div>

              {/* Footer */}
              <div className="shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActivePickerNodeIdx(null)}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {t.close || (language === 'UA' ? "Закрити" : "Close")}
                </button>
              </div>

            </div>
          </div>
        );
      })()}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : null;
};
