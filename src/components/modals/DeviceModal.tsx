import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Device, EquipmentShape, EquipmentType } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, isValidIpClient, mapApiErrorToFieldErrors, scrollModalToError } from '../../utils/formValidation';
import { DeleteDeviceConfirmModal } from './DeleteDeviceConfirmModal';
import { formatUpsSubtitle } from '../../utils/nodeGeometry';
import { getChargingVoltage } from '../../utils/upsTelemetry';
import { groupDevicesByCategory } from '../../utils/categorization';
import { X, Server, Activity, Trash2, EyeOff, Network, BatteryCharging, Zap } from 'lucide-react';

interface DeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  deviceToEdit?: Device | null;
  defaultType?: EquipmentType;
  onSaved: () => void;
}

export const DeviceModal: React.FC<DeviceModalProps> = ({ isOpen, onClose, deviceToEdit, defaultType = 'switch', onSaved }) => {
  const { language, token, devices, user, globalSettings, maps } = useAuth();
  const t = getTranslation(language);

  const affectedMaps = deviceToEdit
    ? maps.filter(m => (m.nodes || []).some(n => n.deviceId === deviceToEdit.id))
    : [];

  const [name, setName] = useState('');
  const [ip, setIp] = useState('');
  const [type, setType] = useState<EquipmentType>('switch');
  const [shape, setShape] = useState<EquipmentShape>('rectangle');
  const [pingEnabled, setPingEnabled] = useState(true);
  const [isHiddenFromOthers, setIsHiddenFromOthers] = useState(false);
  const [disablePortMonitoring, setDisablePortMonitoring] = useState(false);
  const [notes, setNotes] = useState('');
  const [manualCategory, setManualCategory] = useState<string>('auto');
  const [powerConsumptionW, setPowerConsumptionW] = useState<string>('15');
  const [upsType, setUpsType] = useState('LiFePO4');
  const [upsVoltage, setUpsVoltage] = useState('12');
  const [upsCapacityValue, setUpsCapacityValue] = useState('');
  const [upsCapacityUnit, setUpsCapacityUnit] = useState<'Ah' | 'Wh'>('Ah');
  const [upsHasInverter, setUpsHasInverter] = useState(false);
  const [upsInverterInputVoltage, setUpsInverterInputVoltage] = useState('12');
  const [upsHasCharger, setUpsHasCharger] = useState(false);
  const [upsChargerValue, setUpsChargerValue] = useState('');
  const [upsChargerUnit, setUpsChargerUnit] = useState<'A' | 'W'>('A');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showMapDeleteModal, setShowMapDeleteModal] = useState(false);
  const [loadedDeviceId, setLoadedDeviceId] = useState<string | null>(null);

  const modalBodyRef = useRef<HTMLDivElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const ipInputRef = useRef<HTMLInputElement>(null);
  const [prevIsOpen, setPrevIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setLoadedDeviceId(null);
      setPrevIsOpen(false);
      return;
    }

    if (isOpen && (!prevIsOpen || (deviceToEdit && deviceToEdit.id !== loadedDeviceId))) {
      if (deviceToEdit) {
        setName(deviceToEdit.name);
        setIp(deviceToEdit.ip);
        setType(deviceToEdit.type);
        setShape(deviceToEdit.shape);
        setPingEnabled(deviceToEdit.pingEnabled);
        setIsHiddenFromOthers(deviceToEdit.isHiddenFromOthers || false);
        setDisablePortMonitoring(deviceToEdit.disablePortMonitoring || false);
        setNotes(deviceToEdit.notes || '');
        setManualCategory(deviceToEdit.manualCategory || 'auto');
        setPowerConsumptionW(deviceToEdit.powerConsumptionW !== undefined ? String(deviceToEdit.powerConsumptionW) : '15');
        setUpsType(deviceToEdit.upsType || 'LiFePO4');
        setUpsVoltage((deviceToEdit.upsVoltage || '12').replace(/v$/i, '').trim());
        if (deviceToEdit.upsCapacityValue !== undefined) {
          setUpsCapacityValue(String(deviceToEdit.upsCapacityValue));
          setUpsCapacityUnit(deviceToEdit.upsCapacityUnit || 'Ah');
        } else if (deviceToEdit.upsCapacityWh) {
          setUpsCapacityValue(deviceToEdit.upsCapacityWh.replace(/wh$/i, '').trim());
          setUpsCapacityUnit('Wh');
        } else if (deviceToEdit.upsCapacityAh) {
          setUpsCapacityValue(deviceToEdit.upsCapacityAh.replace(/ah$/i, '').trim());
          setUpsCapacityUnit('Ah');
        } else {
          setUpsCapacityValue('');
          setUpsCapacityUnit('Ah');
        }
        setUpsHasInverter(!!deviceToEdit.upsHasInverter);
        setUpsInverterInputVoltage((deviceToEdit.upsInverterInputVoltage || '12').replace(/v$/i, '').trim());
        setUpsHasCharger(!!deviceToEdit.upsHasCharger);
        setUpsChargerValue(deviceToEdit.upsChargerValue !== undefined ? String(deviceToEdit.upsChargerValue) : '');
        const rawUnit = deviceToEdit.upsChargerUnit as string | undefined;
        setUpsChargerUnit(rawUnit === 'W' || rawUnit === 'Wh' ? 'W' : 'A');
        setLoadedDeviceId(deviceToEdit.id);
      } else {
        setName('');
        setIp('');
        setType(defaultType);
        setShape('rectangle');
        setPingEnabled(true);
        setIsHiddenFromOthers(false);
        setDisablePortMonitoring(false);
        setNotes('');
        setManualCategory('auto');
        setPowerConsumptionW('15');
        setUpsType('LiFePO4');
        setUpsVoltage('12');
        setUpsCapacityValue('');
        setUpsCapacityUnit('Ah');
        setUpsHasInverter(false);
        setUpsInverterInputVoltage('12');
        setUpsHasCharger(false);
        setUpsChargerValue('');
        setUpsChargerUnit('A');
        setLoadedDeviceId('new');
      }
      setError('');
      setFieldErrors({});
      setConfirmDelete(false);
      setShowMapDeleteModal(false);
      setPrevIsOpen(true);
    }
  }, [deviceToEdit, isOpen, loadedDeviceId, prevIsOpen]);

  if (!isOpen) return null;

  const isUps = type === 'ups';
  const isIpOptional = isUps || type === 'unmanaged_switch';
  const parsedCapVal = parseFloat(upsCapacityValue) || 0;
  const effectiveDcV = upsHasInverter ? (parseFloat(upsInverterInputVoltage) || 12) : (parseFloat(upsVoltage) || 12);
  const autoComputedWh = upsCapacityUnit === 'Ah' && parsedCapVal > 0 ? Math.round(parsedCapVal * effectiveDcV * 10) / 10 : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedIp = isUps ? '' : ip.trim();

    if (!trimmedName || (!isIpOptional && !trimmedIp)) {
      setFieldErrors({
        ...(trimmedName ? {} : { name: true }),
        ...(!isIpOptional && !trimmedIp ? { ip: true } : {}),
      });
      setError(t.fillNameAndIp || 'Заповніть назву та IP-адресу');
      scrollModalToError(modalBodyRef, errorBannerRef, !trimmedName ? nameInputRef : ipInputRef);
      return;
    }

    if (!isUps && trimmedIp && !isValidIpClient(trimmedIp)) {
      setFieldErrors({ ip: true });
      setError(t.errInvalidIp || 'Invalid IP address');
      scrollModalToError(modalBodyRef, errorBannerRef, ipInputRef);
      return;
    }

    // Duplicate Check for Name or IP
    let sameNameMatch = false;
    let sameIpMatch = false;
    devices.forEach(d => {
      if (deviceToEdit && d.id === deviceToEdit.id) return;
      if (d.name.trim().toLowerCase() === trimmedName.toLowerCase()) sameNameMatch = true;
      if (trimmedIp !== '' && d.ip && d.ip.trim() === trimmedIp) sameIpMatch = true;
    });

    if (sameNameMatch || sameIpMatch) {
      setFieldErrors({
        ...(sameNameMatch ? { name: true } : {}),
        ...(sameIpMatch ? { ip: true } : {}),
      });
      setError(t.duplicateDeviceError);
      scrollModalToError(modalBodyRef, errorBannerRef, sameNameMatch ? nameInputRef : ipInputRef);
      return;
    }

    setSaving(true);
    setError('');
    setFieldErrors({});

    const capAhStr = isUps && parsedCapVal > 0
      ? (upsCapacityUnit === 'Ah' ? String(parsedCapVal) : String(Math.round((parsedCapVal / Math.max(1, effectiveDcV)) * 10) / 10))
      : '';
    const capWhStr = isUps && parsedCapVal > 0
      ? (upsCapacityUnit === 'Wh' ? String(parsedCapVal) : String(autoComputedWh))
      : '';

    try {
      const url = deviceToEdit ? `/api/devices/${deviceToEdit.id}` : '/api/devices';
      const method = deviceToEdit ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: trimmedName,
          ip: trimmedIp,
          type,
          shape: isUps ? 'rectangle' : shape,
          pingEnabled: isUps || !trimmedIp ? false : pingEnabled,
          disablePortMonitoring: isUps ? true : disablePortMonitoring,
          notes,
          isHiddenFromOthers: user?.role === 'SUPER_ADMIN' ? isHiddenFromOthers : undefined,
          manualCategory: !isUps && manualCategory !== 'auto' && manualCategory !== 'ups' ? manualCategory : '',
          powerConsumptionW: !isUps && powerConsumptionW !== '' ? Number(powerConsumptionW) : undefined,
          ...(isUps ? {
            upsType,
            upsVoltage,
            upsCapacityValue: parsedCapVal || undefined,
            upsCapacityUnit,
            upsCapacityAh: capAhStr,
            upsCapacityWh: capWhStr,
            upsHasInverter,
            upsInverterInputVoltage: upsHasInverter ? upsInverterInputVoltage : undefined,
            upsHasCharger,
            upsChargerValue: upsHasCharger && upsChargerValue !== '' ? Number(upsChargerValue) : undefined,
            upsChargerUnit: upsHasCharger ? upsChargerUnit : undefined,
          } : {})
        })
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const mapped = mapApiErrorToFieldErrors(data);
        setFieldErrors(mapped);
        setError(translateApiError(data, t));
        const firstRef = mapped.name ? nameInputRef : mapped.ip ? ipInputRef : undefined;
        scrollModalToError(modalBodyRef, errorBannerRef, firstRef);
        return;
      }

      onSaved();
      onClose();
    } catch (err: any) {
      setError(translateApiError(err, t));
      scrollModalToError(modalBodyRef, errorBannerRef);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDevice = async (mapAction: 'detach' | 'remove' = 'detach') => {
    if (!deviceToEdit) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/devices/${deviceToEdit.id}?mapAction=${mapAction}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setShowMapDeleteModal(false);
        onSaved();
        onClose();
      } else {
        const data = await res.json().catch(() => ({}));
        setError(translateApiError(data, t) || t.deleteDeviceError);
        setShowMapDeleteModal(false);
        scrollModalToError(modalBodyRef, errorBannerRef);
      }
    } catch (err: any) {
      setError(translateApiError(err, t));
      setShowMapDeleteModal(false);
      scrollModalToError(modalBodyRef, errorBannerRef);
    } finally {
      setSaving(false);
    }
  };

  const modalNode = (
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-sm p-2 sm:p-4 select-text">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] flex flex-col my-auto shrink-0">
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
          <div className={`flex items-center gap-2 font-bold text-sm min-w-0 ${isUps ? 'text-amber-600 dark:text-amber-400' : 'text-indigo-600 dark:text-indigo-400'}`}>
            {isUps ? <BatteryCharging className="w-5 h-5 shrink-0" /> : <Server className="w-5 h-5 shrink-0" />}
            <span className="truncate">
              {deviceToEdit
                ? (isUps ? (t.editUps || 'Edit UPS') : t.edit)
                : (isUps ? (t.addUps || 'Add UPS') : t.addDevice)}
            </span>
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
              placeholder="e.g. des3200-28-sw1"
              className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800/50 ${fieldErrors.name ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              required
              disabled={deviceToEdit?.source === 'sync'}
            />
            {deviceToEdit?.source === 'sync' && (
              <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-1 block">
                {t.syncNameLocked || '🔒 Назва синхронізується по Sync. Зміна заблокована.'}
              </span>
            )}
          </div>

          {!isUps && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.ipAddress} {!isIpOptional && <span className="text-rose-500">*</span>}
              </label>
              <input
                ref={ipInputRef}
                type="text"
                value={ip}
                onChange={(e) => { setIp(e.target.value); setFieldErrors(prev => ({ ...prev, ip: false })); }}
                placeholder="192.168.1.1"
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800/50 ${fieldErrors.ip ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                required={!isIpOptional}
                disabled={deviceToEdit?.source === 'sync'}
              />
              {deviceToEdit?.source === 'sync' && (
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-1 block">
                  {t.syncIpLocked || '🔒 IP-адреса синхронізується по Sync. Зміна заблокована.'}
                </span>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.type}</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as EquipmentType)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                <option value="switch" className="bg-white dark:bg-slate-800">{t.switch}</option>
                <option value="router" className="bg-white dark:bg-slate-800">{t.router}</option>
                <option value="antenna" className="bg-white dark:bg-slate-800">{t.antenna}</option>
                <option value="wifi_router" className="bg-white dark:bg-slate-800">{t.wifi_router}</option>
                <option value="server" className="bg-white dark:bg-slate-800">{t.server}</option>
                <option value="unmanaged_switch" className="bg-white dark:bg-slate-800">{t.unmanaged_switch}</option>
                <option value="ups" className="bg-white dark:bg-slate-800">{t.ups || 'UPS'}</option>
                <option value="client" className="bg-white dark:bg-slate-800">{t.clientDeviceType || 'Клієнт / Користувач'}</option>
                <option value="generic" className="bg-white dark:bg-slate-800">{t.generic}</option>
              </select>
            </div>

            {!isUps ? (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.shape}</label>
                <select
                  value={shape}
                  onChange={(e) => setShape(e.target.value as EquipmentShape)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="rectangle" className="bg-white dark:bg-slate-800">{t.rectangle}</option>
                  <option value="oval" className="bg-white dark:bg-slate-800">{t.oval}</option>
                  <option value="cloud" className="bg-white dark:bg-slate-800">{t.cloud}</option>
                  <option value="rhombus" className="bg-white dark:bg-slate-800">{t.rhombus || 'Ромб'}</option>
                  <option value="trapezoid" className="bg-white dark:bg-slate-800">{t.trapezoid || 'Трапеція'}</option>
                  <option value="parallelogram" className="bg-white dark:bg-slate-800">{t.parallelogram || 'Паралелограм'}</option>
                  <option value="hexagon" className="bg-white dark:bg-slate-800">{t.hexagon}</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.upsTypeLabel || 'Battery / UPS Type'}</label>
                <select
                  value={upsType}
                  onChange={(e) => setUpsType(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  <option value="LiFePO4">LiFePO4</option>
                  <option value="Li-Ion">Li-Ion</option>
                  <option value="AGM">AGM</option>
                  <option value="Gel">Gel</option>
                  <option value="Lead-Acid">Lead-Acid</option>
                  <option value="Online UPS">Online UPS</option>
                </select>
              </div>
            )}
          </div>

          {!isUps && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.powerConsumptionW || 'Power Consumption (W)'}</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={powerConsumptionW}
                  onChange={(e) => setPowerConsumptionW(e.target.value)}
                  placeholder="15"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.categoryOverrideLabel || 'Category Override'}
                </label>
                <select
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="auto">{t.autoByRegex || 'Auto (by Regex)'}</option>
                  {groupDevicesByCategory([], language, globalSettings)
                    .filter((g) => g.key !== 'ups')
                    .map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.label}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          )}

          {isUps && (
            <div className="space-y-3 p-3 rounded-xl border border-amber-500/30 bg-amber-50/40 dark:bg-amber-950/20">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.upsVoltageLabel || 'Voltage (V)'}</label>
                  <select
                    value={upsVoltage}
                    onChange={(e) => setUpsVoltage(e.target.value)}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-amber-500"
                  >
                    <option value="12">12V</option>
                    <option value="24">24V</option>
                    <option value="48">48V</option>
                    <option value="220">220V</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.upsCapacityLabel || 'Capacity'}</label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={upsCapacityValue}
                      onChange={(e) => setUpsCapacityValue(e.target.value)}
                      placeholder="100"
                      className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-amber-500"
                    />
                    <select
                      value={upsCapacityUnit}
                      onChange={(e) => setUpsCapacityUnit(e.target.value as 'Ah' | 'Wh')}
                      className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                    >
                      <option value="Ah">Ah</option>
                      <option value="Wh">Wh</option>
                    </select>
                  </div>
                  {autoComputedWh > 0 && (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-mono mt-1 block">
                      ≈ {autoComputedWh} Wh
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2 pt-1 border-t border-amber-500/20">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-800 dark:text-slate-200">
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
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">{t.upsInverterInputVoltage || 'Inverter DC Input Voltage'}</label>
                    <select
                      value={upsInverterInputVoltage}
                      onChange={(e) => setUpsInverterInputVoltage(e.target.value)}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                    >
                      <option value="12">12V</option>
                      <option value="24">24V</option>
                      <option value="48">48V</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1 border-t border-amber-500/20">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-800 dark:text-slate-200">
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
                    <div className="pl-6 space-y-1">
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          value={upsChargerValue}
                          onChange={(e) => setUpsChargerValue(e.target.value)}
                          placeholder="10"
                          className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                        />
                        <select
                          value={upsChargerUnit}
                          onChange={(e) => setUpsChargerUnit(e.target.value as 'A' | 'W')}
                          className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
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
          )}

          {!isUps && (
          <div className="flex items-center gap-3 pt-1">
            <input
              type="checkbox"
              id="pingEnabled"
              checked={pingEnabled && !isHiddenFromOthers}
              disabled={isHiddenFromOthers}
              onChange={(e) => setPingEnabled(e.target.checked)}
              className={`w-4 h-4 rounded ${
                isHiddenFromOthers
                  ? 'cursor-not-allowed opacity-50 bg-slate-200 dark:bg-slate-800'
                  : 'accent-indigo-600 cursor-pointer'
              }`}
            />
            <label
              htmlFor="pingEnabled"
              className={`text-sm flex items-center gap-1.5 font-medium ${
                isHiddenFromOthers
                  ? 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  : 'text-slate-800 dark:text-slate-200 cursor-pointer'
              }`}
            >
              <Activity className={`w-4 h-4 ${
                isHiddenFromOthers || !pingEnabled
                  ? 'text-slate-400 dark:text-slate-500'
                  : 'text-indigo-600 dark:text-indigo-400'
              }`} />
              <span>{t.pingEnabled}</span>
            </label>
          </div>
          )}

          {user?.role === 'SUPER_ADMIN' && (
            <div className="flex items-center gap-3 pt-1">
              <input
                type="checkbox"
                id="isHiddenFromOthers"
                checked={isHiddenFromOthers}
                onChange={(e) => {
                  const val = e.target.checked;
                  setIsHiddenFromOthers(val);
                  if (val) {
                    setPingEnabled(false);
                  }
                }}
                className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
              />
              <label htmlFor="isHiddenFromOthers" className="text-sm text-slate-800 dark:text-slate-200 cursor-pointer flex items-center gap-1.5 font-medium">
                <EyeOff className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>
                  {language === 'UA'
                    ? 'Приховати у списку пристроїв від адмінів і менеджерів'
                    : language === 'RU'
                    ? 'Скрыть в списке устройств от админов и менеджеров'
                    : 'Hide in device list from Admins and Managers'}
                </span>
              </label>
            </div>
          )}

          {!isUps && (
          <div className="flex items-center gap-3 pt-1">
            <input
              type="checkbox"
              id="disablePortMonitoring"
              checked={disablePortMonitoring}
              onChange={(e) => setDisablePortMonitoring(e.target.checked)}
              className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
            />
            <label
              htmlFor="disablePortMonitoring"
              className="text-sm flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
              title={t.disablePortMonitoringDesc || "Не опитувати стан портів через Zabbix та приховати вкладку «Порти»"}
            >
              <Network className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{t.disablePortMonitoring || "Вимкнути опитування портів"}</span>
            </label>
          </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.notes || 'Нотатки / Примітки'}</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 resize-none"
            />
          </div>

          {/* Live Preview Badge */}
          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {isUps ? (
                <Zap className="w-4 h-4 text-amber-500 shrink-0" />
              ) : (
                <Server className="w-4 h-4 text-indigo-500 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
                  {name.trim() || (isUps ? 'UPS Model' : 'des3200-28-sw1')}
                </div>
                <div className={`text-[10px] font-mono truncate ${isUps ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}`}>
                  {isUps
                    ? (formatUpsSubtitle(
                        upsType,
                        upsVoltage,
                        upsCapacityUnit === 'Ah' ? upsCapacityValue : (parsedCapVal > 0 ? String(Math.round((parsedCapVal / Math.max(1, effectiveDcV)) * 10) / 10) : ''),
                        upsCapacityUnit === 'Wh' ? upsCapacityValue : (autoComputedWh > 0 ? String(autoComputedWh) : '')
                      ) || 'UPS')
                    : `${ip.trim() || '192.168.1.1'}${powerConsumptionW ? ` • ${powerConsumptionW}W` : ''}`}
                </div>
              </div>
            </div>
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
              isUps
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
            }`}>
              {isUps ? 'UPS' : type}
            </span>
          </div>

          </div>

          <div className="px-4 sm:px-5 py-3 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteDevice || 'Видалити цей пристрій?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleDeleteDevice('detach')}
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
                {deviceToEdit ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (affectedMaps.length > 0) {
                        setShowMapDeleteModal(true);
                      } else {
                        setConfirmDelete(true);
                      }
                    }}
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
                    className={`px-4 py-1.5 text-xs font-semibold text-white rounded-lg transition-colors shadow-md shrink-0 whitespace-nowrap cursor-pointer ${
                      isUps
                        ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-500/25'
                        : 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-500/25'
                    }`}
                  >
                    {saving ? (t.saving || 'Збереження...') : t.save}
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>
      <DeleteDeviceConfirmModal
        isOpen={showMapDeleteModal}
        deviceName={deviceToEdit?.name || name}
        affectedMaps={affectedMaps}
        saving={saving}
        onConfirm={(action) => handleDeleteDevice(action)}
        onCancel={() => setShowMapDeleteModal(false)}
      />
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
