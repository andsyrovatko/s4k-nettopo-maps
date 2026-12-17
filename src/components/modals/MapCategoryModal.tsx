import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MapCategory, ROLE_PRIORITY } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { ERROR_INPUT_CLASSES, mapApiErrorToFieldErrors, scrollModalToError } from '../../utils/formValidation';
import { X, Layers, Trash2, ShieldCheck, CheckSquare, Square, Info } from 'lucide-react';

interface MapCategoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  categoryToEdit?: MapCategory | null;
  onSaved: () => void;
}

export const MapCategoryModal: React.FC<MapCategoryModalProps> = ({
  isOpen,
  onClose,
  categoryToEdit,
  onSaved
}) => {
  const { user, language, token, groups, mapCategories } = useAuth();
  const t = getTranslation(language);

  const isEdit = Boolean(categoryToEdit && categoryToEdit.id && categoryToEdit.id.trim() !== '');

  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<string>('');
  const [description, setDescription] = useState('');
  const [assignedGroupIds, setAssignedGroupIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const modalBodyRef = useRef<HTMLFormElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const parentSelectRef = useRef<HTMLSelectElement>(null);

  const userRole = user?.role || 'GROUP_VIEWER';
  const callerPriority = ROLE_PRIORITY[userRole] || 1;

  // Helper to find all descendant group IDs recursively
  const getAllDescendants = (gId: string): string[] => {
    const list: string[] = [];
    const queue = [gId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const children = groups.filter(g => g.parentId === current);
      for (const child of children) {
        list.push(child.id);
        queue.push(child.id);
      }
    }
    return list;
  };

  useEffect(() => {
    if (!isOpen) return;

    if (isEdit && categoryToEdit) {
      setName(categoryToEdit.name);
      setParentId(categoryToEdit.parentId || '');
      setDescription(categoryToEdit.description || '');

      // Groups that have this category enabled
      const enabledIds: string[] = [];
      groups.forEach(g => {
        if (g.role === 'SUPER_ADMIN') {
          enabledIds.push(g.id);
        } else if (g.categoryPermissions?.[categoryToEdit.id] && g.categoryPermissions[categoryToEdit.id] !== 'NO_ACCESS') {
          enabledIds.push(g.id);
        }
      });
      setAssignedGroupIds(enabledIds);
    } else {
      setName('');
      setParentId(categoryToEdit?.parentId || '');
      setDescription('');
      // By default for new category: Deselect all except Super Admins
      const superAdminIds = groups.filter(g => g.role === 'SUPER_ADMIN').map(g => g.id);
      setAssignedGroupIds(superAdminIds);
    }
    setError('');
    setFieldErrors({});
    setConfirmDelete(false);
  }, [categoryToEdit, isEdit, isOpen, groups]);

  const eligibleParentCategories = useMemo(() => {
    if (!isEdit || !categoryToEdit) return mapCategories;
    const descendantIds = new Set<string>([categoryToEdit.id]);
    const queue = [categoryToEdit.id];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const c of mapCategories) {
        if (c.parentId === curr && !descendantIds.has(c.id)) {
          descendantIds.add(c.id);
          queue.push(c.id);
        }
      }
    }
    return mapCategories.filter(c => !descendantIds.has(c.id));
  }, [mapCategories, isEdit, categoryToEdit]);

  // Compute groups inherited from any ancestor category (parent, grandparent, etc.)
  const inheritedGroupSourceMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!parentId) return map;

    let currId: string | null = parentId;
    const visitedCats = new Set<string>();

    while (currId && !visitedCats.has(currId)) {
      visitedCats.add(currId);
      const anc = mapCategories.find(c => c.id === currId);
      if (!anc) break;

      for (const g of groups) {
        if (
          !map.has(g.id) &&
          g.categoryPermissions &&
          g.categoryPermissions[anc.id] !== undefined &&
          g.categoryPermissions[anc.id] !== 'NO_ACCESS'
        ) {
          map.set(g.id, anc.name);
        }
      }

      currId = anc.parentId || null;
    }

    return map;
  }, [parentId, mapCategories, groups]);

  if (!isOpen) return null;

  // Hierarchy toggle:
  // - Selecting a parent auto-selects its child groups.
  // - Selecting a child does NOT auto-select the parent.
  // - Deselecting a group deselects it and all its descendants.
  const toggleGroup = (groupId: string, isSuperAdminGroup: boolean, canEditGroup: boolean) => {
    if (isSuperAdminGroup || !canEditGroup) return;

    const isCurrentlyChecked = assignedGroupIds.includes(groupId);
    const descendants = getAllDescendants(groupId);

    if (isCurrentlyChecked) {
      // Deselect this group and all its descendant children
      const toRemove = new Set([groupId, ...descendants]);
      setAssignedGroupIds(prev => prev.filter(id => !toRemove.has(id)));
    } else {
      // Select this group AND all its descendant children
      setAssignedGroupIds(prev => Array.from(new Set([...prev, groupId, ...descendants])));
    }
  };

  const handleSelectAll = () => {
    const editableGroupIds = groups
      .filter(g => (ROLE_PRIORITY[g.role] || 1) <= callerPriority && g.role !== 'SUPER_ADMIN')
      .map(g => g.id);
    const superAdminIds = groups.filter(g => g.role === 'SUPER_ADMIN').map(g => g.id);
    setAssignedGroupIds(Array.from(new Set([...superAdminIds, ...editableGroupIds])));
  };

  const handleDeselectAll = () => {
    const nonEditableGroupIds = groups
      .filter(g => (ROLE_PRIORITY[g.role] || 1) > callerPriority || g.role === 'SUPER_ADMIN')
      .map(g => g.id);
    setAssignedGroupIds(nonEditableGroupIds);
  };

  // Build hierarchical group tree for display
  interface GroupTreeNode {
    group: (typeof groups)[0];
    level: number;
    parentGroup?: (typeof groups)[0];
  }

  const buildGroupTree = (): GroupTreeNode[] => {
    const result: GroupTreeNode[] = [];
    const visited = new Set<string>();

    const traverse = (pId: string | null, level: number, pGroup?: (typeof groups)[0]) => {
      const children = groups.filter(g => (g.parentId || null) === pId);
      for (const child of children) {
        if (!visited.has(child.id)) {
          visited.add(child.id);
          result.push({ group: child, level, parentGroup: pGroup });
          traverse(child.id, level + 1, child);
        }
      }
    };

    traverse(null, 0);

    // Any orphans not reachable from root
    groups.forEach(g => {
      if (!visited.has(g.id)) {
        result.push({ group: g, level: 0 });
      }
    });

    return result;
  };

  const groupTree = buildGroupTree();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFieldErrors({ name: true });
      setError(t.apiErrors?.ERR_CATEGORY_NAME_REQUIRED || 'Category name is required');
      scrollModalToError(modalBodyRef, errorBannerRef, nameInputRef);
      return;
    }

    setSaving(true);
    setError('');
    setFieldErrors({});

    try {
      const url = isEdit ? `/api/map-categories/${categoryToEdit!.id}` : '/api/map-categories';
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
          description,
          assignedGroupIds
        })
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const mapped = mapApiErrorToFieldErrors(data);
        setFieldErrors(mapped);
        setError(translateApiError(data, t));
        const targetRef = mapped.name ? nameInputRef : mapped.parentId ? parentSelectRef : undefined;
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
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 max-h-[92dvh] flex flex-col my-auto shrink-0">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
          <div className="flex items-center gap-2 font-semibold text-indigo-600 dark:text-indigo-400 min-w-0">
            <Layers className="w-5 h-5 shrink-0" />
            <span className="truncate">{isEdit ? t.editCategory : t.addCategory}</span>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div ref={modalBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6 space-y-4">
          {error && (
            <div ref={errorBannerRef} className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.name} <span className="text-rose-500">*</span></label>
            <input
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFieldErrors(prev => ({ ...prev, name: false }));
              }}
              placeholder={t.categoryNamePlaceholder || "e.g. Central Region"}
              className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 ${fieldErrors.name ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.parentCategory || 'Материнська категорія'}</label>
            <select
              ref={parentSelectRef}
              value={parentId}
              onChange={(e) => {
                setParentId(e.target.value);
                setFieldErrors(prev => ({ ...prev, parentId: false }));
              }}
              className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 ${fieldErrors.parentId ? ERROR_INPUT_CLASSES : 'border-slate-200 dark:border-slate-700'}`}
            >
              <option value="">{t.noParentCategory || 'Немає (Коренева категорія)'}</option>
              {eligibleParentCategories.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {t.categoryInheritanceNote || 'Якщо група має доступ до материнської категорії, вона автоматично отримує доступ до всіх дочірніх.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.descriptionDuties}</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 resize-none"
            />
          </div>

          {/* Assigned Groups Section */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t.assignedGroupsCategory}
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {t.selectAll}
                </button>
                <span className="text-slate-300 dark:text-slate-600">|</span>
                <button
                  type="button"
                  onClick={handleDeselectAll}
                  className="text-[11px] text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
                >
                  {t.deselectAll}
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto overscroll-contain bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg p-2 space-y-2">
              {groupTree.length === 0 ? (
                <div className="text-center py-4 text-xs text-slate-400">
                  {t.noGroupsFound}
                </div>
              ) : (
                groupTree.map(({ group: g, level, parentGroup }) => {
                  const isSuperAdminGroup = g.role === 'SUPER_ADMIN';
                  const inheritedFromCatName = inheritedGroupSourceMap.get(g.id);
                  const isInheritedFromParentCat = Boolean(inheritedFromCatName);
                  const grpPriority = ROLE_PRIORITY[g.role] || 1;
                  const canEditGroup = !isSuperAdminGroup && !isInheritedFromParentCat && grpPriority <= callerPriority;
                  const isChecked = isSuperAdminGroup || isInheritedFromParentCat || assignedGroupIds.includes(g.id);

                  const accessType = (g.role === 'MAPS_OPERATOR' || g.role === 'GROUP_VIEWER') ? 'RO' : 'RW';
                  const isInheritedFromParent = parentGroup && assignedGroupIds.includes(parentGroup.id);

                  return (
                    <div
                      key={g.id}
                      style={{ marginLeft: `${level * 16}px` }}
                      onClick={() => toggleGroup(g.id, isSuperAdminGroup, canEditGroup)}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs transition-colors ${
                        canEditGroup ? 'cursor-pointer' : 'cursor-not-allowed opacity-90'
                      } ${
                        isChecked
                          ? 'bg-indigo-50/50 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-800/50'
                          : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-700/60'
                      }`}
                    >
                      <div className="pt-0.5 shrink-0">
                        {isChecked ? (
                          <CheckSquare className={`w-4 h-4 ${isSuperAdminGroup || isInheritedFromParentCat ? 'text-indigo-400 dark:text-indigo-400' : 'text-indigo-600 dark:text-indigo-400'}`} />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        {/* 1 рядок - назва + ієрархічний бейдж */}
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200 leading-snug break-words">
                          {level > 0 && (
                            <span className="text-slate-400 dark:text-slate-500 font-normal">↳</span>
                          )}
                          <span>{g.name}</span>
                          {isInheritedFromParentCat && inheritedFromCatName && (
                            <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium bg-indigo-100/80 dark:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-700/50 px-1.5 py-0.5 rounded-full">
                              {(t.inheritedFromCategory || 'from {name}').replace('{name}', inheritedFromCatName)}
                            </span>
                          )}
                          {!isInheritedFromParentCat && isInheritedFromParent && (
                            <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-normal bg-indigo-100/70 dark:bg-indigo-900/40 px-1.5 py-0.2 rounded">
                              ({t.inheritedFromParentGroup || 'від материнської'})
                            </span>
                          )}
                        </div>

                        {/* 2 рядок - опис, якщо є */}
                        {g.description && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug break-words">
                            {g.description}
                          </div>
                        )}

                        {/* 3 рядок (зміщається на 2й, якщо 2ий був пустим) - роль */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            accessType === 'RW'
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50'
                              : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50'
                          }`}>
                            {g.role} ({accessType})
                          </span>

                          {isSuperAdminGroup && (
                            <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium">
                              {t.superAdminAlwaysHasAccess}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed flex items-center gap-1 pt-0.5">
              <Info className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              <span>{t.categoryRwRoNote}</span>
            </p>
          </div>

          </div>

          {/* Footer Controls */}
          <div className="px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteCategory}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      try {
                        const res = await fetch(`/api/map-categories/${categoryToEdit!.id}`, {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${token}` }
                        });
                        if (res.ok) {
                          onSaved();
                          onClose();
                        } else {
                          const data = await res.json().catch(() => ({}));
                          setError(translateApiError(data, t));
                          scrollModalToError(modalBodyRef, errorBannerRef);
                        }
                      } catch (err: any) {
                        setError(translateApiError(err, t));
                        scrollModalToError(modalBodyRef, errorBannerRef);
                      } finally {
                        setSaving(false);
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-lg shadow-sm cursor-pointer transition-colors"
                  >
                    {t.yes}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer transition-colors"
                  >
                    {t.no}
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
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-3.5 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg shadow-md shadow-indigo-500/25 shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    {saving ? t.saving : t.save}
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
