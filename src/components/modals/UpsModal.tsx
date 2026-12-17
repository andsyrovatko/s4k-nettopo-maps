import React, { useEffect, useState, useRef } from 'react';
import { BatteryCharging, Save, Trash2, X, Zap } from 'lucide-react';
import { MapNode } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';
import { ERROR_INPUT_CLASSES, scrollModalToError } from '../../utils/formValidation';
import { formatUpsSubtitle } from '../../utils/nodeGeometry';
import { getChargingVoltage } from '../../utils/upsTelemetry';

export interface UpsFormResult {
  label: string;
  upsType: string;
  upsVoltage: string;
  upsCapacityValue?: number;
  upsCapacityUnit: 'Ah' | 'Wh';
  upsCapacityAh: string;
  upsCapacityWh: string;
  upsHasInverter: boolean;
  upsInverterInputVoltage?: string;
  upsHasCharger: boolean;
  upsChargerValue?: number;
  upsChargerUnit?: 'A' | 'W';
  notes: string;
}

interface UpsModalProps {
  isOpen: boolean;
  onClose: () => void;
  upsToEdit?: MapNode | null;
  onSave: (upsData: UpsFormResult) => void;
  onDelete?: (nodeId: string) => void;
}

const UPS_TYPE_PRESETS = ['LiFePO4', 'Li-Ion', 'AGM', 'Gel', 'Lead-Acid', 'Online UPS'];
const VOLTAGE_PRESETS = ['12', '24', '48', '220'];

