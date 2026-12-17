import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, ShieldAlert, CheckCircle, Ban, Clock, RefreshCw, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateBlockReason, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, isValidIpClient } from '../../utils/formValidation';

interface IpManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface WhitelistEntry {
  ip: string;
  addedAt: string;
  addedBy: string;
  comment: string;
}

interface BlacklistEntry {
  ip: string;
  addedAt: string;
  addedBy: string;
  expiresAt: string | null;
  reason: string;
}

interface AttemptEntry {
  ip: string;
  count: number;
  usernames: string[];
}

export const IpManagementModal: React.FC<IpManagementModalProps> = ({ isOpen, onClose }) => {
  const { language, token } = useAuth();
  const t = getTranslation(language) as any;

  const [activeTab, setActiveTab] = useState<'blacklist' | 'whitelist' | 'attempts'>('blacklist');
  const [whitelist, setWhitelist] = useState<WhitelistEntry[]>([]);
  const [blacklist, setBlacklist] = useState<BlacklistEntry[]>([]);
  const [attempts, setAttempts] = useState<AttemptEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ whiteIp?: boolean; blockIp?: boolean }>({});

  // Manual Blacklist Form state
  const [blockIp, setBlockIp] = useState('');
  const [blockType, setBlockType] = useState<'tmp' | 'permanent'>('tmp');
  const [blockDuration, setBlockDuration] = useState('15');
  const [blockReason, setBlockReason] = useState('');

  // Manual Whitelist Form state
  const [whiteIp, setWhiteIp] = useState('');
  const [whiteComment, setWhiteComment] = useState('');

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/ip-management', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(translateApiError(errData, t));
        return;
      }
      const data = await res.json();
      setWhitelist(data.whitelist || []);
      setBlacklist(data.blacklist || []);
      setAttempts(data.attempts || []);
    } catch (err: any) {
      setError(translateApiError(err, t));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchData();
      setError('');
      setSuccess('');
      setFieldErrors({});
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAddWhitelist = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setFieldErrors({});
    const cleanWhite = whiteIp.trim();
    if (!cleanWhite || !isValidIpClient(cleanWhite)) {
      setFieldErrors({ whiteIp: true });
      setError(t.errInvalidIp);
      return;
    }

    try {
      const res = await fetch('/api/ip-management/whitelist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ ip: cleanWhite, comment: whiteComment.trim() })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (errData?.code === 'ERR_INVALID_IP') setFieldErrors({ whiteIp: true });
        setError(translateApiError(errData, t));
        return;
      }
      setWhiteIp('');
      setWhiteComment('');
      setSuccess(t.ipFilterSuccessWhiteAdd || t.ipAddedWhitelistSuccess);
      fetchData();
    } catch (err: any) {
      setError(translateApiError(err, t));
    }
  };

  const handleAddBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setFieldErrors({});
    const cleanBlock = blockIp.trim();
    if (!cleanBlock || !isValidIpClient(cleanBlock)) {
      setFieldErrors({ blockIp: true });
      setError(t.errInvalidIp);
      return;
    }

    try {
      const res = await fetch('/api/ip-management/blacklist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ip: cleanBlock,
          type: blockType,
          durationMinutes: blockType === 'tmp' ? Number(blockDuration) : undefined,
          reason: blockReason.trim() || t.ipFilterManualBlockReason || 'Заблоковано вручну'
        })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (errData?.code === 'ERR_INVALID_IP' || errData?.code === 'ERR_IP_CANNOT_BLOCK_WHITELISTED') {
          setFieldErrors({ blockIp: true });
        }
        setError(translateApiError(errData, t));
        return;
      }
      setBlockIp('');
      setBlockReason('');
      setSuccess(t.ipFilterSuccessBlock || t.ipAddedBlacklistSuccess);
      fetchData();
    } catch (err: any) {
      setError(translateApiError(err, t));
    }
  };

  const handleRemoveWhitelist = async (ip: string) => {
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/ip-management/whitelist/${encodeURIComponent(ip)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(translateApiError(errData, t));
        return;
      }
      setSuccess(t.ipFilterSuccessWhiteRemove || 'IP видалено з білого списку.');
      fetchData();
    } catch (err: any) {
      setError(translateApiError(err, t));
    }
  };

  const handleRemoveBlacklist = async (ip: string) => {
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/ip-management/blacklist/${encodeURIComponent(ip)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(translateApiError(errData, t));
        return;
      }
      setSuccess(t.ipFilterSuccessUnblock || 'IP успішно розблоковано.');
      fetchData();
    } catch (err: any) {
      setError(translateApiError(err, t));
    }
  };

  const handleMakePermanent = async (ip: string, reason: string) => {
    setError('');
    setSuccess('');
    try {
      const res = await fetch('/api/ip-management/blacklist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ip,
          type: 'permanent',
          reason: reason || t.ipFilterManualBlockReason || 'Заблоковано вручну'
        })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(translateApiError(errData, t));
        return;
      }
      setSuccess(t.ipFilterSuccessPermanent || 'IP заблоковано назавжди.');
      fetchData();
    } catch (err: any) {
      setError(translateApiError(err, t));
    }
  };

  const handleResetIpAttempts = async (ip: string) => {
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/ip-management/attempts/${encodeURIComponent(ip)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(translateApiError(errData, t));
        return;
      }
      setSuccess(t.ipAttemptsResetSuccess);
      fetchData();
    } catch (err: any) {
      setError(translateApiError(err, t));
    }
  };

  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-slate-900/30 dark:bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4 animate-fade-in select-text">
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[92dvh] my-auto shrink-0 overflow-hidden text-slate-800 dark:text-slate-100">
        
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 min-w-0">
            <Lock className="w-5 h-5 shrink-0" />
            <span className="truncate">{t.ipManagementTitle || 'Керування IP-адресами'}</span>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex px-3 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/30 shrink-0 gap-1 pt-2 overflow-x-auto whitespace-nowrap">
          <button
            onClick={() => { setActiveTab('blacklist'); setError(''); setSuccess(''); }}
            className={`shrink-0 px-3 sm:px-4 py-2 sm:py-2.5 text-xs font-semibold rounded-t-lg transition-all border-b-2 ${
              activeTab === 'blacklist'
                ? 'text-indigo-600 dark:text-indigo-400 border-indigo-600 dark:border-indigo-400 bg-white dark:bg-slate-900/40'
                : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {t.ipFilterTabBlacklist || 'Блекліст / Блокування'}
          </button>
          <button
            onClick={() => { setActiveTab('whitelist'); setError(''); setSuccess(''); }}
            className={`shrink-0 px-3 sm:px-4 py-2 sm:py-2.5 text-xs font-semibold rounded-t-lg transition-all border-b-2 ${
              activeTab === 'whitelist'
                ? 'text-indigo-600 dark:text-indigo-400 border-indigo-600 dark:border-indigo-400 bg-white dark:bg-slate-900/40'
                : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {t.ipFilterTabWhitelist || 'Вайтліст (Білий список)'}
          </button>
          <button
            onClick={() => { setActiveTab('attempts'); setError(''); setSuccess(''); }}
            className={`shrink-0 px-3 sm:px-4 py-2 sm:py-2.5 text-xs font-semibold rounded-t-lg transition-all border-b-2 ${
              activeTab === 'attempts'
                ? 'text-indigo-600 dark:text-indigo-400 border-indigo-600 dark:border-indigo-400 bg-white dark:bg-slate-900/40'
                : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {t.ipFilterTabAttempts || 'Лог спроб IP'} ({attempts.length})
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6 space-y-4">
          
          {/* Status Alerts */}
          {error && (
            <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs rounded-lg flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs rounded-lg flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {/* TAB 1: BLACKLIST / BLOCKED IPs */}
          {activeTab === 'blacklist' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              
              {/* Form Block IP */}
              <div className="lg:col-span-1 p-4 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3 self-start">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <Ban className="w-3.5 h-3.5 text-rose-500" />
                  {t.ipFilterBlockManually || 'Заблокувати вручну'}
                </h4>

                <form onSubmit={handleAddBlacklist} noValidate className="space-y-3 text-xs">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-medium">{t.ipAddress || 'IP-адреса'}</label>
                    <input
                      type="text"
                      required
                      value={blockIp}
                      onChange={(e) => {
                        setBlockIp(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, blockIp: false }));
                      }}
                      placeholder="e.g. 192.168.2.222"
                      className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-rose-500 font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 ${fieldErrors.blockIp ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-medium">{t.ipFilterBlockType || 'Тип блокування'}</label>
                    <select
                      value={blockType}
                      onChange={(e) => setBlockType(e.target.value as 'tmp' | 'permanent')}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-rose-500 text-slate-900 dark:text-slate-100"
                    >
                      <option value="tmp" className="bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100">{t.ipFilterBlockTemp || 'Тимчасово (TMP)'}</option>
                      <option value="permanent" className="bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100">{t.ipFilterBlockPermanent || 'Перманентно (Завжди)'}</option>
                    </select>
                  </div>

                  {blockType === 'tmp' && (
                    <div>
                      <label className="block text-slate-600 dark:text-slate-400 mb-1 font-medium">{t.ipFilterDuration || 'Тривалість (хвилин)'}</label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={blockDuration}
                        onChange={(e) => setBlockDuration(e.target.value)}
                        className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-rose-500 font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-medium">{t.ipFilterReason || 'Причина'}</label>
                    <input
                      type="text"
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                      placeholder={t.ipFilterDefaultReason || "e.g. Заблоковано за підозрілу активність"}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-rose-500 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-rose-600 hover:bg-rose-500 text-white font-semibold py-1.5 px-3 rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>{t.ipFilterBlockIpButton || 'Заблокувати IP'}</span>
                  </button>
                </form>
              </div>

              {/* List Blocked IPs */}
              <div className="lg:col-span-2 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {t.ipFilterRestrictionsList || 'Список обмежень доступу'} ({blacklist.length})
                  </h4>
                  <button
                    onClick={fetchData}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                    title={t.refresh || 'Оновити'}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {blacklist.length === 0 ? (
                  <div className="text-center py-8 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-400 dark:text-slate-500 text-xs">
                    {t.ipFilterNoBlocked || 'Немає заблокованих IP-адрес.'}
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto bg-white dark:bg-slate-900">
                    <table className="w-full min-w-[650px] text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px] border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-4 py-2">{t.ipFilterTableIp || 'IP-Адреса'}</th>
                          <th className="px-4 py-2">{t.ipFilterTableType || 'Тип'}</th>
                          <th className="px-4 py-2">{t.ipFilterTableReason || 'Причина'}</th>
                          <th className="px-4 py-2">{t.ipFilterTableAddedBy || 'Додав / Час'}</th>
                          <th className="px-4 py-2 text-right">{t.ipFilterTableActions || 'Дії'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-900">
                        {blacklist.map((entry) => {
                          const isTemp = entry.expiresAt !== null;
                          const expiresDate = isTemp ? new Date(entry.expiresAt!) : null;
                          const isExpired = expiresDate ? expiresDate.getTime() <= Date.now() : false;
                          const minutesLeft = expiresDate ? Math.ceil((expiresDate.getTime() - Date.now()) / 60000) : 0;

                          return (
                            <tr key={entry.ip} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20 font-sans">
                              <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">{entry.ip}</td>
                              <td className="px-4 py-3">
                                {isTemp ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                    <Clock className="w-2.5 h-2.5" />
                                    <span>{isExpired ? (language === 'EN' ? 'Expired' : (language === 'RU' ? 'Истек' : 'Закінчився')) : `TMP (${minutesLeft}m)`}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400">
                                    <Lock className="w-2.5 h-2.5" />
                                    <span>{t.ipFilterBlockPermanent || 'Перманентно'}</span>
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-slate-600 dark:text-slate-400 max-w-[150px] truncate" title={translateBlockReason(entry.reason, language)}>
                                {translateBlockReason(entry.reason, language)}
                              </td>
                              <td className="px-4 py-3 text-[11px] text-slate-500 dark:text-slate-400">
                                <div className="font-medium">@{entry.addedBy}</div>
                                <div className="text-[9px] opacity-75">{new Date(entry.addedAt).toLocaleDateString()}</div>
                              </td>
                              <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                                {isTemp && (
                                  <button
                                    onClick={() => handleMakePermanent(entry.ip, entry.reason)}
                                    className="px-2 py-1 bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/50 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/40 rounded font-bold text-[10px] transition-colors"
                                    title={t.ipFilterBlockPermanent || "Заблокувати назавжди"}
                                  >
                                    {language === 'UA' ? 'Перманентно' : language === 'RU' ? 'Перманентно' : 'Permanent'}
                                  </button>
                                )}
                                <button
                                  onClick={() => handleRemoveBlacklist(entry.ip)}
                                  className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 rounded font-bold text-[10px] transition-colors inline-flex items-center gap-1"
                                  title="Unblock IP"
                                >
                                  <CheckCircle className="w-3.5 h-3.5" />
                                  <span>{language === 'UA' ? 'Розблокувати' : language === 'RU' ? 'Разблокировать' : 'Unlock'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* TAB 2: WHITELIST */}
          {activeTab === 'whitelist' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              
              {/* Add to Whitelist Form */}
              <div className="lg:col-span-1 p-4 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3 self-start">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
                  {t.ipFilterAddWhitelistTitle || 'Додати в білий список'}
                </h4>

                <form onSubmit={handleAddWhitelist} noValidate className="space-y-3 text-xs">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-medium">{t.ipAddress || 'IP-адреса'}</label>
                    <input
                      type="text"
                      required
                      value={whiteIp}
                      onChange={(e) => {
                        setWhiteIp(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, whiteIp: false }));
                      }}
                      placeholder="e.g. 192.168.1.50"
                      className={`w-full bg-white dark:bg-slate-800 border rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-indigo-500 font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 ${fieldErrors.whiteIp ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1 font-medium">{t.ipFilterComment || 'Коментар'}</label>
                    <input
                      type="text"
                      value={whiteComment}
                      onChange={(e) => setWhiteComment(e.target.value)}
                      placeholder="e.g. IP"
                      className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-indigo-500 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-1.5 px-3 rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.ipFilterAddWhitelistButton || 'Додати до білого списку'}</span>
                  </button>
                </form>
              </div>

              {/* List Whitelist */}
              <div className="lg:col-span-2 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {t.ipFilterWhitelistList || 'Вайтліст IP (ніколи не блокуються)'} ({whitelist.length})
                  </h4>
                  <button
                    onClick={fetchData}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                    title="Оновити"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {whitelist.length === 0 ? (
                  <div className="text-center py-8 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-400 dark:text-slate-500 text-xs">
                    {t.ipFilterWhitelistEmpty || 'Білий список порожній.'}
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto bg-white dark:bg-slate-900">
                    <table className="w-full min-w-[650px] text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px] border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-4 py-2">{t.ipFilterTableIp || 'IP-Адреса'}</th>
                          <th className="px-4 py-2">{t.ipFilterComment || 'Коментар'}</th>
                          <th className="px-4 py-2">{t.ipFilterTableAddedBy || 'Додав / Час'}</th>
                          <th className="px-4 py-2 text-right">{t.delete || 'Видалити'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-900">
                        {whitelist.map((entry) => (
                          <tr key={entry.ip} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20">
                            <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">{entry.ip}</td>
                            <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{entry.comment || '-'}</td>
                            <td className="px-4 py-3 text-[11px] text-slate-500 dark:text-slate-400">
                              <div className="font-medium">@{entry.addedBy}</div>
                              <div className="text-[9px] opacity-75">{new Date(entry.addedAt).toLocaleDateString()}</div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                onClick={() => handleRemoveWhitelist(entry.ip)}
                                className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-500/10 rounded transition-all"
                                title={t.delete || "Видалити"}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* TAB 3: ATTEMPTS */}
          {activeTab === 'attempts' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {(t.activeIpCountersTitle || 'Активні лічильники помилок логіну за IP-адресою')} ({attempts.length})
                  </h4>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t.activeIpCountersDesc || 'У списку показані поточні лічильники невдалих спроб входу з неіснуючими логінами. Після 5 спроби IP блокується на 1 хвилину.'}
                  </p>
                </div>
                <button
                  onClick={fetchData}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              {attempts.length === 0 ? (
                <div className="text-center py-10 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-400 dark:text-slate-500 text-xs">
                  {t.ipFilterAttemptsEmpty || 'Немає активних помилкових спроб з неіснуючими логінами.'}
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto bg-white dark:bg-slate-900">
                  <table className="w-full min-w-[650px] text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px] border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-4 py-2">{t.ipFilterTableIp || 'IP-Адреса'}</th>
                        <th className="px-4 py-2">{t.ipFilterAttemptsAttempts || 'Спроби'}</th>
                        <th className="px-4 py-2">{t.ipFilterAttemptsUsernames || 'Спробувані логіни'}</th>
                        <th className="px-4 py-2 text-right">{t.ipFilterAttemptsBlockAction || 'Блокувати IP'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-900">
                      {attempts.map((entry) => (
                        <tr key={entry.ip} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20">
                          <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">{entry.ip}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 font-mono">
                              {entry.count}/5
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400 max-w-[300px] truncate" title={entry.usernames.join(', ')}>
                            {entry.usernames.join(', ')}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => {
                                  setBlockIp(entry.ip);
                                  setBlockType('tmp');
                                  setBlockDuration('15');
                                  setBlockReason(`${t.ipFilterAttemptsTitle || 'Невдалі спроби входу'}: ${entry.usernames.join(', ')}`);
                                  setActiveTab('blacklist');
                                }}
                                className="px-2.5 py-1 text-[10px] font-bold bg-rose-600 hover:bg-rose-500 text-white rounded transition-colors"
                              >
                                {t.ipFilterAttemptsBlockAction || 'Блокувати'}
                              </button>
                              <button
                                onClick={() => handleResetIpAttempts(entry.ip)}
                                className="px-2.5 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded transition-colors"
                              >
                                {language === 'UA' ? 'Скинути лічильник' : language === 'RU' ? 'Сбросить счетчик' : 'Reset counter'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg transition-colors border border-slate-200 dark:border-slate-700 shadow-sm"
          >
            {t.close || 'Закрити'}
          </button>
        </div>

      </div>
    </div>
  );
};
