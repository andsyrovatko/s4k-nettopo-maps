import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { getTranslation } from '../i18n';
import { Language } from '../types';
import { CanvasElementsThemeMode } from '../utils/canvasTheme';
import { VERSION } from '../version';
import { PasswordModal } from './modals/PasswordModal';
import { SettingsModal } from './modals/SettingsModal';
import { AccessManagementModal } from './modals/AccessManagementModal';
import { LogsModal } from './modals/LogsModal';
import { CategoriesManagementModal } from './modals/CategoriesManagementModal';
import { WhatsNewModal } from './modals/WhatsNewModal';
import { ReadmeModal } from './modals/ReadmeModal';
import {
  RefreshCw, Sun, Moon, Monitor, Globe, ChevronDown, Check, User as UserIcon, LogOut,
  Settings, Lock, Map, PanelLeft, Folder, Users, FileText, Layers, ShieldCheck, MoreVertical, Maximize
} from 'lucide-react';

const LANGUAGE_NATIVE_NAMES: Record<Language, string> = {
  UA: 'Українська',
  EN: 'English',
  RU: 'Русский',
  PL: 'Polski',
  ES: 'Español',
  DE: 'Deutsch',
};

const BETA_LANGUAGES = new Set<Language>(['PL', 'ES', 'DE']);

interface HeaderProps {
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
  canvasElementsTheme?: CanvasElementsThemeMode;
  onCanvasElementsThemeChange?: (mode: CanvasElementsThemeMode) => void;
}