export const UpsModal: React.FC<UpsModalProps> = ({
  isOpen,
  onClose,
  upsToEdit,
  onSave,
  onDelete,
}) => {
  const { language } = useAuth();
  const t = getTranslation(language);

  const [label, setLabel] = useState('');
  const [upsType, setUpsType] = useState('LiFePO4');
  const [upsVoltage, setUpsVoltage] = useState('12');
  const [upsCapacityValue, setUpsCapacityValue] = useState('');
  const [upsCapacityUnit, setUpsCapacityUnit] = useState<'Ah' | 'Wh'>('Ah');
  const [upsHasInverter, setUpsHasInverter] = useState(false);
  const [upsInverterInputVoltage, setUpsInverterInputVoltage] = useState('12');
  const [upsHasCharger, setUpsHasCharger] = useState(false);
  const [upsChargerValue, setUpsChargerValue] = useState('');
  const [upsChargerUnit, setUpsChargerUnit] = useState<'A' | 'W'>('A');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const modalBodyRef = useRef<HTMLDivElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const labelInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (upsToEdit) {
      setLabel(upsToEdit.label || '');
      setUpsType(upsToEdit.upsType || 'LiFePO4');
      setUpsVoltage((upsToEdit.upsVoltage || '12').replace(/v$/i, '').trim());
      if (upsToEdit.upsCapacityValue !== undefined) {
        setUpsCapacityValue(String(upsToEdit.upsCapacityValue));
        setUpsCapacityUnit(upsToEdit.upsCapacityUnit || 'Ah');
      } else if (upsToEdit.upsCapacityWh) {
        setUpsCapacityValue(upsToEdit.upsCapacityWh.replace(/wh$/i, '').trim());
        setUpsCapacityUnit('Wh');
      } else if (upsToEdit.upsCapacityAh) {
        setUpsCapacityValue(upsToEdit.upsCapacityAh.replace(/ah$/i, '').trim());
        setUpsCapacityUnit('Ah');
      } else {
        setUpsCapacityValue('');
        setUpsCapacityUnit('Ah');
      }
      setUpsHasInverter(!!upsToEdit.upsHasInverter);
      setUpsInverterInputVoltage((upsToEdit.upsInverterInputVoltage || '12').replace(/v$/i, '').trim());
      setUpsHasCharger(!!upsToEdit.upsHasCharger);
      setUpsChargerValue(upsToEdit.upsChargerValue !== undefined ? String(upsToEdit.upsChargerValue) : '');
      const rawUnit = upsToEdit.upsChargerUnit as string | undefined;
      setUpsChargerUnit(rawUnit === 'W' || rawUnit === 'Wh' ? 'W' : 'A');
      setNotes(upsToEdit.notes || '');
    } else {
      setLabel('');
      setUpsType('LiFePO4');
      setUpsVoltage('12');
      setUpsCapacityValue('');
      setUpsCapacityUnit('Ah');
      setUpsHasInverter(false);
      setUpsInverterInputVoltage('12');
      setUpsHasCharger(false);
      setUpsChargerValue('');
      setUpsChargerUnit('A');
      setNotes('');
    }
    setError('');
    setFieldErrors({});
    setConfirmDelete(false);
  }, [isOpen, upsToEdit]);

  if (!isOpen) return null;

  const parsedCap = parseFloat(upsCapacityValue) || 0;
  const effectiveDcV = upsHasInverter ? (parseFloat(upsInverterInputVoltage) || 12) : (parseFloat(upsVoltage) || 12);
  const computedWh = parsedCap > 0
    ? (upsCapacityUnit === 'Wh' ? parsedCap : Math.round(parsedCap * effectiveDcV * 10) / 10)
    : 0;
  const computedAh = parsedCap > 0
    ? (upsCapacityUnit === 'Ah' ? parsedCap : Math.round((parsedCap / Math.max(1, effectiveDcV)) * 10) / 10)
    : 0;

  const capAhStr = computedAh > 0 ? String(computedAh) : '';
  const capWhStr = computedWh > 0 ? String(computedWh) : '';
  const previewSubtitle = formatUpsSubtitle(upsType, upsVoltage, capAhStr, capWhStr);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setFieldErrors({ label: true });
      setError(t.fillRequiredFields || t.upsNameModel || 'Please enter a UPS name / model.');
      scrollModalToError(modalBodyRef, errorBannerRef, labelInputRef);
      return;
    }
    setError('');
    setFieldErrors({});
    onSave({
      label: trimmedLabel,
      upsType: upsType.trim(),
      upsVoltage: upsVoltage.trim(),
      upsCapacityValue: parsedCap > 0 ? parsedCap : undefined,
      upsCapacityUnit,
      upsCapacityAh: capAhStr,
      upsCapacityWh: capWhStr,
      upsHasInverter,
      upsInverterInputVoltage: upsHasInverter ? upsInverterInputVoltage : undefined,
      upsHasCharger,
      upsChargerValue: upsHasCharger && upsChargerValue !== '' ? Number(upsChargerValue) : undefined,
      upsChargerUnit: upsHasCharger ? upsChargerUnit : undefined,
      notes: notes.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/40 dark:bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4 select-text">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] flex flex-col my-auto shrink-0">
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
          <div className="flex items-center gap-2 font-bold text-sm text-amber-600 dark:text-amber-400 min-w-0">
            <BatteryCharging className="w-4 h-4 shrink-0" />
            <span className="truncate">{upsToEdit ? (t.editUps || 'Редагувати ДБЖ (UPS)') : (t.addUps || 'Додати ДБЖ (UPS)')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-4 text-xs custom-scrollbar">
            {error && (
              <div ref={errorBannerRef} className="p-3 rounded-lg text-xs bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
                {error}
              </div>
            )}
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">
                {t.upsNameModel || 'Назва / Модель ДБЖ'}
              </label>
              <input
                ref={labelInputRef}
                type="text"
                value={label}
                onChange={(e) => { setLabel(e.target.value); setFieldErrors(prev => ({ ...prev, label: false })); }}
                placeholder={t.upsNamePlaceholder}
                required
                autoFocus
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 ${fieldErrors.label ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">
                {t.upsTypeLabel || 'Тип батареї / ДБЖ'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {UPS_TYPE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setUpsType(preset)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                      upsType.trim().toLowerCase() === preset.toLowerCase()
                        ? 'bg-amber-500/15 border-amber-500 text-amber-600 dark:text-amber-400 font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-400/60'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">
                  {t.upsVoltageLabel || 'Напруга (V)'}
                </label>
                <select
                  value={upsVoltage}
                  onChange={(e) => setUpsVoltage(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-amber-500"
                >
                  {VOLTAGE_PRESETS.map((v) => (
                    <option key={v} value={v}>{v}V</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">
                  {t.upsCapacityLabel || 'Ємність'}
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={upsCapacityValue}
                    onChange={(e) => setUpsCapacityValue(e.target.value)}
                    placeholder="100"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-amber-500"
                  />
                  <select
                    value={upsCapacityUnit}
                    onChange={(e) => setUpsCapacityUnit(e.target.value as 'Ah' | 'Wh')}
                    className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-2 font-semibold text-slate-900 dark:text-white cursor-pointer"
                  >
                    <option value="Ah">Ah</option>
                    <option value="Wh">Wh</option>
                  </select>
                </div>
                {upsCapacityUnit === 'Ah' && computedWh > 0 && (
                  <span className="text-[10px] text-amber-600 dark:text-amber-400 font-mono mt-1 block">
                    ≈ {computedWh} Wh
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={upsHasInverter}
                  onChange={(e) => setUpsHasInverter(e.target.checked)}
                  className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                />
                <span>{t.upsInverterCheckbox || '+ Inverter (12V/24V/48V → 220V)'}</span>
              </label>
              {upsHasInverter && (
                <div className="pl-6">
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    {t.upsInverterInputVoltage || 'Inverter DC Input Voltage'}
                  </label>
                  <select
                    value={upsInverterInputVoltage}
                    onChange={(e) => setUpsInverterInputVoltage(e.target.value)}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white"
                  >
                    <option value="12">12V</option>
                    <option value="24">24V</option>
                    <option value="48">48V</option>
                  </select>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={upsHasCharger}
                    onChange={(e) => setUpsHasCharger(e.target.checked)}
                    className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                  />
                  <span>{t.upsHasCharger || 'Has Charger'}</span>
                </label>
                {upsHasCharger && (() => {
                  const chargerNum = parseFloat(upsChargerValue) || 0;
                  const chargingV = getChargingVoltage(upsType, effectiveDcV);
                  const counterpartText = chargerNum > 0
                    ? upsChargerUnit === 'A'
                      ? `≈ ${Math.round(chargerNum * chargingV)} W (${chargingV}V)`
                      : `≈ ${(chargerNum / chargingV).toFixed(1)} A (${chargingV}V)`
                    : '';
                  return (
                    <div className="pl-6 mt-1.5 space-y-1">
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          value={upsChargerValue}
                          onChange={(e) => setUpsChargerValue(e.target.value)}
                          placeholder="10"
                          className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white"
                        />
                        <select
                          value={upsChargerUnit}
                          onChange={(e) => setUpsChargerUnit(e.target.value as 'A' | 'W')}
                          className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 font-semibold text-slate-900 dark:text-white cursor-pointer"
                        >
                          <option value="A">A</option>
                          <option value="W">W</option>
                        </select>
                      </div>
                      {counterpartText && (
                        <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400 block">
                          {counterpartText}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">
                {t.descriptionHover || "Опис (з'являється при наведенні)"}
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder={t.descriptionPlaceholder || 'Введіть опис чи примітки...'}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70 flex items-center gap-2.5">
              <Zap className="w-4 h-4 text-amber-500 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {label.trim() || t.upsPreviewDefaultLabel}
                </div>
                {previewSubtitle && (
                  <div className="text-[10px] font-mono text-amber-600 dark:text-amber-400 truncate">
                    {previewSubtitle}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0 px-4 sm:px-5 py-3 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
            {upsToEdit && onDelete && confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteNode || "Видалити об'єкт з карти?"}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(upsToEdit.id);
                      onClose();
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-lg cursor-pointer"
                  >
                    {t.yes || 'Так'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer"
                  >
                    {t.no || 'Ні'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                {upsToEdit && onDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="px-3 py-2 bg-rose-500/10 dark:bg-rose-600/20 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white border border-rose-500/30 rounded-lg font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.delete || 'Видалити'}</span>
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg font-semibold cursor-pointer"
                  >
                    {t.cancel || 'Скасувати'}
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-semibold flex items-center gap-1.5 shadow-lg shadow-amber-600/25 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{upsToEdit ? (t.apply || 'Прийняти') : (t.save || 'Зберегти')}</span>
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
