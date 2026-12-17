import React, { useState, useEffect, useMemo } from 'react';
import { X, Layers, Plus, ChevronRight, ChevronDown, Edit, FolderPlus, Info, GripVertical, ArrowUp, ArrowDown } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';
import { MapCategory } from '../../types';
import { sortMapCategories } from '../../utils/categorySort';
import { MapCategoryModal } from './MapCategoryModal';

interface CategoriesManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CategoriesManagementModal: React.FC<CategoriesManagementModalProps> = ({ isOpen, onClose }) => {
  const { language, token, mapCategories, canCreateCategory, refreshData } = useAuth();
  const t = getTranslation(language);

  // Local state to keep track of expanded category IDs in the tree
  const [expandedCats, setExpandedCats] = useState<Record<string, boolean>>({});
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [categoryToEdit, setCategoryToEdit] = useState<MapCategory | null>(null);
  const [localOrderOverrides, setLocalOrderOverrides] = useState<Record<string, number>>({});
  const [savingOrder, setSavingOrder] = useState(false);
  const [reorderError, setReorderError] = useState('');
  const [draggedCat, setDraggedCat] = useState<{ id: string; parentId: string | null } | null>(null);
  const [dragOverCatId, setDragOverCatId] = useState<string | null>(null);

  useEffect(() => {
    setLocalOrderOverrides({});
  }, [mapCategories]);

  const effectiveCategories = useMemo(() => {
    if (Object.keys(localOrderOverrides).length === 0) return mapCategories;
    return mapCategories.map(cat =>
      localOrderOverrides[cat.id] !== undefined
        ? { ...cat, order: localOrderOverrides[cat.id] }
        : cat
    );
  }, [mapCategories, localOrderOverrides]);

  if (!isOpen) return null;

  const toggleExpand = (catId: string) => {
    setExpandedCats(prev => ({
      ...prev,
      [catId]: !prev[catId]
    }));
  };

  const handleSaved = () => {
    refreshData();
  };

