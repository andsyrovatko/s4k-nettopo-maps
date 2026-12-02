import { BottomRowAlign, MapBackgroundRepeatConfig } from '../types';

export interface BgRepeatTileRect {
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComputedRepeatLayout {
  totalWidth: number;
  totalHeight: number;
  tiles: BgRepeatTileRect[];
  isMultiTile: boolean;
  fillColor: string;
  config: MapBackgroundRepeatConfig;
}

export const DEFAULT_BG_REPEAT: MapBackgroundRepeatConfig = {
  repeatRight: 0,
  gapX: 20,
  repeatDown: 0,
  bottomRowCount: 1,
  bottomRowAlign: 'left',
  bottomRowOffsetX: 0,
  gapY: 20,
  fillMode: 'auto',
  fillColor: '#ffffff',
};

const VALID_ALIGNS = new Set<BottomRowAlign>(['left', 'center', 'right', 'custom']);
const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function clampNum(val: unknown, min: number, max: number, fallback: number, round = false): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(min, num));
  return round ? Math.round(clamped) : clamped;
}

export function normalizeBgRepeat(raw?: Partial<MapBackgroundRepeatConfig> | null): MapBackgroundRepeatConfig {
  const repeatRight = clampNum(raw?.repeatRight, 0, 10, DEFAULT_BG_REPEAT.repeatRight, true);
  const topCols = 1 + repeatRight;
  const gapX = clampNum(raw?.gapX, 0, 5000, DEFAULT_BG_REPEAT.gapX);
  const repeatDown = clampNum(raw?.repeatDown, 0, 5, DEFAULT_BG_REPEAT.repeatDown, true);
  const bottomRowCount = clampNum(raw?.bottomRowCount, 1, topCols, topCols, true);
  const bottomRowAlign: BottomRowAlign = VALID_ALIGNS.has(raw?.bottomRowAlign as BottomRowAlign)
    ? (raw!.bottomRowAlign as BottomRowAlign)
    : DEFAULT_BG_REPEAT.bottomRowAlign;
  const bottomRowOffsetX = clampNum(raw?.bottomRowOffsetX, -20000, 20000, DEFAULT_BG_REPEAT.bottomRowOffsetX);
  const gapY = clampNum(raw?.gapY, 0, 5000, DEFAULT_BG_REPEAT.gapY);
  const fillMode: 'auto' | 'custom' = raw?.fillMode === 'custom' ? 'custom' : 'auto';
  const rawColor = typeof raw?.fillColor === 'string' ? raw.fillColor.trim() : '';
  const fillColor = HEX_COLOR_RE.test(rawColor) ? rawColor.toLowerCase() : DEFAULT_BG_REPEAT.fillColor;

  return {
    repeatRight,
    gapX,
    repeatDown,
    bottomRowCount,
    bottomRowAlign,
    bottomRowOffsetX,
    gapY,
    fillMode,
    fillColor,
  };
}

