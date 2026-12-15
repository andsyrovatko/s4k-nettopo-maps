import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { User, UserRole, Language, SUPPORTED_LANGUAGES, ThemeMode, GlobalSettings, NetworkMap, Group, Device, MapCategory, CategoryAccess, BrandingConfig } from '../types';
import { getTranslation, translateApiError } from '../i18n';
import {
  getUserEffectiveGroups as rbacGetUserEffectiveGroups,
  getUserEffectiveRole as rbacGetUserEffectiveRole,
  getEffectiveCategoryAccess as rbacGetEffectiveCategoryAccess,
  getEffectiveMapAccess as rbacGetEffectiveMapAccess,
} from '../utils/rbac';

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  language: Language;
  enabledLanguages: Language[];
  defaultLanguage: Language;
  theme: ThemeMode;
  globalShowGreenIndicator: boolean;
  showGreenStatusIndicator: boolean;
  setShowGreenStatusIndicator: (show: boolean) => Promise<void>;
  autoFitMapOnOpen: boolean;
  setAutoFitMapOnOpen: (enabled: boolean) => void;
  highlightOverlaps: boolean;
  setHighlightOverlaps: (enabled: boolean) => Promise<void>;
  globalSettings: GlobalSettings | null;
  saveDemoSettingsLocal: (nextSettings: GlobalSettings) => void;
  branding: BrandingConfig;
  demoMode: boolean;
  githubUrl: string | null;
  zabbixEnabled: boolean;
  maps: NetworkMap[];
  groups: Group[];
  mapCategories: MapCategory[];
  devices: Device[];
  setDevices: React.Dispatch<React.SetStateAction<Device[]>>;
  activeMap: NetworkMap | null;
  setActiveMap: (map: NetworkMap | null) => void;
  updateLocalMap: (map: NetworkMap) => void;
  login: (username: string, password: string) => Promise<{
    success: boolean;
    error?: string;
    remainingAttempts?: number;
    attemptsUsed?: number;
    maxAttempts?: number;
    blocked?: boolean;
    blockType?: 'user' | 'ip';
    remainingMinutes?: number;
  }>;
  logout: () => void;
  updatePreferences: (theme?: ThemeMode, language?: Language, hideSelectionHint?: boolean) => Promise<void>;
  refreshData: () => Promise<void>;
  getCategoryAccess: (categoryId: string) => CategoryAccess;
  getEffectiveCategoryAccess: (categoryId: string) => CategoryAccess;
  getEffectiveRole: (categoryId: string) => CategoryAccess;
  canUserAccessMap: (mapId: string, requiredPermission: 'RO' | 'RW') => boolean;
  canEditMap: (map?: NetworkMap | null) => boolean;
  canCreateMap: () => boolean;
  canManageUsers: () => boolean;
  canManageGroups: () => boolean;
  canCreateCategory: () => boolean;
  canViewDevices: () => boolean;
  canEditDevices: () => boolean;
  canAddCustomers: () => boolean;
  canSyncDevices: () => boolean;
  canViewSettings: () => boolean;
  canViewLogs: () => boolean;
  canChangePassword: () => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEMO_MAPS_STORAGE_KEY = 'nettopo_demo_maps';
const DEMO_SETTINGS_STORAGE_KEY = 'nettopo_demo_settings';
const DEMO_LAST_ACTIVITY_KEY = 'demo_last_activity_at';
const DEMO_LAST_SEEN_KEY = 'demo_last_seen_at';
const DEFAULT_DEMO_IDLE_TIMEOUT_MINUTES = 10;
const DEFAULT_DEMO_TAB_CLOSE_TIMEOUT_MINUTES = 3;
const DEMO_ACTIVITY_THROTTLE_MS = 10_000;
const DEMO_CHECK_INTERVAL_MS = 15_000;

