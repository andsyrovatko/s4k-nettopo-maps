import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateBlockReason, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, isValidIpClient } from '../../utils/formValidation';
import { getManagedGroupIds, getUserDirectGroupIds, getUserEffectiveGroups } from '../../utils/rbac';
import { User, Group, UserRole, MapCategory } from '../../types';
import { UserModal } from './UserModal';
import { GroupModal } from './GroupModal';
import { 
  Users, 
  Folder, 
  Shield, 
  ShieldCheck, 
  ShieldAlert, 
  Plus, 
  Edit, 
  Trash2, 
  Key, 
  X, 
  Search, 
  ChevronRight, 
  ChevronDown, 
  Clock, 
  CheckCircle, 
  Ban, 
  RefreshCw,
  Layers,
  Lock,
  Unlock,
  AlertTriangle,
  LogOut
} from 'lucide-react';

interface AccessManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'users' | 'groups' | 'ip';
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

const USER_ROLE_TIER_ORDER: Record<UserRole, number> = {
  SUPER_ADMIN: 1,
  ADMIN: 2,
  MAPS_ADMIN: 3,
  MAPS_OPERATOR: 4,
  GROUP_MANAGER: 5,
  GROUP_VIEWER: 6,
  NO_ACCESS: 7,
};

const ROLE_TIER_STYLES: Record<
  'ROOT' | UserRole,
  { badge: string; accentBorder: string; headerText: string; label: string }
> = {
  ROOT: {
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
    accentBorder: 'border-l-[3px] border-l-amber-500/80',
    headerText: 'text-amber-600 dark:text-amber-400',
    label: 'Root Super Admin',
  },
  SUPER_ADMIN: {
    badge: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/35',
    accentBorder: 'border-l-[3px] border-l-purple-500/80',
    headerText: 'text-purple-600 dark:text-purple-400',
    label: 'Super Admin',
  },
  ADMIN: {
    badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35',
    accentBorder: 'border-l-[3px] border-l-rose-500/80',
    headerText: 'text-rose-600 dark:text-rose-400',
    label: 'Admin',
  },
  MAPS_ADMIN: {
    badge: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35',
    accentBorder: 'border-l-[3px] border-l-orange-500/80',
    headerText: 'text-orange-600 dark:text-orange-400',
    label: 'Maps Admin',
  },
  MAPS_OPERATOR: {
    badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35',
    accentBorder: 'border-l-[3px] border-l-sky-500/80',
    headerText: 'text-sky-600 dark:text-sky-400',
    label: 'Maps Operator',
  },
  GROUP_MANAGER: {
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
    accentBorder: 'border-l-[3px] border-l-emerald-500/80',
    headerText: 'text-emerald-600 dark:text-emerald-400',
    label: 'Group Manager',
  },
  GROUP_VIEWER: {
    badge: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35',
    accentBorder: 'border-l-[3px] border-l-indigo-500/80',
    headerText: 'text-indigo-600 dark:text-indigo-400',
    label: 'Group Viewer',
  },
  NO_ACCESS: {
    badge: 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-400/35',
    accentBorder: 'border-l-[3px] border-l-slate-400/70',
    headerText: 'text-slate-500 dark:text-slate-400',
    label: 'No Access',
  },
};

