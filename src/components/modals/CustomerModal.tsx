import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Device, EquipmentShape, CustomerSubcategory } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, isValidIpClient, isValidMacClient, mapApiErrorToFieldErrors, scrollModalToError } from '../../utils/formValidation';
import { DeleteDeviceConfirmModal } from './DeleteDeviceConfirmModal';
import { UserCheck, X, Trash2 } from 'lucide-react';

interface CustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  customerToEdit?: Device | null;
  onSaved: () => void;
}

const DEVICE_TYPE_PRESETS = ['Router', 'CPE', 'ONU', 'PC', 'Other'];

export const CustomerModal: React.FC<CustomerModalProps> = ({
  isOpen,
  onClose,
  customerToEdit,
  onSaved
}) => {
  const { language, token, devices, user, maps } = useAuth();
  const t = getTranslation(language);

  const isEdit = Boolean(customerToEdit && customerToEdit.id);
  const affectedMaps = isEdit && customerToEdit
    ? maps.filter(m => (m.nodes || []).some(n => n.deviceId === customerToEdit.id))
    : [];
  const canDeleteCustomer = Boolean(
    isEdit &&
    customerToEdit &&
    (
      user?.role === 'SUPER_ADMIN' ||
      user?.role === 'ADMIN' ||
      (
        user?.role === 'GROUP_MANAGER' &&
        customerToEdit.createdByRole === 'GROUP_MANAGER' &&
        customerToEdit.createdBy === user?.id
      )
    )
  );

  const [name, setName] = useState('');
  const [ip, setIp] = useState('');
  const [shortName, setShortName] = useState('');
  const [mac, setMac] = useState('');
  const [contract, setContract] = useState('');
  const [phone, setPhone] = useState('');
  const [vlan, setVlan] = useState('');
  const [deviceType, setDeviceType] = useState('Router');
  const [shape, setShape] = useState<EquipmentShape>('oval');
  const [customerSubcategory, setCustomerSubcategory] = useState<'' | CustomerSubcategory>('residential');
  const [pingEnabled, setPingEnabled] = useState(true);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showMapDeleteModal, setShowMapDeleteModal] = useState(false);

  const modalBodyRef = useRef<HTMLFormElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const ipInputRef = useRef<HTMLInputElement>(null);
  const macInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    if (customerToEdit) {
      setName(customerToEdit.name || '');
      setIp(customerToEdit.ip || '');
      setShortName(customerToEdit.shortName || '');
      setMac(customerToEdit.mac || '');
      setContract(customerToEdit.contract || '');
      setPhone(customerToEdit.phone || '');
      setVlan(customerToEdit.vlan || '');
      setDeviceType(customerToEdit.deviceType || 'Router');
      setShape(customerToEdit.shape === 'rectangle' ? 'rectangle' : 'oval');
      setCustomerSubcategory(customerToEdit.customerSubcategory || '');
      setPingEnabled(customerToEdit.pingEnabled !== false);
      setNotes(customerToEdit.notes || '');
    } else {
      setName('');
      setIp('');
      setShortName('');
      setMac('');
      setContract('');
      setPhone('');
      setVlan('');
      setDeviceType('Router');
      setShape('oval');
      setCustomerSubcategory('residential');
      setPingEnabled(true);
      setNotes('');
    }
    setError('');
    setFieldErrors({});
    setConfirmDelete(false);
    setShowMapDeleteModal(false);
  }, [customerToEdit, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedIp = ip.trim();
    const trimmedMac = mac.trim();

    if (!trimmedName || !trimmedIp) {
      setFieldErrors({
        ...(trimmedName ? {} : { name: true }),
        ...(trimmedIp ? {} : { ip: true }),
      });
      setError(t.fillNameAndIp);
      scrollModalToError(modalBodyRef, errorBannerRef, !trimmedName ? nameInputRef : ipInputRef);
      return;
    }

    if (!isValidIpClient(trimmedIp)) {
      setFieldErrors({ ip: true });
      setError(t.errInvalidIp || t.saveCustomerError);
      scrollModalToError(modalBodyRef, errorBannerRef, ipInputRef);
      return;
    }

    if (trimmedMac && !isValidMacClient(trimmedMac)) {
      setFieldErrors({ mac: true });
      setError(t.errInvalidMac || t.saveCustomerError);
      scrollModalToError(modalBodyRef, errorBannerRef, macInputRef);
      return;
    }

    // Duplicate Check for Name or IP (excluding self when editing)
    let sameNameMatch = false;
    let sameIpMatch = false;
    devices.forEach(d => {
      if (isEdit && d.id === customerToEdit!.id) return;
      if (d.name.trim().toLowerCase() === trimmedName.toLowerCase()) sameNameMatch = true;
      if (d.ip && d.ip.trim() === trimmedIp) sameIpMatch = true;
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

    try {
      const url = isEdit ? `/api/devices/${customerToEdit!.id}` : '/api/devices';
      const method = isEdit ? 'PUT' : 'POST';

      const payload = {
        name: trimmedName,
        ip: trimmedIp,
        type: 'client',
        shape: shape === 'rectangle' ? 'rectangle' : 'oval',
        pingEnabled,
        shortName: shortName.trim() || undefined,
        mac: mac.trim() || undefined,
        contract: contract.trim() || undefined,
        phone: phone.trim() || undefined,
        vlan: vlan.trim() || undefined,
        deviceType: deviceType.trim() || undefined,
        notes: notes.trim() || undefined,
        manualCategory: 'customers',
        customerSubcategory: customerSubcategory || null
      };

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const mapped = mapApiErrorToFieldErrors(errData);
        setFieldErrors(mapped);
        setError(translateApiError(errData, t) || t.saveCustomerError);
        const firstRef = mapped.name ? nameInputRef : mapped.ip ? ipInputRef : mapped.mac ? macInputRef : undefined;
        scrollModalToError(modalBodyRef, errorBannerRef, firstRef);
        return;
      }

      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(translateApiError(err, t) || t.saveCustomerError);
      scrollModalToError(modalBodyRef, errorBannerRef);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (mapAction: 'detach' | 'remove' = 'detach') => {
    if (!isEdit || !customerToEdit) return;
    setSaving(true);
    setError('');

    try {
      const res = await fetch(`/api/devices/${customerToEdit.id}?mapAction=${mapAction}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(translateApiError(errData, t) || t.deleteCustomerError);
        setShowMapDeleteModal(false);
        return;
      }

      setShowMapDeleteModal(false);
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(translateApiError(err, t) || t.deleteCustomerError);
      setShowMapDeleteModal(false);
    } finally {
      setSaving(false);
    }
  };

  const previewDisplayName = shortName.trim() || name.trim() || t.customerPreviewDefaultName;
  const previewIp = ip.trim() || '192.168.10.15';
  const previewVlan = vlan.trim();
  const previewDeviceType = deviceType.trim();

  return createPortal(
    <div className="fixed inset-0 z-[320] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-xs p-2 sm:p-4 select-text">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] my-auto shrink-0 select-text animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold shrink-0">
              <UserCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                {isEdit ? t.editCustomer : t.addCustomer}
              </h3>
              <div className="flex items-center gap-2 mt-0.5 truncate">
                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 px-2 py-0.2 rounded-full shrink-0">
                  {t.catCustomers}
                </span>
                <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">•</span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {t.customerDeviceSubtitle}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6 space-y-4">
          {error && (
            <div ref={errorBannerRef} className="p-3 rounded-lg text-xs bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          {/* Row 1: Full Name (Required) */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t.name} <span className="text-rose-500">*</span>
            </label>
            <input
              ref={nameInputRef}
              type="text"
              required
              value={name}
              onChange={(e) => { setName(e.target.value); setFieldErrors(prev => ({ ...prev, name: false })); }}
              placeholder={t.customerNamePlaceholder}
              className={`w-full bg-slate-50 dark:bg-slate-950/60 border rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 ${fieldErrors.name ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-800'}`}
            />
            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
              {t.customerNameHint}
            </p>
          </div>

          {/* Row 2: IP Address (Required) & Enable Ping */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t.ipAddress} <span className="text-rose-500">*</span>
              </label>
              <input
                ref={ipInputRef}
                type="text"
                required
                value={ip}
                onChange={(e) => { setIp(e.target.value); setFieldErrors(prev => ({ ...prev, ip: false })); }}
                placeholder={t.customerIpPlaceholder}
                className={`w-full bg-slate-50 dark:bg-slate-950/60 border rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-indigo-500 ${fieldErrors.ip ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-800'}`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t.pingMonitoring}
              </label>
              <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 cursor-pointer select-text hover:border-slate-300 dark:hover:border-slate-700 transition-colors">
                <input
                  type="checkbox"
                  checked={pingEnabled}
                  onChange={(e) => setPingEnabled(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5"
                />
                <span className="text-xs text-slate-700 dark:text-slate-200 font-medium">
                  {t.enablePing}
                </span>
              </label>
            </div>
          </div>

          {/* Row 3: Short Name (Optional) & MAC Address (Optional) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t.shortName}
              </label>
              <input
                type="text"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                placeholder={t.customerShortNamePlaceholder}
                className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                {t.customerShortNameHint}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t.macAddress}
              </label>
              <input
                ref={macInputRef}
                type="text"
                value={mac}
                onChange={(e) => { setMac(e.target.value); setFieldErrors(prev => ({ ...prev, mac: false })); }}
                placeholder={t.customerMacPlaceholder}
                className={`w-full bg-slate-50 dark:bg-slate-950/60 border rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-indigo-500 ${fieldErrors.mac ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-800'}`}
              />
            </div>
          </div>

          {/* Row 4: Practical ISP Fields (Contract / Login, Phone, VLAN) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t.customerContract}
              </label>
              <input
                type="text"
                value={contract}
                onChange={(e) => setContract(e.target.value)}
                placeholder={t.customerContractPlaceholder}
                className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t.customerPhone}
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.customerPhonePlaceholder}
                className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t.customerVlan}
              </label>
              <input
                type="text"
                value={vlan}
                onChange={(e) => setVlan(e.target.value)}
                placeholder={t.customerVlanPlaceholder}
                className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Row 5: Device Type Presets & Custom Input */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t.deviceType}
            </label>
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              {DEVICE_TYPE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDeviceType(preset)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
                    deviceType === preset
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-700'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={deviceType}
              onChange={(e) => setDeviceType(e.target.value)}
              placeholder={t.customerDeviceTypePlaceholder}
              className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Customer Subcategory Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t.customerSubcategoryLabel || 'Customer Subcategory'}
            </label>
            <select
              value={customerSubcategory}
              onChange={(e) => setCustomerSubcategory((e.target.value || '') as '' | CustomerSubcategory)}
              className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              <option value="">{t.customerSubcategoryAuto || 'Auto (by name/tag)'}</option>
              <option value="residential">{t.catCustResidential || 'Residential'}</option>
              <option value="campus">{t.catCustCampus || 'Campus'}</option>
              <option value="leased_line">{t.catCustLeasedLine || 'Leased Line'}</option>
              <option value="wireless">{t.catCustWireless || 'Wireless'}</option>
            </select>
          </div>

          {/* Row 6: Visual Shape Selector (Restricted to Oval/Pill or Rectangle) */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {t.shape}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Oval / Pill Option (Default) */}
              <button
                type="button"
                onClick={() => setShape('oval')}
                className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-all cursor-pointer ${
                  shape === 'oval'
                    ? 'bg-emerald-500/10 border-emerald-500 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/50'
                    : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="w-12 h-6 rounded-full border-2 border-current bg-white/50 dark:bg-slate-900/50 flex items-center justify-center shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-current" />
                </div>
                <div>
                  <div className="font-bold text-xs">{t.shapeOval}</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500">
                    {t.customerOvalDesc}
                  </div>
                </div>
              </button>

              {/* Rectangle Option */}
              <button
                type="button"
                onClick={() => setShape('rectangle')}
                className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-all cursor-pointer ${
                  shape === 'rectangle'
                    ? 'bg-emerald-500/10 border-emerald-500 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/50'
                    : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="w-12 h-6 rounded-md border-2 border-current bg-white/50 dark:bg-slate-900/50 flex items-center justify-center shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-current" />
                </div>
                <div>
                  <div className="font-bold text-xs">{t.rectangle}</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500">
                    {t.customerRectDesc}
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Row 7: Notes (Optional) */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t.notes}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t.customerNotesPlaceholder}
              className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 resize-none"
            />
          </div>

          {/* Reactive Live Canvas Preview */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                {t.liveCanvasPreview}
              </span>
              <div className="flex items-center gap-1.5">
                {previewVlan && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 text-[10px] font-mono">
                    {previewVlan}
                  </span>
                )}
                {previewDeviceType && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 border border-slate-300/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[10px]">
                    {previewDeviceType}
                  </span>
                )}
              </div>
            </div>
            <div className="p-4 bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col items-center justify-center gap-2 min-h-[82px]">
              <div
                className={`flex items-center gap-2.5 border shadow-sm transition-all ${
                  shape === 'oval' ? 'rounded-full px-4 py-1.5' : 'rounded-md px-3 py-1.5'
                } ${
                  pingEnabled
                    ? 'border-emerald-500/80 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                    : 'border-slate-400/70 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400'
                }`}
              >
                <span
                  className="rounded-full shrink-0"
                  style={{
                    width: '7px',
                    height: '7px',
                    backgroundColor: pingEnabled ? '#10b981' : '#64748b'
                  }}
                />
                <div className="flex flex-col text-left leading-tight">
                  <div className="font-bold text-xs truncate max-w-[220px]">
                    {previewDisplayName}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                    {previewIp}
                  </div>
                </div>
                <span
                  className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ml-1 ${
                    pingEnabled
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {pingEnabled ? 'UP (2ms)' : t.unmonitored}
                </span>
              </div>
            </div>
          </div>

          </div>

          {/* Footer Actions */}
          <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70">
            <div>
              {isEdit && canDeleteCustomer && (
                confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleDelete('detach')}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {t.confirmDelete}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                      {t.cancel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (affectedMaps.length > 0) {
                        setShowMapDeleteModal(true);
                      } else {
                        setConfirmDelete(true);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.delete}</span>
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50 cursor-pointer"
              >
                {saving ? t.saving : t.save}
              </button>
            </div>
          </div>
        </form>

      </div>
      <DeleteDeviceConfirmModal
        isOpen={showMapDeleteModal}
        deviceName={customerToEdit?.name || name}
        affectedMaps={affectedMaps}
        saving={saving}
        onConfirm={(action) => handleDelete(action)}
        onCancel={() => setShowMapDeleteModal(false)}
      />
    </div>,
    document.body
  );
};