function clearDemoSessionStorage() {
  try {
    localStorage.removeItem(DEMO_LAST_ACTIVITY_KEY);
    localStorage.removeItem(DEMO_LAST_SEEN_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    sessionStorage.removeItem(DEMO_MAPS_STORAGE_KEY);
    sessionStorage.removeItem(DEMO_SETTINGS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function loadDemoMapsOverride(): Record<string, NetworkMap> {
  try {
    const raw = sessionStorage.getItem(DEMO_MAPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveDemoMapOverride(map: NetworkMap) {
  try {
    const current = loadDemoMapsOverride();
    current[map.id] = map;
    sessionStorage.setItem(DEMO_MAPS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

function loadDemoSettingsOverride(): GlobalSettings | null {
  try {
    const raw = sessionStorage.getItem(DEMO_SETTINGS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveDemoSettingsOverride(settings: GlobalSettings) {
  try {
    sessionStorage.setItem(DEMO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

function normalizeEnabledLanguages(raw: unknown): Language[] {
  if (!Array.isArray(raw)) return [...SUPPORTED_LANGUAGES];
  const seen = new Set<Language>();
  const result: Language[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const code = item.trim().toUpperCase() as Language;
    if ((SUPPORTED_LANGUAGES as readonly string[]).includes(code) && !seen.has(code)) {
      seen.add(code);
      result.push(code);
    }
  }
  return result.length > 0 ? result : [...SUPPORTED_LANGUAGES];
}

function resolveAllowedLanguage(candidate: unknown, allowed: Language[], fallback: Language): Language {
  if (typeof candidate === 'string') {
    const code = candidate.trim().toUpperCase() as Language;
    if (allowed.includes(code)) return code;
  }
  return allowed.includes(fallback) ? fallback : (allowed[0] || 'EN');
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(localStorage.getItem('nettopo_token'));
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings | null>(null);
  const [branding, setBranding] = useState<BrandingConfig>({
    appName: '',
    appShortName: '',
    appSubtitle: '',
  });
  const [demoMode, setDemoMode] = useState<boolean>(false);
  const [configLoaded, setConfigLoaded] = useState<boolean>(false);
  const [demoIdleTimeoutMinutes, setDemoIdleTimeoutMinutes] = useState<number>(DEFAULT_DEMO_IDLE_TIMEOUT_MINUTES);
  const [demoTabCloseTimeoutMinutes, setDemoTabCloseTimeoutMinutes] = useState<number>(DEFAULT_DEMO_TAB_CLOSE_TIMEOUT_MINUTES);
  const [githubUrl, setGithubUrl] = useState<string | null>(null);
  const [zabbixEnabled, setZabbixEnabled] = useState<boolean>(true);
  const [enabledLanguages, setEnabledLanguages] = useState<Language[]>([...SUPPORTED_LANGUAGES]);
  const [defaultLanguage, setDefaultLanguage] = useState<Language>('EN');
  const enabledLanguagesRef = useRef<Language[]>([...SUPPORTED_LANGUAGES]);
  const defaultLanguageRef = useRef<Language>('EN');
  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const demoModeRef = useRef<boolean>(demoMode);
  demoModeRef.current = demoMode;
  const lastDemoActivityWriteRef = useRef<number>(0);
  const [maps, setMaps] = useState<NetworkMap[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [mapCategories, setMapCategories] = useState<MapCategory[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [activeMap, setActiveMapState] = useState<NetworkMap | null>(null);
  const activeMapIdRef = useRef<string | null>(null);
  activeMapIdRef.current = activeMap?.id || null;
  const lastLocalMapMutationAtRef = useRef<number>(0);

  const initialStoredLang = localStorage.getItem('nettopo_lang');
  const hasStoredLangRef = useRef<boolean>(
    Boolean(initialStoredLang && (SUPPORTED_LANGUAGES as readonly string[]).includes(initialStoredLang.trim().toUpperCase()))
  );

  // Language state (local or user profile)
  const [language, setLanguage] = useState<Language>(() =>
    hasStoredLangRef.current ? (initialStoredLang!.trim().toUpperCase() as Language) : 'EN'
  );

  const applyLanguageConfig = useCallback((rawEnabled: unknown, rawDefault: unknown) => {
    const nextEnabled = normalizeEnabledLanguages(rawEnabled);
    const nextDefault = resolveAllowedLanguage(rawDefault, nextEnabled, nextEnabled[0]);
    enabledLanguagesRef.current = nextEnabled;
    defaultLanguageRef.current = nextDefault;
    setEnabledLanguages(nextEnabled);
    setDefaultLanguage(nextDefault);
    setLanguage((prev) => {
      const next = !hasStoredLangRef.current || !nextEnabled.includes(prev) ? nextDefault : prev;
      if (next !== prev || !localStorage.getItem('nettopo_lang')) {
        localStorage.setItem('nettopo_lang', next);
      }
      return next;
    });
    return { enabled: nextEnabled, defaultLang: nextDefault };
  }, []);

  useEffect(() => {
    fetch('/api/public-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.appName === 'string') {
          const isDemo = Boolean(data.demoMode);
          const idleMins =
            typeof data.demoIdleTimeoutMinutes === 'number' && Number.isFinite(data.demoIdleTimeoutMinutes) && data.demoIdleTimeoutMinutes > 0
              ? data.demoIdleTimeoutMinutes
              : DEFAULT_DEMO_IDLE_TIMEOUT_MINUTES;
          const tabCloseMins =
            typeof data.demoTabCloseTimeoutMinutes === 'number' && Number.isFinite(data.demoTabCloseTimeoutMinutes) && data.demoTabCloseTimeoutMinutes > 0
              ? data.demoTabCloseTimeoutMinutes
              : DEFAULT_DEMO_TAB_CLOSE_TIMEOUT_MINUTES;
          const repoUrl = typeof data.githubUrl === 'string' && data.githubUrl.trim() ? data.githubUrl.trim() : null;
          const isZabbixEnabled = typeof data.zabbixEnabled === 'boolean' ? data.zabbixEnabled : true;
          const langCfg = applyLanguageConfig(data.enabledLanguages, data.defaultLanguage);

          setDemoMode(isDemo);
          demoModeRef.current = isDemo;
          setDemoIdleTimeoutMinutes(idleMins);
          setDemoTabCloseTimeoutMinutes(tabCloseMins);
          setGithubUrl(repoUrl);
          setZabbixEnabled(isZabbixEnabled);
          setBranding({
            appName: data.appName,
            appShortName: data.appShortName || '',
            appSubtitle: data.appSubtitle || '',
            demoMode: isDemo,
            demoIdleTimeoutMinutes: isDemo ? idleMins : undefined,
            demoTabCloseTimeoutMinutes: isDemo ? tabCloseMins : undefined,
            githubUrl: repoUrl,
            zabbixEnabled: isZabbixEnabled,
            enabledLanguages: langCfg.enabled,
            defaultLanguage: langCfg.defaultLang,
          });

          // Enforce tab-close and idle expiration BEFORE restoring saved demo session
          if (isDemo) {
            const savedToken = localStorage.getItem('nettopo_token');
            if (savedToken) {
              const now = Date.now();
              const rawLastSeen = localStorage.getItem(DEMO_LAST_SEEN_KEY);
              const lastSeen = rawLastSeen ? Number(rawLastSeen) : NaN;
              const rawLastActivity = localStorage.getItem(DEMO_LAST_ACTIVITY_KEY);
              const lastActivity = rawLastActivity ? Number(rawLastActivity) : NaN;

              const expiredByTabClose =
                Number.isFinite(lastSeen) && lastSeen > 0 && now - lastSeen > tabCloseMins * 60_000;
              const expiredByIdle =
                Number.isFinite(lastActivity) && lastActivity > 0 && now - lastActivity > idleMins * 60_000;

              if (expiredByTabClose || expiredByIdle) {
                fetch('/api/auth/logout', {
                  method: 'POST',
                  headers: { Authorization: `Bearer ${savedToken}` }
                }).catch(() => {});
                localStorage.removeItem('nettopo_token');
                clearDemoSessionStorage();
                setToken(null);
                setUser(null);
              }
            }
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setConfigLoaded(true);
      });
  }, [applyLanguageConfig]);

  useEffect(() => {
    if (typeof document !== 'undefined' && branding.appName) {
      document.title = branding.appName;
    }
  }, [branding.appName]);

  const setActiveMap = useCallback((map: NetworkMap | null) => {
    const demoOverrides = demoMode ? loadDemoMapsOverride() : {};
    const resolvedMap = map && demoMode && demoOverrides[map.id] ? demoOverrides[map.id] : map;
    setActiveMapState(resolvedMap);
    activeMapIdRef.current = resolvedMap?.id || null;
    if (resolvedMap && token && !demoMode) {
      const fetchStartedAt = Date.now();
      fetch(`/api/maps/${resolvedMap.id}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((freshMap: NetworkMap | null) => {
          if (
            !freshMap ||
            freshMap.id !== activeMapIdRef.current ||
            lastLocalMapMutationAtRef.current > fetchStartedAt ||
            Date.now() - lastLocalMapMutationAtRef.current < 4000
          ) {
            return;
          }
          setActiveMapState(freshMap);
          setMaps((prev) => prev.map((m) => (m.id === freshMap.id ? freshMap : m)));
        })
        .catch(() => {});
    }
  }, [token, demoMode]);

  // Theme state
  const [theme, setTheme] = useState<ThemeMode>(
    (localStorage.getItem('nettopo_theme') as ThemeMode) || 'dark'
  );

  // Green UP status dot visibility (default: enabled)
  const [showGreenStatusIndicator, setShowGreenStatusIndicatorState] = useState<boolean>(() => {
    const saved = localStorage.getItem('nettopo_show_green_status');
    return saved === null ? true : saved !== 'false';
  });

  // Auto-fit map on open (per-browser localStorage only, default: enabled)
  const [autoFitMapOnOpen, setAutoFitMapOnOpenState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('nettopo_auto_fit_map_on_open');
      return saved === null ? true : saved !== 'false';
    } catch {
      return true;
    }
  });

  const setAutoFitMapOnOpen = useCallback((enabled: boolean) => {
    setAutoFitMapOnOpenState(enabled);
    try {
      localStorage.setItem('nettopo_auto_fit_map_on_open', String(enabled));
    } catch {
      // ignore storage errors
    }
  }, []);

  const getHighlightOverlapsStorageKey = useCallback((targetUser?: Pick<User, 'id' | 'username'> | null) => {
    const userKey = targetUser?.id || targetUser?.username;
    return userKey ? `trifle_maps_highlight_overlaps_${userKey}` : null;
  }, []);

  // Overlap highlighting on map canvas (per-user localStorage + backend sync, default: enabled)
  const [highlightOverlaps, setHighlightOverlapsState] = useState<boolean>(true);

  const syncHighlightOverlapsForUser = useCallback((targetUser: User | null | undefined) => {
    const storageKey = getHighlightOverlapsStorageKey(targetUser);
    if (targetUser && typeof targetUser.highlightOverlaps === 'boolean') {
      setHighlightOverlapsState(targetUser.highlightOverlaps);
      if (storageKey) {
        try {
          localStorage.setItem(storageKey, String(targetUser.highlightOverlaps));
        } catch {
          // ignore storage errors
        }
      }
      return;
    }
    if (storageKey) {
      try {
        const saved = localStorage.getItem(storageKey);
        setHighlightOverlapsState(saved === null ? true : saved !== 'false');
        return;
      } catch {
        // ignore storage errors
      }
    }
    setHighlightOverlapsState(true);
  }, [getHighlightOverlapsStorageKey]);

  const logout = useCallback(() => {
    const activeToken = tokenRef.current || localStorage.getItem('nettopo_token');
    if (activeToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeToken}` }
      }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setMaps([]);
    setActiveMapState(null);
    activeMapIdRef.current = null;
    setDevices([]);
    setGroups([]);
    setMapCategories([]);
    setHighlightOverlapsState(true);
    localStorage.removeItem('nettopo_token');
    clearDemoSessionStorage();
  }, []);

  // Fetch initial user and data
  const refreshData = useCallback(async (tokenOverride?: string) => {
    const activeToken = tokenOverride || token || localStorage.getItem('nettopo_token');
    if (!activeToken) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const meRes = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${activeToken}` },
        cache: 'no-store'
      });

      if (!meRes.ok) {
        setToken(null);
        localStorage.removeItem('nettopo_token');
        clearDemoSessionStorage();
        setUser(null);
        setLoading(false);
        return;
      }

      const meData = await meRes.json();
      setUser(meData.user);
      const isDemo = typeof meData.demoMode === 'boolean' ? meData.demoMode : demoMode;
      if (typeof meData.demoMode === 'boolean') {
        setDemoMode(meData.demoMode);
        demoModeRef.current = meData.demoMode;
      }
      if (typeof meData.demoIdleTimeoutMinutes === 'number' && Number.isFinite(meData.demoIdleTimeoutMinutes) && meData.demoIdleTimeoutMinutes > 0) {
        setDemoIdleTimeoutMinutes(meData.demoIdleTimeoutMinutes);
      }
      if (typeof meData.demoTabCloseTimeoutMinutes === 'number' && Number.isFinite(meData.demoTabCloseTimeoutMinutes) && meData.demoTabCloseTimeoutMinutes > 0) {
        setDemoTabCloseTimeoutMinutes(meData.demoTabCloseTimeoutMinutes);
      }
      if ('githubUrl' in meData) {
        setGithubUrl(typeof meData.githubUrl === 'string' && meData.githubUrl.trim() ? meData.githubUrl.trim() : null);
      }
      if (typeof meData.zabbixEnabled === 'boolean') {
        setZabbixEnabled(meData.zabbixEnabled);
      }
      const demoSettings = isDemo ? loadDemoSettingsOverride() : null;
      setGlobalSettings(demoSettings || meData.globalSettings);

      const langCfg = (meData.enabledLanguages || meData.defaultLanguage)
        ? applyLanguageConfig(
            meData.enabledLanguages ?? enabledLanguagesRef.current,
            meData.defaultLanguage ?? defaultLanguageRef.current
          )
        : { enabled: enabledLanguagesRef.current, defaultLang: defaultLanguageRef.current };

      // Apply language/theme from user profile (clamped to enabledLanguages)
      if (meData.user.language) {
        const resolvedUserLang = resolveAllowedLanguage(meData.user.language, langCfg.enabled, langCfg.defaultLang);
        setLanguage(resolvedUserLang);
        localStorage.setItem('nettopo_lang', resolvedUserLang);
        hasStoredLangRef.current = true;
      }
      if (meData.user.theme) {
        setTheme(meData.user.theme);
        localStorage.setItem('nettopo_theme', meData.user.theme);
      }
      if (typeof meData.user.showGreenStatusIndicator === 'boolean') {
        setShowGreenStatusIndicatorState(meData.user.showGreenStatusIndicator);
        localStorage.setItem('nettopo_show_green_status', String(meData.user.showGreenStatusIndicator));
      }
      syncHighlightOverlapsForUser(meData.user);

      // Fetch Maps, Groups, Map Categories, Devices
      const [mapsRes, groupsRes, categoriesRes, devicesRes] = await Promise.all([
        fetch('/api/maps', { headers: { Authorization: `Bearer ${activeToken}` }, cache: 'no-store' }),
        fetch('/api/groups', { headers: { Authorization: `Bearer ${activeToken}` }, cache: 'no-store' }),
        fetch('/api/map-categories', { headers: { Authorization: `Bearer ${activeToken}` }, cache: 'no-store' }),
        fetch('/api/devices', { headers: { Authorization: `Bearer ${activeToken}` }, cache: 'no-store' })
      ]);

      let fetchedCats: MapCategory[] = [];
      let fetchedGroups: Group[] = [];
      let fetchedMaps: NetworkMap[] = [];

      if (categoriesRes.ok) {
        const catData = await categoriesRes.json();
        fetchedCats = Array.isArray(catData) ? catData : [];
        setMapCategories(fetchedCats);
      }

      if (groupsRes.ok) {
        const grpData = await groupsRes.json();
        fetchedGroups = Array.isArray(grpData) ? grpData : [];
        setGroups(fetchedGroups);
      }

      if (devicesRes.ok) {
        const devData = await devicesRes.json();
        setDevices(Array.isArray(devData) ? devData : []);
      }

      if (mapsRes.ok) {
        const mapData = await mapsRes.json();
        const rawMaps: NetworkMap[] = Array.isArray(mapData) ? mapData : [];
        const demoMapOverrides = isDemo ? loadDemoMapsOverride() : {};
        fetchedMaps = isDemo
          ? rawMaps.map((m) => demoMapOverrides[m.id] || m)
          : rawMaps;
        setMaps(fetchedMaps);

        if (Array.isArray(fetchedMaps) && fetchedMaps.length > 0) {
          const userRole = rbacGetUserEffectiveRole(meData.user, fetchedGroups);

          const getTempEffectiveRole = (catId: string): CategoryAccess => {
            return rbacGetEffectiveCategoryAccess(meData.user, catId, fetchedGroups, fetchedCats);
          };

          const isMapAccessible = (m: NetworkMap): boolean => {
            return rbacGetEffectiveMapAccess(meData.user, m, fetchedGroups, fetchedCats) !== 'NO_ACCESS';
          };

          const savedId = localStorage.getItem('nettopo_active_map_id');
          let foundMap = savedId ? fetchedMaps.find((m: NetworkMap) => m.id === savedId) : null;

          if (foundMap && isMapAccessible(foundMap)) {
            setActiveMap(foundMap);
          } else {
            // Traverse down category tree matching Sidebar render order
            const rootCats = fetchedCats.filter(c => !c.parentId || !fetchedCats.some(p => p.id === c.parentId));

            const findFirstMap = (): NetworkMap | null => {
              const findInCat = (cat: MapCategory): NetworkMap | null => {
                const access = getTempEffectiveRole(cat.id);
                if (access === 'NO_ACCESS') return null;

                const childCats = fetchedCats.filter(c => c.parentId === cat.id);
                for (const child of childCats) {
                  const f = findInCat(child);
                  if (f) return f;
                }

                const catMaps = fetchedMaps.filter((m: NetworkMap) => m.categoryId === cat.id);
                if (catMaps.length > 0) return catMaps[0];
                return null;
              };

              for (const rc of rootCats) {
                const f = findInCat(rc);
                if (f) return f;
              }

              // Uncategorized maps
              const uncategorized = fetchedMaps.filter((m: NetworkMap) => {
                return !m.categoryId || m.categoryId === '' || m.categoryId === 'uncategorized' || !fetchedCats.some(c => c.id === m.categoryId);
              });
              if (['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(userRole)) {
                if (uncategorized.length > 0) return uncategorized[0];
              }

              return null;
            };

            const accessibleMaps = fetchedMaps.filter(isMapAccessible);
            const defaultMap = findFirstMap() || accessibleMaps[0] || (['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(userRole) ? fetchedMaps[0] : null);
            setActiveMap(defaultMap || null);
            if (defaultMap) {
              localStorage.setItem('nettopo_active_map_id', defaultMap.id);
            }
          }
        } else {
          setActiveMap(null);
        }
      }
    } catch (err) {
      console.error('Error refreshing data:', err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!configLoaded) return;
    refreshData();
  }, [configLoaded, refreshData]);

  // Persist activeMap changes to localStorage
  useEffect(() => {
    if (activeMap) {
      localStorage.setItem('nettopo_active_map_id', activeMap.id);
    }
  }, [activeMap]);

  // Apply CSS dark/light theme class to document body
  useEffect(() => {
    const root = document.documentElement;
    let activeTheme = theme;
    if (theme === 'system') {
      activeTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }

    if (activeTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Periodic polling refresh for live ping/device updates + focus/visibilitychange sync
  useEffect(() => {
    if (!token) return;
    const fetchDevices = () => {
      fetch('/api/devices', {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Background-Poll': '1'
        },
        cache: 'no-store'
      })
        .then(res => {
          if (res.status === 401) {
            logout();
            return null;
          }
          return res.ok ? res.json() : null;
        })
        .then(data => {
          if (Array.isArray(data)) setDevices(data);
        })
        .catch(() => {});
    };

    const interval = setInterval(fetchDevices, 10000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchDevices();
      }
    };
    window.addEventListener('focus', fetchDevices);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', fetchDevices);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [token, logout]);

  // Enforce Demo Mode auto-logout on user inactivity and tab-close heartbeat
  useEffect(() => {
    if (!configLoaded || !demoMode || !user || !token) return;

    const now = Date.now();
    try {
      const existingActivity = Number(localStorage.getItem(DEMO_LAST_ACTIVITY_KEY));
      if (!Number.isFinite(existingActivity) || existingActivity <= 0) {
        localStorage.setItem(DEMO_LAST_ACTIVITY_KEY, String(now));
        lastDemoActivityWriteRef.current = now;
      }
      localStorage.setItem(DEMO_LAST_SEEN_KEY, String(now));
    } catch {
      // ignore storage errors
    }

    const recordActivity = () => {
      const ts = Date.now();
      if (ts - lastDemoActivityWriteRef.current < DEMO_ACTIVITY_THROTTLE_MS) return;
      lastDemoActivityWriteRef.current = ts;
      try {
        localStorage.setItem(DEMO_LAST_ACTIVITY_KEY, String(ts));
      } catch {
        // ignore storage errors
      }
    };

    const touchLastSeen = () => {
      try {
        if (!localStorage.getItem('nettopo_token')) return;
        localStorage.setItem(DEMO_LAST_SEEN_KEY, String(Date.now()));
      } catch {
        // ignore storage errors
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'nettopo_token' && !e.newValue) {
        setToken(null);
        setUser(null);
        setMaps([]);
        setActiveMapState(null);
        activeMapIdRef.current = null;
        setDevices([]);
        setGroups([]);
        setMapCategories([]);
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = ['mousemove', 'mousedown', 'keydown', 'touchstart'];
    activityEvents.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));
    window.addEventListener('scroll', recordActivity, { passive: true, capture: true });
    window.addEventListener('pagehide', touchLastSeen);
    window.addEventListener('beforeunload', touchLastSeen);
    window.addEventListener('storage', handleStorage);

    const checkInterval = setInterval(() => {
      const currentTs = Date.now();
      touchLastSeen();
      try {
        const rawLastActivity = localStorage.getItem(DEMO_LAST_ACTIVITY_KEY);
        const lastActivity = rawLastActivity ? Number(rawLastActivity) : NaN;
        if (
          Number.isFinite(lastActivity) &&
          lastActivity > 0 &&
          currentTs - lastActivity > demoIdleTimeoutMinutes * 60_000
        ) {
          logout();
        }
      } catch {
        // ignore storage errors
      }
    }, DEMO_CHECK_INTERVAL_MS);

    return () => {
      clearInterval(checkInterval);
      activityEvents.forEach((evt) => window.removeEventListener(evt, recordActivity));
      window.removeEventListener('scroll', recordActivity, { capture: true });
      window.removeEventListener('pagehide', touchLastSeen);
      window.removeEventListener('beforeunload', touchLastSeen);
      window.removeEventListener('storage', handleStorage);
    };
  }, [configLoaded, demoMode, user, token, demoIdleTimeoutMinutes, logout]);

  const login = async (username: string, password: string) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });

      let data: any = {};
      try {
        data = await res.json();
      } catch {
        // Non-JSON response
      }

      if (!res.ok) {
        const t = getTranslation(language);
        const code = data?.code || data?.error || '';
        const extra = {
          remainingAttempts: typeof data?.remainingAttempts === 'number' ? data.remainingAttempts : undefined,
          attemptsUsed: typeof data?.attemptsUsed === 'number' ? data.attemptsUsed : undefined,
          maxAttempts: typeof data?.maxAttempts === 'number' ? data.maxAttempts : undefined,
          blocked: Boolean(data?.blocked || data?.isBlocked),
          blockType: data?.blockType as 'user' | 'ip' | undefined,
          remainingMinutes: typeof data?.remainingMinutes === 'number' ? data.remainingMinutes : undefined,
        };
        if (code && t?.apiErrors?.[code]) {
          return { success: false, error: t.apiErrors[code], ...extra };
        }
        if (code || data?.message) {
          return { success: false, error: translateApiError(data, t), ...extra };
        }
        if (data?.isBlocked || data?.blocked || res.status === 403) {
          return { success: false, error: t.apiErrors.ACCOUNT_BLOCKED, ...extra };
        }
        if (res.status === 401) {
          return { success: false, error: t.invalidCredentials, ...extra };
        }
        return { success: false, error: t.loginError || 'Authentication failed.', ...extra };
      }

      setToken(data.token);
      localStorage.setItem('nettopo_token', data.token);
      if (demoModeRef.current) {
        const loginTs = Date.now();
        lastDemoActivityWriteRef.current = loginTs;
        try {
          localStorage.setItem(DEMO_LAST_ACTIVITY_KEY, String(loginTs));
          localStorage.setItem(DEMO_LAST_SEEN_KEY, String(loginTs));
        } catch {
          // ignore storage errors
        }
      }
      setUser(data.user);
      if (data.user.language) {
        const resolvedUserLang = resolveAllowedLanguage(
          data.user.language,
          enabledLanguagesRef.current,
          defaultLanguageRef.current
        );
        setLanguage(resolvedUserLang);
        localStorage.setItem('nettopo_lang', resolvedUserLang);
        hasStoredLangRef.current = true;
      }
      if (data.user.theme) {
        setTheme(data.user.theme);
        localStorage.setItem('nettopo_theme', data.user.theme);
      }
      if (typeof data.user.showGreenStatusIndicator === 'boolean') {
        setShowGreenStatusIndicatorState(data.user.showGreenStatusIndicator);
        localStorage.setItem('nettopo_show_green_status', String(data.user.showGreenStatusIndicator));
      }
      syncHighlightOverlapsForUser(data.user);

      await refreshData(data.token);
      return { success: true };
    } catch {
      return { success: false, error: getTranslation(language).serverConnectionError };
    }
  };

  const updateLocalMap = (updatedMap: NetworkMap) => {
    lastLocalMapMutationAtRef.current = Date.now();
    setActiveMapState(updatedMap);
    activeMapIdRef.current = updatedMap.id;
    setMaps((prev) => prev.map((m) => (m.id === updatedMap.id ? updatedMap : m)));
    if (demoMode) {
      saveDemoMapOverride(updatedMap);
    }
  };

  const saveDemoSettingsLocal = (nextSettings: GlobalSettings) => {
    setGlobalSettings(nextSettings);
    if (demoMode) {
      saveDemoSettingsOverride(nextSettings);
    }
  };

  const updatePreferences = async (newTheme?: ThemeMode, newLang?: Language, hideSelectionHint?: boolean) => {
    const updatedTheme = newTheme || theme;
    const updatedLang = resolveAllowedLanguage(
      newLang || language,
      enabledLanguagesRef.current,
      defaultLanguageRef.current
    );

    setTheme(updatedTheme);
    setLanguage(updatedLang);
    localStorage.setItem('nettopo_theme', updatedTheme);
    localStorage.setItem('nettopo_lang', updatedLang);
    hasStoredLangRef.current = true;

    if (token && user && !demoMode) {
      try {
        const res = await fetch('/api/auth/preferences', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            theme: updatedTheme,
            language: updatedLang,
            hideSelectionHint: typeof hideSelectionHint === 'boolean' ? hideSelectionHint : user.hideSelectionHint,
            showGreenStatusIndicator,
            highlightOverlaps
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setUser(data.user);
          }
        }
      } catch (err) {
        console.error('Failed saving preference to backend:', err);
      }
    }
  };

  const setShowGreenStatusIndicator = async (show: boolean) => {
    setShowGreenStatusIndicatorState(show);
    localStorage.setItem('nettopo_show_green_status', String(show));

    if (token && user && !demoMode) {
      try {
        const res = await fetch('/api/auth/preferences', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            theme,
            language,
            hideSelectionHint: user.hideSelectionHint,
            showGreenStatusIndicator: show,
            highlightOverlaps
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setUser(data.user);
          }
        }
      } catch (err) {
        console.error('Failed saving green status indicator preference to backend:', err);
      }
    }
  };

  const setHighlightOverlaps = async (enabled: boolean) => {
    setHighlightOverlapsState(enabled);
    const storageKey = getHighlightOverlapsStorageKey(user);
    if (storageKey) {
      try {
        localStorage.setItem(storageKey, String(enabled));
      } catch {
        // ignore storage errors
      }
    }

    if (token && user && !demoMode) {
      try {
        const res = await fetch('/api/auth/preferences', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            theme,
            language,
            hideSelectionHint: user.hideSelectionHint,
            showGreenStatusIndicator,
            highlightOverlaps: enabled
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setUser(data.user);
          }
        }
      } catch (err) {
        console.error('Failed saving overlap highlight preference to backend:', err);
      }
    }
  };

  // Role hierarchy priority ranking (higher number = higher permission)
  const ROLE_PRIORITY: Record<UserRole, number> = {
    SUPER_ADMIN: 6,
    ADMIN: 5,
    MAPS_ADMIN: 4,
    MAPS_OPERATOR: 3,
    GROUP_MANAGER: 2,
    GROUP_VIEWER: 1,
    NO_ACCESS: 0
  };

  // Helper: Get user's effective system role derived from their effective groups
  const getUserEffectiveRole = (u: User | null): UserRole => {
    return rbacGetUserEffectiveRole(u, groups);
  };

  // Category access evaluation helper (strictly per-category)
  const getEffectiveCategoryAccess = (categoryId: string): CategoryAccess => {
    return rbacGetEffectiveCategoryAccess(user, categoryId, groups, mapCategories);
  };

  const getEffectiveRole = (categoryId: string): CategoryAccess => {
    return getEffectiveCategoryAccess(categoryId);
  };

  const getCategoryAccess = (categoryId: string): CategoryAccess => {
    return getEffectiveCategoryAccess(categoryId);
  };

  const canUserAccessMap = (mapId: string, requiredPermission: 'RO' | 'RW'): boolean => {
    const map = maps.find(m => m.id === mapId);
    if (!map) return false;

    const access = rbacGetEffectiveMapAccess(user, map, groups, mapCategories);
    if (requiredPermission === 'RO') {
      return access === 'RO' || access === 'RW';
    } else {
      return access === 'RW';
    }
  };

  // RBAC Permission checks according to user role hierarchy and per-category permissions
  const canEditMap = (map?: NetworkMap | null) => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    if (['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(role)) return true;
    if (['MAPS_OPERATOR', 'GROUP_VIEWER', 'NO_ACCESS'].includes(role)) return false;
    if (!map) {
      return mapCategories.some(c => getEffectiveCategoryAccess(c.id) === 'RW');
    }
    return rbacGetEffectiveMapAccess(user, map, groups, mapCategories) === 'RW';
  };

  const canCreateMap = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    if (['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(role)) return true;
    if (role === 'GROUP_MANAGER') {
      return mapCategories.some(c => getEffectiveCategoryAccess(c.id) === 'RW');
    }
    return false;
  };

  const canManageUsers = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return ['SUPER_ADMIN', 'ADMIN', 'GROUP_MANAGER'].includes(role);
  };

  const canManageGroups = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return ['SUPER_ADMIN', 'ADMIN'].includes(role);
  };

  const canCreateCategory = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return ['SUPER_ADMIN', 'ADMIN'].includes(role);
  };

  const canViewDevices = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return role !== 'NO_ACCESS';
  };

  const canEditDevices = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return ['SUPER_ADMIN', 'ADMIN'].includes(role);
  };

  const canAddCustomers = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return ['SUPER_ADMIN', 'ADMIN', 'GROUP_MANAGER'].includes(role);
  };

  const canSyncDevices = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return ['SUPER_ADMIN', 'ADMIN'].includes(role);
  };

  const canViewSettings = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return role === 'SUPER_ADMIN';
  };

  const canViewLogs = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    return ['SUPER_ADMIN', 'ADMIN'].includes(role);
  };

  const canChangePassword = () => {
    if (!user) return false;
    const role = getUserEffectiveRole(user);
    if (role === 'SUPER_ADMIN' || user.username === 'superadmin') return true;
    return !user.passwordChangeForbidden;
  };

  const globalShowGreenIndicator = globalSettings?.globalShowGreenIndicator !== false;

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        language,
        enabledLanguages,
        defaultLanguage,
        theme,
        globalShowGreenIndicator,
        showGreenStatusIndicator,
        setShowGreenStatusIndicator,
        autoFitMapOnOpen,
        setAutoFitMapOnOpen,
        highlightOverlaps,
        setHighlightOverlaps,
        globalSettings,
        saveDemoSettingsLocal,
        branding,
        demoMode,
        githubUrl,
        zabbixEnabled,
        maps,
        groups,
        mapCategories,
        devices,
        setDevices,
        activeMap,
        setActiveMap,
        updateLocalMap,
        login,
        logout,
        updatePreferences,
        refreshData,
        getCategoryAccess,
        getEffectiveCategoryAccess,
        getEffectiveRole,
        canUserAccessMap,
        canEditMap,
        canCreateMap,
        canManageUsers,
        canManageGroups,
        canCreateCategory,
        canViewDevices,
        canEditDevices,
        canAddCustomers,
        canSyncDevices,
        canViewSettings,
        canViewLogs,
        canChangePassword
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