export const AccessManagementModal: React.FC<AccessManagementModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'users'
}) => {
  const { 
    language, 
    token, 
    user: currentUser, 
    canManageUsers, 
    canManageGroups, 
    groups, 
    mapCategories, 
    globalSettings,
    refreshData 
  } = useAuth();
  const t = getTranslation(language) as any;

  // Active top-level tab
  const [activeTab, setActiveTab] = useState<'users' | 'groups' | 'ip'>(initialTab);

  // Sub-tab for IP management
  const [activeIpSubTab, setActiveIpSubTab] = useState<'whitelist' | 'blacklist' | 'attempts'>('whitelist');

  // Users state
  const [userList, setUserList] = useState<User[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [userToEdit, setUserToEdit] = useState<User | null>(null);
  const [selectedUserForSessions, setSelectedUserForSessions] = useState<User | null>(null);
  const [revokingToken, setRevokingToken] = useState<string | null>(null);

  // Groups state
  const [groupSearchQuery, setGroupSearchQuery] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({ grp_root: true });
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [groupToEdit, setGroupToEdit] = useState<Group | null>(null);

  // IP state
  const [whitelist, setWhitelist] = useState<WhitelistEntry[]>([]);
  const [blacklist, setBlacklist] = useState<BlacklistEntry[]>([]);
  const [attempts, setAttempts] = useState<AttemptEntry[]>([]);
  const [ipLoading, setIpLoading] = useState(false);
  const [ipError, setIpError] = useState('');
  const [ipSuccess, setIpSuccess] = useState('');
  const [ipFieldErrors, setIpFieldErrors] = useState<{ whiteIp?: boolean; blockIp?: boolean }>({});

  // IP Forms state
  const [whiteIp, setWhiteIp] = useState('');
  const [whiteComment, setWhiteComment] = useState('');
  const [blockIp, setBlockIp] = useState('');
  const [blockType, setBlockType] = useState<'tmp' | 'permanent'>('tmp');
  const [blockDuration, setBlockDuration] = useState('15');
  const [blockReason, setBlockReason] = useState('');

  // Initialize active tab from props when opened
  useEffect(() => {
    if (isOpen) {
      if (initialTab && (canManageGroups() || initialTab === 'users')) {
        setActiveTab(initialTab);
      } else {
        setActiveTab('users');
      }
      setIpError('');
      setIpSuccess('');
      setIpFieldErrors({});
      fetchUsers();
      if (canManageGroups()) {
        fetchIpData();
      }
    }
  }, [isOpen, initialTab]);

  const fetchUsers = () => {
    if (canManageUsers()) {
      fetch('/api/users', { headers: { Authorization: `Bearer ${token}` } })
        .then(res => res.json())
        .then(data => { if (Array.isArray(data)) setUserList(data); })
        .catch(err => console.error('Failed to fetch users', err));
    }
  };

  const fetchIpData = async () => {
    setIpLoading(true);
    setIpError('');
    try {
      const res = await fetch('/api/ip-management', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(translateApiError(errData, t));
      }
      const data = await res.json();
      setWhitelist(data.whitelist || []);
      setBlacklist(data.blacklist || []);
      setAttempts(data.attempts || []);
    } catch (err: any) {
      setIpError(err.message);
    } finally {
      setIpLoading(false);
    }
  };

  const handleResetUserAttempts = async (userId: string) => {
    try {
      const res = await fetch(`/api/users/${userId}/unblock`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchUsers();
        await refreshData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteUser = async (userId: string, username: string) => {
    const confirmMsg = language === 'UA'
      ? `Ви впевнені, що бажаєте видалити користувача "${username}"?`
      : language === 'RU'
      ? `Вы уверены, что хотите удалить пользователя "${username}"?`
      : `Are you sure you want to delete user "${username}"?`;

    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await fetch(`/api/users/${userId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchUsers();
        await refreshData();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(translateApiError(errData, t) || t.deleteUserError);
      }
    } catch (err: any) {
      alert(translateApiError(err, t) || t.deleteUserError);
    }
  };

  const handleRevokeSession = async (userId: string, tokenPrefix: string) => {
    setRevokingToken(tokenPrefix);
    try {
      const res = await fetch(`/api/users/${userId}/sessions/${tokenPrefix}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchUsers();
        setSelectedUserForSessions((prev) => {
          if (!prev || (prev.id !== userId && prev.username !== userId)) return prev;
          const updatedSessions = (prev.sessions || []).filter((s) => s.tokenPrefix !== tokenPrefix);
          return {
            ...prev,
            isOnline: updatedSessions.length > 0,
            activeSessionsCount: updatedSessions.length,
            sessions: updatedSessions
          };
        });
      }
    } catch (err) {
      console.error('Failed to revoke session', err);
    } finally {
      setRevokingToken(null);
    }
  };

  const handleRevokeAllSessions = async (userId: string) => {
    try {
      const res = await fetch(`/api/users/${userId}/sessions`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchUsers();
        setSelectedUserForSessions((prev) => {
          if (!prev || (prev.id !== userId && prev.username !== userId)) return prev;
          return {
            ...prev,
            isOnline: false,
            activeSessionsCount: 0,
            sessions: []
          };
        });
      }
    } catch (err) {
      console.error('Failed to revoke all sessions', err);
    }
  };

  // Group helpers
  const toggleGroupExpand = (id: string) => {
    setExpandedGroups(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const handleDeleteGroup = async (groupId: string, groupName: string) => {
    const confirmMsg = language === 'UA'
      ? `Ви впевнені, що бажаєте видалити групу "${groupName}"?`
      : language === 'RU'
      ? `Вы уверены, что хотите удалить группу "${groupName}"?`
      : `Are you sure you want to delete group "${groupName}"?`;

    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await fetch(`/api/groups/${groupId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchUsers();
        await refreshData();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(translateApiError(errData, t) || t.groupDeleteError);
      }
    } catch (err: any) {
      alert(translateApiError(err, t) || t.groupDeleteError);
    }
  };

  // IP management actions
  const handleAddWhitelist = async (e: React.FormEvent) => {
    e.preventDefault();
    setIpError('');
    setIpSuccess('');
    setIpFieldErrors({});
    const cleanWhite = whiteIp.trim();
    if (!cleanWhite) {
      setIpFieldErrors({ whiteIp: true });
      setIpError(t.errInvalidIp);
      return;
    }
    if (!isValidIpClient(cleanWhite)) {
      setIpFieldErrors({ whiteIp: true });
      setIpError(t.errInvalidIp);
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
        if (errData?.code === 'ERR_INVALID_IP') {
          setIpFieldErrors({ whiteIp: true });
        }
        setIpError(translateApiError(errData, t));
        return;
      }
      setWhiteIp('');
      setWhiteComment('');
      setIpSuccess(t.ipAddedWhitelistSuccess);
      fetchIpData();
    } catch (err: any) {
      setIpError(translateApiError(err, t));
    }
  };

  const handleDeleteWhitelist = async (ip: string) => {
    setIpError('');
    setIpSuccess('');
    try {
      const res = await fetch(`/api/ip-management/whitelist/${encodeURIComponent(ip)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setIpError(translateApiError(errData, t));
        return;
      }
      fetchIpData();
    } catch (err: any) {
      setIpError(translateApiError(err, t));
    }
  };

  const handleAddBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setIpError('');
    setIpSuccess('');
    setIpFieldErrors({});
    const cleanBlock = blockIp.trim();
    if (!cleanBlock || !isValidIpClient(cleanBlock)) {
      setIpFieldErrors({ blockIp: true });
      setIpError(t.errInvalidIp);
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
          durationMinutes: blockType === 'tmp' ? parseInt(blockDuration, 10) : undefined,
          reason: blockReason.trim()
        })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (errData?.code === 'ERR_INVALID_IP' || errData?.code === 'ERR_IP_CANNOT_BLOCK_WHITELISTED') {
          setIpFieldErrors({ blockIp: true });
        }
        setIpError(translateApiError(errData, t));
        return;
      }
      setBlockIp('');
      setBlockReason('');
      setIpSuccess(t.ipAddedBlacklistSuccess);
      fetchIpData();
    } catch (err: any) {
      setIpError(translateApiError(err, t));
    }
  };

  const handleDeleteBlacklist = async (ip: string) => {
    setIpError('');
    setIpSuccess('');
    try {
      const res = await fetch(`/api/ip-management/blacklist/${encodeURIComponent(ip)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setIpError(translateApiError(errData, t));
        return;
      }
      fetchIpData();
    } catch (err: any) {
      setIpError(translateApiError(err, t));
    }
  };

  const handleResetIpAttempts = async (ip: string) => {
    setIpError('');
    setIpSuccess('');
    try {
      const res = await fetch(`/api/ip-management/attempts/${encodeURIComponent(ip)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setIpError(translateApiError(errData, t));
        return;
      }
      setIpSuccess(t.ipAttemptsResetSuccess);
      fetchIpData();
    } catch (err: any) {
      setIpError(translateApiError(err, t));
    }
  };

  if (!isOpen) return null;

  // Filtered & hierarchically sorted users (isRoot first -> role tier -> alphabetical username)
  const filteredUsers = userList
    .filter(u => {
      const q = userSearchQuery.toLowerCase();
      return u.username.toLowerCase().includes(q) || (u.name && u.name.toLowerCase().includes(q)) || u.role.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (Boolean(a.isRoot) !== Boolean(b.isRoot)) {
        return a.isRoot ? -1 : 1;
      }
      const rankA = USER_ROLE_TIER_ORDER[a.role] ?? 99;
      const rankB = USER_ROLE_TIER_ORDER[b.role] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return (a.username || '').localeCompare(b.username || '', undefined, { sensitivity: 'base' });
    });

  const userTierCounts = filteredUsers.reduce<Record<string, number>>((acc, u) => {
    const tierKey = u.isRoot ? 'SUPER_ADMIN' : (u.role || 'NO_ACCESS');
    acc[tierKey] = (acc[tierKey] || 0) + 1;
    return acc;
  }, {});

  const renderGroupTree = (grp: Group, depth = 0) => {
    const isExpanded = expandedGroups[grp.id] ?? true;
    const childGroups = groups.filter(g => g.parentId === grp.id);
    const isMatching = !groupSearchQuery || grp.name.toLowerCase().includes(groupSearchQuery.toLowerCase());

    return (
      <div key={grp.id} className="space-y-1.5">
        <div
          onDoubleClick={() => {
            if (canManageGroups()) {
              setGroupToEdit(grp);
              setIsGroupModalOpen(true);
            }
          }}
          className={`p-3 bg-white dark:bg-slate-900/80 border rounded-xl text-xs space-y-1.5 hover:border-indigo-400 dark:hover:border-indigo-500/50 transition-all shadow-xs ${
            isMatching ? 'border-slate-200 dark:border-slate-800' : 'opacity-40 border-slate-200/50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100 min-w-0">
              {childGroups.length > 0 ? (
                <button
                  type="button"
                  onClick={() => toggleGroupExpand(grp.id)}
                  className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              ) : (
                <div className="w-4.5" />
              )}
              <Folder className="w-4 h-4 text-indigo-500 shrink-0" />
              <span className="truncate">{grp.name}</span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {grp.role && (
                <span className="px-2 py-0.5 text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-md border border-indigo-500/20">
                  {grp.role}
                </span>
              )}

              {canManageGroups() && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setGroupToEdit({
                        id: '',
                        name: '',
                        parentId: grp.id,
                        description: '',
                        role: 'GROUP_VIEWER',
                        categoryPermissions: {},
                        createdAt: new Date().toISOString()
                      });
                      setIsGroupModalOpen(true);
                    }}
                    className="p-1 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title={t.addChildGroup || "Додати підгрупу"}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGroupToEdit(grp);
                      setIsGroupModalOpen(true);
                    }}
                    className="p-1 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title={t.edit || "Редагувати"}
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </button>
                  {grp.id !== 'grp_root' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteGroup(grp.id, grp.name)}
                      className="p-1 text-slate-400 hover:text-rose-500 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title={t.delete || "Видалити"}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {grp.description && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 pl-6">
              {grp.description}
            </div>
          )}

          {grp.categoryPermissions && Object.keys(grp.categoryPermissions).length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5 pl-6">
              {Object.entries(grp.categoryPermissions).map(([catId, access]) => {
                const catName = mapCategories.find(c => c.id === catId)?.name || catId;
                return (
                  <span
                    key={catId}
                    className={`px-1.5 py-0.5 text-[10px] rounded font-medium border ${
                      access === 'RW'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                        : access === 'RO'
                        ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20'
                        : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                    }`}
                  >
                    {catName}: {access}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {isExpanded && childGroups.length > 0 && (
          <div className="ml-4 pl-3 border-l-2 border-slate-200 dark:border-slate-800 space-y-1.5">
            {childGroups.map(child => renderGroupTree(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const rootGroups = groups.filter(g => !g.parentId || !groups.some(p => p.id === g.parentId));

  const modalContent = (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-xs p-2 sm:p-4 select-text">
      <div className="w-full max-w-5xl max-h-[92dvh] h-[92dvh] sm:h-[86dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 my-auto shrink-0 transition-all animate-in fade-in zoom-in-95 duration-200 select-text">
        
        {/* Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 rounded-xl shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 truncate">
                {language === 'UA' 
                  ? "Керування доступом та користувачами" 
                  : language === 'RU' 
                  ? "Управление доступом и пользователями" 
                  : "Access & User Management"}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {language === 'UA'
                  ? "Єдине вікно для адміністрування користувачів, дерева груп та безпеки IP-адрес"
                  : language === 'RU'
                  ? "Единое окно для администрирования пользователей, дерева групп и безопасности IP-адресов"
                  : "Unified administration of user accounts, hierarchical group tree, and IP security"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top-Level Tabs Bar */}
        <div className="shrink-0 flex items-center gap-2 px-3 sm:px-6 pt-2.5 sm:pt-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto whitespace-nowrap">
          <button
            type="button"
            onClick={() => {
              setActiveTab('users');
              fetchUsers();
            }}
            className={`shrink-0 flex items-center gap-1.5 sm:gap-2 pb-2.5 sm:pb-3 px-2 text-xs font-bold uppercase tracking-wider border-b-2 transition-all cursor-pointer ${
              activeTab === 'users'
                ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>{t.usersTabLabel}</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {userList.length}
            </span>
          </button>

          {canManageGroups() && (
            <button
              type="button"
              onClick={() => setActiveTab('groups')}
              className={`shrink-0 flex items-center gap-1.5 sm:gap-2 pb-2.5 sm:pb-3 px-2 text-xs font-bold uppercase tracking-wider border-b-2 transition-all cursor-pointer ${
                activeTab === 'groups'
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
              }`}
            >
              <Folder className="w-4 h-4" />
              <span>{t.groupsTabLabel}</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {groups.length}
              </span>
            </button>
          )}

          {canManageGroups() && (
            <button
              type="button"
              onClick={() => setActiveTab('ip')}
              className={`shrink-0 flex items-center gap-1.5 sm:gap-2 pb-2.5 sm:pb-3 px-2 text-xs font-bold uppercase tracking-wider border-b-2 transition-all cursor-pointer ${
                activeTab === 'ip'
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400'
              }`}
            >
              <Shield className="w-4 h-4" />
              <span>{t.ipAddressesTabLabel}</span>
              {(blacklist.length > 0 || attempts.length > 0) && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold">
                  {blacklist.length + attempts.length}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6">
          
          {/* TAB 1: USERS */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              {/* Actions Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-sm">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    placeholder={t.searchUsersPlaceholder}
                    className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg pl-8.5 pr-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 font-medium"
                  />
                </div>

                {canManageUsers() && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserToEdit(null);
                      setIsUserModalOpen(true);
                    }}
                    className="flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-indigo-500/20 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t.createUserBtn}</span>
                  </button>
                )}
              </div>

              {/* Users Table */}
              <div className="w-full border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto shadow-2xs">
                <table className="w-full min-w-[640px] text-left text-xs text-slate-600 dark:text-slate-400">
                  <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{language === 'UA' ? "Користувач" : language === 'RU' ? "Пользователь" : "User"}</th>
                      <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{language === 'UA' ? "Онлайн / Сесії" : language === 'RU' ? "Онлайн / Сессии" : "Online / Sessions"}</th>
                      <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.role || "Роль"}</th>
                      <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{language === 'UA' ? "Статус / Спроби" : language === 'RU' ? "Статус / Попытки" : "Status / Attempts"}</th>
                      <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-right whitespace-nowrap">{t.actions || "Дії"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="text-center py-10 text-slate-400 text-xs">
                          {language === 'UA' ? "Користувачів не знайдено" : "No users found"}
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u, idx) => {
                        const maxAttempts = globalSettings?.userMaxFailedAttempts || 5;
                        const isNoLockout = !!u.disableAccountLockout;
                        const failedAttempts = (u as any).failedLoginAttempts || 0;
                        const hasAttempts = failedAttempts > 0;
                        const isLockedOut = !isNoLockout && !!((u as any).isLockedOut || (u.lockoutUntil && new Date(u.lockoutUntil).getTime() > Date.now()));
                        const lockoutRemainingMin = (u as any).lockoutRemainingMin || (u.lockoutUntil ? Math.max(1, Math.ceil((new Date(u.lockoutUntil).getTime() - Date.now()) / 60000)) : 0);
                        const isPermanentBlocked = !!u.isBlocked;
                        const isBlockedOrLocked = isPermanentBlocked || isLockedOut;

                        const tierKey = u.isRoot ? 'SUPER_ADMIN' : (u.role || 'NO_ACCESS');
                        const prevTierKey = idx > 0
                          ? (filteredUsers[idx - 1].isRoot ? 'SUPER_ADMIN' : (filteredUsers[idx - 1].role || 'NO_ACCESS'))
                          : null;
                        const showTierDivider = tierKey !== prevTierKey;
                        const tierStyle = ROLE_TIER_STYLES[tierKey as UserRole] || ROLE_TIER_STYLES.NO_ACCESS;
                        const rowStyle = u.isRoot ? ROLE_TIER_STYLES.ROOT : tierStyle;

                        const directGroupIds = getUserDirectGroupIds(u);
                        const directGroups = directGroupIds
                          .map(gid => groups.find(g => g.id === gid))
                          .filter((g): g is Group => Boolean(g));
                        const effectiveGroups = getUserEffectiveGroups(u, groups);
                        const inheritedCount = Math.max(0, effectiveGroups.length - directGroups.length);

                        return (
                          <React.Fragment key={u.id}>
                            {showTierDivider && (
                              <tr className="bg-slate-100/80 dark:bg-slate-950/60 border-y border-slate-200 dark:border-slate-800">
                                <td colSpan={5} className={`px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider ${tierStyle.headerText}`}>
                                  {tierStyle.label} • {userTierCounts[tierKey] || 0}
                                </td>
                              </tr>
                            )}
                            <tr className={`hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors ${rowStyle.accentBorder}`}>
                              <td className="px-4 py-3">
                                <div className="flex items-start gap-2.5">
                                  <div className="w-8 h-8 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-xs uppercase shrink-0 mt-0.5">
                                    {u.username.slice(0, 2)}
                                  </div>
                                  <div className="min-w-0 space-y-1">
                                    <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                                      <span>{u.username}</span>
                                      {u.isRoot && (
                                        <span className="text-[9px] bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1.5 py-0.2 rounded font-bold uppercase">
                                          ROOT
                                        </span>
                                      )}
                                      {u.id === currentUser?.id && (
                                        <span className="text-[9px] bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-1.5 py-0.2 rounded font-semibold">
                                          {language === 'UA' ? "Ви" : language === 'RU' ? "Вы" : "You"}
                                        </span>
                                      )}
                                    </div>
                                    {u.name && <div className="text-[11px] text-slate-400">{u.name}</div>}
                                    {(directGroups.length > 0 || inheritedCount > 0) && (
                                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                        {directGroups.map((grp) => (
                                          <span
                                            key={grp.id}
                                            className="inline-flex items-center px-1.5 py-0.2 rounded-md text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                                          >
                                            {grp.name}
                                          </span>
                                        ))}
                                        {inheritedCount > 0 && (
                                          <span className="inline-flex items-center px-1.5 py-0.2 rounded-md text-[10px] font-medium bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                                            +{inheritedCount} {language === 'UA' ? 'успад.' : language === 'RU' ? 'унасл.' : 'inherited'}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>

                              <td className="px-4 py-3">
                                {u.isOnline || (u.activeSessionsCount && u.activeSessionsCount > 0) ? (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedUserForSessions(u)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 transition-all shadow-xs cursor-pointer select-none"
                                    title={language === 'UA' ? "Переглянути активні сесії" : language === 'RU' ? "Просмотр активных сессий" : "View active sessions"}
                                  >
                                    <span className="relative flex h-2 w-2">
                                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                                    </span>
                                    <span>Online ({u.activeSessionsCount || (u.sessions?.length) || 1})</span>
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700 select-none">
                                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400"></span>
                                    <span>Offline</span>
                                  </span>
                                )}
                              </td>

                              <td className="px-4 py-3">
                                <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${rowStyle.badge}`}>
                                  {u.role}
                                </span>
                              </td>

                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-2">
                                {isLockedOut ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 dark:text-rose-400 bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 rounded-full animate-pulse" title={`Locked until: ${u.lockoutUntil ? new Date(u.lockoutUntil).toLocaleTimeString() : ''}`}>
                                    <Ban className="w-3 h-3 text-rose-500" />
                                    <span>
                                      {language === 'UA' 
                                        ? `Заблоковано (${lockoutRemainingMin} хв)` 
                                        : language === 'RU' 
                                        ? `Заблокирован (${lockoutRemainingMin} мин)` 
                                        : `Locked Out (${lockoutRemainingMin}m)`}
                                    </span>
                                  </span>
                                ) : isPermanentBlocked ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 dark:text-rose-400 bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 rounded-full">
                                    <Ban className="w-3 h-3 text-rose-500" />
                                    <span>{language === 'UA' ? "Заблоковано" : language === 'RU' ? "Заблокирован" : "Blocked"}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                                    <CheckCircle className="w-3 h-3" />
                                    <span>{language === 'UA' ? "Активний" : language === 'RU' ? "Активен" : "Active"}</span>
                                  </span>
                                )}

                                {isNoLockout && (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 px-1.5 py-0.2 rounded" title={language === 'UA' ? "Блокування акаунту за помилки пароля відключено" : "Account lockout disabled for this user"}>
                                    No Lockout
                                  </span>
                                )}

                                {(hasAttempts || isLockedOut) && (
                                  <div className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                    isLockedOut || failedAttempts >= maxAttempts
                                      ? 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/30'
                                      : 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30'
                                  }`}>
                                    <span>{failedAttempts}/{isNoLockout ? '∞' : maxAttempts} {language === 'UA' ? "спроб" : language === 'RU' ? "попыток" : "attempts"}</span>
                                    <button
                                      type="button"
                                      onClick={() => handleResetUserAttempts(u.id)}
                                      className="hover:bg-rose-500/20 rounded p-0.5 ml-1 text-slate-700 dark:text-slate-200 cursor-pointer"
                                      title={language === 'UA' ? "Розблокувати / Скинути спроби" : "Reset attempts / unblock"}
                                    >
                                      ✕
                                    </button>
                                  </div>
                                )}
                              </div>
                            </td>

                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                {isBlockedOrLocked || hasAttempts ? (
                                  <button
                                    type="button"
                                    onClick={() => handleResetUserAttempts(u.id)}
                                    className="p-1.5 text-amber-500 hover:text-emerald-500 dark:hover:text-emerald-400 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors cursor-pointer"
                                    title={language === 'UA' ? "Розблокувати користувача та скинути спроби" : "Unblock user & reset attempts"}
                                  >
                                    <Unlock className="w-4 h-4" />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUserToEdit(u);
                                    setIsUserModalOpen(true);
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                  title={t.edit || "Редагувати"}
                                >
                                  <Edit className="w-4 h-4" />
                                </button>
                                {u.id !== currentUser?.id && !u.isRoot && (
                                  (() => {
                                    const isTargetSuperAdmin = u.role === 'SUPER_ADMIN' || u.isRoot === true;
                                    if (isTargetSuperAdmin) {
                                      const canDeleteSuperAdmin =
                                        currentUser?.role === 'SUPER_ADMIN' &&
                                        (currentUser?.isRoot === true ||
                                          (currentUser?.canManageSuperAdmins === true && !u.canManageSuperAdmins));
                                      if (!canDeleteSuperAdmin) {
                                        return null;
                                      }
                                    } else {
                                      const isGroupManager = !canManageGroups();
                                      const isAdminCreatedOrElevated =
                                        u.role === 'ADMIN' ||
                                        u.role === 'MAPS_ADMIN' ||
                                        u.role === 'MAPS_OPERATOR' ||
                                        u.createdByRole === 'ADMIN' ||
                                        u.createdByRole === 'SUPER_ADMIN';
                                      const managedIds = isGroupManager ? (getManagedGroupIds(currentUser, groups) || []) : null;
                                      const uGroups = u.groupIds || (u.groupId ? [u.groupId] : []);
                                      const outsideManagedScope = managedIds !== null && (
                                        uGroups.length === 0
                                          ? u.createdBy !== currentUser?.username
                                          : uGroups.some(gid => !managedIds.includes(gid))
                                      );
                                      if (isGroupManager && (isAdminCreatedOrElevated || outsideManagedScope)) {
                                        return null;
                                      }
                                    }
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteUser(u.id, u.username)}
                                        className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                        title={t.delete}
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    );
                                  })()
                                )}
                              </div>
                            </td>
                          </tr>
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: GROUPS (Hierarchical Tree) */}
          {activeTab === 'groups' && (
            <div className="space-y-4">
              {/* Groups Action Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-sm">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={groupSearchQuery}
                    onChange={(e) => setGroupSearchQuery(e.target.value)}
                    placeholder={language === 'UA' ? "Пошук груп..." : language === 'RU' ? "Поиск групп..." : "Search groups..."}
                    className="w-full bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg pl-8.5 pr-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 font-medium"
                  />
                </div>

                {canManageGroups() && (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupToEdit({
                        id: '',
                        name: '',
                        parentId: undefined,
                        description: '',
                        role: 'GROUP_VIEWER',
                        categoryPermissions: {},
                        createdAt: new Date().toISOString()
                      });
                      setIsGroupModalOpen(true);
                    }}
                    className="flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-indigo-500/20 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{language === 'UA' ? "Створити кореневу групу" : language === 'RU' ? "Создать корневую группу" : "Add Root Group"}</span>
                  </button>
                )}
              </div>

              {/* Group Hierarchy Tree */}
              <div className="space-y-2">
                {rootGroups.map(grp => renderGroupTree(grp, 0))}
              </div>
            </div>
          )}

          {/* TAB 3: IP MANAGEMENT */}
          {activeTab === 'ip' && (
            <div className="space-y-4">
              {/* IP Sub-tabs */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto whitespace-nowrap min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveIpSubTab('whitelist')}
                    className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      activeIpSubTab === 'whitelist'
                        ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{language === 'UA' ? "Білий список (Whitelist)" : language === 'RU' ? "Белый список" : "Whitelist"} ({whitelist.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveIpSubTab('blacklist')}
                    className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      activeIpSubTab === 'blacklist'
                        ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>{language === 'UA' ? "Чорний список (Blacklist)" : language === 'RU' ? "Черный список" : "Blacklist"} ({blacklist.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveIpSubTab('attempts')}
                    className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      activeIpSubTab === 'attempts'
                        ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{language === 'UA' ? "Спроби входу" : language === 'RU' ? "Попытки входа" : "Failed Attempts"} ({attempts.length})</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={fetchIpData}
                  className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title={t.refresh || (language === 'UA' ? "Оновити" : language === 'RU' ? "Обновить" : "Refresh")}
                >
                  <RefreshCw className={`w-4 h-4 ${ipLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {ipSuccess && (
                <div className="flex items-center gap-2 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle className="w-4 h-4 shrink-0 text-emerald-500" />
                  <span>{ipSuccess}</span>
                </div>
              )}

              {ipError && (
                <div className="flex items-center gap-2 p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
                  <span>{ipError}</span>
                </div>
              )}

              {/* Sub-tab 1: Whitelist */}
              {activeIpSubTab === 'whitelist' && (
                <div className="space-y-4">
                  {/* Add Whitelist Form */}
                  <form onSubmit={handleAddWhitelist} noValidate className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-2.5 sm:gap-3 bg-slate-50 dark:bg-slate-950/40 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div className="w-full sm:flex-1 sm:min-w-[180px]">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                        {t.ipAddress}
                      </label>
                      <input
                        type="text"
                        value={whiteIp}
                        onChange={(e) => {
                          setWhiteIp(e.target.value);
                          setIpFieldErrors((prev) => ({ ...prev, whiteIp: false }));
                        }}
                        placeholder="e.g. 192.168.1.50"
                        className={`w-full bg-white dark:bg-slate-900 border rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono ${ipFieldErrors.whiteIp ? ERROR_INPUT_CLASSES : 'border-slate-300 dark:border-slate-700'}`}
                      />
                    </div>

                    <div className="w-full sm:flex-1 sm:min-w-[200px]">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                        {t.comment || (language === 'UA' ? "Коментар" : language === 'RU' ? "Комментарий" : "Comment")}
                      </label>
                      <input
                        type="text"
                        value={whiteComment}
                        onChange={(e) => setWhiteComment(e.target.value)}
                        placeholder={t.commentPlaceholder || (language === 'UA' ? "Опис або примітка..." : language === 'RU' ? "Описание или примечание..." : "Description or note...")}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={!whiteIp.trim()}
                      className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-emerald-500/20 cursor-pointer"
                    >
                      {t.addToWhitelist || (language === 'UA' ? "+ Додати в білий список" : language === 'RU' ? "+ Добавить в белый список" : "+ Add to Whitelist")}
                    </button>
                  </form>

                  {/* Whitelist Table */}
                  <div className="w-full border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto shadow-2xs">
                    <table className="w-full min-w-[540px] text-left text-xs text-slate-600 dark:text-slate-400">
                      <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.ipAddress || "IP"}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.commentCol || (language === 'UA' ? "Коментар" : language === 'RU' ? "Комментарий" : "Comment")}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.addedByCol || (language === 'UA' ? "Додав" : language === 'RU' ? "Добавил" : "Added By")}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-right whitespace-nowrap">{t.actionsCol || (language === 'UA' ? "Дії" : language === 'RU' ? "Действия" : "Actions")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {whitelist.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="text-center py-8 text-slate-400 text-xs">
                              {t.whitelistEmpty || (language === 'UA' ? "Білий список порожній" : language === 'RU' ? "Белый список пуст" : "Whitelist is empty")}
                            </td>
                          </tr>
                        ) : (
                          whitelist.map(entry => (
                            <tr key={entry.ip} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                              <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                                {entry.ip}
                              </td>
                              <td className="px-4 py-3">{entry.comment || '—'}</td>
                              <td className="px-4 py-3 text-slate-400">{entry.addedBy || 'admin'}</td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteWhitelist(entry.ip)}
                                  className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg transition-colors cursor-pointer"
                                  title={language === 'UA' ? "Видалити" : language === 'RU' ? "Удалить" : "Delete"}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Sub-tab 2: Blacklist */}
              {activeIpSubTab === 'blacklist' && (
                <div className="space-y-4">
                  {/* Add Blacklist Form */}
                  <form onSubmit={handleAddBlacklist} noValidate className="space-y-3 bg-slate-50 dark:bg-slate-950/40 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                          {t.ipAddressToBlock || (language === 'UA' ? "IP адреса для блокування" : language === 'RU' ? "IP адрес для блокировки" : "IP Address to Block")}
                        </label>
                        <input
                          type="text"
                          value={blockIp}
                          onChange={(e) => {
                            setBlockIp(e.target.value);
                            setIpFieldErrors((prev) => ({ ...prev, blockIp: false }));
                          }}
                          placeholder="e.g. 203.0.113.42"
                          className={`w-full bg-white dark:bg-slate-900 border rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono ${ipFieldErrors.blockIp ? ERROR_INPUT_CLASSES : 'border-slate-300 dark:border-slate-700'}`}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                          {t.blockType || (language === 'UA' ? "Тип блокування" : language === 'RU' ? "Тип блокировки" : "Block Type")}
                        </label>
                        <select
                          value={blockType}
                          onChange={(e) => setBlockType(e.target.value as any)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          <option value="tmp">{t.blockTypeTemp || (language === 'UA' ? "Тимчасове" : language === 'RU' ? "Временное" : "Temporary")}</option>
                          <option value="permanent">{t.blockTypePermanent || (language === 'UA' ? "Постійне" : language === 'RU' ? "Постоянное" : "Permanent")}</option>
                        </select>
                      </div>

                      {blockType === 'tmp' && (
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                            {t.blockDurationMinutes || (language === 'UA' ? "Тривалість (хв)" : language === 'RU' ? "Длительность (мин)" : "Duration (min)")}
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={blockDuration}
                            onChange={(e) => setBlockDuration(e.target.value)}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
                      <input
                        type="text"
                        value={blockReason}
                        onChange={(e) => setBlockReason(e.target.value)}
                        placeholder={t.blockReasonOptional || (language === 'UA' ? "Причина блокування (опціонально)..." : language === 'RU' ? "Причина блокировки (опционально)..." : "Block reason (optional)...")}
                        className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={!blockIp.trim()}
                        className="px-4 py-1.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-rose-500/20 cursor-pointer shrink-0"
                      >
                        {t.blockIpButton || (language === 'UA' ? "Заблокувати IP" : language === 'RU' ? "Заблокировать IP" : "Block IP")}
                      </button>
                    </div>
                  </form>

                  {/* Blacklist Table */}
                  <div className="w-full border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto shadow-2xs">
                    <table className="w-full min-w-[540px] text-left text-xs text-slate-600 dark:text-slate-400">
                      <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.ipAddress || "IP"}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.ipFilterReason || (language === 'UA' ? "Причина" : language === 'RU' ? "Причина" : "Reason")}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{language === 'UA' ? "Діє до" : language === 'RU' ? "Действует до" : "Expires At"}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-right whitespace-nowrap">{t.actionsCol || (language === 'UA' ? "Дії" : language === 'RU' ? "Действия" : "Actions")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {blacklist.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="text-center py-8 text-slate-400 text-xs">
                              {t.blacklistEmpty || (language === 'UA' ? "Чорний список порожній" : language === 'RU' ? "Черный список пуст" : "Blacklist is empty")}
                            </td>
                          </tr>
                        ) : (
                          blacklist.map(entry => (
                            <tr key={entry.ip} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                              <td className="px-4 py-3 font-mono font-bold text-rose-600 dark:text-rose-400">
                                {entry.ip}
                              </td>
                              <td className="px-4 py-3">{translateBlockReason(entry.reason, language)}</td>
                              <td className="px-4 py-3">
                                {entry.expiresAt ? (
                                  <span className="text-amber-600 font-mono text-[11px]">
                                    {new Date(entry.expiresAt).toLocaleTimeString()}
                                  </span>
                                ) : (
                                  <span className="text-rose-600 font-bold text-[10px] uppercase">
                                    {t.permanentBadge || (language === 'UA' ? "Постійно" : language === 'RU' ? "Постоянно" : "Permanent")}
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBlacklist(entry.ip)}
                                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  {t.unblockButton || (language === 'UA' ? "Розблокувати" : language === 'RU' ? "Разблокировать" : "Unblock")}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Sub-tab 3: Failed Attempts */}
              {activeIpSubTab === 'attempts' && (
                <div className="space-y-4">
                  <div className="w-full border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto shadow-2xs">
                    <table className="w-full min-w-[540px] text-left text-xs text-slate-600 dark:text-slate-400">
                      <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.ipAddress || "IP"}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.attemptsCount || (language === 'UA' ? "Кількість спроб" : language === 'RU' ? "Количество попыток" : "Attempt Count")}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">{t.attemptedUsernames || (language === 'UA' ? "Спроби під логінами" : language === 'RU' ? "Попытки под логинами" : "Tried Usernames")}</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-right whitespace-nowrap">{t.actionsCol || (language === 'UA' ? "Дії" : language === 'RU' ? "Действия" : "Actions")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {attempts.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="text-center py-8 text-slate-400 text-xs">
                              {t.failedAttemptsEmpty || (language === 'UA' ? "Немає активних лічильників невдалих спроб входу" : language === 'RU' ? "Нет активных счетчиков неудачных попыток входа" : "No active failed login attempt counters")}
                            </td>
                          </tr>
                        ) : (
                          attempts.map(entry => (
                            <tr key={entry.ip} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                              <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                                {entry.ip}
                              </td>
                              <td className="px-4 py-3">
                                <span className="px-2 py-0.5 rounded font-bold text-[10px] bg-amber-500/15 text-amber-600 border border-amber-500/30">
                                  {entry.count} / {globalSettings?.ipMaxFailedAttempts || 5}
                                </span>
                              </td>
                              <td className="px-4 py-3 font-mono text-[11px]">
                                {entry.usernames?.join(', ') || '—'}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleResetIpAttempts(entry.ip)}
                                  className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 rounded text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  {t.resetCounterButton || (language === 'UA' ? "Скинути лічильник" : language === 'RU' ? "Сбросить счетчик" : "Reset Counter")}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <span className="text-xs text-slate-400 truncate min-w-0">
            {t.authSystemFooter || (language === 'UA' ? "Система авторизації" : language === 'RU' ? "Система авторизации" : "Auth System")}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {t.close || (language === 'UA' ? "Закрити" : language === 'RU' ? "Закрыть" : "Close")}
          </button>
        </div>

      </div>

      {/* Sub-modals */}
      <UserModal
        isOpen={isUserModalOpen}
        onClose={() => setIsUserModalOpen(false)}
        userToEdit={userToEdit}
        onSaved={() => {
          fetchUsers();
          refreshData();
        }}
      />

      <GroupModal
        isOpen={isGroupModalOpen}
        onClose={() => setIsGroupModalOpen(false)}
        groupToEdit={groupToEdit}
        onSaved={async () => {
          fetchUsers();
          await refreshData();
        }}
      />

      {/* Active Sessions Modal */}
      {selectedUserForSessions && (
        <div className="fixed inset-0 z-[500] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/80 backdrop-blur-xs p-2 sm:p-4 select-text">
          <div className="w-full max-w-lg max-h-[90dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-100 select-text">
            <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {language === 'UA' ? "Активні сесії користувача" : language === 'RU' ? "Активные сессии пользователя" : "Active User Sessions"}
                  </h3>
                  <div className="text-[11px] text-slate-500 font-mono truncate">
                    {selectedUserForSessions.name} (@{selectedUserForSessions.username})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserForSessions(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 p-3.5 sm:p-5 space-y-3 overflow-y-auto overscroll-contain">
              {(!selectedUserForSessions.sessions || selectedUserForSessions.sessions.length === 0) ? (
                <div className="py-8 text-center text-xs text-slate-400 italic">
                  {language === 'UA' ? "Немає активних сесій" : language === 'RU' ? "Нет активных сессий" : "No active sessions found"}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs text-slate-500 pb-1">
                    <span>
                      {language === 'UA' ? `Всього сесій: ${selectedUserForSessions.sessions.length}` : `Total sessions: ${selectedUserForSessions.sessions.length}`}
                    </span>
                    {selectedUserForSessions.sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRevokeAllSessions(selectedUserForSessions.id)}
                        className="text-[11px] text-rose-500 hover:text-rose-600 font-semibold underline cursor-pointer"
                      >
                        {language === 'UA' ? "Завершити всі сесії" : language === 'RU' ? "Завершить все сессии" : "Terminate all sessions"}
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {selectedUserForSessions.sessions.map((sess) => (
                      <div
                        key={sess.tokenPrefix}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 flex items-start justify-between gap-3 shadow-2xs"
                      >
                        <div className="space-y-1 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                              {sess.ip}
                            </span>
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                              {sess.tokenPrefix}...
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500 flex items-center gap-1 font-mono">
                            <Clock className="w-3 h-3 opacity-60" />
                            <span>{new Date(sess.loginAt).toLocaleString(language === 'UA' ? 'uk-UA' : 'en-US')}</span>
                          </div>
                          {sess.userAgent && (
                            <div className="text-[10px] text-slate-400 truncate max-w-[280px]" title={sess.userAgent}>
                              {sess.userAgent}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRevokeSession(selectedUserForSessions.id, sess.tokenPrefix)}
                          disabled={revokingToken === sess.tokenPrefix}
                          className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50 rounded-lg transition-colors cursor-pointer"
                          title={language === 'UA' ? "Завершити цю сесію" : "Terminate this session"}
                        >
                          <LogOut className="w-3 h-3" />
                          <span>{language === 'UA' ? "Завершити" : language === 'RU' ? "Завершить" : "Terminate"}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedUserForSessions(null)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t.close || "Close"}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : null;
};
