import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { NetworkMap, MapNode, MapLink, VisualNote, MapZone, Device, PortStatus } from '../types';
import { useAuth } from '../context/AuthContext';
import { getTranslation } from '../i18n';
import {
  groupDevicesByCategory,
  categorizeDevice,
  categorizeCustomerSubcategory,
  getCustomerSubcategoryLabel,
  CUSTOMER_SUBCATEGORY_ORDER,
} from '../utils/categorization';
import { formatNoteLineBreaks, hasCustomNoteSize, NOTE_MIN_HEIGHT, NOTE_MIN_WIDTH } from '../utils/noteUtils';
import { useIsMobile } from '../utils/useIsMobile';
import {
  CanvasElementsThemeMode,
  getCanvasElementsThemeStorageKey,
  resolveInitialCanvasElementsTheme,
} from '../utils/canvasTheme';
import {
  estimateNodeContentSize,
  formatUpsSubtitle,
  getBottomHandlePosition,
  getShapeBorderAnchor,
  getShapeLayoutMetrics,
  getSideAnchorPoint,
  getZoomPresentationMetrics,
} from '../utils/nodeGeometry';
import { calculateUpsMetrics, formatDurationHm, getUpsConnectedHosts, resolveEffectiveUpsCharger } from '../utils/upsTelemetry';
import { computeLinkCrossings, buildPolylinePathWithBridges, LinkCrossingInput } from '../utils/linkCrossings';
import { computeLinkBadgeLayouts, NodeObstacleRect, BadgeLayoutLinkInput } from '../utils/linkBadgeLayout';
import { computeRepeatLayout } from '../utils/bgRepeatLayout';
import { mergeMapConflict } from '../utils/mapMerge';
import { computeSmartSnap, AlignmentGuideLine, SpacingTick, NodeRect } from '../utils/smartGuides';
import { TopologyNode } from './TopologyNode';
import { MapNote, NoteResizeHandle } from './MapNote';
import { SmartNodePopover } from './SmartNodePopover';
import {
  LinkPortBadge,
  getDirectionAngleDeg,
  getLinkBadgeDimensions,
  getCompactLinkBadgeText,
  getCompactLinkBadgeDimensions,
} from './LinkPortBadge';
import { LinkModal } from './modals/LinkModal';
import { NoteModal } from './modals/NoteModal';
import { NoteViewerModal } from './modals/NoteViewerModal';
import { ZoneModal } from './modals/ZoneModal';
import { BackgroundModal, generateOSMStitchedBase64, convertImgToBase64 } from './modals/BackgroundModal';
import { NodeEditModal } from './modals/NodeEditModal';
import { UpsModal } from './modals/UpsModal';
import { PonOpticModal } from './modals/PonOpticModal';
import { CustomerModal } from './modals/CustomerModal';
import { DownloadMapModal } from './modals/DownloadMapModal';
import {
  Plus, Network, StickyNote, Image as ImageIcon, ZoomIn, ZoomOut,
  Maximize, Lock, Unlock, ShieldAlert, Layers, Search, ChevronDown, ChevronRight, Activity, Clock, X,
  Copy, Check, Info, Download, AlertCircle, Loader2, Edit, Pencil, Zap, BatteryCharging, AlertTriangle, UserCheck, SquareDashed, GitBranch,
  Sun, Moon, Monitor, Magnet
} from 'lucide-react';

const getEditModeStorageKey = (userId: string | undefined) =>
  `nettopo_maps_edit_mode_${userId || 'anon'}`;

