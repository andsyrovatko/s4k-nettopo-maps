import { NetworkMap } from '../types';

export type CanvasElementsThemeMode = 'auto' | 'light' | 'dark';

export const getCanvasElementsThemeStorageKey = (userId: string | undefined, mapId: string) =>
  `nettopo_maps_canvas_elements_theme_${userId || 'anon'}_${mapId}`;

export const resolveInitialCanvasElementsTheme = (
  userId: string | undefined,
  targetMap: NetworkMap
): CanvasElementsThemeMode => {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(getCanvasElementsThemeStorageKey(userId, targetMap.id));
      if (saved === 'auto' || saved === 'light' || saved === 'dark') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
  }
  const legacyForceLight = Boolean(targetMap.bgForceLightElements || (targetMap as any).forceLightElements);
  return legacyForceLight ? 'light' : 'auto';
};
