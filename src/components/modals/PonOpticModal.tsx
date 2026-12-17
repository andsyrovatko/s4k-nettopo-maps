import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { GitBranch, Save, Trash2, X } from 'lucide-react';
import { Device, MapNode, PonElementType, PonPortSide, PonSplitRatio } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, scrollModalToError } from '../../utils/formValidation';

export interface PonOpticFormResult {
  label: string;
  ponElementType: PonElementType;
  ponSplitRatio: PonSplitRatio;
  ponInSide: PonPortSide;
  ponOutSide: PonPortSide;
  notes: string;
}

interface PonOpticModalProps {
  isOpen: boolean;
  onClose: () => void;
  nodeToEdit?: MapNode | null;
  deviceToEdit?: Device | null;
  isCatalogMode?: boolean;
  onSaveNode?: (data: PonOpticFormResult) => void;
  onDeleteNode?: (nodeId: string) => void;
  onSavedCatalog?: () => void;
}

const SPLIT_RATIOS: PonSplitRatio[] = ['1:2', '1:4', '1:8', '1:16', '1:32', '1:64'];
const PORT_SIDES: PonPortSide[] = ['top', 'bottom', 'left', 'right'];

function getOppositeSide(side: PonPortSide): PonPortSide {
  switch (side) {
    case 'left': return 'right';
    case 'right': return 'left';
    case 'top': return 'bottom';
    case 'bottom': return 'top';
  }
}

function buildDefaultPonLabel(elType: PonElementType, ratio: PonSplitRatio): string {
  const ratioStr = ratio && ratio !== 'none' ? ratio : '';
  if (elType === 'splitter') return ratioStr || '1:8';
  if (elType === 'pon_box') return ratioStr ? `PON-BOX ${ratioStr}` : 'PON-BOX';
  return ratioStr ? `FOB ${ratioStr}` : 'FOB';
}

