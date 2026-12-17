import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  HardDriveDownload,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { getTranslation, translateApiError } from '../../i18n';
import { Language } from '../../types';

interface BackupFileItem {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

interface DatabaseBackupSectionProps {
  isOpen: boolean;
  token: string | null;
  language: Language;
  demoMode: boolean;
}

type ConfirmActionState =
  | { type: 'restore-file'; file: File; label: string }
  | { type: 'restore-backup'; filename: string; label: string }
  | { type: 'delete-backup'; filename: string; label: string }
  | null;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatBackupDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

export const DatabaseBackupSection: React.FC<DatabaseBackupSectionProps> = ({
  isOpen,
  token,
  language,
  demoMode,
}) => {
  const t = getTranslation(language);

  const [enabled, setEnabled] = useState(true);
  const [intervalHours, setIntervalHours] = useState(24);
  const [retentionCount, setRetentionCount] = useState(7);
  const [backups, setBackups] = useState<BackupFileItem[]>([]);
  const [serverDemoMode, setServerDemoMode] = useState(false);

  const [loading, setLoading] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [downloadingName, setDownloadingName] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [deletingName, setDeletingName] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState>(null);

  const isDemo = demoMode || serverDemoMode;
  const demoTooltip = isDemo ? t.backupDemoDisabledTooltip : undefined;
  const isBusy = loading || savingConfig || creatingBackup || restoring || Boolean(deletingName);

  const fetchBackups = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/backups', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: translateApiError(data, t) || t.backupLoadError });
        return;
      }
      const cfg = data.config || data;
      setEnabled(typeof cfg.enabled === 'boolean' ? cfg.enabled : true);
      setIntervalHours(typeof cfg.intervalHours === 'number' ? cfg.intervalHours : 24);
      setRetentionCount(typeof cfg.retentionCount === 'number' ? cfg.retentionCount : 7);
      setBackups(Array.isArray(data.backups) ? data.backups : []);
      setServerDemoMode(Boolean(data.demoMode));
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: translateApiError(err, t) || t.backupLoadError });
    } finally {
      setLoading(false);
    }
  }, [token, t]);

  useEffect(() => {
    if (isOpen && token) {
      setStatusMsg(null);
      fetchBackups();
    }
  }, [isOpen, token, fetchBackups]);

  const handleSaveConfig = async () => {
    if (!token || isDemo) return;
    setSavingConfig(true);
    setStatusMsg(null);
    try {
      const payload = {
        enabled,
        intervalHours: Math.max(1, Math.min(720, Math.floor(Number(intervalHours) || 24))),
        retentionCount: Math.max(1, Math.min(100, Math.floor(Number(retentionCount) || 7))),
      };
      const res = await fetch('/api/admin/backups/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: translateApiError(data, t) });
        return;
      }
      setEnabled(Boolean(data.enabled));
      setIntervalHours(Number(data.intervalHours) || payload.intervalHours);
      setRetentionCount(Number(data.retentionCount) || payload.retentionCount);
      setStatusMsg({ type: 'success', text: t.backupConfigSaved });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: translateApiError(err, t) });
    } finally {
      setSavingConfig(false);
    }
  };

  const triggerAuthenticatedDownload = async (filename: string) => {
    if (!token || isDemo) return;
    setDownloadingName(filename);
    try {
      const res = await fetch(`/api/admin/backups/${encodeURIComponent(filename)}`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(translateApiError(errData, t) || t.backupDownloadError);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(objectUrl);
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || t.backupDownloadError,
      });
    } finally {
      setDownloadingName(null);
    }
  };

  const handleCreateBackup = async (andDownload: boolean) => {
    if (!token || isDemo) return;
    setCreatingBackup(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/backups/now', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: translateApiError(data, t) });
        return;
      }
      setStatusMsg({
        type: 'success',
        text: (t.backupCreatedSuccess || 'Backup created: {filename}').replace(
          '{filename}',
          data.filename || ''
        ),
      });
      await fetchBackups();
      if (andDownload && data.filename) {
        await triggerAuthenticatedDownload(data.filename);
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: translateApiError(err, t) });
    } finally {
      setCreatingBackup(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction || !token || isDemo) return;
    const action = confirmAction;
    setConfirmAction(null);
    setStatusMsg(null);

    if (action.type === 'delete-backup') {
      setDeletingName(action.filename);
      try {
        const res = await fetch(`/api/admin/backups/${encodeURIComponent(action.filename)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setStatusMsg({ type: 'error', text: translateApiError(data, t) });
          return;
        }
        setStatusMsg({
          type: 'success',
          text: (t.backupDeletedSuccess || 'Backup deleted: {filename}').replace(
            '{filename}',
            action.filename
          ),
        });
        await fetchBackups();
      } catch (err: any) {
        setStatusMsg({ type: 'error', text: translateApiError(err, t) });
      } finally {
        setDeletingName(null);
      }
      return;
    }

    setRestoring(true);
    try {
      let res: Response;
      if (action.type === 'restore-file') {
        const formData = new FormData();
        formData.append('file', action.file);
        res = await fetch('/api/admin/backups/restore/upload', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
      } else {
        res = await fetch(
          `/api/admin/backups/restore/${encodeURIComponent(action.filename)}`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: translateApiError(data, t) });
        return;
      }

      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setStatusMsg({ type: 'success', text: t.backupRestoredSuccess });
      setTimeout(() => {
        window.location.reload();
      }, 800);
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: translateApiError(err, t) });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
            <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>{t.backupSectionTitle}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {t.backupSectionDesc}
          </p>
        </div>
        <button
          type="button"
          onClick={fetchBackups}
          disabled={loading}
          title={t.backupRefresh}
          className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/70 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t.backupRefresh}</span>
        </button>
      </div>

      {statusMsg && (
        <div
          className={`p-2.5 rounded-lg text-xs border ${
            statusMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Automated Backup Schedule Configuration */}
      <div className="p-3 bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3">
        <div className="flex items-center justify-between gap-4">
          <label
            htmlFor="backupEnabledToggle"
            className="text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {t.backupEnabledLabel}
          </label>
          <button
            id="backupEnabledToggle"
            type="button"
            role="switch"
            aria-checked={enabled}
            disabled={isDemo}
            title={demoTooltip}
            onClick={() => setEnabled(!enabled)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${
              enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                enabled ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              {t.backupIntervalHoursLabel}
            </label>
            <input
              type="number"
              min={1}
              max={720}
              disabled={isDemo}
              title={demoTooltip}
              value={intervalHours}
              onChange={(e) =>
                setIntervalHours(Math.max(1, Math.min(720, Math.floor(Number(e.target.value) || 1))))
              }
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              {t.backupRetentionCountLabel}
            </label>
            <input
              type="number"
              min={1}
              max={100}
              disabled={isDemo}
              title={demoTooltip}
              value={retentionCount}
              onChange={(e) =>
                setRetentionCount(Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))))
              }
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCreateBackup(false)}
              disabled={isDemo || isBusy}
              title={demoTooltip}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600/10 dark:bg-indigo-600/20 hover:bg-indigo-600/20 dark:hover:bg-indigo-600/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{creatingBackup ? t.backupCreating : t.backupNow}</span>
            </button>
            <button
              type="button"
              onClick={() => handleCreateBackup(true)}
              disabled={isDemo || isBusy}
              title={demoTooltip}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600/10 dark:bg-emerald-600/20 hover:bg-emerald-600/20 dark:hover:bg-emerald-600/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <HardDriveDownload className="w-3.5 h-3.5" />
              <span>{t.backupAndDownload}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={isDemo || isBusy}
            title={demoTooltip}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingConfig ? t.saving : t.backupSaveConfig}</span>
          </button>
        </div>
      </div>

      {/* Restore from File */}
      <div className="p-3 bg-white dark:bg-slate-900/70 border border-amber-200/80 dark:border-amber-500/30 rounded-lg space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
          <Upload className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          <span>{t.backupRestoreFromFileTitle}</span>
        </div>

        <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t.backupRestoreWarning}</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <input
              ref={fileInputRef}
              type="file"
              accept=".db,.sqlite,.sqlite3"
              disabled={isDemo || restoring}
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setSelectedFile(file);
              }}
              className="hidden"
              id="backupRestoreFileInput"
            />
            <label
              htmlFor="backupRestoreFileInput"
              title={demoTooltip}
              className={`px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 shrink-0 ${
                isDemo || restoring
                  ? 'opacity-50 cursor-not-allowed pointer-events-none'
                  : 'cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700/70'
              }`}
            >
              {t.backupSelectFile}
            </label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
              {selectedFile
                ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                : t.backupNoFileSelected}
            </span>
          </div>

          <button
            type="button"
            disabled={isDemo || !selectedFile || isBusy}
            title={demoTooltip}
            onClick={() => {
              if (!selectedFile) return;
              setConfirmAction({
                type: 'restore-file',
                file: selectedFile,
                label: selectedFile.name,
              });
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{restoring ? t.backupRestoring : t.backupRestoreButton}</span>
          </button>
        </div>
      </div>

      {/* Existing Backups List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t.backupListTitle} ({backups.length})
          </span>
        </div>

        {backups.length === 0 ? (
          <div className="p-3 text-center text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-lg">
            {t.backupListEmpty}
          </div>
        ) : (
          <div className="max-h-56 overflow-y-auto overscroll-contain divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-lg">
            {backups.map((b) => {
              const isPreRestore = b.filename.startsWith('pre_restore_');
              return (
                <div
                  key={b.filename}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate">
                        {b.filename}
                      </span>
                      {isPreRestore && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-medium">
                          {t.backupPreRestoreBadge}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                      <span>{formatBackupDate(b.createdAt)}</span>
                      <span>•</span>
                      <span className="font-mono">{formatBytes(b.sizeBytes)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isDemo || downloadingName === b.filename || restoring}
                      title={demoTooltip || t.backupDownload}
                      onClick={() => triggerAuthenticatedDownload(b.filename)}
                      className="flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Download className="w-3 h-3" />
                      <span>{t.backupDownload}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isDemo || isBusy}
                      title={demoTooltip || t.backupRestore}
                      onClick={() =>
                        setConfirmAction({
                          type: 'restore-backup',
                          filename: b.filename,
                          label: b.filename,
                        })
                      }
                      className="flex items-center gap-1 px-2 py-1 rounded border border-amber-300 dark:border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{t.backupRestore}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isDemo || isBusy}
                      title={demoTooltip || t.backupDelete}
                      onClick={() =>
                        setConfirmAction({
                          type: 'delete-backup',
                          filename: b.filename,
                          label: b.filename,
                        })
                      }
                      className="p-1.5 rounded border border-rose-200 dark:border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 z-[350] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-2 sm:p-4">
          <div className="w-full max-w-md max-h-[90dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle
                  className={`w-5 h-5 shrink-0 ${
                    confirmAction.type === 'delete-backup'
                      ? 'text-rose-500'
                      : 'text-amber-500'
                  }`}
                />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {confirmAction.type === 'delete-backup'
                    ? t.backupConfirmDeleteTitle
                    : t.backupConfirmRestoreTitle}
                </h4>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                {(confirmAction.type === 'delete-backup'
                  ? t.backupConfirmDeleteMessage
                  : t.backupConfirmRestoreMessage
                ).replace('{target}', confirmAction.label)}
              </p>
            </div>

            <div className="shrink-0 flex items-center justify-end gap-2 px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg text-white ${
                  confirmAction.type === 'delete-backup'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-amber-600 hover:bg-amber-500'
                }`}
              >
                {confirmAction.type === 'delete-backup' ? t.backupDelete : t.backupRestore}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
