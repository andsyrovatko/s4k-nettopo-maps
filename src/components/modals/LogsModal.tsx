import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { X, Search, RefreshCw, Activity, Terminal, CheckCircle2, AlertTriangle, AlertCircle, Info, ShieldAlert } from 'lucide-react';
import { LogEntry } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';

interface LogsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface LogFileInfo {
  filename: string;
  name: string;
  size: number;
  updatedAt: string;
}

const DEFAULT_LOG_FILES: LogFileInfo[] = [
  { filename: 'action.log', name: 'action', size: 0, updatedAt: '' },
  { filename: 'audit.log', name: 'audit', size: 0, updatedAt: '' },
  { filename: 'ping.log', name: 'ping', size: 0, updatedAt: '' },
  { filename: 'sync.log', name: 'sync', size: 0, updatedAt: '' },
  { filename: 'ip.log', name: 'ip', size: 0, updatedAt: '' },
  { filename: 'auth.log', name: 'auth', size: 0, updatedAt: '' }
];

const LOG_PAGE_SIZE = 250;

export const LogsModal: React.FC<LogsModalProps> = ({ isOpen, onClose }) => {
  const { language, token } = useAuth();
  const t = getTranslation(language);

  const [logFiles, setLogFiles] = useState<LogFileInfo[]>(DEFAULT_LOG_FILES);
  const [activeFile, setActiveFile] = useState<string>('action.log');
  const [logsByFile, setLogsByFile] = useState<Record<string, LogEntry[]>>({});
  const [loadingFile, setLoadingFile] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState<number>(LOG_PAGE_SIZE);
  const activeFileRef = useRef<string>(activeFile);
  activeFileRef.current = activeFile;

  const fetchLogFiles = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/logs/files', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const files: LogFileInfo[] = await res.json();
        if (Array.isArray(files) && files.length > 0) {
          setLogFiles(files);
          if (!files.some((f) => f.filename === activeFileRef.current)) {
            setActiveFile(files[0].filename);
          }
        }
      }
    } catch (err) {
      console.error('Failed to discover log files', err);
    }
  }, [token]);

  const fetchLogEntries = useCallback(async (filename: string, isManual = false) => {
    if (!token || !filename) return;
    if (isManual) setRefreshing(true);
    setLoadingFile(filename);
    try {
      const res = await fetch(`/api/logs/${encodeURIComponent(filename)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setLogsByFile((prev) => ({ ...prev, [filename]: data }));
        }
      }
    } catch (err) {
      console.error(`Failed to fetch logs for ${filename}`, err);
    } finally {
      setLoadingFile((prev) => (prev === filename ? null : prev));
      if (isManual) {
        setTimeout(() => setRefreshing(false), 400);
      }
    }
  }, [token]);

  useEffect(() => {
    if (isOpen && token) {
      fetchLogFiles();
      fetchLogEntries(activeFile);
    }
  }, [isOpen, token, activeFile, fetchLogFiles, fetchLogEntries]);

  useEffect(() => {
    setVisibleLimit(LOG_PAGE_SIZE);
  }, [activeFile, searchQuery]);

  const handleSelectTab = (filename: string) => {
    if (filename === activeFile) return;
    setActiveFile(filename);
    setVisibleLimit(LOG_PAGE_SIZE);
  };

  const logEntries = logsByFile[activeFile] || [];
  const isInitialTabLoading = loadingFile === activeFile && logsByFile[activeFile] === undefined;

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return logEntries;
    return logEntries.filter((log) => {
      return (
        log.message?.toLowerCase().includes(q) ||
        log.user?.toLowerCase().includes(q) ||
        log.deviceName?.toLowerCase().includes(q) ||
        log.ip?.toLowerCase().includes(q) ||
        log.details?.login?.toLowerCase().includes(q) ||
        log.details?.ip?.toLowerCase().includes(q) ||
        log.details?.reason?.toLowerCase().includes(q)
      );
    });
  }, [logEntries, searchQuery]);

  const visibleLogs = useMemo(
    () => filteredLogs.slice(0, visibleLimit),
    [filteredLogs, visibleLimit]
  );

  const hasMoreLogs = filteredLogs.length > visibleLimit;

  if (!isOpen) return null;

  const getTabLabel = (file: LogFileInfo): string => {
    const key = file.name.toLowerCase();
    const labelMap: Record<string, string | undefined> = {
      action: t.actionLogs,
      audit: t.auditLogs,
      ping: t.pingLogs,
      sync: t.syncLogs,
      ip: t.ipLogs,
      auth: t.authLogs
    };
    const fallbackMap: Record<string, string> = {
      action: 'Action Log',
      audit: 'Map Audit',
      ping: 'Ping Log',
      sync: 'Sync Log',
      ip: 'Security / IP',
      auth: 'Auth Log'
    };
    const localized = labelMap[key]?.trim();
    if (localized) return localized;
    return fallbackMap[key] || file.filename || file.name || 'log';
  };

  const getLevelIcon = (level: string) => {
    switch (level) {
      case 'success':
        return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
      case 'warn':
        return <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
      case 'error':
        return <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />;
      default:
        return <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />;
    }
  };

  const getLevelBadge = (level: string) => {
    switch (level) {
      case 'success':
        return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20';
      case 'warn':
        return 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20';
      case 'error':
        return 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20';
      default:
        return 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/20';
    }
  };

  const isAuthTab = activeFile === 'auth.log';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4">
      <div className="w-full max-w-5xl h-[92dvh] sm:h-[85dvh] max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 p-3 sm:p-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="p-2 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl border border-indigo-500/20 shrink-0">
              <Terminal className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">{t.logs || 'Logs'}</h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {t.logsSubtitle || "Системні події, пінги, аудит безпеки та синхронізації"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              onClick={() => {
                fetchLogFiles();
                fetchLogEntries(activeFile, true);
              }}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-indigo-500 dark:text-indigo-400' : ''}`} />
              <span className="hidden sm:inline">{t.refresh}</span>
            </button>
            <button onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="p-3 sm:p-4 bg-slate-50/50 dark:bg-slate-950/20 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row gap-2.5 sm:gap-3 items-stretch md:items-center justify-between shrink-0">
          {/* Dynamic Log File Tabs (single compact scrollable row) */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-850 text-xs overflow-x-auto whitespace-nowrap w-full md:w-auto max-w-full min-w-0">
            {logFiles.map((file) => {
              const isSelected = activeFile === file.filename;
              const label = getTabLabel(file);
              const isCustom = !['action', 'ping', 'sync', 'audit', 'auth', 'ip'].includes(file.name.toLowerCase());
              return (
                <button
                  key={file.filename}
                  onClick={() => handleSelectTab(file.filename)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-900'
                  }`}
                >
                  <span>{label}</span>
                  {isCustom && !label.toLowerCase().endsWith('.log') && (
                    <span className={`text-[10px] px-1 rounded ${isSelected ? 'bg-indigo-500/50 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'}`}>
                      .log
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Search */}
          <div className="relative w-full md:w-64 shrink-0">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              placeholder={t.search}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Log Entries Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 font-mono text-xs bg-white dark:bg-slate-900">
          {isInitialTabLoading ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-500 gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-indigo-500" />
              <p>{t.loading || 'Loading...'}</p>
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-500 gap-2">
              <Activity className="w-8 h-8 opacity-20" />
              <p>{t.noLogsFound || "Записів не знайдено"}</p>
            </div>
          ) : isAuthTab ? (
            /* Auth Logs Tabular Format */
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">{t.logColDateTime || "Дата / Час"}</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">{t.logColLogin || "Логін"}</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">{t.logColIpAddress || "IP-адреса"}</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">{t.logColEventReason || "Подія / Причина"}</th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">{t.logColSessionDuration || "Термін сесії"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {visibleLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-950/60 transition-colors">
                      <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-indigo-700 dark:text-indigo-300">
                        {log.details?.login || log.user || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                        {log.details?.ip || log.ip || '-'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-medium ${getLevelBadge(log.level)}`}>
                          {log.level === 'error' && <ShieldAlert className="w-3 h-3" />}
                          {log.details?.reason || log.message}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">
                        {log.details?.sessionDuration || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            /* Standard Stream Format for Action/Ping/Sync/Audit/IP/Custom logs */
            <div className="space-y-1.5">
              {visibleLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-2.5 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100/80 dark:hover:bg-slate-950 border border-slate-200 dark:border-slate-800/80 rounded-lg flex items-start gap-3 transition-colors"
                >
                  <div className="mt-0.5">{getLevelIcon(log.level)}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mb-0.5">
                      <span>[{new Date(log.timestamp).toLocaleString()}]</span>
                      <span className={`px-1.5 py-0.5 rounded border uppercase font-semibold text-[9px] ${getLevelBadge(log.level)}`}>
                        {log.level}
                      </span>
                      {log.user && (
                        <span className="text-indigo-700 dark:text-indigo-300 font-semibold">@{log.user}</span>
                      )}
                      {(log.deviceName || log.ip) && (
                        <span className="text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800">
                          {log.deviceName || ''} {log.ip ? `(${log.ip})` : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-800 dark:text-slate-200 leading-relaxed break-words">{log.message}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {hasMoreLogs && (
            <div className="mt-4 flex justify-center">
              <button
                onClick={() => setVisibleLimit((prev) => prev + LOG_PAGE_SIZE)}
                className="px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                {t.loadOlderEntries || 'Load older entries'} ({filteredLogs.length - visibleLogs.length})
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 sm:px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-1 shrink-0">
          <span>
            {t.showingEntries || 'Showing'} {visibleLogs.length} / {filteredLogs.length} ({activeFile})
          </span>
          <span>{t.logsRetentionInfo || "Логи автоматично зберігаються у папці /logs"}</span>
        </div>
      </div>
    </div>
  );
};
