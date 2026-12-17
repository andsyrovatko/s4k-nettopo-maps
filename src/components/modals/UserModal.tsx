import React, { useState, useEffect, useRef, useMemo } from 'react';
import { User, UserRole, Group, Language, LANGUAGE_LABELS, ThemeMode } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, isValidUsernameClient, mapApiErrorToFieldErrors, scrollModalToError } from '../../utils/formValidation';
import { getEffectiveCategoryAccessSummaryForGroups, getManagedGroupIds } from '../../utils/rbac';
import { X, UserPlus, Lock, Eye, EyeOff, Trash2, Ban, ShieldAlert, ShieldCheck, ShieldOff, Layers } from 'lucide-react';

interface UserModalProps {
  isOpen: boolean;
  onClose: () => void;
  userToEdit?: User | null;
  onSaved: () => void;
}

interface GroupTreeItem {
  group: Group;
  level: number;
}

export const UserModal: React.FC<UserModalProps> = ({ isOpen, onClose, userToEdit, onSaved }) => {
  const { language, enabledLanguages, defaultLanguage, token, groups, mapCategories, user: currentUser } = useAuth();
  const t = getTranslation(language) as any;

  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [userLang, setUserLang] = useState<Language>(defaultLanguage);
  const [userTheme, setUserTheme] = useState<ThemeMode>('dark');
  const [passwordChangeForbidden, setPasswordChangeForbidden] = useState(false);
  const [canManageSuperAdmins, setCanManageSuperAdmins] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [disableAccountLockout, setDisableAccountLockout] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sessionLifetime, setSessionLifetime] = useState('');
  const [isSessionLifetimeEnabled, setIsSessionLifetimeEnabled] = useState(false);
  const [unblocking, setUnblocking] = useState(false);

  const modalBodyRef = useRef<HTMLFormElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const usernameInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const sessionLifetimeInputRef = useRef<HTMLInputElement>(null);

  const ROLE_PRIORITY: Record<UserRole, number> = {
    SUPER_ADMIN: 6,
    ADMIN: 5,
    MAPS_ADMIN: 4,
    MAPS_OPERATOR: 3,
    GROUP_MANAGER: 2,
    GROUP_VIEWER: 1,
    NO_ACCESS: 0
  };

  const currentUserRole = currentUser?.role || 'NO_ACCESS';
  const currentUserPriority = ROLE_PRIORITY[currentUserRole] !== undefined ? ROLE_PRIORITY[currentUserRole] : 0;
  const isEditingSelf = !!(currentUser && userToEdit && currentUser.id === userToEdit.id);
  const isTargetRoot = Boolean(userToEdit?.isRoot);
  const isTargetSuperAdmin = !!(userToEdit && (userToEdit.role === 'SUPER_ADMIN' || isTargetRoot));
  const isForbiddenBySuperAdmin = !!(userToEdit?.passwordChangeForbidden && userToEdit?.passwordForbiddenSetBy === 'SUPER_ADMIN');
  const managedGroupIds = useMemo(() => getManagedGroupIds(currentUser, groups), [currentUser, groups]);
  const targetUserGroupIds = userToEdit ? (userToEdit.groupIds || (userToEdit.groupId ? [userToEdit.groupId] : [])) : [];
  const isTargetInManagedScope =
    managedGroupIds === null ||
    (targetUserGroupIds.length > 0
      ? targetUserGroupIds.every(gid => managedGroupIds.includes(gid))
      : userToEdit?.createdBy === currentUser?.username);
  const canEditTarget = !userToEdit
    ? true
    : isTargetRoot
    ? isEditingSelf
    : isTargetSuperAdmin
    ? isEditingSelf || currentUser?.isRoot === true || (currentUserRole === 'SUPER_ADMIN' && currentUser?.canManageSuperAdmins === true && !userToEdit.canManageSuperAdmins)
    : currentUserRole === 'GROUP_MANAGER'
    ? (isEditingSelf || (
        !['ADMIN', 'SUPER_ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(userToEdit.role) &&
        userToEdit.createdByRole !== 'ADMIN' &&
        userToEdit.createdByRole !== 'SUPER_ADMIN' &&
        isTargetInManagedScope
      ))
    : true;
  const canDemoteOrModifySuperAdminGroups =
    !isTargetRoot &&
    (!isTargetSuperAdmin ||
      (!isEditingSelf &&
        (currentUser?.isRoot === true ||
          (currentUserRole === 'SUPER_ADMIN' &&
            currentUser?.canManageSuperAdmins === true &&
            !userToEdit?.canManageSuperAdmins))));
  const canDeleteTarget = Boolean(
    userToEdit &&
    !isEditingSelf &&
    !isTargetRoot &&
    (isTargetSuperAdmin
      ? currentUserRole === 'SUPER_ADMIN' && (currentUser?.isRoot === true || (currentUser?.canManageSuperAdmins === true && !userToEdit.canManageSuperAdmins))
      : !(
          currentUserRole === 'GROUP_MANAGER' && (
            userToEdit.role === 'ADMIN' ||
            userToEdit.role === 'SUPER_ADMIN' ||
            userToEdit.role === 'MAPS_ADMIN' ||
            userToEdit.role === 'MAPS_OPERATOR' ||
            userToEdit.createdByRole === 'ADMIN' ||
            userToEdit.createdByRole === 'SUPER_ADMIN' ||
            !isTargetInManagedScope
          )
        )
    )
  );

  useEffect(() => {
    if (!isOpen) return;

    if (userToEdit) {
      setUsername(userToEdit.username);
      setName(userToEdit.name);
      setPassword(''); // Do not display or expose existing password
      const initialGList = userToEdit.groupIds || (userToEdit.groupId ? [userToEdit.groupId] : []);
      // Check groups list in context for any groups where this user is present in userIds/users
      const contextGroupMemberships = groups
        .filter(g => {
          const gUsers = (g as any).users || (g as any).userIds;
          return Array.isArray(gUsers) && gUsers.includes(userToEdit.id);
        })
        .map(g => g.id);
      setSelectedGroupIds(Array.from(new Set([...initialGList, ...contextGroupMemberships])));
      const initialLang = userToEdit.language && enabledLanguages.includes(userToEdit.language)
        ? userToEdit.language
        : defaultLanguage;
      setUserLang(initialLang);
      setUserTheme(userToEdit.theme || 'dark');
      setPasswordChangeForbidden(userToEdit.passwordChangeForbidden || false);
      setCanManageSuperAdmins(userToEdit.canManageSuperAdmins || false);
      setIsBlocked(userToEdit.isBlocked || false);
      setDisableAccountLockout(userToEdit.disableAccountLockout || false);
      setSessionLifetime(userToEdit.sessionLifetime || '');
      setIsSessionLifetimeEnabled(!!userToEdit.sessionLifetime);

      if (token) {
        fetch('/api/users', { headers: { Authorization: `Bearer ${token}` } })
          .then(res => res.json())
          .then(data => {
            if (Array.isArray(data)) {
              const fresh = data.find((u: any) => u.id === userToEdit.id);
              if (fresh) {
                const freshGList = fresh.groupIds || (fresh.groupId ? [fresh.groupId] : []);
                setSelectedGroupIds(freshGList);
              }
            }
          })
          .catch(() => {});
      }
    } else {
      setUsername('');
      setName('');
      setPassword('');
      setSelectedGroupIds([]);
      setUserLang(defaultLanguage);
      setUserTheme('dark');
      setPasswordChangeForbidden(false);
      setCanManageSuperAdmins(false);
      setIsBlocked(false);
      setDisableAccountLockout(false);
      setSessionLifetime('');
      setIsSessionLifetimeEnabled(false);
    }
    setError('');
    setFieldErrors({});
    setShowPassword(false);
    setConfirmDelete(false);
  }, [userToEdit, isOpen, groups, currentUserPriority, enabledLanguages, defaultLanguage]);

  const effectiveCategoryAccessList = useMemo(
    () => getEffectiveCategoryAccessSummaryForGroups(selectedGroupIds, Boolean(userToEdit?.isRoot), groups, mapCategories),
    [selectedGroupIds, userToEdit?.isRoot, groups, mapCategories]
  );

  if (!isOpen) return null;

  // Helper: check if a group is a descendant of any assigned parent groups
  const isDescendantOfAny = (groupId: string, parentIds: string[]): boolean => {
    const grp = groups.find(g => g.id === groupId);
    if (!grp || !grp.parentId) return false;
    if (parentIds.includes(grp.parentId)) return true;
    return isDescendantOfAny(grp.parentId, parentIds);
  };

  // Helper: build structured tree with children directly under parents
  const buildGroupTree = (allGroups: Group[]): GroupTreeItem[] => {
    const result: GroupTreeItem[] = [];
    const added = new Set<string>();

    const addChildren = (parentId: string, level: number) => {
      const children = allGroups.filter(g => g.parentId === parentId);
      for (const child of children) {
        if (!added.has(child.id)) {
          added.add(child.id);
          result.push({ group: child, level });
          addChildren(child.id, level + 1);
        }
      }
    };

    const roots = allGroups.filter(g => !g.parentId || !allGroups.some(p => p.id === g.parentId));
    for (const root of roots) {
      if (!added.has(root.id)) {
        added.add(root.id);
        result.push({ group: root, level: 0 });
        addChildren(root.id, 1);
      }
    }

    for (const g of allGroups) {
      if (!added.has(g.id)) {
        added.add(g.id);
        result.push({ group: g, level: 0 });
        addChildren(g.id, 1);
      }
    }

    return result;
  };

  const assignableGroups = currentUserRole === 'GROUP_MANAGER' && managedGroupIds !== null
    ? groups.filter(g => managedGroupIds.includes(g.id) && (ROLE_PRIORITY[g.role || 'NO_ACCESS'] || 0) <= ROLE_PRIORITY['GROUP_MANAGER'])
    : groups;
  const groupTree = buildGroupTree(assignableGroups);

  const toggleGroup = (gId: string) => {
    // If it's inherited from a parent group, it cannot be unchecked directly
    if (isDescendantOfAny(gId, selectedGroupIds)) return;

    // Check if user is editing self and trying to remove an initial assigned group
    if (isEditingSelf && currentUserRole !== 'SUPER_ADMIN') {
      const initialGroups = userToEdit?.groupIds || (userToEdit?.groupId ? [userToEdit.groupId] : []);
      if (initialGroups.includes(gId) && selectedGroupIds.includes(gId)) {
        return; // User cannot remove themselves from their base assigned group
      }
    }

    const grp = groups.find(g => g.id === gId);
    if (grp) {
      if ((ROLE_PRIORITY[grp.role] || 1) > currentUserPriority) {
        return; // Cannot assign a higher-privilege group
      }

      // Only Root/delegated SuperAdmin (for non-delegated targets) can unassign SuperAdmin groups from non-root SuperAdmins
      if ((grp.role === 'SUPER_ADMIN' || grp.id === 'grp_root') && selectedGroupIds.includes(gId) && !canDemoteOrModifySuperAdminGroups) {
        return; // Cannot remove from Super Admin group
      }
    }

    setFieldErrors(prev => ({ ...prev, groups: false }));
    setSelectedGroupIds(prev =>
      prev.includes(gId) ? prev.filter(id => id !== gId) : [...prev, gId]
    );
  };

  const getEffectiveGroupsForIds = (groupIds: string[]): Group[] => {
    const resultGroupIds = new Set<string>();
    function addWithDescendants(gId: string) {
      if (!gId || resultGroupIds.has(gId)) return;
      resultGroupIds.add(gId);
      const children = groups.filter(g => g.parentId === gId);
      children.forEach(c => addWithDescendants(c.id));
    }
    groupIds.forEach(id => addWithDescendants(id));
    return groups.filter(g => resultGroupIds.has(g.id));
  };

  const effectiveGroups = getEffectiveGroupsForIds(selectedGroupIds);
  let derivedRole: UserRole = effectiveGroups.length === 0 ? 'NO_ACCESS' : 'GROUP_VIEWER';
  let maxPriority = -1;
  for (const g of effectiveGroups) {
    const r = g.role || 'NO_ACCESS';
    const prio = ROLE_PRIORITY[r] !== undefined ? ROLE_PRIORITY[r] : 0;
    if (prio > maxPriority) {
      maxPriority = prio;
      derivedRole = r;
    }
  }
  if (userToEdit?.isRoot) {
    derivedRole = 'SUPER_ADMIN';
  }

  const isRoleHigherThanCurrent = ROLE_PRIORITY[derivedRole] > currentUserPriority;

  const getRoleDescription = (r: UserRole) => {
    switch (r) {
      case 'SUPER_ADMIN': return t.roleSuperAdminDesc;
      case 'ADMIN': return t.roleAdminDesc;
      case 'MAPS_ADMIN': return t.roleMapsAdminDesc;
      case 'MAPS_OPERATOR': return t.roleMapsOperatorDesc;
      case 'GROUP_MANAGER': return t.roleGroupManagerDesc;
      case 'GROUP_VIEWER': return t.roleGroupViewerDesc;
      case 'NO_ACCESS': return t.roleNoAccessDesc;
      default: return '';
    }
  };

  const inheritedBadgeText = language === 'EN' ? '↳ inher.' : language === 'RU' ? '↳ унасл.' : '↳ успад.';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUsername = username.trim();
    const trimmedName = name.trim();

    if (!trimmedUsername || !trimmedName) {
      setFieldErrors({
        ...(trimmedUsername ? {} : { username: true }),
        ...(trimmedName ? {} : { name: true }),
      });
      setError(t.fillRequiredFields || 'Please fill in all required fields');
      scrollModalToError(modalBodyRef, errorBannerRef, !trimmedUsername ? usernameInputRef : nameInputRef);
      return;
    }

    if (!userToEdit || (currentUserRole === 'SUPER_ADMIN' && canEditTarget)) {
      if (!isValidUsernameClient(trimmedUsername)) {
        setFieldErrors({ username: true });
        setError(t.apiErrors?.ERR_INVALID_USERNAME_FORMAT || t.invalidUsernameFormat || 'Invalid username format');
        scrollModalToError(modalBodyRef, errorBannerRef, usernameInputRef);
        return;
      }
    }

    const trimmedPassword = password.trim();
    if (!userToEdit && !trimmedPassword) {
      setFieldErrors({ password: true });
      setError(t.passwordRequired);
      scrollModalToError(modalBodyRef, errorBannerRef, passwordInputRef);
      return;
    }
    if (trimmedPassword && trimmedPassword.length < 4) {
      setFieldErrors({ password: true });
      setError(t.passwordMinLength);
      scrollModalToError(modalBodyRef, errorBannerRef, passwordInputRef);
      return;
    }

    if (!canEditTarget || (currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin)) {
      setError(isTargetRoot ? (t.apiErrors?.ERR_FORBIDDEN_ROOT_PROTECTED || t.superAdminEditRestriction) : t.superAdminEditRestriction);
      scrollModalToError(modalBodyRef, errorBannerRef);
      return;
    }

    if (isRoleHigherThanCurrent) {
      setError(`${t.cannotAssignHigherRole} (${derivedRole} > ${currentUserRole})`);
      scrollModalToError(modalBodyRef, errorBannerRef);
      return;
    }

    setSaving(true);
    setError('');
    setFieldErrors({});

    try {
      const url = userToEdit ? `/api/users/${userToEdit.id}` : '/api/users';
      const method = userToEdit ? 'PUT' : 'POST';

      const payload: Record<string, any> = {
        username: trimmedUsername,
        name: trimmedName || trimmedUsername,
        role: derivedRole,
        groupIds: effectiveGroups.map(g => g.id),
        groupId: effectiveGroups[0]?.id || null,
        language: userLang,
        theme: userTheme,
        passwordChangeForbidden,
        isBlocked,
        disableAccountLockout,
        sessionLifetime: isSessionLifetimeEnabled ? (sessionLifetime.trim() || '24h') : null,
        ...(currentUser?.isRoot === true && derivedRole === 'SUPER_ADMIN' && !isTargetRoot
          ? { canManageSuperAdmins }
          : {})
      };

      if (trimmedPassword) {
        payload.password = trimmedPassword;
      }

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const mapped = mapApiErrorToFieldErrors(data);
        setFieldErrors(mapped);
        setError(translateApiError(data, t));
        const firstRef = mapped.username
          ? usernameInputRef
          : mapped.name
          ? nameInputRef
          : mapped.password
          ? passwordInputRef
          : mapped.sessionLifetime
          ? sessionLifetimeInputRef
          : undefined;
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

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/30 dark:bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4 select-text">
      <div className="w-full max-w-lg max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 my-auto shrink-0">
        {/* Header (fixed at top) */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 text-sm sm:text-base min-w-0">
            <UserPlus className="w-5 h-5 shrink-0" />
            <span className="truncate">{userToEdit ? t.edit : t.addUser}</span>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form ref={modalBodyRef} id="user-modal-form" onSubmit={handleSubmit} noValidate className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6 space-y-4">
          {error && (
            <div ref={errorBannerRef} className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs sm:text-sm rounded-lg flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!canEditTarget && (
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs rounded-lg flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{isTargetRoot ? (t.apiErrors?.ERR_FORBIDDEN_ROOT_PROTECTED || t.superAdminEditRestriction) : t.superAdminEditRestriction}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.username} *</label>
            <input
              ref={usernameInputRef}
              type="text"
              value={username}
              onChange={(e) => { setUsername(e.target.value.replace(/[\u0400-\u04FF]/g, '')); setFieldErrors(prev => ({ ...prev, username: false })); }}
              disabled={!!userToEdit && (currentUserRole !== 'SUPER_ADMIN' || !canEditTarget)}
              placeholder={t.usernamePlaceholder || "e.g. mapuser"}
              className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-50 font-mono ${fieldErrors.username ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.fullName} *</label>
            <input
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => { setName(e.target.value); setFieldErrors(prev => ({ ...prev, name: false })); }}
              placeholder={t.fullNamePlaceholder}
              disabled={currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin}
              className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-50 ${fieldErrors.name ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {userToEdit ? (t.newPassword || 'Новий пароль') : `${t.initialPassword || 'Початковий пароль'} *`}
            </label>
            <div className="relative">
              <input
                ref={passwordInputRef}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => { setPassword(e.target.value.replace(/[\u0400-\u04FF]/g, '')); setFieldErrors(prev => ({ ...prev, password: false })); }}
                placeholder={userToEdit ? '••••••••' : 'e.g. Pass1234!'}
                disabled={currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin}
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 pr-10 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-50 font-mono ${fieldErrors.password ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                required={!userToEdit}
              />
              <button
                type="button"
                onClick={() => setShowPassword(prev => !prev)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                title={t.togglePasswordVisibility || 'Show / hide password'}
                aria-label={t.togglePasswordVisibility || 'Show / hide password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">{t.assignedGroups}</label>
              <p className="text-[10px] text-indigo-600 dark:text-indigo-400 mt-0.5">
                {t.childGroupsAutoInherited}
              </p>
            </div>
            <div className={`max-h-48 overflow-y-auto overscroll-contain bg-slate-50 dark:bg-slate-800/80 border rounded-lg p-2 space-y-1 ${fieldErrors.groups ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}>
              {groupTree.length === 0 ? (
                <div className="text-xs text-slate-500 p-1">{t.noGroupsCreated || 'Немає створених груп'}</div>
              ) : (
                groupTree.map(({ group: g, level }) => {
                  const isInherited = isDescendantOfAny(g.id, selectedGroupIds);
                  const isChecked = isInherited || selectedGroupIds.includes(g.id);

                  const isHigherGroup = (ROLE_PRIORITY[g.role] || 1) > currentUserPriority;
                  const isInitialSelfGroup = isEditingSelf && (userToEdit?.groupIds?.includes(g.id) || userToEdit?.groupId === g.id);
                  const cannotUncheckSelf = isInitialSelfGroup && currentUserRole !== 'SUPER_ADMIN';

                  const isSuperAdminGroupItem = g.role === 'SUPER_ADMIN' || g.id === 'grp_root';
                  const isSuperAdminUncheckRestricted = isSuperAdminGroupItem && isChecked && !canDemoteOrModifySuperAdminGroups;

                  const isDisabled = isInherited || isHigherGroup || cannotUncheckSelf || isSuperAdminUncheckRestricted || !canEditTarget || (currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin);

                  let tooltip = undefined;
                  if (isInherited) {
                    tooltip = t.tooltipInheritedFromParentGroup || 'Автоматично успадковано від материнської групи (не можна зняти окремо)';
                  } else if (cannotUncheckSelf) {
                    tooltip = t.tooltipOnlyHigherRoleCanRemoveSelf || 'Тільки користувач з вищою роллю може зняти вас з призначеної групи';
                  } else if (isHigherGroup) {
                    tooltip = t.tooltipRoleNotAllowed || `Ваша роль (${currentUserRole}) не дозволяє призначати групу з роллю ${g.role}`;
                  }

                  return (
                    <label
                      key={g.id}
                      onClick={() => !isDisabled && toggleGroup(g.id)}
                      style={{ paddingLeft: `${level * 16 + 8}px` }}
                      className={`flex items-center gap-2 p-1.5 rounded text-xs transition-colors ${
                        isInherited
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 cursor-not-allowed opacity-90'
                          : isDisabled
                          ? 'opacity-50 cursor-not-allowed text-slate-500 dark:text-slate-400'
                          : 'hover:bg-slate-200/60 dark:hover:bg-slate-700/50 cursor-pointer text-slate-800 dark:text-slate-200'
                      }`}
                      title={tooltip}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isDisabled}
                        onChange={() => {}}
                        className="w-3.5 h-3.5 accent-indigo-600 rounded disabled:opacity-75 cursor-pointer shrink-0"
                      />
                      <span className="font-medium flex items-center gap-1.5 truncate">
                        {level > 0 && <span className="text-slate-400 font-mono">↳</span>}
                        <span>{g.name}</span>
                        {isInherited && (
                          <span className="text-[10px] font-normal px-1.5 py-0.2 rounded bg-indigo-200 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                            {inheritedBadgeText}
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] ml-auto px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono shrink-0">
                        {g.role}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Effective Category Access Preview */}
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>{t.effectiveCategoryAccess || 'Effective Category Access:'}</span>
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {effectiveCategoryAccessList.length}
              </span>
            </div>

            {effectiveCategoryAccessList.length === 0 ? (
              <p className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                {t.noCategoryAccess || 'No access to any category'}
              </p>
            ) : (
              <div className="max-h-32 overflow-y-auto overscroll-contain flex flex-wrap gap-1.5 pr-1">
                {effectiveCategoryAccessList.map((entry) => (
                  <span
                    key={entry.categoryId}
                    title={`${entry.categoryName}: ${entry.access} (${t.viaGroupLabel || 'via'} ${entry.sourceGroupName})`}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] leading-tight ${
                      entry.access === 'RW'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                    }`}
                  >
                    <span className="font-semibold">{entry.categoryName}</span>
                    <span className="font-mono font-bold text-[10px]">{entry.access}</span>
                    {entry.sourceGroupName && (
                      <span className="text-[10px] opacity-75">
                        · {entry.sourceGroupName}
                      </span>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{t.roleInheritedFromGroups}</span>
              <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                isRoleHigherThanCurrent
                  ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                  : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20'
              }`}>
                {derivedRole}
              </span>
            </div>
            {getRoleDescription(derivedRole) && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-tight">
                ℹ️ {getRoleDescription(derivedRole)}
              </p>
            )}
            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 italic">
              {t.roleAutoAssignedNotice}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.language}</label>
              <select
                value={userLang}
                onChange={(e) => setUserLang(e.target.value as Language)}
                disabled={currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
              >
                {enabledLanguages.map((lng) => (
                  <option key={lng} value={lng} className="bg-white dark:bg-slate-800">
                    {LANGUAGE_LABELS[lng] || lng}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.theme}</label>
              <select
                value={userTheme}
                onChange={(e) => setUserTheme(e.target.value as ThemeMode)}
                disabled={currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
              >
                <option value="dark" className="bg-white dark:bg-slate-800">{t.dark}</option>
                <option value="light" className="bg-white dark:bg-slate-800">{t.light}</option>
                <option value="system" className="bg-white dark:bg-slate-800">{t.system}</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                id="isSessionLifetimeEnabled"
                type="checkbox"
                checked={isSessionLifetimeEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsSessionLifetimeEnabled(checked);
                  if (checked && !sessionLifetime) {
                    setSessionLifetime('24h');
                  }
                }}
                disabled={currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:bg-slate-800 dark:border-slate-700 w-4 h-4"
              />
              <label htmlFor="isSessionLifetimeEnabled" className="text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-text">
                {t.sessionLifetimeEnabledLabel || "Обмежити час життя сесії (Session Lifetime)"}
              </label>
            </div>

            {isSessionLifetimeEnabled && (
              <div>
                <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  {t.sessionLifetimeLabel || "Час життя сесії"}
                </label>
                <input
                  ref={sessionLifetimeInputRef}
                  type="text"
                  value={sessionLifetime}
                  onChange={(e) => {
                    setSessionLifetime(e.target.value);
                    setFieldErrors(prev => ({ ...prev, sessionLifetime: false }));
                  }}
                  placeholder={t.sessionLifetimePlaceholder || "e.g. 6h, 1d, 1w (дефолт 24h)"}
                  disabled={currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin}
                  className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-50 font-mono ${fieldErrors.sessionLifetime ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
                />
              </div>
            )}
          </div>

          {userToEdit && (((userToEdit.failedLoginAttempts || 0) > 0) || (userToEdit.lockoutUntil && new Date(userToEdit.lockoutUntil).getTime() > Date.now()) || userToEdit.isBlocked) && (currentUserRole === 'SUPER_ADMIN' || currentUserRole === 'ADMIN') && (
            <div className="flex items-center justify-between p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-lg">
              <span className="text-[11px] text-rose-700 dark:text-rose-400 font-medium">
                {userToEdit.lockoutUntil && new Date(userToEdit.lockoutUntil).getTime() > Date.now()
                  ? `Заблоковано до: ${new Date(userToEdit.lockoutUntil).toLocaleTimeString()} (${userToEdit.failedLoginAttempts || 0}/5 спроб)`
                  : userToEdit.isBlocked
                  ? `Користувач заблокований адміністратором`
                  : `Спроб входу: ${userToEdit.failedLoginAttempts || 0}/5`}
              </span>
              <button
                type="button"
                onClick={async () => {
                  setUnblocking(true);
                  try {
                    const res = await fetch(`/api/users/${userToEdit.id}/unblock`, {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}` }
                    });
                    if (res.ok) {
                      setIsBlocked(false);
                      onSaved();
                      onClose();
                    } else {
                      const data = await res.json().catch(() => ({}));
                      setError(translateApiError(data, t) || t.unblockUserError);
                    }
                  } catch (err: any) {
                    setError(translateApiError(err, t));
                  } finally {
                    setUnblocking(false);
                  }
                }}
                disabled={unblocking}
                className="px-2.5 py-1 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg shadow-sm cursor-pointer transition-colors"
              >
                {unblocking ? 'Розблокування...' : 'Розблокувати'}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 sm:gap-6 pt-2">
            <div className="flex items-center gap-2" title={
              isEditingSelf
                ? (t.tooltipCannotForbidPasswordSelf || 'Ви не можете заборонити або змінити право зміни пароля самому собі')
                : (isForbiddenBySuperAdmin && currentUserRole !== 'SUPER_ADMIN')
                ? (t.tooltipForbiddenBySuperAdmin || 'Заборону встановлено Super Admin. Admin не може її скасувати')
                : undefined
            }>
              <input
                type="checkbox"
                id="forbidPass"
                checked={passwordChangeForbidden}
                disabled={isEditingSelf || (isForbiddenBySuperAdmin && currentUserRole !== 'SUPER_ADMIN') || (currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin)}
                onChange={(e) => setPasswordChangeForbidden(e.target.checked)}
                className="w-4 h-4 accent-rose-500 rounded cursor-pointer disabled:opacity-50"
              />
              <label htmlFor="forbidPass" className={`text-sm flex items-center gap-1.5 whitespace-nowrap ${
                isEditingSelf || (isForbiddenBySuperAdmin && currentUserRole !== 'SUPER_ADMIN')
                  ? 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  : 'text-slate-800 dark:text-slate-200 cursor-pointer'
              }`}>
                <Lock className="w-4 h-4 text-rose-500 dark:text-rose-400" />
                <span>{t.forbidPasswordChange}</span>
                {isForbiddenBySuperAdmin && currentUserRole !== 'SUPER_ADMIN' && (
                  <span className="text-[10px] text-amber-500">(SuperAdmin lock)</span>
                )}
              </label>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="blockUser"
                checked={isBlocked}
                disabled={isEditingSelf || (currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin)}
                onChange={(e) => setIsBlocked(e.target.checked)}
                className="w-4 h-4 accent-amber-500 rounded cursor-pointer disabled:opacity-50"
              />
              <label htmlFor="blockUser" className={`text-sm flex items-center gap-1.5 whitespace-nowrap ${
                isEditingSelf || (currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin)
                  ? 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  : 'text-slate-800 dark:text-slate-200 cursor-pointer'
              }`}>
                <Ban className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <span>{t.blockedUser}</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="disableLockout"
                checked={disableAccountLockout}
                disabled={!canEditTarget || (currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin)}
                onChange={(e) => setDisableAccountLockout(e.target.checked)}
                className="w-4 h-4 accent-indigo-600 rounded cursor-pointer disabled:opacity-50"
              />
              <label htmlFor="disableLockout" className="text-sm flex items-center gap-1.5 whitespace-nowrap text-slate-800 dark:text-slate-200 cursor-pointer" title="Відключає блокування акаунту при невдалих спробах введення пароля">
                <ShieldOff className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                <span>{language === 'EN' ? 'Disable account lockout on failed login attempts' : language === 'RU' ? 'Отключить блокировку аккаунта за ошибки пароля' : 'Не блокувати акаунт за помилки пароля'}</span>
              </label>
            </div>

            {derivedRole === 'SUPER_ADMIN' && currentUser?.isRoot === true && !isTargetRoot && (
              <div className="flex items-center gap-2 w-full pt-1">
                <input
                  type="checkbox"
                  id="canManageSuperAdmins"
                  checked={canManageSuperAdmins}
                  onChange={(e) => setCanManageSuperAdmins(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                />
                <label htmlFor="canManageSuperAdmins" className="text-sm flex items-center gap-1.5 text-slate-800 dark:text-slate-200 cursor-pointer">
                  <ShieldCheck className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
                  <span>{t.canManageSuperAdminsLabel || 'Allow managing & deleting other SuperAdmins'}</span>
                </label>
              </div>
            )}
          </div>
        </form>

        {/* Footer (pinned at bottom) */}
        <div className="shrink-0 px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
          {confirmDelete ? (
            <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
              <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {t.confirmDeleteUser || 'Видалити цього користувача?'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      const res = await fetch(`/api/users/${userToEdit!.id}`, {
                        method: 'DELETE',
                        headers: { Authorization: `Bearer ${token}` }
                      });
                      if (res.ok) {
                        onSaved();
                        onClose();
                      } else {
                        const data = await res.json().catch(() => ({}));
                        setError(translateApiError(data, t) || t.deleteUserError);
                      }
                    } catch (err: any) {
                      setError(translateApiError(err, t));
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
              {canDeleteTarget ? (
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
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 whitespace-nowrap cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  form="user-modal-form"
                  disabled={saving || !canEditTarget || (currentUserRole !== 'SUPER_ADMIN' && isTargetSuperAdmin) || isRoleHigherThanCurrent}
                  className="px-3.5 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors shadow-md shadow-indigo-500/25 shrink-0 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {saving ? (t.saving || 'Збереження...') : t.save}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

