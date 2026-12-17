import React, { useState, useEffect, useRef } from 'react';
import { MapNode, EquipmentShape } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';
import { ERROR_INPUT_CLASSES, scrollModalToError } from '../../utils/formValidation';
import { categorizeDevice } from '../../utils/categorization';
import { resolveEffectiveUpsCharger } from '../../utils/upsTelemetry';
import { X, Save, Trash2, Server, FileText, Layers, Network, Wifi, Radio, Flame, User, Monitor, Laptop, Zap } from 'lucide-react';

const UPS_CHARGER_PRESETS = ['Default', '2A', '3A', '4A', '5A', '2×5A', '4A + 3A', '4A + 5A', 'None'] as const;

interface NodeEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  node: MapNode | null;
  onSave: (updatedNode: MapNode) => void;
  onDelete: (nodeId: string) => void;
}

export const NodeEditModal: React.FC<NodeEditModalProps> = ({
  isOpen,
  onClose,
  node,
  onSave,
  onDelete
}) => {
  const { devices, language, user, globalSettings } = useAuth();
  const t = getTranslation(language);

  const [label, setLabel] = useState('');
  const [shortName, setShortName] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [description, setDescription] = useState('');
  const [shape, setShape] = useState<EquipmentShape>('rectangle');
  const [icon, setIcon] = useState<string>('switch');
  const [disablePing, setDisablePing] = useState<boolean>(false);
  const [powerConsumptionW, setPowerConsumptionW] = useState<string>('15');
  const [upsChargerOverride, setUpsChargerOverride] = useState<string>('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});

  const modalBodyRef = useRef<HTMLDivElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const labelInputRef = useRef<HTMLInputElement>(null);

  // Searchable dropdown state
  const [deviceSearch, setDeviceSearch] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [hasManuallyChangedDevice, setHasManuallyChangedDevice] = useState(false);
  const [loadedNodeId, setLoadedNodeId] = useState<string | null>(null);

  const visibleDevices = user?.role === 'SUPER_ADMIN'
    ? devices
    : devices.filter(dev => !dev.isHiddenFromOthers || dev.id === deviceId);

  useEffect(() => {
    if (!isOpen) {
      setLoadedNodeId(null);
      return;
    }

    if (node && node.id !== loadedNodeId) {
      setLabel(node.label || '');
      setShortName(node.shortName || '');
      setDeviceId(node.deviceId || '');
      setShape(node.shape || 'rectangle');
      setIcon(node.icon || node.type || 'switch');
      setDisablePing(!!node.disablePing);
      const dev = devices.find(d => d.id === node.deviceId);
      setDescription(node.notes !== undefined ? node.notes : (dev?.notes || ''));
      const defaultWatts = node.powerConsumptionW ?? dev?.powerConsumptionW ?? 15;
      setPowerConsumptionW(String(defaultWatts));
      setUpsChargerOverride(node.upsChargerOverride || '');
      setDeviceSearch('');
      setHasManuallyChangedDevice(false);
      setShowDropdown(false);
      setLoadedNodeId(node.id);
    }
    setError('');
    setFieldErrors({});
    setConfirmDelete(false);
  }, [node, devices, loadedNodeId, isOpen]);

  // Auto-match device from DB when label matches switch hostname
  useEffect(() => {
    if (!node || node.isDetached || hasManuallyChangedDevice || !isOpen) return;

    if (label.trim()) {
      const match = devices.find(d => d.name.trim().toLowerCase() === label.trim().toLowerCase());
      if (match) {
        setDeviceId(match.id);
        if (match.notes && !description) {
          setDescription(match.notes);
        }
      }
    }
  }, [label, devices, hasManuallyChangedDevice, node, isOpen]);

  if (!isOpen || !node) return null;

  const selectedDevice = devices.find(d => d.id === deviceId);
  const isUpsNode = node.type === 'ups' || selectedDevice?.type === 'ups';
  const effectiveUpsCharger = isUpsNode ? resolveEffectiveUpsCharger({ ...node, upsChargerOverride }, selectedDevice) : null;
  const isUnmanagedSwitchNode = selectedDevice
    ? categorizeDevice(selectedDevice, globalSettings) === 'nomanagement_switches' ||
    selectedDevice.type === 'unmanaged_switch' ||
    Boolean(selectedDevice.isUnmanaged) ||
    !selectedDevice.ip?.trim()
    : node.type === 'unmanaged_switch';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setFieldErrors({ label: true });
      setError(t.fillRequiredFields || 'Please fill in all required fields');
      scrollModalToError(modalBodyRef, errorBannerRef, labelInputRef);
      return;
    }
    setError('');
    setFieldErrors({});
    const trimmedDeviceId = deviceId.trim();
    const trimmedChargerOverride = upsChargerOverride.trim();
    onSave({
      ...node,
      label: trimmedLabel,
      shortName,
      deviceId: trimmedDeviceId || null,
      isDetached: trimmedDeviceId ? false : node.isDetached,
      shape,
      icon,
      disablePing: isUnmanagedSwitchNode ? true : disablePing,
      notes: description.trim(),
      powerConsumptionW: powerConsumptionW !== '' ? Number(powerConsumptionW) : 15,
      upsChargerOverride: isUpsNode ? (trimmedChargerOverride || undefined) : node.upsChargerOverride,
    });
    onClose();
  };

  const handleDelete = () => {
    if (confirm('Ви дійсно бажаєте видалити цей пристрій з карти?')) {
      onDelete(node.id);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/30 dark:bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto select-text">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl text-slate-800 dark:text-slate-100 my-auto shrink-0">
        <div className="shrink-0 flex items-center justify-between gap-2 p-3.5 sm:p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
          <div className="flex items-center gap-2 font-bold text-sm text-indigo-600 dark:text-indigo-400 min-w-0">
            <Server className="w-4 h-4 shrink-0" />
            <span className="truncate">{t.hostParameters || 'Параметри хоста'}</span>
          </div>
          <button onClick={onClose} className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-4 text-xs custom-scrollbar">
            {error && (
              <div ref={errorBannerRef} className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs rounded-lg">
                {error}
              </div>
            )}
            {node.isDetached && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px] leading-relaxed">
                {t.detachedNodeHint || 'This node is detached (the catalog device was deleted). You can re-link it to another device below.'}
              </div>
            )}
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">{t.name || 'Назва'} (Label) <span className="text-rose-500">*</span></label>
              <input
                ref={labelInputRef}
                type="text"
                value={label}
                onChange={(e) => {
                  setLabel(e.target.value);
                  setFieldErrors(prev => ({ ...prev, label: false }));
                }}
                required
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 ${fieldErrors.label ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">
                {t.shortName || 'Коротка назва'}
              </label>
              <input
                type="text"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                placeholder={t.shortNamePlaceholder || "Коротка назва (якщо порожньо — стягнута назва)"}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="relative">
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">{t.deviceFromDb || 'Пристрій з бази'}</label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowDropdown(!showDropdown)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-left text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 flex items-center justify-between"
                >
                  <span className="truncate">
                    {deviceId
                      ? `${devices.find(d => d.id === deviceId)?.name} (${devices.find(d => d.id === deviceId)?.ip || 'No IP'})`
                      : (t.noDeviceBinding || "-- Без прив'язки --")}
                  </span>
                  <span className="text-slate-400 text-[10px]">▼</span>
                </button>

                {showDropdown && (
                  <>
                    <div className="fixed inset-0 z-[398]" onClick={() => setShowDropdown(false)} />
                    <div className="absolute z-[399] mt-1 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden">
                      <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
                        <input
                          type="text"
                          placeholder="Шукати за назвою або IP..."
                          value={deviceSearch}
                          onChange={(e) => setDeviceSearch(e.target.value)}
                          className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                          onClick={(e) => e.stopPropagation()}
                          autoFocus
                        />
                      </div>

                      <div className="max-h-56 overflow-y-auto py-1">
                        <button
                          type="button"
                          onClick={() => {
                            setDeviceId('');
                            setHasManuallyChangedDevice(true);
                            setShowDropdown(false);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 text-rose-600 dark:text-rose-400 font-semibold text-xs"
                        >
                          {t.noDeviceBinding || "-- Без прив'язки --"}
                        </button>

                        {visibleDevices
                          .filter(dev =>
                            dev.name.toLowerCase().includes(deviceSearch.toLowerCase()) ||
                            (dev.ip && dev.ip.toLowerCase().includes(deviceSearch.toLowerCase()))
                          )
                          .map((dev) => (
                            <button
                              key={dev.id}
                              type="button"
                              onClick={() => {
                                setDeviceId(dev.id);
                                setHasManuallyChangedDevice(true);
                                setShowDropdown(false);
                                if (!label) setLabel(dev.name);
                                if (dev.notes) setDescription(dev.notes);
                              }}
                              className={`w-full px-3 py-1.5 text-left hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex flex-col border-b border-slate-100/50 dark:border-slate-800/50 last:border-0 ${deviceId === dev.id ? 'bg-indigo-100/40 dark:bg-indigo-950/50 font-semibold text-indigo-600 dark:text-indigo-400' : ''
                                }`}
                            >
                              <span className="text-slate-900 dark:text-slate-100 font-medium text-xs truncate w-full">{dev.name}</span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">{dev.ip || 'No IP'}</span>
                            </button>
                          ))}

                        {visibleDevices.filter(dev =>
                          dev.name.toLowerCase().includes(deviceSearch.toLowerCase()) ||
                          (dev.ip && dev.ip.toLowerCase().includes(deviceSearch.toLowerCase()))
                        ).length === 0 && (
                            <div className="px-3 py-2.5 text-center text-slate-500 dark:text-slate-400 text-xs">
                              Нічого не знайдено
                            </div>
                          )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Non-editable host IP from database */}
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold text-xs flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{t.ipAddressFromDb}</span>
              </label>
              <input
                type="text"
                readOnly
                disabled
                value={devices.find(d => d.id === deviceId)?.ip || '—'}
                className="w-full bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3 py-2 text-slate-600 dark:text-slate-300 font-mono text-sm cursor-not-allowed select-all"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{t.descriptionHover || "Опис (з'являється при наведенні)"}</span>
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                placeholder={t.descriptionPlaceholder || "Введіть опис чи примітки..."}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Map-specific Ping Disable Checkbox (hidden for Unmanaged Switches / IP-less nodes) */}
            {!isUnmanagedSwitchNode && (
              <div className="flex items-center gap-2.5 bg-slate-100 dark:bg-slate-800/80 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/70">
                <input
                  type="checkbox"
                  id="disablePingCheckbox"
                  checked={disablePing}
                  onChange={(e) => setDisablePing(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 bg-white dark:bg-slate-900 cursor-pointer"
                />
                <label htmlFor="disablePingCheckbox" className="text-slate-800 dark:text-slate-200 font-semibold text-xs cursor-pointer select-text">
                  {t.disablePingOnMap || "Відключити пінг на цій карті"}
                </label>
              </div>
            )}

            {isUpsNode && (
              <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/25 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                    <span>{t.upsChargerLocationTitle || 'Charger (for this location)'}</span>
                  </label>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    {t.upsChargerDefault || 'Default'}: {effectiveUpsCharger?.defaultLabel || (t.upsChargerNone || 'None')}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {UPS_CHARGER_PRESETS.map((preset) => {
                    const isDefaultChip = preset === 'Default';
                    const isNoneChip = preset === 'None';
                    const trimmedVal = upsChargerOverride.trim();
                    const isActive = isDefaultChip
                      ? trimmedVal === ''
                      : isNoneChip
                      ? /^none$/i.test(trimmedVal)
                      : trimmedVal === preset;

                    const chipLabel = isDefaultChip
                      ? (t.upsChargerDefault || 'Default')
                      : isNoneChip
                      ? (t.upsChargerNone || 'None')
                      : preset;

                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setUpsChargerOverride(isDefaultChip ? '' : preset)}
                        className={`px-2 py-1 rounded-md border text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-amber-500 border-amber-600 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-amber-500/10'
                        }`}
                      >
                        {chipLabel}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={upsChargerOverride}
                  onChange={(e) => setUpsChargerOverride(e.target.value)}
                  placeholder={t.upsChargerCustomPlaceholder || 'e.g. 10A or 2×5A (external)'}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:border-amber-500"
                />

                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  {t.upsChargerLocationHint || 'Leave empty or Default to use the global device charger setting.'}
                </p>
              </div>
            )}

            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">
                {t.powerConsumptionW || 'Power Consumption (W)'}
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={powerConsumptionW}
                onChange={(e) => setPowerConsumptionW(e.target.value)}
                placeholder="15"
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">{t.shape || 'Форма'}</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                {(['rectangle', 'oval', 'rhombus', 'cloud', 'cloud-x2', 'cloud-x3', 'trapezoid', 'parallelogram', 'hexagon'] as EquipmentShape[]).map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setShape(sh)}
                    className={`py-1.5 px-1 rounded-lg border text-center font-bold cursor-pointer transition-colors truncate ${shape === sh
                      ? 'bg-indigo-600 border-indigo-500 text-white shadow-xs'
                      : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-750 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                  >
                    {t[sh as keyof typeof t] || sh}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">{t.chooseIcon || 'Вибір значка (Icon)'}</label>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => setIcon('switch')}
                  className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer ${icon === 'switch' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  title={t.iconSwitch || 'Світч'}
                >
                  <Layers className="w-4 h-4" />
                  <span className="text-[10px] truncate max-w-full">{t.iconSwitch || 'Світч'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIcon('router')}
                  className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer ${icon === 'router' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  title={t.iconRouter || 'Роутер'}
                >
                  <Network className="w-4 h-4" />
                  <span className="text-[10px] truncate max-w-full">{t.iconRouter || 'Роутер'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIcon('wifi')}
                  className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer ${icon === 'wifi' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  title="Wi-Fi"
                >
                  <Wifi className="w-4 h-4" />
                  <span className="text-[10px] truncate max-w-full">Wi-Fi</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIcon('antenna')}
                  className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer ${icon === 'antenna' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  title={t.iconAntenna || 'Антена'}
                >
                  <Radio className="w-4 h-4" />
                  <span className="text-[10px] truncate max-w-full">{t.iconAntenna || 'Антена'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIcon('client')}
                  className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer ${icon === 'client' || icon === 'user' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  title={t.iconClient || 'Клієнт'}
                >
                  <User className="w-4 h-4" />
                  <span className="text-[10px] truncate max-w-full">{t.iconClient || 'Клієнт'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIcon('pc')}
                  className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer ${icon === 'pc' || icon === 'monitor' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  title={t.iconPC || 'ПК'}
                >
                  <Monitor className="w-4 h-4" />
                  <span className="text-[10px] truncate max-w-full">{t.iconPC || 'ПК'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIcon('laptop')}
                  className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer ${icon === 'laptop' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  title={t.iconLaptop || 'Ноутбук'}
                >
                  <Laptop className="w-4 h-4" />
                  <span className="text-[10px] truncate max-w-full">{t.iconLaptop || 'Ноутбук'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIcon('hotspot')}
                  className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer ${icon === 'hotspot' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  title="Hotspot"
                >
                  <Flame className="w-4 h-4" />
                  <span className="text-[10px] truncate max-w-full">Hotspot</span>
                </button>
              </div>
            </div>
          </div>

          <div className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 shrink-0">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteNode || 'Видалити об\'єкт з карти?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(node.id);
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
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="px-3 py-2 bg-rose-500/10 dark:bg-rose-600/20 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white border border-rose-500/30 rounded-lg font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.delete || 'Видалити'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg font-semibold"
                  >
                    {t.cancel || 'Скасувати'}
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-semibold flex items-center gap-1.5 shadow-lg shadow-indigo-600/30"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{t.apply || 'Прийняти'}</span>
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
