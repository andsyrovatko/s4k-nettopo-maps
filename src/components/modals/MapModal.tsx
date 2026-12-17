import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { NetworkMap } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, mapApiErrorToFieldErrors, scrollModalToError } from '../../utils/formValidation';
import { X, Map, Trash2, Layers } from 'lucide-react';

interface MapModalProps {
  isOpen: boolean;
  onClose: () => void;
  mapToEdit?: NetworkMap | null;
  defaultCategoryId?: string;
  onSaved: () => void;
}

export const MapModal: React.FC<MapModalProps> = ({ isOpen, onClose, mapToEdit, defaultCategoryId, onSaved }) => {
  const { language, token, user, mapCategories, getEffectiveCategoryAccess } = useAuth();
  const t = getTranslation(language);
  const isGlobalRootAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
  const canUseUncategorized = isGlobalRootAdmin || user?.role === 'MAPS_ADMIN';
  const writableCategories = isGlobalRootAdmin
    ? mapCategories
    : mapCategories.filter((c) => getEffectiveCategoryAccess(c.id) === 'RW');

  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const modalBodyRef = useRef<HTMLDivElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const categorySelectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (mapToEdit) {
      setName(mapToEdit.name);
      setCategoryId(mapToEdit.categoryId || (isGlobalRootAdmin ? 'uncategorized' : (writableCategories[0]?.id || '')));
    } else {
      setName('');
      const fallbackCat = isGlobalRootAdmin ? 'uncategorized' : (writableCategories[0]?.id || '');
      const hasDefaultWritable =
        !!defaultCategoryId &&
        (writableCategories.some((c) => c.id === defaultCategoryId) ||
          (canUseUncategorized && defaultCategoryId === 'uncategorized'));
      const initialCat = hasDefaultWritable ? defaultCategoryId! : fallbackCat;
      setCategoryId(initialCat);
    }
    setError('');
    setFieldErrors({});
    setConfirmDelete(false);
  }, [mapToEdit, isOpen, mapCategories, defaultCategoryId]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFieldErrors({ name: true });
      setError(t.fillRequiredFields || t.name || 'Map name is required');
      scrollModalToError(modalBodyRef, errorBannerRef, nameInputRef);
      return;
    }

    if (!canUseUncategorized && !writableCategories.some((c) => c.id === categoryId)) {
      setFieldErrors({ categoryId: true });
      setError(t.apiErrors?.ERR_FORBIDDEN_MAP_CATEGORY || 'Write access (RW) to the target category is required');
      scrollModalToError(modalBodyRef, errorBannerRef, categorySelectRef);
      return;
    }

    setSaving(true);
    setError('');
    setFieldErrors({});

    try {
      const url = mapToEdit ? `/api/maps/${mapToEdit.id}` : '/api/maps';
      const method = mapToEdit ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: name.trim(),
          categoryId: categoryId || 'uncategorized'
        })
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const mapped = mapApiErrorToFieldErrors(data);
        setFieldErrors(Object.keys(mapped).length > 0 ? mapped : { name: true });
        setError(translateApiError(data, t) || data.error || 'Error saving map');
        scrollModalToError(modalBodyRef, errorBannerRef, mapped.categoryId ? categorySelectRef : nameInputRef);
        return;
      }

      onSaved();
      onClose();
    } catch (err: any) {
      setError(translateApiError(err, t) || err.message);
      scrollModalToError(modalBodyRef, errorBannerRef);
    } finally {
      setSaving(false);
    }
  };

  const modalNode = (
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-sm p-2 sm:p-4 select-text">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] flex flex-col my-auto shrink-0">
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
          <div className="flex items-center gap-2 font-bold text-sm text-indigo-600 dark:text-indigo-400 min-w-0">
            <Map className="w-5 h-5 shrink-0" />
            <span className="truncate">{mapToEdit ? t.edit : t.addMap}</span>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-4 custom-scrollbar">
            {error && (
            <div ref={errorBannerRef} className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.name}</label>
            <input
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => { setName(e.target.value); setFieldErrors(prev => ({ ...prev, name: false })); }}
              placeholder={t.mapNamePlaceholder || "e.g. Map #1, 5, Street str."}
              className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 ${fieldErrors.name ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-500" />
              <span>{t.mapCategory}</span>
            </label>
            <select
              ref={categorySelectRef}
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setFieldErrors(prev => ({ ...prev, categoryId: false }));
              }}
              className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 font-medium ${fieldErrors.categoryId ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
            >
              {isGlobalRootAdmin && (
                <option value="uncategorized" className="bg-white dark:bg-slate-800 italic">
                  {t.noCategorySelect || '-- Без категорії --'}
                </option>
              )}
              {writableCategories.map((c) => (
                <option key={c.id} value={c.id} className="bg-white dark:bg-slate-800">
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          </div>

          <div className="shrink-0 px-4 sm:px-5 py-3 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteMap || 'Видалити цю карту?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      try {
                        const res = await fetch(`/api/maps/${mapToEdit!.id}`, {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${token}` }
                        });
                        if (res.ok) {
                          onSaved();
                          onClose();
                        } else {
                          const data = await res.json().catch(() => ({}));
                          setError(translateApiError(data, t));
                          scrollModalToError(modalBodyRef, errorBannerRef);
                        }
                      } catch (err: any) {
                        setError(translateApiError(err, t));
                        scrollModalToError(modalBodyRef, errorBannerRef);
                      } finally {
                        setSaving(false);
                      }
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
                {mapToEdit ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-600/10 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.delete || 'Видалити'}</span>
                  </button>
                ) : <div />}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 whitespace-nowrap"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-3.5 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg shadow-md shadow-indigo-500/25 shrink-0 whitespace-nowrap"
                  >
                    {saving ? (t.saving || 'Збереження...') : t.save}
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
