import { NetworkMap } from '../types';

function mergeEntityArray<T extends { id: string }>(
  baseArr: T[] = [],
  localArr: T[] = [],
  latestArr: T[] = []
): T[] {
  const baseById = new Map<string, T>();
  baseArr.forEach((item) => {
    if (item && item.id) baseById.set(item.id, item);
  });

  const localById = new Map<string, T>();
  localArr.forEach((item) => {
    if (item && item.id) localById.set(item.id, item);
  });

  const merged = new Map<string, T>();
  latestArr.forEach((item) => {
    if (item && item.id) merged.set(item.id, item);
  });

  // Remove items deleted locally
  for (const item of baseArr) {
    if (item && item.id && !localById.has(item.id)) {
      merged.delete(item.id);
    }
  }

  // Apply items added or modified locally
  for (const item of localArr) {
    if (!item || !item.id) continue;
    const baseItem = baseById.get(item.id);
    if (!baseItem) {
      merged.set(item.id, item);
    } else if (JSON.stringify(baseItem) !== JSON.stringify(item)) {
      merged.set(item.id, item);
    }
  }

  return Array.from(merged.values());
}

const MERGE_METADATA_KEYS: (keyof NetworkMap)[] = [
  'name',
  'categoryId',
  'bgType',
  'bgColor',
  'bgImageUrl',
  'bgAspectRatio',
  'bgCropScale',
  'bgCropPosition',
  'bgEnableCropAndZoom',
  'bgImageWidth',
  'bgImageHeight',
  'bgMarginLeft',
  'bgMarginRight',
  'bgMarginTop',
  'bgMarginBottom',
  'bgMarginColorType',
  'bgMarginColor',
  'bgImageScale',
  'bgOpacity',
  'bgDimming',
  'bgForceLightElements',
  'bgRepeat',
  'leafletCenter',
  'leafletZoom',
  'leafletUseRadius',
  'leafletRadiusH',
  'leafletUnitH',
  'leafletRadiusV',
  'leafletUnitV',
  'leafletSnapshot',
];

export function mergeMapConflict(
  baseMap: NetworkMap,
  localMap: NetworkMap,
  latestMap: NetworkMap
): NetworkMap {
  const mergedMeta: Record<string, any> = {};
  for (const key of MERGE_METADATA_KEYS) {
    const baseVal = (baseMap as any)[key];
    const localVal = (localMap as any)[key];
    const latestVal = (latestMap as any)[key];
    if (JSON.stringify(baseVal) !== JSON.stringify(localVal)) {
      mergedMeta[key] = localVal;
    } else if (latestVal !== undefined) {
      mergedMeta[key] = latestVal;
    }
  }

  const baseImages: Array<{ id: string }> = Array.isArray((baseMap as any).images) ? (baseMap as any).images : [];
  const localImages: Array<{ id: string }> = Array.isArray((localMap as any).images) ? (localMap as any).images : [];
  const latestImages: Array<{ id: string }> = Array.isArray((latestMap as any).images) ? (latestMap as any).images : [];
  const hasAnyImages = baseImages.length > 0 || localImages.length > 0 || latestImages.length > 0;

  return {
    ...latestMap,
    ...mergedMeta,
    nodes: mergeEntityArray(baseMap.nodes || [], localMap.nodes || [], latestMap.nodes || []),
    links: mergeEntityArray(baseMap.links || [], localMap.links || [], latestMap.links || []),
    notes: mergeEntityArray(baseMap.notes || [], localMap.notes || [], latestMap.notes || []),
    zones: mergeEntityArray(baseMap.zones || [], localMap.zones || [], latestMap.zones || []),
    ...(hasAnyImages
      ? { images: mergeEntityArray(baseImages, localImages, latestImages) }
      : {}),
    revision: latestMap.revision,
    updatedAt: latestMap.updatedAt,
  } as NetworkMap;
}
