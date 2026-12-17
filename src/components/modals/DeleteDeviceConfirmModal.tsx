import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Map as MapIcon, Trash2, Unlink, X } from 'lucide-react';
import { NetworkMap } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';

interface DeleteDeviceConfirmModalProps {
  isOpen: boolean;
  deviceName: string;
  affectedMaps: NetworkMap[];
  saving: boolean;
  onConfirm: (mapAction: 'detach' | 'remove') => void;
  onCancel: () => void;
}

export const DeleteDeviceConfirmModal: React.FC<DeleteDeviceConfirmModalProps> = ({
  isOpen,
  deviceName,
  affectedMaps,
  saving,
  onConfirm,
  onCancel,
}) => {
  const { language } = useAuth();
  const t = getTranslation(language);

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[450] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-sm p-2 sm:p-4 select-text">
      <div className="w-full max-w-md max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100">
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/30">
          <div className="flex items-center gap-2 font-bold text-sm text-amber-600 dark:text-amber-400 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">{t.confirmDeleteDevice || 'Delete this device?'}</span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 text-xs">
          <p className="text-slate-700 dark:text-slate-300 leading-relaxed break-words">
            <strong className="font-semibold text-slate-900 dark:text-white">{deviceName}</strong>
            {' — '}
            {t.deviceUsedOnMapsWarning || 'This device is currently placed on the following maps:'}
          </p>

          <ul className="max-h-36 overflow-y-auto overscroll-contain space-y-1.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
            {affectedMaps.map((m) => (
              <li key={m.id} className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-medium">
                <MapIcon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="truncate">{m.name}</span>
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => onConfirm('detach')}
              className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold transition-colors cursor-pointer"
            >
              <Unlink className="w-3.5 h-3.5 shrink-0" />
              <span>{t.deleteKeepDetached || 'Delete from catalog & keep on maps as Detached'}</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => onConfirm('remove')}
              className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-semibold transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>{t.deleteAndRemoveFromMaps || 'Delete from catalog & remove from maps'}</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={onCancel}
              className="w-full px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold transition-colors cursor-pointer"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