export const Header: React.FC<HeaderProps> = ({
  onToggleSidebar,
  isSidebarOpen,
  canvasElementsTheme = 'auto',
  onCanvasElementsThemeChange,
}) => {
  const { user, language, enabledLanguages, theme, activeMap, logout, updatePreferences, refreshData, token, branding, canViewSettings, canViewLogs, canSyncDevices, canManageGroups, canManageUsers, globalShowGreenIndicator, showGreenStatusIndicator, setShowGreenStatusIndicator, autoFitMapOnOpen, setAutoFitMapOnOpen, highlightOverlaps, setHighlightOverlaps } = useAuth();
  const t = getTranslation(language);

  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isLogsModalOpen, setIsLogsModalOpen] = useState(false);
  const [isCategoriesModalOpen, setIsCategoriesModalOpen] = useState(false);
  const [isAccessModalOpen, setIsAccessModalOpen] = useState(false);
  const [isWhatsNewModalOpen, setIsWhatsNewModalOpen] = useState(false);
  const [isReadmeModalOpen, setIsReadmeModalOpen] = useState(false);
  const [accessModalInitialTab, setAccessModalInitialTab] = useState<'users' | 'groups' | 'ip'>('users');
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [langMenuPos, setLangMenuPos] = useState<{ top: number; right: number }>({ top: 56, right: 16 });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);
  const langButtonRef = useRef<HTMLButtonElement>(null);
  const langDropdownRef = useRef<HTMLDivElement>(null);

  const updateLangMenuPosition = useCallback(() => {
    if (!langButtonRef.current) return;
    const rect = langButtonRef.current.getBoundingClientRect();
    setLangMenuPos({
      top: rect.bottom + 8,
      right: Math.max(8, window.innerWidth - rect.right),
    });
  }, []);

  useEffect(() => {
    if (!langMenuOpen) return;
    updateLangMenuPosition();

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        langMenuRef.current &&
        !langMenuRef.current.contains(target) &&
        (!langDropdownRef.current || !langDropdownRef.current.contains(target))
      ) {
        setLangMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLangMenuOpen(false);
      }
    };
    const handleReposition = () => updateLangMenuPosition();

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [langMenuOpen, updateLangMenuPosition]);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await fetch('/api/sync/run', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      await refreshData();
    } catch (err) {
      console.error('Sync failed', err);
    } finally {
      setSyncing(false);
    }
  };

  const cycleTheme = () => {
    const modes: ('dark' | 'light' | 'system')[] = ['dark', 'light', 'system'];
    const nextIndex = (modes.indexOf(theme) + 1) % modes.length;
    updatePreferences(modes[nextIndex], language);
  };

  return (
    <>
      <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2.5 xl:px-4 flex items-center justify-between shrink-0 sticky top-0 z-40 overflow-visible shadow-xs text-slate-800 dark:text-slate-100">
        {/* Left: Branding & Active Map */}
        <div className="flex items-center gap-2 xl:gap-3 min-w-0 flex-1 mr-2 xl:mr-3">
          {onToggleSidebar && (
            <button
              onClick={onToggleSidebar}
              title="Переключити панель"
              className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors shrink-0 cursor-pointer"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsReadmeModalOpen(true)}
              title={t.projectDocumentation || 'Project Documentation (README)'}
              className="w-8 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:scale-95 flex items-center justify-center font-bold text-white shadow-md shadow-indigo-500/20 shrink-0 cursor-pointer transition-all"
            >
              {branding.appShortName}
            </button>
            <div className="hidden sm:flex flex-col justify-center">
              <div className="flex items-center gap-2 leading-tight">
                <span className="font-bold text-sm tracking-wide text-slate-900 dark:text-slate-100 whitespace-nowrap">{branding.appName}</span>
                <button
                  type="button"
                  onClick={() => setIsWhatsNewModalOpen(true)}
                  title={language === 'UA' ? 'Що нового' : language === 'RU' ? 'Что нового' : "What's New"}
                  className="hidden lg:inline-flex text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 hover:border-indigo-500/40 text-indigo-600 dark:text-indigo-300 font-semibold leading-none cursor-pointer transition-colors"
                >
                  {VERSION}
                </button>
              </div>
              <span className="hidden 2xl:inline text-[10px] text-slate-500 dark:text-slate-400 font-medium tracking-tight mt-0.5 whitespace-nowrap">
                {branding.appSubtitle}
              </span>
            </div>
          </div>

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block shrink-0" />

          {activeMap && (
            <div className="flex items-center gap-1.5 sm:gap-2 px-2 xl:px-3 py-1 bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 min-w-0 max-w-[140px] sm:max-w-[200px] lg:max-w-[170px] xl:max-w-[260px] 2xl:max-w-md">
              <Map className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
              <span className="truncate min-w-0">{activeMap.name}</span>
            </div>
          )}
        </div>

        {/* Right: Mobile/Tablet (< lg) Compact Menu Button */}
        <div className="flex lg:hidden items-center gap-1.5 shrink-0 relative">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Menu"
            className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {mobileMenuOpen && (
            <div
              className="fixed inset-0 z-40"
              onClick={() => setMobileMenuOpen(false)}
            />
          )}

          {mobileMenuOpen && (
            <div className="absolute right-0 top-11 w-72 max-h-[80dvh] overflow-y-auto overscroll-contain bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-2xl py-2 z-50 text-xs text-slate-800 dark:text-slate-100">
              <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 mb-1 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-slate-200 truncate">{user?.name || user?.username}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">@{user?.username} ({user?.role})</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setIsWhatsNewModalOpen(true);
                  }}
                  className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-300 font-semibold shrink-0 cursor-pointer"
                >
                  {VERSION}
                </button>
              </div>

              {/* Theme Switcher */}
              <div className="px-3 py-2 flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400 font-medium">{t.theme || 'Theme'}</span>
                <div className="flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
                  <button onClick={() => updatePreferences('dark', language)} className={`p-1.5 rounded ${theme === 'dark' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}><Moon className="w-3.5 h-3.5" /></button>
                  <button onClick={() => updatePreferences('light', language)} className={`p-1.5 rounded ${theme === 'light' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}><Sun className="w-3.5 h-3.5" /></button>
                  <button onClick={() => updatePreferences('system', language)} className={`p-1.5 rounded ${theme === 'system' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}><Monitor className="w-3.5 h-3.5" /></button>
                </div>
              </div>

              {/* Map Elements Theme Switcher (shown on mobile < 768px when a map is open) */}
              {activeMap && onCanvasElementsThemeChange && (
                <div
                  title={t.canvasElementsThemeTooltip || 'Theme for nodes and badges on the current map only: Auto (follow UI) / Light / Dark'}
                  className="md:hidden px-3 py-2 flex items-center justify-between gap-2"
                >
                  <span className="text-slate-600 dark:text-slate-400 font-medium truncate">
                    {t.canvasElementsThemeMobileLabel || 'Map Elements'}
                  </span>
                  <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 shrink-0">
                    {(
                      [
                        { id: 'auto', label: t.canvasElementsThemeAuto || 'Auto', icon: Monitor },
                        { id: 'light', label: t.canvasElementsThemeLight || 'Light', icon: Sun },
                        { id: 'dark', label: t.canvasElementsThemeDark || 'Dark', icon: Moon },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => {
                      const active = canvasElementsTheme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onCanvasElementsThemeChange(id)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Language Switcher */}
              {enabledLanguages.length > 1 && (
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400 font-medium flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5" />
                    <span>{t.language || 'Language'}</span>
                  </span>
                  <div className="flex flex-wrap justify-end items-center gap-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 text-[11px]">
                    {enabledLanguages.map((lng) => (
                      <button
                        key={lng}
                        onClick={() => updatePreferences(theme, lng)}
                        className={`px-2 py-1 rounded font-medium ${language === lng ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}
                      >
                        {lng}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

              {canSyncDevices() && (
                <button
                  onClick={() => { setMobileMenuOpen(false); handleManualSync(); }}
                  disabled={syncing}
                  className="w-full text-left px-3 py-2.5 text-indigo-600 dark:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 font-medium"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? t.syncing : t.syncNow}</span>
                </button>
              )}

              {canViewLogs() && (
                <button
                  onClick={() => { setMobileMenuOpen(false); setIsLogsModalOpen(true); }}
                  className="w-full text-left px-3 py-2.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <FileText className="w-4 h-4" />
                  <span>{t.logs || 'Logs'}</span>
                </button>
              )}

              {canViewSettings() && (
                <button
                  onClick={() => { setMobileMenuOpen(false); setIsSettingsModalOpen(true); }}
                  className="w-full text-left px-3 py-2.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Settings className="w-4 h-4" />
                  <span>{t.settings}</span>
                </button>
              )}

              {canManageGroups() && (
                <button
                  onClick={() => { setMobileMenuOpen(false); setIsCategoriesModalOpen(true); }}
                  className="w-full text-left px-3 py-2.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Layers className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                  <span>{language === 'UA' ? 'Категорії карт' : language === 'RU' ? 'Категории карт' : 'Map Categories'}</span>
                </button>
              )}

              {(canManageUsers() || canManageGroups()) && (
                <button
                  onClick={() => { setMobileMenuOpen(false); setAccessModalInitialTab('users'); setIsAccessModalOpen(true); }}
                  className="w-full text-left px-3 py-2.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Users className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                  <span>{t.accessManagement || (language === 'UA' ? 'Керування доступом' : language === 'RU' ? 'Управление доступом' : 'Access Management')}</span>
                </button>
              )}

              <button
                onClick={() => { setMobileMenuOpen(false); setIsPasswordModalOpen(true); }}
                className="w-full text-left px-3 py-2.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>{t.changePassword}</span>
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

              <button
                onClick={() => { setMobileMenuOpen(false); logout(); }}
                className="w-full text-left px-3 py-2.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 flex items-center gap-2 font-medium"
              >
                <LogOut className="w-4 h-4" />
                <span>{t.logout}</span>
              </button>
            </div>
          )}
        </div>

        {/* Right: Desktop (>= lg) Quick actions & user menu */}
        <div className="hidden lg:flex items-center gap-1.5 xl:gap-2 shrink-0 overflow-visible py-1">
          {/* Quick Remote Sync button - visible only for users with sync capability */}
          {canSyncDevices() && (
            <button
              onClick={handleManualSync}
              disabled={syncing}
              title={t.syncNow}
              className="flex items-center gap-1.5 px-2 xl:px-2.5 py-1.5 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 rounded-lg text-xs font-medium transition-all shadow-xs shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden 2xl:inline">{syncing ? t.syncing : t.syncNow}</span>
            </button>
          )}

          {/* Theme Switcher with explicit buttons */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 rounded-lg p-0.5 text-[11px] shrink-0">
            <button
              onClick={() => updatePreferences('dark', language)}
              title="Dark"
              className={`p-1 rounded font-medium flex items-center gap-1 ${
                theme === 'dark' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => updatePreferences('light', language)}
              title="Light"
              className={`p-1 rounded font-medium flex items-center gap-1 ${
                theme === 'light' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => updatePreferences('system', language)}
              title="System"
              className={`p-1 rounded font-medium flex items-center gap-1 ${
                theme === 'system' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Language Dropdown Selector */}
          {enabledLanguages.length > 1 && (
            <div ref={langMenuRef} className="relative shrink-0">
              <button
                ref={langButtonRef}
                type="button"
                onClick={() => setLangMenuOpen((prev) => !prev)}
                aria-haspopup="listbox"
                aria-expanded={langMenuOpen}
                title={t.language || 'Language'}
                className="flex items-center gap-1.5 px-2 py-1.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium transition-colors shrink-0 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span className="font-semibold tracking-wide">{language}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 transition-transform duration-150 ${
                    langMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {langMenuOpen &&
                createPortal(
                  <div
                    ref={langDropdownRef}
                    role="listbox"
                    aria-label={t.language || 'Language'}
                    style={{
                      position: 'fixed',
                      top: `${langMenuPos.top}px`,
                      right: `${langMenuPos.right}px`,
                    }}
                    className="w-48 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-2xl py-1.5 z-[9999] text-xs text-slate-800 dark:text-slate-100"
                  >
                    {enabledLanguages.map((lng) => {
                      const isActive = language === lng;
                      const isBeta = BETA_LANGUAGES.has(lng);
                      return (
                        <button
                          key={lng}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onClick={() => {
                            setLangMenuOpen(false);
                            if (!isActive) {
                              updatePreferences(theme, lng);
                            }
                          }}
                          className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[11px] font-bold w-5 shrink-0">{lng}</span>
                            <span className="truncate">{LANGUAGE_NATIVE_NAMES[lng] || lng}</span>
                            {isBeta && (
                              <span className="px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 leading-none shrink-0">
                                beta
                              </span>
                            )}
                          </div>
                          {isActive && (
                            <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>,
                  document.body
                )}
            </div>
          )}

          {/* Logs button - available for SuperAdmin/Admin */}
          {canViewLogs() && (
            <button
              onClick={() => setIsLogsModalOpen(true)}
              title={t.logs || "Логи"}
              className="p-1.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
            </button>
          )}

          {/* Settings button - only for SuperAdmin */}
          {canViewSettings() && (
            <button
              onClick={() => setIsSettingsModalOpen(true)}
              title={t.settings}
              className="p-1.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 rounded-lg transition-colors shrink-0"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}

          {/* Map Categories management button */}
          {canManageGroups() && (
            <button
              onClick={() => setIsCategoriesModalOpen(true)}
              title={language === 'UA' ? 'Категорії карт' : (language === 'RU' ? 'Категории карт' : 'Map Categories')}
              className="p-1.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <Layers className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            </button>
          )}

          {/* Unified Access Management button (Users, Groups, IP security) */}
          {(canManageUsers() || canManageGroups()) && (
            <button
              onClick={() => {
                setAccessModalInitialTab('users');
                setIsAccessModalOpen(true);
              }}
              title={t.accessManagement || (language === 'UA' ? "Керування доступом (Користувачі, Групи, IP)" : language === 'RU' ? "Управление доступом (Пользователи, Группы, IP)" : "Access Management (Users, Groups, IP)")}
              className="p-1.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <Users className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            </button>
          )}

          {/* User profile menu */}
          <div className="relative shrink-0">
            <button
              onClick={() => setUserMenuOpen(!userMenuOpen)}
              className="flex items-center gap-2 pl-2 pr-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/80 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 rounded-lg text-xs text-indigo-900 dark:text-indigo-200 font-semibold transition-colors shrink-0 shadow-xs"
            >
              <div className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-[11px] shadow-xs">
                {user?.username.substring(0, 2).toUpperCase()}
              </div>
              <span className="inline-block max-w-[80px] xl:max-w-[120px] truncate">{user?.name || user?.username}</span>
            </button>

            {userMenuOpen && (
              <div
                className="fixed inset-0 z-40"
                onClick={() => setUserMenuOpen(false)}
                onContextMenu={() => setUserMenuOpen(false)}
              />
            )}

            {userMenuOpen && (
              <div
                className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-2xl py-1.5 z-50 text-xs text-slate-800 dark:text-slate-100"
                onClick={() => setUserMenuOpen(false)}
              >
                <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 mb-1">
                  <div className="font-semibold text-slate-900 dark:text-slate-200">{user?.name}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">@{user?.username} ({user?.role})</div>
                </div>

                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!globalShowGreenIndicator) return;
                    setShowGreenStatusIndicator(!showGreenStatusIndicator);
                  }}
                  title={
                    !globalShowGreenIndicator
                      ? (t.disabledGloballyByAdmin || 'Disabled globally by administrator')
                      : (t.showGreenStatusIndicatorHint || 'Hide green UP dots inside nodes to save space (red alert dots always remain visible)')
                  }
                  className={`px-3 py-2 flex items-center justify-between gap-2 select-none ${
                    globalShowGreenIndicator
                      ? 'hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
                      : 'opacity-50 cursor-not-allowed'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="rounded-full shrink-0"
                      style={{
                        width: '5px',
                        height: '5px',
                        backgroundColor: globalShowGreenIndicator && showGreenStatusIndicator ? '#10b981' : '#64748b',
                      }}
                    />
                    <div className="min-w-0">
                      <span className="text-slate-700 dark:text-slate-300 leading-snug block">
                        {t.showGreenStatusIndicator || 'Show green status indicator'}
                      </span>
                      {!globalShowGreenIndicator && (
                        <span className="block text-[10px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                          {t.disabledGloballyByAdmin || 'Disabled globally by administrator'}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!globalShowGreenIndicator}
                    aria-checked={globalShowGreenIndicator && showGreenStatusIndicator}
                    className={`relative inline-flex h-4 w-7 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                      globalShowGreenIndicator ? 'cursor-pointer' : 'cursor-not-allowed'
                    } ${
                      globalShowGreenIndicator && showGreenStatusIndicator ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-sm transition duration-200 ease-in-out ${
                        globalShowGreenIndicator && showGreenStatusIndicator ? 'translate-x-3' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setAutoFitMapOnOpen(!autoFitMapOnOpen);
                  }}
                  title={t.autoFitMapOnOpenHint || 'Automatically fit the entire map to the viewport when opening or switching maps (saved per browser)'}
                  className="px-3 py-2 flex items-center justify-between gap-2 select-none hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Maximize
                      className={`w-3.5 h-3.5 shrink-0 ${
                        autoFitMapOnOpen ? 'text-emerald-500 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <span className="text-slate-700 dark:text-slate-300 leading-snug block">
                      {t.autoFitMapOnOpen || 'Auto-fit map on open'}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoFitMapOnOpen}
                    className={`relative inline-flex h-4 w-7 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                      autoFitMapOnOpen ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-sm transition duration-200 ease-in-out ${
                        autoFitMapOnOpen ? 'translate-x-3' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setHighlightOverlaps(!highlightOverlaps);
                  }}
                  title={t.highlightOverlapsHint || t.highlightOverlaps || 'Highlight overlapping elements'}
                  className="px-3 py-2 flex items-center justify-between gap-2 select-none hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Layers
                      className={`w-3.5 h-3.5 shrink-0 ${
                        highlightOverlaps ? 'text-amber-500 dark:text-amber-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <span className="text-slate-700 dark:text-slate-300 leading-snug block">
                      {t.highlightOverlaps || 'Highlight overlapping elements'}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={highlightOverlaps}
                    className={`relative inline-flex h-4 w-7 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out cursor-pointer ${
                      highlightOverlaps ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-sm transition duration-200 ease-in-out ${
                        highlightOverlaps ? 'translate-x-3' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                <button
                  onClick={() => setIsPasswordModalOpen(true)}
                  className="w-full text-left px-3 py-2 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Lock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>{t.changePassword}</span>
                </button>

                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                <button
                  onClick={logout}
                  className="w-full text-left px-3 py-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 flex items-center gap-2 font-medium"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t.logout}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <PasswordModal isOpen={isPasswordModalOpen} onClose={() => setIsPasswordModalOpen(false)} />
      <SettingsModal isOpen={isSettingsModalOpen} onClose={() => setIsSettingsModalOpen(false)} />
      <LogsModal isOpen={isLogsModalOpen} onClose={() => setIsLogsModalOpen(false)} />
      <CategoriesManagementModal isOpen={isCategoriesModalOpen} onClose={() => setIsCategoriesModalOpen(false)} />
      <AccessManagementModal isOpen={isAccessModalOpen} onClose={() => setIsAccessModalOpen(false)} initialTab={accessModalInitialTab} />
      <WhatsNewModal isOpen={isWhatsNewModalOpen} onClose={() => setIsWhatsNewModalOpen(false)} language={language} />
      <ReadmeModal isOpen={isReadmeModalOpen} onClose={() => setIsReadmeModalOpen(false)} language={language} />
    </>
  );
};
