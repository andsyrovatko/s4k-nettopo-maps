import React, { useState, useEffect } from 'react';
import { MapZone } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';
import { formatNoteLineBreaks } from '../../utils/noteUtils';
import { X, SquareDashed, Lock, Unlock, Trash2 } from 'lucide-react';

interface ZoneModalProps {
  isOpen: boolean;
  onClose: () => void;
  zoneToEdit?: MapZone | null;
  onSave: (zoneData: {
    title: string;
    color: string;
    borderStyle: 'dashed' | 'solid';
    locked: boolean;
  }) => void;
  onDelete?: () => void;
}

const ZONE_COLOR_PRESETS = [
  '#6366f1', // Indigo
  '#10b981', // Emerald
  '#3b82f6', // Blue
  '#f59e0b', // Amber
  '#ef4444', // Rose
  '#a855f7', // Purple
  '#06b6d4', // Cyan
  '#64748b', // Slate
];

export const ZoneModal: React.FC<ZoneModalProps> = ({
  isOpen,
  onClose,
  zoneToEdit,
  onSave,
  onDelete,
}) => {
  const { language } = useAuth();
  const t = getTranslation(language);

  const [title, setTitle] = useState('');
  const [color, setColor] = useState('#6366f1');
  const [borderStyle, setBorderStyle] = useState<'dashed' | 'solid'>('dashed');
  const [locked, setLocked] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (zoneToEdit) {
      setTitle(zoneToEdit.title || '');
      setColor(zoneToEdit.color || '#6366f1');
      setBorderStyle(zoneToEdit.borderStyle === 'solid' ? 'solid' : 'dashed');
      setLocked(Boolean(zoneToEdit.locked));
    } else {
      setTitle('');
      setColor('#6366f1');
      setBorderStyle('dashed');
      setLocked(false);
    }
    setConfirmDelete(false);
  }, [zoneToEdit, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(color.trim()) ? color.trim() : '#6366f1';
    onSave({
      title: formatNoteLineBreaks(title),
      color: safeColor,
      borderStyle,
      locked,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/80 p-2 sm:p-4 overflow-y-auto select-text">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] flex flex-col my-auto shrink-0">
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 min-w-0">
            <SquareDashed className="w-5 h-5 shrink-0" />
            <span className="truncate">{zoneToEdit ? (t.editZone || 'Edit Zone / Frame') : (t.addZone || 'Add Zone / Frame')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-4 custom-scrollbar">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.zoneTitle || 'Zone Title'}
              </label>
              <textarea
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t.zoneTitlePlaceholder || 'e.g. Building #2\nGuard: +380...'}
                rows={3}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 resize-y min-h-[76px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t.color || 'Color'}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {ZONE_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setColor(preset)}
                    className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                      color.toLowerCase() === preset.toLowerCase()
                        ? 'scale-110 border-slate-900 dark:border-white ring-2 ring-indigo-500/40'
                        : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: preset }}
                    title={preset}
                  />
                ))}
                <div className="flex items-center gap-1.5 ml-auto">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#6366f1'}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    maxLength={7}
                    className="w-20 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {t.borderStyle || 'Border Style'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBorderStyle('dashed')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    borderStyle === 'dashed'
                      ? 'bg-indigo-600 border-indigo-500 text-white shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-750'
                  }`}
                >
                  <span className="w-5 border-t-2 border-dashed border-current" />
                  <span>{t.borderDashed || 'Dashed'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBorderStyle('solid')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    borderStyle === 'solid'
                      ? 'bg-indigo-600 border-indigo-500 text-white shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-750'
                  }`}
                >
                  <span className="w-5 border-t-2 border-solid border-current" />
                  <span>{t.borderSolid || 'Solid'}</span>
                </button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1">
              <label className="flex items-center justify-between gap-2 cursor-pointer select-text">
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {locked ? (
                    <Lock className="w-4 h-4 text-amber-500" />
                  ) : (
                    <Unlock className="w-4 h-4 text-slate-400" />
                  )}
                  <span>{t.lockFrame || 'Lock Frame'}</span>
                </span>
                <input
                  type="checkbox"
                  checked={locked}
                  onChange={(e) => setLocked(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                />
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t.zoneLockedHint || 'Locked frames pass clicks through so hosts inside can be dragged freely'}
              </p>
            </div>
          </div>

          <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteZone || 'Delete this zone?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onDelete?.();
                      onClose();
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-lg shadow-sm cursor-pointer transition-colors"
                  >
                    {t.yes || 'Так'}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setConfirmDelete(false);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer transition-colors"
                  >
                    {t.no || 'Ні'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                {zoneToEdit && onDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-600/10 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.delete || 'Видалити'}</span>
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors shadow-md shadow-indigo-500/25 cursor-pointer"
                  >
                    {t.save}
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