  const persistSiblingOrder = async (siblings: MapCategory[]) => {
    const orderedIds = siblings.map(c => c.id);
    const optimistic: Record<string, number> = {};
    orderedIds.forEach((id, idx) => {
      optimistic[id] = idx;
    });
    setLocalOrderOverrides(prev => ({ ...prev, ...optimistic }));
    setSavingOrder(true);
    setReorderError('');

    try {
      const res = await fetch('/api/map-categories/reorder', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ orderedIds }),
      });
      if (!res.ok) {
        throw new Error('Reorder failed');
      }
      await refreshData();
    } catch {
      setLocalOrderOverrides({});
      setReorderError(t.categoryReorderError || 'Failed to save category order');
    } finally {
      setSavingOrder(false);
    }
  };

  const handleMoveSibling = (siblings: MapCategory[], index: number, direction: -1 | 1) => {
    if (savingOrder) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= siblings.length) return;
    const next = [...siblings];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    void persistSiblingOrder(next);
  };

  const canEditCategories = canCreateCategory();

  const rootCategories = sortMapCategories(
    effectiveCategories.filter(c => !c.parentId || !effectiveCategories.some(p => p.id === c.parentId))
  );

  const renderCategoryNode = (cat: MapCategory, siblings: MapCategory[], index: number, depth = 0) => {
    const childCats = sortMapCategories(effectiveCategories.filter(c => c.parentId === cat.id));
    const isExpanded = expandedCats[cat.id] !== false;
    const canReorderSiblings = canEditCategories && siblings.length > 1;
    const isDragTarget = dragOverCatId === cat.id && draggedCat && draggedCat.id !== cat.id && draggedCat.parentId === (cat.parentId || null);

    return (
      <div key={cat.id} className="space-y-1">
        <div
          draggable={canReorderSiblings && !savingOrder}
          onDragStart={(e) => {
            if (!canReorderSiblings || savingOrder) return;
            e.stopPropagation();
            setDraggedCat({ id: cat.id, parentId: cat.parentId || null });
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', cat.id);
          }}
          onDragOver={(e) => {
            if (!canReorderSiblings || !draggedCat) return;
            if (draggedCat.id !== cat.id && draggedCat.parentId === (cat.parentId || null)) {
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverCatId !== cat.id) setDragOverCatId(cat.id);
            }
          }}
          onDragLeave={() => {
            if (dragOverCatId === cat.id) setDragOverCatId(null);
          }}
          onDrop={(e) => {
            if (!canReorderSiblings || !draggedCat || savingOrder) return;
            if (draggedCat.id === cat.id || draggedCat.parentId !== (cat.parentId || null)) return;
            e.preventDefault();
            e.stopPropagation();
            const fromIdx = siblings.findIndex(s => s.id === draggedCat.id);
            const toIdx = siblings.findIndex(s => s.id === cat.id);
            setDraggedCat(null);
            setDragOverCatId(null);
            if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
            const next = [...siblings];
            const [moved] = next.splice(fromIdx, 1);
            next.splice(toIdx, 0, moved);
            void persistSiblingOrder(next);
          }}
          onDragEnd={() => {
            setDraggedCat(null);
            setDragOverCatId(null);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (canEditCategories) {
              setCategoryToEdit(cat);
              setIsCategoryModalOpen(true);
            }
          }}
          className={`group/cat p-3 bg-slate-50 dark:bg-slate-900/60 border rounded-lg text-xs flex items-center justify-between hover:border-indigo-400 dark:hover:border-slate-700 transition-all cursor-pointer select-none ${
            isDragTarget
              ? 'border-indigo-500 ring-2 ring-indigo-500/40 bg-indigo-500/10'
              : 'border-slate-200 dark:border-slate-800'
          } ${draggedCat?.id === cat.id ? 'opacity-50' : ''}`}
        >
          <div className="flex items-center gap-2 min-w-0 pr-2">
            {canReorderSiblings && (
              <span
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0"
                title={t.dragCategoryToReorder || 'Drag to reorder'}
              >
                <GripVertical className="w-3.5 h-3.5" />
              </span>
            )}
            {childCats.length > 0 ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(cat.id);
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
              >
                {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            ) : (
              <span className="w-4.5" />
            )}
            <Layers className="w-4 h-4 text-indigo-500 shrink-0" />
            <div>
              <span className="font-bold text-slate-800 dark:text-slate-200 text-sm">{cat.name}</span>
              {cat.description && (
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[280px]">
                  {cat.description}
                </p>
              )}
            </div>
          </div>

          {canEditCategories && (
            <div className="flex items-center gap-1 shrink-0">
              {siblings.length > 1 && (
                <div className="flex items-center gap-0.5 mr-1">
                  <button
                    type="button"
                    disabled={index === 0 || savingOrder}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMoveSibling(siblings, index, -1);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                    title={t.moveCategoryUp || 'Move up'}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={index === siblings.length - 1 || savingOrder}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMoveSibling(siblings, index, 1);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                    title={t.moveCategoryDown || 'Move down'}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="flex items-center gap-1 opacity-0 group-hover/cat:opacity-100 transition-opacity">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCategoryToEdit({
                      id: '',
                      name: '',
                      parentId: cat.id,
                      createdAt: ''
                    });
                    setIsCategoryModalOpen(true);
                  }}
                  className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                  title={language === 'UA' ? 'Додати підкатегорію' : (language === 'RU' ? 'Добавить подкатегорию' : 'Add subcategory')}
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCategoryToEdit(cat);
                    setIsCategoryModalOpen(true);
                  }}
                  className="p-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                  title={t.edit}
                >
                  <Edit className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Indented sub-categories */}
        {isExpanded && childCats.length > 0 && (
          <div className="ml-4 pl-3.5 border-l-2 border-slate-200 dark:border-slate-800/80 space-y-1.5">
            {childCats.map((child, childIdx) => renderCategoryNode(child, childCats, childIdx, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="fixed inset-0 z-[140] flex items-center justify-center p-2 sm:p-4">
        {/* Backdrop */}
        <div 
          className="absolute inset-0 bg-slate-900/40 dark:bg-slate-950/60 backdrop-blur-xs transition-opacity"
          onClick={onClose}
        />

        {/* Container */}
        <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[92dvh] my-auto shrink-0 overflow-hidden text-slate-800 dark:text-slate-100">
          
          {/* Header */}
          <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-150 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="p-1.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-lg shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {language === 'UA' ? 'Категорії карт' : (language === 'RU' ? 'Категории карт' : 'Map Categories')}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {language === 'UA' ? 'Керування ієрархією категорій та доступами груп користувачів' : (language === 'RU' ? 'Управление иерархией категорий и доступами групп пользователей' : 'Manage category hierarchy and user group access permissions')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {canCreateCategory() && (
                <button
                  onClick={() => {
                    setCategoryToEdit(null);
                    setIsCategoryModalOpen(true);
                  }}
                  className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-lg text-xs transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">{t.addCategoryBtn || t.addCategory || 'Додати категорію'}</span>
                </button>
              )}
              <button 
                onClick={onClose}
                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Categories Tree list */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5 space-y-3">
            {reorderError && (
              <div className="p-2.5 rounded-lg text-xs bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
                {reorderError}
              </div>
            )}
            {rootCategories.length === 0 ? (
              <div className="text-center text-slate-500 dark:text-slate-400 py-12 italic text-xs space-y-2">
                <p>{language === 'UA' ? 'Категорій ще не створено' : (language === 'RU' ? 'Категории еще не созданы' : 'No map categories have been created yet')}</p>
                {canCreateCategory() && (
                  <button
                    onClick={() => {
                      setCategoryToEdit(null);
                      setIsCategoryModalOpen(true);
                    }}
                    className="text-indigo-600 hover:underline text-xs font-semibold"
                  >
                    {language === 'UA' ? 'Створити першу категорію' : (language === 'RU' ? 'Создать первую категорию' : 'Create first category')}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {rootCategories.map((cat, idx) => renderCategoryNode(cat, rootCategories, idx, 0))}
              </div>
            )}
          </div>

          {/* Footer Info */}
          <div className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 shrink-0">
            <Info className="w-4 h-4 text-slate-400 shrink-0" />
            <span>
              {language === 'UA' ? 'Двічі клацніть на категорію для редагування прав доступу або її зміни.' : (language === 'RU' ? 'Дважды кликните по категории для редактирования прав доступа или ее изменения.' : 'Double click on a category to edit its access permissions or rename/parent it.')}
            </span>
          </div>
        </div>
      </div>

      <MapCategoryModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        categoryToEdit={categoryToEdit}
        onSaved={handleSaved}
      />
    </>
  );
};