export const PonOpticModal: React.FC<PonOpticModalProps> = ({
  isOpen,
  onClose,
  nodeToEdit,
  deviceToEdit,
  isCatalogMode = false,
  onSaveNode,
  onDeleteNode,
  onSavedCatalog,
}) => {
  const { language, token } = useAuth();
  const t = getTranslation(language);

  const [ponElementType, setPonElementType] = useState<PonElementType>('splitter');
  const [ponSplitRatio, setPonSplitRatio] = useState<PonSplitRatio>('1:8');
  const [label, setLabel] = useState('');
  const [ponInSide, setPonInSide] = useState<PonPortSide>('left');
  const [ponOutSide, setPonOutSide] = useState<PonPortSide>('right');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const modalBodyRef = useRef<HTMLFormElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const labelInputRef = useRef<HTMLInputElement>(null);

  const editingEntity = isCatalogMode ? deviceToEdit : nodeToEdit;
  const isEdit = Boolean(editingEntity && editingEntity.id);

  useEffect(() => {
    if (!isOpen) return;
    if (editingEntity) {
      const elType = editingEntity.ponElementType || 'splitter';
      const ratio = editingEntity.ponSplitRatio || (elType === 'splitter' ? '1:8' : 'none');
      const inSide = editingEntity.ponInSide || 'left';
      const rawOutSide = editingEntity.ponOutSide || 'right';
      const outSide = rawOutSide === inSide ? getOppositeSide(inSide) : rawOutSide;

      setPonElementType(elType);
      setPonSplitRatio(ratio);
      setLabel((isCatalogMode ? (deviceToEdit?.name || '') : (nodeToEdit?.label || '')) || buildDefaultPonLabel(elType, ratio));
      setPonInSide(inSide);
      setPonOutSide(outSide);
      setNotes(editingEntity.notes || '');
    } else {
      setPonElementType('splitter');
      setPonSplitRatio('1:8');
      setLabel('1:8');
      setPonInSide('left');
      setPonOutSide('right');
      setNotes('');
    }
    setError('');
    setFieldErrors({});
    setConfirmDelete(false);
  }, [isOpen, editingEntity, isCatalogMode, deviceToEdit, nodeToEdit]);

  if (!isOpen) return null;

  const sideLabel = (side: PonPortSide): string => {
    switch (side) {
      case 'top': return t.ponSideTop || 'Top';
      case 'bottom': return t.ponSideBottom || 'Bottom';
      case 'left': return t.ponSideLeft || 'Left';
      case 'right': return t.ponSideRight || 'Right';
    }
  };

  const handleElementTypeChange = (nextType: PonElementType) => {
    const prevAuto = buildDefaultPonLabel(ponElementType, ponSplitRatio);
    const nextRatio: PonSplitRatio = nextType === 'splitter' && ponSplitRatio === 'none' ? '1:8' : ponSplitRatio;
    setPonElementType(nextType);
    setPonSplitRatio(nextRatio);
    if (!label.trim() || label.trim() === prevAuto) {
      setLabel(buildDefaultPonLabel(nextType, nextRatio));
    }
  };

  const handleRatioChange = (nextRatio: PonSplitRatio) => {
    const prevAuto = buildDefaultPonLabel(ponElementType, ponSplitRatio);
    setPonSplitRatio(nextRatio);
    if (!label.trim() || label.trim() === prevAuto) {
      setLabel(buildDefaultPonLabel(ponElementType, nextRatio));
    }
  };

  const handleInSideSelect = (side: PonPortSide) => {
    if (side === ponOutSide) return;
    setPonInSide(side);
    setError('');
  };

  const handleOutSideSelect = (side: PonPortSide) => {
    if (side === ponInSide) return;
    setPonOutSide(side);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalLabel = label.trim() || buildDefaultPonLabel(ponElementType, ponSplitRatio);

    if (ponInSide === ponOutSide) {
      setError(t.apiErrors?.ERR_PON_SAME_SIDES || 'Input side (IN) and Output side (OUT) cannot be the same');
      scrollModalToError(modalBodyRef, errorBannerRef);
      return;
    }

    if (isCatalogMode) {
      setSaving(true);
      setError('');
      setFieldErrors({});
      try {
        const url = isEdit ? `/api/devices/${deviceToEdit!.id}` : '/api/devices';
        const method = isEdit ? 'PUT' : 'POST';
        const res = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: finalLabel,
            ip: '',
            type: 'gpon_optic',
            shape: 'rectangle',
            pingEnabled: false,
            disablePortMonitoring: true,
            manualCategory: 'gpon_optic',
            ponElementType,
            ponSplitRatio,
            ponInSide,
            ponOutSide,
            notes: notes.trim(),
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setFieldErrors({ label: true });
          setError(translateApiError(data, t));
          scrollModalToError(modalBodyRef, errorBannerRef, labelInputRef);
          return;
        }
        onSavedCatalog?.();
        onClose();
      } catch (err: any) {
        setError(translateApiError(err, t));
        scrollModalToError(modalBodyRef, errorBannerRef);
      } finally {
        setSaving(false);
      }
      return;
    }

    onSaveNode?.({
      label: finalLabel,
      ponElementType,
      ponSplitRatio,
      ponInSide,
      ponOutSide,
      notes: notes.trim(),
    });
    onClose();
  };

  const handleDeleteCatalogDevice = async () => {
    if (!deviceToEdit?.id) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/devices/${deviceToEdit.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(translateApiError(data, t));
        return;
      }
      onSavedCatalog?.();
      onClose();
    } catch (err: any) {
      setError(translateApiError(err, t));
    } finally {
      setSaving(false);
    }
  };

  const previewLabel = label.trim() || buildDefaultPonLabel(ponElementType, ponSplitRatio);

  const modalContent = (
    <div className="fixed inset-0 z-[310] flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4 select-text">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 my-auto shrink-0 max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-sky-50/70 dark:bg-sky-950/20 shrink-0">
          <div className="flex items-center gap-2 font-bold text-sm text-sky-600 dark:text-sky-400 min-w-0">
            <GitBranch className="w-4 h-4 shrink-0" />
            <span className="truncate">{isEdit ? `${t.edit}: ${t.catGponOptic || 'GPON / Passive Optic'}` : (t.addGponOptic || 'Add GPON / Passive Optic')}</span>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-4">
          {error && (
            <div ref={errorBannerRef} className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs rounded-lg">
              {error}
            </div>
          )}

          {/* Element Type */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
              {t.ponElementType || 'Element Type'}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {([
                { id: 'splitter', label: t.ponSplitter || 'Splitter' },
                { id: 'pon_box', label: t.ponBox || 'PON-BOX' },
                { id: 'fob', label: t.ponFob || 'FOB' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleElementTypeChange(opt.id)}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                    ponElementType === opt.id
                      ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300 shadow-xs'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Split Ratio & Custom Label */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t.ponSplitRatio || 'Split Ratio'}
              </label>
              <select
                value={ponSplitRatio}
                onChange={(e) => handleRatioChange(e.target.value as PonSplitRatio)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 cursor-pointer"
              >
                {ponElementType !== 'splitter' && (
                  <option value="none">{t.ponRatioNone || 'None'}</option>
                )}
                {SPLIT_RATIOS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t.ponCustomLabel || 'Custom Label / Box ID'}
              </label>
              <input
                ref={labelInputRef}
                type="text"
                value={label}
                onChange={(e) => {
                  setLabel(e.target.value);
                  setFieldErrors(prev => ({ ...prev, label: false }));
                }}
                placeholder={buildDefaultPonLabel(ponElementType, ponSplitRatio)}
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 ${
                  fieldErrors.label ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'
                }`}
              />
            </div>
          </div>

          {/* Mutually Exclusive IN / OUT Anchor Side Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
            <div>
              <label className="block text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mb-1.5">
                {t.ponInSide || 'Input Side (IN)'}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {PORT_SIDES.map((side) => {
                  const isDisabled = side === ponOutSide;
                  const isSelected = side === ponInSide;
                  return (
                    <button
                      key={`in-${side}`}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => handleInSideSelect(side)}
                      className={`px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                        isDisabled
                          ? 'opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-400'
                          : isSelected
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-400 cursor-pointer'
                      }`}
                    >
                      {sideLabel(side)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-sky-600 dark:text-sky-400 mb-1.5">
                {t.ponOutSide || 'Output Side (OUT)'}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {PORT_SIDES.map((side) => {
                  const isDisabled = side === ponInSide;
                  const isSelected = side === ponOutSide;
                  return (
                    <button
                      key={`out-${side}`}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => handleOutSideSelect(side)}
                      className={`px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                        isDisabled
                          ? 'opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-400'
                          : isSelected
                          ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold cursor-pointer'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-sky-400 cursor-pointer'
                      }`}
                    >
                      {sideLabel(side)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live Mini-Box Preview */}
          <div className="flex items-center justify-center py-4 px-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-950/60">
            <div className="relative px-4 py-2.5 rounded-lg border-2 border-sky-500 bg-sky-50 dark:bg-[#0c2231] text-sky-900 dark:text-sky-100 shadow-sm min-w-[110px] text-center">
              <div className="text-[9px] uppercase font-bold tracking-wider text-sky-600 dark:text-sky-400">
                {ponElementType === 'splitter' ? 'Splitter' : ponElementType === 'pon_box' ? 'PON-BOX' : 'FOB'}
              </div>
              <div className="text-xs font-bold font-mono">{previewLabel}</div>
              {(['in', 'out'] as const).map((dir) => {
                const side = dir === 'in' ? ponInSide : ponOutSide;
                const posClass =
                  side === 'top'
                    ? '-top-2.5 left-1/2 -translate-x-1/2'
                    : side === 'bottom'
                    ? '-bottom-2.5 left-1/2 -translate-x-1/2'
                    : side === 'left'
                    ? 'top-1/2 -left-4 -translate-y-1/2'
                    : 'top-1/2 -right-5 -translate-y-1/2';
                return (
                  <span
                    key={dir}
                    className={`absolute ${posClass} px-1 py-0.2 rounded text-[8px] font-mono font-bold uppercase shadow-xs border ${
                      dir === 'in'
                        ? 'bg-emerald-500 text-white border-emerald-600'
                        : 'bg-sky-500 text-white border-sky-600'
                    }`}
                  >
                    {dir.toUpperCase()}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Description / Cable Note */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t.ponCableNote || 'Description / Cable Note'}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="FinMark UT002-SM-15"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 resize-none"
            />
          </div>

          </div>

          {/* Footer */}
          <div className="px-4 sm:px-5 py-3 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 shrink-0">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDelete || 'Delete this element?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      if (isCatalogMode) {
                        handleDeleteCatalogDevice();
                      } else if (nodeToEdit?.id) {
                        onDeleteNode?.(nodeToEdit.id);
                        onClose();
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-lg cursor-pointer"
                  >
                    {t.yes || 'Yes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer"
                  >
                    {t.no || 'No'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                {isEdit ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-600/10 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.delete}</span>
                  </button>
                ) : <div />}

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
                    disabled={saving}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg shadow-md shadow-sky-500/20 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? t.saving : t.save}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
