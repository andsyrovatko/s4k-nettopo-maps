import { MapCategory } from '../types';

/**
 * Sort map categories by explicit numeric `order` (when set),
 * falling back to numeric-aware alphabetical `name` ordering and `id` tie-breaker.
 */
export function sortMapCategories(categories: MapCategory[]): MapCategory[] {
  return [...categories].sort((a, b) => {
    const aHasOrder = typeof a.order === 'number' && Number.isFinite(a.order);
    const bHasOrder = typeof b.order === 'number' && Number.isFinite(b.order);
    if (aHasOrder && bHasOrder && a.order !== b.order) {
      return (a.order as number) - (b.order as number);
    }
    if (aHasOrder !== bHasOrder) {
      return aHasOrder ? -1 : 1;
    }
    const nameDiff = (a.name || '').localeCompare(b.name || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (nameDiff !== 0) return nameDiff;
    return (a.id || '').localeCompare(b.id || '');
  });
}
