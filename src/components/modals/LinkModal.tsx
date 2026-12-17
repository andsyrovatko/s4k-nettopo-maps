import React, { useState, useEffect, useRef } from 'react';
import { MapLink, LinkSpeed, MediumType, MapNode, WayPoint, WaypointRef } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';
import { ERROR_INPUT_CLASSES, scrollModalToError } from '../../utils/formValidation';
import { X, Network, Plus, Trash2, Zap, ArrowLeftRight } from 'lucide-react';

interface LinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  nodes: MapNode[];
  linkToEdit?: MapLink | null;
  onSave: (linkData: Omit<MapLink, 'id' | 'mapId'>) => void;
  onDelete?: (linkId: string) => void;
}

const WIRELESS_PROTOCOLS_BY_BAND: Record<'2.4GHz' | '5GHz', string[]> = {
  '2.4GHz': ['802.11b/g/n', '802.11n', '802.11ax (Wi-Fi 6)', 'AirMax / Proprietary'],
  '5GHz': ['802.11a/n', '802.11ac (Wi-Fi 5)', '802.11ax (Wi-Fi 6)', 'AirMax AC / Proprietary'],
};

export const LinkModal: React.FC<LinkModalProps> = ({ isOpen, onClose, nodes, linkToEdit, onSave, onDelete }) => {
  const { language } = useAuth();
  const t = getTranslation(language);

  const [fromNodeId, setFromNodeId] = useState('');
  const [toNodeId, setToNodeId] = useState('');
  const [fromWaypoint, setFromWaypoint] = useState<WaypointRef | undefined>(undefined);
  const [toWaypoint, setToWaypoint] = useState<WaypointRef | undefined>(undefined);
  const [fromPoint, setFromPoint] = useState<{ x: number; y: number } | undefined>(undefined);
  const [toPoint, setToPoint] = useState<{ x: number; y: number } | undefined>(undefined);
  const [fromPort, setFromPort] = useState('');
  const [toPort, setToPort] = useState('');
  const [fromTransceiver, setFromTransceiver] = useState<'none' | 'sfp' | 'mc'>('none');
  const [toTransceiver, setToTransceiver] = useState<'none' | 'sfp' | 'mc'>('none');
  const [wirelessFrequency, setWirelessFrequency] = useState<'2.4GHz' | '5GHz'>('5GHz');
  const [wirelessProtocol, setWirelessProtocol] = useState<string>('802.11ac (Wi-Fi 5)');
  const [wirelessChannel, setWirelessChannel] = useState<string>('');
  const [speed, setSpeed] = useState<LinkSpeed>('100M');
  const [lacpCount, setLacpCount] = useState<number>(1);
  const [medium, setMedium] = useState<MediumType>('twisted_pair');
  const [customStyle, setCustomStyle] = useState<'solid' | 'dashed' | 'dotted' | 'auto'>('auto');
  const [waypoints, setWaypoints] = useState<WayPoint[]>([]);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const modalBodyRef = useRef<HTMLDivElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const fromNodeRef = useRef<HTMLSelectElement>(null);
  const toNodeRef = useRef<HTMLSelectElement>(null);
  const lacpInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (linkToEdit) {
      const fromNode = nodes.find(n => n.id === linkToEdit.fromNodeId);
      const toNode = nodes.find(n => n.id === linkToEdit.toNodeId);
      const hasUpsEndpoint = fromNode?.type === 'ups' || toNode?.type === 'ups';
      setFromNodeId(linkToEdit.fromNodeId);
      setToNodeId(linkToEdit.toNodeId);
      setFromWaypoint(linkToEdit.fromWaypoint);
      setToWaypoint(linkToEdit.toWaypoint);
      setFromPoint(linkToEdit.fromPoint);
      setToPoint(linkToEdit.toPoint);
      setFromPort(linkToEdit.fromPort || '');
      setToPort(linkToEdit.toPort || '');
      setFromTransceiver(linkToEdit.fromTransceiver || 'none');
      setToTransceiver(linkToEdit.toTransceiver || 'none');
      const freq = linkToEdit.wirelessFrequency || '5GHz';
      setWirelessFrequency(freq);
      const validProtocols = WIRELESS_PROTOCOLS_BY_BAND[freq];
      setWirelessProtocol(
        linkToEdit.wirelessProtocol && validProtocols.includes(linkToEdit.wirelessProtocol)
          ? linkToEdit.wirelessProtocol
          : validProtocols[0]
      );
      setWirelessChannel(linkToEdit.wirelessChannel || '');
      setSpeed(linkToEdit.speed || '100M');
      setLacpCount(linkToEdit.lacpCount || 1);
      setMedium(hasUpsEndpoint ? 'power' : (linkToEdit.medium || 'twisted_pair'));
      setCustomStyle(linkToEdit.customStyle || 'auto');
      setWaypoints(linkToEdit.waypoints || []);
    } else {
      const firstNode = nodes[0];
      const secondNode = nodes[1];
      const hasUpsEndpoint = firstNode?.type === 'ups' || secondNode?.type === 'ups';
      if (nodes.length >= 2) {
        setFromNodeId(firstNode.id);
        setToNodeId(secondNode.id);
      } else {
        setFromNodeId('');
        setToNodeId('');
      }
      setFromWaypoint(undefined);
      setToWaypoint(undefined);
      setFromPoint(undefined);
      setToPoint(undefined);
      setFromPort(hasUpsEndpoint ? '' : 'port 1');
      setToPort(hasUpsEndpoint ? '' : 'port 1');
      setFromTransceiver('none');
      setToTransceiver('none');
      setWirelessFrequency('5GHz');
      setWirelessProtocol('802.11ac (Wi-Fi 5)');
      setWirelessChannel('');
      setSpeed('100M');
      setLacpCount(1);
      setMedium(hasUpsEndpoint ? 'power' : 'twisted_pair');
      setCustomStyle('auto');
      setWaypoints([]);
    }
    setError('');
    setFieldErrors({});
    setConfirmDelete(false);
  }, [linkToEdit, isOpen, nodes]);

  useEffect(() => {
    const fromNode = nodes.find(n => n.id === fromNodeId);
    const toNode = nodes.find(n => n.id === toNodeId);
    const hasUps = fromNode?.type === 'ups' || toNode?.type === 'ups';
    if (hasUps) {
      setMedium('power');
    } else if (medium === 'power') {
      setMedium('twisted_pair');
    }
  }, [fromNodeId, toNodeId, nodes, medium]);

  const fromNodeObj = nodes.find(n => n.id === fromNodeId);
  const toNodeObj = nodes.find(n => n.id === toNodeId);
  const isPowerLink = fromNodeObj?.type === 'ups' || toNodeObj?.type === 'ups';
  const isWireless = !isPowerLink && medium === 'wireless';
  const isOptics = !isPowerLink && medium === 'optics';

  if (!isOpen) return null;

  const handleAddWaypoint = () => {
    const fromNode = nodes.find(n => n.id === fromNodeId);
    const toNode = nodes.find(n => n.id === toNodeId);
    let newX = 400;
    let newY = 300;
    if (fromNode && toNode) {
      const midX = (fromNode.x + toNode.x) / 2;
      const midY = (fromNode.y + toNode.y) / 2;
      // Add a slight offset for each new waypoint
      const offset = (waypoints.length + 1) * 30;
      newX = Math.round(midX + offset);
      newY = Math.round(midY - offset);
    }
    setWaypoints(prev => [...prev, { x: newX, y: newY }]);
  };

  const handleRemoveWaypoint = (index: number) => {
    setWaypoints(prev => prev.filter((_, i) => i !== index));
  };

  const handleSwapEndpoints = () => {
    setFromNodeId(toNodeId);
    setToNodeId(fromNodeId);
    setFromWaypoint(toWaypoint);
    setToWaypoint(fromWaypoint);
    setFromPoint(toPoint);
    setToPoint(fromPoint);
    setFromPort(toPort);
    setToPort(fromPort);
    setFromTransceiver(toTransceiver);
    setToTransceiver(fromTransceiver);
    setWaypoints(prev => [...prev].reverse());
    setFieldErrors(prev => ({
      ...prev,
      fromNodeId: Boolean(prev.toNodeId),
      toNodeId: Boolean(prev.fromNodeId),
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const missingFrom = !fromNodeId && !fromWaypoint && !fromPoint;
    const missingTo = !toNodeId && !toWaypoint && !toPoint;
    if (missingFrom || missingTo) {
      setFieldErrors({
        ...(missingFrom ? { fromNodeId: true } : {}),
        ...(missingTo ? { toNodeId: true } : {}),
      });
      setError(t.fillRequiredFields || 'Please select both source and destination nodes.');
      scrollModalToError(modalBodyRef, errorBannerRef, missingFrom ? fromNodeRef : toNodeRef);
      return;
    }

    const isDirectNodeLink = !fromWaypoint && !fromPoint && !toWaypoint && !toPoint;
    if (isDirectNodeLink && fromNodeId && toNodeId && fromNodeId === toNodeId) {
      setFieldErrors({ fromNodeId: true, toNodeId: true });
      setError(t.selfLoopLinkError || 'Source and destination cannot be the same node');
      scrollModalToError(modalBodyRef, errorBannerRef, toNodeRef);
      return;
    }

    if (!isPowerLink && !isWireless) {
      const parsedLacp = Number(lacpCount);
      if (!Number.isInteger(parsedLacp) || parsedLacp < 1 || parsedLacp > 16) {
        setFieldErrors({ lacpCount: true });
        setError(t.invalidLacpRangeError || 'LACP link count must be between 1 and 16');
        scrollModalToError(modalBodyRef, errorBannerRef, lacpInputRef);
        return;
      }
    }

    setError('');
    setFieldErrors({});

    onSave({
      fromNodeId,
      toNodeId,
      fromWaypoint,
      toWaypoint,
      fromPoint,
      toPoint,
      customColor: linkToEdit?.customColor,
      fromPort: isWireless ? '' : fromPort,
      toPort: isWireless ? '' : toPort,
      fromTransceiver: isOptics ? fromTransceiver : 'none',
      toTransceiver: isOptics ? toTransceiver : 'none',
      wirelessFrequency: isWireless ? wirelessFrequency : undefined,
      wirelessProtocol: isWireless ? wirelessProtocol : undefined,
      wirelessChannel: isWireless && wirelessChannel.trim() ? wirelessChannel.trim() : undefined,
      speed,
      lacpCount: isPowerLink || isWireless ? 1 : (Number(lacpCount) || 1),
      medium: isPowerLink ? 'power' : medium,
      customStyle: isPowerLink ? 'auto' : customStyle,
      waypoints
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/80 p-2 sm:p-4 overflow-y-auto select-text">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] flex flex-col my-auto shrink-0">
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 min-w-0">
            <Network className="w-5 h-5 shrink-0" />
            <span className="truncate">{linkToEdit ? t.edit : t.addLink}</span>
          </div>
          <button onClick={onClose} className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-6 space-y-4 custom-scrollbar">
            {error && (
              <div ref={errorBannerRef} className="p-3 rounded-lg text-xs bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 sm:items-end">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.sourceFrom}</label>
              <select
                ref={fromNodeRef}
                value={fromNodeId}
                onChange={(e) => { setFromNodeId(e.target.value); setFieldErrors(prev => ({ ...prev, fromNodeId: false })); }}
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 ${fieldErrors.fromNodeId ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              >
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSwapEndpoints}
              title={t.swapSourceDest || 'Swap Source & Destination'}
              aria-label={t.swapSourceDest || 'Swap Source & Destination'}
              className="h-[34px] w-[34px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:border-indigo-400 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.destinationTo}</label>
              <select
                ref={toNodeRef}
                value={toNodeId}
                onChange={(e) => { setToNodeId(e.target.value); setFieldErrors(prev => ({ ...prev, toNodeId: false })); }}
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 ${fieldErrors.toNodeId ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              >
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isPowerLink ? (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-semibold">
              <Zap className="w-4 h-4 shrink-0" />
              <span>{t.powerConnectionBadge || 'Power Connection (Power / UPS)'}</span>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.medium}</label>
              <select
                value={medium}
                onChange={(e) => setMedium(e.target.value as MediumType)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                <option value="twisted_pair">{t.twisted_pair}</option>
                <option value="optics">{t.optics}</option>
                <option value="epon">{t.epon}</option>
                <option value="gpon">{t.gpon}</option>
                <option value="wireless">{t.wireless}</option>
              </select>
            </div>
          )}

          {isWireless ? (
            <div className="space-y-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.wirelessFrequencyBand || 'Frequency Band'}
                </label>
                <select
                  value={wirelessFrequency}
                  onChange={(e) => {
                    const nextBand = e.target.value as '2.4GHz' | '5GHz';
                    setWirelessFrequency(nextBand);
                    const allowed = WIRELESS_PROTOCOLS_BY_BAND[nextBand];
                    if (!allowed.includes(wirelessProtocol)) {
                      setWirelessProtocol(allowed[0]);
                    }
                  }}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="2.4GHz">2.4 GHz</option>
                  <option value="5GHz">5 GHz</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.wirelessProtocolLabel || 'Wireless Protocol'}
                </label>
                <select
                  value={wirelessProtocol}
                  onChange={(e) => setWirelessProtocol(e.target.value)}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  {WIRELESS_PROTOCOLS_BY_BAND[wirelessFrequency].map((proto) => (
                    <option key={proto} value={proto}>
                      {proto}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.wirelessChannelOptional || 'Channel / Frequency (optional)'}
                </label>
                <input
                  type="text"
                  value={wirelessChannel}
                  onChange={(e) => setWirelessChannel(e.target.value)}
                  placeholder="e.g. 6, 36, 5180 or 2034"
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_34px_1fr] gap-2 items-stretch sm:items-start">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {isPowerLink ? (t.powerSourceOutput || 'Source Output (e.g. 12V, 220V)') : t.fromPort}
                </label>
                <input
                  type="text"
                  value={fromPort}
                  onChange={(e) => setFromPort(e.target.value)}
                  placeholder={isPowerLink ? '12V / 220V' : 'e.g. 11(F) port'}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
                {isPowerLink && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {['12V', '24V', '48V', '220V'].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setFromPort(v)}
                        className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                )}
                {isOptics && (
                  <div className="mt-1.5">
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      {t.transceiverType || 'Transceiver'}
                    </label>
                    <select
                      value={fromTransceiver}
                      onChange={(e) => setFromTransceiver(e.target.value as 'none' | 'sfp' | 'mc')}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="none">{t.transceiverNone || 'None'}</option>
                      <option value="sfp">{t.transceiverSfp || 'SFP'}</option>
                      <option value="mc">{t.transceiverMc || 'Mediaconverter'}</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="h-[34px] mt-5 flex items-center justify-center text-slate-300 dark:text-slate-600 select-none">
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {isPowerLink ? (t.powerTargetInput || 'Target Input (e.g. DC-IN, AC-IN)') : t.toPort}
                </label>
                <input
                  type="text"
                  value={toPort}
                  onChange={(e) => setToPort(e.target.value)}
                  placeholder={isPowerLink ? 'DC-IN / AC-IN' : 'e.g. 28(F) port'}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
                {isPowerLink && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {['DC-IN', 'AC-IN'].map((inp) => (
                      <button
                        key={inp}
                        type="button"
                        onClick={() => setToPort(inp)}
                        className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
                      >
                        {inp}
                      </button>
                    ))}
                  </div>
                )}
                {isOptics && (
                  <div className="mt-1.5">
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      {t.transceiverType || 'Transceiver'}
                    </label>
                    <select
                      value={toTransceiver}
                      onChange={(e) => setToTransceiver(e.target.value as 'none' | 'sfp' | 'mc')}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="none">{t.transceiverNone || 'None'}</option>
                      <option value="sfp">{t.transceiverSfp || 'SFP'}</option>
                      <option value="mc">{t.transceiverMc || 'Mediaconverter'}</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          {!isPowerLink && !isWireless && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.speed}</label>
                <select
                  value={speed}
                  onChange={(e) => setSpeed(e.target.value as LinkSpeed)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="10M">10 Mbps</option>
                  <option value="100M">100 Mbps</option>
                  <option value="1G">1 Gbps</option>
                  <option value="2.5G">2.5 Gbps</option>
                  <option value="10G">10 Gbps</option>
                  <option value="40G">40 Gbps</option>
                  <option value="100G">100 Gbps</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.lacpCount}</label>
                <input
                  ref={lacpInputRef}
                  type="number"
                  min={1}
                  max={16}
                  value={lacpCount}
                  onChange={(e) => {
                    setLacpCount(Number(e.target.value));
                    setFieldErrors(prev => ({ ...prev, lacpCount: false }));
                  }}
                  className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 ${fieldErrors.lacpCount ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                />
              </div>
            </div>
          )}

          {!isPowerLink && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.lineStyle}</label>
              <select
                value={customStyle}
                onChange={(e) => setCustomStyle(e.target.value as 'solid' | 'dashed' | 'dotted' | 'auto')}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                <option value="auto">{t.lineAuto || 'Авто (за типом)'}</option>
                <option value="solid">{t.lineSolid || 'Суцільна'}</option>
                <option value="dashed">{t.lineDashed || 'Пунктирна'}</option>
                <option value="dotted">{t.lineDotted || 'Точкова'}</option>
              </select>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800/80">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t.lineWaypoints}</label>
              <button
                type="button"
                onClick={handleAddWaypoint}
                className="flex items-center gap-1 text-xs px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-md font-medium transition-colors shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.createWaypoint}</span>
              </button>
            </div>
            {waypoints.length === 0 ? (
              <p className="text-[11px] text-slate-500 italic">{t.noWaypoints}</p>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                {waypoints.map((wp, idx) => (
                  <div key={idx} className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/60 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 font-mono text-[10px]">#{idx + 1}</span>
                    <span className="text-slate-700 dark:text-slate-300 font-mono text-[11px]">X: {wp.x}, Y: {wp.y}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveWaypoint(idx)}
                      className="ml-auto text-rose-500 hover:text-rose-600 dark:text-rose-400 dark:hover:text-rose-300 p-0.5 rounded"
                      title={t.delete}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>

          <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteLink || 'Видалити це з\'єднання?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (linkToEdit?.id) {
                        onDelete?.(linkToEdit.id);
                      }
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
                {linkToEdit && onDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="px-3 py-2 text-xs font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white border border-rose-200 dark:border-rose-500/30 rounded-lg transition-all cursor-pointer"
                  >
                    {t.delete}
                  </button>
                ) : <div />}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg shadow-lg shadow-indigo-500/25"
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
