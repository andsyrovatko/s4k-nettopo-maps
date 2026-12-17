import React, { useState, useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { NetworkMapCanvas } from './components/NetworkMapCanvas';
import { LoginPage } from './components/LoginPage';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { Map, Loader2 } from 'lucide-react';
import { DemoBanner } from './components/DemoBanner';
import { getTranslation } from './i18n';
import { checkIsMobileViewport } from './utils/useIsMobile';
import {
  CanvasElementsThemeMode,
  getCanvasElementsThemeStorageKey,
  resolveInitialCanvasElementsTheme,
} from './utils/canvasTheme';
import { Device } from './types';

const MainLayout: React.FC = () => {
  const { user, loading, activeMap, updateLocalMap, getEffectiveCategoryAccess, branding, demoMode, githubUrl, language } = useAuth();
  const t = getTranslation(language);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => !checkIsMobileViewport());
  const batchAddDevicesRef = useRef<((devs: Device[]) => void) | null>(null);
  const [canvasElementsTheme, setCanvasElementsTheme] = useState<CanvasElementsThemeMode>(() =>
    activeMap ? resolveInitialCanvasElementsTheme(user?.id, activeMap) : 'auto'
  );

  useEffect(() => {
    if (activeMap) {
      setCanvasElementsTheme(resolveInitialCanvasElementsTheme(user?.id, activeMap));
    } else {
      setCanvasElementsTheme('auto');
    }
  }, [user?.id, activeMap?.id]);

  const handleCanvasElementsThemeChange = (mode: CanvasElementsThemeMode) => {
    setCanvasElementsTheme(mode);
    if (activeMap && typeof window !== 'undefined') {
      try {
        localStorage.setItem(getCanvasElementsThemeStorageKey(user?.id, activeMap.id), mode);
      } catch {
        // ignore storage errors
      }
    }
  };

  useEffect(() => {
    if (!user?.id) return;
    try {
      const savedCollapsed = localStorage.getItem(`nettopo_maps_sidebar_collapsed_${user.id}`);
      if (savedCollapsed === 'true') {
        setIsSidebarOpen(false);
      } else if (savedCollapsed === 'false') {
        setIsSidebarOpen(!checkIsMobileViewport());
      }
    } catch {}
  }, [user?.id]);

  const setSidebarOpenPersisted = (nextOpen: boolean | ((prev: boolean) => boolean)) => {
    setIsSidebarOpen(prev => {
      const resolved = typeof nextOpen === 'function' ? nextOpen(prev) : nextOpen;
      if (user?.id) {
        try {
          localStorage.setItem(`nettopo_maps_sidebar_collapsed_${user.id}`, String(!resolved));
        } catch {}
      }
      return resolved;
    });
  };

  useEffect(() => {
    const resetScroll = () => {
      window.scrollTo(0, 0);
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    };

    const handleResize = () => {
      resetScroll();
      if (checkIsMobileViewport()) {
        setIsSidebarOpen(false);
      } else {
        const isCollapsed = user?.id
          ? (() => {
              try {
                return localStorage.getItem(`nettopo_maps_sidebar_collapsed_${user.id}`) === 'true';
              } catch {
                return false;
              }
            })()
          : false;
        if (!isCollapsed) {
          setIsSidebarOpen(true);
        }
      }
    };

    const handleOrientationChange = () => {
      resetScroll();
      setTimeout(resetScroll, 50);
      handleResize();
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleOrientationChange);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleOrientationChange);
    };
  }, [user?.id]);

  if (loading && !user) {
    // Only show full-screen loader on initial boot when a saved token exists
    const hasSavedToken = typeof localStorage !== 'undefined' && !!localStorage.getItem('nettopo_token');
    if (hasSavedToken) {
      return (
        <div className="h-[100dvh] w-full overflow-hidden bg-[#0f172a] flex flex-col items-center justify-center text-slate-400 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
          <span className="text-xs font-mono">{branding.appName ? `Loading ${branding.appName}...` : 'Loading...'}</span>
        </div>
      );
    }
  }

  if (!user) {
    return <LoginPage />;
  }

  if (loading) {
    return (
      <div className="h-[100dvh] w-full overflow-hidden bg-[#0f172a] flex flex-col items-center justify-center text-slate-400 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        <span className="text-xs font-mono">{branding.appName ? `Loading ${branding.appName}...` : 'Loading...'}</span>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-slate-100 dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 font-sans">
      {demoMode && (
        <DemoBanner
          text={t.demoModeBanner || 'Live Demo Mode — Sandbox environment. Changes are saved locally for this session only.'}
          githubUrl={githubUrl}
          className="z-40"
        />
      )}
      <Header
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setSidebarOpenPersisted(prev => !prev)}
        canvasElementsTheme={canvasElementsTheme}
        onCanvasElementsThemeChange={handleCanvasElementsThemeChange}
      />
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <Sidebar
          isOpen={isSidebarOpen}
          onCloseMobile={() => setIsSidebarOpen(false)}
          onBatchAddDevices={(devs) => batchAddDevicesRef.current?.(devs)}
        />
        <main className="flex-1 min-h-0 flex flex-col bg-slate-100 dark:bg-slate-900 relative min-w-0 overflow-hidden">
          {activeMap ? (() => {
            const isGlobalMapAdmin = Boolean(user && ['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(user.role));
            const canEditCurrentMap = isGlobalMapAdmin || Boolean(
              activeMap.categoryId &&
              activeMap.categoryId !== 'uncategorized' &&
              getEffectiveCategoryAccess(activeMap.categoryId) === 'RW'
            );
            return (
            <ErrorBoundary isCanvasOnly fallbackTitle="Помилка завантаження карти">
              <NetworkMapCanvas
                map={activeMap}
                canEdit={canEditCurrentMap}
                canvasElementsTheme={canvasElementsTheme}
                onCanvasElementsThemeChange={handleCanvasElementsThemeChange}
                onUpdateMap={(updatedMap) => {
                  updateLocalMap(updatedMap);
                }}
                onRegisterBatchAdd={(fn) => {
                  batchAddDevicesRef.current = fn;
                }}
              />
            </ErrorBoundary>
            );
          })() : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-500 space-y-4 select-none">
              <div className="w-16 h-16 rounded-2xl bg-slate-200 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700/80 flex items-center justify-center shadow-lg shadow-indigo-500/10">
                <Map className="w-8 h-8 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">Оберіть карту мережі</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm">
                  Оберіть існуючу карту у списку ліворуч або створіть нову карту для вашого підрозділу.
                </p>
              </div>
              {!isSidebarOpen && (
                <button
                  type="button"
                  onClick={() => setSidebarOpenPersisted(true)}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-indigo-500/20 transition-all flex items-center gap-2 cursor-pointer"
                >
                  <span>Відкрити список карт</span>
                </button>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary fallbackTitle="Network Topology Platform">
      <AuthProvider>
        <MainLayout />
      </AuthProvider>
    </ErrorBoundary>
  );
}
