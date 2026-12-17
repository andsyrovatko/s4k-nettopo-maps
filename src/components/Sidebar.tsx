import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { getTranslation, translateApiError } from '../i18n';
import { useIsMobile } from '../utils/useIsMobile';
import { NetworkMap, Group, Device, LogEntry, LogType, User, MapCategory, EquipmentType } from '../types';
import { MapModal } from './modals/MapModal';
import { GroupModal } from './modals/GroupModal';
import { MapCategoryModal } from './modals/MapCategoryModal';
import { DeviceModal } from './modals/DeviceModal';
import { CustomerModal } from './modals/CustomerModal';
import { PonOpticModal } from './modals/PonOpticModal';
import { UserModal } from './modals/UserModal';
import { IpManagementModal } from './modals/IpManagementModal';
import { ImageMapImportModal } from './modals/ImageMapImportModal';
import { ImportChoiceModal } from './modals/ImportChoiceModal';
import { groupDevicesByCategory, groupCustomerDevicesBySubcategory } from '../utils/categorization';
import { sortMapCategories } from '../utils/categorySort';
import { formatUpsSubtitle } from '../utils/nodeGeometry';
import {
  Map, Folder, Server, FileText, Users, Plus, ChevronRight, ChevronDown,
  Search, Trash2, Edit, CheckCircle2, XCircle, MinusCircle, Shield, Key, Layers, X, FolderPlus, Ban, EyeOff, Download, BatteryCharging, GripVertical, UserCheck, GitBranch, ArrowDownAZ, Clock
} from 'lucide-react';