export function computeRepeatLayout(
  rawTileW: number,
  rawTileH: number,
  rawCfg?: Partial<MapBackgroundRepeatConfig> | null,
  scaleFactor = 1
): ComputedRepeatLayout {
  const config = normalizeBgRepeat(rawCfg);
  const safeScale = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  const w = Math.max(1, (Number.isFinite(rawTileW) && rawTileW > 0 ? rawTileW : 3200) * safeScale);
  const h = Math.max(1, (Number.isFinite(rawTileH) && rawTileH > 0 ? rawTileH : 1800) * safeScale);
  const gx = config.gapX * safeScale;
  const gy = config.gapY * safeScale;
  const offX = config.bottomRowOffsetX * safeScale;

  const cols = 1 + config.repeatRight;
  const rows = 1 + config.repeatDown;
  const mainRowWidth = cols * w + Math.max(0, cols - 1) * gx;

  const tiles: BgRepeatTileRect[] = [];
  for (let r = 0; r < rows; r++) {
    const isBottomRow = rows > 1 && r === rows - 1;
    const rowCols = isBottomRow ? Math.min(cols, Math.max(1, config.bottomRowCount)) : cols;
    const rowWidth = rowCols * w + Math.max(0, rowCols - 1) * gx;

    let baseRowX = 0;
    if (isBottomRow) {
      if (config.bottomRowAlign === 'left') {
        baseRowX = offX;
      } else if (config.bottomRowAlign === 'center') {
        baseRowX = (mainRowWidth - rowWidth) / 2 + offX;
      } else if (config.bottomRowAlign === 'right') {
        baseRowX = mainRowWidth - rowWidth + offX;
      } else {
        baseRowX = offX;
      }
    }

    const rowY = r * (h + gy);
    for (let c = 0; c < rowCols; c++) {
      tiles.push({
        row: r,
        col: c,
        x: baseRowX + c * (w + gx),
        y: rowY,
        width: w,
        height: h,
      });
    }
  }

  let minX = 0;
  let maxX = mainRowWidth;
  for (const tile of tiles) {
    if (tile.x < minX) minX = tile.x;
    if (tile.x + tile.width > maxX) maxX = tile.x + tile.width;
  }

  if (minX < 0) {
    const shiftX = -minX;
    for (const tile of tiles) {
      tile.x += shiftX;
    }
  }

  const totalWidth = Math.max(1, maxX - minX);
  const totalHeight = Math.max(1, rows * h + Math.max(0, rows - 1) * gy);

  return {
    totalWidth,
    totalHeight,
    tiles,
    isMultiTile: config.repeatRight > 0 || config.repeatDown > 0,
    fillColor: config.fillColor,
    config,
  };
}

function toHexByte(v: number): string {
  return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
}

export function resolveImageUrl(imageUrl: string): string {
  if (!imageUrl) return '';
  if (imageUrl.startsWith('data:') || imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
    return imageUrl;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    const relativePath = imageUrl.startsWith('/') ? imageUrl : `/${imageUrl}`;
    return `${window.location.origin}${relativePath}`;
  }
  return imageUrl;
}

export async function detectImageCornerColor(imageUrl: string): Promise<string | null> {
  if (typeof document === 'undefined' || !imageUrl) return null;
  const src = resolveImageUrl(imageUrl);
  if (!src) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        if (!natW || !natH) {
          resolve(null);
          return;
        }

        const scale = Math.min(1, 512 / Math.max(natW, natH));
        const w = Math.max(10, Math.round(natW * scale));
        const h = Math.max(10, Math.round(natH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }

        ctx.drawImage(img, 0, 0, w, h);
        const inset = w >= 12 && h >= 12 ? 1 : 0;
        const block = 5;
        const corners = [
          { x0: inset, y0: inset },
          { x0: Math.max(0, w - inset - block), y0: inset },
          { x0: inset, y0: Math.max(0, h - inset - block) },
          { x0: Math.max(0, w - inset - block), y0: Math.max(0, h - inset - block) },
        ];

        const buckets = new Map<number, { count: number; rSum: number; gSum: number; bSum: number }>();

        for (const corner of corners) {
          const sampleW = Math.min(block, w - corner.x0);
          const sampleH = Math.min(block, h - corner.y0);
          if (sampleW <= 0 || sampleH <= 0) continue;
          const data = ctx.getImageData(corner.x0, corner.y0, sampleW, sampleH).data;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const a = data[i + 3];
            if (a < 128) continue;

            const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
            const existing = buckets.get(key);
            if (existing) {
              existing.count += 1;
              existing.rSum += r;
              existing.gSum += g;
              existing.bSum += b;
            } else {
              buckets.set(key, { count: 1, rSum: r, gSum: g, bSum: b });
            }
          }
        }

        if (buckets.size === 0) {
          resolve(null);
          return;
        }

        let best: { count: number; rSum: number; gSum: number; bSum: number } | null = null;
        for (const bucket of buckets.values()) {
          if (!best || bucket.count > best.count) {
            best = bucket;
          }
        }

        if (!best || best.count === 0) {
          resolve(null);
          return;
        }

        const avgR = best.rSum / best.count;
        const avgG = best.gSum / best.count;
        const avgB = best.bSum / best.count;
        resolve(`#${toHexByte(avgR)}${toHexByte(avgG)}${toHexByte(avgB)}`);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