const resolveInitialEditMode = (userId: string | undefined): boolean => {
  if (typeof window !== 'undefined' && userId) {
    try {
      return localStorage.getItem(getEditModeStorageKey(userId)) === 'true';
    } catch {
      return false;
    }
  }
  return false;
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#6366f1').replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map(c => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 99;
  const g = parseInt(full.slice(2, 4), 16) || 102;
  const b = parseInt(full.slice(4, 6), 16) || 241;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface NetworkMapCanvasProps {
  map: NetworkMap;
  canEdit?: boolean;
  canvasElementsTheme?: CanvasElementsThemeMode;
  onCanvasElementsThemeChange?: (mode: CanvasElementsThemeMode) => void;
  onUpdateMap: (updatedMap: NetworkMap) => void;
  onRegisterBatchAdd?: (fn: ((devs: Device[]) => void) | null) => void;
}

export const NetworkMapCanvas: React.FC<NetworkMapCanvasProps> = ({
  map,
  canEdit,
  canvasElementsTheme: canvasElementsThemeProp,
  onCanvasElementsThemeChange: onCanvasElementsThemeChangeProp,
  onUpdateMap: onUpdateMapProp,
  onRegisterBatchAdd,
}) => {
  const { user, language, devices, setDevices, canEditMap, getEffectiveCategoryAccess, token, globalSettings, theme, updatePreferences, globalShowGreenIndicator, showGreenStatusIndicator, autoFitMapOnOpen, highlightOverlaps, refreshData, demoMode, zabbixEnabled } = useAuth();
  const { isNarrowMobile } = useIsMobile();
  const autoFitMapOnOpenRef = useRef(autoFitMapOnOpen);
  autoFitMapOnOpenRef.current = autoFitMapOnOpen;
  const shouldShowGreenDot = globalShowGreenIndicator && showGreenStatusIndicator;
  const t = getTranslation(language);

  const lastLocalMapSaveAtRef = useRef<number>(0);
  const inFlightSavesRef = useRef<number>(0);
  const [saveStatusBanner, setSaveStatusBanner] = useState<{ type: 'retrying' | 'error'; text: string } | null>(null);
  const onUpdateMapPropRef = useRef(onUpdateMapProp);
  onUpdateMapPropRef.current = onUpdateMapProp;
  const onUpdateMap = useCallback((updatedMap: NetworkMap) => {
    lastLocalMapSaveAtRef.current = Date.now();
    onUpdateMapPropRef.current(updatedMap);
  }, []);

  const persistMapToServer = useCallback((updatedMap: NetworkMap, bodyOverride?: Record<string, any>) => {
    const baseMap = mapRef.current;
    const initialBaseRevision = typeof baseMap.revision === 'number' ? baseMap.revision : 1;
    lastLocalMapSaveAtRef.current = Date.now();
    mapRef.current = updatedMap;
    onUpdateMap(updatedMap);

    // In Live Demo Mode, keep edits strictly in browser sessionStorage without mutating the backend
    if (demoMode) {
      setSaveStatusBanner(null);
      return;
    }

    inFlightSavesRef.current += 1;

    const attemptSave = async (
      targetMap: NetworkMap,
      payload: Record<string, any>,
      baseRevision: number,
      conflictRetried: boolean,
      netRetried: boolean
    ): Promise<void> => {
      try {
        const res = await fetch(`/api/maps/${targetMap.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          cache: 'no-store',
          body: JSON.stringify({ ...payload, baseRevision }),
        });

        if (res.status === 409 && !conflictRetried) {
          const conflictData = await res.json().catch(() => ({}));
          const latestMap = conflictData?.latestMap as NetworkMap | undefined;
          if (latestMap) {
            const mergedMap = mergeMapConflict(baseMap, targetMap, latestMap);
            lastLocalMapSaveAtRef.current = Date.now();
            mapRef.current = mergedMap;
            onUpdateMapPropRef.current(mergedMap);
            const nextPayload = bodyOverride
              ? {
                  ...bodyOverride,
                  nodes: mergedMap.nodes,
                  links: mergedMap.links,
                  notes: mergedMap.notes,
                  zones: mergedMap.zones,
                }
              : mergedMap;
            return attemptSave(mergedMap, nextPayload, latestMap.revision ?? 1, true, netRetried);
          }
        }

        if (res.ok) {
          const savedMap: NetworkMap | null = await res.json().catch(() => null);
          lastLocalMapSaveAtRef.current = Date.now();
          setSaveStatusBanner(null);
          if (savedMap && savedMap.id === mapRef.current.id && inFlightSavesRef.current <= 1) {
            const synced = {
              ...mapRef.current,
              revision: savedMap.revision ?? mapRef.current.revision,
              updatedAt: savedMap.updatedAt || mapRef.current.updatedAt,
            };
            mapRef.current = synced;
            onUpdateMapPropRef.current(synced);
          }
          return;
        }

        throw new Error(`HTTP ${res.status}`);
      } catch {
        if (!netRetried) {
          setSaveStatusBanner({
            type: 'retrying',
            text: t.mapSaveRetrying || 'Save failed — retrying...',
          });
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return attemptSave(targetMap, payload, baseRevision, conflictRetried, true);
        }
        setSaveStatusBanner({
          type: 'error',
          text: t.mapSaveFailed || 'Failed to save map changes to server',
        });
      }
    };

    attemptSave(updatedMap, bodyOverride ?? updatedMap, initialBaseRevision, false, false)
      .finally(() => {
        inFlightSavesRef.current = Math.max(0, inFlightSavesRef.current - 1);
      });
  }, [onUpdateMap, token, demoMode, t.mapSaveRetrying, t.mapSaveFailed]);

  const [zoom, setZoom] = useState<number>(() => {
    if (autoFitMapOnOpen) return 1;
    const saved = localStorage.getItem(`nettopo_map_zoom_${map.id}`);
    return saved ? parseFloat(saved) : 1;
  });
  const [localCanvasElementsTheme, setLocalCanvasElementsTheme] = useState<CanvasElementsThemeMode>(() =>
    resolveInitialCanvasElementsTheme(user?.id, map)
  );
  useEffect(() => {
    if (!canvasElementsThemeProp) {
      setLocalCanvasElementsTheme(resolveInitialCanvasElementsTheme(user?.id, map));
    }
  }, [user?.id, map.id, canvasElementsThemeProp]);
  const canvasElementsTheme = canvasElementsThemeProp ?? localCanvasElementsTheme;
  const handleCanvasElementsThemeChange = (mode: CanvasElementsThemeMode) => {
    if (onCanvasElementsThemeChangeProp) {
      onCanvasElementsThemeChangeProp(mode);
      return;
    }
    setLocalCanvasElementsTheme(mode);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(getCanvasElementsThemeStorageKey(user?.id, map.id), mode);
      } catch {
        // ignore storage errors
      }
    }
  };
  const { isCompact: isCompactNodeZoom, isFarZoom, hideLinkBadges, nodeScale, strokeZoomFactor } = getZoomPresentationMetrics(zoom);
  const [pan, setPan] = useState<{ x: number; y: number }>(() => {
    if (autoFitMapOnOpen) return { x: 0, y: 0 };
    const saved = localStorage.getItem(`nettopo_map_pan_${map.id}`);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) { }
    }
    return { x: 0, y: 0 };
  });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;

  const [retryTrigger, setRetryTrigger] = useState<number>(0);
  const [detectedImgSize, setDetectedImgSize] = useState<{ [url: string]: { w: number; h: number } }>({});
  const mapRef = useRef(map);
  mapRef.current = map;
  const touchStateRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    startDist: number;
    startZoom: number;
    midX: number;
    midY: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startDist: 0,
    startZoom: 1,
    midX: 0,
    midY: 0,
  });
  const touchMovedRef = useRef<boolean>(false);
  const lastTouchPanAtRef = useRef<number>(0);

  // Auto-probe and persist real image natural dimensions immediately on map load
  useEffect(() => {
    const url = map.leafletSnapshot || map.bgImageUrl;
    if (!url || map.bgType !== 'image') return;

    let isMounted = true;
    const probeImg = new Image();
    probeImg.src = url;
    probeImg.onload = () => {
      if (!isMounted) return;
      const w = probeImg.naturalWidth;
      const h = probeImg.naturalHeight;
      if (w && h) {
        setDetectedImgSize(prev => ({ ...prev, [url]: { w, h } }));
        const latestMap = mapRef.current;
        if (latestMap.id === map.id && !latestMap.bgEnableCropAndZoom && (w !== latestMap.bgImageWidth || h !== latestMap.bgImageHeight)) {
          const bgPatch = { bgImageWidth: w, bgImageHeight: h };
          if (token && canEditMap(latestMap)) {
            persistMapToServer({ ...latestMap, ...bgPatch }, bgPatch);
          } else {
            onUpdateMap({ ...latestMap, ...bgPatch });
          }
        }
      }
    };

    return () => {
      isMounted = false;
    };
  }, [map.id, map.bgImageUrl, map.leafletSnapshot, map.bgType, map.bgEnableCropAndZoom, map.bgImageWidth, map.bgImageHeight, token, onUpdateMap, canEditMap]);

  // Auto-retry background generation when the browser comes back online
  useEffect(() => {
    const handleOnline = () => {
      setRetryTrigger(prev => prev + 1);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  const lastMapIdForSaveRef = useRef<string>(map.id);
  const pendingAutoFitMapIdRef = useRef<string | null>(autoFitMapOnOpen ? map.id : null);
  const autoFitViewportRef = useRef<{ mapId: string; zoom: number; panX: number; panY: number } | null>(null);
  const applyFitToContentRef = useRef<(isAutoFit?: boolean) => void>(() => {});

  // Load saved zoom/pan or run auto-fit when opening/switching maps
  useEffect(() => {
    nodeDOMSizesRef.current = {};
    setNodeDOMSizes({});

    if (autoFitMapOnOpenRef.current) {
      pendingAutoFitMapIdRef.current = map.id;
      autoFitViewportRef.current = null;

      let cancelled = false;
      let rafId1 = 0;
      let rafId2 = 0;
      let attempts = 0;

      const scheduleFit = () => {
        if (cancelled) return;
        const viewport = canvasRef.current;
        if ((!viewport || viewport.clientWidth === 0 || viewport.clientHeight === 0) && attempts < 5) {
          attempts += 1;
          rafId2 = requestAnimationFrame(scheduleFit);
          return;
        }
        if (mapRef.current.id === map.id) {
          applyFitToContentRef.current(true);
        }
      };

      // Wait two animation frames so canvas layout and node DOM measurements settle
      rafId1 = requestAnimationFrame(() => {
        if (cancelled) return;
        rafId2 = requestAnimationFrame(scheduleFit);
      });

      return () => {
        cancelled = true;
        if (rafId1) cancelAnimationFrame(rafId1);
        if (rafId2) cancelAnimationFrame(rafId2);
      };
    }

    pendingAutoFitMapIdRef.current = null;
    autoFitViewportRef.current = null;

    const savedZoom = localStorage.getItem(`nettopo_map_zoom_${map.id}`);
    const savedPan = localStorage.getItem(`nettopo_map_pan_${map.id}`);

    const nextZoom = savedZoom ? parseFloat(savedZoom) : 1;
    let nextPan = { x: 0, y: 0 };
    if (savedPan) {
      try {
        nextPan = JSON.parse(savedPan);
      } catch (e) {
        nextPan = { x: 0, y: 0 };
      }
    }
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  }, [map.id]);

  // Save zoom and pan to localStorage on user-driven change (without clobbering saved per-map viewport during map switches or initial auto-fit)
  useEffect(() => {
    if (!map?.id) return;
    if (lastMapIdForSaveRef.current !== map.id) {
      lastMapIdForSaveRef.current = map.id;
      return;
    }
    if (pendingAutoFitMapIdRef.current === map.id) {
      return;
    }
    const autoFitState = autoFitViewportRef.current;
    if (
      autoFitState &&
      autoFitState.mapId === map.id &&
      autoFitState.zoom === zoom &&
      autoFitState.panX === pan.x &&
      autoFitState.panY === pan.y
    ) {
      return;
    }
    autoFitViewportRef.current = null;
    try {
      localStorage.setItem(`nettopo_map_zoom_${map.id}`, zoom.toString());
      localStorage.setItem(`nettopo_map_pan_${map.id}`, JSON.stringify(pan));
    } catch {
      // ignore storage errors
    }
  }, [zoom, pan, map.id]);

  // Auto-generate map snapshot / background image base64 if it is missing
  useEffect(() => {
    if (!map || !map.id || !canEditMap(map)) return;

    const needsLeafletSnapshot = map.bgType === 'leaflet' && !map.leafletSnapshot;
    const needsImageSnapshot = map.bgType === 'image' && map.bgImageUrl && !map.leafletSnapshot;

    if (!needsLeafletSnapshot && !needsImageSnapshot) return;

    // Track generation to avoid duplicate concurrent run trigger
    const genKey = `nettopo_map_gen_${map.id}_${map.bgType}`;
    if ((window as any)[genKey]) return;
    (window as any)[genKey] = true;

    const runGeneration = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        console.warn('Network is offline, scheduling retry in 5s...');
        setTimeout(() => {
          setRetryTrigger(prev => prev + 1);
        }, 5000);
        delete (window as any)[genKey];
        return;
      }

      try {
        let finalSnapshot = '';
        if (needsLeafletSnapshot) {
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

          finalSnapshot = await generateOSMStitchedBase64(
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
        } else if (needsImageSnapshot && map.bgImageUrl) {
          finalSnapshot = await convertImgToBase64(map.bgImageUrl);
        }

        if (finalSnapshot) {
          let savedSnapshotUrl = finalSnapshot;
          try {
            const uploadRes = await fetch(`/api/maps/${map.id}/background`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`
              },
              body: JSON.stringify({ base64Data: finalSnapshot })
            });
            if (uploadRes.ok) {
              const uploadData = await uploadRes.json();
              if (uploadData.url) {
                savedSnapshotUrl = uploadData.url;
              }
            }
          } catch (uploadErr) {
            console.error('Failed to upload background snapshot to backend, falling back to base64:', uploadErr);
          }

          const latestMap = mapRef.current;
          if (latestMap.id === map.id) {
            const bgPatch = { leafletSnapshot: savedSnapshotUrl };
            persistMapToServer({ ...latestMap, ...bgPatch }, bgPatch);
          }
        }
      } catch (err) {
        console.error('Failed to auto-generate background snapshot, scheduling retry in 5s:', err);
        setTimeout(() => {
          setRetryTrigger(prev => prev + 1);
        }, 5000);
      } finally {
        delete (window as any)[genKey];
      }
    };

    const timer = setTimeout(() => {
      runGeneration();
    }, 1500);

    return () => clearTimeout(timer);
  }, [map?.id, map?.bgType, map?.bgImageUrl, map?.leafletSnapshot, map?.leafletCenter, map?.leafletZoom, map?.bgAspectRatio, onUpdateMap, token, retryTrigger]);

  const [isEditingEnabled, setIsEditingEnabled] = useState<boolean>(() => resolveInitialEditMode(user?.id));
  useEffect(() => {
    setIsEditingEnabled(resolveInitialEditMode(user?.id));
  }, [user?.id]);
  const isLocked = !isEditingEnabled || isNarrowMobile;
  const handleToggleEditMode = () => {
    setIsEditingEnabled((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        if (user?.id) {
          try {
            localStorage.setItem(getEditModeStorageKey(user.id), String(next));
          } catch {
            // ignore storage errors
          }
        }
        window.dispatchEvent(new CustomEvent('nettopo:edit-mode-changed', { detail: { enabled: next } }));
      }
      return next;
    });
  };
  const [focusKey, setFocusKey] = useState<number>(0);

  useEffect(() => {
    const handleFocus = () => {
      setFocusKey(prev => prev + 1);
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  // Smooth dragging local state
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const [draggedNoteId, setDraggedNoteId] = useState<string | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const mouseDownPosRef = useRef<{ x: number; y: number } | null>(null);

  // Smart Alignment Guides state (persisted in localStorage, enabled by default)
  const [smartGuidesEnabled, setSmartGuidesEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nettopo_smart_guides_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [activeSmartGuides, setActiveSmartGuides] = useState<{
    guides: AlignmentGuideLine[];
    spacingTicks: SpacingTick[];
  } | null>(null);
  const handleToggleSmartGuides = useCallback(() => {
    setSmartGuidesEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nettopo_smart_guides_enabled', String(next));
      } catch {
        // Ignore storage errors
      }
      if (!next) setActiveSmartGuides(null);
      return next;
    });
  }, []);

  // Multi-drag & Selection Box states
  const [multiDragDelta, setMultiDragDelta] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    initialPositions: Record<string, { x: number; y: number }>;
  } | null>(null);

  const [isBoxSelecting, setIsBoxSelecting] = useState(false);
  const [boxStartPos, setBoxStartPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [boxCurrentPos, setBoxCurrentPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const multiDragDeltaRef = useRef(multiDragDelta);
  multiDragDeltaRef.current = multiDragDelta;
  const dragPosRef = useRef(dragPos);
  dragPosRef.current = dragPos;
  const draggedNodeIdRef = useRef(draggedNodeId);
  draggedNodeIdRef.current = draggedNodeId;
  const draggedNoteIdRef = useRef(draggedNoteId);
  draggedNoteIdRef.current = draggedNoteId;

  // Popover state triggered by single left click
  const [activeNodePopoverId, setActiveNodePopoverId] = useState<string | null>(null);
  const [popoverTab, setPopoverTab] = useState<'ports' | 'pingLogs'>('ports');
  const [portsData, setPortsData] = useState<{ [host: string]: { loading: boolean; ports: PortStatus[]; updatedAt?: string } }>({});
  const [pingLogs, setPingLogs] = useState<any[]>([]);
  const lastFetchedPopoverIdRef = useRef<string | null>(null);

  // Connector line drafting state
  const [connectingFromNodeId, setConnectingFromNodeId] = useState<string | null>(null);
  const [connectingFromWaypoint, setConnectingFromWaypoint] = useState<{ linkId: string; index: number; x: number; y: number } | null>(null);
  const [mouseCanvasPos, setMouseCanvasPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Modal states
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [linkToEdit, setLinkToEdit] = useState<MapLink | null>(null);

  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [noteToEdit, setNoteToEdit] = useState<VisualNote | null>(null);
  const [viewerNoteId, setViewerNoteId] = useState<string | null>(null);
  const [noteResize, setNoteResize] = useState<{
    noteId: string;
    handle: NoteResizeHandle;
    startClientX: number;
    startClientY: number;
    isDynamic: boolean;
    scaleVal: number;
    initialRect: { x: number; y: number; width: number; height: number };
    currentRect: { x: number; y: number; width: number; height: number };
  } | null>(null);
  const noteResizeRef = useRef<typeof noteResize>(null);
  const [isZoneModalOpen, setIsZoneModalOpen] = useState(false);
  const [zoneToEdit, setZoneToEdit] = useState<MapZone | null>(null);
  const [zoneInteraction, setZoneInteraction] = useState<{
    mode: 'drag' | 'resize';
    zoneId: string;
    handle?: 'nw' | 'ne' | 'sw' | 'se';
    startClientX: number;
    startClientY: number;
    initialRect: { x: number; y: number; width: number; height: number };
    currentRect: { x: number; y: number; width: number; height: number };
  } | null>(null);

  // Selected canvas objects state (for single & multi selection)
  const [selectedObjectKeys, setSelectedObjectKeys] = useState<string[]>([]);

  const isSelected = (type: string, id: string) => selectedObjectKeys.includes(`${type}:${id}`);

  const handleSelectObject = (type: string, id: string, e?: React.MouseEvent) => {
    const key = `${type}:${id}`;
    if (e && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      setSelectedObjectKeys(prev =>
        prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
      );
    } else {
      setSelectedObjectKeys([key]);
    }
  };

  const [isNodeEditModalOpen, setIsNodeEditModalOpen] = useState(false);
  const [nodeToEdit, setNodeToEdit] = useState<MapNode | null>(null);
  const [isUpsModalOpen, setIsUpsModalOpen] = useState(false);
  const [upsToEdit, setUpsToEdit] = useState<MapNode | null>(null);
  const [isPonOpticModalOpen, setIsPonOpticModalOpen] = useState(false);
  const [ponOpticToEdit, setPonOpticToEdit] = useState<MapNode | null>(null);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [customerToEdit, setCustomerToEdit] = useState<Device | null>(null);

  const [isBgModalOpen, setIsBgModalOpen] = useState(false);
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);
  const [isHintCollapsed, setIsHintCollapsed] = useState<boolean>(() => {
    if (user && typeof user.hideSelectionHint === 'boolean') {
      return user.hideSelectionHint;
    }
    if (typeof window !== 'undefined') {
      return localStorage.getItem('nettopo_map_hide_selection_hint') === 'true';
    }
    return false;
  });

  // Sync isHintCollapsed with user.hideSelectionHint
  useEffect(() => {
    if (user && typeof user.hideSelectionHint === 'boolean') {
      setIsHintCollapsed(user.hideSelectionHint);
    }
  }, [user?.hideSelectionHint]);

  const [isBlinking, setIsBlinking] = useState(false);
  const [dropWarningToast, setDropWarningToast] = useState<string | null>(null);
  const [highlightEditBtn, setHighlightEditBtn] = useState(false);
  const dropWarningTimerRef = useRef<number | null>(null);
  const highlightEditTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (dropWarningTimerRef.current) window.clearTimeout(dropWarningTimerRef.current);
      if (highlightEditTimerRef.current) window.clearTimeout(highlightEditTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isHintCollapsed) return;

    const interval = setInterval(() => {
      let count = 0;
      setIsBlinking(true);
      const blinkTimer = setInterval(() => {
        count++;
        if (count >= 5) {
          setIsBlinking(false);
          clearInterval(blinkTimer);
        }
      }, 1000);

      return () => clearInterval(blinkTimer);
    }, 60000);

    return () => clearInterval(interval);
  }, [isHintCollapsed]);

  // Map Search state & focus
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const addMenuButtonRef = useRef<HTMLButtonElement>(null);
  const addMenuPortalRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [addMenuPos, setAddMenuPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        addMenuRef.current && !addMenuRef.current.contains(target) &&
        (!addMenuPortalRef.current || !addMenuPortalRef.current.contains(target))
      ) {
        setIsAddMenuOpen(false);
      }
    };
    const handleRepositionOrClose = () => setIsAddMenuOpen(false);
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', handleRepositionOrClose);
    const toolbarEl = toolbarRef.current;
    toolbarEl?.addEventListener('scroll', handleRepositionOrClose);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', handleRepositionOrClose);
      toolbarEl?.removeEventListener('scroll', handleRepositionOrClose);
    };
  }, []);

  const [isAddDeviceModalOpen, setIsAddDeviceModalOpen] = useState(false);
  const [addDeviceSearch, setAddDeviceSearch] = useState('');
  const [selectedAddDeviceIds, setSelectedAddDeviceIds] = useState<Set<string>>(new Set());
  const placedDeviceIds = useMemo(
    () => new Set(map.nodes.map(n => n.deviceId).filter(Boolean) as string[]),
    [map.nodes]
  );
  useEffect(() => {
    if (!isAddDeviceModalOpen) {
      setSelectedAddDeviceIds(new Set());
    }
  }, [isAddDeviceModalOpen]);
  const [isAddUpsModalOpen, setIsAddUpsModalOpen] = useState(false);
  const [addUpsSearch, setAddUpsSearch] = useState('');
  const [isAddPonOpticModalOpen, setIsAddPonOpticModalOpen] = useState(false);
  const [addPonOpticSearch, setAddPonOpticSearch] = useState('');
  const [isAddCustomerModalOpen, setIsAddCustomerModalOpen] = useState(false);
  const [addCustomerSearch, setAddCustomerSearch] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  // Canvas Panning state (Left Click Drag)
  const [isPanningMap, setIsPanningMap] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; startPanX: number; startPanY: number } | null>(null);

  // Waypoint Dragging state
  const [draggedWaypoint, setDraggedWaypoint] = useState<{ linkId: string; index: number } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const scalableLayerRef = useRef<HTMLDivElement>(null);
  const mapSearchInputRef = useRef<HTMLInputElement>(null);
  const isGlobalMapAdmin = Boolean(user && ['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(user.role));
  const canEditCurrentMap = isGlobalMapAdmin
    ? true
    : Boolean(map?.categoryId && map.categoryId !== 'uncategorized' && getEffectiveCategoryAccess(map.categoryId) === 'RW');
  const isEditable = canEdit !== undefined ? (canEdit && canEditCurrentMap && canEditMap(map)) : (canEditCurrentMap && canEditMap(map));

  // Reset active editing states and modals when switching maps or when map becomes read-only
  useEffect(() => {
    setIsAddMenuOpen(false);
    setConnectingFromNodeId(null);
    setConnectingFromWaypoint(null);
    setZoneInteraction(null);
    noteResizeRef.current = null;
    setNoteResize(null);
    setViewerNoteId(null);
    setSelectedObjectKeys([]);
    if (!isEditable) {
      setIsBgModalOpen(false);
      setIsLinkModalOpen(false);
      setIsNoteModalOpen(false);
      setIsZoneModalOpen(false);
      setIsAddDeviceModalOpen(false);
      setIsAddUpsModalOpen(false);
      setIsAddPonOpticModalOpen(false);
      setIsAddCustomerModalOpen(false);
      setIsNodeEditModalOpen(false);
      setNodeToEdit(null);
      setIsUpsModalOpen(false);
      setUpsToEdit(null);
      setIsPonOpticModalOpen(false);
      setPonOpticToEdit(null);
      setIsCustomerModalOpen(false);
      setCustomerToEdit(null);
    }
  }, [map.id, isEditable]);

  useEffect(() => {
    if (isNarrowMobile) {
      setIsAddMenuOpen(false);
      setConnectingFromNodeId(null);
      setConnectingFromWaypoint(null);
      setDraggedNodeId(null);
      setDraggedNoteId(null);
      setDraggedWaypoint(null);
      setZoneInteraction(null);
      noteResizeRef.current = null;
      setNoteResize(null);
      setIsBoxSelecting(false);
      setSelectedObjectKeys([]);
      setActiveSmartGuides(null);
      setIsBgModalOpen(false);
      setIsLinkModalOpen(false);
      setIsNoteModalOpen(false);
      setIsZoneModalOpen(false);
      setIsAddDeviceModalOpen(false);
      setIsAddUpsModalOpen(false);
      setIsAddPonOpticModalOpen(false);
      setIsAddCustomerModalOpen(false);
      setIsNodeEditModalOpen(false);
      setIsUpsModalOpen(false);
      setIsPonOpticModalOpen(false);
      setIsCustomerModalOpen(false);
    } else {
      setViewerNoteId(null);
    }
  }, [isNarrowMobile]);
  const categoryGroups = groupDevicesByCategory(devices, language, globalSettings);

  const detectedBgSize = (map.leafletSnapshot || map.bgImageUrl)
    ? detectedImgSize[map.leafletSnapshot || map.bgImageUrl || '']
    : undefined;

  const ar = map.bgAspectRatio || '16:9';
  const defaultArW = ar === '9:16' ? 1800 : ar === '3:4' ? 2400 : ar === '4:4' ? 2400 : 3200;
  const defaultArH = ar === '9:16' ? 3200 : ar === '3:4' ? 3200 : ar === '4:4' ? 2400 : ar === '4:3' ? 2400 : 1800;

  const bgScaleFactor = (map.bgImageScale || 100) / 100;
  const bgOpacityFactor = (map.bgOpacity ?? 100) / 100;
  const rawImgW = map.bgImageWidth || detectedBgSize?.w || defaultArW;
  const rawImgH = map.bgImageHeight || detectedBgSize?.h || defaultArH;
  const effectiveImgW = rawImgW * bgScaleFactor;
  const effectiveImgH = rawImgH * bgScaleFactor;
  const bgRepeatLayout = useMemo(
    () => computeRepeatLayout(rawImgW, rawImgH, map.bgRepeat, bgScaleFactor),
    [rawImgW, rawImgH, map.bgRepeat, bgScaleFactor]
  );

  let cWidth = '3200px';
  let cHeight = '2400px';
  if (map.bgType === 'image' && (map.bgImageUrl || map.leafletSnapshot) && !map.bgEnableCropAndZoom) {
    const mL = (map.bgMarginLeft || 0) * bgScaleFactor;
    const mR = (map.bgMarginRight || 0) * bgScaleFactor;
    const mT = (map.bgMarginTop || 0) * bgScaleFactor;
    const mB = (map.bgMarginBottom || 0) * bgScaleFactor;
    cWidth = `${bgRepeatLayout.totalWidth + mL + mR}px`;
    cHeight = `${bgRepeatLayout.totalHeight + mT + mB}px`;
  } else {
    if (map.bgType === 'image' || map.bgType === 'leaflet') {
      let baseW = ar === '4:4' ? 2400 : ar === '4:3' ? 3200 : ar === '3:4' ? 2400 : ar === '16:9' ? 3200 : ar === '9:16' ? 1800 : 3200;
      let baseH = ar === '4:4' ? 2400 : ar === '4:3' ? 2400 : ar === '3:4' ? 3200 : ar === '16:9' ? 1800 : ar === '9:16' ? 3200 : 1800;
      cWidth = `${baseW * bgScaleFactor}px`;
      cHeight = `${baseH * bgScaleFactor}px`;
    } else {
      if (ar === '4:4') { cWidth = '2400px'; cHeight = '2400px'; }
      else if (ar === '4:3') { cWidth = '3200px'; cHeight = '2400px'; }
      else if (ar === '3:4') { cWidth = '2400px'; cHeight = '3200px'; }
      else if (ar === '16:9') { cWidth = '3200px'; cHeight = '1800px'; }
      else if (ar === '9:16') { cWidth = '1800px'; cHeight = '3200px'; }
    }
  }

  // Undo history stack (up to 5 states)
  const undoHistoryRef = useRef<Array<{ nodes: MapNode[]; links: MapLink[]; notes: VisualNote[]; zones?: MapZone[]; images?: any[] }>>([]);

  // Track actual measured DOM layout dimensions for visual notes to support auto-height & exact border-clamping
  const noteDOMSizesRef = useRef<Map<string, { w: number; h: number }>>(new Map());

  const handleNoteMeasure = useCallback((id: string, w: number, h: number) => {
    noteDOMSizesRef.current.set(id, { w, h });
  }, []);

  const getNoteEffectiveDimensions = (note: VisualNote): { w: number; h: number } => {
    if (noteResizeRef.current?.noteId === note.id) {
      return {
        w: noteResizeRef.current.currentRect.width,
        h: noteResizeRef.current.currentRect.height,
      };
    }
    if (hasCustomNoteSize(note)) {
      return {
        w: note.width || 160,
        h: note.height || 44,
      };
    }
    const measured = noteDOMSizesRef.current.get(note.id);
    if (measured && measured.w > 0 && measured.h > 0) {
      return measured;
    }
    return { w: 160, h: 44 };
  };

  const computeNoteResizeRect = (
    nr: NonNullable<typeof noteResize>,
    clientX: number,
    clientY: number
  ) => {
    const S = nr.isDynamic ? nr.scaleVal : 1;
    const divisor = Math.max(0.05, zoom * S);
    const dx = (clientX - nr.startClientX) / divisor;
    const dy = (clientY - nr.startClientY) / divisor;
    const init = nr.initialRect;

    let nextX = init.x;
    let nextY = init.y;
    let nextW = init.width;
    let nextH = init.height;

    if (nr.handle === 'se' || nr.handle === 'ne') {
      nextW = Math.max(NOTE_MIN_WIDTH, Math.round(init.width + dx));
      nextX = Math.round(init.x + ((nextW - init.width) * (S - 1)) / 2);
    }
    if (nr.handle === 'sw' || nr.handle === 'nw') {
      nextW = Math.max(NOTE_MIN_WIDTH, Math.round(init.width - dx));
      nextX = Math.round(init.x - ((nextW - init.width) * (1 + S)) / 2);
    }
    if (nr.handle === 'se' || nr.handle === 'sw') {
      nextH = Math.max(NOTE_MIN_HEIGHT, Math.round(init.height + dy));
      nextY = Math.round(init.y + ((nextH - init.height) * (S - 1)) / 2);
    }
    if (nr.handle === 'ne' || nr.handle === 'nw') {
      nextH = Math.max(NOTE_MIN_HEIGHT, Math.round(init.height - dy));
      nextY = Math.round(init.y - ((nextH - init.height) * (1 + S)) / 2);
    }

    return { x: nextX, y: nextY, width: nextW, height: nextH };
  };

  // Track actual measured DOM layout dimensions for map nodes (ResizeObserver-driven)
  const nodeDOMSizesRef = useRef<Record<string, { width: number; height: number }>>({});
  const [nodeDOMSizes, setNodeDOMSizes] = useState<Record<string, { width: number; height: number }>>({});

  const handleNodeSizeChange = useCallback((nodeId: string, width: number, height: number) => {
    const prev = nodeDOMSizesRef.current[nodeId];
    if (prev && prev.width === width && prev.height === height) return;
    nodeDOMSizesRef.current[nodeId] = { width, height };
    setNodeDOMSizes((curr) => {
      const existing = curr[nodeId];
      if (existing && existing.width === width && existing.height === height) return curr;
      return { ...curr, [nodeId]: { width, height } };
    });
  }, []);

  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleCopy = (text: string, fieldId: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(fieldId);
    setTimeout(() => {
      setCopiedField((prev) => (prev === fieldId ? null : prev));
    }, 1500);
  };

  const pushUndoState = () => {
    const snapshot = {
      nodes: JSON.parse(JSON.stringify(map.nodes || [])),
      links: JSON.parse(JSON.stringify(map.links || [])),
      notes: JSON.parse(JSON.stringify(map.notes || [])),
      zones: JSON.parse(JSON.stringify(map.zones || [])),
      images: map.images ? JSON.parse(JSON.stringify(map.images)) : []
    };
    undoHistoryRef.current.push(snapshot);
    if (undoHistoryRef.current.length > 5) {
      undoHistoryRef.current.shift();
    }
  };

  // Cascade clean links when nodes or links are deleted
  const cascadeCleanLinks = (links: MapLink[], validNodeIds: Set<string>) => {
    let activeLinks = [...links];
    let changed = true;

    while (changed) {
      changed = false;
      const nextLinks = activeLinks.filter(link => {
        let startValid = false;
        if (link.fromNodeId && validNodeIds.has(link.fromNodeId)) startValid = true;
        else if (link.fromWaypoint) {
          const parentL = activeLinks.find(l => l.id === link.fromWaypoint?.linkId);
          if (parentL && parentL.waypoints && link.fromWaypoint.index < parentL.waypoints.length) {
            startValid = true;
          }
        } else if (link.fromPoint) startValid = true;

        let endValid = false;
        if (link.toNodeId && validNodeIds.has(link.toNodeId)) endValid = true;
        else if (link.toWaypoint) {
          const parentL = activeLinks.find(l => l.id === link.toWaypoint?.linkId);
          if (parentL && parentL.waypoints && link.toWaypoint.index < parentL.waypoints.length) {
            endValid = true;
          }
        } else if (link.toPoint) endValid = true;

        return startValid && endValid;
      });

      if (nextLinks.length !== activeLinks.length) {
        activeLinks = nextLinks;
        changed = true;
      }
    }

    return activeLinks;
  };

  const removeWaypoint = (linkId: string, index: number) => {
    const link = map.links.find(l => l.id === linkId);
    if (!link || !link.waypoints) return;

    const updatedWaypoints = link.waypoints.filter((_, i) => i !== index);

    const updatedLinks = map.links.map(l => {
      if (l.id === linkId) {
        return { ...l, waypoints: updatedWaypoints };
      }

      let fromWp = l.fromWaypoint;
      let toWp = l.toWaypoint;

      if (fromWp && fromWp.linkId === linkId) {
        if (fromWp.index === index) fromWp = undefined;
        else if (fromWp.index > index) fromWp = { ...fromWp, index: fromWp.index - 1 };
      }

      if (toWp && toWp.linkId === linkId) {
        if (toWp.index === index) toWp = undefined;
        else if (toWp.index > index) toWp = { ...toWp, index: toWp.index - 1 };
      }

      return { ...l, fromWaypoint: fromWp, toWaypoint: toWp };
    });

    const validNodeIds = new Set<string>(map.nodes.map(n => n.id));
    const cleanedLinks = cascadeCleanLinks(updatedLinks, validNodeIds);
    const updatedMap = { ...map, links: cleanedLinks };
    persistMapToServer(updatedMap);
  };

  // Helper: Resolve individual node monitoring state for link coloring
  const resolveNodeLinkState = (node: MapNode): 'up' | 'down' | 'unmanaged' => {
    if (node.isDetached || node.deviceId === null) {
      return 'unmanaged';
    }
    let dev = node.deviceId ? devices.find(d => d.id === node.deviceId) : undefined;
    if (!dev && !node.deviceId && node.label) {
      const cleanLabel = node.label.trim().toLowerCase();
      dev = devices.find(d => d.name.trim().toLowerCase() === cleanLabel);
    }

    const isUnmanaged =
      !dev ||
      dev.type === 'unmanaged_switch' ||
      node.type === 'unmanaged_switch' ||
      !!dev.isUnmanaged ||
      !dev.ip ||
      categorizeDevice(dev, globalSettings) === 'nomanagement_switches';
    const isPingDisabled = !!node.disablePing || isUnmanaged || !dev.pingEnabled || !!dev.isHiddenFromOthers || dev.status === 'disabled';

    if (isPingDisabled) return 'unmanaged';
    if (dev.status === 'down') return 'down';
    if (dev.status === 'up') return 'up';
    return 'unmanaged';
  };

  // Helper: Get link connection status (up, down, unmanaged)
  const getLinkStatus = (link: MapLink): 'up' | 'down' | 'unmanaged' => {
    const fromNode = map.nodes.find(n => n.id === link.fromNodeId);
    const toNode = map.nodes.find(n => n.id === link.toNodeId);
    if (!fromNode || !toNode || link.fromWaypoint || link.toWaypoint || link.fromPoint || link.toPoint) {
      return 'unmanaged';
    }

    const fromState = resolveNodeLinkState(fromNode);
    const toState = resolveNodeLinkState(toNode);

    if (fromState === 'down' || toState === 'down') {
      return 'down';
    }
    if (fromState === 'up' && toState === 'up') {
      return 'up';
    }
    return 'unmanaged';
  };

  // Helper: Link Status Colors (Green only when both endpoints are monitored & UP; Red overrides; Grey for unmanaged/disabled/unknown)
  const getLinkAppearance = (link: MapLink) => {
    const fromNode = map.nodes.find(n => n.id === link.fromNodeId);
    const toNode = map.nodes.find(n => n.id === link.toNodeId);

    const isGlobalDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
    const isDark = canvasElementsTheme === 'light' ? false : canvasElementsTheme === 'dark' ? true : isGlobalDark;

    // Power connections (UPS <-> host/switch) always render as warm amber/orange dashed lines
    if (link.medium === 'power' || fromNode?.type === 'ups' || toNode?.type === 'ups') {
      return {
        strokeColor: isDark ? '#f59e0b' : '#d97706',
        isBlackWithShadow: false
      };
    }

    // If connected to a waypoint or free point (not between two host nodes)
    if (!fromNode || !toNode || link.fromWaypoint || link.toWaypoint || link.fromPoint || link.toPoint) {
      const customCol = link.customColor && link.customColor !== '#000000' ? link.customColor : (isDark ? '#64748b' : '#475569');
      return {
        strokeColor: customCol,
        isBlackWithShadow: false
      };
    }

    const linkStatus = getLinkStatus(link);

    if (linkStatus === 'down') {
      return { strokeColor: isDark ? '#EF4444' : '#DC2626', isBlackWithShadow: false };
    }

    if (linkStatus === 'up') {
      return { strokeColor: isDark ? '#10B981' : '#059669', isBlackWithShadow: false };
    }

    return { strokeColor: isDark ? '#64748b' : '#475569', isBlackWithShadow: false };
  };

  // Helper: Clip link line to node outer border so it never overlaps host
  const getNodeBorderPoint = (
    nodeX: number,
    nodeY: number,
    targetX: number,
    targetY: number,
    width = 210,
    height = 42
  ) => {
    const cx = nodeX + width / 2;
    const cy = nodeY + height / 2;
    const dx = targetX - cx;
    const dy = targetY - cy;
    if (dx === 0 && dy === 0) return { x: cx, y: cy };

    const halfW = width / 2;
    const halfH = height / 2;

    const scaleX = Math.abs(halfW / dx);
    const scaleY = Math.abs(halfH / dy);
    const scale = Math.min(scaleX, scaleY);

    return {
      x: cx + dx * scale,
      y: cy + dy * scale
    };
  };

  // Helper: Clamp pan position so map canvas doesn't drift outside background bounds
  const clampPan = (newPan: { x: number; y: number }, zoomLevel: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return newPan;

    let cW = 3200;
    let cH = 1800;
    if (map.bgType === 'image' && (map.bgImageUrl || map.leafletSnapshot) && !map.bgEnableCropAndZoom) {
      cW = bgRepeatLayout.totalWidth + (map.bgMarginLeft || 0) * bgScaleFactor + (map.bgMarginRight || 0) * bgScaleFactor;
      cH = bgRepeatLayout.totalHeight + (map.bgMarginTop || 0) * bgScaleFactor + (map.bgMarginBottom || 0) * bgScaleFactor;
    } else {
      let baseW = ar === '4:4' ? 2400 : ar === '4:3' ? 3200 : ar === '3:4' ? 2400 : ar === '16:9' ? 3200 : ar === '9:16' ? 1800 : 3200;
      let baseH = ar === '4:4' ? 2400 : ar === '4:3' ? 2400 : ar === '3:4' ? 3200 : ar === '16:9' ? 1800 : ar === '9:16' ? 3200 : 1800;
      if (map.bgType === 'image' || map.bgType === 'leaflet') {
        cW = baseW * bgScaleFactor;
        cH = baseH * bgScaleFactor;
      } else {
        cW = baseW;
        cH = baseH;
      }
    }

    // Expand pannable bounds to include all nodes, notes, and waypoints (even outside background image bounds)
    let boundsMinX = 0;
    let boundsMinY = 0;
    let boundsMaxX = cW;
    let boundsMaxY = cH;

    (map.nodes || []).forEach(n => {
      if (Number.isFinite(n.x) && Number.isFinite(n.y)) {
        if (n.x < boundsMinX) boundsMinX = n.x;
        if (n.y < boundsMinY) boundsMinY = n.y;
        if (n.x + 220 > boundsMaxX) boundsMaxX = n.x + 220;
        if (n.y + 100 > boundsMaxY) boundsMaxY = n.y + 100;
      }
    });
    (map.notes || []).forEach(n => {
      if (Number.isFinite(n.x) && Number.isFinite(n.y)) {
        const { w, h } = getNoteEffectiveDimensions(n);
        if (n.x < boundsMinX) boundsMinX = n.x;
        if (n.y < boundsMinY) boundsMinY = n.y;
        if (n.x + w > boundsMaxX) boundsMaxX = n.x + w;
        if (n.y + h > boundsMaxY) boundsMaxY = n.y + h;
      }
    });
    (map.zones || []).forEach(z => {
      if (Number.isFinite(z.x) && Number.isFinite(z.y)) {
        if (z.x < boundsMinX) boundsMinX = z.x;
        if (z.y < boundsMinY) boundsMinY = z.y;
        if (z.x + (z.width || 360) > boundsMaxX) boundsMaxX = z.x + (z.width || 360);
        if (z.y + (z.height || 240) > boundsMaxY) boundsMaxY = z.y + (z.height || 240);
      }
    });
    (map.links || []).forEach(l => {
      (l.waypoints || []).forEach(wp => {
        if (Number.isFinite(wp.x) && Number.isFinite(wp.y)) {
          if (wp.x < boundsMinX) boundsMinX = wp.x;
          if (wp.y < boundsMinY) boundsMinY = wp.y;
          if (wp.x > boundsMaxX) boundsMaxX = wp.x;
          if (wp.y > boundsMaxY) boundsMaxY = wp.y;
        }
      });
    });

    const viewportW = rect.width / zoomLevel;
    const viewportH = rect.height / zoomLevel;

    // Allow panning up to 45% of viewport width/height past content & map boundaries for spacious, natural feel
    const marginAllowanceX = (rect.width * 0.45) / zoomLevel;
    const marginAllowanceY = (rect.height * 0.45) / zoomLevel;

    const minX = viewportW - boundsMaxX - marginAllowanceX;
    const maxX = -boundsMinX + marginAllowanceX;

    const minY = viewportH - boundsMaxY - marginAllowanceY;
    const maxY = -boundsMinY + marginAllowanceY;

    return {
      x: Math.round(Math.min(maxX, Math.max(minX, newPan.x)) * 100) / 100,
      y: Math.round(Math.min(maxY, Math.max(minY, newPan.y)) * 100) / 100
    };
  };

  // Helpers for node display name and dynamic DOM-backed / text-metrics dimensions
  const getNodeDisplayName = (node: MapNode) => {
    if (node.shortName && node.shortName.trim()) {
      return node.shortName.trim();
    }
    const dev = node.deviceId
      ? devices.find(d => d.id === node.deviceId)
      : devices.find(d => d.name.trim().toLowerCase() === node.label.trim().toLowerCase());
    if (dev?.shortName && dev.shortName.trim()) {
      return dev.shortName.trim();
    }
    return node.label;
  };

  const getNodeDimensions = (node: MapNode) => {
    const measured = nodeDOMSizes[node.id] || nodeDOMSizesRef.current[node.id];
    if (measured && measured.width > 0 && measured.height > 0) {
      return measured;
    }

    const isUpsNode = node.type === 'ups';
    const displayName = getNodeDisplayName(node);
    const devInfo = getDeviceStatus(node.deviceId, node.label);
    const dev = node.deviceId
      ? devices.find(d => d.id === node.deviceId)
      : devices.find(d => d.name.trim().toLowerCase() === node.label.trim().toLowerCase());
    const isUnmanaged = isUpsNode || !dev || dev.type === 'unmanaged_switch' || node.type === 'unmanaged_switch' || dev.isUnmanaged || !devInfo.ip;
    const isPingDisabledOnNode = isUpsNode || !!node.disablePing || devInfo.status === 'disabled' || isUnmanaged;
    const devType = dev?.type || node.type;
    const isClientNode = !isUpsNode && (devType === 'client' || node.type === 'client' || node.icon === 'client');
    const upsSubtitle = isUpsNode ? formatUpsSubtitle(node.upsType, node.upsVoltage, node.upsCapacityAh, node.upsCapacityWh) : undefined;

    const contentSize = estimateNodeContentSize({
      displayName,
      ip: isUpsNode ? upsSubtitle : devInfo.ip,
      isClientNode,
      clientLabel: `(${t.customerLabel || 'Користувач'})`,
      showPingMs: !isUpsNode && !isCompactNodeZoom && !node.disablePing && devInfo.pingMs !== undefined,
      pingMs: devInfo.pingMs,
      showStatusDot: !isUpsNode && !isPingDisabledOnNode && (devInfo.status === 'down' || shouldShowGreenDot),
      isDown: !isUpsNode && !isPingDisabledOnNode && devInfo.status === 'down',
      compact: isCompactNodeZoom,
      isUps: isUpsNode,
    });

    const metrics = getShapeLayoutMetrics(isUpsNode ? 'rectangle' : node.shape, contentSize.contentWidth, contentSize.contentHeight, isCompactNodeZoom, isUpsNode);
    return { width: metrics.width, height: metrics.height };
  };

  const getNodeWidth = (node: MapNode, _devIp?: string) => getNodeDimensions(node).width;

  const getNodeHeight = (node: MapNode, _devIp?: string) => getNodeDimensions(node).height;

  const getScaledNodeRect = (node: MapNode) => {
    const nodeKey = `node:${node.id}`;
    const isNodeInMultiDrag = !!(dragStartRef.current && dragStartRef.current.initialPositions[nodeKey]);

    const { width: nw, height: nh } = getNodeDimensions(node);

    const nx = isNodeInMultiDrag
      ? dragStartRef.current!.initialPositions[nodeKey].x + multiDragDelta.x
      : (draggedNodeId === node.id && dragPos ? dragPos.x : node.x);
    const ny = isNodeInMultiDrag
      ? dragStartRef.current!.initialPositions[nodeKey].y + multiDragDelta.y
      : (draggedNodeId === node.id && dragPos ? dragPos.y : node.y);

    const scaledW = nw * nodeScale;
    const scaledH = nh * nodeScale;
    const scaledX = nx + (nw - scaledW) / 2;
    const scaledY = ny + (nh - scaledH) / 2;

    return { shape: node.shape, x: scaledX, y: scaledY, width: scaledW, height: scaledH };
  };

  // Helper: Anchor links strictly to each node's designated bottom connection handle in real time (synced with drag & zoom scale)
  const getNodeAnchor = (node: MapNode, _targetPt?: { x: number; y: number }, direction?: 'in' | 'out') => {
    const nodeKey = `node:${node.id}`;
    const isNodeInMultiDrag = !!(dragStartRef.current && dragStartRef.current.initialPositions[nodeKey]);

    const { width: nw, height: nh } = getNodeDimensions(node);

    const nx = isNodeInMultiDrag
      ? dragStartRef.current!.initialPositions[nodeKey].x + multiDragDelta.x
      : (draggedNodeId === node.id && dragPos ? dragPos.x : node.x);
    const ny = isNodeInMultiDrag
      ? dragStartRef.current!.initialPositions[nodeKey].y + multiDragDelta.y
      : (draggedNodeId === node.id && dragPos ? dragPos.y : node.y);

    if (node.type === 'gpon_optic') {
      const side = direction === 'in' ? (node.ponInSide || 'left') : (node.ponOutSide || 'right');
      const scaledW = nw * nodeScale;
      const scaledH = nh * nodeScale;
      const cx = nx + nw / 2;
      const cy = ny + nh / 2;
      return getSideAnchorPoint(side, cx - scaledW / 2, cy - scaledH / 2, scaledW, scaledH);
    }

    const rawHandle = getBottomHandlePosition(node.shape, nw, nh);
    const cx = nx + nw / 2;
    const cy = ny + nh / 2;

    return {
      x: cx + (rawHandle.x - nw / 2) * nodeScale,
      y: cy + (rawHandle.y - nh / 2) * nodeScale,
    };
  };

  // Helper: Overlap check for node card
  const isNodeOverlapped = (targetNode: MapNode) => {
    const { width: targetWidth, height: targetHeight } = getNodeDimensions(targetNode);
    const targetX = draggedNodeId === targetNode.id ? dragPos.x : targetNode.x;
    const targetY = draggedNodeId === targetNode.id ? dragPos.y : targetNode.y;

    for (const otherNode of map.nodes) {
      if (otherNode.id === targetNode.id) continue;
      const { width: otherWidth, height: otherHeight } = getNodeDimensions(otherNode);
      const otherX = draggedNodeId === otherNode.id ? dragPos.x : otherNode.x;
      const otherY = draggedNodeId === otherNode.id ? dragPos.y : otherNode.y;

      if (
        targetX < otherX + otherWidth &&
        targetX + targetWidth > otherX &&
        targetY < otherY + otherHeight &&
        targetY + targetHeight > otherY
      ) {
        return true;
      }
    }

    for (const note of map.notes) {
      const { w: noteWidth, h: noteHeight } = getNoteEffectiveDimensions(note);
      const noteX = draggedNoteId === note.id ? dragPos.x : note.x;
      const noteY = draggedNoteId === note.id ? dragPos.y : note.y;

      if (
        targetX < noteX + noteWidth &&
        targetX + targetWidth > noteX &&
        targetY < noteY + noteHeight &&
        targetY + targetHeight > noteY
      ) {
        return true;
      }
    }

    return false;
  };

  // Helper: Overlap check for note
  const isNoteOverlapped = (targetNote: VisualNote) => {
    const { w: targetWidth, h: targetHeight } = getNoteEffectiveDimensions(targetNote);
    const targetX = draggedNoteId === targetNote.id ? dragPos.x : targetNote.x;
    const targetY = draggedNoteId === targetNote.id ? dragPos.y : targetNote.y;

    for (const otherNote of map.notes) {
      if (otherNote.id === targetNote.id) continue;
      const { w: otherWidth, h: otherHeight } = getNoteEffectiveDimensions(otherNote);
      const otherX = draggedNoteId === otherNote.id ? dragPos.x : otherNote.x;
      const otherY = draggedNoteId === otherNote.id ? dragPos.y : otherNote.y;

      if (
        targetX < otherX + otherWidth &&
        targetX + targetWidth > otherX &&
        targetY < otherY + otherHeight &&
        targetY + targetHeight > otherY
      ) {
        return true;
      }
    }

    for (const node of map.nodes) {
      const { width: nodeWidth, height: nodeHeight } = getNodeDimensions(node);
      const nodeX = draggedNodeId === node.id ? dragPos.x : node.x;
      const nodeY = draggedNodeId === node.id ? dragPos.y : node.y;

      if (
        targetX < nodeX + nodeWidth &&
        targetX + targetWidth > nodeX &&
        targetY < nodeY + nodeHeight &&
        targetY + targetHeight > nodeY
      ) {
        return true;
      }
    }

    return false;
  };

  // Helper: Offset port label along connection line direction outside host shape without overlapping badges or shapes
  const getPortLabelPosition = (
    startPt: { x: number; y: number },
    targetPt: { x: number; y: number },
    startNodeWidth: number = 210,
    linkIndexOffset: number = 0
  ) => {
    const dx = targetPt.x - startPt.x;
    const dy = targetPt.y - startPt.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return { x: startPt.x, y: startPt.y - 20 };

    const ux = dx / len;
    const uy = dy / len;

    const px = -uy;
    const py = ux;

    const hw = startNodeWidth / 2 + 18;
    const hh = 22.5 + 18;

    const clearDistX = Math.abs(ux) > 0.001 ? hw / Math.abs(ux) : 9999;
    const clearDistY = Math.abs(uy) > 0.001 ? hh / Math.abs(uy) : 9999;
    const hostClearance = Math.min(clearDistX, clearDistY);

    // Ensure port label is projected completely outside host shape
    const dist = Math.max(hostClearance + 12, Math.min(len * 0.38, hostClearance + 25)) + (linkIndexOffset * 16);
    const perpOffset = 16 + (linkIndexOffset % 2 === 1 ? 12 : 0);

    return {
      x: Math.round(startPt.x + ux * dist + px * perpOffset),
      y: Math.round(startPt.y + uy * dist + py * perpOffset)
    };
  };

  // Window listeners for smooth panning bounded by background image
  useEffect(() => {
    if (!isPanningMap) return;

    const handleWindowMouseMove = (e: MouseEvent) => {
      if (!panStartRef.current) return;
      const dx = (e.clientX - panStartRef.current.x) / zoom;
      const dy = (e.clientY - panStartRef.current.y) / zoom;
      const rawPanX = panStartRef.current.startPanX + dx;
      const rawPanY = panStartRef.current.startPanY + dy;

      const clamped = clampPan({ x: rawPanX, y: rawPanY }, zoom);
      setPan(clamped);
    };

    const handleWindowMouseUp = () => {
      setIsPanningMap(false);
      panStartRef.current = null;
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [isPanningMap, zoom, map.bgType, map.bgImageUrl, bgRepeatLayout.totalWidth, bgRepeatLayout.totalHeight]);

  // Re-clamp pan on zoom or background changes
  useEffect(() => {
    setPan(prevPan => clampPan(prevPan, zoom));
  }, [zoom, map.bgType, map.bgImageUrl, map.bgAspectRatio, bgRepeatLayout.totalWidth, bgRepeatLayout.totalHeight]);

  // Focus view on search match
  useEffect(() => {
    const q = mapSearchQuery.trim().toLowerCase();
    if (!q) return;

    const matchedNodes = map.nodes.filter(node => {
      const dev = devices.find(d => d.id === node.deviceId);
      const name = (node.label || '').toLowerCase();
      const sName = (node.shortName || '').toLowerCase();
      const devName = (dev?.name || '').toLowerCase();
      const devIp = (dev?.ip || '').toLowerCase();
      return name.includes(q) || sName.includes(q) || devName.includes(q) || devIp.includes(q);
    });

    if (matchedNodes.length > 0 && canvasRef.current) {
      const targetNode = matchedNodes[0];
      const rect = canvasRef.current.getBoundingClientRect();
      const { width: nw, height: nh } = getNodeDimensions(targetNode);
      const targetX = targetNode.x + nw / 2;
      const targetY = targetNode.y + nh / 2;

      const viewportCenterX = rect.width / (2 * zoom);
      const viewportCenterY = rect.height / (2 * zoom);

      const newPanX = viewportCenterX - targetX;
      const newPanY = viewportCenterY - targetY;

      setPan(clampPan({ x: newPanX, y: newPanY }, zoom));
    }
  }, [mapSearchQuery, map.nodes, devices]);

  // Fetch recent ping logs and ports for popover history (only when activeNodePopoverId changes)
  useEffect(() => {
    if (!activeNodePopoverId) {
      lastFetchedPopoverIdRef.current = null;
      return;
    }

    if (lastFetchedPopoverIdRef.current === activeNodePopoverId) {
      return;
    }
    lastFetchedPopoverIdRef.current = activeNodePopoverId;

    fetch(`/api/logs?type=ping`, { headers: { Authorization: `Bearer ${token}` } })
      .then(res => res.json())
      .then(data => { if (Array.isArray(data)) setPingLogs(data); })
      .catch(() => { });

    const activeNode = (map.nodes || []).find(n => n.id === activeNodePopoverId);
    if (!activeNode) return;

    const dev = activeNode.deviceId
      ? devices.find(d => d.id === activeNode.deviceId)
      : devices.find(d => d.name.trim().toLowerCase() === activeNode.label.trim().toLowerCase() || (d.ip && d.ip === activeNode.label.trim()));

    if (dev?.disablePortMonitoring) {
      setPopoverTab('pingLogs');
      return;
    }

    setPopoverTab('ports');
    const hostKey = dev?.name || activeNode.label;
    if (hostKey) {
      setPortsData(prev => ({
        ...prev,
        [hostKey]: { ...prev[hostKey], loading: !prev[hostKey]?.ports?.length, ports: prev[hostKey]?.ports || [] }
      }));

      const queryUrl = dev?.ip
        ? `/api/ports-status/${encodeURIComponent(hostKey)}?ip=${encodeURIComponent(dev.ip)}`
        : `/api/ports-status/${encodeURIComponent(hostKey)}`;

      fetch(queryUrl, { headers: { Authorization: `Bearer ${token}` } })
        .then(res => res.json())
        .then(data => {
          setPortsData(prev => ({
            ...prev,
            [hostKey]: {
              loading: false,
              ports: Array.isArray(data.ports) ? data.ports : [],
              updatedAt: data.updatedAt
            }
          }));
        })
        .catch(() => {
          setPortsData(prev => ({
            ...prev,
            [hostKey]: { loading: false, ports: prev[hostKey]?.ports || [] }
          }));
        });
    }
  }, [token, activeNodePopoverId]);

  const isDraggingRef = useRef(false);
  isDraggingRef.current = Boolean(
    draggedNodeId || draggedNoteId || draggedWaypoint || dragStartRef.current || zoneInteraction || noteResize || isPanningMap || isBoxSelecting
  );

  const isInteractingRef = useRef(false);
  isInteractingRef.current = Boolean(
    isDraggingRef.current ||
    isNodeEditModalOpen || isLinkModalOpen || isNoteModalOpen || isZoneModalOpen || isBgModalOpen ||
    isUpsModalOpen || isPonOpticModalOpen || isCustomerModalOpen || Boolean(viewerNoteId)
  );

  // Real-time dynamic ping updates & live map revision sync when the map is active
  useEffect(() => {
    if (!token || !map?.id) return;

    const fetchDevices = () => {
      fetch('/api/devices', {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Background-Poll': '1'
        },
        cache: 'no-store'
      })
        .then(res => (res.ok ? res.json() : null))
        .then(data => {
          if (Array.isArray(data)) setDevices(data);
        })
        .catch(() => { });
    };

    const syncLatestMap = () => {
      if (
        demoMode ||
        isDraggingRef.current ||
        inFlightSavesRef.current > 0 ||
        isInteractingRef.current ||
        Date.now() - lastLocalMapSaveAtRef.current < 4000
      ) {
        return;
      }
      const targetMapId = map.id;
      const pollStartedAt = Date.now();
      fetch(`/api/maps/${targetMapId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Background-Poll': '1'
        },
        cache: 'no-store'
      })
        .then(res => (res.ok ? res.json() : null))
        .then((freshMap: NetworkMap | null) => {
          if (
            !freshMap ||
            freshMap.id !== mapRef.current.id ||
            isDraggingRef.current ||
            inFlightSavesRef.current > 0 ||
            isInteractingRef.current ||
            lastLocalMapSaveAtRef.current > pollStartedAt ||
            Date.now() - lastLocalMapSaveAtRef.current < 4000
          ) {
            return;
          }

          const cur = mapRef.current;
          const changed =
            freshMap.revision !== cur.revision ||
            freshMap.updatedAt !== cur.updatedAt ||
            (freshMap.nodes?.length || 0) !== (cur.nodes?.length || 0) ||
            (freshMap.links?.length || 0) !== (cur.links?.length || 0) ||
            (freshMap.notes?.length || 0) !== (cur.notes?.length || 0) ||
            (freshMap.zones?.length || 0) !== (cur.zones?.length || 0);
          if (changed) {
            mapRef.current = freshMap;
            onUpdateMapPropRef.current(freshMap);
          }
        })
        .catch(() => { });
    };

    const interval = setInterval(() => {
      fetchDevices();
      syncLatestMap();
    }, 5000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncLatestMap();
      }
    };
    const handleFocus = () => {
      syncLatestMap();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [token, map.id]);

  // Unified, cursor-centered zoom handler (supports mouse-cursor focus and screen-center fallback)
  const handleZoomChange = (zoomDelta: number, anchorX?: number, anchorY?: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    // Use cursor position relative to canvas container if provided, otherwise default to viewport center
    const mx = anchorX !== undefined ? anchorX : rect.width / 2;
    const my = anchorY !== undefined ? anchorY : rect.height / 2;

    const prevZoom = zoomRef.current;
    const prevPan = panRef.current;
    const newZoom = Math.min(2.5, Math.max(0.1, Number((prevZoom + zoomDelta).toFixed(4))));
    if (newZoom === prevZoom) return;

    // World point under cursor for CSS transform: scale(zoom) translate(pan.x, pan.y) with transformOrigin: top left
    const worldX = mx / prevZoom - prevPan.x;
    const worldY = my / prevZoom - prevPan.y;
    const newPanX = mx / newZoom - worldX;
    const newPanY = my / newZoom - worldY;
    const clamped = clampPan({ x: newPanX, y: newPanY }, newZoom);

    zoomRef.current = newZoom;
    panRef.current = clamped;
    setZoom(newZoom);
    setPan(clamped);
  };
  const handleZoomChangeRef = useRef(handleZoomChange);
  handleZoomChangeRef.current = handleZoomChange;

  // Non-passive wheel listener for smooth cursor-centered map zoom across Chrome, Edge, and Firefox
  useEffect(() => {
    const canvasEl = canvasRef.current;
    if (!canvasEl) return;

    const handleWheel = (e: WheelEvent) => {
      // Check if cursor is over a scrollable popover container (ports table or ping logs)
      const target = e.target as HTMLElement | null;
      const scrollable = target?.closest<HTMLElement>('[data-popover-scroll="true"]');

      if (scrollable) {
        const hasVerticalOverflow = scrollable.scrollHeight > scrollable.clientHeight + 1;
        const hasHorizontalOverflow = scrollable.scrollWidth > scrollable.clientWidth + 1;

        if (hasVerticalOverflow || hasHorizontalOverflow) {
          // If container has scrollable length, scroll the container instead of zooming map
          const deltaY = e.deltaMode === 1 ? e.deltaY * 28 : (e.deltaMode === 2 ? e.deltaY * scrollable.clientHeight : e.deltaY);
          const deltaX = e.deltaMode === 1 ? e.deltaX * 28 : (e.deltaMode === 2 ? e.deltaX * scrollable.clientWidth : e.deltaX);

          if (e.shiftKey || (Math.abs(deltaX) > Math.abs(deltaY) && hasHorizontalOverflow)) {
            scrollable.scrollLeft += deltaX || deltaY;
          } else if (hasVerticalOverflow) {
            scrollable.scrollTop += deltaY;
          } else if (hasHorizontalOverflow) {
            scrollable.scrollLeft += deltaY;
          }

          e.preventDefault();
          return;
        }
      }

      e.preventDefault();

      const rect = canvasEl.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;

      // Normalize wheel delta across browsers (Firefox line-based deltaMode === 1 vs Chrome/Edge pixel-based deltaMode === 0)
      const normalizedDelta =
        e.deltaMode === 1 ? e.deltaY * 32 :
        e.deltaMode === 2 ? e.deltaY * 400 :
        e.deltaY;
      if (normalizedDelta === 0) return;

      // Mouse client coordinates relative to the canvas container
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      const rawStep = (-normalizedDelta / 100) * 0.12;
      const zoomDelta = Math.max(-0.22, Math.min(0.22, rawStep));
      handleZoomChangeRef.current(zoomDelta, mx, my);
    };

    canvasEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      canvasEl.removeEventListener('wheel', handleWheel);
    };
  }, []);

  // Sync node live device status
  const getDeviceStatus = (deviceId?: string | null, nodeLabel?: string) => {
    if (deviceId === null) {
      return { status: 'disabled' as const, ip: '', name: '', pingMs: undefined, notes: '' };
    }
    let dev = deviceId ? devices.find(d => d.id === deviceId) : undefined;
    if (!dev && !deviceId && nodeLabel) {
      const cleanLabel = nodeLabel.trim().toLowerCase();
      dev = devices.find(d => d.name.trim().toLowerCase() === cleanLabel);
    }

    if (!dev) return { status: 'disabled' as const, ip: '', name: '', pingMs: undefined, notes: '' };

    const isUnmanaged = dev.type === 'unmanaged_switch' || dev.isUnmanaged || !dev.ip;
    if (!dev.pingEnabled || isUnmanaged || dev.isHiddenFromOthers) {
      return {
        status: 'disabled' as const,
        ip: dev.ip,
        name: dev.name,
        pingMs: undefined,
        notes: dev.notes || ''
      };
    }

    return {
      status: (dev.status === 'up' ? 'up' : dev.status === 'down' ? 'down' : 'unknown') as 'up' | 'down' | 'unknown',
      ip: dev.ip,
      name: dev.name,
      pingMs: dev.lastPingMs,
      notes: dev.notes || ''
    };
  };

  // Keyboard shortcut listener for Delete key, Undo (Ctrl+Z), Copy (Ctrl+C), Paste (Ctrl+V)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || (activeEl as HTMLElement).isContentEditable)) {
        return;
      }

      // Shift + F -> Focus search on map input
      if (e.shiftKey && (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А' || e.code === 'KeyF')) {
        e.preventDefault();
        if (mapSearchInputRef.current) {
          mapSearchInputRef.current.focus();
          mapSearchInputRef.current.select();
        }
        return;
      }

      // F -> Fit to content
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А' || e.code === 'KeyF')) {
        e.preventDefault();
        handleFitToContent();
        return;
      }

      // Shift + '+' / '=' -> Zoom In
      if (e.shiftKey && (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd')) {
        e.preventDefault();
        handleZoomChange(0.15);
        return;
      }

      // Shift + '-' / '_' -> Zoom Out
      if (e.shiftKey && (e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract')) {
        e.preventDefault();
        handleZoomChange(-0.15);
        return;
      }

      // Copy shortcut (Ctrl+C / Cmd+C / Ukrainian Ctrl+С)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C' || e.key === 'с' || e.key === 'С' || e.code === 'KeyC')) {
        // If there's an active text selection on the screen, let the browser copy it normally!
        if (window.getSelection()?.toString()) {
          return;
        }
        if (selectedObjectKeys.length === 0) return;
        e.preventDefault();

        const selectedNodes = map.nodes.filter(n => selectedObjectKeys.includes(`node:${n.id}`));
        const selectedNotes = map.notes.filter(n => selectedObjectKeys.includes(`note:${n.id}`));
        const selectedImages = (map.images || []).filter(i => selectedObjectKeys.includes(`image:${i.id}`));

        const selectedNodeIds = new Set(selectedNodes.map(n => n.id));
        const selectedLinks = map.links.filter(l => {
          const hasValidFrom = (l.fromNodeId && selectedNodeIds.has(l.fromNodeId)) || !!l.fromPoint || !!l.fromWaypoint;
          const hasValidTo = (l.toNodeId && selectedNodeIds.has(l.toNodeId)) || !!l.toPoint || !!l.toWaypoint;
          return hasValidFrom && hasValidTo;
        });

        if (selectedNodes.length === 0 && selectedNotes.length === 0 && selectedImages.length === 0 && selectedLinks.length === 0) {
          return;
        }

        const clipboardData = {
          nodes: selectedNodes,
          notes: selectedNotes,
          images: selectedImages,
          links: selectedLinks
        };

        try {
          localStorage.setItem('nettopo_maps_clipboard', JSON.stringify(clipboardData));
        } catch (err) {
          console.error("Clipboard storage error:", err);
        }
        (window as any).__nettopoMapsClipboard = clipboardData;
        return;
      }

      // Paste shortcut (Ctrl+V / Cmd+V / Ukrainian Ctrl+М)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V' || e.key === 'м' || e.key === 'М' || e.code === 'KeyV')) {
        e.preventDefault();

        if (isLocked || !isEditable) {
          alert(t.mapIsLocked || "Карту заблоковано!");
          return;
        }

        let clipboardData: { nodes?: MapNode[]; notes?: VisualNote[]; images?: any[]; links?: MapLink[] } | null = null;
        try {
          const stored = localStorage.getItem('nettopo_maps_clipboard');
          if (stored) {
            clipboardData = JSON.parse(stored);
          }
        } catch (err) {
          console.error("Error reading clipboard:", err);
        }
        if (!clipboardData && (window as any).__nettopoMapsClipboard) {
          clipboardData = (window as any).__nettopoMapsClipboard;
        }

        if (!clipboardData) return;
        const { nodes = [], notes = [], images = [], links = [] } = clipboardData;
        if (nodes.length === 0 && notes.length === 0 && images.length === 0 && links.length === 0) return;

        pushUndoState();

        const idMap: Record<string, string> = {};
        const offset = 30;

        // Copy Nodes
        const newNodes: MapNode[] = nodes.map(node => {
          const newId = `node_${Date.now()}_${Math.random().toString(36).substring(2, 7)}_${Math.random().toString(36).substring(2, 5)}`;
          idMap[node.id] = newId;
          return {
            ...node,
            id: newId,
            mapId: map.id,
            x: node.x + offset,
            y: node.y + offset
          };
        });

        // Copy Notes
        const newNotes: VisualNote[] = notes.map(note => {
          const newId = `note_${Date.now()}_${Math.random().toString(36).substring(2, 7)}_${Math.random().toString(36).substring(2, 5)}`;
          idMap[note.id] = newId;
          return {
            ...note,
            id: newId,
            mapId: map.id,
            x: note.x + offset,
            y: note.y + offset
          };
        });

        // Copy Images
        const newImages = images.map(img => {
          const newId = `img_${Date.now()}_${Math.random().toString(36).substring(2, 7)}_${Math.random().toString(36).substring(2, 5)}`;
          idMap[img.id] = newId;
          return {
            ...img,
            id: newId,
            mapId: map.id,
            x: img.x + offset,
            y: img.y + offset
          };
        });

        // Copy Links
        const newLinks: MapLink[] = [];
        const allAvailableNodes = [...map.nodes, ...newNodes];

        for (const link of links) {
          const newLinkId = `link_${Date.now()}_${Math.random().toString(36).substring(2, 7)}_${Math.random().toString(36).substring(2, 5)}`;

          let fromNodeId = link.fromNodeId;
          if (fromNodeId && idMap[fromNodeId]) {
            fromNodeId = idMap[fromNodeId];
          }

          let toNodeId = link.toNodeId;
          if (toNodeId && idMap[toNodeId]) {
            toNodeId = idMap[toNodeId];
          }

          const waypoints = link.waypoints?.map(wp => ({
            ...wp,
            x: wp.x + offset,
            y: wp.y + offset
          }));

          const hasValidFrom = (fromNodeId && allAvailableNodes.some(n => n.id === fromNodeId)) || !!link.fromPoint || !!link.fromWaypoint;
          const hasValidTo = (toNodeId && allAvailableNodes.some(n => n.id === toNodeId)) || !!link.toPoint || !!link.toWaypoint;

          if (hasValidFrom && hasValidTo) {
            newLinks.push({
              ...link,
              id: newLinkId,
              mapId: map.id,
              fromNodeId,
              toNodeId,
              waypoints
            });
          }
        }

        const newSelectedKeys: string[] = [
          ...newNodes.map(n => `node:${n.id}`),
          ...newNotes.map(n => `note:${n.id}`),
          ...newImages.map(i => `image:${i.id}`),
          ...newLinks.map(l => `link:${l.id}`)
        ];

        const updatedMap: NetworkMap = {
          ...map,
          nodes: [...map.nodes, ...newNodes],
          notes: [...map.notes, ...newNotes],
          images: [...(map.images || []), ...newImages],
          links: [...map.links, ...newLinks]
        };

        setSelectedObjectKeys(newSelectedKeys);
        persistMapToServer(updatedMap);

        return;
      }

      // Undo shortcut (Ctrl+Z / Cmd+Z / Ctrl+Я)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z' || e.key === 'я' || e.key === 'Я')) {
        e.preventDefault();
        if (isLocked) {
          alert(t.mapIsLocked || "Карту заблоковано!");
          return;
        }
        if (undoHistoryRef.current.length > 0) {
          const previousSnapshot = undoHistoryRef.current.pop()!;
          const updatedMap = {
            ...map,
            nodes: previousSnapshot.nodes,
            links: previousSnapshot.links,
            notes: previousSnapshot.notes,
            zones: previousSnapshot.zones || [],
            images: previousSnapshot.images || []
          };
          persistMapToServer(updatedMap);
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedObjectKeys.length === 0) return;

        e.preventDefault();

        if (isLocked) {
          alert(t.mapIsLocked || "Карту заблоковано! Розблокуйте для редагування або видалення.");
          return;
        }

        pushUndoState();

        let updatedMap = { ...map };
        let changed = false;

        selectedObjectKeys.forEach((key) => {
          const [type, id] = key.split(':');
          if (type === 'node') {
            updatedMap.nodes = updatedMap.nodes.filter(n => n.id !== id);
            changed = true;
          } else if (type === 'note') {
            updatedMap.notes = updatedMap.notes.filter(n => n.id !== id);
            changed = true;
          } else if (type === 'image') {
            updatedMap.images = (updatedMap.images || []).filter(i => i.id !== id);
            changed = true;
          } else if (type === 'link') {
            updatedMap.links = updatedMap.links.filter(l => l.id !== id);
            changed = true;
          }
        });

        if (changed) {
          const validNodeIds = new Set<string>(updatedMap.nodes.map(n => n.id));
          updatedMap.links = cascadeCleanLinks(updatedMap.links, validNodeIds);
          setSelectedObjectKeys([]);
          persistMapToServer(updatedMap);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedObjectKeys, map, token, onUpdateMap, isLocked, isEditable, t.confirmDeleteSelected]);

  // Dragging Handlers
  const handleNodeMouseDown = (e: React.MouseEvent, nodeId: string) => {
    mouseDownPosRef.current = { x: e.clientX, y: e.clientY };
    if (!isEditable || isLocked) return;
    e.stopPropagation();

    const key = `node:${nodeId}`;
    let currentKeys = selectedObjectKeys;

    if (e.ctrlKey || e.shiftKey || e.metaKey) {
      if (selectedObjectKeys.includes(key)) {
        currentKeys = selectedObjectKeys.filter(k => k !== key);
      } else {
        currentKeys = [...selectedObjectKeys, key];
      }
      setSelectedObjectKeys(currentKeys);
    } else {
      if (!selectedObjectKeys.includes(key)) {
        currentKeys = [key];
        setSelectedObjectKeys(currentKeys);
      }
    }

    const initialPositions: Record<string, { x: number; y: number }> = {};
    currentKeys.forEach(k => {
      const [kType, kId] = k.split(':');
      if (kType === 'node') {
        const n = map.nodes.find(node => node.id === kId);
        if (n) initialPositions[k] = { x: n.x, y: n.y };
      } else if (kType === 'note') {
        const n = map.notes.find(note => note.id === kId);
        if (n) initialPositions[k] = { x: n.x, y: n.y };
      } else if (kType === 'image') {
        const img = (map.images || []).find(i => i.id === kId);
        if (img) initialPositions[k] = { x: img.x, y: img.y };
      }
    });

    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      initialPositions
    };
    setMultiDragDelta({ x: 0, y: 0 });

    const node = map.nodes.find(n => n.id === nodeId);
    if (!node) return;

    setDraggedNodeId(nodeId);
    setDragOffset({
      x: e.clientX / zoom - node.x,
      y: e.clientY / zoom - node.y
    });
    setDragPos({ x: node.x, y: node.y });
  };

  const handleNodeClick = (e: React.MouseEvent, nodeId: string) => {
    e.stopPropagation();
    if (Date.now() - lastTouchPanAtRef.current < 350) return;
    setViewerNoteId(null);

    if (e.ctrlKey || e.shiftKey || e.metaKey) {
      // Modifier was already handled in handleNodeMouseDown!
      return;
    }

    const startPos = mouseDownPosRef.current;
    if (startPos) {
      const dist = Math.hypot(e.clientX - startPos.x, e.clientY - startPos.y);
      if (dist > 5) return; // Dragged, ignore click
    }

    handleSelectObject('node', nodeId, e);

    if (selectedObjectKeys.length > 1) {
      setActiveNodePopoverId(null);
      return;
    }

    if (connectingFromWaypoint) {
      if (!isEditable || isLocked) {
        setConnectingFromWaypoint(null);
        return;
      }
      const targetNode = map.nodes.find(n => n.id === nodeId);
      const isPower = targetNode?.type === 'ups';
      const newLink: MapLink = {
        id: `link_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        mapId: map.id,
        fromNodeId: '',
        toNodeId: nodeId,
        fromWaypoint: { linkId: connectingFromWaypoint.linkId, index: connectingFromWaypoint.index },
        speed: '100M',
        lacpCount: 1,
        medium: isPower ? 'power' : 'twisted_pair',
        customColor: '#000000'
      };
      const updatedMap = { ...map, links: [...map.links, newLink] };
      setConnectingFromWaypoint(null);
      persistMapToServer(updatedMap);
      return;
    }

    if (connectingFromNodeId) {
      if (!isEditable || isLocked) {
        setConnectingFromNodeId(null);
        return;
      }
      if (connectingFromNodeId !== nodeId) {
        const fromN = map.nodes.find(n => n.id === connectingFromNodeId);
        const toN = map.nodes.find(n => n.id === nodeId);
        const isPower = fromN?.type === 'ups' || toN?.type === 'ups';
        setLinkToEdit({
          id: '',
          mapId: map.id,
          fromNodeId: connectingFromNodeId,
          toNodeId: nodeId,
          fromPort: isPower ? '' : 'port 1',
          toPort: isPower ? '' : 'port 1',
          speed: '100M',
          lacpCount: 1,
          medium: isPower ? 'power' : 'twisted_pair'
        });
        setIsLinkModalOpen(true);
      }
      setConnectingFromNodeId(null);
      return;
    }

    setActiveNodePopoverId(prev => prev === nodeId ? null : nodeId);
  };

  const handleNoteMouseDown = (e: React.MouseEvent, noteId: string) => {
    mouseDownPosRef.current = { x: e.clientX, y: e.clientY };
    if (!isEditable || isLocked) return;
    e.stopPropagation();

    const key = `note:${noteId}`;
    let currentKeys = selectedObjectKeys;

    if (e.ctrlKey || e.shiftKey || e.metaKey) {
      if (selectedObjectKeys.includes(key)) {
        currentKeys = selectedObjectKeys.filter(k => k !== key);
      } else {
        currentKeys = [...selectedObjectKeys, key];
      }
      setSelectedObjectKeys(currentKeys);
    } else {
      if (!selectedObjectKeys.includes(key)) {
        currentKeys = [key];
        setSelectedObjectKeys(currentKeys);
      }
    }

    const initialPositions: Record<string, { x: number; y: number }> = {};
    currentKeys.forEach(k => {
      const [kType, kId] = k.split(':');
      if (kType === 'node') {
        const n = map.nodes.find(node => node.id === kId);
        if (n) initialPositions[k] = { x: n.x, y: n.y };
      } else if (kType === 'note') {
        const n = map.notes.find(note => note.id === kId);
        if (n) initialPositions[k] = { x: n.x, y: n.y };
      } else if (kType === 'image') {
        const img = (map.images || []).find(i => i.id === kId);
        if (img) initialPositions[k] = { x: img.x, y: img.y };
      }
    });

    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      initialPositions
    };
    setMultiDragDelta({ x: 0, y: 0 });

    const note = map.notes.find(n => n.id === noteId);
    if (!note) return;

    setDraggedNoteId(noteId);
    setDragOffset({
      x: e.clientX / zoom - note.x,
      y: e.clientY / zoom - note.y
    });
    setDragPos({ x: note.x, y: note.y });
  };

  const handleNoteClick = (e: React.MouseEvent, noteId: string) => {
    e.stopPropagation();
    if (Date.now() - lastTouchPanAtRef.current < 350) return;

    if (isNarrowMobile) {
      setActiveNodePopoverId(null);
      setViewerNoteId(noteId);
      return;
    }

    if (e.ctrlKey || e.shiftKey || e.metaKey) {
      // Modifier was already handled in handleNoteMouseDown!
      return;
    }

    const startPos = mouseDownPosRef.current;
    if (startPos) {
      const dist = Math.hypot(e.clientX - startPos.x, e.clientY - startPos.y);
      if (dist > 5) return; // Dragged, ignore click
    }

    handleSelectObject('note', noteId, e);
  };

  const handleWaypointMouseDown = (e: React.MouseEvent, linkId: string, index: number) => {
    if (!isEditable || isLocked) return;
    e.stopPropagation();
    mouseDownPosRef.current = { x: e.clientX, y: e.clientY };
    const link = map.links.find(l => l.id === linkId);
    const wp = link?.waypoints?.[index];
    if (wp) {
      setDraggedWaypoint({ linkId, index });
      setDragPos({ x: wp.x, y: wp.y });
    }
  };

  const applyFitToContent = (isAutoFit = false) => {
    const cWidthNum = parseInt(cWidth, 10) || 3200;
    const cHeightNum = parseInt(cHeight, 10) || 2400;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    if ((map.nodes && map.nodes.length > 0) || (map.notes && map.notes.length > 0) || (map.zones && map.zones.length > 0)) {
      (map.nodes || []).forEach(n => {
        if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
        const { width: nw, height: nh } = getNodeDimensions(n);
        if (n.x < minX) minX = n.x;
        if (n.y < minY) minY = n.y;
        if (n.x + nw > maxX) maxX = n.x + nw;
        if (n.y + nh > maxY) maxY = n.y + nh;
      });

      (map.notes || []).forEach(n => {
        if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
        const { w, h } = getNoteEffectiveDimensions(n);
        if (n.x < minX) minX = n.x;
        if (n.y < minY) minY = n.y;
        if (n.x + w > maxX) maxX = n.x + w;
        if (n.y + h > maxY) maxY = n.y + h;
      });

      (map.zones || []).forEach(z => {
        if (!Number.isFinite(z.x) || !Number.isFinite(z.y)) return;
        const w = z.width || 360;
        const h = z.height || 240;
        if (z.x < minX) minX = z.x;
        if (z.y < minY) minY = z.y;
        if (z.x + w > maxX) maxX = z.x + w;
        if (z.y + h > maxY) maxY = z.y + h;
      });

      (map.links || []).forEach(l => {
        (l.waypoints || []).forEach(wp => {
          if (!Number.isFinite(wp.x) || !Number.isFinite(wp.y)) return;
          if (wp.x < minX) minX = wp.x;
          if (wp.y < minY) minY = wp.y;
          if (wp.x > maxX) maxX = wp.x;
          if (wp.y > maxY) maxY = wp.y;
        });
      });

      if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
        minX = 0;
        minY = 0;
        maxX = cWidthNum;
        maxY = cHeightNum;
      } else {
        minX -= 60;
        minY -= 60;
        maxX += 60;
        maxY += 60;
      }
    } else {
      minX = 0;
      minY = 0;
      maxX = cWidthNum;
      maxY = cHeightNum;
    }

    const bboxW = Math.max(300, maxX - minX);
    const bboxH = Math.max(200, maxY - minY);

    const viewport = canvasRef.current;
    const vWidth = viewport?.clientWidth || 1200;
    const vHeight = viewport?.clientHeight || 800;

    const scaleX = vWidth / bboxW;
    const scaleY = vHeight / bboxH;
    const fitZoom = Math.min(2.0, Math.max(0.15, Math.min(scaleX, scaleY) * 0.9));
    const roundedZoom = Number(fitZoom.toFixed(2));

    const contentCenterX = (minX + maxX) / 2;
    const contentCenterY = (minY + maxY) / 2;

    const targetPanX = Math.round((vWidth / (2 * roundedZoom)) - contentCenterX);
    const targetPanY = Math.round((vHeight / (2 * roundedZoom)) - contentCenterY);

    const clampedPan = clampPan({ x: targetPanX, y: targetPanY }, roundedZoom);

    zoomRef.current = roundedZoom;
    panRef.current = clampedPan;
    if (isAutoFit) {
      autoFitViewportRef.current = { mapId: map.id, zoom: roundedZoom, panX: clampedPan.x, panY: clampedPan.y };
      pendingAutoFitMapIdRef.current = null;
    } else {
      autoFitViewportRef.current = null;
      pendingAutoFitMapIdRef.current = null;
    }

    setZoom(roundedZoom);
    setPan(clampedPan);
  };
  applyFitToContentRef.current = applyFitToContent;

  const handleFitToContent = () => applyFitToContent(false);

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 && e.button !== 1) return;

    // Prevent browser auto-scroll and default text selection highlights
    e.preventDefault();

    setActiveNodePopoverId(null);

    const rect = canvasRef.current?.getBoundingClientRect();
    const canvasX = rect ? Math.round((e.clientX - rect.left) / zoom - pan.x) : 0;
    const canvasY = rect ? Math.round((e.clientY - rect.top) / zoom - pan.y) : 0;

    if (e.button === 1) {
      setIsPanningMap(true);
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y
      };
      return;
    }

    if (!isNarrowMobile && (e.ctrlKey || e.metaKey)) {
      setIsBoxSelecting(true);
      setBoxStartPos({ x: canvasX, y: canvasY });
      setBoxCurrentPos({ x: canvasX, y: canvasY });
      return;
    }

    if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
      setSelectedObjectKeys([]);
    }

    // Left click drag pan on canvas background
    setIsPanningMap(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y
    };
  };

  const computeSnappedNodeDelta = useCallback(
    (rawDx: number, rawDy: number, altKey: boolean, cWidthNum: number, cHeightNum: number) => {
      if (
        !smartGuidesEnabled ||
        altKey ||
        !draggedNodeIdRef.current ||
        !dragStartRef.current
      ) {
        setActiveSmartGuides(null);
        return { x: rawDx, y: rawDy };
      }

      const keys = Object.keys(dragStartRef.current.initialPositions);
      const draggedKey = `node:${draggedNodeIdRef.current}`;
      if (keys.length !== 1 || keys[0] !== draggedKey) {
        setActiveSmartGuides(null);
        return { x: rawDx, y: rawDy };
      }

      const currentMap = mapRef.current;
      const draggingNode = currentMap.nodes.find((n) => n.id === draggedNodeIdRef.current);
      const initialPos = dragStartRef.current.initialPositions[draggedKey];
      if (!draggingNode || !initialPos) {
        setActiveSmartGuides(null);
        return { x: rawDx, y: rawDy };
      }

      const { width: nw, height: nh } = getNodeDimensions(draggingNode);
      const candX = Math.max(0, Math.min(cWidthNum - nw, initialPos.x + rawDx));
      const candY = Math.max(0, Math.min(cHeightNum - nh, initialPos.y + rawDy));

      const otherNodes: NodeRect[] = [];
      for (const n of currentMap.nodes) {
        if (n.id === draggingNode.id) continue;
        const dim = getNodeDimensions(n);
        otherNodes.push({
          id: n.id,
          x: n.x,
          y: n.y,
          width: dim.width,
          height: dim.height,
        });
      }

      const hasBackgroundCenter =
        (currentMap.bgType === 'image' || currentMap.bgType === 'leaflet') &&
        Boolean(currentMap.bgImageUrl || currentMap.leafletSnapshot);

      const snapResult = computeSmartSnap({
        draggedRect: { id: draggingNode.id, x: candX, y: candY, width: nw, height: nh },
        otherNodes,
        canvasWidth: cWidthNum,
        canvasHeight: cHeightNum,
        hasBackgroundCenter,
        zoom,
      });

      if (snapResult.guides.length > 0 || snapResult.spacingTicks.length > 0) {
        setActiveSmartGuides({
          guides: snapResult.guides,
          spacingTicks: snapResult.spacingTicks,
        });
      } else {
        setActiveSmartGuides(null);
      }

      return {
        x: snapResult.x - initialPos.x,
        y: snapResult.y - initialPos.y,
      };
    },
    [smartGuidesEnabled, zoom]
  );

  const handleMouseMove = (e: React.MouseEvent) => {
    const cWidthNum = parseInt(cWidth, 10) || 3200;
    const cHeightNum = parseInt(cHeight, 10) || 2400;

    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect) {
      const canvasX = Math.round((e.clientX - rect.left) / zoom - pan.x);
      const canvasY = Math.round((e.clientY - rect.top) / zoom - pan.y);
      setMouseCanvasPos({ x: canvasX, y: canvasY });

      if (isBoxSelecting) {
        window.getSelection()?.removeAllRanges();
        setBoxCurrentPos({ x: canvasX, y: canvasY });
        return;
      }
    }

    if (dragStartRef.current && isEditable) {
      const dx = Math.round((e.clientX - dragStartRef.current.clientX) / zoom);
      const dy = Math.round((e.clientY - dragStartRef.current.clientY) / zoom);
      setMultiDragDelta(computeSnappedNodeDelta(dx, dy, e.altKey, cWidthNum, cHeightNum));
      return;
    }

    if (isPanningMap && panStartRef.current) {
      const dx = (e.clientX - panStartRef.current.x) / zoom;
      const dy = (e.clientY - panStartRef.current.y) / zoom;
      const rawPanX = panStartRef.current.startPanX + dx;
      const rawPanY = panStartRef.current.startPanY + dy;

      const clamped = clampPan({ x: rawPanX, y: rawPanY }, zoom);
      setPan(clamped);
      return;
    }

    if (zoneInteraction && isEditable && !isLocked) {
      const dx = Math.round((e.clientX - zoneInteraction.startClientX) / zoom);
      const dy = Math.round((e.clientY - zoneInteraction.startClientY) / zoom);
      const init = zoneInteraction.initialRect;
      const MIN_W = 140;
      const MIN_H = 90;

      if (zoneInteraction.mode === 'drag') {
        setZoneInteraction((prev) =>
          prev
            ? {
              ...prev,
              currentRect: {
                ...init,
                x: init.x + dx,
                y: init.y + dy,
              },
            }
            : null
        );
      } else {
        let nextX = init.x;
        let nextY = init.y;
        let nextW = init.width;
        let nextH = init.height;
        const handle = zoneInteraction.handle;

        if (handle === 'se' || handle === 'ne') {
          nextW = Math.max(MIN_W, init.width + dx);
        }
        if (handle === 'sw' || handle === 'nw') {
          const clampedW = Math.max(MIN_W, init.width - dx);
          nextX = init.x + (init.width - clampedW);
          nextW = clampedW;
        }
        if (handle === 'se' || handle === 'sw') {
          nextH = Math.max(MIN_H, init.height + dy);
        }
        if (handle === 'ne' || handle === 'nw') {
          const clampedH = Math.max(MIN_H, init.height - dy);
          nextY = init.y + (init.height - clampedH);
          nextH = clampedH;
        }

        setZoneInteraction((prev) =>
          prev
            ? {
              ...prev,
              currentRect: { x: nextX, y: nextY, width: nextW, height: nextH },
            }
            : null
        );
      }
      return;
    }

    if (noteResize && isEditable && !isLocked) {
      const nextRect = computeNoteResizeRect(noteResize, e.clientX, e.clientY);
      const updated = { ...noteResize, currentRect: nextRect };
      noteResizeRef.current = updated;
      setNoteResize(updated);
      return;
    }

    if (draggedWaypoint && isEditable) {
      if (!rect) return;
      const canvasX = Math.max(0, Math.min(cWidthNum, Math.round((e.clientX - rect.left) / zoom - pan.x)));
      const canvasY = Math.max(0, Math.min(cHeightNum, Math.round((e.clientY - rect.top) / zoom - pan.y)));
      setDragPos({ x: canvasX, y: canvasY });
      return;
    }

    if (draggedNodeId && isEditable) {
      const draggingNode = map.nodes.find(n => n.id === draggedNodeId);
      const { width: nw, height: nh } = draggingNode ? getNodeDimensions(draggingNode) : { width: 160, height: 44 };
      let newX = Math.round(e.clientX / zoom - dragOffset.x);
      let newY = Math.round(e.clientY / zoom - dragOffset.y);
      newX = Math.max(0, Math.min(cWidthNum - nw, newX));
      newY = Math.max(0, Math.min(cHeightNum - nh, newY));
      setDragPos({ x: newX, y: newY });
    } else if (draggedNoteId && isEditable) {
      const draggingNote = map.notes.find(n => n.id === draggedNoteId);
      const { w: nw, h: nh } = draggingNote ? getNoteEffectiveDimensions(draggingNote) : { w: 160, h: 44 };
      const isDyn = !!draggingNote?.isDynamicSize;
      const capScale = isDyn ? Math.min(1 / zoom, cWidthNum / nw, cHeightNum / nh) : 1;
      const renW = nw * capScale;
      const renH = nh * capScale;
      const minX = isDyn ? (renW / 2) - nw / 2 : 0;
      const maxX = isDyn ? cWidthNum - nw / 2 - (renW / 2) : cWidthNum - nw;
      const minY = isDyn ? (renH / 2) - nh / 2 : 0;
      const maxY = isDyn ? cHeightNum - nh / 2 - (renH / 2) : cHeightNum - nh;

      let newX = Math.round(e.clientX / zoom - dragOffset.x);
      let newY = Math.round(e.clientY / zoom - dragOffset.y);
      newX = Math.max(Math.min(minX, maxX), Math.min(Math.max(minX, maxX), newX));
      newY = Math.max(Math.min(minY, maxY), Math.min(Math.max(minY, maxY), newY));
      setDragPos({ x: newX, y: newY });
    }
  };

  const handleMouseUp = () => {
    if (isBoxSelecting) {
      const minX = Math.min(boxStartPos.x, boxCurrentPos.x);
      const maxX = Math.max(boxStartPos.x, boxCurrentPos.x);
      const minY = Math.min(boxStartPos.y, boxCurrentPos.y);
      const maxY = Math.max(boxStartPos.y, boxCurrentPos.y);
      const currentMap = mapRef.current;

      if (maxX - minX > 4 || maxY - minY > 4) {
        const selectedKeys: string[] = [];

        currentMap.nodes.forEach(n => {
          const devIp = getDeviceStatus(n.deviceId, n.label).ip;
          const nw = getNodeWidth(n, devIp);
          const nh = getNodeHeight(n, devIp);
          if (n.x < maxX && n.x + nw > minX && n.y < maxY && n.y + nh > minY) {
            selectedKeys.push(`node:${n.id}`);
          }
        });

        currentMap.notes.forEach(n => {
          const { w: nw, h: nh } = getNoteEffectiveDimensions(n);
          if (n.x < maxX && n.x + nw > minX && n.y < maxY && n.y + nh > minY) {
            selectedKeys.push(`note:${n.id}`);
          }
        });

        currentMap.links.forEach(l => {
          const fromNode = currentMap.nodes.find(n => n.id === l.fromNodeId);
          const toNode = currentMap.nodes.find(n => n.id === l.toNodeId);
          let intersects = false;

          if (fromNode) {
            const { width: nw, height: nh } = getNodeDimensions(fromNode);
            const cx = fromNode.x + nw / 2;
            const cy = fromNode.y + nh / 2;
            if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY) intersects = true;
          }
          if (toNode) {
            const { width: nw, height: nh } = getNodeDimensions(toNode);
            const cx = toNode.x + nw / 2;
            const cy = toNode.y + nh / 2;
            if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY) intersects = true;
          }
          if (l.waypoints) {
            l.waypoints.forEach(wp => {
              if (wp.x >= minX && wp.x <= maxX && wp.y >= minY && wp.y <= maxY) intersects = true;
            });
          }

          if (intersects) {
            selectedKeys.push(`link:${l.id}`);
          }
        });

        setSelectedObjectKeys(prev => Array.from(new Set([...prev, ...selectedKeys])));
      }

      setIsBoxSelecting(false);
      return;
    }

    if (isPanningMap) {
      setIsPanningMap(false);
      panStartRef.current = null;
    }

    if (dragStartRef.current) {
      const dragStart = dragStartRef.current;
      const { x: dx, y: dy } = multiDragDeltaRef.current;

      // Clear drag refs synchronously before state updates to prevent double-commits
      dragStartRef.current = null;
      draggedNodeIdRef.current = null;
      draggedNoteIdRef.current = null;
      setMultiDragDelta({ x: 0, y: 0 });
      setDraggedNodeId(null);
      setDraggedNoteId(null);
      setActiveSmartGuides(null);

      if (dx !== 0 || dy !== 0) {
        pushUndoState();
        const currentMap = mapRef.current;

        const updatedNodes = currentMap.nodes.map(n => {
          const k = `node:${n.id}`;
          if (dragStart.initialPositions[k]) {
            return { ...n, x: dragStart.initialPositions[k].x + dx, y: dragStart.initialPositions[k].y + dy };
          }
          return n;
        });

        const updatedNotes = currentMap.notes.map(n => {
          const k = `note:${n.id}`;
          if (dragStart.initialPositions[k]) {
            return { ...n, x: dragStart.initialPositions[k].x + dx, y: dragStart.initialPositions[k].y + dy };
          }
          return n;
        });

        const updatedImages = (currentMap.images || []).map(img => {
          const k = `image:${img.id}`;
          if (dragStart.initialPositions[k]) {
            return { ...img, x: dragStart.initialPositions[k].x + dx, y: dragStart.initialPositions[k].y + dy };
          }
          return img;
        });

        const updatedMap = { ...currentMap, nodes: updatedNodes, notes: updatedNotes, images: updatedImages };
        persistMapToServer(updatedMap);
      }

      return;
    }

    if (zoneInteraction) {
      const { zoneId, initialRect, currentRect } = zoneInteraction;
      setZoneInteraction(null);
      const changed =
        initialRect.x !== currentRect.x ||
        initialRect.y !== currentRect.y ||
        initialRect.width !== currentRect.width ||
        initialRect.height !== currentRect.height;

      if (changed) {
        pushUndoState();
        const currentMap = mapRef.current;
        const updatedZones = (currentMap.zones || []).map((z) =>
          z.id === zoneId
            ? { ...z, x: currentRect.x, y: currentRect.y, width: currentRect.width, height: currentRect.height }
            : z
        );
        const updatedMap = { ...currentMap, zones: updatedZones };
        persistMapToServer(updatedMap, { zones: updatedZones });
      }
      return;
    }

    if (noteResizeRef.current) {
      const { noteId, initialRect, currentRect } = noteResizeRef.current;
      noteResizeRef.current = null;
      setNoteResize(null);
      const changed =
        initialRect.x !== currentRect.x ||
        initialRect.y !== currentRect.y ||
        initialRect.width !== currentRect.width ||
        initialRect.height !== currentRect.height;

      if (changed) {
        pushUndoState();
        const currentMap = mapRef.current;
        const updatedNotes = currentMap.notes.map((n) =>
          n.id === noteId
            ? {
                ...n,
                x: currentRect.x,
                y: currentRect.y,
                width: currentRect.width,
                height: currentRect.height,
                customSize: true,
              }
            : n
        );
        persistMapToServer({ ...currentMap, notes: updatedNotes }, { notes: updatedNotes });
      }
      return;
    }

    if (draggedWaypoint) {
      const wp = draggedWaypoint;
      const finalPos = dragPosRef.current;
      setDraggedWaypoint(null);
      pushUndoState();
      const currentMap = mapRef.current;
      const updatedLinks = currentMap.links.map(l => {
        if (l.id === wp.linkId && l.waypoints) {
          const newWaypoints = [...l.waypoints];
          newWaypoints[wp.index] = { x: finalPos.x, y: finalPos.y };
          return { ...l, waypoints: newWaypoints };
        }
        return l;
      });
      const updatedMap = { ...currentMap, links: updatedLinks };
      persistMapToServer(updatedMap);
      return;
    }

    if (draggedNodeIdRef.current) {
      const nodeId = draggedNodeIdRef.current;
      const finalPos = dragPosRef.current;
      draggedNodeIdRef.current = null;
      setDraggedNodeId(null);
      setActiveSmartGuides(null);
      pushUndoState();
      const currentMap = mapRef.current;
      const updatedNodes = currentMap.nodes.map(n =>
        n.id === nodeId ? { ...n, x: finalPos.x, y: finalPos.y } : n
      );
      const updatedMap = { ...currentMap, nodes: updatedNodes };
      persistMapToServer(updatedMap);
    } else if (draggedNoteIdRef.current) {
      const noteId = draggedNoteIdRef.current;
      const finalPos = dragPosRef.current;
      draggedNoteIdRef.current = null;
      setDraggedNoteId(null);
      pushUndoState();
      const currentMap = mapRef.current;
      const updatedNotes = currentMap.notes.map(n =>
        n.id === noteId ? { ...n, x: finalPos.x, y: finalPos.y } : n
      );
      const updatedMap = { ...currentMap, notes: updatedNotes };
      persistMapToServer(updatedMap);
    }
  };

  const handleMouseUpRef = useRef(handleMouseUp);
  handleMouseUpRef.current = handleMouseUp;

  // Global mousemove/mouseup listener for fluid node/note/waypoint dragging & box selection
  useEffect(() => {
    if (!draggedNodeId && !draggedNoteId && !draggedWaypoint && !dragStartRef.current && !zoneInteraction && !noteResize && !isBoxSelecting && !isPanningMap) return;

    const handleWindowMouseMove = (e: MouseEvent) => {
      const cWidthNum = parseInt(cWidth, 10) || 3200;
      const cHeightNum = parseInt(cHeight, 10) || 2400;

      const rect = canvasRef.current?.getBoundingClientRect();
      if (rect && isBoxSelecting) {
        window.getSelection()?.removeAllRanges();
        const canvasX = Math.round((e.clientX - rect.left) / zoom - pan.x);
        const canvasY = Math.round((e.clientY - rect.top) / zoom - pan.y);
        setBoxCurrentPos({ x: canvasX, y: canvasY });
        return;
      }

      if (dragStartRef.current && isEditable) {
        const dx = Math.round((e.clientX - dragStartRef.current.clientX) / zoom);
        const dy = Math.round((e.clientY - dragStartRef.current.clientY) / zoom);
        setMultiDragDelta(computeSnappedNodeDelta(dx, dy, e.altKey, cWidthNum, cHeightNum));
        return;
      }

      if (zoneInteraction && isEditable && !isLocked) {
        const dx = Math.round((e.clientX - zoneInteraction.startClientX) / zoom);
        const dy = Math.round((e.clientY - zoneInteraction.startClientY) / zoom);
        const init = zoneInteraction.initialRect;
        const MIN_W = 140;
        const MIN_H = 90;

        if (zoneInteraction.mode === 'drag') {
          setZoneInteraction((prev) =>
            prev
              ? {
                ...prev,
                currentRect: {
                  ...init,
                  x: init.x + dx,
                  y: init.y + dy,
                },
              }
              : null
          );
        } else {
          let nextX = init.x;
          let nextY = init.y;
          let nextW = init.width;
          let nextH = init.height;
          const handle = zoneInteraction.handle;

          if (handle === 'se' || handle === 'ne') {
            nextW = Math.max(MIN_W, init.width + dx);
          }
          if (handle === 'sw' || handle === 'nw') {
            const clampedW = Math.max(MIN_W, init.width - dx);
            nextX = init.x + (init.width - clampedW);
            nextW = clampedW;
          }
          if (handle === 'se' || handle === 'sw') {
            nextH = Math.max(MIN_H, init.height + dy);
          }
          if (handle === 'ne' || handle === 'nw') {
            const clampedH = Math.max(MIN_H, init.height - dy);
            nextY = init.y + (init.height - clampedH);
            nextH = clampedH;
          }

          setZoneInteraction((prev) =>
            prev
              ? {
                ...prev,
                currentRect: { x: nextX, y: nextY, width: nextW, height: nextH },
              }
              : null
          );
        }
        return;
      }

      if (noteResize && isEditable && !isLocked) {
        const nextRect = computeNoteResizeRect(noteResize, e.clientX, e.clientY);
        const updated = { ...noteResize, currentRect: nextRect };
        noteResizeRef.current = updated;
        setNoteResize(updated);
        return;
      }

      if (draggedWaypoint && isEditable) {
        if (!rect) return;
        const canvasX = Math.max(0, Math.min(cWidthNum, Math.round((e.clientX - rect.left) / zoom - pan.x)));
        const canvasY = Math.max(0, Math.min(cHeightNum, Math.round((e.clientY - rect.top) / zoom - pan.y)));
        setDragPos({ x: canvasX, y: canvasY });
        return;
      }

      if (draggedNodeId && isEditable) {
        const draggingNode = map.nodes.find(n => n.id === draggedNodeId);
        const { width: nw, height: nh } = draggingNode ? getNodeDimensions(draggingNode) : { width: 160, height: 44 };
        let newX = Math.round(e.clientX / zoom - dragOffset.x);
        let newY = Math.round(e.clientY / zoom - dragOffset.y);
        newX = Math.max(0, Math.min(cWidthNum - nw, newX));
        newY = Math.max(0, Math.min(cHeightNum - nh, newY));
        setDragPos({ x: newX, y: newY });
      } else if (draggedNoteId && isEditable) {
        const draggingNote = map.notes.find(n => n.id === draggedNoteId);
        const { w: nw, h: nh } = draggingNote ? getNoteEffectiveDimensions(draggingNote) : { w: 160, h: 44 };
        const isDyn = !!draggingNote?.isDynamicSize;
        const capScale = isDyn ? Math.min(1 / zoom, cWidthNum / nw, cHeightNum / nh) : 1;
        const renW = nw * capScale;
        const renH = nh * capScale;
        const minX = isDyn ? (renW / 2) - nw / 2 : 0;
        const maxX = isDyn ? cWidthNum - nw / 2 - (renW / 2) : cWidthNum - nw;
        const minY = isDyn ? (renH / 2) - nh / 2 : 0;
        const maxY = isDyn ? cHeightNum - nh / 2 - (renH / 2) : cHeightNum - nh;

        let newX = Math.round(e.clientX / zoom - dragOffset.x);
        let newY = Math.round(e.clientY / zoom - dragOffset.y);
        newX = Math.max(Math.min(minX, maxX), Math.min(Math.max(minX, maxX), newX));
        newY = Math.max(Math.min(minY, maxY), Math.min(Math.max(minY, maxY), newY));
        setDragPos({ x: newX, y: newY });
      }
    };

    const handleWindowMouseUp = () => {
      setActiveSmartGuides(null);
      handleMouseUpRef.current();
    };

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setActiveSmartGuides(null);
      }
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    window.addEventListener('pointerup', handleWindowMouseUp);
    window.addEventListener('blur', handleWindowMouseUp);
    window.addEventListener('keydown', handleWindowKeyDown);

    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
      window.removeEventListener('pointerup', handleWindowMouseUp);
      window.removeEventListener('blur', handleWindowMouseUp);
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [draggedNodeId, draggedNoteId, draggedWaypoint, zoneInteraction, noteResize, dragOffset, dragPos, multiDragDelta, zoom, pan, isEditable, isLocked, cWidth, cHeight, isBoxSelecting, isPanningMap, computeSnappedNodeDelta]);

  const showDropWarning = (message: string) => {
    setDropWarningToast(message);
    if (dropWarningTimerRef.current) window.clearTimeout(dropWarningTimerRef.current);
    dropWarningTimerRef.current = window.setTimeout(() => {
      setDropWarningToast(null);
      dropWarningTimerRef.current = null;
    }, 3000);
  };

  // Drag and Drop device onto map canvas from sidebar
  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isEditable) {
      showDropWarning(t.readOnlyDropWarning || t.readOnlyNotice || 'Read-only access');
      return;
    }
    if (isLocked) {
      showDropWarning(t.editingOffDropWarning || 'Editing mode is off. Enable «Editing» to add elements.');
      setHighlightEditBtn(true);
      if (highlightEditTimerRef.current) window.clearTimeout(highlightEditTimerRef.current);
      highlightEditTimerRef.current = window.setTimeout(() => {
        setHighlightEditBtn(false);
        highlightEditTimerRef.current = null;
      }, 2000);
      return;
    }
    const deviceId = e.dataTransfer.getData('text/plain');
    const dev = devices.find(d => d.id === deviceId);
    if (!dev) return;

    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const cWidthNum = parseInt(cWidth, 10) || 3200;
    const cHeightNum = parseInt(cHeight, 10) || 2400;
    const curZoom = zoomRef.current;
    const curPan = panRef.current;
    const currentMap = mapRef.current;

    const worldX = (e.clientX - rect.left) / curZoom - curPan.x;
    const worldY = (e.clientY - rect.top) / curZoom - curPan.y;

    const tempNode = buildDeviceMapNode(dev, 0, 0, 0);
    const { width: nw, height: nh } = getNodeDimensions(tempNode);
    const x = Math.max(10, Math.min(Math.max(10, cWidthNum - nw), Math.round(worldX - nw / 2)));
    const y = Math.max(10, Math.min(Math.max(10, cHeightNum - nh), Math.round(worldY - nh / 2)));

    const newNode: MapNode = { ...tempNode, x, y };

    pushUndoState();
    const updatedMap = { ...currentMap, nodes: [...currentMap.nodes, newNode] };
    persistMapToServer(updatedMap);
  };

  const MAX_BATCH_ADD = 50;
  const BATCH_CONFIRM_THRESHOLD = 15;

  const buildDeviceMapNode = (dev: Device, x: number, y: number, idxSuffix: number = 0): MapNode => {
    const isUpsDev = dev.type === 'ups';
    const isPonOpticDev = dev.type === 'gpon_optic';
    const isClientDev = dev.type === 'client';
    const isUnmanagedDev =
      categorizeDevice(dev, globalSettings) === 'nomanagement_switches' ||
      dev.type === 'unmanaged_switch' ||
      Boolean(dev.isUnmanaged) ||
      !dev.ip?.trim() ||
      dev.pingEnabled === false;
    return {
      id: `node_${Date.now()}_${idxSuffix}_${Math.random().toString(36).substring(2, 6)}`,
      mapId: mapRef.current.id,
      deviceId: dev.id,
      label: dev.name,
      shortName: dev.shortName,
      x,
      y,
      shape: (isUpsDev || isPonOpticDev) ? 'rectangle' : (dev.shape || (isClientDev ? 'oval' : 'rectangle')),
      type: dev.type || 'switch',
      icon: isClientDev ? 'client' : (isUpsDev ? 'ups' : undefined),
      disablePing: isUnmanagedDev || isPonOpticDev,
      notes: dev.notes,
      ...(isPonOpticDev ? {
        ponElementType: dev.ponElementType || 'splitter',
        ponSplitRatio: dev.ponSplitRatio || '1:8',
        ponInSide: dev.ponInSide || 'left',
        ponOutSide: dev.ponOutSide || 'right',
      } : {}),
      ...(dev.mac ? { mac: dev.mac } : {}),
      ...(dev.deviceType ? { deviceType: dev.deviceType } : {}),
      ...(dev.contract ? { contract: dev.contract } : {}),
      ...(dev.phone ? { phone: dev.phone } : {}),
      ...(dev.vlan ? { vlan: dev.vlan } : {}),
      ...(dev.powerConsumptionW !== undefined ? { powerConsumptionW: dev.powerConsumptionW } : {}),
      ...(isUpsDev ? {
        icon: 'ups',
        disablePing: true,
        upsType: dev.upsType,
        upsVoltage: dev.upsVoltage,
        upsCapacityValue: dev.upsCapacityValue,
        upsCapacityUnit: dev.upsCapacityUnit,
        upsCapacityAh: dev.upsCapacityAh,
        upsCapacityWh: dev.upsCapacityWh,
        upsHasInverter: dev.upsHasInverter,
        upsInverterInputVoltage: dev.upsInverterInputVoltage,
        upsHasCharger: dev.upsHasCharger,
        upsChargerValue: dev.upsChargerValue,
        upsChargerUnit: dev.upsChargerUnit,
        notes: dev.notes,
      } : {}),
    };
  };

  // Add Device Node onto map from dropdown
  const handleAddDeviceNode = (dev: Device) => {
    if (!isEditable || isLocked) return;
    const cWidthNum = parseInt(cWidth, 10) || 3200;
    const cHeightNum = parseInt(cHeight, 10) || 2400;
    const curZoom = zoomRef.current;
    const curPan = panRef.current;
    const currentMap = mapRef.current;

    const rect = canvasRef.current?.getBoundingClientRect();
    const viewW = rect ? rect.width : 1200;
    const viewH = rect ? rect.height : 800;

    // Viewport center in canvas coordinates (view -> canvas)
    const viewCenterX = (viewW / 2) / curZoom - curPan.x;
    const viewCenterY = (viewH / 2) / curZoom - curPan.y;

    // Small stagger offset based on existing node count so successive added nodes don't stack directly on top of each other
    const offsetIndex = currentMap.nodes.length % 6;
    const offsetX = (offsetIndex - 2.5) * 35;
    const offsetY = (offsetIndex - 2.5) * 30;

    const rawX = Math.round(viewCenterX + offsetX - 60);
    const rawY = Math.round(viewCenterY + offsetY - 25);

    const clampedX = Math.max(10, Math.min(cWidthNum - 120, rawX));
    const clampedY = Math.max(10, Math.min(cHeightNum - 50, rawY));

    const newNode = buildDeviceMapNode(dev, clampedX, clampedY, 0);

    pushUndoState();
    const updatedMap = { ...currentMap, nodes: [...currentMap.nodes, newNode] };
    setIsAddDeviceModalOpen(false);
    setIsAddUpsModalOpen(false);
    persistMapToServer(updatedMap);
  };

  // Batch-add multiple devices atomically in a clean grid around viewport center
  const handleAddDeviceNodes = (devs: Device[]) => {
    if (!isEditable || isLocked) return;
    const currentMap = mapRef.current;
    const curZoom = zoomRef.current;
    const curPan = panRef.current;
    const seen = new Set<string>(currentMap.nodes.map(n => n.deviceId).filter(Boolean) as string[]);
    const toAdd: Device[] = [];
    for (const dev of devs) {
      if (!seen.has(dev.id)) {
        seen.add(dev.id);
        toAdd.push(dev);
        if (toAdd.length >= MAX_BATCH_ADD) break;
      }
    }
    if (toAdd.length === 0) return;
    if (toAdd.length === 1) {
      handleAddDeviceNode(toAdd[0]);
      setSelectedAddDeviceIds(new Set());
      return;
    }
    if (toAdd.length > BATCH_CONFIRM_THRESHOLD) {
      const msg = (t.confirmBatchAddDevices || 'Add {count} devices to this map?').replace('{count}', String(toAdd.length));
      if (!window.confirm(msg)) return;
    }

    const cWidthNum = parseInt(cWidth, 10) || 3200;
    const cHeightNum = parseInt(cHeight, 10) || 2400;
    const rect = canvasRef.current?.getBoundingClientRect();
    const viewW = rect ? rect.width : 1200;
    const viewH = rect ? rect.height : 800;

    const viewCenterX = (viewW / 2) / curZoom - curPan.x;
    const viewCenterY = (viewH / 2) / curZoom - curPan.y;

    const cols = Math.min(3, toAdd.length);
    const rows = Math.ceil(toAdd.length / cols);
    const colSpacing = 260;
    const rowSpacing = 95;
    const gridW = (cols - 1) * colSpacing + 180;
    const gridH = (rows - 1) * rowSpacing + 60;
    const rawStartX = viewCenterX - ((cols - 1) * colSpacing) / 2 - 80;
    const rawStartY = viewCenterY - ((rows - 1) * rowSpacing) / 2 - 25;
    const gridStartX = Math.max(20, Math.min(Math.max(20, cWidthNum - gridW - 20), rawStartX));
    const gridStartY = Math.max(20, Math.min(Math.max(20, cHeightNum - gridH - 20), rawStartY));

    const newNodes: MapNode[] = toAdd.map((dev, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      return buildDeviceMapNode(
        dev,
        Math.round(gridStartX + col * colSpacing),
        Math.round(gridStartY + row * rowSpacing),
        i
      );
    });

    pushUndoState();
    const updatedMap = { ...currentMap, nodes: [...currentMap.nodes, ...newNodes] };
    setSelectedAddDeviceIds(new Set());
    setIsAddDeviceModalOpen(false);
    setIsAddUpsModalOpen(false);
    persistMapToServer(updatedMap);
  };

  const handleAddDeviceNodesRef = useRef(handleAddDeviceNodes);
  handleAddDeviceNodesRef.current = handleAddDeviceNodes;

  useEffect(() => {
    onRegisterBatchAdd?.((devs) => handleAddDeviceNodesRef.current(devs));
    return () => onRegisterBatchAdd?.(null);
  }, [onRegisterBatchAdd]);

  useEffect(() => {
    const onBatchAdd = (e: Event) => {
      const customEvt = e as CustomEvent<{ devices?: Device[] }>;
      if (Array.isArray(customEvt.detail?.devices)) {
        handleAddDeviceNodesRef.current(customEvt.detail.devices);
      }
    };
    window.addEventListener('nettopo:batch-add-devices', onBatchAdd);
    return () => window.removeEventListener('nettopo:batch-add-devices', onBatchAdd);
  }, []);

  // Double click handlers
  const handleNodeDoubleClick = (node: MapNode, e: React.MouseEvent) => {
    if (!isEditable || isLocked) return;
    e.stopPropagation();
    if (node.type === 'ups' && !node.deviceId) {
      setUpsToEdit(node);
      setIsUpsModalOpen(true);
    } else if (node.type === 'gpon_optic') {
      setPonOpticToEdit(node);
      setIsPonOpticModalOpen(true);
    } else {
      setNodeToEdit(node);
      setIsNodeEditModalOpen(true);
    }
  };

  const handleNoteDoubleClick = (note: VisualNote, e: React.MouseEvent) => {
    if (!isEditable || isLocked) return;
    e.stopPropagation();
    setNoteToEdit(note);
    setIsNoteModalOpen(true);
  };

  const handleLinkDoubleClick = (link: MapLink, e: React.MouseEvent) => {
    if (!isEditable || isLocked) return;
    e.stopPropagation();
    setLinkToEdit(link);
    setIsLinkModalOpen(true);
  };

  // Connector Circle Click Handler
  const handleConnectorClick = (nodeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isEditable || isLocked) return;

    if (connectingFromWaypoint) {
      const targetNode = map.nodes.find(n => n.id === nodeId);
      const isPower = targetNode?.type === 'ups';
      const newLink: MapLink = {
        id: `link_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        mapId: map.id,
        fromNodeId: '',
        toNodeId: nodeId,
        fromWaypoint: { linkId: connectingFromWaypoint.linkId, index: connectingFromWaypoint.index },
        speed: '100M',
        lacpCount: 1,
        medium: isPower ? 'power' : 'twisted_pair',
        customColor: '#000000'
      };
      const updatedMap = { ...map, links: [...map.links, newLink] };
      setConnectingFromWaypoint(null);
      persistMapToServer(updatedMap);
      return;
    }

    if (!isEditable || isLocked) return;
    if (!connectingFromNodeId) {
      setConnectingFromNodeId(nodeId);
    } else {
      if (connectingFromNodeId !== nodeId) {
        const fromN = map.nodes.find(n => n.id === connectingFromNodeId);
        const toN = map.nodes.find(n => n.id === nodeId);
        const isPower = fromN?.type === 'ups' || toN?.type === 'ups';
        // Open link modal pre-configured
        setLinkToEdit({
          id: '',
          mapId: map.id,
          fromNodeId: connectingFromNodeId,
          toNodeId: nodeId,
          fromPort: isPower ? '' : 'port 1',
          toPort: isPower ? '' : 'port 1',
          speed: '100M',
          lacpCount: 1,
          medium: isPower ? 'power' : 'twisted_pair'
        });
        setIsLinkModalOpen(true);
      }
      setConnectingFromNodeId(null);
    }
  };

  // Save Node Edit
  const handleSaveNodeEdit = (updatedNode: MapNode) => {
    pushUndoState();
    const currentMap = mapRef.current;
    const updatedNodes = currentMap.nodes.map(n => n.id === updatedNode.id ? updatedNode : n);
    const updatedMap = { ...currentMap, nodes: updatedNodes };
    persistMapToServer(updatedMap);
  };

  // Delete Node
  const handleDeleteNode = (nodeId: string) => {
    pushUndoState();
    const currentMap = mapRef.current;
    const updatedNodes = currentMap.nodes.filter(n => n.id !== nodeId);
    const validNodeIds = new Set<string>(updatedNodes.map(n => n.id));
    const remainingLinks = currentMap.links.filter(l => l.fromNodeId !== nodeId && l.toNodeId !== nodeId);
    const cleanedLinks = cascadeCleanLinks(remainingLinks, validNodeIds);
    const updatedMap = { ...currentMap, nodes: updatedNodes, links: cleanedLinks };
    persistMapToServer(updatedMap);
  };

  // Save Link
  const handleSaveLink = (linkData: Omit<MapLink, 'id' | 'mapId'>) => {
    pushUndoState();
    const currentMap = mapRef.current;
    let updatedLinks = [...currentMap.links];
    if (linkToEdit && linkToEdit.id) {
      updatedLinks = updatedLinks.map(l => l.id === linkToEdit.id ? { ...l, ...linkData } : l);
    } else {
      const newLink: MapLink = {
        id: `link_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        mapId: currentMap.id,
        ...linkData
      };
      updatedLinks.push(newLink);
    }

    const updatedMap = { ...currentMap, links: updatedLinks };
    persistMapToServer(updatedMap);
  };

  // Delete Link
  const handleDeleteLink = (linkId: string) => {
    pushUndoState();
    const currentMap = mapRef.current;
    const remainingLinks = currentMap.links.filter(l => l.id !== linkId);
    const validNodeIds = new Set<string>(currentMap.nodes.map(n => n.id));
    const cleanedLinks = cascadeCleanLinks(remainingLinks, validNodeIds);
    const updatedMap = { ...currentMap, links: cleanedLinks };
    persistMapToServer(updatedMap);
  };

  // Save Note
  const handleSaveNote = (noteData: Omit<VisualNote, 'id' | 'mapId'>) => {
    pushUndoState();
    const currentMap = mapRef.current;
    let updatedNotes = [...currentMap.notes];
    if (noteToEdit) {
      updatedNotes = updatedNotes.map(n => {
        if (n.id !== noteToEdit.id) return n;
        const { width: _w, height: _h, customSize: _cs, ...rest } = n;
        const nextNote: VisualNote = {
          ...rest,
          ...noteData,
        };
        if (!noteData.customSize) {
          delete nextNote.width;
          delete nextNote.height;
          nextNote.customSize = false;
        }
        return nextNote;
      });
    } else {
      const rect = canvasRef.current?.getBoundingClientRect();
      const viewW = rect ? rect.width : 1200;
      const viewH = rect ? rect.height : 800;
      const viewCenterX = (viewW / 2) / zoomRef.current - panRef.current.x;
      const viewCenterY = (viewH / 2) / zoomRef.current - panRef.current.y;

      const newNote: VisualNote = {
        id: `note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        mapId: currentMap.id,
        ...noteData,
        x: Math.round(Math.max(10, viewCenterX - (noteData.width || 160) / 2)),
        y: Math.round(Math.max(10, viewCenterY - (noteData.height || 44) / 2))
      };
      if (!noteData.customSize) {
        delete newNote.width;
        delete newNote.height;
        newNote.customSize = false;
      }
      updatedNotes.push(newNote);
    }

    const updatedMap = { ...currentMap, notes: updatedNotes };
    persistMapToServer(updatedMap, { notes: updatedNotes });
  };

  // Reset Note to Auto-Size
  const handleResetNoteSize = (noteId: string) => {
    if (!isEditable || isLocked) return;
    pushUndoState();
    const currentMap = mapRef.current;
    const updatedNotes = currentMap.notes.map(n => {
      if (n.id !== noteId) return n;
      const { width: _w, height: _h, ...rest } = n;
      return { ...rest, customSize: false };
    });
    persistMapToServer({ ...currentMap, notes: updatedNotes }, { notes: updatedNotes });
  };

  // Toggle Note Size Lock
  const handleToggleNoteSizeLock = (noteId: string) => {
    if (!isEditable || isLocked) return;
    pushUndoState();
    const currentMap = mapRef.current;
    const updatedNotes = currentMap.notes.map(n =>
      n.id === noteId ? { ...n, sizeLocked: !n.sizeLocked } : n
    );
    persistMapToServer({ ...currentMap, notes: updatedNotes }, { notes: updatedNotes });
  };

  // Save Note Text Only (Mobile Quick Edit)
  const handleSaveNoteText = (noteId: string, rawText: string) => {
    if (!isEditable) return;
    const formattedText = formatNoteLineBreaks(rawText);
    if (!formattedText.trim()) return;
    pushUndoState();
    const currentMap = mapRef.current;
    const updatedNotes = currentMap.notes.map(n =>
      n.id === noteId ? { ...n, text: formattedText } : n
    );
    persistMapToServer({ ...currentMap, notes: updatedNotes }, { notes: updatedNotes });
  };

  // Delete Note
  const handleDeleteNote = (noteId: string) => {
    pushUndoState();
    const currentMap = mapRef.current;
    const updatedNotes = currentMap.notes.filter(n => n.id !== noteId);
    const updatedMap = { ...currentMap, notes: updatedNotes };
    persistMapToServer(updatedMap);
  };

  // Save Background
  const handleSaveBg = (bgData: any) => {
    const latestMap = mapRef.current;
    const updatedMap = { ...latestMap, ...bgData };
    // Patch ONLY background fields so existing nodes, links, and notes are never overwritten
    persistMapToServer(updatedMap, bgData);
  };

  // Calculate dynamic Leaflet bbox
  const center = map.leafletCenter || [48.46, 35.04];
  let spanLon = 0.05;
  let spanLat = 0.025;

  const wVal = parseInt(cWidth, 10) || 3200;
  const hVal = parseInt(cHeight, 10) || 1800;

  if (map.leafletUseRadius) {
    const radH_m = (map.leafletRadiusH || 1000) * ((map.leafletUnitH || 'm') === 'km' ? 1000 : 1);
    const radV_m = (map.leafletRadiusV || 1000) * ((map.leafletUnitV || 'm') === 'km' ? 1000 : 1);
    spanLat = radV_m / 111320;
    const latRad = (center[0] * Math.PI) / 180;
    spanLon = radH_m / (111320 * Math.max(0.1, Math.cos(latRad)));
  } else {
    const zoomLevel = map.leafletZoom || 13;
    spanLon = (wVal * 360) / (512 * Math.pow(2, zoomLevel));
    const latRad = (center[0] * Math.PI) / 180;
    spanLat = (hVal * 360 * Math.max(0.1, Math.cos(latRad))) / (512 * Math.pow(2, zoomLevel));
  }
  const leafletBbox = `${center[1] - spanLon}%2C${center[0] - spanLat}%2C${center[1] + spanLon}%2C${center[0] + spanLat}`;

  const bgSize = map.bgCropScale ? `${map.bgCropScale}%` : 'cover';
  const bgPos = map.bgCropPosition ? `${map.bgCropPosition.x}% ${map.bgCropPosition.y}%` : 'center';

  const isDark = theme === 'dark' || (theme === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const isCanvasElementsDark = canvasElementsTheme === 'light' ? false : canvasElementsTheme === 'dark' ? true : isDark;
  let activePopoverContent: React.ReactNode = null;

  const effectiveBgColor = (!map.bgType || map.bgType === 'auto')
    ? (isDark ? '#0f172a' : '#f8fafc')
    : (map.bgType === 'color' ? (map.bgColor || (isDark ? '#0f172a' : '#f8fafc')) : (isDark ? '#0f172a' : '#f8fafc'));

  const marginBgColor = (map.bgType === 'image' && !map.bgEnableCropAndZoom)
    ? (map.bgMarginColorType === 'custom' ? (map.bgMarginColor || (isDark ? '#0f172a' : '#f8fafc')) : (isDark ? '#0f172a' : '#f8fafc'))
    : effectiveBgColor;

  const resolvedLinksData = useMemo(() => {
    const allNodes = map.nodes || [];
    const allLinks = map.links || [];
    const list: Array<{
      link: MapLink;
      fromNode: MapNode | null;
      toNode: MapNode | null;
      waypoints: Array<{ x: number; y: number }>;
      startPt: { x: number; y: number };
      endPt: { x: number; y: number };
      allPoints: Array<{ x: number; y: number }>;
      isPowerLink: boolean;
      isWirelessLink: boolean;
      wirelessArcEmitters: Array<{ x: number; y: number; angleDeg: number }>;
    }> = [];

    const getCenter = (n: MapNode) => {
      const r = getScaledNodeRect(n);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };

    for (const link of allLinks) {
      let startPt = { x: 0, y: 0 };
      let endPt = { x: 0, y: 0 };

      const fromNode = link.fromNodeId ? (allNodes.find(n => n.id === link.fromNodeId) || null) : null;
      const toNode = link.toNodeId ? (allNodes.find(n => n.id === link.toNodeId) || null) : null;

      const waypoints = (link.waypoints || []).map((wp, wIdx) =>
        draggedWaypoint?.linkId === link.id && draggedWaypoint?.index === wIdx && dragPos ? dragPos : wp
      );

      let tempTarget = { x: 0, y: 0 };
      if (waypoints.length > 0) {
        tempTarget = waypoints[0];
      } else if (toNode) {
        tempTarget = getCenter(toNode);
      } else if (link.toPoint) {
        tempTarget = link.toPoint;
      }

      let tempSource = { x: 0, y: 0 };
      if (waypoints.length > 0) {
        tempSource = waypoints[waypoints.length - 1];
      } else if (fromNode) {
        tempSource = getCenter(fromNode);
      } else if (link.fromPoint) {
        tempSource = link.fromPoint;
      }

      const isPowerLink = link.medium === 'power' || fromNode?.type === 'ups' || toNode?.type === 'ups';
      const isWirelessLink = !isPowerLink && link.medium === 'wireless';

      if (fromNode) {
        if (isWirelessLink) {
          const rFrom = getScaledNodeRect(fromNode);
          startPt = getShapeBorderAnchor(
            fromNode.type === 'ups' ? 'rectangle' : fromNode.shape,
            rFrom.x,
            rFrom.y,
            rFrom.width,
            rFrom.height,
            tempTarget
          );
        } else {
          startPt = getNodeAnchor(fromNode, tempTarget, 'out');
        }
      } else if (link.fromWaypoint) {
        const tLink = allLinks.find(l => l.id === link.fromWaypoint?.linkId);
        if (tLink) {
          const isWpDragging = draggedWaypoint?.linkId === tLink.id && draggedWaypoint?.index === link.fromWaypoint.index;
          const wp = isWpDragging && dragPos ? dragPos : tLink.waypoints?.[link.fromWaypoint.index];
          if (wp) startPt = { x: wp.x, y: wp.y };
          else if (link.fromPoint) startPt = { x: link.fromPoint.x, y: link.fromPoint.y };
        }
      } else if (link.fromPoint) {
        startPt = { x: link.fromPoint.x, y: link.fromPoint.y };
      }

      if (toNode) {
        if (isWirelessLink) {
          const rTo = getScaledNodeRect(toNode);
          endPt = getShapeBorderAnchor(
            toNode.type === 'ups' ? 'rectangle' : toNode.shape,
            rTo.x,
            rTo.y,
            rTo.width,
            rTo.height,
            tempSource
          );
        } else {
          endPt = getNodeAnchor(toNode, tempSource, 'in');
        }
      } else if (link.toWaypoint) {
        const tLink = allLinks.find(l => l.id === link.toWaypoint?.linkId);
        if (tLink) {
          const isWpDragging = draggedWaypoint?.linkId === tLink.id && draggedWaypoint?.index === link.toWaypoint.index;
          const wp = isWpDragging && dragPos ? dragPos : tLink.waypoints?.[link.toWaypoint.index];
          if (wp) endPt = { x: wp.x, y: wp.y };
          else if (link.toPoint) endPt = { x: link.toPoint.x, y: link.toPoint.y };
        }
      } else if (link.toPoint) {
        endPt = { x: link.toPoint.x, y: link.toPoint.y };
      }

      const hasFrom = !!(fromNode || (link.fromWaypoint && allLinks.some(l => l.id === link.fromWaypoint?.linkId)) || link.fromPoint);
      const hasTo = !!(toNode || (link.toWaypoint && allLinks.some(l => l.id === link.toWaypoint?.linkId)) || link.toPoint);

      if (!hasFrom || !hasTo) continue;

      const rawPoints = [startPt, ...waypoints, endPt];
      const wirelessArcEmitters: Array<{ x: number; y: number; angleDeg: number }> = [];
      let lineStartPt = startPt;
      let lineEndPt = endPt;

      if (isWirelessLink && rawPoints.length >= 2) {
        let rawTotalDist = 0;
        for (let i = 0; i < rawPoints.length - 1; i++) {
          rawTotalDist += Math.hypot(rawPoints[i + 1].x - rawPoints[i].x, rawPoints[i + 1].y - rawPoints[i].y);
        }

        if (rawTotalDist >= 80) {
          const p0 = rawPoints[0];
          const p1 = rawPoints[1];
          const dx1 = p1.x - p0.x;
          const dy1 = p1.y - p0.y;
          const len1 = Math.hypot(dx1, dy1);
          if (len1 > 30) {
            const ux1 = dx1 / len1;
            const uy1 = dy1 / len1;
            wirelessArcEmitters.push({
              x: p0.x,
              y: p0.y,
              angleDeg: (Math.atan2(dy1, dx1) * 180) / Math.PI,
            });
            lineStartPt = { x: p0.x + ux1 * 22, y: p0.y + uy1 * 22 };
          }

          const pN = rawPoints[rawPoints.length - 1];
          const pPrev = rawPoints[rawPoints.length - 2];
          const dx2 = pPrev.x - pN.x;
          const dy2 = pPrev.y - pN.y;
          const len2 = Math.hypot(dx2, dy2);
          if (len2 > 30) {
            const ux2 = dx2 / len2;
            const uy2 = dy2 / len2;
            wirelessArcEmitters.push({
              x: pN.x,
              y: pN.y,
              angleDeg: (Math.atan2(dy2, dx2) * 180) / Math.PI,
            });
            lineEndPt = { x: pN.x + ux2 * 22, y: pN.y + uy2 * 22 };
          }
        }
      }

      const allPoints = [lineStartPt, ...waypoints, lineEndPt];
      list.push({
        link,
        fromNode,
        toNode,
        waypoints,
        startPt,
        endPt,
        allPoints,
        isPowerLink,
        isWirelessLink,
        wirelessArcEmitters,
      });
    }

    return list;
  }, [
    map.links,
    map.nodes,
    devices,
    nodeDOMSizes,
    isCompactNodeZoom,
    nodeScale,
    draggedNodeId,
    dragPos,
    draggedWaypoint,
    multiDragDelta,
    shouldShowGreenDot,
    language,
  ]);

  const crossingsByLinkId = useMemo(() => {
    const inputs: LinkCrossingInput[] = resolvedLinksData.map((item) => ({
      id: item.link.id,
      fromNodeId: item.link.fromNodeId,
      toNodeId: item.link.toNodeId,
      fromWaypoint: item.link.fromWaypoint,
      toWaypoint: item.link.toWaypoint,
      points: item.allPoints,
      isWireless: item.isWirelessLink,
    }));
    return computeLinkCrossings(inputs, 10);
  }, [resolvedLinksData]);

  const resolvedLinkBadges = useMemo(() => {
    const nodeObstacles: NodeObstacleRect[] = (map.nodes || []).map((node) => {
      const r = getScaledNodeRect(node);
      return {
        id: node.id,
        minX: r.x,
        minY: r.y,
        maxX: r.x + r.width,
        maxY: r.y + r.height,
      };
    });

    const layoutInputs: BadgeLayoutLinkInput[] = [];
    const metaByLinkId = new Map<string, {
      link: MapLink;
      startPt: { x: number; y: number };
      endPt: { x: number; y: number };
      isWirelessLink: boolean;
      rowSpeedText: string;
      isSwapped: boolean;
      topRowPort: string | null;
      bottomRowPort: string | null;
      topTransceiver?: 'none' | 'sfp' | 'mc';
      bottomTransceiver?: 'none' | 'sfp' | 'mc';
      badgeWidth: number;
      badgeHeight: number;
      compactText: string;
      compactWidth: number;
      compactHeight: number;
    }>();

    for (const item of resolvedLinksData) {
      const { link, startPt, endPt, allPoints, waypoints, isPowerLink, isWirelessLink } = item;
      if (isPowerLink) continue;

      const rowFromText = link.fromPort ? link.fromPort : null;
      const rowToText = link.toPort ? link.toPort : null;
      const mediumVal = (link.medium || '').toLowerCase();
      const mediumLabel = mediumVal === 'optics' ? (t.optics || 'Оптика')
        : mediumVal === 'epon' ? 'ePON'
          : mediumVal === 'gpon' ? 'gPON'
            : mediumVal === 'wireless' ? (t.wireless || 'Радіо')
              : (t.twisted_pair || 'Мідь');
      const speedLabel = `${link.speed}${link.lacpCount > 1 ? '-LACP' : ''}`;
      const wirelessFreqLabel = link.wirelessFrequency === '2.4GHz'
        ? '2.4 GHz'
        : link.wirelessFrequency === '5GHz'
          ? '5 GHz'
          : '';
      const wirelessSummary = [
        wirelessFreqLabel,
        link.wirelessProtocol || '',
        link.wirelessChannel ? `(ch ${link.wirelessChannel})` : '',
      ].filter(Boolean).join(' • ');
      const rowSpeedText = isWirelessLink ? wirelessSummary : `${speedLabel} (${mediumLabel})`;

      if (isWirelessLink && !rowSpeedText) continue;

      const isSwapped = startPt.y > endPt.y;
      const topRowPort = isWirelessLink ? null : (isSwapped ? rowToText : rowFromText);
      const bottomRowPort = isWirelessLink ? null : (isSwapped ? rowFromText : rowToText);
      const topTransceiver = isWirelessLink ? undefined : (isSwapped ? link.toTransceiver : link.fromTransceiver);
      const bottomTransceiver = isWirelessLink ? undefined : (isSwapped ? link.fromTransceiver : link.toTransceiver);

      const { badgeWidth, badgeHeight } = getLinkBadgeDimensions(
        topRowPort,
        rowSpeedText,
        bottomRowPort,
        topTransceiver,
        bottomTransceiver,
        link.medium
      );

      const compactText = getCompactLinkBadgeText(
        topRowPort,
        bottomRowPort,
        speedLabel,
        link.medium,
        wirelessFreqLabel,
        wirelessSummary
      );
      const { compactWidth, compactHeight } = getCompactLinkBadgeDimensions(compactText);

      layoutInputs.push({
        linkId: link.id,
        points: allPoints,
        fromNodeId: item.fromNode?.id,
        toNodeId: item.toNode?.id,
        waypoints,
        fullWidth: badgeWidth,
        fullHeight: badgeHeight,
        compactWidth,
        compactHeight,
      });

      metaByLinkId.set(link.id, {
        link,
        startPt,
        endPt,
        isWirelessLink,
        rowSpeedText,
        isSwapped,
        topRowPort,
        bottomRowPort,
        topTransceiver,
        bottomTransceiver,
        badgeWidth,
        badgeHeight,
        compactText,
        compactWidth,
        compactHeight,
      });
    }

    const placedMap = computeLinkBadgeLayouts(nodeObstacles, layoutInputs);
    const items: Array<{
      link: MapLink;
      x: number;
      y: number;
      isCompact: boolean;
      isWirelessLink: boolean;
      rowSpeedText: string;
      topRowPort: string | null;
      bottomRowPort: string | null;
      topTransceiver?: 'none' | 'sfp' | 'mc';
      bottomTransceiver?: 'none' | 'sfp' | 'mc';
      topArrowAngleDeg: number;
      bottomArrowAngleDeg: number;
      badgeWidth: number;
      badgeHeight: number;
      compactText: string;
      compactWidth: number;
      compactHeight: number;
    }> = [];

    for (const [linkId, placed] of placedMap.entries()) {
      const meta = metaByLinkId.get(linkId);
      if (!meta) continue;
      const arrowAngleFrom = getDirectionAngleDeg({ x: placed.x, y: placed.y }, meta.startPt);
      const arrowAngleTo = getDirectionAngleDeg({ x: placed.x, y: placed.y }, meta.endPt);
      items.push({
        link: meta.link,
        x: placed.x,
        y: placed.y,
        isCompact: placed.isCompact,
        isWirelessLink: meta.isWirelessLink,
        rowSpeedText: meta.rowSpeedText,
        topRowPort: meta.topRowPort,
        bottomRowPort: meta.bottomRowPort,
        topTransceiver: meta.topTransceiver,
        bottomTransceiver: meta.bottomTransceiver,
        topArrowAngleDeg: meta.isSwapped ? arrowAngleTo : arrowAngleFrom,
        bottomArrowAngleDeg: meta.isSwapped ? arrowAngleFrom : arrowAngleTo,
        badgeWidth: meta.badgeWidth,
        badgeHeight: meta.badgeHeight,
        compactText: meta.compactText,
        compactWidth: meta.compactWidth,
        compactHeight: meta.compactHeight,
      });
    }

    return items;
  }, [
    resolvedLinksData,
    map.nodes,
    devices,
    nodeDOMSizes,
    isCompactNodeZoom,
    nodeScale,
    draggedNodeId,
    dragPos,
    multiDragDelta,
    language,
  ]);

  const getNotePositions = () => {
    const pos = (map.notes || []).map(note => {
      const noteKey = `note:${note.id}`;
      const isNoteInMultiDrag = !!(dragStartRef.current && dragStartRef.current.initialPositions[noteKey]);
      const curX = isNoteInMultiDrag
        ? dragStartRef.current!.initialPositions[noteKey].x + multiDragDelta.x
        : (draggedNoteId === note.id ? dragPos.x : note.x);
      const curY = isNoteInMultiDrag
        ? dragStartRef.current!.initialPositions[noteKey].y + multiDragDelta.y
        : (draggedNoteId === note.id ? dragPos.y : note.y);

      const { w: curW, h: curH } = getNoteEffectiveDimensions(note);

      return {
        id: note.id,
        x: curX,
        y: curY,
        w: curW,
        h: curH,
        isDynamic: !!note.isDynamicSize,
        shiftX: 0,
        shiftY: 0
      };
    });

    // Clamp coordinates to prevent notes from going beyond map borders
    const cWidthNum = parseInt(cWidth, 10) || 3200;
    const cHeightNum = parseInt(cHeight, 10) || 1800;

    pos.forEach(n => {
      // Cap scale factor so note never exceeds canvas dimensions
      const maxScaleX = cWidthNum / n.w;
      const maxScaleY = cHeightNum / n.h;
      const capScale = n.isDynamic ? Math.min(1 / zoom, maxScaleX, maxScaleY) : 1;

      // Real dimensions in canvas coordinates at current capped scale
      const renderedW = n.w * capScale;
      const renderedH = n.h * capScale;

      const minX = n.isDynamic ? (renderedW / 2) - n.w / 2 : 0;
      const maxX = n.isDynamic
        ? cWidthNum - n.w / 2 - (renderedW / 2)
        : cWidthNum - n.w;

      const minY = n.isDynamic ? (renderedH / 2) - n.h / 2 : 0;
      const maxY = n.isDynamic
        ? cHeightNum - n.h / 2 - (renderedH / 2)
        : cHeightNum - n.h;

      // Handle narrow bounds (zoom extremely small or note close to full size)
      const finalMinX = Math.min(minX, cWidthNum / 2);
      const finalMaxX = Math.max(maxX, cWidthNum / 2);
      const finalMinY = Math.min(minY, cHeightNum / 2);
      const finalMaxY = Math.max(maxY, cHeightNum / 2);

      const targetX = n.x + n.shiftX;
      const targetY = n.y + n.shiftY;

      const clampedX = Math.max(finalMinX, Math.min(finalMaxX, targetX));
      const clampedY = Math.max(finalMinY, Math.min(finalMaxY, targetY));

      n.shiftX = clampedX - n.x;
      n.shiftY = clampedY - n.y;
    });

    return pos;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col relative bg-slate-100 dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Canvas Top Action Toolbar */}
      <div
        ref={toolbarRef}
        className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2 xl:px-3 py-1.5 flex items-center justify-between gap-1.5 xl:gap-3 z-20 shrink-0 shadow-xs overflow-x-hidden md:overflow-x-auto lg:overflow-x-visible overflow-y-visible text-slate-800 dark:text-slate-100"
      >
        {/* Left: Lock, Zoom In/Out, Fit Controls + Action Buttons directly to their right */}
        <div className="flex items-center gap-1.5 md:gap-1 xl:gap-2 min-w-0 flex-1 md:flex-none md:shrink-0">
          {!isEditable ? (
            <div className="hidden md:flex items-center gap-1.5 px-2 xl:px-2.5 py-1.5 bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 rounded-lg text-xs font-semibold shrink-0 select-none">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>{t.readOnlyNotice}</span>
            </div>
          ) : (
            <button
              onClick={handleToggleEditMode}
              className={`hidden md:flex px-2 xl:px-2.5 py-1.5 rounded-lg border text-xs items-center gap-1.5 font-semibold transition-all shrink-0 cursor-pointer ${isEditingEnabled
                ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-400/60 dark:border-amber-500/50 shadow-xs hover:bg-amber-500/25'
                : highlightEditBtn
                ? 'ring-2 ring-amber-400 animate-pulse bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-400'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
                }`}
              title={isEditingEnabled
                ? (t.editingOnTooltip || 'Editing mode is active. Click to lock elements.')
                : (t.editingOffTooltip || 'Editing is disabled to prevent accidental changes. Click to enable editing.')}
            >
              {isEditingEnabled ? (
                <Pencil className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              )}
              <span className="text-[11px] whitespace-nowrap">
                {isEditingEnabled ? (t.editingOn || 'Editing: On') : (t.editingOff || 'Editing: Off')}
              </span>
            </button>
          )}

          {isEditable && isEditingEnabled && (
            <button
              onClick={handleToggleSmartGuides}
              className={`hidden md:flex px-2 py-1.5 rounded-lg border text-xs items-center gap-1 font-medium transition-all shrink-0 cursor-pointer ${smartGuidesEnabled
                ? 'bg-pink-500/15 dark:bg-pink-500/20 text-pink-600 dark:text-pink-300 border-pink-400/60 dark:border-pink-500/50 hover:bg-pink-500/25'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              title={t.smartGuidesTooltip || 'Smart Alignment Guides (hold Alt while dragging to temporarily disable)'}
            >
              <Magnet className="w-3.5 h-3.5" />
              <span className="hidden xl:inline text-[11px] whitespace-nowrap">
                {t.smartGuides || 'Guides'}
              </span>
            </button>
          )}

          <div className="hidden md:block h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5 shrink-0" />

          {/* Map Search Input */}
          <div className="relative flex items-center flex-1 min-w-0 md:flex-none md:shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
            <input
              ref={mapSearchInputRef}
              type="text"
              value={mapSearchQuery}
              onChange={(e) => setMapSearchQuery(e.target.value)}
              placeholder={t.searchOnMap || 'Пошук на карті...'}
              className="pl-7 pr-6 py-1.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-500 w-full md:w-28 lg:w-32 xl:w-44 min-w-0 transition-all"
            />
            {mapSearchQuery && (
              <button
                onClick={() => setMapSearchQuery('')}
                className="absolute right-1.5 text-slate-400 hover:text-slate-200 text-xs p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="hidden md:block h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5 shrink-0" />

          <button
            onClick={() => handleZoomChange(0.15)}
            className="hidden md:inline-flex p-1 xl:p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg transition-all shrink-0 cursor-pointer"
            title={`${t.zoomIn || 'Zoom in'} (Shift + +)`}
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleZoomChange(-0.15)}
            className="hidden md:inline-flex p-1 xl:p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg transition-all shrink-0 cursor-pointer"
            title={`${t.zoomOut || 'Zoom out'} (Shift + -)`}
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <button
            onClick={handleFitToContent}
            className="p-1.5 md:p-1 xl:p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg transition-all shrink-0 cursor-pointer"
            title={`${t.fitContent || 'Fit to view'} (F)`}
          >
            <Maximize className="w-4 h-4" />
          </button>

          <div className="hidden md:block h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5 shrink-0" />

          {/* Per-User, Per-Map Canvas Elements Theme Selector (Auto / Light / Dark) */}
          <div
            role="group"
            aria-label={t.canvasElementsThemeTooltip || 'Theme for nodes and badges on the current map only: Auto (follow UI) / Light / Dark'}
            title={t.canvasElementsThemeTooltip || 'Theme for nodes and badges on the current map only: Auto (follow UI) / Light / Dark'}
            className="hidden md:inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 shrink-0"
          >
            <span className="hidden 2xl:inline-block px-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400 select-none">
              {t.canvasElementsThemePrefix || 'Map Elements:'}
            </span>
            {(
              [
                { id: 'auto', label: t.canvasElementsThemeAuto || 'Auto', icon: Monitor },
                { id: 'light', label: t.canvasElementsThemeLight || 'Light', icon: Sun },
                { id: 'dark', label: t.canvasElementsThemeDark || 'Dark', icon: Moon }
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = canvasElementsTheme === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => handleCanvasElementsThemeChange(id)}
                  className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden xl:inline">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Action Buttons: Visible when editable */}
        {isEditable && (
          <div className="flex items-center gap-1.5 xl:gap-2 md:ml-auto shrink-0">
            {!isLocked && (
              <>
                {/* Place Element Dropdown (Portaled so toolbar overflow never clips it) */}
                <div className="relative hidden md:block" ref={addMenuRef}>
                  <button
                    ref={addMenuButtonRef}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = addMenuButtonRef.current?.getBoundingClientRect();
                      if (rect) {
                        const menuWidth = 224;
                        setAddMenuPos({
                          top: rect.bottom + 6,
                          left: Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8)),
                        });
                      }
                      setIsAddMenuOpen(prev => !prev);
                    }}
                    title={t.placeElementTooltip || 'Place existing equipment from the database or a diagram element onto the current map'}
                    className="flex items-center gap-1.5 px-2 xl:px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-md shadow-indigo-500/20 transition-all shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.placeElement || 'Place'}</span>
                    <ChevronDown className="w-3 h-3 ml-0.5 opacity-80" />
                  </button>

                  {isAddMenuOpen && addMenuPos && typeof document !== 'undefined' && createPortal(
                    <div
                      ref={addMenuPortalRef}
                      style={{ position: 'fixed', top: addMenuPos.top, left: addMenuPos.left }}
                      className="w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl py-1.5 z-[250]"
                    >
                      <div className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 select-none">
                        {t.placeSectionFromDb || 'From Database'}
                      </div>
                      <button
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setAddDeviceSearch('');
                          setIsAddDeviceModalOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>{t.placeItemDevice || 'Device'}</span>
                      </button>
                      <button
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setAddUpsSearch('');
                          setIsAddUpsModalOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        <span>{t.placeItemUps || 'UPS'}</span>
                      </button>
                      <button
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setAddPonOpticSearch('');
                          setIsAddPonOpticModalOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <GitBranch className="w-3.5 h-3.5 text-sky-500" />
                        <span>{t.placeItemGponOptic || 'GPON / Optic'}</span>
                      </button>
                      <button
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setAddCustomerSearch('');
                          setIsAddCustomerModalOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-teal-500" />
                        <span>{t.placeItemCustomer || 'Customer'}</span>
                      </button>
                      <div className="my-1.5 border-t border-slate-200 dark:border-slate-800" />
                      <div className="px-3 pt-0.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 select-none">
                        {t.placeSectionDiagram || 'Diagram Elements'}
                      </div>
                      <button
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setLinkToEdit(null);
                          setIsLinkModalOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Network className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>{t.placeItemConnection || 'Connection'}</span>
                      </button>
                      <button
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          setNoteToEdit(null);
                          setIsNoteModalOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-purple-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <StickyNote className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                        <span>{t.placeItemNote || 'Note'}</span>
                      </button>
                      <button
                        onClick={() => {
                          setIsAddMenuOpen(false);
                          const rect = canvasRef.current?.getBoundingClientRect();
                          const defaultW = 360;
                          const defaultH = 240;
                          const centerX = rect ? Math.round((rect.width / 2) / zoom - pan.x - defaultW / 2) : 200;
                          const centerY = rect ? Math.round((rect.height / 2) / zoom - pan.y - defaultH / 2) : 160;
                          const newZone: MapZone = {
                            id: `zone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                            mapId: map.id,
                            title: '',
                            x: Math.max(0, centerX),
                            y: Math.max(0, centerY),
                            width: defaultW,
                            height: defaultH,
                            color: '#6366f1',
                            borderStyle: 'dashed',
                            locked: false,
                          };
                          pushUndoState();
                          const currentMap = mapRef.current;
                          const updatedZones = [...(currentMap.zones || []), newZone];
                          persistMapToServer({ ...currentMap, zones: updatedZones }, { zones: updatedZones });
                          setZoneToEdit(newZone);
                          setIsZoneModalOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <SquareDashed className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>{t.placeItemZone || 'Zone / Frame'}</span>
                      </button>
                    </div>,
                    document.body
                  )}
                </div>

                {/* Background Button */}
                <button
                  onClick={() => setIsBgModalOpen(true)}
                  title={t.mapBackground || 'Фон карти'}
                  className="hidden md:flex items-center gap-1.5 px-2 xl:px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-semibold shadow-md shadow-amber-500/20 transition-all shrink-0 whitespace-nowrap cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{t.mapBackground || 'Фон карти'}</span>
                </button>
              </>
            )}

            {/* Download Map Button - remains visible even when locked */}
            <button
              onClick={() => setIsDownloadModalOpen(true)}
              title={t.downloadMap || 'Скачати карту'}
              className="flex items-center gap-1.5 p-1.5 md:px-2 xl:px-3 md:py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold shadow-md shadow-emerald-500/20 transition-all shrink-0 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span className="hidden xl:inline">{t.downloadMap || 'Скачати карту'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Save Status Toast Banner (retrying / error) */}
      {saveStatusBanner && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-[260] px-3.5 py-2 rounded-xl shadow-2xl border text-xs font-semibold flex items-center gap-2 ${
            saveStatusBanner.type === 'retrying'
              ? 'bg-amber-500/95 border-amber-400 text-slate-950'
              : 'bg-rose-600/95 border-rose-400 text-white'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{saveStatusBanner.text}</span>
          <button
            type="button"
            onClick={() => setSaveStatusBanner(null)}
            className="p-0.5 rounded hover:bg-black/15 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Drag-and-Drop Warning Toast (Editing: Off or Read-Only) */}
      {dropWarningToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[265] px-3.5 py-2 rounded-xl shadow-2xl border bg-amber-500/95 border-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{dropWarningToast}</span>
          <button
            type="button"
            onClick={() => setDropWarningToast(null)}
            className="p-0.5 rounded hover:bg-black/15 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Map Canvas Area */}
      <div
        ref={canvasRef}
        style={{ touchAction: 'none' }}
        onMouseDown={handleCanvasMouseDown}
        onClick={() => {
          setActiveNodePopoverId(null);
          setViewerNoteId(null);
          setConnectingFromNodeId(null);
          setConnectingFromWaypoint(null);
        }}
        onMouseMove={handleMouseMove}
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            const t0 = e.touches[0];
            touchMovedRef.current = false;
            touchStateRef.current = {
              mode: 'pan',
              startX: t0.clientX,
              startY: t0.clientY,
              startPanX: pan.x,
              startPanY: pan.y,
              startDist: 0,
              startZoom: zoom,
              midX: t0.clientX,
              midY: t0.clientY,
            };
          } else if (e.touches.length === 2) {
            const t0 = e.touches[0];
            const t1 = e.touches[1];
            touchMovedRef.current = true;
            const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
            const rect = canvasRef.current?.getBoundingClientRect();
            const midX = ((t0.clientX + t1.clientX) / 2) - (rect ? rect.left : 0);
            const midY = ((t0.clientY + t1.clientY) / 2) - (rect ? rect.top : 0);
            touchStateRef.current = {
              mode: 'pinch',
              startX: 0,
              startY: 0,
              startPanX: pan.x,
              startPanY: pan.y,
              startDist: dist,
              startZoom: zoom,
              midX,
              midY,
            };
          }
        }}
        onTouchMove={(e) => {
          const st = touchStateRef.current;
          if (st.mode === 'pan' && e.touches.length === 1) {
            const t0 = e.touches[0];
            if (Math.hypot(t0.clientX - st.startX, t0.clientY - st.startY) > 8) {
              touchMovedRef.current = true;
            }
            const dx = (t0.clientX - st.startX) / zoom;
            const dy = (t0.clientY - st.startY) / zoom;
            setPan({ x: st.startPanX + dx, y: st.startPanY + dy });
          } else if (st.mode === 'pinch' && e.touches.length === 2) {
            touchMovedRef.current = true;
            const t0 = e.touches[0];
            const t1 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
            const nextZoom = Math.max(0.15, Math.min(3, st.startZoom * (dist / st.startDist)));
            const canvasPointX = st.midX / st.startZoom - st.startPanX;
            const canvasPointY = st.midY / st.startZoom - st.startPanY;
            const nextPanX = st.midX / nextZoom - canvasPointX;
            const nextPanY = st.midY / nextZoom - canvasPointY;
            setZoom(nextZoom);
            setPan({ x: nextPanX, y: nextPanY });
          }
        }}
        onTouchEnd={(e) => {
          if (touchMovedRef.current) {
            lastTouchPanAtRef.current = Date.now();
          }
          if (e.touches.length === 0) {
            touchMovedRef.current = false;
            touchStateRef.current.mode = 'none';
            try {
              localStorage.setItem(`nettopo_map_zoom_${map.id}`, String(zoom));
              localStorage.setItem(`nettopo_map_pan_${map.id}`, JSON.stringify(pan));
            } catch {}
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleCanvasDrop}
        onContextMenu={(e) => {
          e.preventDefault();
          setConnectingFromNodeId(null);
          setConnectingFromWaypoint(null);
        }}
        className={`flex-1 min-h-0 relative overflow-hidden bg-slate-200 dark:bg-slate-950 select-none touch-none ${isPanningMap ? 'cursor-grabbing' : 'cursor-grab'}`}
      >
        {/* Scalable Canvas Layer (Background scales together with zoom) */}
        <div
          ref={scalableLayerRef}
          style={{
            transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
            transformOrigin: 'top left',
            width: cWidth,
            height: cHeight,
            backgroundColor: marginBgColor,
          }}
          className="relative shadow-2xl select-none overflow-visible"
        >
          {/* Real Background Image Tag for perfect, non-shifting visual rendering and flawless downloads */}
          {map.bgType === 'leaflet' && map.leafletSnapshot && (
            <img
              src={map.leafletSnapshot}
              alt="Leaflet Background"
              className="absolute inset-0 w-full h-full object-fill select-none pointer-events-none z-0"
              style={{ opacity: bgOpacityFactor }}
              referrerPolicy="no-referrer"
            />
          )}

          {map.bgType === 'image' && (map.leafletSnapshot || map.bgImageUrl) && (
            (() => {
              const url = map.leafletSnapshot || map.bgImageUrl;
              if (!url) return null;
              let finalUrl = '';
              if (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) {
                finalUrl = url;
              } else {
                const relativePath = url.startsWith('/') ? url : `/${url}`;
                finalUrl = `${window.location.origin}${relativePath}`;
              }

              const handleFirstTileLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
                const img = e.currentTarget;
                const w = img.naturalWidth;
                const h = img.naturalHeight;
                if (w && h) {
                  setDetectedImgSize(prev => ({ ...prev, [finalUrl]: { w, h } }));
                  const latestMap = mapRef.current;
                  if (latestMap.id === map.id && !latestMap.bgEnableCropAndZoom && (w !== latestMap.bgImageWidth || h !== latestMap.bgImageHeight)) {
                    const bgPatch = { bgImageWidth: w, bgImageHeight: h };
                    if (token && isEditable) {
                      persistMapToServer({ ...latestMap, ...bgPatch }, bgPatch);
                    } else {
                      onUpdateMap({ ...latestMap, ...bgPatch });
                    }
                  }
                }
              };

              if (map.bgEnableCropAndZoom) {
                return (
                  <div className="absolute inset-0 overflow-hidden pointer-events-none z-0" style={{ opacity: bgOpacityFactor }}>
                    <img
                      src={finalUrl}
                      alt="Custom Background"
                      style={{
                        objectFit: map.bgCropScale ? 'none' : 'cover',
                        objectPosition: bgPos,
                        transform: `scale(${((map.bgCropScale || 100) / 100) * bgScaleFactor})`,
                        width: '100%',
                        height: '100%',
                      }}
                      className="select-none"
                      referrerPolicy="no-referrer"
                      onLoad={handleFirstTileLoad}
                    />
                  </div>
                );
              }

              return (
                <div className="absolute inset-0 overflow-hidden pointer-events-none z-0" style={{ opacity: bgOpacityFactor }}>
                  <div
                    style={{
                      position: 'absolute',
                      left: `${(map.bgMarginLeft || 0) * bgScaleFactor}px`,
                      top: `${(map.bgMarginTop || 0) * bgScaleFactor}px`,
                      width: `${bgRepeatLayout.totalWidth}px`,
                      height: `${bgRepeatLayout.totalHeight}px`,
                      backgroundColor: bgRepeatLayout.isMultiTile ? bgRepeatLayout.fillColor : 'transparent',
                    }}
                  >
                    {bgRepeatLayout.tiles.map((tile, idx) => (
                      <img
                        key={`${tile.row}-${tile.col}`}
                        src={finalUrl}
                        alt={idx === 0 ? 'Custom Background' : `Background Tile ${tile.row + 1}-${tile.col + 1}`}
                        style={{
                          position: 'absolute',
                          left: `${tile.x}px`,
                          top: `${tile.y}px`,
                          width: `${tile.width}px`,
                          height: `${tile.height}px`,
                          objectFit: 'contain',
                        }}
                        className="select-none pointer-events-none"
                        referrerPolicy="no-referrer"
                        onLoad={idx === 0 ? handleFirstTileLoad : undefined}
                      />
                    ))}
                  </div>
                </div>
              );
            })()
          )}

          {/* Leaflet Map Tile Overlay / Generation Spinner */}
          {map.bgType === 'leaflet' && !map.leafletSnapshot && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/60 backdrop-blur-xs text-indigo-400 gap-3 z-10 pointer-events-none">
              <Loader2 className="w-10 h-10 animate-spin" />
              <span className="text-sm font-semibold tracking-wide">{t.generatingMapBackground || 'Генерація фону карти...'}</span>
            </div>
          )}

          {/* Background Dimming Overlay (Applies ON TOP OF ALL background images and margins, but UNDER zones, links & devices) */}
          {(map.bgDimming || 0) > 0 && (
            <div
              className="absolute inset-0 pointer-events-none z-[2]"
              style={{
                backgroundColor: '#000000',
                opacity: map.bgDimming / 100
              }}
            />
          )}

          {/* GROUP ZONES / FRAMES LAYER (z-[5]: strictly above background z-0/z-[2], strictly below links z-10, nodes z-20 & badges z-25) */}
          {(map.zones || []).map((zone) => {
            const isInteractingThis = zoneInteraction?.zoneId === zone.id;
            const zRect = isInteractingThis ? zoneInteraction!.currentRect : zone;
            const canManipulateZone = isEditable && !isLocked && !zone.locked;
            const canEditZoneMeta = isEditable && !isLocked;
            const zoneColor = zone.color || '#6366f1';

            return (
              <div
                key={zone.id}
                style={{
                  position: 'absolute',
                  left: `${zRect.x}px`,
                  top: `${zRect.y}px`,
                  width: `${zRect.width}px`,
                  height: `${zRect.height}px`,
                  backgroundColor: hexToRgba(zoneColor, 0.1),
                  border: `1.5px ${zone.borderStyle === 'solid' ? 'solid' : 'dashed'} ${zoneColor}`,
                  borderRadius: '12px',
                  boxSizing: 'border-box',
                }}
                className="z-[5] pointer-events-none select-none"
              >
                {/* Top-Left Zone Header Pill (drag handle when unlocked, lock toggle & double-click edit) */}
                {(zone.title || canEditZoneMeta || zone.locked) && (
                  <div
                    onMouseDown={(e) => {
                      if (!canManipulateZone || e.button !== 0) return;
                      e.stopPropagation();
                      setZoneInteraction({
                        mode: 'drag',
                        zoneId: zone.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        initialRect: { x: zone.x, y: zone.y, width: zone.width, height: zone.height },
                        currentRect: { x: zone.x, y: zone.y, width: zone.width, height: zone.height },
                      });
                    }}
                    onClick={(e) => {
                      if (canEditZoneMeta) e.stopPropagation();
                    }}
                    onDoubleClick={(e) => {
                      if (!canEditZoneMeta) return;
                      e.stopPropagation();
                      setZoneToEdit(zone);
                      setIsZoneModalOpen(true);
                    }}
                    style={{ backgroundColor: zoneColor }}
                    className={`group/zone-hdr inline-flex items-start gap-1.5 max-w-[calc(100%-16px)] px-2.5 py-1 rounded-tl-[10px] rounded-br-lg text-white text-[11px] font-bold shadow-sm ${canEditZoneMeta ? 'pointer-events-auto' : 'pointer-events-none'
                      } ${canManipulateZone ? 'cursor-move' : 'cursor-default'}`}
                  >
                    {zone.locked && <Lock className="w-3 h-3 shrink-0 mt-0.5 opacity-90" />}
                    {zone.title ? (
                      <span className="whitespace-pre-wrap break-words leading-snug">
                        {formatNoteLineBreaks(zone.title)}
                      </span>
                    ) : (
                      !zone.locked && (
                        <span className="opacity-85 text-[10px] uppercase tracking-wider">Zone</span>
                      )
                    )}
                    {canEditZoneMeta && (
                      <div className="flex items-center gap-0.5 ml-1 shrink-0">
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            pushUndoState();
                            const currentMap = mapRef.current;
                            const updatedZones = (currentMap.zones || []).map((z) =>
                              z.id === zone.id ? { ...z, locked: !z.locked } : z
                            );
                            persistMapToServer({ ...currentMap, zones: updatedZones }, { zones: updatedZones });
                          }}
                          title={zone.locked ? (t.unlockMap || 'Unlock') : (t.lockFrame || 'Lock Frame')}
                          className="p-0.5 rounded hover:bg-black/20 text-white/90 hover:text-white cursor-pointer transition-colors"
                        >
                          {zone.locked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setZoneToEdit(zone);
                            setIsZoneModalOpen(true);
                          }}
                          title={t.editZone || 'Edit Zone / Frame'}
                          className="p-0.5 rounded hover:bg-black/20 text-white/90 hover:text-white cursor-pointer transition-colors"
                        >
                          <Edit className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 4 Corner Resize Handles (shown only when map & zone are unlocked) */}
                {canManipulateZone && (
                  <>
                    {(
                      [
                        { key: 'nw', pos: '-top-1.5 -left-1.5', cursor: 'cursor-nwse-resize' },
                        { key: 'ne', pos: '-top-1.5 -right-1.5', cursor: 'cursor-nesw-resize' },
                        { key: 'sw', pos: '-bottom-1.5 -left-1.5', cursor: 'cursor-nesw-resize' },
                        { key: 'se', pos: '-bottom-1.5 -right-1.5', cursor: 'cursor-nwse-resize' },
                      ] as const
                    ).map((h) => (
                      <div
                        key={h.key}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          setZoneInteraction({
                            mode: 'resize',
                            zoneId: zone.id,
                            handle: h.key,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            initialRect: { x: zone.x, y: zone.y, width: zone.width, height: zone.height },
                            currentRect: { x: zone.x, y: zone.y, width: zone.width, height: zone.height },
                          });
                        }}
                        style={{ backgroundColor: zoneColor }}
                        className={`absolute ${h.pos} w-3 h-3 rounded-sm border border-white shadow-sm pointer-events-auto ${h.cursor} hover:scale-125 transition-transform`}
                      />
                    ))}
                  </>
                )}
              </div>
            );
          })}

          {/* SVG LINKS OVERLAY LAYER (z-10 so lines run UNDER host bodies z-20; overflow-visible so links outside image bounds are never clipped) */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none z-10 overflow-visible" style={{ overflow: 'visible' }}>
            {/* Helper: Angle-based connection anchor calculation for nodes */}
            {(() => null)()}
            {/* Rubber-band Draft Line while connecting from Node or Waypoint */}
            {(connectingFromNodeId || connectingFromWaypoint) && (
              (() => {
                let startPt = { x: 0, y: 0 };
                if (connectingFromNodeId) {
                  const fromNode = map.nodes.find(n => n.id === connectingFromNodeId);
                  if (!fromNode) return null;
                  startPt = getNodeAnchor(fromNode, mouseCanvasPos);
                } else if (connectingFromWaypoint) {
                  startPt = { x: connectingFromWaypoint.x, y: connectingFromWaypoint.y };
                }

                return (
                  <g>
                    <line
                      x1={startPt.x}
                      y1={startPt.y}
                      x2={mouseCanvasPos.x}
                      y2={mouseCanvasPos.y}
                      stroke="#fbbf24"
                      strokeWidth={3 * strokeZoomFactor}
                      strokeDasharray={`${6 * strokeZoomFactor} ${4 * strokeZoomFactor}`}
                      className="animate-pulse"
                    />
                    <circle cx={mouseCanvasPos.x} cy={mouseCanvasPos.y} r={6 * strokeZoomFactor} fill="#fbbf24" />
                  </g>
                );
              })()
            )}

            {resolvedLinksData.map(({ link, allPoints, isPowerLink, isWirelessLink, wirelessArcEmitters }) => {
              const bridgeRadius = isFarZoom ? 9 : 6;
              const { pathD, bridgeArcsD } = buildPolylinePathWithBridges(
                allPoints,
                crossingsByLinkId.get(link.id),
                bridgeRadius
              );

              const strokeWidth = link.lacpCount > 1 ? 4 : (link.speed === '10G' || link.speed === '40G' || link.speed === '100G') ? 3.5 : 2.5;

              const { strokeColor } = getLinkAppearance(link);

              return (
                <g
                  key={link.id}
                  className="group/link cursor-pointer pointer-events-auto"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.shiftKey || e.altKey) {
                      e.preventDefault();
                      handleDeleteLink(link.id);
                      return;
                    }
                    handleSelectObject('link', link.id, e);
                  }}
                  onDoubleClick={(e) => handleLinkDoubleClick(link, e)}
                >
                  {/* Selection Outline when link is selected (suppressed on Wireless links to avoid thick purple highlight band) */}
                  {isSelected('link', link.id) && link.medium !== 'wireless' && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke="#6366f1"
                      strokeWidth={(strokeWidth + 8) * strokeZoomFactor}
                      strokeOpacity={0.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="animate-pulse"
                    />
                  )}

                  {/* Physical medium configuration with high-contrast halo & zoom stroke compensation */}
                  {(() => {
                    const effectiveStyle = isPowerLink
                      ? 'dashed'
                      : (!link.customStyle || link.customStyle === 'auto')
                        ? ((link.medium === 'epon' || link.medium === 'gpon' || link.medium === 'optics') ? 'dashed'
                          : link.medium === 'wireless' ? 'dotted'
                            : 'solid')
                        : link.customStyle;

                    const isFiber = !isPowerLink && effectiveStyle === 'dashed';
                    const isWireless = isWirelessLink || effectiveStyle === 'dotted';

                    const baseStrokeWidth = isPowerLink
                      ? 2.8
                      : link.lacpCount > 1
                        ? 3.8
                        : link.speed === '10G' || link.speed === '40G' || link.speed === '100G'
                          ? 3.2
                          : isWireless
                            ? 3.0
                            : 2.8;

                    const curStrokeWidth = isFarZoom ? baseStrokeWidth : baseStrokeWidth * strokeZoomFactor;
                    const haloPadding = isWireless ? 3.2 : 2.4;
                    const haloStrokeWidth = isFarZoom ? baseStrokeWidth + haloPadding : curStrokeWidth + haloPadding * strokeZoomFactor;
                    const curDashArray = isPowerLink
                      ? `${6 * strokeZoomFactor} ${4 * strokeZoomFactor}`
                      : isFiber
                        ? `${8 * strokeZoomFactor} ${4 * strokeZoomFactor}`
                        : isWireless
                          ? `${3 * strokeZoomFactor} ${12 * strokeZoomFactor}`
                          : 'none';
                    const curLineCap = isPowerLink || isFiber ? 'butt' : 'round';
                    const isDarkTheme = isCanvasElementsDark;
                    const vectorEffectAttr = isFarZoom ? 'non-scaling-stroke' : undefined;

                    const activeStrokeColor = isSelected('link', link.id) ? '#6366f1' : strokeColor;
                    const activeStrokeWidth = isSelected('link', link.id)
                      ? curStrokeWidth + (isFarZoom ? 1 : strokeZoomFactor)
                      : curStrokeWidth;
                    const arcStrokeWidth = isFarZoom ? 1.8 : 1.8 * strokeZoomFactor;
                    const arcHaloWidth = isFarZoom ? 3.4 : 3.4 * strokeZoomFactor;
                    const arcRadii = [10, 16, 22];
                    const hasSolidCanvasBg = !map.bgType || map.bgType === 'auto' || map.bgType === 'color';
                    const bridgeGapColor = hasSolidCanvasBg
                      ? effectiveBgColor
                      : (isDarkTheme ? 'rgba(2, 6, 23, 0.90)' : 'rgba(248, 250, 252, 0.92)');

                    return (
                      <>
                        {/* Theme-adapted under-bridge separation gap where a non-connected cable crosses another */}
                        {bridgeArcsD && (
                          <path
                            d={bridgeArcsD}
                            fill="none"
                            stroke={bridgeGapColor}
                            strokeWidth={activeStrokeWidth + (isFarZoom ? 6 : 6 * strokeZoomFactor)}
                            strokeLinecap="round"
                            vectorEffect={vectorEffectAttr}
                          />
                        )}

                        {/* Underlying contrast halo/outline so status lines stand out over black walls & floorplans */}
                        {!isSelected('link', link.id) && (
                          <path
                            d={pathD}
                            fill="none"
                            stroke={isDarkTheme ? 'rgba(2, 6, 23, 0.85)' : 'rgba(15, 23, 42, 0.72)'}
                            strokeWidth={haloStrokeWidth}
                            strokeDasharray={curDashArray}
                            strokeLinecap={curLineCap}
                            strokeLinejoin="round"
                            vectorEffect={vectorEffectAttr}
                            style={!isDarkTheme ? { filter: 'drop-shadow(0 0 1.5px rgba(255, 255, 255, 0.85))' } : undefined}
                          />
                        )}

                        {/* Main Line Path */}
                        <path
                          d={pathD}
                          fill="none"
                          stroke={activeStrokeColor}
                          strokeWidth={activeStrokeWidth}
                          strokeDasharray={curDashArray}
                          strokeLinecap={curLineCap}
                          strokeLinejoin="round"
                          vectorEffect={vectorEffectAttr}
                          className="opacity-95 hover:opacity-100 transition-opacity"
                        />

                        {/* Solid bridge arc accent on dashed cables (optics/epon/gpon/power) so dash gaps never split the jump */}
                        {bridgeArcsD && (isFiber || isPowerLink) && (
                          <path
                            d={bridgeArcsD}
                            fill="none"
                            stroke={activeStrokeColor}
                            strokeWidth={activeStrokeWidth}
                            strokeLinecap="round"
                            vectorEffect={vectorEffectAttr}
                          />
                        )}

                        {/* Directional Concentric Radio Signal Arcs at Both Ends for Wireless Links */}
                        {wirelessArcEmitters.map((em, emIdx) => (
                          <g
                            key={`wireless-arcs-${link.id}-${emIdx}`}
                            transform={`translate(${em.x}, ${em.y}) rotate(${em.angleDeg})`}
                          >
                            {arcRadii.map((r) => {
                              const sx = (r * 0.743).toFixed(2);
                              const sy = (r * 0.669).toFixed(2);
                              const arcD = `M ${sx} -${sy} A ${r} ${r} 0 0 1 ${sx} ${sy}`;
                              return (
                                <React.Fragment key={`arc-${r}`}>
                                  {!isSelected('link', link.id) && (
                                    <path
                                      d={arcD}
                                      fill="none"
                                      stroke={isDarkTheme ? 'rgba(2, 6, 23, 0.85)' : 'rgba(15, 23, 42, 0.72)'}
                                      strokeWidth={arcHaloWidth}
                                      strokeLinecap="round"
                                      vectorEffect={vectorEffectAttr}
                                    />
                                  )}
                                  <path
                                    d={arcD}
                                    fill="none"
                                    stroke={activeStrokeColor}
                                    strokeWidth={arcStrokeWidth}
                                    strokeLinecap="round"
                                    vectorEffect={vectorEffectAttr}
                                  />
                                </React.Fragment>
                              );
                            })}
                          </g>
                        ))}
                      </>
                    );
                  })()}

                  {/* Hover line for easy selection */}
                  {isEditable && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={16 * strokeZoomFactor}
                      className={link.medium === 'wireless' ? '' : 'hover:stroke-indigo-400/20 transition-colors'}
                    />
                  )}
                </g>
              );
            })}
          </svg>

          {/* VISUAL NOTES LAYER */}
          {(() => {
            const resolvedPositions = getNotePositions();
            return resolvedPositions.map((nPos) => {
              const note = map.notes.find(n => n.id === nPos.id);
              if (!note) return null;

              const noteKey = `note:${note.id}`;
              const isNoteInMultiDrag = !!(dragStartRef.current && dragStartRef.current.initialPositions[noteKey]);
              const isDraggingThis = draggedNoteId === note.id || isNoteInMultiDrag;
              const activeResize = noteResize?.noteId === note.id ? noteResize : null;
              const isResizingThis = Boolean(activeResize);

              const renderX = activeResize ? activeResize.currentRect.x : nPos.x + nPos.shiftX;
              const renderY = activeResize ? activeResize.currentRect.y : nPos.y + nPos.shiftY;

              const isOverlapped = highlightOverlaps && isNoteOverlapped(note);
              const isNoteSelected = isSelected('note', note.id);
              const isDynamic = !!note.isDynamicSize;
              const isCustomSized = isResizingThis || hasCustomNoteSize(note);
              const explicitWidth = activeResize
                ? activeResize.currentRect.width
                : isCustomSized
                  ? note.width
                  : undefined;
              const explicitHeight = activeResize
                ? activeResize.currentRect.height
                : isCustomSized
                  ? note.height
                  : undefined;

              const { w: curW, h: curH } = getNoteEffectiveDimensions(note);

              let scaleVal = activeResize
                ? activeResize.scaleVal
                : isDynamic
                  ? 1 / zoom
                  : 1;
              if (!activeResize && isDynamic) {
                const cWidthNum = parseInt(cWidth, 10) || 3200;
                const cHeightNum = parseInt(cHeight, 10) || 1800;
                const maxScaleX = cWidthNum / curW;
                const maxScaleY = cHeightNum / curH;
                scaleVal = Math.min(scaleVal, maxScaleX, maxScaleY);
              }

              return (
                <MapNote
                  key={note.id}
                  note={note}
                  renderX={renderX}
                  renderY={renderY}
                  explicitWidth={explicitWidth}
                  explicitHeight={explicitHeight}
                  isCustomSized={isCustomSized}
                  scaleVal={scaleVal}
                  isEditMode={isEditable && !isLocked}
                  isMobile={isNarrowMobile}
                  isSelected={isNoteSelected}
                  isOverlapped={isOverlapped}
                  isDragging={isDraggingThis}
                  isResizing={isResizingThis}
                  onMouseDown={(e) => handleNoteMouseDown(e, note.id)}
                  onClick={(e) => handleNoteClick(e, note.id)}
                  onDoubleClick={(e) => handleNoteDoubleClick(note, e)}
                  onStartResize={(handle, e, measuredRect) => {
                    if (!isEditable || isLocked || note.sizeLocked) return;
                    const initRect = {
                      x: renderX,
                      y: renderY,
                      width: Math.max(NOTE_MIN_WIDTH, Math.round(explicitWidth || measuredRect.w)),
                      height: Math.max(NOTE_MIN_HEIGHT, Math.round(explicitHeight || measuredRect.h)),
                    };
                    const nextResize = {
                      noteId: note.id,
                      handle,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      isDynamic,
                      scaleVal,
                      initialRect: initRect,
                      currentRect: initRect,
                    };
                    noteResizeRef.current = nextResize;
                    setNoteResize(nextResize);
                  }}
                  onResetSize={() => handleResetNoteSize(note.id)}
                  onToggleSizeLock={() => handleToggleNoteSizeLock(note.id)}
                  onMeasure={handleNoteMeasure}
                  t={t}
                />
              );
            });
          })()}

          {/* MAP NODES LAYER */}
          {(map.nodes || []).map((node) => {
            const isUpsNode = node.type === 'ups';
            const dev = (node.isDetached || node.deviceId === null)
              ? undefined
              : node.deviceId
                ? devices.find(d => d.id === node.deviceId)
                : devices.find(d => d.name.trim().toLowerCase() === node.label.trim().toLowerCase());
            const isDetached = Boolean(node.isDetached || (node.deviceId && !dev));
            const devInfo = isDetached
              ? { status: 'disabled' as const, ip: '', name: '', pingMs: undefined, notes: '' }
              : getDeviceStatus(node.deviceId, node.label);
            const isUnmanaged =
              isDetached ||
              isUpsNode ||
              !dev ||
              dev.type === 'unmanaged_switch' ||
              node.type === 'unmanaged_switch' ||
              dev.isUnmanaged ||
              !devInfo.ip ||
              categorizeDevice(dev, globalSettings) === 'nomanagement_switches';
            const isPingDisabledOnNode = isDetached || isUpsNode || !!node.disablePing || devInfo.status === 'disabled' || isUnmanaged;

            const isUp = !isPingDisabledOnNode && devInfo.status === 'up';
            const isDown = !isPingDisabledOnNode && devInfo.status === 'down';

            const nodeKey = `node:${node.id}`;
            const isNodeInMultiDrag = !!(dragStartRef.current && dragStartRef.current.initialPositions[nodeKey]);
            const isDraggingThis = draggedNodeId === node.id || isNodeInMultiDrag;
            const x = isNodeInMultiDrag
              ? dragStartRef.current!.initialPositions[nodeKey].x + multiDragDelta.x
              : (draggedNodeId === node.id ? dragPos.x : node.x);
            const y = isNodeInMultiDrag
              ? dragStartRef.current!.initialPositions[nodeKey].y + multiDragDelta.y
              : (draggedNodeId === node.id ? dragPos.y : node.y);

            const isActivePopover = activeNodePopoverId === node.id && selectedObjectKeys.length <= 1;
            const isNodeSelected = isSelected('node', node.id);
            const displayName = getNodeDisplayName(node);
            const isOverlapped = highlightOverlaps && isNodeOverlapped(node);

            const q = mapSearchQuery.trim().toLowerCase();
            const isMatchedBySearch = q !== '' && (
              (node.label || '').toLowerCase().includes(q) ||
              (node.shortName || '').toLowerCase().includes(q) ||
              (devInfo.name || '').toLowerCase().includes(q) ||
              (devInfo.ip || '').toLowerCase().includes(q)
            );

            const devType = dev?.type || node.type;
            const isClientNode = !isUpsNode && (devType === 'client' || node.type === 'client' || node.icon === 'client');
            const upsTelemetry = isUpsNode
              ? getUpsConnectedHosts(node.id, map.nodes, map.links, devices, resolveNodeLinkState)
              : null;
            const isUpsOutage = !!upsTelemetry?.isOutage;
            const effectiveUpsCharger = isUpsNode ? resolveEffectiveUpsCharger(node, dev) : null;

            // Filter ping logs strictly by deviceId
            const targetDeviceId = dev?.id || node.deviceId;
            const nodePingHistory = (!isDetached && targetDeviceId)
              ? pingLogs.filter(l => (l.deviceId || l.details?.deviceId) === targetDeviceId).slice(0, 15)
              : [];

            const popoverContent = isActivePopover ? (() => {
              if (isUpsNode && upsTelemetry) {
                const effectiveUpsSpec = {
                  ...node,
                  upsHasCharger: !effectiveUpsCharger?.isNone && (effectiveUpsCharger?.parsedValue !== null || !!dev?.upsHasCharger || !!node.upsHasCharger),
                  upsChargerValue: effectiveUpsCharger?.parsedValue ?? undefined,
                  upsChargerUnit: effectiveUpsCharger?.parsedUnit ?? undefined,
                };
                const metrics = calculateUpsMetrics(effectiveUpsSpec, upsTelemetry.hosts);
                return (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    className="relative w-full min-w-0 max-w-none max-h-[82dvh] overflow-y-auto overscroll-contain rounded-2xl md:w-max md:min-w-[320px] md:max-w-[400px] md:max-h-none md:overflow-visible md:rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 p-3.5 shadow-2xl text-xs space-y-2.5 backdrop-blur-md select-text cursor-auto"
                  >
                    <div className="border-b border-slate-200 dark:border-slate-800 pb-2 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <BatteryCharging className={`w-4 h-4 shrink-0 ${isUpsOutage ? 'text-red-500' : 'text-amber-500'}`} />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100 text-sm truncate">{displayName}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">{t.upsTelemetryTitle || 'UPS Power Telemetry'}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isEditable && !isLocked && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveNodePopoverId(null);
                              if (!node.deviceId) {
                                setUpsToEdit(node);
                                setIsUpsModalOpen(true);
                              } else {
                                setNodeToEdit(node);
                                setIsNodeEditModalOpen(true);
                              }
                            }}
                            title={t.edit || 'Редагувати'}
                            className="text-slate-400 hover:text-amber-500 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setActiveNodePopoverId(null); }}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-0.5 rounded cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isUpsOutage && (
                      <div className="flex items-start gap-2 p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 font-semibold text-[11px] leading-snug">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{t.upsOutageWarning || 'Warning: All powered hosts are offline. UPS may be discharged.'}</span>
                      </div>
                    )}

                    {/* Specs Grid */}
                    <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-700/60 text-[11px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{t.upsTypeLabel || 'Battery / UPS Type'}</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{node.upsType || '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{t.upsVoltageLabel || 'Voltage (V)'}</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{metrics.nominalVoltageV}V</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{t.upsTotalCapacity || 'Total Capacity'}</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {metrics.totalWh > 0 ? `${metrics.totalWh} Wh` : '—'}
                          {metrics.totalAh > 0 ? ` (${metrics.totalAh} Ah)` : ''}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{t.upsUsableCapacity || 'Usable Capacity'}</span>
                        <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                          {metrics.usableWh > 0 ? `${metrics.usableWh} Wh (${Math.round(metrics.efficiencyFactor * 100)}%)` : '—'}
                        </span>
                      </div>
                      {node.upsHasInverter && (
                        <div className="col-span-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400">{t.upsInverterStatus || 'Inverter'}</span>
                          <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                            + Inverter {node.upsInverterInputVoltage || '12'}V → 220V
                          </span>
                        </div>
                      )}
                      {(effectiveUpsCharger?.label || effectiveUpsCharger?.isNone) && (
                        <div className="col-span-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/60 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                              <span>{t.upsChargerStatus || 'Charger'}</span>
                              {effectiveUpsCharger.isOverridden && (
                                <span className="px-1 py-0 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[9px] font-semibold">
                                  {t.upsChargerOverrideBadge || 'override'}
                                </span>
                              )}
                            </span>
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 text-right">
                              {effectiveUpsCharger.isNone ? (t.upsChargerNone || 'None') : effectiveUpsCharger.label}
                              {metrics.chargerWatts ? ` (${metrics.chargerWatts}W)` : ''}
                              {metrics.chargeTimeHours ? ` • ≈ ${formatDurationHm(metrics.chargeTimeHours, language)}` : ''}
                            </span>
                          </div>
                          {metrics.cannotChargeUnderLoad && (
                            <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{t.upsChargerOverloadedWarning || 'Charger cannot charge battery under current load'}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Connected Devices & Load */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        <span>{t.upsConnectedHosts || 'Connected Devices'} ({upsTelemetry.hosts.length})</span>
                        <span className="font-mono text-slate-900 dark:text-white">
                          {t.upsTotalLoad || 'Total Load'}: {metrics.totalLoadW} W
                        </span>
                      </div>
                      {upsTelemetry.hosts.length === 0 ? (
                        <div className="text-[11px] text-slate-400 italic py-1">
                          {t.upsNoConnectedHosts || 'No connected devices on map'}
                        </div>
                      ) : (
                        <div data-popover-scroll="true" className="max-h-32 overflow-y-auto overscroll-contain space-y-1 pr-0.5">
                          {upsTelemetry.hosts.map((h) => (
                            <div
                              key={h.node.id}
                              className="flex items-center justify-between px-2 py-1 rounded bg-slate-100/80 dark:bg-slate-800/60 text-[11px]"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${h.state === 'up' ? 'bg-emerald-500' : h.state === 'down' ? 'bg-red-500' : 'bg-slate-400'
                                    }`}
                                />
                                <span className="truncate text-slate-800 dark:text-slate-200">{h.node.label}</span>
                              </div>
                              <span className="font-mono font-semibold text-slate-600 dark:text-slate-300 shrink-0 ml-2">
                                {h.watts}W
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Estimated Runtime Highlight */}
                    <div className={`flex items-center justify-between p-2.5 rounded-lg border ${isUpsOutage
                      ? 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                      }`}>
                      <span className="font-semibold text-xs flex items-center gap-1.5">
                        <Clock className="w-4 h-4" />
                        <span>{t.upsEstimatedRuntime || 'Estimated Runtime'}</span>
                      </span>
                      <span className="font-mono font-bold text-sm">
                        {formatDurationHm(metrics.runtimeHours, language)}
                      </span>
                    </div>
                  </div>
                );
              }

              if (isClientNode) {
                const customerName = dev?.name || node.label;
                const customerShortName = node.shortName || dev?.shortName;
                const customerIp = devInfo.ip;
                const customerMac = dev?.mac || node.mac;
                const customerContract = dev?.contract || node.contract;
                const customerPhone = dev?.phone || node.phone;
                const customerVlan = dev?.vlan || node.vlan;
                const customerDevType = dev?.deviceType || node.deviceType;
                const isPingMonitored = !isPingDisabledOnNode;
                const allCustomerInfo = [
                  `${t.fullName}: ${customerName}`,
                  customerShortName ? `${t.shortName}: ${customerShortName}` : '',
                  customerContract ? `${t.customerContract}: ${customerContract}` : '',
                  customerPhone ? `${t.customerPhone}: ${customerPhone}` : '',
                  customerVlan ? `${t.customerVlan}: ${customerVlan}` : '',
                  customerIp ? `IP: ${customerIp}` : '',
                  customerMac ? `${t.macAddress}: ${customerMac}` : '',
                  customerDevType ? `${t.deviceType}: ${customerDevType}` : '',
                  isPingMonitored
                    ? `Ping: ${devInfo.status?.toUpperCase()}${devInfo.pingMs !== undefined ? ` (${devInfo.pingMs}ms)` : ''}`
                    : `${t.pingMonitoring}: ${t.unmonitored}`,
                  devInfo.notes ? `${t.notes}: ${devInfo.notes}` : '',
                  nodePingHistory.length > 0 ? `${t.pingLogs}:\n` + nodePingHistory.map(l => `${new Date(l.timestamp).toLocaleTimeString()} - ${l.message}`).join('\n') : ''
                ].filter(Boolean).join('\n');

                return (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    className="relative w-full min-w-0 max-w-none max-h-[82dvh] overflow-y-auto overscroll-contain rounded-2xl md:w-max md:min-w-[320px] md:max-w-[420px] md:max-h-none md:overflow-visible md:rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 p-3.5 shadow-2xl text-xs space-y-2.5 backdrop-blur-md select-text cursor-auto"
                  >
                    <div className="border-b border-slate-200 dark:border-slate-800 pb-2 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <UserCheck className={`w-4 h-4 shrink-0 ${!isPingMonitored ? 'text-slate-400' : isDown ? 'text-rose-500' : 'text-emerald-500'}`} />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100 text-sm truncate" title={customerName}>
                            {customerName}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              {t.catCustomers}
                            </span>
                            {customerShortName && (
                              <span className="text-slate-400 dark:text-slate-500 font-mono">
                                • {customerShortName}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => handleCopy(allCustomerInfo, `all_cust_${node.id}`, e)}
                          title={t.copyAllInfo}
                          className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {copiedField === `all_cust_${node.id}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {isEditable && !isLocked && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveNodePopoverId(null);
                              if (dev) {
                                setCustomerToEdit(dev);
                                setIsCustomerModalOpen(true);
                              } else {
                                setNodeToEdit(node);
                                setIsNodeEditModalOpen(true);
                              }
                            }}
                            title={t.edit}
                            className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setActiveNodePopoverId(null); }}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-0.5 rounded cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Populated Fields Grid */}
                    <div className="space-y-1.5 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-700/60 text-[11px] select-text">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">{t.fullName}:</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 text-right truncate select-text">{customerName}</span>
                      </div>

                      {customerShortName && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">{t.shortName}:</span>
                          <span className="font-mono text-slate-800 dark:text-slate-200 select-text">{customerShortName}</span>
                        </div>
                      )}

                      {customerContract && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">{t.customerContract}:</span>
                          <div className="flex items-center gap-1 font-mono text-slate-800 dark:text-slate-200">
                            <span className="select-text">{customerContract}</span>
                            <button
                              type="button"
                              onClick={(e) => handleCopy(customerContract, `contract_${node.id}`, e)}
                              className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded cursor-pointer"
                              title={t.copy}
                            >
                              {copiedField === `contract_${node.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>
                      )}

                      {customerPhone && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">{t.customerPhone}:</span>
                          <div className="flex items-center gap-1 font-mono text-slate-800 dark:text-slate-200">
                            <span className="select-text">{customerPhone}</span>
                            <button
                              type="button"
                              onClick={(e) => handleCopy(customerPhone, `phone_${node.id}`, e)}
                              className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded cursor-pointer"
                              title={t.copy}
                            >
                              {copiedField === `phone_${node.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>
                      )}

                      {customerVlan && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">{t.customerVlan}:</span>
                          <div className="flex items-center gap-1 font-mono">
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 text-[10px] font-semibold select-text">
                              {customerVlan}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleCopy(customerVlan, `vlan_${node.id}`, e)}
                              className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded cursor-pointer"
                              title={t.copy}
                            >
                              {copiedField === `vlan_${node.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>
                      )}

                      {customerIp && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">{t.ipAddress}:</span>
                          <div className="flex items-center gap-1 font-mono text-indigo-600 dark:text-indigo-400">
                            <span className="select-text">{customerIp}</span>
                            <button
                              type="button"
                              onClick={(e) => handleCopy(customerIp, `ip_${node.id}`, e)}
                              className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded cursor-pointer"
                              title={t.copyHostIp}
                            >
                              {copiedField === `ip_${node.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>
                      )}

                      {customerMac && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">{t.macAddress}:</span>
                          <div className="flex items-center gap-1 font-mono text-slate-700 dark:text-slate-300">
                            <span className="select-text">{customerMac}</span>
                            <button
                              type="button"
                              onClick={(e) => handleCopy(customerMac, `mac_${node.id}`, e)}
                              className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded cursor-pointer"
                              title={t.copy}
                            >
                              {copiedField === `mac_${node.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>
                      )}

                      {customerDevType && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">{t.deviceType}:</span>
                          <span className="font-medium text-slate-800 dark:text-slate-200 select-text">{customerDevType}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                        <span className="text-slate-500 dark:text-slate-400">{t.status}:</span>
                        {!isPingMonitored ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                            <span>{t.unmonitored}</span>
                          </span>
                        ) : isDown ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 animate-pulse">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                            <span>DOWN</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                            <span>UP {devInfo.pingMs !== undefined ? `(${devInfo.pingMs}ms)` : ''}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Notes */}
                    {devInfo.notes && (
                      <div className="text-[11px] text-slate-700 dark:text-slate-300 italic bg-slate-100 dark:bg-slate-800/60 p-2 rounded border border-slate-200 dark:border-slate-700/50 flex justify-between items-start gap-2 select-text">
                        <div className="whitespace-pre-wrap flex-1 select-text">{devInfo.notes}</div>
                        <button
                          type="button"
                          onClick={(e) => handleCopy(devInfo.notes!, `notes_${node.id}`, e)}
                          title={t.copy || "Копіювати"}
                          className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded shrink-0 cursor-pointer"
                        >
                          {copiedField === `notes_${node.id}` ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    )}

                    {/* Recent Ping Logs (if monitored and history exists) */}
                    {isPingMonitored && nodePingHistory.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden select-text">
                        <div className="px-2 py-1 bg-slate-100 dark:bg-slate-800/60 font-semibold text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                          <span>{t.pingLogs || 'Логи пінгу'}</span>
                          <span>{nodePingHistory.length}</span>
                        </div>
                        <div className="max-h-28 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/60 text-[10px] font-mono p-1">
                          {nodePingHistory.map((l, idx) => (
                            <div key={idx} className="flex items-center justify-between py-0.5 px-1 hover:bg-slate-50 dark:hover:bg-slate-800/40 select-text">
                              <span className="text-slate-400">{new Date(l.timestamp).toLocaleTimeString()}</span>
                              <span className={l.level === 'success' ? 'text-emerald-500 font-medium' : 'text-rose-500 font-medium'}>{l.message}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              const isPortMonitoringDisabled = !!dev?.disablePortMonitoring;
              const hostKey = dev?.name || node.label;
              const hostPortsState = portsData[hostKey];
              const hostPorts = hostPortsState?.ports || [];
              const isPortsLoading = !!hostPortsState?.loading;

              return (
                <div
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  className={`relative w-full min-w-0 max-w-none max-h-[82dvh] flex flex-col rounded-2xl overflow-hidden md:w-max md:max-h-none md:rounded-xl md:overflow-visible ${!isPortMonitoringDisabled && popoverTab === 'ports'
                    ? 'md:min-w-[560px] md:max-w-[720px]'
                    : 'md:min-w-[280px] md:max-w-[420px]'
                    } bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 p-3 shadow-2xl text-xs space-y-2 backdrop-blur-md select-text cursor-auto`}
                >
                  <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 pb-2 flex flex-col gap-1.5">
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="font-bold text-slate-900 dark:text-slate-200 text-sm block min-w-0 truncate md:whitespace-pre-wrap md:break-all" title={displayName}>
                          {displayName}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleCopy(displayName, `name_${node.id}`, e)}
                          title={t.copyHostName || "Копіювати назву"}
                          className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded shrink-0 cursor-pointer"
                        >
                          {copiedField === `name_${node.id}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            const ip = devInfo.ip?.trim();
                            const copyText = ip ? `${displayName} (${ip})` : displayName;
                            handleCopy(copyText, `all_${node.id}`, e);
                          }}
                          title={t.copyHostAndIp || 'Copy "Hostname (IP)"'}
                          aria-label={t.copyHostAndIp || 'Copy "Hostname (IP)"'}
                          className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            copiedField === `all_${node.id}`
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                              : 'bg-slate-100/80 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-300 dark:hover:border-indigo-500/50 hover:bg-indigo-50/70 dark:hover:bg-indigo-500/10'
                          }`}
                        >
                          {copiedField === `all_${node.id}` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                              <span className="hidden sm:inline">{t.copied || 'Copied!'}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 shrink-0" />
                              <span className="hidden sm:inline">Host (IP)</span>
                            </>
                          )}
                        </button>

                        {/* Edit Button (to the left of Close X) */}
                        {isEditable && !isLocked && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveNodePopoverId(null);
                              if (node.type === 'ups' && !node.deviceId) {
                                setUpsToEdit(node);
                                setIsUpsModalOpen(true);
                              } else {
                                setNodeToEdit(node);
                                setIsNodeEditModalOpen(true);
                              }
                            }}
                            title={t.edit || "Редагувати"}
                            className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setActiveNodePopoverId(null); }}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-0.5 rounded cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {devInfo.ip && (
                      <div className="flex items-center gap-1.5 self-start">
                        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                          <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 select-all">{devInfo.ip}</span>
                          <button
                            type="button"
                            onClick={(e) => handleCopy(devInfo.ip!, `ip_${node.id}`, e)}
                            title={t.copyHostIp || "Копіювати IP"}
                            className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded cursor-pointer"
                          >
                            {copiedField === `ip_${node.id}` ? (
                              <Check className="w-3 h-3 text-emerald-500" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {devInfo.notes && (
                    <div className="shrink-0 max-h-24 overflow-y-auto overscroll-contain md:max-h-none md:overflow-visible group/notes relative text-[11px] text-slate-700 dark:text-slate-300 italic bg-slate-100 dark:bg-slate-800/60 p-2 rounded border border-slate-200 dark:border-slate-700/50 flex justify-between items-start gap-2 select-text">
                      <div className="whitespace-pre-wrap flex-1 min-w-0 break-words">{devInfo.notes}</div>
                      <button
                        type="button"
                        onClick={(e) => handleCopy(devInfo.notes!, `notes_${node.id}`, e)}
                        title={t.copy || "Копіювати"}
                        className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded shrink-0 cursor-pointer"
                      >
                        {copiedField === `notes_${node.id}` ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  )}

                  {/* Tabs Bar (Only shown if port monitoring is not disabled) */}
                  {!isPortMonitoringDisabled && (
                    <div className="shrink-0 flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 pb-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setPopoverTab('ports')}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${popoverTab === 'ports'
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/80 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50'
                          }`}
                      >
                        <Activity className="w-3 h-3" />
                        <span>{t.ports || 'Порти'}</span>
                        {hostPorts.length > 0 && (
                          <span className="text-[9px] px-1.5 py-0.2 bg-indigo-100 dark:bg-indigo-900/60 rounded-full text-indigo-700 dark:text-indigo-300 font-mono">
                            {hostPorts.length}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setPopoverTab('pingLogs')}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${popoverTab === 'pingLogs'
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/80 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50'
                          }`}
                      >
                        <Clock className="w-3 h-3" />
                        <span>{t.pingLogs || 'Логи пінгу'}</span>
                      </button>
                    </div>
                  )}

                  {/* Tab 1: Ports Table */}
                  {!isPortMonitoringDisabled && popoverTab === 'ports' ? (
                    <div className="flex-1 min-h-0 flex flex-col space-y-1.5 pt-0.5">
                      {hostPorts.length === 0 && isPortsLoading ? (
                        <div className="flex items-center justify-center py-8 gap-2 text-indigo-600 dark:text-indigo-400 text-xs">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{language === 'UA' ? 'Завантаження портів...' : language === 'RU' ? 'Загрузка портов...' : 'Loading ports...'}</span>
                        </div>
                      ) : hostPorts.length === 0 ? (
                        <div className="text-center py-6 px-4 bg-slate-50/60 dark:bg-slate-800/40 rounded-lg border border-dashed border-slate-200 dark:border-slate-700/60 space-y-1.5 my-1">
                          <AlertCircle className="w-5 h-5 text-amber-500 mx-auto mb-1" />
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {t.noPortsData || 'Дані по портах відсутні для цього комутатора'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm mx-auto">
                            {!zabbixEnabled && !demoMode
                              ? t.zabbixDisabledNotice
                              : (t.noPortsCheckZabbix || 'Слід перевірити наявність хоста на Zabbix або правильність його типу та назви.')}
                          </div>
                        </div>
                      ) : (
                        <div className="flex-1 min-h-0 flex flex-col space-y-1.5">
                          {/* Information header ABOVE the table */}
                          <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 px-2 py-1 text-[10px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 rounded-md border border-slate-200/80 dark:border-slate-700/60">
                            <div className="flex flex-wrap items-center gap-1.5 font-mono">
                              <Clock className="w-3 h-3 text-indigo-500 shrink-0" />
                              <span>
                                {t.portsUpdatedTime || 'Оновлено:'}{' '}
                                <strong className="text-slate-700 dark:text-slate-200 font-semibold">
                                  {hostPortsState?.updatedAt ? new Date(hostPortsState.updatedAt).toLocaleTimeString() : (language === 'UA' ? 'щойно' : language === 'RU' ? 'только что' : 'recently')}
                                </strong>
                              </span>
                              {!zabbixEnabled && !demoMode && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-sans text-[10px] font-medium">
                                  {t.zabbixCachedDataBadge || 'Zabbix disabled — showing cached data'}
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-slate-400 dark:text-slate-500">
                              {hostPorts.length} {language === 'UA' ? 'портів' : language === 'RU' ? 'портов' : 'ports'}
                            </span>
                          </div>

                          <div data-popover-scroll="true" className="flex-1 min-h-0 overflow-auto overscroll-contain md:flex-none md:max-h-64 border border-slate-200 dark:border-slate-800 rounded-lg">
                            <table className="w-full text-left border-collapse text-xs md:text-[11px]">
                              <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0 border-b border-slate-200 dark:border-slate-700/80 z-20 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 select-none">
                                <tr>
                                  <th className="sticky left-0 z-30 bg-slate-50 dark:bg-slate-800 py-1.5 px-2 whitespace-nowrap border-r border-slate-200/70 dark:border-slate-700/70 md:border-r-0">#</th>
                                  <th className="py-1.5 px-2 whitespace-nowrap">{t.descriptionLabel?.replace(':', '') || 'Description'}</th>
                                  <th className="py-1.5 px-2 whitespace-nowrap">{t.portStatus || 'Status'}</th>
                                  <th className="py-1.5 px-2 whitespace-nowrap">{t.speedDuplex || 'Speed / Duplex'}</th>
                                  <th className="py-1.5 px-2 whitespace-nowrap">{t.inSpeed || 'IN'} / {t.outSpeed || 'OUT'}</th>
                                  <th className="py-1.5 px-2 text-right whitespace-nowrap">{t.crcErrors || 'CRC'}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-sans">
                                {hostPorts.map((port, pIdx) => {
                                  const isUp = port.status === 'UP';
                                  const isAdmDown = port.status === 'ADM.DOWN';
                                  const isInactiveIn = !port.inSpeed || port.inSpeed === '0 bps' || port.inSpeed.includes('kbps') || port.inSpeed.startsWith('0');
                                  const isInactiveOut = !port.outSpeed || port.outSpeed === '0 bps' || port.outSpeed.includes('kbps') || port.outSpeed.startsWith('0');
                                  const hasCrcIssue = (port.crcErrors && port.crcErrors > 0) || port.crcGrowth;

                                  return (
                                    <tr key={port.num || pIdx} className="group hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                                      <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 py-1.5 px-2 font-mono text-slate-600 dark:text-slate-400 font-medium whitespace-nowrap border-r border-slate-100 dark:border-slate-800/80 md:border-r-0">
                                        {port.num}
                                      </td>
                                      <td className="py-1.5 px-2 max-w-[140px] truncate text-slate-800 dark:text-slate-200" title={port.description}>
                                        {port.description || '-'}
                                      </td>
                                      <td className="py-1.5 px-2 whitespace-nowrap">
                                        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap ${isUp
                                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/50'
                                          : isAdmDown
                                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400 border-amber-200 dark:border-amber-800/50'
                                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400 border-rose-200 dark:border-rose-800/50'
                                          }`}>
                                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isUp ? 'bg-emerald-500' : isAdmDown ? 'bg-amber-500' : 'bg-rose-500'
                                            }`} />
                                          {port.status}
                                        </span>
                                      </td>
                                      <td className="py-1.5 px-2 font-mono text-[10px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                        {isUp ? (port.speedDuplex || '-') : '-'}
                                      </td>
                                      <td className="py-1.5 px-2 whitespace-nowrap">
                                        {isUp ? (
                                          <div className="flex items-center gap-1 font-mono text-[10px] whitespace-nowrap">
                                            <span className={isInactiveIn ? "text-slate-900 dark:text-slate-100" : "text-emerald-600 dark:text-emerald-400 font-semibold"}>
                                              ↓ {port.inSpeed || '0 bps'}
                                            </span>
                                            <span className="text-slate-300 dark:text-slate-600">/</span>
                                            <span className={isInactiveOut ? "text-slate-900 dark:text-slate-100" : "text-blue-600 dark:text-blue-400 font-semibold"}>
                                              ↑ {port.outSpeed || '0 bps'}
                                            </span>
                                          </div>
                                        ) : (
                                          <span className="text-slate-400 dark:text-slate-500">-</span>
                                        )}
                                      </td>
                                      <td className="py-1.5 px-2 text-right whitespace-nowrap">
                                        <span className={`font-mono text-[11px] ${hasCrcIssue ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-900 dark:text-slate-100 font-normal'
                                          }`}>
                                          {port.crcErrors !== undefined ? port.crcErrors : 0}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* Tab 2: Ping Logs */
                    <div className="flex-1 min-h-0 flex flex-col">
                      {node.disablePing ? (
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 italic bg-slate-100 dark:bg-zinc-800/80 p-2.5 rounded-lg border border-slate-200 dark:border-zinc-700/60 text-center my-1">
                          {t.pingDisabledOnMap || 'Пінг вимкнено для цієї карти'}
                        </div>
                      ) : (
                        <div className="flex-1 min-h-0 flex flex-col">
                          <div className="shrink-0 text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1 uppercase tracking-wider flex items-center justify-between">
                            <div className="flex items-center gap-1">
                              <Clock className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                              <span>{t.last15logs || 'Останні 15 пінгів'}</span>
                            </div>
                            {nodePingHistory.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  const logsText = nodePingHistory.map(p => `${new Date(p.timestamp).toLocaleTimeString()} - ${p.message === 'Ping UP' ? (t.pingStatusUp || 'Ping UP') : p.message === 'Ping DOWN' ? (t.pingStatusDown || 'Ping DOWN') : p.message}`).join('\n');
                                  handleCopy(logsText, `logs_${node.id}`, e);
                                }}
                                title={t.copyLogs || "Копіювати логи"}
                                className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer font-sans normal-case"
                              >
                                {copiedField === `logs_${node.id}` ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-500" />
                                    <span className="text-emerald-500 font-semibold">{t.copied || 'Скопійовано!'}</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>{t.copyLogs || 'Копіювати логи'}</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          <div data-popover-scroll="true" className="flex-1 min-h-0 overflow-y-auto overscroll-contain md:flex-none md:max-h-36 space-y-1 font-mono text-xs md:text-[10px] select-text">
                            {nodePingHistory.length === 0 ? (
                              <div className="text-slate-400 dark:text-slate-500 italic">{t.historyEmpty || 'Історія відсутня'}</div>
                            ) : (
                              nodePingHistory.map((p, idx) => (
                                <div
                                  key={idx}
                                  onClick={(e) => handleCopy(`${new Date(p.timestamp).toLocaleTimeString()} - ${p.message}`, `log_item_${node.id}_${idx}`, e)}
                                  title={t.copy || "Копіювати рядок"}
                                  className="flex items-center justify-between py-0.5 border-b border-slate-100 dark:border-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800/60 px-1 rounded cursor-pointer transition-colors"
                                >
                                  <span className="text-slate-500 dark:text-slate-400">{new Date(p.timestamp).toLocaleTimeString()}</span>
                                  <span className={`flex items-center gap-1 ${p.level === 'success' ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-rose-600 dark:text-rose-400 font-medium'}`}>
                                    {p.message === 'Ping UP' ? (t.pingStatusUp || 'Пінг Є') : p.message === 'Ping DOWN' ? (t.pingStatusDown || 'Пінг НЕМАЄ') : p.message}
                                    {copiedField === `log_item_${node.id}_${idx}` && (
                                      <Check className="w-3 h-3 text-emerald-500 ml-1 inline" />
                                    )}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })() : null;

            if (isActivePopover && popoverContent) {
              activePopoverContent = popoverContent;
            }

            return (
              <TopologyNode
                key={node.id}
                node={node}
                x={x}
                y={y}
                displayName={displayName}
                ip={devInfo.ip}
                pingMs={devInfo.pingMs}
                notes={node.notes || devInfo.notes}
                isClientNode={isClientNode}
                customerLabel={t.customerLabel || 'Користувач'}
                isUnmanaged={isUnmanaged}
                isPingDisabledOnNode={isPingDisabledOnNode}
                isUp={isUp}
                isDown={isDown}
                isDetached={isDetached}
                detachedLabel={t.detachedBadge || 'Detached'}
                isUpsOutage={isUpsOutage}
                upsChargerLabel={effectiveUpsCharger?.label || undefined}
                upsChargerOverridden={!!effectiveUpsCharger?.isOverridden}
                globalShowGreenIndicator={globalShowGreenIndicator}
                showGreenStatusIndicator={showGreenStatusIndicator}
                compactMode={isCompactNodeZoom}
                nodeScale={nodeScale}
                isDraggingThis={isDraggingThis}
                isActivePopover={isActivePopover}
                isNodeSelected={isNodeSelected}
                isMatchedBySearch={isMatchedBySearch}
                isOverlapped={isOverlapped}
                isDark={isCanvasElementsDark}
                isEditable={isEditable}
                isLocked={isLocked}
                connectingFromNodeId={connectingFromNodeId}
                connectingFromWaypoint={connectingFromWaypoint}
                descriptionLabel={t.descriptionLabel || 'Опис:'}
                ctrlSelectHint={t.ctrlSelectHint || 'Утримуй Ctrl для вибору декількох елементів'}
                onSizeChange={handleNodeSizeChange}
                onMouseDown={handleNodeMouseDown}
                onClick={handleNodeClick}
                onDoubleClick={handleNodeDoubleClick}
                onStartConnecting={(nodeId) => {
                  if (isEditable && !isLocked) setConnectingFromNodeId(nodeId);
                }}
                onConnectorClick={handleConnectorClick}
              />
            );
          })}

          {/* DEDICATED LINK BADGES OVERLAY LAYER (Layer 4: rendered above links z-10 & resting nodes z-20; hovered badges elevate to z-80) */}
          {!hideLinkBadges && resolvedLinkBadges.map((item) => {
            const { link } = item;
            const linkStatus = getLinkStatus(link);
            const isUnmonitored = linkStatus === 'unmanaged';
            const speedTextColor = linkStatus === 'up'
              ? (isCanvasElementsDark ? '#10B981' : '#059669')
              : linkStatus === 'down'
                ? (isCanvasElementsDark ? '#EF4444' : '#DC2626')
                : (isCanvasElementsDark ? '#cbd5e1' : '#475569');
            const portTextColor = isUnmonitored
              ? (isCanvasElementsDark ? '#cbd5e1' : '#475569')
              : (isCanvasElementsDark ? '#94A3B8' : '#334155');
            const borderColor = isUnmonitored
              ? (isCanvasElementsDark ? '#475569' : '#64748b')
              : (isCanvasElementsDark ? '#334155' : '#94A3B8');
            const statusBorderColor = linkStatus === 'up'
              ? (isCanvasElementsDark ? '#10B981' : '#059669')
              : linkStatus === 'down'
                ? (isCanvasElementsDark ? '#EF4444' : '#DC2626')
                : (isCanvasElementsDark ? '#64748B' : '#94A3B8');
            const badgeBg = isCanvasElementsDark ? '#0B132B' : '#F8FAFC';

            return (
              <LinkPortBadge
                key={`badge-${link.id}`}
                x={item.x}
                y={item.y}
                badgeWidth={item.badgeWidth}
                badgeHeight={item.badgeHeight}
                topRowPort={item.topRowPort}
                bottomRowPort={item.bottomRowPort}
                topTransceiver={item.topTransceiver}
                bottomTransceiver={item.bottomTransceiver}
                topArrowAngleDeg={item.topArrowAngleDeg}
                bottomArrowAngleDeg={item.bottomArrowAngleDeg}
                rowSpeedText={item.rowSpeedText}
                speedTextColor={speedTextColor}
                portTextColor={portTextColor}
                borderColor={borderColor}
                statusBorderColor={statusBorderColor}
                badgeBg={badgeBg}
                isCompact={item.isCompact}
                compactText={item.compactText}
                compactWidth={item.compactWidth}
                compactHeight={item.compactHeight}
                isSelected={isSelected('link', link.id)}
                isUnmonitored={isUnmonitored}
                isDark={isCanvasElementsDark}
                medium={link.medium}
                zoom={zoom}
                visible={!hideLinkBadges}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.shiftKey || e.altKey) {
                    e.preventDefault();
                    handleDeleteLink(link.id);
                    return;
                  }
                  handleSelectObject('link', link.id, e);
                }}
                onDoubleClick={(e) => handleLinkDoubleClick(link, e)}
              />
            );
          })}

          {/* WAYPOINTS OVERLAYER LAYER (z-30 above nodes z-20 for clear click/drag/double-click) */}
          {isEditable && !isLocked && (
            <svg className="absolute inset-0 w-full h-full pointer-events-none z-30 overflow-visible" style={{ overflow: 'visible' }}>
              {map.links.map((link) => {
                const waypoints = link.waypoints || [];
                if (waypoints.length === 0) return null;

                return waypoints.map((wp, idx) => {
                  const isSourceWaypoint =
                    connectingFromWaypoint?.linkId === link.id &&
                    connectingFromWaypoint?.index === idx;

                  const isConnecting = !!(connectingFromNodeId || connectingFromWaypoint);

                  const isDraggingThisWp = draggedWaypoint?.linkId === link.id && draggedWaypoint?.index === idx;
                  const wpPos = isDraggingThisWp ? dragPos : wp;

                  const handleConnectToThisWaypoint = (e: React.SyntheticEvent) => {
                    e.stopPropagation();
                    e.preventDefault();

                    if (connectingFromWaypoint) {
                      if (connectingFromWaypoint.linkId === link.id && connectingFromWaypoint.index === idx) return;
                      const newLink: MapLink = {
                        id: `link_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                        mapId: map.id,
                        fromNodeId: '',
                        toNodeId: '',
                        fromWaypoint: { linkId: connectingFromWaypoint.linkId, index: connectingFromWaypoint.index },
                        toWaypoint: { linkId: link.id, index: idx },
                        speed: '100M',
                        lacpCount: 1,
                        medium: 'twisted_pair',
                        customColor: '#000000'
                      };
                      pushUndoState();
                      const currentMap = mapRef.current;
                      const updatedMap = { ...currentMap, links: [...currentMap.links, newLink] };
                      setConnectingFromWaypoint(null);
                      persistMapToServer(updatedMap);
                      return;
                    }

                    if (connectingFromNodeId) {
                      const currentMap = mapRef.current;
                      const fromN = currentMap.nodes.find(n => n.id === connectingFromNodeId);
                      const isPower = fromN?.type === 'ups';
                      const newLink: MapLink = {
                        id: `link_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                        mapId: currentMap.id,
                        fromNodeId: connectingFromNodeId,
                        toNodeId: '',
                        toWaypoint: { linkId: link.id, index: idx },
                        speed: '100M',
                        lacpCount: 1,
                        medium: isPower ? 'power' : 'twisted_pair',
                        customColor: '#000000'
                      };
                      pushUndoState();
                      const updatedMap = { ...currentMap, links: [...currentMap.links, newLink] };
                      setConnectingFromNodeId(null);
                      persistMapToServer(updatedMap);
                      return;
                    }
                  };

                  return (
                    <g
                      key={`wp-overlay-${link.id}-${idx}`}
                      className="cursor-pointer pointer-events-auto"
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        if (isConnecting) return;
                        handleWaypointMouseDown(e, link.id, idx);
                      }}
                      onMouseUp={(e) => {
                        if (isConnecting && !isSourceWaypoint) {
                          handleConnectToThisWaypoint(e);
                        }
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();

                        const startPos = mouseDownPosRef.current;
                        const wasDragged = startPos ? Math.hypot(e.clientX - startPos.x, e.clientY - startPos.y) > 5 : false;
                        if (wasDragged) {
                          return;
                        }

                        if (isConnecting && !isSourceWaypoint) {
                          handleConnectToThisWaypoint(e);
                          return;
                        }

                        if (e.shiftKey || e.altKey) {
                          removeWaypoint(link.id, idx);
                          return;
                        }

                        if (!connectingFromWaypoint && !connectingFromNodeId) {
                          setConnectingFromWaypoint({ linkId: link.id, index: idx, x: wpPos.x, y: wpPos.y });
                        }
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        setConnectingFromNodeId(null);
                        setConnectingFromWaypoint({ linkId: link.id, index: idx, x: wpPos.x, y: wpPos.y });
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setConnectingFromNodeId(null);
                        setConnectingFromWaypoint(null);
                      }}
                      title={
                        isSourceWaypoint
                          ? "Джерело з'єднання (клацніть ПКМ для скасування)"
                          : isConnecting
                            ? "Клацніть або відпустіть мишку для створення лінку з цією точкою"
                            : "Клацніть для створення лінку від цієї точки; перетягніть для зміни форми"
                      }
                    >
                      {/* Outer glowing pulsing ring when connecting */}
                      {isConnecting && !isSourceWaypoint && (
                        <circle
                          cx={wpPos.x}
                          cy={wpPos.y}
                          r="16"
                          fill="#00b44a"
                          fillOpacity="0.25"
                          stroke="#00b44a"
                          strokeWidth="2"
                          className="animate-pulse"
                        />
                      )}
                      <circle
                        cx={wpPos.x}
                        cy={wpPos.y}
                        r={isSourceWaypoint ? "10" : isConnecting ? "9" : "7"}
                        fill={isSourceWaypoint ? '#f59e0b' : isConnecting ? '#00b44a' : '#6366f1'}
                        stroke="#ffffff"
                        strokeWidth="2.5"
                        className={
                          isSourceWaypoint
                            ? "animate-pulse"
                            : isConnecting
                              ? "animate-pulse"
                              : "hover:scale-125 transition-transform"
                        }
                        style={{ transformOrigin: `${wpPos.x}px ${wpPos.y}px` }}
                      />
                    </g>
                  );
                });
              })}
            </svg>
          )}

          {/* SMART ALIGNMENT GUIDES & EQUAL-SPACING OVERLAY */}
          {isEditable && !isLocked && activeSmartGuides && (
            <svg className="absolute inset-0 w-full h-full pointer-events-none z-40 overflow-visible" style={{ overflow: 'visible' }}>
              {activeSmartGuides.guides.map((guide, idx) => {
                const strokeColor = guide.kind === 'center' ? '#06b6d4' : '#ec4899';
                const strokeW = 1 / Math.max(0.1, zoom);
                const dashArr = guide.kind === 'center' ? `${5 / Math.max(0.1, zoom)} ${4 / Math.max(0.1, zoom)}` : undefined;
                return guide.orientation === 'vertical' ? (
                  <line
                    key={`guide-v-${idx}`}
                    x1={guide.position}
                    y1={0}
                    x2={guide.position}
                    y2={cHeight}
                    stroke={strokeColor}
                    strokeWidth={strokeW}
                    strokeDasharray={dashArr}
                    opacity={0.9}
                  />
                ) : (
                  <line
                    key={`guide-h-${idx}`}
                    x1={0}
                    y1={guide.position}
                    x2={cWidth}
                    y2={guide.position}
                    stroke={strokeColor}
                    strokeWidth={strokeW}
                    strokeDasharray={dashArr}
                    opacity={0.9}
                  />
                );
              })}

              {activeSmartGuides.spacingTicks.map((tick, idx) => {
                const strokeW = 1 / Math.max(0.1, zoom);
                const capHalf = 4 / Math.max(0.1, zoom);
                return tick.orientation === 'horizontal' ? (
                  <g key={`tick-h-${idx}`} opacity={0.85}>
                    <line
                      x1={tick.start}
                      y1={tick.crossPos}
                      x2={tick.end}
                      y2={tick.crossPos}
                      stroke="#ec4899"
                      strokeWidth={strokeW}
                    />
                    <line
                      x1={tick.start}
                      y1={tick.crossPos - capHalf}
                      x2={tick.start}
                      y2={tick.crossPos + capHalf}
                      stroke="#ec4899"
                      strokeWidth={strokeW}
                    />
                    <line
                      x1={tick.end}
                      y1={tick.crossPos - capHalf}
                      x2={tick.end}
                      y2={tick.crossPos + capHalf}
                      stroke="#ec4899"
                      strokeWidth={strokeW}
                    />
                  </g>
                ) : (
                  <g key={`tick-v-${idx}`} opacity={0.85}>
                    <line
                      x1={tick.crossPos}
                      y1={tick.start}
                      x2={tick.crossPos}
                      y2={tick.end}
                      stroke="#ec4899"
                      strokeWidth={strokeW}
                    />
                    <line
                      x1={tick.crossPos - capHalf}
                      y1={tick.start}
                      x2={tick.crossPos + capHalf}
                      y2={tick.start}
                      stroke="#ec4899"
                      strokeWidth={strokeW}
                    />
                    <line
                      x1={tick.crossPos - capHalf}
                      y1={tick.end}
                      x2={tick.crossPos + capHalf}
                      y2={tick.end}
                      stroke="#ec4899"
                      strokeWidth={strokeW}
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Marquee Box Selection Overlay */}
          {isBoxSelecting && (
            <div
              className="absolute border-2 border-indigo-400 bg-indigo-500/20 pointer-events-none z-50 rounded-sm shadow-sm"
              style={{
                left: `${Math.min(boxStartPos.x, boxCurrentPos.x)}px`,
                top: `${Math.min(boxStartPos.y, boxCurrentPos.y)}px`,
                width: `${Math.abs(boxCurrentPos.x - boxStartPos.x)}px`,
                height: `${Math.abs(boxCurrentPos.y - boxStartPos.y)}px`
              }}
            />
          )}
        </div>

        {/* Floating Selection Hint Badge */}
        {isEditable && !isNarrowMobile && (
          isHintCollapsed ? (
            <button
              onClick={() => {
                setIsHintCollapsed(false);
                localStorage.setItem('nettopo_map_hide_selection_hint', 'false');
                updatePreferences(undefined, undefined, false);
              }}
              title={t.selectionHint}
              className={`absolute bottom-3 left-3 bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 p-2.5 rounded-full text-indigo-600 dark:text-indigo-400 pointer-events-auto z-30 shadow-lg cursor-pointer transition-all hover:scale-105 active:scale-95 ${isBlinking ? 'ring-4 ring-indigo-500 shadow-[0_0_25px_rgba(99,102,241,1)] animate-ping' : ''
                }`}
            >
              <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </button>
          ) : (
            <div className="absolute bottom-3 left-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-800 dark:text-slate-200 pointer-events-auto z-30 flex items-start gap-2.5 shadow-lg max-w-sm sm:max-w-2xl select-none">
              <span className="p-1 -ml-0.5 -mt-0.5 rounded-lg text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center shrink-0">
                <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </span>
              <div className="flex flex-col gap-1 text-[11px] leading-snug text-slate-700 dark:text-slate-300 min-w-0">
                <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20 text-[10px] font-semibold shrink-0">
                    Drag &amp; Drop
                  </span>
                  <span>{t.dragDropDevicesHint || 'Drag & drop devices directly from the Devices tab onto the map'}</span>
                </div>
                <div className="hidden md:flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] font-normal text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800/80">
                  <span className="inline-flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px] text-slate-700 dark:text-slate-200">Ctrl</kbd>
                    <span>+</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px] text-slate-700 dark:text-slate-200">Click</kbd>
                    <span>{t.multiSelectHint || 'Multi-select'}</span>
                  </span>
                  <span className="h-3 w-px bg-slate-200 dark:bg-slate-700" />
                  <span className="inline-flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px] text-slate-700 dark:text-slate-200">F</kbd>
                    <span>{t.fitContent || 'Fit to view'}</span>
                  </span>
                  <span className="h-3 w-px bg-slate-200 dark:bg-slate-700" />
                  <span className="inline-flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px] text-slate-700 dark:text-slate-200">Shift</kbd>
                    <span>+</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px] text-slate-700 dark:text-slate-200">F</kbd>
                    <span>{t.searchOnMap ? t.searchOnMap.replace(/\.\.\.$/, '') : (t.search || 'Search on map')}</span>
                  </span>
                  <span className="h-3 w-px bg-slate-200 dark:bg-slate-700" />
                  <span className="inline-flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px] text-slate-700 dark:text-slate-200">Shift</kbd>
                    <span>+</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[10px] text-slate-700 dark:text-slate-200">+/-</kbd>
                    <span>{t.zoomHint || 'Zoom'}</span>
                  </span>
                </div>
                <div className="text-[10px] leading-snug text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800/80">
                  {t.userMenuSettingsHint || 'Some view settings (overlap highlight, auto-fit) can be changed in the menu by clicking your name in the top-right corner.'}
                </div>
              </div>
              <button
                onClick={() => {
                  setIsHintCollapsed(true);
                  localStorage.setItem('nettopo_map_hide_selection_hint', 'true');
                  updatePreferences(undefined, undefined, true);
                }}
                className="p-1 -mr-1 -mt-0.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-all cursor-pointer inline-flex items-center justify-center shrink-0"
                title={language === 'UA' ? 'Згорнути підказку' : language === 'RU' ? 'Свернуть подсказку' : 'Collapse hint'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )
        )}
      </div>

      {/* Modals */}
      <LinkModal
        isOpen={isLinkModalOpen}
        onClose={() => setIsLinkModalOpen(false)}
        nodes={map.nodes}
        linkToEdit={linkToEdit}
        onSave={handleSaveLink}
        onDelete={handleDeleteLink}
      />

      <NoteModal
        isOpen={isNoteModalOpen}
        onClose={() => setIsNoteModalOpen(false)}
        noteToEdit={noteToEdit}
        onSave={handleSaveNote}
        onDelete={() => {
          if (noteToEdit) {
            handleDeleteNote(noteToEdit.id);
          }
        }}
      />

      <NoteViewerModal
        isOpen={Boolean(viewerNoteId && map.notes.some((n) => n.id === viewerNoteId))}
        note={viewerNoteId ? (map.notes.find((n) => n.id === viewerNoteId) || null) : null}
        canEdit={isEditable}
        onClose={() => setViewerNoteId(null)}
        onSaveText={handleSaveNoteText}
      />

      <ZoneModal
        isOpen={isZoneModalOpen}
        onClose={() => {
          setIsZoneModalOpen(false);
          setZoneToEdit(null);
        }}
        zoneToEdit={zoneToEdit}
        onSave={(zoneData) => {
          if (!zoneToEdit) return;
          pushUndoState();
          const currentMap = mapRef.current;
          const updatedZones = (currentMap.zones || []).map((z) =>
            z.id === zoneToEdit.id
              ? { ...z, ...zoneData }
              : z
          );
          persistMapToServer({ ...currentMap, zones: updatedZones }, { zones: updatedZones });
        }}
        onDelete={() => {
          if (!zoneToEdit) return;
          pushUndoState();
          const currentMap = mapRef.current;
          const updatedZones = (currentMap.zones || []).filter((z) => z.id !== zoneToEdit.id);
          persistMapToServer({ ...currentMap, zones: updatedZones }, { zones: updatedZones });
        }}
      />

      <NodeEditModal
        isOpen={isNodeEditModalOpen}
        onClose={() => setIsNodeEditModalOpen(false)}
        node={nodeToEdit}
        onSave={handleSaveNodeEdit}
        onDelete={handleDeleteNode}
      />

      <SmartNodePopover
        nodeId={selectedObjectKeys.length <= 1 ? activeNodePopoverId : null}
        canvasRef={canvasRef}
        zoom={zoom}
        pan={pan}
        onClose={() => setActiveNodePopoverId(null)}
      >
        {activePopoverContent}
      </SmartNodePopover>

      <UpsModal
        isOpen={isUpsModalOpen}
        onClose={() => {
          setIsUpsModalOpen(false);
          setUpsToEdit(null);
        }}
        upsToEdit={upsToEdit}
        onSave={(upsData) => {
          pushUndoState();
          let updatedNodes: MapNode[];
          if (upsToEdit) {
            updatedNodes = map.nodes.map((n) =>
              n.id === upsToEdit.id
                ? {
                  ...n,
                  label: upsData.label,
                  upsType: upsData.upsType,
                  upsVoltage: upsData.upsVoltage,
                  upsCapacityValue: upsData.upsCapacityValue,
                  upsCapacityUnit: upsData.upsCapacityUnit,
                  upsCapacityAh: upsData.upsCapacityAh,
                  upsCapacityWh: upsData.upsCapacityWh,
                  upsHasInverter: upsData.upsHasInverter,
                  upsInverterInputVoltage: upsData.upsInverterInputVoltage,
                  upsHasCharger: upsData.upsHasCharger,
                  upsChargerValue: upsData.upsChargerValue,
                  upsChargerUnit: upsData.upsChargerUnit,
                  notes: upsData.notes,
                  type: 'ups',
                  shape: 'rectangle',
                  icon: 'ups',
                  disablePing: true,
                }
                : n
            );
          } else {
            const cWidthNum = parseInt(cWidth, 10) || 3200;
            const cHeightNum = parseInt(cHeight, 10) || 2400;
            const rect = canvasRef.current?.getBoundingClientRect();
            const viewW = rect ? rect.width : 1200;
            const viewH = rect ? rect.height : 800;
            const viewCenterX = (viewW / 2) / zoom - pan.x;
            const viewCenterY = (viewH / 2) / zoom - pan.y;
            const offsetIndex = map.nodes.length % 6;
            const rawX = Math.round(viewCenterX + (offsetIndex - 2.5) * 35 - 60);
            const rawY = Math.round(viewCenterY + (offsetIndex - 2.5) * 30 - 25);
            const clampedX = Math.max(10, Math.min(cWidthNum - 120, rawX));
            const clampedY = Math.max(10, Math.min(cHeightNum - 50, rawY));

            const newUpsNode: MapNode = {
              id: `node_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              mapId: map.id,
              label: upsData.label,
              x: clampedX,
              y: clampedY,
              shape: 'rectangle',
              type: 'ups',
              icon: 'ups',
              disablePing: true,
              upsType: upsData.upsType,
              upsVoltage: upsData.upsVoltage,
              upsCapacityValue: upsData.upsCapacityValue,
              upsCapacityUnit: upsData.upsCapacityUnit,
              upsCapacityAh: upsData.upsCapacityAh,
              upsCapacityWh: upsData.upsCapacityWh,
              upsHasInverter: upsData.upsHasInverter,
              upsInverterInputVoltage: upsData.upsInverterInputVoltage,
              upsHasCharger: upsData.upsHasCharger,
              upsChargerValue: upsData.upsChargerValue,
              upsChargerUnit: upsData.upsChargerUnit,
              notes: upsData.notes,
            };
            updatedNodes = [...map.nodes, newUpsNode];
          }
          const updatedMap = { ...mapRef.current, nodes: updatedNodes };
          persistMapToServer(updatedMap);
        }}
        onDelete={handleDeleteNode}
      />

      <PonOpticModal
        isOpen={isPonOpticModalOpen}
        onClose={() => {
          setIsPonOpticModalOpen(false);
          setPonOpticToEdit(null);
        }}
        nodeToEdit={ponOpticToEdit}
        onSaveNode={(ponData) => {
          pushUndoState();
          const currentMap = mapRef.current;
          let updatedNodes: MapNode[];
          if (ponOpticToEdit) {
            updatedNodes = currentMap.nodes.map((n) =>
              n.id === ponOpticToEdit.id
                ? {
                  ...n,
                  label: ponData.label,
                  ponElementType: ponData.ponElementType,
                  ponSplitRatio: ponData.ponSplitRatio,
                  ponInSide: ponData.ponInSide,
                  ponOutSide: ponData.ponOutSide,
                  notes: ponData.notes,
                  type: 'gpon_optic',
                  shape: 'rectangle',
                  disablePing: true,
                }
                : n
            );
          } else {
            const cWidthNum = parseInt(cWidth, 10) || 3200;
            const cHeightNum = parseInt(cHeight, 10) || 2400;
            const rect = canvasRef.current?.getBoundingClientRect();
            const viewW = rect ? rect.width : 1200;
            const viewH = rect ? rect.height : 800;
            const viewCenterX = (viewW / 2) / zoomRef.current - panRef.current.x;
            const viewCenterY = (viewH / 2) / zoomRef.current - panRef.current.y;
            const offsetIndex = currentMap.nodes.length % 6;
            const rawX = Math.round(viewCenterX + (offsetIndex - 2.5) * 35 - 50);
            const rawY = Math.round(viewCenterY + (offsetIndex - 2.5) * 30 - 25);
            const clampedX = Math.max(10, Math.min(cWidthNum - 120, rawX));
            const clampedY = Math.max(10, Math.min(cHeightNum - 50, rawY));

            const newPonNode: MapNode = {
              id: `node_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              mapId: currentMap.id,
              label: ponData.label,
              x: clampedX,
              y: clampedY,
              shape: 'rectangle',
              type: 'gpon_optic',
              disablePing: true,
              ponElementType: ponData.ponElementType,
              ponSplitRatio: ponData.ponSplitRatio,
              ponInSide: ponData.ponInSide,
              ponOutSide: ponData.ponOutSide,
              notes: ponData.notes,
            };
            updatedNodes = [...currentMap.nodes, newPonNode];
          }
          const updatedMap = { ...currentMap, nodes: updatedNodes };
          persistMapToServer(updatedMap);
        }}
        onDeleteNode={handleDeleteNode}
      />

      <CustomerModal
        isOpen={isCustomerModalOpen}
        onClose={() => {
          setIsCustomerModalOpen(false);
          setCustomerToEdit(null);
        }}
        customerToEdit={customerToEdit}
        onSaved={async () => {
          await refreshData();
        }}
      />

      <BackgroundModal
        isOpen={isBgModalOpen}
        onClose={() => setIsBgModalOpen(false)}
        map={map}
        onSave={handleSaveBg}
      />

      <DownloadMapModal
        isOpen={isDownloadModalOpen}
        onClose={() => setIsDownloadModalOpen(false)}
        map={map}
        canvasRef={canvasRef}
        scalableLayerRef={scalableLayerRef}
        cWidth={cWidth}
        cHeight={cHeight}
        effectiveBgColor={effectiveBgColor}
        zoom={zoom}
        pan={pan}
      />

      {/* Add UPS from Catalog Modal Window */}
      {isAddUpsModalOpen && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-[300] flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-2xl p-3.5 sm:p-5 w-full max-w-lg max-h-[92dvh] overflow-hidden flex flex-col my-auto shrink-0 text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <BatteryCharging className="w-5 h-5 text-amber-500 shrink-0" />
                <h3 className="font-bold text-base truncate">{t.addUpsToMap || 'Add UPS to Map'}</h3>
              </div>
              <button
                onClick={() => setIsAddUpsModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative my-3">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={addUpsSearch}
                onChange={(e) => setAddUpsSearch(e.target.value)}
                placeholder={t.searchUpsModels || 'Search UPS models by name or type...'}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-4 py-2 text-sm text-slate-900 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-amber-500"
                autoFocus
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-1 custom-scrollbar">
              {(() => {
                const q = addUpsSearch.trim().toLowerCase();
                const upsCatalog = devices.filter(
                  (d) =>
                    d.type === 'ups' &&
                    (!q ||
                      d.name.toLowerCase().includes(q) ||
                      (d.upsType || '').toLowerCase().includes(q) ||
                      (d.upsVoltage || '').toLowerCase().includes(q))
                );
                if (upsCatalog.length === 0) {
                  return (
                    <div className="text-center py-10 px-4 text-sm text-slate-500 dark:text-slate-400">
                      {q
                        ? `${t.nothingFoundForQuery || 'Нічого не знайдено за запитом'} "${addUpsSearch}"`
                        : (t.noUpsInCatalog || 'No UPS models in catalog yet. Create one in the left Devices sidebar.')}
                    </div>
                  );
                }
                return upsCatalog.map((dev) => {
                  const subtitle = formatUpsSubtitle(dev.upsType, dev.upsVoltage, dev.upsCapacityAh, dev.upsCapacityWh);
                  return (
                    <div
                      key={dev.id}
                      className="p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800/90 rounded-xl text-xs text-slate-800 dark:text-slate-200 flex items-center justify-between group transition-colors border border-transparent hover:border-amber-500/30"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        <BatteryCharging className="w-4 h-4 text-amber-500 shrink-0" />
                        <div className="flex flex-col min-w-0">
                          <span className="truncate font-semibold text-sm">{dev.name}</span>
                          <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400 truncate">
                            {subtitle || 'UPS'}
                            {dev.upsHasInverter ? ` • +Inverter ${dev.upsInverterInputVoltage || '12'}V→220V` : ''}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => handleAddDeviceNode(dev)}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-semibold rounded-lg text-xs shadow-xs transition-all shrink-0 cursor-pointer"
                      >
                        {t.add || 'Додати'}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Add GPON / Passive Optic from Catalog Modal Window */}
      {isAddPonOpticModalOpen && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-[300] flex items-center justify-center p-2 sm:p-4 overflow-y-auto select-text">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-2xl p-3.5 sm:p-5 w-full max-w-lg max-h-[92dvh] overflow-hidden flex flex-col my-auto shrink-0 text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <GitBranch className="w-5 h-5 text-sky-500 shrink-0" />
                <h3 className="font-bold text-base truncate">{t.addGponOpticToMap || 'Add GPON / Passive Optic to Map'}</h3>
              </div>
              <button
                onClick={() => setIsAddPonOpticModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative my-3">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={addPonOpticSearch}
                onChange={(e) => setAddPonOpticSearch(e.target.value)}
                placeholder={t.searchGponOpticModels || 'Search by name, type, or split ratio...'}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-4 py-2 text-sm text-slate-900 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-sky-500"
                autoFocus
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-1 custom-scrollbar">
              {(() => {
                const q = addPonOpticSearch.trim().toLowerCase();
                const ponCatalog = devices.filter(
                  (d) =>
                    (d.type === 'gpon_optic' || categorizeDevice(d, globalSettings) === 'gpon_optic') &&
                    (!q ||
                      d.name.toLowerCase().includes(q) ||
                      (d.ponElementType || '').toLowerCase().includes(q) ||
                      (d.ponSplitRatio || '').toLowerCase().includes(q) ||
                      (d.notes || '').toLowerCase().includes(q))
                );
                if (ponCatalog.length === 0) {
                  return (
                    <div className="text-center py-10 px-4 text-sm text-slate-500 dark:text-slate-400">
                      {q
                        ? `${t.nothingFoundForQuery || 'Нічого не знайдено за запитом'} "${addPonOpticSearch}"`
                        : (t.noGponOpticInCatalog || 'No GPON / Passive Optic items in catalog yet. Create one in the left Devices sidebar.')}
                    </div>
                  );
                }
                return ponCatalog.map((dev) => {
                  const elTypeLabel = dev.ponElementType === 'pon_box' ? 'PON-BOX' : dev.ponElementType === 'fob' ? 'FOB' : 'Splitter';
                  const ratioLabel = dev.ponSplitRatio && dev.ponSplitRatio !== 'none' ? ` ${dev.ponSplitRatio}` : '';
                  return (
                    <div
                      key={dev.id}
                      className="p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800/90 rounded-xl text-xs text-slate-800 dark:text-slate-200 flex items-center justify-between group transition-colors border border-transparent hover:border-sky-500/30"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        <GitBranch className="w-4 h-4 text-sky-500 shrink-0" />
                        <div className="flex flex-col min-w-0">
                          <span className="truncate font-semibold text-sm">{dev.name}</span>
                          <span className="text-[11px] font-mono text-sky-600 dark:text-sky-400 truncate">
                            {elTypeLabel}{ratioLabel} • IN: {(dev.ponInSide || 'left').toUpperCase()} → OUT: {(dev.ponOutSide || 'right').toUpperCase()}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          handleAddDeviceNode(dev);
                          setIsAddPonOpticModalOpen(false);
                        }}
                        className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white font-semibold rounded-lg text-xs shadow-xs transition-all shrink-0 cursor-pointer"
                      >
                        {t.add || 'Додати'}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Add Customer from Catalog Modal Window */}
      {isAddCustomerModalOpen && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-[300] flex items-center justify-center p-2 sm:p-4 overflow-y-auto select-text">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-2xl p-3.5 sm:p-5 w-full max-w-lg max-h-[92dvh] overflow-hidden flex flex-col my-auto shrink-0 text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <UserCheck className="w-5 h-5 text-teal-500 shrink-0" />
                <h3 className="font-bold text-base truncate">{t.addCustomerToMap || 'Add Customer to Map'}</h3>
              </div>
              <button
                onClick={() => setIsAddCustomerModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative my-3">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={addCustomerSearch}
                onChange={(e) => setAddCustomerSearch(e.target.value)}
                placeholder={t.searchCustomersCatalog || 'Search customers by name, IP, or contract...'}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-4 py-2 text-sm text-slate-900 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-teal-500"
                autoFocus
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-1 custom-scrollbar">
              {(() => {
                const q = addCustomerSearch.trim().toLowerCase();
                const customerCatalog = devices.filter(
                  (d) =>
                    (categorizeDevice(d, globalSettings) === 'customers' || d.type === 'client') &&
                    (!q ||
                      d.name.toLowerCase().includes(q) ||
                      (d.shortName || '').toLowerCase().includes(q) ||
                      (d.ip || '').toLowerCase().includes(q) ||
                      (d.contract || '').toLowerCase().includes(q) ||
                      (d.phone || '').toLowerCase().includes(q))
                );
                if (customerCatalog.length === 0) {
                  return (
                    <div className="text-center py-10 px-4 text-sm text-slate-500 dark:text-slate-400">
                      {q
                        ? `${t.nothingFoundForQuery || 'Нічого не знайдено за запитом'} "${addCustomerSearch}"`
                        : (t.noCustomersInCatalog || 'No customers in catalog yet. Create one in the left Devices sidebar.')}
                    </div>
                  );
                }
                const orderIdx = (sub: ReturnType<typeof categorizeCustomerSubcategory>) => {
                  const idx = CUSTOMER_SUBCATEGORY_ORDER.indexOf(sub);
                  return idx === -1 ? 99 : idx;
                };
                const sortedCustomers = [...customerCatalog].sort((a, b) => {
                  const diff = orderIdx(categorizeCustomerSubcategory(a)) - orderIdx(categorizeCustomerSubcategory(b));
                  return diff !== 0 ? diff : a.name.localeCompare(b.name);
                });
                return sortedCustomers.map((dev) => {
                  const subKey = categorizeCustomerSubcategory(dev);
                  const subLabel = getCustomerSubcategoryLabel(subKey, language);
                  return (
                    <div
                      key={dev.id}
                      className="p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800/90 rounded-xl text-xs text-slate-800 dark:text-slate-200 flex items-center justify-between group transition-colors border border-transparent hover:border-teal-500/30"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        <UserCheck className="w-4 h-4 text-teal-500 shrink-0" />
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="truncate font-semibold text-sm">{dev.name}</span>
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 shrink-0">
                              {subLabel}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {dev.ip ? dev.ip : (t.noIp || 'Без IP')}
                            {dev.contract ? ` • ${dev.contract}` : ''}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          handleAddDeviceNode(dev);
                          setIsAddCustomerModalOpen(false);
                        }}
                        className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white font-semibold rounded-lg text-xs shadow-xs transition-all shrink-0 cursor-pointer"
                      >
                        {t.add || 'Додати'}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Add Device Modal Window */}
      {isAddDeviceModalOpen && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-[300] flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-2xl p-3.5 sm:p-5 w-full max-w-lg max-h-[92dvh] overflow-hidden flex flex-col my-auto shrink-0 text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Plus className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h3 className="font-bold text-base truncate">{t.addDeviceToMap || 'Додати пристрій на карту'}</h3>
              </div>
              <button
                onClick={() => setIsAddDeviceModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative my-3">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={addDeviceSearch}
                onChange={(e) => setAddDeviceSearch(e.target.value)}
                placeholder={t.searchByNameOrIp || 'Пошук за назвою або IP...'}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-4 py-2 text-sm text-slate-900 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                autoFocus
              />
            </div>

            {(() => {
              const trimmedQuery = addDeviceSearch.trim().toLowerCase();
              const isSearchReady = trimmedQuery.length >= 2;
              const seenUnplaced = new Set<string>();
              const matchingUnplaced: Device[] = [];
              if (isSearchReady) {
                for (const { devices: list } of categoryGroups) {
                  for (const d of list) {
                    if (
                      (d.name.toLowerCase().includes(trimmedQuery) || (d.ip && d.ip.toLowerCase().includes(trimmedQuery))) &&
                      !placedDeviceIds.has(d.id) &&
                      !seenUnplaced.has(d.id)
                    ) {
                      seenUnplaced.add(d.id);
                      matchingUnplaced.push(d);
                    }
                  }
                }
              }
              const selectedDevices = devices.filter(d => selectedAddDeviceIds.has(d.id) && !placedDeviceIds.has(d.id));
              const showToolbar = selectedDevices.length > 0 || isSearchReady;

              if (!showToolbar) return null;

              return (
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 px-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {selectedDevices.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleAddDeviceNodes(selectedDevices)}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-lg text-xs shadow-xs transition-all cursor-pointer"
                      >
                        {(t.addSelectedDevices || 'Add Selected ({count})').replace('{count}', String(selectedDevices.length))}
                      </button>
                    )}
                    {isSearchReady && matchingUnplaced.length >= 1 && matchingUnplaced.length <= MAX_BATCH_ADD && (
                      <button
                        type="button"
                        onClick={() => handleAddDeviceNodes(matchingUnplaced)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg text-xs shadow-xs transition-all cursor-pointer"
                      >
                        {(t.addAllFilteredDevices || 'Add All Filtered ({count})').replace('{count}', String(matchingUnplaced.length))}
                      </button>
                    )}
                    {isSearchReady && matchingUnplaced.length > MAX_BATCH_ADD && (
                      <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                        {t.narrowSearchForBatchHint || 'Narrow search to ≤ 50 devices for batch add'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-1 custom-scrollbar">
              {addDeviceSearch && categoryGroups.every(({ devices: list }) =>
                list.filter(d =>
                  d.name.toLowerCase().includes(addDeviceSearch.toLowerCase()) ||
                  (d.ip && d.ip.toLowerCase().includes(addDeviceSearch.toLowerCase()))
                ).length === 0
              ) ? (
                <div className="text-center py-10 text-sm text-slate-500 dark:text-slate-400">
                  {t.nothingFoundForQuery || 'Нічого не знайдено за запитом'} "{addDeviceSearch}"
                </div>
              ) : (
                categoryGroups.map(({ key, label, devices: list }) => {
                  const q = addDeviceSearch.trim().toLowerCase();
                  const filtered = list.filter(d =>
                    d.name.toLowerCase().includes(q) ||
                    (d.ip && d.ip.toLowerCase().includes(q))
                  );

                  if (addDeviceSearch && filtered.length === 0) return null;
                  const isExpanded = expandedCategories[key] ?? true;
                  const catUnplaced = filtered.filter(d => !placedDeviceIds.has(d.id));
                  const canAddAllCat = q.length >= 2 && catUnplaced.length >= 1 && catUnplaced.length <= MAX_BATCH_ADD;

                  return (
                    <div key={key} className="space-y-1">
                      <div
                        onClick={() => setExpandedCategories(p => ({ ...p, [key]: !p[key] }))}
                        className="flex items-center justify-between px-3 py-2 bg-slate-100 dark:bg-slate-800/80 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors gap-2"
                      >
                        <div className="flex items-center gap-2 truncate">
                          {isExpanded ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                          <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span className="truncate">{label}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {canAddAllCat && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAddDeviceNodes(catUnplaced);
                              }}
                              className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md text-[10px] font-semibold transition-colors cursor-pointer"
                            >
                              {(t.addAllCategoryDevices || 'Add All ({count})').replace('{count}', String(catUnplaced.length))}
                            </button>
                          )}
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 font-semibold">
                            {filtered.length}
                          </span>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="pl-3 space-y-1">
                          {filtered.map((dev) => {
                            const isOnMap = placedDeviceIds.has(dev.id);
                            const isChecked = selectedAddDeviceIds.has(dev.id);
                            const checkboxDisabled = isOnMap || (!isChecked && selectedAddDeviceIds.size >= MAX_BATCH_ADD);
                            return (
                              <div
                                key={dev.id}
                                className="p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800/90 rounded-xl text-xs text-slate-800 dark:text-slate-200 flex items-center justify-between group transition-colors border border-transparent hover:border-slate-200 dark:hover:border-slate-700/60 gap-2"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={checkboxDisabled}
                                    onChange={() => {
                                      setSelectedAddDeviceIds(prev => {
                                        const next = new Set(prev);
                                        if (next.has(dev.id)) {
                                          next.delete(dev.id);
                                        } else if (next.size < MAX_BATCH_ADD) {
                                          next.add(dev.id);
                                        }
                                        return next;
                                      });
                                    }}
                                    className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 disabled:opacity-40 cursor-pointer shrink-0"
                                  />
                                  <div className="flex flex-col min-w-0 pr-2">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="truncate font-semibold text-sm">{dev.name}</span>
                                      {isOnMap && (
                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                                          {t.onMapBadge || 'On map'}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{dev.ip || (t.noIp || 'Без IP')}</span>
                                  </div>
                                </div>
                                <button
                                  onClick={() => handleAddDeviceNode(dev)}
                                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-lg text-xs shadow-xs transition-all shrink-0 cursor-pointer"
                                >
                                  {t.add || 'Додати'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