interface SidebarProps {
  isOpen?: boolean;
  onCloseMobile?: () => void;
  onBatchAddDevices?: (devices: Device[]) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen = true, onCloseMobile, onBatchAddDevices }) => {
  const {
    language, maps, groups, mapCategories, devices, activeMap, setActiveMap,
    canCreateMap, canEditMap, canManageGroups, canCreateCategory, canManageUsers, canViewDevices, canEditDevices, canAddCustomers, user, token, refreshData, globalSettings, getCategoryAccess, getEffectiveCategoryAccess, canUserAccessMap
  } = useAuth();
  const t = getTranslation(language);
  const { isMobile, isLandscape } = useIsMobile();

  const [isEditModeEnabled, setIsEditModeEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !user?.id) return false;
    try {
      return localStorage.getItem(`nettopo_maps_edit_mode_${user.id}`) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncEditMode = () => {
      if (!user?.id) {
        setIsEditModeEnabled(false);
        return;
      }
      try {
        setIsEditModeEnabled(localStorage.getItem(`nettopo_maps_edit_mode_${user.id}`) === 'true');
      } catch {
        setIsEditModeEnabled(false);
      }
    };
    syncEditMode();
    const onEditModeChanged = (e: Event) => {
      const customEvt = e as CustomEvent<{ enabled?: boolean }>;
      if (typeof customEvt.detail?.enabled === 'boolean') {
        setIsEditModeEnabled(customEvt.detail.enabled);
      } else {
        syncEditMode();
      }
    };
    window.addEventListener('nettopo:edit-mode-changed', onEditModeChanged);
    window.addEventListener('storage', syncEditMode);
    return () => {
      window.removeEventListener('nettopo:edit-mode-changed', onEditModeChanged);
      window.removeEventListener('storage', syncEditMode);
    };
  }, [user?.id]);

  const placedDeviceIds = React.useMemo(
    () => new Set((activeMap?.nodes || []).map(n => n.deviceId).filter(Boolean) as string[]),
    [activeMap?.nodes]
  );

  const canBatchAddToMap = React.useMemo(() => {
    if (!activeMap || !user || !isEditModeEnabled) return false;
    const isGlobalMapAdmin = ['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(user.role);
    const canEditCurrentMap = isGlobalMapAdmin || Boolean(
      activeMap.categoryId &&
      activeMap.categoryId !== 'uncategorized' &&
      getEffectiveCategoryAccess(activeMap.categoryId) === 'RW'
    );
    return canEditCurrentMap && canEditMap(activeMap);
  }, [activeMap, user, isEditModeEnabled, getEffectiveCategoryAccess, canEditMap]);

  const [activeTab, setActiveTab] = useState<'maps' | 'devices' | 'logs' | 'groups' | 'users'>('maps');
  const [searchQuery, setSearchQuery] = useState('');
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [mapSortMode, setMapSortMode] = useState<'name' | 'createdAt'>('name');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({ grp_root: true });
  const [expandedMapCategories, setExpandedMapCategories] = useState<Record<string, boolean>>({});
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!user?.id) return;
    try {
      const savedSort = localStorage.getItem(`nettopo_maps_sort_mode_${user.id}`);
      if (savedSort === 'name' || savedSort === 'createdAt') {
        setMapSortMode(savedSort);
      } else {
        setMapSortMode('name');
      }
    } catch {
      setMapSortMode('name');
    }
    try {
      const savedTab = localStorage.getItem(`nettopo_maps_sidebar_tab_${user.id}`);
      if (savedTab === 'maps' || (savedTab === 'devices' && canViewDevices())) {
        setActiveTab(savedTab);
      }
    } catch {}
    try {
      const savedMaps = localStorage.getItem(`nettopo_maps_collapsed_categories_${user.id}`);
      if (savedMaps) {
        const parsed = JSON.parse(savedMaps);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setExpandedMapCategories(parsed);
        }
      } else {
        setExpandedMapCategories({});
      }
    } catch {
      setExpandedMapCategories({});
    }
    try {
      const savedDevices = localStorage.getItem(`nettopo_devices_collapsed_categories_${user.id}`);
      if (savedDevices) {
        const parsed = JSON.parse(savedDevices);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setExpandedCategories(parsed);
        }
      } else {
        setExpandedCategories({});
      }
    } catch {
      setExpandedCategories({});
    }
  }, [user?.id]);

  const handleSelectTab = (tab: 'maps' | 'devices' | 'logs' | 'groups' | 'users') => {
    setActiveTab(tab);
    if (user?.id && (tab === 'maps' || tab === 'devices')) {
      try {
        localStorage.setItem(`nettopo_maps_sidebar_tab_${user.id}`, tab);
      } catch {}
    }
  };

  const handleSelectMapSortMode = (mode: 'name' | 'createdAt') => {
    setMapSortMode(mode);
    if (user?.id) {
      try {
        localStorage.setItem(`nettopo_maps_sort_mode_${user.id}`, mode);
      } catch {}
    }
  };

  const sortMapsList = (list: NetworkMap[]): NetworkMap[] => {
    return [...list].sort((a, b) => {
      if (mapSortMode === 'createdAt') {
        const aTime = Date.parse(a.createdAt || '');
        const bTime = Date.parse(b.createdAt || '');
        const aValid = Number.isFinite(aTime);
        const bValid = Number.isFinite(bTime);
        if (aValid && bValid && aTime !== bTime) return aTime - bTime;
        if (aValid !== bValid) return aValid ? -1 : 1;
        return 0;
      }
      return (a.name || '').localeCompare(b.name || '', undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    });
  };

  // Modal controls
  const [isMapModalOpen, setIsMapModalOpen] = useState(false);
  const [mapToEdit, setMapToEdit] = useState<NetworkMap | null>(null);
  const [selectedCategoryIdForNewMap, setSelectedCategoryIdForNewMap] = useState<string | undefined>(undefined);

  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [groupToEdit, setGroupToEdit] = useState<Group | null>(null);

  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [categoryToEdit, setCategoryToEdit] = useState<MapCategory | null>(null);

  const [isImportChoiceModalOpen, setIsImportChoiceModalOpen] = useState(false);
  const [isImageImportModalOpen, setIsImageImportModalOpen] = useState(false);
  const [imageImportFile, setImageImportFile] = useState<File | null>(null);

  const [isDeviceModalOpen, setIsDeviceModalOpen] = useState(false);
  const [deviceToEdit, setDeviceToEdit] = useState<Device | null>(null);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [customerToEdit, setCustomerToEdit] = useState<Device | null>(null);
  const [deviceModalDefaultType, setDeviceModalDefaultType] = useState<EquipmentType>('switch');
  const [isPonOpticModalOpen, setIsPonOpticModalOpen] = useState(false);
  const [ponOpticToEdit, setPonOpticToEdit] = useState<Device | null>(null);
  const [draggedCategoryKey, setDraggedCategoryKey] = useState<string | null>(null);
  const [dragOverCategoryKey, setDragOverCategoryKey] = useState<string | null>(null);
  const [liveCategoryOrder, setLiveCategoryOrder] = useState<string[] | null>(null);
  const [isSidebarAddOpen, setIsSidebarAddOpen] = useState(false);
  const sidebarAddRef = useRef<HTMLDivElement | null>(null);
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  useEffect(() => {
    if (!isSidebarAddOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (sidebarAddRef.current && !sidebarAddRef.current.contains(e.target as Node)) {
        setIsSidebarAddOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isSidebarAddOpen]);

  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [isIpModalOpen, setIsIpModalOpen] = useState(false);
  const [userToEdit, setUserToEdit] = useState<User | null>(null);
  const [userList, setUserList] = useState<User[]>([]);

  // Dynamic resizable sidebar width state (persisted to localStorage, max 1/3 of window width)
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const maxAllowed = typeof window !== 'undefined' ? Math.floor(window.innerWidth / 3) : 450;
      const saved = localStorage.getItem('nettopo_sidebar_width');
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= 240) return Math.min(val, maxAllowed);
      }
      return Math.min(320, maxAllowed);
    } catch {}
    return 320;
  });
  const [isResizing, setIsResizing] = useState(false);

  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  };

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      // Requirement: Max 1/3 of the total window width
      const maxW = Math.floor(window.innerWidth / 3);
      const minW = Math.min(240, maxW);
      const newWidth = Math.max(minW, Math.min(maxW, e.clientX));
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      try {
        localStorage.setItem('nettopo_sidebar_width', String(sidebarWidth));
      } catch {}
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, sidebarWidth]);

  // Ensure sidebar width stays within 1/3 window width on window resize
  useEffect(() => {
    const handleWindowResize = () => {
      setSidebarWidth(prev => {
        const maxW = Math.floor(window.innerWidth / 3);
        return Math.min(prev, maxW);
      });
    };
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  // Logs state
  const [logType, setLogType] = useState<LogType>('action');
  const [logEntries, setLogEntries] = useState<LogEntry[]>([]);

  // Categorize devices
  const safeDevices = Array.isArray(devices) ? devices : [];
  const visibleDevices = user?.role === 'SUPER_ADMIN'
    ? safeDevices
    : safeDevices.filter(d => !d?.isHiddenFromOthers);
  const rawCategoryGroups = groupDevicesByCategory(visibleDevices, language, globalSettings);
  const categoryGroups = React.useMemo(() => {
    const safeRaw = Array.isArray(rawCategoryGroups) ? rawCategoryGroups : [];
    if (!Array.isArray(liveCategoryOrder) || liveCategoryOrder.length === 0) return safeRaw;
    const upsGroup = safeRaw.find(g => g.key === 'ups');
    const gponOpticGroup = safeRaw.find(g => g.key === 'gpon_optic');
    const otherGroup = safeRaw.find(g => g.key === 'other');
    const middleByKey: Record<string, (typeof safeRaw)[number]> = Object.create(null);
    for (const g of safeRaw) {
      if (g.key !== 'ups' && g.key !== 'gpon_optic' && g.key !== 'other') {
        middleByKey[g.key] = g;
      }
    }
    const orderedMiddle: typeof safeRaw = [];
    for (const k of liveCategoryOrder) {
      if (typeof k === 'string' && middleByKey[k]) {
        orderedMiddle.push(middleByKey[k]);
      }
    }
    for (const g of safeRaw) {
      if (g.key !== 'ups' && g.key !== 'gpon_optic' && g.key !== 'other' && !liveCategoryOrder.includes(g.key)) {
        orderedMiddle.push(g);
      }
    }
    return [
      ...(upsGroup ? [upsGroup] : []),
      ...(gponOpticGroup ? [gponOpticGroup] : []),
      ...orderedMiddle,
      ...(otherGroup ? [otherGroup] : []),
    ];
  }, [rawCategoryGroups, liveCategoryOrder]);

  const toggleCategory = (catKey: string) => {
    setExpandedCategories(prev => {
      const next = { ...prev, [catKey]: !prev[catKey] };
      if (user?.id) {
        try {
          localStorage.setItem(`nettopo_devices_collapsed_categories_${user.id}`, JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  };

  const toggleGroupExpand = (gId: string) => {
    setExpandedGroups(prev => ({ ...prev, [gId]: !(prev[gId] ?? true) }));
  };

  const toggleCategoryExpand = (catId: string) => {
    setExpandedMapCategories(prev => {
      const next = { ...prev, [catId]: !(prev[catId] ?? true) };
      if (user?.id) {
        try {
          localStorage.setItem(`nettopo_maps_collapsed_categories_${user.id}`, JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  };

  // Fetch users if super admin and tab is users
  useEffect(() => {
    if (activeTab === 'users' && canManageUsers()) {
      fetch('/api/users', { headers: { Authorization: `Bearer ${token}` } })
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data)) setUserList(data);
        })
        .catch(() => {});
    }
  }, [activeTab, token, canManageUsers]);

  // Fetch logs if tab is logs
  useEffect(() => {
    if (activeTab === 'logs') {
      fetch(`/api/logs?type=${logType}`, { headers: { Authorization: `Bearer ${token}` } })
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data)) setLogEntries(data);
        })
        .catch(() => {});
    }
  }, [activeTab, logType, token]);

  // Guard activeTab if user does not have permission
  useEffect(() => {
    if (activeTab === 'devices' && !canViewDevices()) {
      setActiveTab('maps');
    }
    if (activeTab === 'groups' && !canManageGroups()) {
      setActiveTab('maps');
    }
    if (activeTab === 'users' && !canManageUsers()) {
      setActiveTab('maps');
    }
  }, [activeTab, canViewDevices, canManageGroups, canManageUsers]);

  const handleDeleteMap = async (mapId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm(t.confirmDeleteMap || 'Ви дійсно хочете видалити цю карту?')) return;
    try {
      await fetch(`/api/maps/${mapId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      await refreshData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleImportMapFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check if uploaded file is a Dude export (.png, .jpg, .jpeg, .bmp, .svg, .pdf, .ps) -> Launch The Dude Recognizer
    if (file.name.match(/\.(png|jpe?g|bmp|svg|pdf|ps)$/i) || file.type.startsWith('image/') || file.type === 'application/pdf') {
      setImageImportFile(file);
      setIsImageImportModalOpen(true);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result;
        if (typeof text !== 'string') return;
        
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch (err) {
          alert(t.importInvalidFormat || 'Некоректний формат JSON файлу.');
          return;
        }

        const response = await fetch('/api/maps/import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(parsed)
        });

        if (response.ok) {
          const newMap = await response.json();
          alert(t.importSuccess || 'Карту успішно імпортовано!');
          await refreshData();
          if (typeof setActiveMap === 'function') {
            setActiveMap(newMap);
          }
        } else {
          const errData = await response.json().catch(() => ({}));
          const errMsg = translateApiError(errData, t) || response.statusText;
          const translatedErr = (t.importError || 'Помилка імпортування карти: {error}').replace('{error}', errMsg);
          alert(translatedErr);
        }
      } catch (err: any) {
        const translatedErr = (t.importError || 'Помилка імпортування карти: {error}').replace('{error}', err.message || '');
        alert(translatedErr);
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  // Helper to count maps in a category + all its subcategories
  const countMapsInCategoryAndDescendants = (catId: string): number => {
    const direct = maps.filter(m => m.categoryId === catId).length;
    const subCats = mapCategories.filter(c => c.parentId === catId);
    const subCount = subCats.reduce((acc, c) => acc + countMapsInCategoryAndDescendants(c.id), 0);
    return direct + subCount;
  };

  const isCategoryVisible = (catId: string): boolean => {
    const access = getCategoryAccess(catId);
    if (access !== 'NO_ACCESS') return true;

    const childCats = mapCategories.filter(c => c.parentId === catId);
    for (const child of childCats) {
      if (isCategoryVisible(child.id)) return true;
    }

    const catAndDescIds = new Set<string>([catId]);
    const collectDescendantCatIds = (pId: string) => {
      mapCategories.filter(c => c.parentId === pId).forEach(c => {
        catAndDescIds.add(c.id);
        collectDescendantCatIds(c.id);
      });
    };
    collectDescendantCatIds(catId);

    const hasMap = maps.some(m => catAndDescIds.has(m.categoryId) && canUserAccessMap(m.id, 'RO'));
    return hasMap;
  };

  // Recursive Category Item for Maps tab
  const renderCategoryTree = (cat: MapCategory, depth = 0): React.ReactNode => {
    if (!isCategoryVisible(cat.id)) return null;

    const q = mapSearchQuery.trim().toLowerCase();
    const directVisibleMaps = maps.filter(m => m.categoryId === cat.id && canUserAccessMap(m.id, 'RO'));
    const visibleChildCats = sortMapCategories(mapCategories.filter(c => c.parentId === cat.id && isCategoryVisible(c.id)));

    // Flatten redundant single-child parent wrappers when user has no direct access or direct maps in this parent
    if (
      getCategoryAccess(cat.id) === 'NO_ACCESS' &&
      directVisibleMaps.length === 0 &&
      visibleChildCats.length === 1
    ) {
      return renderCategoryTree(visibleChildCats[0], depth);
    }

    const catMaps = sortMapsList(directVisibleMaps.filter(m => q === '' || m.name.toLowerCase().includes(q)));
    const childCats = sortMapCategories(mapCategories.filter(c => c.parentId === cat.id));

    // If searching, only hide if no matching maps and no matching child categories
    if (q !== '' && catMaps.length === 0) {
      const hasMatchingDescendants = countMapsInCategoryAndDescendants(cat.id) > 0;
      if (!hasMatchingDescendants && !cat.name.toLowerCase().includes(q)) {
        return null;
      }
    }

    const isExpanded = expandedMapCategories[cat.id] ?? true;
    const totalCount = countMapsInCategoryAndDescendants(cat.id);

    return (
      <div key={cat.id} className="space-y-1">
        <div
          onClick={() => toggleCategoryExpand(cat.id)}
          className={`group/cat flex items-center justify-between px-2 py-1.5 rounded-lg cursor-pointer transition-colors ${
            depth > 0
              ? 'text-[12.5px] font-medium text-slate-800 dark:text-slate-200 bg-slate-100/80 dark:bg-slate-800/20 hover:bg-slate-200/70 dark:hover:bg-slate-800/50'
              : 'text-[13px] font-semibold text-slate-900 dark:text-slate-100 bg-slate-200/70 dark:bg-slate-800/45 hover:bg-slate-200 dark:hover:bg-slate-800/80'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <Layers className={`w-3.5 h-3.5 shrink-0 ${depth === 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-indigo-400 dark:text-indigo-300/80'}`} />
            <span className="truncate">{cat.name}</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {(() => {
              const canAddMapInCategory = canCreateMap() && getCategoryAccess(cat.id) === 'RW';
              if (!canCreateCategory() && !canAddMapInCategory) return null;
              return (
              <div className="flex items-center gap-0.5 opacity-0 group-hover/cat:opacity-100 transition-opacity">
                {canAddMapInCategory && (
                  <button
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMapToEdit(null);
                      setSelectedCategoryIdForNewMap(cat.id);
                      setIsMapModalOpen(true);
                    }}
                    className="p-0.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded"
                    title={t.addMap || 'Додати карту'}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                )}
                {canCreateCategory() && (
                  <button
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCategoryToEdit(cat);
                      setIsCategoryModalOpen(true);
                    }}
                    className="p-0.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded"
                    title={t.edit}
                  >
                    <Edit className="w-3 h-3" />
                  </button>
                )}
              </div>
              );
            })()}
            <span className="text-[10px] px-1.5 py-0.2 bg-slate-200 dark:bg-slate-800 rounded font-mono text-slate-600 dark:text-slate-400">
              {totalCount}
            </span>
          </div>
        </div>

        {isExpanded && (childCats.length > 0 || catMaps.length > 0) && (
          <div className="space-y-1">
            {/* Child categories */}
            {childCats.length > 0 && (
              <div className="ml-[10px] pl-[10px] border-l-2 border-indigo-500/45 space-y-1">
                {childCats.map(child => renderCategoryTree(child, depth + 1))}
              </div>
            )}

            {/* Maps in this category */}
            {catMaps.length > 0 && (
              <div className="ml-[10px] pl-[10px] border-l border-slate-300 dark:border-slate-700/60 space-y-0.5">
                {catMaps.map((mapItem) => {
                  const isSelected = activeMap?.id === mapItem.id;
                  const userCanEdit = canEditMap(mapItem);

                  return (
                    <div
                      key={mapItem.id}
                      title={mapItem.name}
                      onClick={() => setActiveMap(mapItem)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (userCanEdit) {
                          setMapToEdit(mapItem);
                          setIsMapModalOpen(true);
                        }
                      }}
                      className={`group/item flex items-center justify-between px-2 py-1.5 rounded-lg text-[12px] cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 border border-indigo-500/30 font-medium'
                          : 'font-normal text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <Map className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 dark:text-slate-500 group-hover/item:text-slate-600 dark:group-hover/item:text-slate-300'}`} />
                        <span className="truncate">{mapItem.name}</span>
                      </div>

                      {userCanEdit && (
                        <div className="flex items-center gap-1 opacity-0 group-hover/item:opacity-100 transition-opacity">
                          <button
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMapToEdit(mapItem);
                              setIsMapModalOpen(true);
                            }}
                            className="p-1 hover:text-indigo-600 dark:hover:text-indigo-400 text-slate-500 rounded"
                            title={t.edit}
                          >
                            <Edit className="w-3 h-3" />
                          </button>
                          <button
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => handleDeleteMap(mapItem.id, e)}
                            className="p-1 hover:text-rose-600 dark:hover:text-rose-400 text-slate-500 rounded"
                            title={t.delete}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // Recursive Group Tree for Groups tab
  const renderGroupTree = (grp: Group, depth = 0) => {
    const isExpanded = expandedGroups[grp.id] ?? true;
    const childGroups = groups.filter(g => g.parentId === grp.id);

    return (
      <div key={grp.id} className="space-y-1.5">
        <div
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (canManageGroups()) {
              setGroupToEdit(grp);
              setIsGroupModalOpen(true);
            }
          }}
          className="group/grp p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg text-xs space-y-1.5 hover:border-indigo-400 dark:hover:border-slate-700 transition-all cursor-pointer shadow-2xs select-text"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100 min-w-0">
              {childGroups.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleGroupExpand(grp.id);
                  }}
                  className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              )}
              <Folder className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="truncate">{grp.name}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {grp.role && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded border border-indigo-500/20">
                  {grp.role}
                </span>
              )}
              {canManageGroups() && (
                <div className="flex items-center gap-0.5 opacity-0 group-hover/grp:opacity-100 transition-opacity">
                  <button
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setGroupToEdit({
                        id: '',
                        name: '',
                        parentId: grp.id,
                        description: '',
                        role: 'GROUP_VIEWER',
                        categoryPermissions: {},
                        createdAt: new Date().toISOString()
                      });
                      setIsGroupModalOpen(true);
                    }}
                    className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded"
                    title={t.addChildGroup}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setGroupToEdit(grp);
                      setIsGroupModalOpen(true);
                    }}
                    className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded"
                    title={t.edit}
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {grp.categoryPermissions && Object.keys(grp.categoryPermissions).length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1">
              {Object.keys(grp.categoryPermissions).map((catId) => {
                const catName = mapCategories.find(c => c.id === catId)?.name || catId;
                return (
                  <span
                    key={catId}
                    className="px-1.5 py-0.5 text-[10px] rounded font-medium bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20"
                  >
                    {catName}
                  </span>
                );
              })}
            </div>
          )}

          {grp.description && (
            <div className="text-[11px] text-slate-600 dark:text-slate-400">{grp.description}</div>
          )}
        </div>

        {/* Indented child groups */}
        {isExpanded && childGroups.length > 0 && (
          <div className="ml-3 pl-2.5 border-l-2 border-slate-200 dark:border-slate-800 space-y-1.5">
            {childGroups.map(child => renderGroupTree(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const renderManageCategoryTree = (cat: MapCategory, depth = 0) => {
    const childCats = sortMapCategories(mapCategories.filter(c => c.parentId === cat.id));
    const isExpanded = expandedGroups[cat.id] !== false;

    return (
      <div key={cat.id} className="space-y-1">
        <div
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (canCreateCategory()) {
              setCategoryToEdit(cat);
              setIsCategoryModalOpen(true);
            }
          }}
          className="group/cat p-2 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg text-xs flex items-center justify-between hover:border-indigo-400 dark:hover:border-slate-700 transition-all cursor-pointer"
        >
          <div className="flex items-center gap-1.5 min-w-0 pr-2">
            {childCats.length > 0 ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  toggleGroupExpand(cat.id);
                }}
                className="text-slate-400 hover:text-slate-200 p-0.5"
              >
                {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            ) : (
              <span className="w-3.5" />
            )}
            <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{cat.name}</span>
          </div>

          {canCreateCategory() && (
            <div className="flex items-center gap-1 opacity-0 group-hover/cat:opacity-100 transition-opacity shrink-0">
              <button
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setCategoryToEdit({
                    id: '',
                    name: '',
                    parentId: cat.id
                  });
                  setIsCategoryModalOpen(true);
                }}
                className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded"
                title={t.addChildCategory}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setCategoryToEdit(cat);
                  setIsCategoryModalOpen(true);
                }}
                className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded"
                title={t.edit}
              >
                <Edit className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Indented child categories */}
        {isExpanded && childCats.length > 0 && (
          <div className="ml-3 pl-2.5 border-l-2 border-slate-200 dark:border-slate-800 space-y-1.5">
            {childCats.map(child => renderManageCategoryTree(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const rootCategories = sortMapCategories(mapCategories.filter(c => !c.parentId || !mapCategories.some(p => p.id === c.parentId)));
  const rootGroups = groups.filter(g => !g.parentId || !groups.some(p => p.id === g.parentId));

  return (
    <>
      {/* Mobile Backdrop Overlay when sidebar is opened on mobile (portrait or landscape) */}
      {isOpen && isMobile && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs z-40 animate-in fade-in cursor-pointer"
        />
      )}

      <div
        style={
          !isMobile
            ? {
                width: isOpen ? `${sidebarWidth}px` : 0,
                maxWidth: typeof window !== 'undefined' ? `${Math.floor(window.innerWidth / 3)}px` : undefined,
              }
            : undefined
        }
        className={`bg-white dark:bg-[#0f172a] border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0 text-slate-800 dark:text-slate-100 ${
          isResizing && !isMobile ? 'select-none transition-none' : 'transition-all duration-200'
        } ${
          isMobile
            ? isOpen
              ? `fixed inset-y-0 left-0 z-50 h-[100dvh] shrink-0 shadow-2xl translate-x-0 ${isLandscape ? 'w-[320px]' : 'w-[84vw] max-w-[340px]'}`
              : 'hidden pointer-events-none'
            : isOpen
            ? 'relative z-40'
            : 'w-0 overflow-hidden opacity-0 border-none pointer-events-none'
        }`}
      >
        {/* Horizontal Resize handle (desktop/non-mobile only) */}
        {isOpen && !isMobile && (
          <div
            onMouseDown={handleMouseDownResize}
            className={`absolute top-0 -right-1 w-2.5 h-full cursor-col-resize hover:bg-indigo-500/50 transition-colors z-50 ${
              isResizing ? 'bg-indigo-600' : 'bg-transparent'
            }`}
            title={language === 'UA' ? "Потягніть для зміни ширини панелі" : "Drag to resize sidebar width"}
          />
        )}
      {/* Tab Navigation Header */}
      <div className="shrink-0 flex items-center gap-1 bg-slate-100 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 p-1.5 overflow-x-auto scrollbar-none">
        <button
          onClick={() => handleSelectTab('maps')}
          className={`flex-1 min-w-0 flex items-center justify-center py-1.5 px-2 rounded-lg text-xs font-semibold gap-1.5 transition-all ${
            activeTab === 'maps'
              ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/50'
          }`}
          title={t.maps}
        >
          <Map className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{t.maps}</span>
        </button>

        {canViewDevices() && (
          <button
            onClick={() => handleSelectTab('devices')}
            className={`flex-1 min-w-0 flex items-center justify-center py-1.5 px-2 rounded-lg text-xs font-semibold gap-1.5 transition-all ${
              activeTab === 'devices'
                ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/50'
            }`}
            title={t.devicesTabTooltip || 'Global equipment database. Drag and drop items onto the map to place them.'}
          >
            <Server className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.devices}</span>
          </button>
        )}

         {/* Removed groups, users, and logs navigation buttons as they have been moved to the header */}
      </div>

      {/* Tab Contents */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3">
        {/* TAB 1: Maps with Category Hierarchy */}
        {activeTab === 'maps' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{t.maps}</span>
              <div className="flex items-center gap-2">
                {user && ['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(user.role) && (
                  <button
                    onClick={() => setIsImportChoiceModalOpen(true)}
                    className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                    title={language === 'UA' 
                      ? "Імпорт карти у форматі JSON або розпізнавання карти The Dude (.svg, .png, .bmp, .jpg, .pdf)" 
                      : language === 'RU'
                      ? "Импорт карты в формате JSON или распознавание карты The Dude (.svg, .png, .bmp, .jpg, .pdf)"
                      : "Import map in JSON or recognize The Dude map (.svg, .png, .bmp, .jpg, .pdf)"}
                  >
                    <Download className="w-3.5 h-3.5 rotate-180" />
                    <span>{t.importMap}</span>
                  </button>
                )}
                {canCreateMap() && user && ['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(user.role) && (
                  <span className="text-slate-300 dark:text-slate-700 text-[11px]">|</span>
                )}
                {canCreateMap() && (
                  <button
                    onClick={() => {
                      setMapToEdit(null);
                      setSelectedCategoryIdForNewMap(undefined);
                      setIsMapModalOpen(true);
                    }}
                    className="flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.addMap}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Map Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={mapSearchQuery}
                onChange={(e) => setMapSearchQuery(e.target.value)}
                placeholder={t.search}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-indigo-500"
              />
              {mapSearchQuery && (
                <button
                  type="button"
                  onClick={() => setMapSearchQuery('')}
                  className="absolute right-2 top-2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-full transition-colors"
                  title="Очистити пошук"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Map Sorting Control (applies only to maps inside categories) */}
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400 font-medium truncate">
                {t.sortMapsLabel || 'Sort maps'}:
              </span>
              <div className="bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5 flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectMapSortMode('name')}
                  title={t.sortMapsByNameTitle || 'Sort maps within categories alphabetically'}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                    mapSortMode === 'name'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <ArrowDownAZ className="w-3 h-3 shrink-0" />
                  <span>{t.sortMapsByName || 'By Name'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMapSortMode('createdAt')}
                  title={t.sortMapsByCreatedAtTitle || 'Sort maps within categories by creation time'}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                    mapSortMode === 'createdAt'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>{t.sortMapsByCreatedAt || 'By Date'}</span>
                </button>
              </div>
            </div>

            {maps.length === 0 && mapCategories.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">Немає доступних карт</div>
            ) : (
              <div className="space-y-1.5">
                {/* Render Root Categories recursively */}
                {rootCategories.map((cat) => renderCategoryTree(cat, 0))}

                {/* Uncategorized Maps Section */}
                {(() => {
                  const q = mapSearchQuery.trim().toLowerCase();
                  const uncategorizedMaps = sortMapsList(maps.filter(m => {
                    const isUncat = !m.categoryId || m.categoryId === '' || m.categoryId === 'uncategorized' || !mapCategories.some(c => c.id === m.categoryId);
                    return isUncat && (q === '' || m.name.toLowerCase().includes(q));
                  }));

                  if (uncategorizedMaps.length === 0) return null;

                  const isExpanded = expandedMapCategories['uncategorized'] ?? true;
                  return (
                    <div key="uncategorized" className="space-y-1 pt-1">
                      <div
                        onClick={() => toggleCategoryExpand('uncategorized')}
                        className="flex items-center justify-between px-2 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 cursor-pointer rounded hover:bg-amber-50 dark:hover:bg-amber-950/30"
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          <Layers className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span className="truncate">{t.noCategory || 'Без категорії'}</span>
                        </div>
                        <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 dark:bg-amber-950/60 rounded font-mono text-amber-700 dark:text-amber-300 font-medium">
                          {uncategorizedMaps.length}
                        </span>
                      </div>

                      {isExpanded && (
                        <div className="pl-4 space-y-0.5">
                          {uncategorizedMaps.map((mapItem) => {
                            const isSelected = activeMap?.id === mapItem.id;
                            const userCanEdit = canEditMap(mapItem);

                            return (
                              <div
                                key={mapItem.id}
                                title={mapItem.name}
                                onClick={() => setActiveMap(mapItem)}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  if (userCanEdit) {
                                    setMapToEdit(mapItem);
                                    setIsMapModalOpen(true);
                                  }
                                }}
                                className={`group/item flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
                                  isSelected
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold'
                                    : 'text-slate-800 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                                }`}
                              >
                                <div className="flex items-center gap-2 truncate">
                                  <Map className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}`} />
                                  <span className="truncate">{mapItem.name}</span>
                                </div>

                                {userCanEdit && (
                                  <div className="flex items-center gap-1 opacity-0 group-hover/item:opacity-100 transition-opacity">
                                    <button
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setMapToEdit(mapItem);
                                        setIsMapModalOpen(true);
                                      }}
                                      className="p-1 hover:text-indigo-600 dark:hover:text-indigo-400 text-slate-500 rounded"
                                      title={t.edit}
                                    >
                                      <Edit className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => handleDeleteMap(mapItem.id, e)}
                                      className="p-1 hover:text-rose-600 dark:hover:text-rose-400 text-slate-500 rounded"
                                      title={t.delete}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Groups & Categories (Super Admin only) */}
        {activeTab === 'groups' && canManageGroups() && (
          <div className="space-y-4">
            {/* Groups Section with Hierarchy */}
            <div className="space-y-2">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">{t.groups}</span>
                <button
                  onClick={() => {
                    setGroupToEdit(null);
                    setIsGroupModalOpen(true);
                  }}
                  className="flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.addGroup}</span>
                </button>
              </div>

              <div className="space-y-2">
                {rootGroups.map(grp => renderGroupTree(grp, 0))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Devices List Categorized (Super Admin & Admin only) */}
        {activeTab === 'devices' && canViewDevices() && (
          <div className="space-y-2">
            <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{t.devices}</span>
              {(canEditDevices() || canAddCustomers()) && (
                <div className="relative" ref={sidebarAddRef}>
                  <button
                    type="button"
                    onClick={() => setIsSidebarAddOpen(prev => !prev)}
                    title={t.createRecordTooltip || 'Create a new record in the global equipment database (does not place on the map automatically)'}
                    className="flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.createRecord || 'New'}</span>
                    <ChevronDown className="w-3 h-3 opacity-80" />
                  </button>

                  {isSidebarAddOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl py-1 z-50">
                      {canEditDevices() && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setIsSidebarAddOpen(false);
                              setDeviceToEdit(null);
                              setDeviceModalDefaultType('switch');
                              setIsDeviceModalOpen(true);
                            }}
                            className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                            <span>{t.createDevice || 'Create Device'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsSidebarAddOpen(false);
                              setDeviceToEdit(null);
                              setDeviceModalDefaultType('ups');
                              setIsDeviceModalOpen(true);
                            }}
                            className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                          >
                            <BatteryCharging className="w-3.5 h-3.5 text-amber-500" />
                            <span>{t.createUps || 'Create UPS'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsSidebarAddOpen(false);
                              setPonOpticToEdit(null);
                              setIsPonOpticModalOpen(true);
                            }}
                            className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                          >
                            <GitBranch className="w-3.5 h-3.5 text-sky-500" />
                            <span>{t.createGponOptic || 'Create GPON / Optic'}</span>
                          </button>
                        </>
                      )}
                      {(canEditDevices() || canAddCustomers()) && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsSidebarAddOpen(false);
                            setCustomerToEdit(null);
                            setIsCustomerModalOpen(true);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer transition-colors"
                        >
                          <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                          <span>{t.createCustomer || 'Create Customer'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Device search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.search}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-full transition-colors"
                  title="Очистити пошук"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {(() => {
              const q = searchQuery.trim().toLowerCase();
              if (!canBatchAddToMap || q.length < 2) return null;
              const seen = new Set<string>();
              const unplacedFiltered: Device[] = [];
              for (const { devices: list } of categoryGroups) {
                for (const d of list) {
                  if (
                    (d.name.toLowerCase().includes(q) || (d.ip && d.ip.toLowerCase().includes(q)) || (d.upsType && d.upsType.toLowerCase().includes(q))) &&
                    !placedDeviceIds.has(d.id) &&
                    !seen.has(d.id)
                  ) {
                    seen.add(d.id);
                    unplacedFiltered.push(d);
                  }
                }
              }
              if (unplacedFiltered.length === 0) return null;
              if (unplacedFiltered.length > 50) {
                return (
                  <div className="px-2 py-1 text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                    {t.narrowSearchForBatchHint || 'Narrow search to ≤ 50 devices for batch add'}
                  </div>
                );
              }
              return (
                <button
                  type="button"
                  onClick={() => {
                    if (onBatchAddDevices) {
                      onBatchAddDevices(unplacedFiltered);
                    } else {
                      window.dispatchEvent(new CustomEvent('nettopo:batch-add-devices', { detail: { devices: unplacedFiltered } }));
                    }
                  }}
                  className="w-full py-1.5 px-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 shadow-xs"
                >
                  {(t.addAllToMapBtn || '+ Add all to map ({count})').replace('{count}', String(unplacedFiltered.length))}
                </button>
              );
            })()}

            <div className="space-y-2 max-h-[calc(100dvh-220px)] overflow-y-auto overscroll-contain pr-1">
              {categoryGroups.map(({ key, label, devices: list }) => {
                const q = searchQuery.trim().toLowerCase();
                const isSearching = q.length > 0;
                const filteredList = isSearching
                  ? list.filter(d =>
                      d.name.toLowerCase().includes(q) ||
                      (d.ip && d.ip.toLowerCase().includes(q)) ||
                      (d.upsType && d.upsType.toLowerCase().includes(q))
                    )
                  : list;

                if (isSearching && filteredList.length === 0) return null;
                const isExpanded = isSearching ? filteredList.length > 0 : (expandedCategories[key] ?? false);
                const isDraggableCat = isSuperAdmin && key !== 'ups' && key !== 'gpon_optic' && key !== 'other';
                const isDragTarget = dragOverCategoryKey === key && draggedCategoryKey && draggedCategoryKey !== key;

                const moveCategoryLive = (targetKey: string) => {
                  if (!draggedCategoryKey || draggedCategoryKey === targetKey) return;
                  setLiveCategoryOrder(prev => {
                    const base = prev || categoryGroups.map(g => g.key).filter(k => k !== 'ups' && k !== 'gpon_optic' && k !== 'other');
                    const fromIdx = base.indexOf(draggedCategoryKey);
                    const toIdx = base.indexOf(targetKey);
                    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return base;
                    const next = [...base];
                    const [moved] = next.splice(fromIdx, 1);
                    next.splice(toIdx, 0, moved);
                    return next;
                  });
                };

                return (
                  <div
                    key={key}
                    className={`space-y-1 rounded-lg transition-all duration-150 ${
                      isDragTarget ? 'ring-2 ring-indigo-500/80 bg-indigo-500/10' : ''
                    } ${draggedCategoryKey === key ? 'opacity-60' : ''}`}
                    draggable={isDraggableCat}
                    onDragStart={(e) => {
                      if (!isDraggableCat) return;
                      const middleKeys = categoryGroups.map(g => g.key).filter(k => k !== 'ups' && k !== 'gpon_optic' && k !== 'other');
                      setDraggedCategoryKey(key);
                      setLiveCategoryOrder(middleKeys);
                      e.dataTransfer.setData('application/x-category-key', key);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnter={(e) => {
                      if (!isDraggableCat || !draggedCategoryKey) return;
                      if (e.dataTransfer.types.includes('application/x-category-key')) {
                        e.preventDefault();
                        if (dragOverCategoryKey !== key) setDragOverCategoryKey(key);
                        moveCategoryLive(key);
                      }
                    }}
                    onDragOver={(e) => {
                      if (!isDraggableCat || !draggedCategoryKey) return;
                      if (e.dataTransfer.types.includes('application/x-category-key')) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverCategoryKey !== key) setDragOverCategoryKey(key);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverCategoryKey === key) setDragOverCategoryKey(null);
                    }}
                    onDrop={(e) => {
                      if (!isDraggableCat) return;
                      e.preventDefault();
                      setDragOverCategoryKey(null);
                    }}
                    onDragEnd={async () => {
                      const finalOrder = liveCategoryOrder;
                      setDraggedCategoryKey(null);
                      setDragOverCategoryKey(null);
                      if (finalOrder && finalOrder.length > 0) {
                        try {
                          await fetch('/api/settings', {
                            method: 'PUT',
                            headers: {
                              'Content-Type': 'application/json',
                              Authorization: `Bearer ${token}`
                            },
                            body: JSON.stringify({ deviceCategoryOrder: finalOrder })
                          });
                          await refreshData();
                        } catch {}
                      }
                      setLiveCategoryOrder(null);
                    }}
                  >
                    <div
                      onClick={() => toggleCategory(key)}
                      className="flex items-center justify-between px-2.5 py-1.5 bg-slate-200/90 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700/80 rounded-lg text-xs font-bold text-slate-900 dark:text-slate-200 cursor-pointer hover:bg-slate-300 dark:hover:bg-slate-800 transition-all"
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        {isDraggableCat && (
                          <span
                            title={t.dragToReorderCategories || 'Drag to reorder categories'}
                            onClick={(e) => e.stopPropagation()}
                            className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-indigo-500 shrink-0"
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </span>
                        )}
                        {isExpanded ? <ChevronDown className="w-3.5 h-3.5 text-slate-500" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-500" />}
                        {key === 'ups' ? (
                          <BatteryCharging className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        ) : key === 'gpon_optic' ? (
                          <GitBranch className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        ) : (
                          <Layers className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
                        )}
                        <span className="truncate">{label}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {canBatchAddToMap && q.length >= 2 && (() => {
                          const catUnplaced = filteredList.filter(d => !placedDeviceIds.has(d.id));
                          if (catUnplaced.length < 1 || catUnplaced.length > 50) return null;
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onBatchAddDevices) {
                                  onBatchAddDevices(catUnplaced);
                                } else {
                                  window.dispatchEvent(new CustomEvent('nettopo:batch-add-devices', { detail: { devices: catUnplaced } }));
                                }
                              }}
                              className="px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[10px] font-semibold transition-colors cursor-pointer"
                            >
                              {t.addAllShortBtn || '+ Add all'}
                            </button>
                          );
                        })()}
                        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                          {filteredList.length}
                        </span>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pl-2 space-y-1">
                        {(() => {
                          const renderDeviceCard = (dev: Device) => {
                            const canEditItem = canEditDevices() || (
                              key === 'customers' &&
                              user?.role === 'GROUP_MANAGER' &&
                              dev.createdByRole === 'GROUP_MANAGER'
                            );
                            return (
                            <div
                              key={dev.id}
                              draggable="true"
                              onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', dev.id);
                                e.dataTransfer.setData('application/json', JSON.stringify(dev));
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                if (canEditItem) {
                                  if (dev.type === 'gpon_optic' || key === 'gpon_optic') {
                                    setPonOpticToEdit(dev);
                                    setIsPonOpticModalOpen(true);
                                  } else if (dev.type === 'client' || key === 'customers') {
                                    setCustomerToEdit(dev);
                                    setIsCustomerModalOpen(true);
                                  } else {
                                    setDeviceToEdit(dev);
                                    setIsDeviceModalOpen(true);
                                  }
                                }
                              }}
                              title={`${dev.name}${dev.ip ? ` [${dev.ip}]` : ''}`}
                              className={`group/dev p-2 rounded-lg text-xs space-y-1 transition-all shadow-2xs cursor-grab active:cursor-grabbing select-text ${
                                dev.isHiddenFromOthers
                                  ? 'bg-slate-100/70 dark:bg-slate-950/40 border border-dashed border-slate-300 dark:border-slate-800 text-slate-400 dark:text-slate-500 opacity-70'
                                  : 'bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-slate-700'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200 truncate" title={dev.name}>
                                  {dev.type === 'ups' ? (
                                    <BatteryCharging className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                  ) : dev.type === 'gpon_optic' ? (
                                    <GitBranch className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                                  ) : (
                                    <>
                                      {dev.status === 'up' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                                      {dev.status === 'down' && <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                                      {dev.status === 'disabled' && <MinusCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                                    </>
                                  )}
                                  {dev.isHiddenFromOthers && <EyeOff className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" title="Hidden from others" />}
                                  <span className={`truncate ${dev.isHiddenFromOthers ? 'text-slate-400 dark:text-slate-500 line-through' : ''}`} title={dev.name}>{dev.name}</span>
                                </div>

                                {canEditItem && (
                                  <button
                                    type="button"
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (dev.type === 'gpon_optic' || key === 'gpon_optic') {
                                        setPonOpticToEdit(dev);
                                        setIsPonOpticModalOpen(true);
                                      } else if (dev.type === 'client' || key === 'customers') {
                                        setCustomerToEdit(dev);
                                        setIsCustomerModalOpen(true);
                                      } else {
                                        setDeviceToEdit(dev);
                                        setIsDeviceModalOpen(true);
                                      }
                                    }}
                                    className="p-1 text-slate-400 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors shrink-0"
                                    title={t.edit}
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                                {dev.type === 'ups' ? (
                                  <span className="font-mono text-amber-600 dark:text-amber-400 truncate">
                                    {formatUpsSubtitle(dev.upsType, dev.upsVoltage, dev.upsCapacityAh, dev.upsCapacityWh) || 'UPS'}
                                  </span>
                                ) : dev.type === 'gpon_optic' ? (
                                  <span className="font-mono text-sky-600 dark:text-sky-400 truncate">
                                    {(dev.ponElementType === 'pon_box' ? 'PON-BOX' : dev.ponElementType === 'fob' ? 'FOB' : 'Splitter')}
                                    {dev.ponSplitRatio && dev.ponSplitRatio !== 'none' ? ` • ${dev.ponSplitRatio}` : ''}
                                  </span>
                                ) : (
                                  <span className="font-mono text-slate-600 dark:text-slate-300">{dev.ip || `${t.noIp} (unmanaged)`}</span>
                                )}
                                {dev.type !== 'ups' && dev.type !== 'gpon_optic' && dev.lastPingMs !== undefined && (
                                  <span className="text-emerald-600 dark:text-emerald-400 font-mono">{dev.lastPingMs} ms</span>
                                )}
                              </div>
                            </div>
                            );
                          };

                          if (key === 'customers') {
                            return groupCustomerDevicesBySubcategory(filteredList, language).map((sub) => {
                              const subExpandKey = `customers:${sub.key}`;
                              const isSubExpanded = isSearching
                                ? sub.devices.length > 0
                                : (expandedCategories[subExpandKey] ?? false);

                              if (isSearching && sub.devices.length === 0) return null;

                              return (
                                <div key={sub.key} className="space-y-1 ml-1 pl-2 border-l-2 border-indigo-500/35">
                                  <div
                                    onClick={() => toggleCategory(subExpandKey)}
                                    className="flex items-center justify-between px-2 py-1 rounded-md bg-slate-100/90 dark:bg-slate-800/35 hover:bg-slate-200/80 dark:hover:bg-slate-800/70 text-[11.5px] font-semibold text-slate-800 dark:text-slate-200 cursor-pointer transition-colors"
                                  >
                                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                                      {isSubExpanded
                                        ? <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                                        : <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />}
                                      <span className="truncate">{sub.label}</span>
                                    </div>
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-200/80 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 shrink-0">
                                      {sub.devices.length}
                                    </span>
                                  </div>

                                  {isSubExpanded && (
                                    <div className="pl-1.5 space-y-1">
                                      {sub.devices.length === 0 ? (
                                        <div className="text-[11px] text-slate-400 italic px-2 py-1">{t.noDevicesInGroup || 'Немає пристроїв'}</div>
                                      ) : (
                                        sub.devices.map(renderDeviceCard)
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            });
                          }

                          return filteredList.length === 0 ? (
                            <div className="text-[11px] text-slate-400 italic px-2 py-1">{t.noDevicesInGroup || 'Немає пристроїв'}</div>
                          ) : (
                            filteredList.map(renderDeviceCard)
                          );
                        })()}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}



        {/* TAB 5: Users (Super Admin & Admin) */}
        {activeTab === 'users' && canManageUsers() && (
          <div className="space-y-2">
            <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{t.users}</span>
              <div className="flex items-center gap-1.5 select-none">
                {canManageGroups() && (
                  <>
                    <button
                      onClick={() => setIsIpModalOpen(true)}
                      className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 hover:text-amber-500 font-semibold"
                      title={t.ipAddressesTabLabel}
                    >
                      <Shield className="w-3 h-3 text-amber-500" />
                      <span>IP-фільтр</span>
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">|</span>
                  </>
                )}
                <button
                  onClick={() => {
                    setUserToEdit(null);
                    setIsUserModalOpen(true);
                  }}
                  className="flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 font-semibold"
                >
                  <Plus className="w-3 h-3" />
                  <span>{t.addUser}</span>
                </button>
              </div>
            </div>

            <div className="space-y-1 max-h-[calc(100dvh-200px)] overflow-y-auto overscroll-contain">
              {userList.map((usr) => (
                <div
                  key={usr.id}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setUserToEdit(usr);
                    setIsUserModalOpen(true);
                  }}
                  className="group/usr p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg text-xs space-y-1 hover:border-indigo-400 dark:hover:border-slate-700 transition-all cursor-pointer select-text"
                >
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-slate-900 dark:text-slate-100">{usr.name}</div>
                    <div className="flex items-center gap-1 opacity-0 group-hover/usr:opacity-100 transition-opacity">
                      <button
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setUserToEdit(usr);
                          setIsUserModalOpen(true);
                        }}
                        className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
                        title={t.edit}
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                    <span>@{usr.username}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 font-semibold">{usr.role}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {usr.isBlocked && (
                      <div className="text-[10px] font-medium text-amber-500 dark:text-amber-400 flex items-center gap-1">
                        <Ban className="w-3 h-3" />
                        <span>{t.userBlocked || t.blockedUser}</span>
                      </div>
                    )}
                    {usr.passwordChangeForbidden && (
                      <div className="text-[10px] font-medium text-rose-500 dark:text-rose-400 flex items-center gap-1">
                        <Key className="w-3 h-3" />
                        <span>{t.passwordChangeForbidden}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <MapModal
        isOpen={isMapModalOpen}
        onClose={() => setIsMapModalOpen(false)}
        mapToEdit={mapToEdit}
        defaultCategoryId={selectedCategoryIdForNewMap}
        onSaved={refreshData}
      />
      <PonOpticModal
        isOpen={isPonOpticModalOpen}
        onClose={() => {
          setIsPonOpticModalOpen(false);
          setPonOpticToEdit(null);
        }}
        deviceToEdit={ponOpticToEdit}
        isCatalogMode
        onSavedCatalog={refreshData}
      />
      <GroupModal
        isOpen={isGroupModalOpen}
        onClose={() => setIsGroupModalOpen(false)}
        groupToEdit={groupToEdit}
        onSaved={refreshData}
      />
      <MapCategoryModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        categoryToEdit={categoryToEdit}
        onSaved={refreshData}
      />
      <DeviceModal
        isOpen={isDeviceModalOpen}
        onClose={() => setIsDeviceModalOpen(false)}
        deviceToEdit={deviceToEdit}
        defaultType={deviceModalDefaultType}
        onSaved={refreshData}
      />
      <CustomerModal
        isOpen={isCustomerModalOpen}
        onClose={() => setIsCustomerModalOpen(false)}
        customerToEdit={customerToEdit}
        onSaved={refreshData}
      />
      <UserModal
        isOpen={isUserModalOpen}
        onClose={() => setIsUserModalOpen(false)}
        userToEdit={userToEdit}
        onSaved={() => {
          refreshData();
          if (canManageUsers()) {
            fetch('/api/users', { headers: { Authorization: `Bearer ${token}` } })
              .then(res => res.json())
              .then(data => { if (Array.isArray(data)) setUserList(data); });
          }
        }}
      />
      <IpManagementModal
        isOpen={isIpModalOpen}
        onClose={() => setIsIpModalOpen(false)}
      />
      <ImportChoiceModal
        isOpen={isImportChoiceModalOpen}
        onClose={() => setIsImportChoiceModalOpen(false)}
        mapCategories={mapCategories}
        onImportSuccess={async (newMap) => {
          await refreshData();
          if (typeof setActiveMap === 'function') {
            setActiveMap(newMap);
          }
        }}
        onOpenImageRecognizer={(file) => {
          setImageImportFile(file);
          setIsImageImportModalOpen(true);
        }}
      />
      <ImageMapImportModal
        isOpen={isImageImportModalOpen}
        onClose={() => {
          setIsImageImportModalOpen(false);
          setImageImportFile(null);
        }}
        imageFile={imageImportFile}
        mapCategories={mapCategories}
        devices={devices}
        onImportSuccess={async (newMap) => {
          await refreshData();
          if (typeof setActiveMap === 'function') {
            setActiveMap(newMap);
          }
        }}
      />
    </div>
    </>
  );
};
