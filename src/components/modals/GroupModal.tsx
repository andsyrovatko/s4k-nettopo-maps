import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Group, User, UserRole, CategoryAccess } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, mapApiErrorToFieldErrors, scrollModalToError } from '../../utils/formValidation';
import { X, FolderPlus, Users, Trash2, Plus, ShieldCheck, Layers, AlertCircle } from 'lucide-react';

interface GroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  groupToEdit?: Group | null;
  onSaved: () => void;
}

export const GroupModal: React.FC<GroupModalProps> = ({ isOpen, onClose, groupToEdit, onSaved }) => {
  const { user, language, token, groups, mapCategories } = useAuth();
  const t = getTranslation(language);

  // Check if we are in true Edit mode (valid non-empty group id) or Create mode
  const isEdit = Boolean(groupToEdit && groupToEdit.id && groupToEdit.id.trim() !== '');
  const isSuperAdminGroup = isEdit && (groupToEdit?.role === 'SUPER_ADMIN' || groupToEdit?.id === 'grp_root');

  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<string>('');
  const [description, setDescription] = useState('');
  const [role, setRole] = useState<UserRole>('NO_ACCESS');
  const [categoryPermissions, setCategoryPermissions] = useState<Record<string, CategoryAccess>>({});
  const [selectedCategoryToAdd, setSelectedCategoryToAdd] = useState<string>('');
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const modalBodyRef = useRef<HTMLFormElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const parentSelectRef = useRef<HTMLSelectElement>(null);
  const roleSelectRef = useRef<HTMLSelectElement>(null);

  // Determine current user's role to limit selectable options
  const isCurrentSuperAdmin = user?.role === 'SUPER_ADMIN' || user?.isRoot === true;

  const isDeletable = useMemo(() => {
    if (!isEdit || !groupToEdit) return false;

    // Helper functions for user effective role calculation
    const getUserEffectiveGroupsClient = (u: User, groupsList: Group[]) => {
      const directGroupIds = new Set<string>();
      if (Array.isArray(u.groupIds)) u.groupIds.forEach(id => directGroupIds.add(id));
      if (u.groupId) directGroupIds.add(u.groupId);

      const resultGroupIds = new Set<string>();

      function addWithDescendants(gId: string) {
        if (!gId || resultGroupIds.has(gId)) return;
        resultGroupIds.add(gId);
        const children = groupsList.filter(g => g.parentId === gId);
        children.forEach(child => addWithDescendants(child.id));
      }

      directGroupIds.forEach(id => addWithDescendants(id));
      return groupsList.filter(g => resultGroupIds.has(g.id));
    };

    const getUserEffectiveRoleClient = (u: User, groupsList: Group[]) => {
      if (!u) return 'NO_ACCESS';
      if (u.isRoot === true) return 'SUPER_ADMIN';

      const effectiveGroups = getUserEffectiveGroupsClient(u, groupsList);
      if (effectiveGroups.length === 0) {
        return u.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'NO_ACCESS';
      }

      const ROLE_PRIORITY_CLIENT: Record<UserRole, number> = {
        SUPER_ADMIN: 6,
        ADMIN: 5,
        MAPS_ADMIN: 4,
        MAPS_OPERATOR: 3,
        GROUP_MANAGER: 2,
        GROUP_VIEWER: 1,
        NO_ACCESS: 0
      };

      let highestRole: UserRole = 'NO_ACCESS';
      let maxPriority = -1;

      for (const group of effectiveGroups) {
        const r = group.role || 'NO_ACCESS';
        const prio = ROLE_PRIORITY_CLIENT[r] !== undefined ? ROLE_PRIORITY_CLIENT[r] : 0;
        if (prio > maxPriority) {
          maxPriority = prio;
          highestRole = r;
        }
      }

      return highestRole === 'NO_ACCESS' && u.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : highestRole;
    };

    // Check if the group role is SUPER_ADMIN
    const isEditingGroupSuperAdmin = groupToEdit.role === 'SUPER_ADMIN' || groupToEdit.id === 'grp_root';
    if (isEditingGroupSuperAdmin) {
      const otherSuperAdminGroups = groups.filter(g => g.id !== groupToEdit.id && (g.role === 'SUPER_ADMIN' || g.id === 'grp_root'));
      if (otherSuperAdminGroups.length === 0) {
        return false;
      }

      const superAdminUsers = allUsers.filter(u => getUserEffectiveRoleClient(u, groups) === 'SUPER_ADMIN');
      if (superAdminUsers.length === 1) {
        const lastSuperAdmin = superAdminUsers[0];
        const lastSuperAdminGroupIds = lastSuperAdmin.groupIds || (lastSuperAdmin.groupId ? [lastSuperAdmin.groupId] : []);
        if (lastSuperAdminGroupIds.includes(groupToEdit.id)) {
          const hasOtherSuperAdminGroup = otherSuperAdminGroups.some(g => lastSuperAdminGroupIds.includes(g.id));
          if (!hasOtherSuperAdminGroup) {
            return false;
          }
        }
      }
    }

    return true;
  }, [isEdit, groupToEdit, groups, allUsers]);

  useEffect(() => {
    if (!isOpen) return;

    if (isEdit && groupToEdit) {
      setName(groupToEdit.name || '');
      setParentId(groupToEdit.parentId || '');
      setDescription(groupToEdit.description || '');
      setRole(groupToEdit.role || 'NO_ACCESS');
      setCategoryPermissions(groupToEdit.categoryPermissions || {});
    } else {
      setName('');
      setParentId(groupToEdit?.parentId || '');
      setDescription(groupToEdit?.description || '');
      setRole((groupToEdit?.role as UserRole) || 'NO_ACCESS');
      setCategoryPermissions({});
    }

    setError('');
    setFieldErrors({});
    setConfirmDelete(false);
    setSelectedCategoryToAdd('');

    if (token) {
      fetch('/api/users', { headers: { Authorization: `Bearer ${token}` } })
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data)) {
            setAllUsers(data);
            if (isEdit && groupToEdit) {
              const assigned = data
                .filter(u => {
                  const gList = u.groupIds || (u.groupId ? [u.groupId] : []);
                  const groupUsers = (groupToEdit as any).users || (groupToEdit as any).userIds;
                  return gList.includes(groupToEdit.id) || (Array.isArray(groupUsers) && groupUsers.includes(u.id));
                })
                .map(u => u.id);
              setSelectedUserIds(assigned);
            } else {
              setSelectedUserIds([]);
            }
          }
        })
        .catch(() => {});
    }
  }, [groupToEdit, isEdit, isOpen, token, mapCategories]);

  // Compute allowed parent groups to avoid circular references
  const eligibleParentGroups = useMemo(() => {
    if (!isEdit || !groupToEdit) return groups;

    // Helper: find all descendant group IDs of the group being edited
    const descendantIds = new Set<string>();
    const findDescendants = (parentIdToFind: string) => {
      groups.forEach(g => {
        if (g.parentId === parentIdToFind && !descendantIds.has(g.id)) {
          descendantIds.add(g.id);
          findDescendants(g.id);
        }
      });
    };
    findDescendants(groupToEdit.id);

    return groups.filter(g => g.id !== groupToEdit.id && !descendantIds.has(g.id));
  }, [groups, isEdit, groupToEdit]);

  const hierarchicalCategories = useMemo(() => {
    const list: { id: string; name: string; depth: number }[] = [];
    const addCatAndChildren = (parentId: string | null, depth: number) => {
      const children = mapCategories.filter(c => (c.parentId || null) === parentId);
      children.forEach(c => {
        list.push({ id: c.id, name: `${'— '.repeat(depth)}${c.name}`, depth });
        addCatAndChildren(c.id, depth + 1);
      });
    };
    addCatAndChildren(null, 0);
    return list;
  }, [mapCategories]);

  const availableCategoriesToAdd = hierarchicalCategories.filter(c => !(c.id in categoryPermissions));

  if (!isOpen) return null;

  const toggleUser = (uId: string) => {
    const u = allUsers.find(user => user.id === uId);
    const isSuperAdminUser = u && (u.role === 'SUPER_ADMIN' || u.username === 'superadmin');
    if (isSuperAdminGroup && isSuperAdminUser) return; // Cannot toggle Super Admin in Super Admin group

    setSelectedUserIds(prev =>
      prev.includes(uId) ? prev.filter(id => id !== uId) : [...prev, uId]
    );
  };

  const addCategoryPermission = () => {
    if (!selectedCategoryToAdd) return;
    setCategoryPermissions(prev => ({
      ...prev,
      [selectedCategoryToAdd]: 'RW'
    }));
    setSelectedCategoryToAdd('');
  };

  const removeCategoryPermission = (catId: string) => {
    if (isSuperAdminGroup) return; // Cannot remove category permissions in Super Admin group
    setCategoryPermissions(prev => {
      const copy = { ...prev };
      delete copy[catId];
      return copy;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFieldErrors({ name: true });
      setError(t.groupNameRequired || "Назва групи обов'язкова");
      scrollModalToError(modalBodyRef, errorBannerRef, nameInputRef);
      return;
    }

    setSaving(true);
    setError('');
    setFieldErrors({});

    try {
      const url = isEdit ? `/api/groups/${groupToEdit!.id}` : '/api/groups';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: name.trim(),
          parentId: parentId || null,
          description: description.trim(),
          role,
          categoryPermissions,
          userIds: selectedUserIds
        })
      });

      let data: any = null;
      try {
        data = await res.json();
      } catch {
        // Non-json response
      }

      if (!res.ok) {
        const mapped = mapApiErrorToFieldErrors(data);
        setFieldErrors(mapped);
        setError(translateApiError(data || { message: res.statusText }, t));
        const targetRef = mapped.name ? nameInputRef : mapped.parentId ? parentSelectRef : mapped.role ? roleSelectRef : undefined;
        scrollModalToError(modalBodyRef, errorBannerRef, targetRef);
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
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] flex flex-col my-auto shrink-0">
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 min-w-0">
            <FolderPlus className="w-5 h-5 shrink-0" />
            <span className="truncate">{isEdit ? t.edit : t.addGroup}</span>
          </div>
          <button 
            type="button"
            onClick={onClose} 
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6 space-y-4 scrollbar-thin">
          {error && (
            <div ref={errorBannerRef} className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs sm:text-sm rounded-lg flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.name} *</label>
            <input
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => { setName(e.target.value); setFieldErrors(prev => ({ ...prev, name: false })); }}
              placeholder={t.groupNamePlaceholder || "e.g. Map Manager"}
              className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 ${fieldErrors.name ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.parentGroup}</label>
              <select
                ref={parentSelectRef}
                value={parentId}
                onChange={(e) => {
                  setParentId(e.target.value);
                  setFieldErrors(prev => ({ ...prev, parentId: false }));
                }}
                disabled={isSuperAdminGroup || role === 'SUPER_ADMIN'}
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed ${fieldErrors.parentId ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              >
                <option value="" className="bg-white dark:bg-slate-800">{t.noParent}</option>
                {!isSuperAdminGroup && role !== 'SUPER_ADMIN' && eligibleParentGroups.map((g) => (
                  <option key={g.id} value={g.id} className="bg-white dark:bg-slate-800">
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
                <span>{t.role}</span>
              </label>
              <select
                ref={roleSelectRef}
                value={role}
                onChange={(e) => {
                  const newRole = e.target.value as UserRole;
                  setRole(newRole);
                  setFieldErrors(prev => ({ ...prev, role: false, ...(newRole === 'SUPER_ADMIN' ? { parentId: false } : {}) }));
                  if (newRole === 'SUPER_ADMIN') {
                    setParentId('');
                  }
                }}
                disabled={isSuperAdminGroup}
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 font-medium disabled:opacity-50 disabled:cursor-not-allowed ${fieldErrors.role ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              >
                {isCurrentSuperAdmin && <option value="SUPER_ADMIN">{t.superAdminRole}</option>}
                <option value="ADMIN">{t.adminRole}</option>
                <option value="MAPS_ADMIN">{t.mapsAdminRole}</option>
                <option value="MAPS_OPERATOR">{t.mapsOperatorRole}</option>
                <option value="GROUP_MANAGER">{t.groupManagerRole}</option>
                <option value="GROUP_VIEWER">{t.groupViewerRole}</option>
                <option value="NO_ACCESS">{t.noAccessRole || 'NO ACCESS (Без доступу)'}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.descriptionDuties}</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.descriptionPlaceholder || 'Введіть опис...'}
              rows={2}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 resize-none"
            />
          </div>

          {/* Map Category Permissions */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-indigo-500" />
                <span>{t.categoryPermissions}</span>
              </label>
            </div>

            <div className="space-y-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5">
              {Object.keys(categoryPermissions).length === 0 ? (
                <div className="text-xs text-slate-400 italic py-1">{t.noCategoriesAdded}</div>
              ) : (
                Object.keys(categoryPermissions).map((catId) => {
                  const cat = mapCategories.find(c => c.id === catId);
                  return (
                    <div key={catId} className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate" title={cat?.name || catId}>
                          {cat?.name || catId}
                        </span>
                      </div>
                      {!isSuperAdminGroup && (
                        <button
                          type="button"
                          onClick={() => removeCategoryPermission(catId)}
                          className="p-1 text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded transition-colors shrink-0 cursor-pointer"
                          title={t.delete}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}

              {availableCategoriesToAdd.length > 0 && (
                <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/60 w-full">
                  <select
                    value={selectedCategoryToAdd}
                    onChange={(e) => setSelectedCategoryToAdd(e.target.value)}
                    className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none truncate"
                  >
                    <option value="">{t.selectCategoryFromList}</option>
                    {availableCategoriesToAdd.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={addCategoryPermission}
                    disabled={!selectedCategoryToAdd}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-lg transition-colors cursor-pointer shrink-0 shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.add}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>{t.groupUsers}</span>
            </label>
            {allUsers.length === 0 ? (
              <div className="text-xs text-slate-400 italic p-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg">
                Немає користувачів для вибору
              </div>
            ) : (
              <div className="max-h-28 overflow-y-auto bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg p-2 space-y-1">
                {allUsers.map((u) => {
                  const isChecked = selectedUserIds.includes(u.id);
                  const isTargetRoot = u.isRoot === true;
                  const isSuperAdminUser = u.role === 'SUPER_ADMIN' || isTargetRoot;
                  const canToggleSuperAdminMember =
                    !isTargetRoot &&
                    u.id !== user?.id &&
                    (user?.isRoot === true ||
                      (user?.role === 'SUPER_ADMIN' && user?.canManageSuperAdmins === true && !u.canManageSuperAdmins));
                  const isUserToggleDisabled =
                    isSuperAdminGroup &&
                    (isTargetRoot || (isSuperAdminUser && !canToggleSuperAdminMember));

                  return (
                    <label
                      key={u.id}
                      onClick={() => !isUserToggleDisabled && toggleUser(u.id)}
                      className={`flex items-center justify-between p-1.5 rounded text-xs ${
                        isUserToggleDisabled 
                          ? 'opacity-60 cursor-not-allowed text-slate-500 dark:text-slate-400' 
                          : 'hover:bg-slate-200/60 dark:hover:bg-slate-700/50 cursor-pointer text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={isUserToggleDisabled}
                          onChange={() => {}}
                          className="w-3.5 h-3.5 accent-indigo-600 rounded disabled:opacity-75"
                        />
                        <span>{u.name} ({u.username})</span>
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">{u.role}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          </div>

          <div className="px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteGroup || 'Видалити цю групу?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      if (!isEdit || !groupToEdit) return;
                      setSaving(true);
                      try {
                        const res = await fetch(`/api/groups/${groupToEdit.id}`, {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${token}` }
                        });
                        if (res.ok) {
                          onSaved();
                          onClose();
                        } else {
                          const data = await res.json().catch(() => ({}));
                          setError(translateApiError(data, t) || t.groupDeleteError || 'Помилка видалення групи');
                          scrollModalToError(modalBodyRef, errorBannerRef);
                        }
                      } catch (err: any) {
                        setError(translateApiError(err, t) || 'Помилка видалення групи');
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
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer transition-colors"
                  >
                    {t.no || 'Ні'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                {isEdit && isDeletable ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-600/10 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.delete || 'Видалити'}</span>
                  </button>
                ) : isEdit ? (
                  <button
                    type="button"
                    disabled
                    title={
                      groupToEdit?.role === 'SUPER_ADMIN' && groups.filter(g => g.role === 'SUPER_ADMIN' || g.id === 'grp_root').length <= 1
                        ? "Неможливо видалити єдину групу Super Admin"
                        : "Неможливо видалити групу, оскільки в ній перебуває єдиний/останній користувач Супер Адмін. Спочатку переведіть користувача до іншої групи Super Admin."
                    }
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-lg cursor-not-allowed opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.delete || 'Видалити'}</span>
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
                    disabled={saving}
                    className="px-3.5 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg shadow-md shadow-indigo-500/25 shrink-0 whitespace-nowrap cursor-pointer"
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
};
