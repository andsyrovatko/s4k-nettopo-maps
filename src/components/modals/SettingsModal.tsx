import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, mapApiErrorToFieldErrors, scrollModalToError } from '../../utils/formValidation';
import { X, Settings, RefreshCw, Activity, Terminal, Shield, Plus, Trash2, FileText, Server } from 'lucide-react';
import { CustomCategoryRule } from '../../types';
import { DatabaseBackupSection } from './DatabaseBackupSection';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const { language, token, user, globalSettings, refreshData, demoMode, zabbixEnabled, saveDemoSettingsLocal } = useAuth();
  const t = getTranslation(language);

  // Ping settings state
  const [intervalSec, setIntervalSec] = useState<number>(30);
  const [timeoutMs, setTimeoutMs] = useState<number>(2000);

  // Sync settings state
  const [syncSource, setSyncSource] = useState<'remote' | 'file'>('file');
  const [protocol, setProtocol] = useState<'telnet' | 'nc'>('telnet');
  const [host, setHost] = useState('');
  const [port, setPort] = useState<number>(777);
  const [localFilePath, setLocalFilePath] = useState('data/hosts');
  const [cronIntervalMinutes, setCronIntervalMinutes] = useState<number>(15);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);

  // Super Admin settings state
  const [themeStorageMode, setThemeStorageMode] = useState<'user' | 'browser'>('user');
  const [globalShowGreenIndicator, setGlobalShowGreenIndicator] = useState<boolean>(true);
  const [logRetentionMonths, setLogRetentionMonths] = useState<number>(6);

  const [lockoutTimeMinutes, setLockoutTimeMinutes] = useState<number>(60);
  const [attemptResetMinutes, setAttemptResetMinutes] = useState<number>(15);
  const [userMaxFailedAttempts, setUserMaxFailedAttempts] = useState<number>(5);
  const [ipMaxFailedAttempts, setIpMaxFailedAttempts] = useState<number>(5);
  const [userNotifyAfterAttempt, setUserNotifyAfterAttempt] = useState<number>(3);
  const [ipNotifyAfterAttempt, setIpNotifyAfterAttempt] = useState<number>(3);
  const [notifyEmail, setNotifyEmail] = useState('');
  const [emailSender, setEmailSender] = useState('');
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(false);
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [telegramNotificationsEnabled, setTelegramNotificationsEnabled] = useState(false);
  const [portPollingIntervalMinutes, setPortPollingIntervalMinutes] = useState<number>(5);

  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState('');
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const modalBodyRef = useRef<HTMLDivElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const hostInputRef = useRef<HTMLInputElement>(null);
  const portInputRef = useRef<HTMLInputElement>(null);
  const localFilePathInputRef = useRef<HTMLInputElement>(null);

  // Categorization regex state
  const [mgmtRegex, setMgmtRegex] = useState('des-|dgs-|dlink|ubiquiti-es|zte-|cat-');
  const [semiMgmtRegex, setSemiMgmtRegex] = useState('^dir100|^dgs1100-08');
  const [gponRegex, setGponRegex] = useState('^BDCOM|^C-DATA|^cdata');
  const [radioBasesRegex, setRadioBasesRegex] = useState('ubiquiti-|ubiquity-');
  const [radioCustomersRegex, setRadioCustomersRegex] = useState('(ubiquiti-|ubiquity-).*(customer|client)|(customer|client).*(ubiquiti-|ubiquity-)');
  const [hotspotRegex, setHotspotRegex] = useState('hotspot|hot-spot');
  const [accessServerRegex, setAccessServerRegex] = useState('^bras-\\d+');
  const [accessServerIpRegex, setAccessServerIpRegex] = useState('192.0.2.');
  const [ignoreDevicesRegex, setIgnoreDevicesRegex] = useState('^loop|^local');
  const [customCategories, setCustomCategories] = useState<CustomCategoryRule[]>([]);

  useEffect(() => {
    if (globalSettings) {
      setIntervalSec(globalSettings.pingSettings?.intervalSec || 30);
      setTimeoutMs(globalSettings.pingSettings?.timeoutMs || 2000);

      const resolvedHost = globalSettings.syncSettings?.host || '';
      setSyncSource(globalSettings.syncSettings?.syncSource || (resolvedHost.trim() ? 'remote' : 'file'));
      setProtocol(globalSettings.syncSettings?.protocol || 'nc');
      setHost(resolvedHost);
      setPort(globalSettings.syncSettings?.port || 777);
      setLocalFilePath(globalSettings.syncSettings?.localFilePath || 'data/hosts');
      setCronIntervalMinutes(globalSettings.syncSettings?.cronIntervalMinutes || 15);
      setAutoSyncEnabled(globalSettings.syncSettings?.autoSyncEnabled ?? true);

      setThemeStorageMode(globalSettings.themeStorageMode || 'user');
      setGlobalShowGreenIndicator(globalSettings.globalShowGreenIndicator !== false);
      setLogRetentionMonths(globalSettings.logRetentionMonths ?? 6);

      setLockoutTimeMinutes(globalSettings.lockoutTimeMinutes ?? 60);
      setAttemptResetMinutes(globalSettings.attemptResetMinutes ?? 15);
      const initUserMax = Math.max(2, globalSettings.userMaxFailedAttempts ?? 5);
      const initIpMax = Math.max(2, globalSettings.ipMaxFailedAttempts ?? 5);
      setUserMaxFailedAttempts(initUserMax);
      setIpMaxFailedAttempts(initIpMax);
      setUserNotifyAfterAttempt(Math.max(1, Math.min(initUserMax, globalSettings.userNotifyAfterAttempt ?? 3)));
      setIpNotifyAfterAttempt(Math.max(1, Math.min(initIpMax, globalSettings.ipNotifyAfterAttempt ?? 3)));
      setNotifyEmail(globalSettings.notifyEmail || '');
      setEmailSender(globalSettings.emailSender || '');
      setEmailNotificationsEnabled(globalSettings.emailNotificationsEnabled ?? false);
      setTelegramBotToken(globalSettings.telegramBotToken || '');
      setTelegramChatId(globalSettings.telegramChatId || '');
      setTelegramNotificationsEnabled(globalSettings.telegramNotificationsEnabled ?? false);
      setPortPollingIntervalMinutes(globalSettings.portPollingIntervalMinutes ?? 5);

      if (globalSettings.categoryRegexes) {
        setMgmtRegex(globalSettings.categoryRegexes.managementSwitches || 'des-|dgs-|dlink|ubiquiti-es|zte-|cat-');
        setSemiMgmtRegex(globalSettings.categoryRegexes.semiManagementSwitches || '^dir100|^dgs1100-08');
        setGponRegex(globalSettings.categoryRegexes.gpon || '^BDCOM|^C-DATA|^cdata');
        setRadioBasesRegex(globalSettings.categoryRegexes.radioBases || 'ubiquiti-|ubiquity-');
        setRadioCustomersRegex(
          globalSettings.categoryRegexes.radioCustomers ||
            '(ubiquiti-|ubiquity-).*(customer|client)|(customer|client).*(ubiquiti-|ubiquity-)'
        );
        setHotspotRegex(globalSettings.categoryRegexes.hotspots || 'hotspot|hot-spot');
        setAccessServerRegex(globalSettings.categoryRegexes.accessServers || '^bras-\\d+');
        setAccessServerIpRegex(globalSettings.categoryRegexes.accessServerIps || '192.0.2.');
        setIgnoreDevicesRegex(globalSettings.categoryRegexes.ignoreDevices || '^loop|^local');
        setCustomCategories(globalSettings.categoryRegexes.customCategories || []);
      }
    }
  }, [globalSettings, isOpen]);

  if (!isOpen) return null;

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;

    const isValidSyncHostClient = (val: string): boolean => {
      const clean = val.trim();
      if (!clean) return true;
      if (clean.length > 253) return false;
      if (/^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(clean)) return true;
      if (clean.includes(':') && /^[0-9a-fA-F:]+$/.test(clean) && clean.length <= 45) return true;
      return /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(clean);
    };

    if (syncSource === 'remote') {
      if (!isValidSyncHostClient(host)) {
        setFieldErrors({ host: true });
        setMsg({ type: 'error', text: t.invalidSyncHostError });
        scrollModalToError(modalBodyRef, errorBannerRef, hostInputRef);
        return;
      }
      const portNum = Number(port);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        setFieldErrors({ port: true });
        setMsg({ type: 'error', text: t.invalidSyncPortError });
        scrollModalToError(modalBodyRef, errorBannerRef, portInputRef);
        return;
      }
    } else {
      const cleanPath = localFilePath.trim();
      const normalizedPath = cleanPath.replace(/^\.\//, '');
      const isAllowedPrefix = normalizedPath.startsWith('data/') || cleanPath.startsWith('/app/data/');
      if (cleanPath && (cleanPath.includes('..') || !isAllowedPrefix)) {
        setFieldErrors({ localFilePath: true });
        setMsg({ type: 'error', text: t.invalidSyncPathError });
        scrollModalToError(modalBodyRef, errorBannerRef, localFilePathInputRef);
        return;
      }
    }

    const validateRegexField = (label: string, val: string): string | null => {
      if (!val) return null;
      if (val.length > 256) {
        return `${label}: ${t.regexTooLongError}`;
      }
      if (/(\+|\*|\?|\{\d+,?\d*\})\s*\)\s*(\+|\*|\?|\{\d+,?\d*\})/.test(val)) {
        return `${label}: ${t.regexRedosError}`;
      }
      try {
        new RegExp(val, 'i');
        return null;
      } catch {
        return `${label}: ${t.regexInvalidError}`;
      }
    };

    const regexChecks: [string, string, string][] = [
      ['mgmtRegex', 'Management Switches', mgmtRegex],
      ['semiMgmtRegex', 'Semi-Management Switches', semiMgmtRegex],
      ['gponRegex', 'GPON', gponRegex],
      ['radioBasesRegex', 'Radio (bases)', radioBasesRegex],
      ['radioCustomersRegex', 'Radio (customers)', radioCustomersRegex],
      ['hotspotRegex', 'Hotspots', hotspotRegex],
      ['accessServerRegex', 'Access Servers', accessServerRegex],
      ['accessServerIpRegex', 'Access Server IPs', accessServerIpRegex],
      ['ignoreDevicesRegex', 'Ignore Devices', ignoreDevicesRegex]
    ];
    for (const [key, label, pattern] of regexChecks) {
      const err = validateRegexField(label, pattern);
      if (err) {
        setFieldErrors({ [key]: true });
        setMsg({ type: 'error', text: err });
        scrollModalToError(modalBodyRef, errorBannerRef);
        return;
      }
    }
    for (const cat of customCategories) {
      const err = validateRegexField(cat.labelEN || cat.labelUA || cat.id, cat.regex || '');
      if (err) {
        setFieldErrors({ [`customCat_${cat.id}`]: true, [cat.id]: true });
        setMsg({ type: 'error', text: err });
        scrollModalToError(modalBodyRef, errorBannerRef);
        return;
      }
    }

    setSaving(true);
    setMsg(null);
    setFieldErrors({});

    const nextSettingsPayload = {
      pingSettings: { intervalSec, timeoutMs, mode: 'tcp' as const, retries: 1 },
      syncSettings: { syncSource, protocol, host, port, localFilePath, cronIntervalMinutes, autoSyncEnabled },
      categoryRegexes: {
        managementSwitches: mgmtRegex,
        semiManagementSwitches: semiMgmtRegex,
        gpon: gponRegex,
        radioBases: radioBasesRegex,
        radioCustomers: radioCustomersRegex,
        hotspots: hotspotRegex,
        accessServers: accessServerRegex,
        accessServerIps: accessServerIpRegex,
        ignoreDevices: ignoreDevicesRegex,
        customCategories
      },
      themeStorageMode,
      globalShowGreenIndicator,
      logRetentionMonths: Math.max(1, Math.min(60, Math.floor(Number(logRetentionMonths) || 6))),
      lockoutTimeMinutes,
      attemptResetMinutes: Math.max(1, Math.min(1440, Math.floor(Number(attemptResetMinutes) || 15))),
      userMaxFailedAttempts: Math.max(2, Number(userMaxFailedAttempts) || 5),
      ipMaxFailedAttempts: Math.max(2, Number(ipMaxFailedAttempts) || 5),
      userNotifyAfterAttempt: Math.max(1, Math.min(Math.max(2, Number(userMaxFailedAttempts) || 5), Math.floor(Number(userNotifyAfterAttempt) || 1))),
      ipNotifyAfterAttempt: Math.max(1, Math.min(Math.max(2, Number(ipMaxFailedAttempts) || 5), Math.floor(Number(ipNotifyAfterAttempt) || 1))),
      notifyEmail,
      emailSender,
      emailNotificationsEnabled,
      telegramBotToken,
      telegramChatId,
      telegramNotificationsEnabled,
      portPollingIntervalMinutes
    };

    if (demoMode && globalSettings) {
      saveDemoSettingsLocal({
        ...globalSettings,
        ...nextSettingsPayload,
        syncSettings: {
          ...globalSettings.syncSettings,
          ...nextSettingsPayload.syncSettings,
        },
      });
      setMsg({ type: 'success', text: t.settingsSavedSuccess });
      setSaving(false);
      onClose();
      return;
    }

    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(nextSettingsPayload)
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const mapped = mapApiErrorToFieldErrors(errData);
        setFieldErrors(mapped);
        setMsg({ type: 'error', text: translateApiError(errData, t) || t.saveSettingsError });
        const targetRef = mapped.host
          ? hostInputRef
          : mapped.port
          ? portInputRef
          : mapped.localFilePath
          ? localFilePathInputRef
          : undefined;
        scrollModalToError(modalBodyRef, errorBannerRef, targetRef);
        return;
      }

      setMsg({ type: 'success', text: t.settingsSavedSuccess });
      await refreshData();
      onClose();
    } catch (err: any) {
      setMsg({ type: 'error', text: translateApiError(err, t) || t.saveSettingsError });
      scrollModalToError(modalBodyRef, errorBannerRef);
    } finally {
      setSaving(false);
    }
  };

  const handleManualSync = async () => {
    setSyncing(true);
    const startMsg = syncSource === 'file'
      ? (t.readingFromFile || 'Зчитування з файлу {path}...').replace('{path}', localFilePath)
      : (t.connectingTo || 'Підключення до {host}:{port}...').replace('{host}', host).replace('{port}', String(port));
    setSyncStatusMsg(startMsg);

    try {
      const res = await fetch('/api/sync/run', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncStatusMsg(translateApiError(data, t) || t.syncFailed || 'Не вдалося виконати стягування');
        return;
      }
      if (data.added !== undefined && data.updated !== undefined && data.removed !== undefined) {
        const successTemplate = syncSource === 'file'
          ? (t.successfullyUpdatedFile || 'Успішно оновлено з файлу. Додано: {added}, Оновлено: {updated}, Видалено: {removed}')
          : (t.successfullyUpdated || 'Успішно оновлено. Додано: {added}, Оновлено: {updated}, Видалено: {removed}');
        const formatted = successTemplate
          .replace('{added}', String(data.added))
          .replace('{updated}', String(data.updated))
          .replace('{removed}', String(data.removed));
        setSyncStatusMsg(formatted);
      } else {
        setSyncStatusMsg(data.message || (t.syncCompleted || 'Стягнення завершено'));
      }
      await refreshData();
    } catch (err) {
      setSyncStatusMsg(t.syncFailed || 'Не вдалося виконати стягування');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/30 dark:bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4 select-text">
      <div className="w-full max-w-2xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-100 my-auto shrink-0 select-text">
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 min-w-0">
            <Settings className="w-5 h-5 shrink-0" />
            <span className="truncate">{t.settings}</span>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div ref={modalBodyRef} className="p-3 sm:p-6 space-y-5 sm:space-y-6 overflow-y-auto overscroll-contain flex-1 min-h-0 scrollbar-thin">
          {msg && (
            <div
              ref={errorBannerRef}
              className={`p-3 rounded-lg text-xs border ${
                msg.type === 'success'
                  ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-600 dark:text-indigo-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
              }`}
            >
              {msg.text}
            </div>
          )}

          {/* Section 1: Ping Settings */}
          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
              <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{t.pingSettings}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{t.pingIntervalSec}</label>
                <input
                  type="number"
                  min={30}
                  max={300}
                  disabled={!isSuperAdmin}
                  value={intervalSec}
                  onChange={(e) => setIntervalSec(Math.max(30, Number(e.target.value)))}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{t.timeoutResponseMs}</label>
                <input
                  type="number"
                  min={500}
                  max={10000}
                  disabled={!isSuperAdmin}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value))}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2 pt-2 border-t border-slate-200/60 dark:border-slate-800/60">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1" title={t.portPollingIntervalHint}>
                  {t.portPollingIntervalMinutes || "Час забору портів з Zabbix (хв)"}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={1}
                    max={60}
                    disabled={!isSuperAdmin}
                    value={portPollingIntervalMinutes}
                    onChange={(e) => setPortPollingIntervalMinutes(Math.max(1, Math.min(60, Number(e.target.value))))}
                    className="w-28 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.portPollingIntervalHint || "(від 1 до 60 хв., за замовчуванням: 5 хв.)"}
                  </span>
                </div>
                {!zabbixEnabled && !demoMode && (
                  <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
                    {t.zabbixDisabledNotice}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Sync Settings */}
          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                <Terminal className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{t.syncSettings}</span>
              </div>
              <button
                type="button"
                onClick={handleManualSync}
                disabled={syncing}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600/10 dark:bg-indigo-600/20 hover:bg-indigo-600/20 dark:hover:bg-indigo-600/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 rounded-lg text-xs font-medium transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? t.syncing : t.syncNow}</span>
              </button>
            </div>

            {syncStatusMsg && (
              <div className="p-2.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-700 dark:text-slate-300 font-mono">
                {syncStatusMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">{t.syncSource}</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={!isSuperAdmin}
                  onClick={() => setSyncSource('remote')}
                  className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs font-medium transition-all ${
                    syncSource === 'remote'
                      ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <Server className="w-4 h-4" />
                  <span>{t.syncSourceRemote}</span>
                </button>

                <button
                  type="button"
                  disabled={!isSuperAdmin}
                  onClick={() => setSyncSource('file')}
                  className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs font-medium transition-all ${
                    syncSource === 'file'
                      ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>{t.syncSourceFile}</span>
                </button>
              </div>
            </div>

            {syncSource === 'remote' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{t.protocol}</label>
                  <select
                    value={protocol}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setProtocol(e.target.value as 'telnet' | 'nc')}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="telnet">Telnet</option>
                    <option value="nc">nc (Netcat socket)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{t.hostIpDomain}</label>
                  <input
                    ref={hostInputRef}
                    type="text"
                    disabled={!isSuperAdmin}
                    value={host}
                    onChange={(e) => {
                      setHost(e.target.value);
                      setFieldErrors(prev => ({ ...prev, host: false }));
                    }}
                    className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 ${fieldErrors.host ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{t.port}</label>
                  <input
                    ref={portInputRef}
                    type="number"
                    disabled={!isSuperAdmin}
                    value={port}
                    onChange={(e) => {
                      setPort(Number(e.target.value));
                      setFieldErrors(prev => ({ ...prev, port: false }));
                    }}
                    className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 ${fieldErrors.port ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{t.localFilePath}</label>
                <input
                  ref={localFilePathInputRef}
                  type="text"
                  disabled={!isSuperAdmin}
                  value={localFilePath}
                  onChange={(e) => {
                    setLocalFilePath(e.target.value);
                    setFieldErrors(prev => ({ ...prev, localFilePath: false }));
                  }}
                  placeholder={t.localFilePathPlaceholder}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono disabled:opacity-60 focus:outline-none focus:border-indigo-500 ${fieldErrors.localFilePath ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                />
              </div>
            )}

            <div className="p-2.5 bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1.5">
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {t.syncFormatHint || 'Both the local file (data/hosts) and remote Telnet/NC output must follow the standard /etc/hosts format (<IP> <hostname>):'}
              </p>
              <pre className="text-[11px] font-mono text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded px-2.5 py-1.5 overflow-x-auto leading-relaxed select-all">{`192.168.1.1 ubiquity-unifi-ap2
10.90.90.94 dlink-dgs1100-10-sw1
172.20.21.21 mikrotik-hap-h1`}</pre>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 pt-1">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{t.cronInterval}</label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  disabled={!isSuperAdmin}
                  value={cronIntervalMinutes}
                  onChange={(e) => setCronIntervalMinutes(Number(e.target.value))}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center gap-2 pt-5">
                <input
                  type="checkbox"
                  id="autoSync"
                  disabled={!isSuperAdmin}
                  checked={autoSyncEnabled}
                  onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                  className="w-4 h-4 accent-indigo-500 rounded cursor-pointer disabled:opacity-60"
                />
                <label htmlFor="autoSync" className="text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  {t.autoSync}
                </label>
              </div>
            </div>
          </div>

          {/* Section 3: Device Categorization Filters (Regex) */}
          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
              <Settings className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{t.equipmentCategoryRegexFilters}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">GPON Regex</label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={gponRegex}
                  onChange={(e) => { setGponRegex(e.target.value); setFieldErrors(prev => ({ ...prev, gponRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.gponRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="^BDCOM|^C-DATA|^cdata"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">SemiManagement Switches Regex</label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={semiMgmtRegex}
                  onChange={(e) => { setSemiMgmtRegex(e.target.value); setFieldErrors(prev => ({ ...prev, semiMgmtRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.semiMgmtRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="^dir100|^dgs1100-08"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Management Switches Regex</label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={mgmtRegex}
                  onChange={(e) => { setMgmtRegex(e.target.value); setFieldErrors(prev => ({ ...prev, mgmtRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.mgmtRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="des-|dgs-|dlink|ubiquiti-es|zte-|cat-"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  {t.radioBasesRegexLabel || 'Radio (bases) Regex'}
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={radioBasesRegex}
                  onChange={(e) => { setRadioBasesRegex(e.target.value); setFieldErrors(prev => ({ ...prev, radioBasesRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.radioBasesRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="ubiquiti-|ubiquity-"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  {t.radioCustomersRegexLabel || 'Radio (customers) Regex'}
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={radioCustomersRegex}
                  onChange={(e) => { setRadioCustomersRegex(e.target.value); setFieldErrors(prev => ({ ...prev, radioCustomersRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.radioCustomersRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="(ubiquiti-|ubiquity-).*(customer|client)|(customer|client).*(ubiquiti-|ubiquity-)"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Hotspots Regex</label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={hotspotRegex}
                  onChange={(e) => { setHotspotRegex(e.target.value); setFieldErrors(prev => ({ ...prev, hotspotRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.hotspotRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="hotspot|hot-spot"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Access Servers Name Regex</label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={accessServerRegex}
                  onChange={(e) => { setAccessServerRegex(e.target.value); setFieldErrors(prev => ({ ...prev, accessServerRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.accessServerRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="^bras-\d+"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Access Servers IP Prefix</label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={accessServerIpRegex}
                  onChange={(e) => { setAccessServerIpRegex(e.target.value); setFieldErrors(prev => ({ ...prev, accessServerIpRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.accessServerIpRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="192.0.2."
                />
              </div>

              <div className="col-span-2">
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  {t.ignoreDevices || 'Регулярний вираз для ігнорування пристроїв (не стягувати)'}
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={ignoreDevicesRegex}
                  onChange={(e) => { setIgnoreDevicesRegex(e.target.value); setFieldErrors(prev => ({ ...prev, ignoreDevicesRegex: false })); }}
                  className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono ${fieldErrors.ignoreDevicesRegex ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                  placeholder="^loop|^local"
                />
              </div>
            </div>

            {/* Dynamic Custom Categories */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">{t.customCategories}</span>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      const newCat: CustomCategoryRule = {
                        id: `cat_${Date.now()}`,
                        labelUA: 'Нова категорія',
                        labelEN: 'New Category',
                        labelRU: 'Новая категория',
                        regex: '^custom'
                      };
                      setCustomCategories([...customCategories, newCat]);
                    }}
                    className="flex items-center gap-1 text-[11px] text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300 font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.addCustomCategory}</span>
                  </button>
                )}
              </div>

              {customCategories.length === 0 ? (
                <div className="text-[11px] text-slate-500 italic">{t.noCustomCategories}</div>
              ) : (
                <div className="space-y-2.5">
                  {customCategories.map((cat, idx) => (
                    <div key={cat.id} className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500 dark:text-slate-400">{t.categoryLabelUA}</label>
                          <input
                            type="text"
                            disabled={!isSuperAdmin}
                            value={cat.labelUA}
                            onChange={(e) => {
                              const updated = [...customCategories];
                              updated[idx].labelUA = e.target.value;
                              setCustomCategories(updated);
                            }}
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] text-slate-500 dark:text-slate-400">{t.categoryLabelEN}</label>
                          <input
                            type="text"
                            disabled={!isSuperAdmin}
                            value={cat.labelEN}
                            onChange={(e) => {
                              const updated = [...customCategories];
                              updated[idx].labelEN = e.target.value;
                              setCustomCategories(updated);
                            }}
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] text-slate-500 dark:text-slate-400">{t.categoryLabelRU}</label>
                          <input
                            type="text"
                            disabled={!isSuperAdmin}
                            value={cat.labelRU}
                            onChange={(e) => {
                              const updated = [...customCategories];
                              updated[idx].labelRU = e.target.value;
                              setCustomCategories(updated);
                            }}
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <label className="block text-[10px] text-slate-500 dark:text-slate-400">{t.categoryRegex}</label>
                          <input
                            type="text"
                            disabled={!isSuperAdmin}
                            value={cat.regex}
                            onChange={(e) => {
                              const updated = [...customCategories];
                              updated[idx].regex = e.target.value;
                              setCustomCategories(updated);
                              setFieldErrors(prev => ({ ...prev, [`customCat_${cat.id}`]: false, [cat.id]: false }));
                            }}
                            className={`w-full bg-slate-50 dark:bg-slate-800 border rounded px-2 py-1 text-xs text-slate-900 dark:text-slate-100 font-mono ${(fieldErrors[`customCat_${cat.id}`] || fieldErrors[cat.id]) ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                          />
                        </div>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomCategories(customCategories.filter((_, i) => i !== idx));
                            }}
                            className="mt-4 p-1 text-rose-500 hover:text-rose-600 dark:text-rose-400 dark:hover:text-rose-300 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Section 4: Super Admin Theme Scope */}
          {isSuperAdmin && (
            <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{t.superAdminSettings}</span>
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{t.themeStorageMode}</label>
                <select
                  value={themeStorageMode}
                  onChange={(e) => setThemeStorageMode(e.target.value as 'user' | 'browser')}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="user">{t.perUserMode}</option>
                  <option value="browser">{t.perBrowserMode}</option>
                </select>
              </div>

              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-4">
                <div>
                  <label htmlFor="showGreenStatusIndicatorToggle" className="text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer block">
                    {t.allowGreenStatusIndicatorsGlobal || 'Allow green status indicators (Global)'}
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t.allowGreenStatusIndicatorsGlobalHint || 'When disabled, green UP dots are hidden for ALL users (overrides personal user preferences). Red alert dots always remain visible.'}
                  </p>
                </div>
                <button
                  id="showGreenStatusIndicatorToggle"
                  type="button"
                  role="switch"
                  aria-checked={globalShowGreenIndicator}
                  onClick={() => setGlobalShowGreenIndicator(!globalShowGreenIndicator)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    globalShowGreenIndicator ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                      globalShowGreenIndicator ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-4">
                <div>
                  <label htmlFor="logRetentionMonthsInput" className="text-xs font-medium text-slate-700 dark:text-slate-200 block">
                    {t.logRetentionMonths || 'Log retention period (months)'}
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t.logRetentionMonthsHint || 'Older log entries across all .log files & ping history are pruned automatically (1–60 months).'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    id="logRetentionMonthsInput"
                    type="number"
                    min={1}
                    max={60}
                    value={logRetentionMonths}
                    onChange={(e) => setLogRetentionMonths(Math.max(1, Math.min(60, Math.floor(Number(e.target.value) || 6))))}
                    className="w-20 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 text-center"
                  />
                  <span className="text-xs text-slate-500 dark:text-slate-400">{t.monthsUnit || 'mo'}</span>
                </div>
              </div>
            </div>
          )}

          {/* Section 5: Security Lockout & Notifications Settings */}
          {isSuperAdmin && (
            <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{t.blockingAndNotifications || 'Блокування та сповіщення'}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    {t.lockoutTimeMinutesLabel || "Час блокування за спроби (хвилин)"}
                  </label>
                  <input
                    type="number"
                    min={1}
                    disabled={!isSuperAdmin}
                    value={lockoutTimeMinutes}
                    onChange={(e) => setLockoutTimeMinutes(Number(e.target.value))}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    {t.attemptResetMinutesLabel || (language === 'UA' ? 'Скидати лічильник невдалих спроб через (хв)' : language === 'RU' ? 'Сбрасывать счётчик неудачных попыток через (мин)' : 'Reset failed attempts counter after (minutes)')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    disabled={!isSuperAdmin}
                    value={attemptResetMinutes}
                    onChange={(e) => setAttemptResetMinutes(Math.max(1, Math.min(1440, Number(e.target.value) || 1)))}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                  <span className="text-[10px] text-slate-400">
                    {language === 'EN' ? 'Min: 1, max: 1440, default: 15' : language === 'RU' ? 'Мин: 1, макс: 1440, по умолч.: 15' : 'Мін: 1, макс: 1440, за замовч.: 15'}
                  </span>
                </div>

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    {language === 'UA' ? 'Спроб до блокування користувача' : language === 'RU' ? 'Попыток до блокировки пользователя' : 'Max user failed attempts'}
                  </label>
                  <input
                    type="number"
                    min={2}
                    disabled={!isSuperAdmin}
                    value={userMaxFailedAttempts}
                    onChange={(e) => {
                      const nextMax = Math.max(2, Math.floor(Number(e.target.value) || 2));
                      setUserMaxFailedAttempts(nextMax);
                      setUserNotifyAfterAttempt((prev) => Math.max(1, Math.min(nextMax, prev)));
                    }}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                  <span className="text-[10px] text-slate-400">
                    {language === 'EN' ? 'Min: 2, default: 5' : language === 'RU' ? 'Мин: 2, дефолт: 5' : 'Мін: 2, дефолт: 5'}
                  </span>
                </div>

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    {language === 'UA' ? 'Спроб до блокування IP (Fail2ban)' : language === 'RU' ? 'Попыток до блокировки IP (Fail2ban)' : 'Max IP failed attempts (Fail2ban)'}
                  </label>
                  <input
                    type="number"
                    min={2}
                    disabled={!isSuperAdmin}
                    value={ipMaxFailedAttempts}
                    onChange={(e) => {
                      const nextMax = Math.max(2, Math.floor(Number(e.target.value) || 2));
                      setIpMaxFailedAttempts(nextMax);
                      setIpNotifyAfterAttempt((prev) => Math.max(1, Math.min(nextMax, prev)));
                    }}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                  <span className="text-[10px] text-slate-400">
                    {language === 'EN' ? 'Min: 2, default: 5' : language === 'RU' ? 'Мин: 2, дефолт: 5' : 'Мін: 2, дефолт: 5'}
                  </span>
                </div>

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    {t.notifyAfterUserFailedAttempt || 'Notify after user failed attempt'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={userMaxFailedAttempts}
                    disabled={!isSuperAdmin}
                    value={userNotifyAfterAttempt}
                    onChange={(e) => {
                      const val = Math.floor(Number(e.target.value) || 1);
                      setUserNotifyAfterAttempt(Math.max(1, Math.min(userMaxFailedAttempts, val)));
                    }}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                  <span className="text-[10px] text-slate-400">
                    {language === 'EN' ? `Min: 1, max: ${userMaxFailedAttempts}, default: 3` : language === 'RU' ? `Мин: 1, макс: ${userMaxFailedAttempts}, по умолч.: 3` : `Мін: 1, макс: ${userMaxFailedAttempts}, за замовч.: 3`}
                  </span>
                </div>

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    {t.notifyAfterIpFailedAttempt || 'Notify after IP failed attempt'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={ipMaxFailedAttempts}
                    disabled={!isSuperAdmin}
                    value={ipNotifyAfterAttempt}
                    onChange={(e) => {
                      const val = Math.floor(Number(e.target.value) || 1);
                      setIpNotifyAfterAttempt(Math.max(1, Math.min(ipMaxFailedAttempts, val)));
                    }}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                  <span className="text-[10px] text-slate-400">
                    {language === 'EN' ? `Min: 1, max: ${ipMaxFailedAttempts}, default: 3` : language === 'RU' ? `Мин: 1, макс: ${ipMaxFailedAttempts}, по умолч.: 3` : `Мін: 1, макс: ${ipMaxFailedAttempts}, за замовч.: 3`}
                  </span>
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                <div className="flex items-center justify-between">
                  <label htmlFor="emailNotificationsEnabled" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t.emailNotificationsLabel || "Повідомлення на Email"}
                  </label>
                  <input
                    type="checkbox"
                    id="emailNotificationsEnabled"
                    disabled={!isSuperAdmin}
                    checked={emailNotificationsEnabled}
                    onChange={(e) => setEmailNotificationsEnabled(e.target.checked)}
                    className="w-4 h-4 accent-indigo-500 rounded cursor-pointer disabled:opacity-60"
                  />
                </div>
                {emailNotificationsEnabled && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                        {t.notifyEmailLabel || "Email для повідомлень"}
                      </label>
                      <input
                        type="email"
                        disabled={!isSuperAdmin}
                        value={notifyEmail}
                        onChange={(e) => setNotifyEmail(e.target.value)}
                        placeholder="e.g. admin@example.com"
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                        {t.emailSenderLabel || "Email відправника (From)"}
                      </label>
                      <input
                        type="email"
                        disabled={!isSuperAdmin}
                        value={emailSender}
                        onChange={(e) => setEmailSender(e.target.value)}
                        placeholder="e.g. noreply@topology-maps.local"
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                <div className="flex items-center justify-between">
                  <label htmlFor="telegramNotificationsEnabled" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t.telegramNotificationsLabel || "Повідомлення в Telegram"}
                  </label>
                  <input
                    type="checkbox"
                    id="telegramNotificationsEnabled"
                    disabled={!isSuperAdmin}
                    checked={telegramNotificationsEnabled}
                    onChange={(e) => setTelegramNotificationsEnabled(e.target.checked)}
                    className="w-4 h-4 accent-indigo-500 rounded cursor-pointer disabled:opacity-60"
                  />
                </div>
                {telegramNotificationsEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                        {t.telegramBotTokenLabel || "Telegram Bot Token"}
                      </label>
                      <input
                        type="text"
                        disabled={!isSuperAdmin}
                        value={telegramBotToken}
                        onChange={(e) => setTelegramBotToken(e.target.value)}
                        placeholder="e.g. 123456:ABC-DEF1234ghIkl-zyx"
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono text-[10px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                        {t.telegramChatIdLabel || "Telegram Chat ID"}
                      </label>
                      <input
                        type="text"
                        disabled={!isSuperAdmin}
                        value={telegramChatId}
                        onChange={(e) => setTelegramChatId(e.target.value)}
                        placeholder="e.g. -100123456789"
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono text-[10px]"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Section 6: Database Backups & Restore (Super Admin ONLY) */}
          {isSuperAdmin && (
            <DatabaseBackupSection
              isOpen={isOpen}
              token={token}
              language={language}
              demoMode={demoMode}
            />
          )}
        </div>
        <div className="flex items-center justify-end gap-3 px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            {t.cancel}
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={handleSaveSettings}
              disabled={saving}
              className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg shadow-lg shadow-indigo-500/25"
            >
              {saving ? t.saving : t.save}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
