import { EquipmentShape, PonPortSide } from '../types';

export interface NodeDimensions {
  width: number;
  height: number;
}

export interface ShapeLayoutMetrics extends NodeDimensions {
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  minWidth: number;
  minHeight: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export const NODE_TEXT_MAX_WIDTH = 340;
export const NODE_UPS_TEXT_MAX_WIDTH = 200;
export const NODE_COMPACT_TEXT_MAX_WIDTH = 340;
export const COMPACT_ZOOM_THRESHOLD = 0.35;
export const DEEP_ZOOM_NODE_LOD_THRESHOLD = 0.35;
export const FAR_ZOOM_LOD_THRESHOLD = 0.5;
export const MIN_NODE_SCREEN_SCALE = 0.35;
export const MAX_NODE_COUNTER_SCALE = 1.5;
export const NODE_LABEL_FONT = '600 12px ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
export const NODE_META_FONT = '400 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
export const NODE_TAG_FONT = '500 10px ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

/**
 * Returns zoom-responsive presentation parameters matching Mikrotik The Dude UX:
 * - Preserves full 1.0x node layout & linear canvas transform scaling for all zoom >= 0.35x.
 * - Enables deep zoom-out LOD (hide secondary IP text & cap min clickable node size) only below 0.35x zoom.
 * - Hides link port badges below 0.5x zoom (semantic LOD).
 * - Compensates SVG link stroke/dash sizing when zoomed out.
 */
export function getZoomPresentationMetrics(zoom: number): {
  isCompact: boolean;
  isFarZoom: boolean;
  hideLinkBadges: boolean;
  nodeScale: number;
  strokeZoomFactor: number;
} {
  const safeZoom = Math.max(0.1, zoom || 1);
  const isCompact = safeZoom < DEEP_ZOOM_NODE_LOD_THRESHOLD;
  const isFarZoom = safeZoom < FAR_ZOOM_LOD_THRESHOLD;
  const hideLinkBadges = isFarZoom;
  const nodeScale =
    safeZoom < MIN_NODE_SCREEN_SCALE
      ? Math.min(MAX_NODE_COUNTER_SCALE, MIN_NODE_SCREEN_SCALE / safeZoom)
      : 1;
  const strokeZoomFactor = safeZoom < 1 ? Math.min(6, 1 / safeZoom) : 1;
  return { isCompact, isFarZoom, hideLinkBadges, nodeScale, strokeZoomFactor };
}

const SVG_SHAPES = new Set<EquipmentShape>(['cloud', 'cloud-x2', 'cloud-x3', 'rhombus', 'trapezoid', 'parallelogram', 'hexagon']);

export const isSvgNodeShape = (shape?: EquipmentShape | string): boolean => {
  return !!shape && SVG_SHAPES.has(shape as EquipmentShape);
};

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx !== undefined) return cachedMeasureCtx;
  if (typeof document === 'undefined') {
    cachedMeasureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    cachedMeasureCtx = canvas.getContext('2d');
  } catch {
    cachedMeasureCtx = null;
  }
  return cachedMeasureCtx;
}

/**
 * Measures the rendered pixel width of a single line of text using Canvas 2D metrics,
 * falling back to a conservative character-width estimate in non-DOM environments.
 */
export function measureTextWidth(text: string, font: string = NODE_LABEL_FONT): number {
  if (!text) return 0;
  const ctx = getMeasureContext();
  if (ctx) {
    ctx.font = font;
    return ctx.measureText(text).width;
  }
  const avgChar = font.includes('10px') ? 6.2 : 7.2;
  return text.length * avgChar;
}

/**
 * Formats a UPS node subtitle as `<Type> • <V>V (<Ah>Ah / <Wh>Wh)`,
 * omitting any empty optional parts cleanly.
 */
export function formatUpsSubtitle(
  upsType?: string,
  upsVoltage?: string,
  upsCapacityAh?: string,
  upsCapacityWh?: string
): string {
  const typePart = (upsType || '').trim();
  const rawVoltage = (upsVoltage || '').trim().replace(/v$/i, '').trim();
  const voltPart = rawVoltage ? `${rawVoltage}V` : '';

  const rawAh = (upsCapacityAh || '').trim().replace(/ah$/i, '').trim();
  const rawWh = (upsCapacityWh || '').trim().replace(/wh$/i, '').trim();
  const capParts: string[] = [];
  if (rawAh) capParts.push(`${rawAh}Ah`);
  if (rawWh) capParts.push(`${rawWh}Wh`);
  const capPart = capParts.length > 0 ? `(${capParts.join(' / ')})` : '';

  const powerPart = [voltPart, capPart].filter(Boolean).join(' ');
  return [typePart, powerPart].filter(Boolean).join(' • ');
}

/**
 * Returns the midpoint anchor on a specific side of a rectangular bounding box.
 */
export function getSideAnchorPoint(
  side: PonPortSide,
  x: number,
  y: number,
  width: number,
  height: number
): Point2D {
  switch (side) {
    case 'top':
      return { x: x + width / 2, y };
    case 'bottom':
      return { x: x + width / 2, y: y + height };
    case 'left':
      return { x, y: y + height / 2 };
    case 'right':
    default:
      return { x: x + width, y: y + height / 2 };
  }
}

/**
 * Estimates the natural inner content dimensions (icon + label/client/IP + ping + status dot)
 * before the DOM ResizeObserver reports exact layout measurements.
 */
export function estimateNodeContentSize(params: {
  displayName: string;
  ip?: string;
  isClientNode: boolean;
  clientLabel?: string;
  showPingMs: boolean;
  pingMs?: number;
  showStatusDot: boolean;
  isDown: boolean;
  compact?: boolean;
  isUps?: boolean;
}): { contentWidth: number; contentHeight: number } {
  const {
    displayName,
    ip,
    isClientNode,
    clientLabel = '(Користувач)',
    showPingMs,
    pingMs,
    showStatusDot,
    isDown,
    compact = false,
    isUps = false,
  } = params;

  const maxLabelW = isUps ? NODE_UPS_TEXT_MAX_WIDTH : NODE_TEXT_MAX_WIDTH;
  const rawLabelWidth = measureTextWidth(displayName, NODE_LABEL_FONT);
  const wrappedLines =
    rawLabelWidth > maxLabelW
      ? Math.min(2, Math.ceil(rawLabelWidth / maxLabelW))
      : 1;
  const labelWidth = Math.min(maxLabelW, rawLabelWidth);
  const labelHeight = wrappedLines * 15;

  const showClient = !compact && isClientNode;
  const showIp = !compact && !!ip;

  const clientWidth = showClient ? measureTextWidth(clientLabel, NODE_TAG_FONT) : 0;
  const clientHeight = showClient ? 13 : 0;

  const ipWidth = showIp && ip ? measureTextWidth(ip, NODE_META_FONT) : 0;
  const ipHeight = showIp ? 15 : 0;

  const textColWidth = Math.max(labelWidth, clientWidth, ipWidth);
  const textColHeight = labelHeight + clientHeight + ipHeight;

  const iconWidth = 14 + 8; // 14px icon + 8px gap
  const pingTextWidth = !compact && showPingMs && pingMs !== undefined
    ? measureTextWidth(`${pingMs}ms`, NODE_META_FONT)
    : 0;
  const dotSize = showStatusDot ? (isDown ? 22 : 5) : 0;

  const rightGroupWidth =
    (pingTextWidth > 0 ? pingTextWidth : 0) +
    (pingTextWidth > 0 && dotSize > 0 ? 8 : 0) +
    dotSize;

  const contentWidth = Math.ceil(
    iconWidth +
    textColWidth +
    (rightGroupWidth > 0 ? 10 + rightGroupWidth : 0)
  );
  const contentHeight = Math.max(20, dotSize, textColHeight);

  return { contentWidth, contentHeight };
}

/**
 * Returns fixed padding & minimum bounds for CSS-sized shapes (`rectangle`, `oval`,
 * `hexagon`, `trapezoid`, `parallelogram`), and exact computed dimensions for
 * ratio-dependent SVG shapes (`cloud`, `rhombus`).
 */
export function getShapeLayoutMetrics(
  shape: EquipmentShape | undefined,
  contentWidth: number,
  contentHeight: number,
  _compact: boolean = false,
  isUps: boolean = false
): ShapeLayoutMetrics {
  if (isUps) {
    const paddingLeft = 12;
    const paddingRight = 12;
    const paddingTop = 10;
    const paddingBottom = 10;
    const minWidth = 128;
    const minHeight = 52;
    return {
      paddingTop,
      paddingRight,
      paddingBottom,
      paddingLeft,
      minWidth,
      minHeight,
      width: Math.max(minWidth, Math.ceil(contentWidth + paddingLeft + paddingRight)),
      height: Math.max(minHeight, Math.ceil(contentHeight + paddingTop + paddingBottom)),
    };
  }
  switch (shape) {
    case 'oval': {
      const paddingLeft = 24;
      const paddingRight = 24;
      const paddingTop = 10;
      const paddingBottom = 10;
      const minWidth = 180;
      const minHeight = 46;
      return {
        paddingTop,
        paddingRight,
        paddingBottom,
        paddingLeft,
        minWidth,
        minHeight,
        width: Math.max(minWidth, Math.ceil(contentWidth + paddingLeft + paddingRight)),
        height: Math.max(minHeight, Math.ceil(contentHeight + paddingTop + paddingBottom)),
      };
    }

    case 'hexagon': {
      const paddingLeft = 32;
      const paddingRight = 32;
      const paddingTop = 10;
      const paddingBottom = 10;
      const minWidth = 190;
      const minHeight = 48;
      return {
        paddingTop,
        paddingRight,
        paddingBottom,
        paddingLeft,
        minWidth,
        minHeight,
        width: Math.max(minWidth, Math.ceil(contentWidth + paddingLeft + paddingRight)),
        height: Math.max(minHeight, Math.ceil(contentHeight + paddingTop + paddingBottom)),
      };
    }

    case 'trapezoid': {
      const paddingLeft = 28;
      const paddingRight = 28;
      const paddingTop = 10;
      const paddingBottom = 10;
      const minWidth = 180;
      const minHeight = 46;
      return {
        paddingTop,
        paddingRight,
        paddingBottom,
        paddingLeft,
        minWidth,
        minHeight,
        width: Math.max(minWidth, Math.ceil(contentWidth + paddingLeft + paddingRight)),
        height: Math.max(minHeight, Math.ceil(contentHeight + paddingTop + paddingBottom)),
      };
    }

    case 'parallelogram': {
      const paddingLeft = 28;
      const paddingRight = 28;
      const paddingTop = 10;
      const paddingBottom = 10;
      const minWidth = 180;
      const minHeight = 46;
      return {
        paddingTop,
        paddingRight,
        paddingBottom,
        paddingLeft,
        minWidth,
        minHeight,
        width: Math.max(minWidth, Math.ceil(contentWidth + paddingLeft + paddingRight)),
        height: Math.max(minHeight, Math.ceil(contentHeight + paddingTop + paddingBottom)),
      };
    }

    case 'cloud': {
      const minWidth = 210;
      const minHeight = 68;
      // Cloud interior spans [18%..82%] horizontally (64%) and [28%..86%] vertically (58%)
      const width = Math.max(minWidth, Math.ceil(contentWidth / 0.64) + 12);
      const height = Math.max(minHeight, Math.ceil(contentHeight / 0.56) + 8);
      const padX = Math.max(34, Math.floor((width - contentWidth) / 2));
      const paddingTop = Math.max(18, Math.round(height * 0.28));
      const paddingBottom = Math.max(10, Math.round(height * 0.14));
      return {
        paddingTop,
        paddingRight: padX,
        paddingBottom,
        paddingLeft: padX,
        minWidth,
        minHeight,
        width,
        height,
      };
    }

    case 'cloud-x2': {
      const minWidth = 420;
      const minHeight = 136;
      const width = Math.max(minWidth, Math.ceil(contentWidth / 0.64) * 2 + 24);
      const height = Math.max(minHeight, Math.ceil(contentHeight / 0.56) * 2 + 16);
      const padX = Math.max(68, Math.floor((width - contentWidth) / 2));
      const paddingTop = Math.max(36, Math.round(height * 0.28));
      const paddingBottom = Math.max(20, Math.round(height * 0.14));
      return {
        paddingTop,
        paddingRight: padX,
        paddingBottom,
        paddingLeft: padX,
        minWidth,
        minHeight,
        width,
        height,
      };
    }

    case 'cloud-x3': {
      const minWidth = 630;
      const minHeight = 204;
      const width = Math.max(minWidth, Math.ceil(contentWidth / 0.64) * 3 + 36);
      const height = Math.max(minHeight, Math.ceil(contentHeight / 0.56) * 3 + 24);
      const padX = Math.max(102, Math.floor((width - contentWidth) / 2));
      const paddingTop = Math.max(54, Math.round(height * 0.28));
      const paddingBottom = Math.max(30, Math.round(height * 0.14));
      return {
        paddingTop,
        paddingRight: padX,
        paddingBottom,
        paddingLeft: padX,
        minWidth,
        minHeight,
        width,
        height,
      };
    }

    case 'rhombus': {
      const minWidth = 220;
      const minHeight = 76;
      // Inscribed rectangle guarantee: Cw/(W-5) + Ch/(H-5) <= 0.91
      const width = Math.max(minWidth, Math.ceil(contentWidth * 1.80) + 10);
      const height = Math.max(minHeight, Math.ceil(contentHeight * 2.80) + 10);
      const padX = Math.max(40, Math.floor((width - contentWidth) / 2));
      const padY = Math.max(20, Math.floor((height - contentHeight) / 2));
      return {
        paddingTop: padY,
        paddingRight: padX,
        paddingBottom: padY,
        paddingLeft: padX,
        minWidth,
        minHeight,
        width,
        height,
      };
    }

    case 'rectangle':
    default: {
      const paddingLeft = 16;
      const paddingRight = 16;
      const paddingTop = 8;
      const paddingBottom = 8;
      const minWidth = 160;
      const minHeight = 42;
      return {
        paddingTop,
        paddingRight,
        paddingBottom,
        paddingLeft,
        minWidth,
        minHeight,
        width: Math.max(minWidth, Math.ceil(contentWidth + paddingLeft + paddingRight)),
        height: Math.max(minHeight, Math.ceil(contentHeight + paddingTop + paddingBottom)),
      };
    }
  }
}

type CubicSegment = [Point2D, Point2D, Point2D, Point2D];

function getCloudNormalizedSegments(): CubicSegment[] {
  return [
    [{ x: 0.20, y: 0.34 }, { x: 0.20, y: 0.14 }, { x: 0.40, y: 0.10 }, { x: 0.50, y: 0.20 }],
    [{ x: 0.50, y: 0.20 }, { x: 0.60, y: 0.10 }, { x: 0.80, y: 0.14 }, { x: 0.80, y: 0.34 }],
    [{ x: 0.80, y: 0.34 }, { x: 0.95, y: 0.34 }, { x: 0.99, y: 0.52 }, { x: 0.92, y: 0.66 }],
    [{ x: 0.92, y: 0.66 }, { x: 0.99, y: 0.80 }, { x: 0.88, y: 0.94 }, { x: 0.74, y: 0.93 }],
    [{ x: 0.74, y: 0.93 }, { x: 0.64, y: 0.99 }, { x: 0.36, y: 0.99 }, { x: 0.26, y: 0.93 }],
    [{ x: 0.26, y: 0.93 }, { x: 0.12, y: 0.94 }, { x: 0.01, y: 0.80 }, { x: 0.08, y: 0.66 }],
    [{ x: 0.08, y: 0.66 }, { x: 0.01, y: 0.52 }, { x: 0.05, y: 0.34 }, { x: 0.20, y: 0.34 }],
  ];
}

/**
 * Returns the exact pixel polygon vertices for polygonal SVG shapes in [0..w, 0..h].
 */
export function getShapePolygonVertices(shape: EquipmentShape, w: number, h: number): Point2D[] {
  const inset = 2.5;
  switch (shape) {
    case 'rhombus':
      return [
        { x: w / 2, y: inset },
        { x: w - inset, y: h / 2 },
        { x: w / 2, y: h - inset },
        { x: inset, y: h / 2 },
      ];
    case 'trapezoid': {
      const slant = Math.min(22, Math.round(h * 0.35));
      return [
        { x: slant, y: inset },
        { x: w - slant, y: inset },
        { x: w - inset, y: h - inset },
        { x: inset, y: h - inset },
      ];
    }
    case 'parallelogram': {
      const skew = Math.min(20, Math.round(h * 0.35));
      return [
        { x: skew, y: inset },
        { x: w - inset, y: inset },
        { x: w - skew, y: h - inset },
        { x: inset, y: h - inset },
      ];
    }
    case 'hexagon': {
      const chamfer = Math.min(26, Math.round(h * 0.42));
      return [
        { x: chamfer, y: inset },
        { x: w - chamfer, y: inset },
        { x: w - inset, y: h / 2 },
        { x: w - chamfer, y: h - inset },
        { x: chamfer, y: h - inset },
        { x: inset, y: h / 2 },
      ];
    }
    case 'cloud':
    case 'cloud-x2':
    case 'cloud-x3': {
      const segments = getCloudNormalizedSegments();
      const pts: Point2D[] = [];
      const steps = 5;
      for (const [p0, p1, p2, p3] of segments) {
        for (let i = 0; i < steps; i++) {
          const s = i / steps;
          const u = 1 - s;
          const nx =
            u * u * u * p0.x +
            3 * u * u * s * p1.x +
            3 * u * s * s * p2.x +
            s * s * s * p3.x;
          const ny =
            u * u * u * p0.y +
            3 * u * u * s * p1.y +
            3 * u * s * s * p2.y +
            s * s * s * p3.y;
          pts.push({ x: nx * w, y: ny * h });
        }
      }
      return pts;
    }
    default:
      return [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
      ];
  }
}

/**
 * Generates an SVG `<path d="...">` string in exact pixel coordinates `[0..w, 0..h]`.
 */
export function getShapeSvgPath(shape: EquipmentShape, w: number, h: number): string {
  if (shape === 'cloud' || shape === 'cloud-x2' || shape === 'cloud-x3') {
    const fmt = (pt: Point2D) => `${(pt.x * w).toFixed(1)},${(pt.y * h).toFixed(1)}`;
    const segs = getCloudNormalizedSegments();
    const parts = [`M ${fmt(segs[0][0])}`];
    for (const [, p1, p2, p3] of segs) {
      parts.push(`C ${fmt(p1)} ${fmt(p2)} ${fmt(p3)}`);
    }
    parts.push('Z');
    return parts.join(' ');
  }

  const verts = getShapePolygonVertices(shape, w, h);
  return verts
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(' ') + ' Z';
}

function intersectRayPolygon(dx: number, dy: number, vertices: Point2D[], cx: number, cy: number): Point2D {
  let bestT = Infinity;

  for (let i = 0; i < vertices.length; i++) {
    const p1 = { x: vertices[i].x - cx, y: vertices[i].y - cy };
    const next = vertices[(i + 1) % vertices.length];
    const p2 = { x: next.x - cx, y: next.y - cy };

    const ex = p2.x - p1.x;
    const ey = p2.y - p1.y;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-9) continue;

    const t = (p1.x * ey - p1.y * ex) / denom;
    const u = (p1.x * dy - p1.y * dx) / denom;

    if (t >= 0 && u >= -1e-5 && u <= 1 + 1e-5 && t < bestT) {
      bestT = t;
    }
  }

  if (!Number.isFinite(bestT)) {
    return { x: cx, y: cy };
  }

  return {
    x: cx + bestT * dx,
    y: cy + bestT * dy,
  };
}

/**
 * Computes the exact border-intersection anchor point for a node shape of size `(width, height)`
 * along the ray from the node center `(nx + width/2, ny + height/2)` toward `targetPt`.
 */
export function getShapeBorderAnchor(
  shape: EquipmentShape | undefined,
  nx: number,
  ny: number,
  width: number,
  height: number,
  targetPt: Point2D
): Point2D {
  const cx = nx + width / 2;
  const cy = ny + height / 2;
  const dx = targetPt.x - cx;
  const dy = targetPt.y - cy;

  if (Math.hypot(dx, dy) < 0.1) {
    return { x: cx, y: cy };
  }

  const a = width / 2;
  const b = height / 2;

  if (shape === 'oval') {
    if (width >= height) {
      const r = b;
      const s = Math.max(0, a - r);
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);

      if (ady > 1e-6) {
        const tFlat = r / ady;
        if (tFlat * adx <= s + 1e-4) {
          return { x: cx + tFlat * dx, y: cy + tFlat * dy };
        }
      }

      const A = dx * dx + dy * dy;
      const B = -2 * s * adx;
      const C = s * s - r * r;
      const disc = Math.max(0, B * B - 4 * A * C);
      const t = (-B + Math.sqrt(disc)) / (2 * A);
      return { x: cx + t * dx, y: cy + t * dy };
    }

    const r = a;
    const s = Math.max(0, b - r);
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    if (adx > 1e-6) {
      const tFlat = r / adx;
      if (tFlat * ady <= s + 1e-4) {
        return { x: cx + tFlat * dx, y: cy + tFlat * dy };
      }
    }
    const A = dx * dx + dy * dy;
    const B = -2 * s * ady;
    const C = s * s - r * r;
    const disc = Math.max(0, B * B - 4 * A * C);
    const t = (-B + Math.sqrt(disc)) / (2 * A);
    return { x: cx + t * dx, y: cy + t * dy };
  }

  if (shape === 'rhombus' || shape === 'hexagon' || shape === 'trapezoid' || shape === 'parallelogram' || shape === 'cloud' || shape === 'cloud-x2' || shape === 'cloud-x3') {
    const vertices = getShapePolygonVertices(shape, width, height);
    const pt = intersectRayPolygon(dx, dy, vertices, a, b);
    return { x: nx + pt.x, y: ny + pt.y };
  }

  // Rounded rectangle (`rounded-xl`, r = 12px)
  const r = Math.min(12, a, b);
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const tX = adx > 1e-6 ? a / adx : Infinity;
  const tY = ady > 1e-6 ? b / ady : Infinity;
  let t = Math.min(tX, tY);

  const hx = t * adx;
  const hy = t * ady;
  const sx = a - r;
  const sy = b - r;
  if (hx > sx && hy > sy && r > 0) {
    const A = dx * dx + dy * dy;
    const B = -2 * (sx * adx + sy * ady);
    const C = sx * sx + sy * sy - r * r;
    const disc = Math.max(0, B * B - 4 * A * C);
    t = (-B + Math.sqrt(disc)) / (2 * A);
  }

  return { x: cx + t * dx, y: cy + t * dy };
}

function isPointInPolygon(pt: Point2D, vertices: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestPointOnPolygon(pt: Point2D, vertices: Point2D[]): Point2D {
  let bestPt = vertices[0];
  let bestDistSq = Infinity;

  for (let i = 0; i < vertices.length; i++) {
    const p1 = vertices[i];
    const p2 = vertices[(i + 1) % vertices.length];
    const ex = p2.x - p1.x;
    const ey = p2.y - p1.y;
    const lenSq = ex * ex + ey * ey;
    const u = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((pt.x - p1.x) * ex + (pt.y - p1.y) * ey) / lenSq)) : 0;
    const candX = p1.x + u * ex;
    const candY = p1.y + u * ey;
    const dSq = (pt.x - candX) * (pt.x - candX) + (pt.y - candY) * (pt.y - candY);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestPt = { x: candX, y: candY };
    }
  }

  return bestPt;
}

/**
 * Snaps `targetPt` to the closest perimeter edge point of the shape at `(nx, ny, width, height)`.
 * Falls back to ray-from-center contour intersection when `targetPt` lies inside the shape.
 */
export function getClosestPerimeterAnchor(
  shape: EquipmentShape | undefined,
  nx: number,
  ny: number,
  width: number,
  height: number,
  targetPt: Point2D
): Point2D {
  const cx = nx + width / 2;
  const cy = ny + height / 2;
  const a = width / 2;
  const b = height / 2;
  const px = targetPt.x - cx;
  const py = targetPt.y - cy;

  if (shape === 'oval') {
    if (width >= height) {
      const r = b;
      const s = Math.max(0, a - r);
      const qx = Math.max(-s, Math.min(s, px));
      const vx = px - qx;
      const vy = py;
      const len = Math.hypot(vx, vy);
      if (len > r + 1e-4) {
        return { x: cx + qx + (vx / len) * r, y: cy + (vy / len) * r };
      }
      return getShapeBorderAnchor(shape, nx, ny, width, height, targetPt);
    }

    const r = a;
    const s = Math.max(0, b - r);
    const qy = Math.max(-s, Math.min(s, py));
    const vx = px;
    const vy = py - qy;
    const len = Math.hypot(vx, vy);
    if (len > r + 1e-4) {
      return { x: cx + (vx / len) * r, y: cy + qy + (vy / len) * r };
    }
    return getShapeBorderAnchor(shape, nx, ny, width, height, targetPt);
  }

  if (shape === 'rhombus' || shape === 'hexagon' || shape === 'trapezoid' || shape === 'parallelogram' || shape === 'cloud' || shape === 'cloud-x2' || shape === 'cloud-x3') {
    const localVertices = getShapePolygonVertices(shape, width, height);
    const localTarget = { x: targetPt.x - nx, y: targetPt.y - ny };
    if (isPointInPolygon(localTarget, localVertices)) {
      return getShapeBorderAnchor(shape, nx, ny, width, height, targetPt);
    }
    const closest = closestPointOnPolygon(localTarget, localVertices);
    return { x: nx + closest.x, y: ny + closest.y };
  }

  // Rounded rectangle (`rounded-xl`, r = 12px)
  const r = Math.min(12, a, b);
  const sx = Math.max(0, a - r);
  const sy = Math.max(0, b - r);
  const qx = Math.max(-sx, Math.min(sx, px));
  const qy = Math.max(-sy, Math.min(sy, py));
  const vx = px - qx;
  const vy = py - qy;
  const len = Math.hypot(vx, vy);
  if (len > r + 1e-4) {
    return { x: cx + qx + (vx / len) * r, y: cy + qy + (vy / len) * r };
  }
  return getShapeBorderAnchor(shape, nx, ny, width, height, targetPt);
}

/**
 * Computes mutually snapped closest-perimeter endpoints `(startPt, endPt)` between two shapes
 * so links never cross inside custom contours (rhombus, cloud, capsule, etc.).
 */
export function getShapeBoundaryPair(
  from: { shape: EquipmentShape | undefined; x: number; y: number; width: number; height: number },
  to: { shape: EquipmentShape | undefined; x: number; y: number; width: number; height: number }
): { startPt: Point2D; endPt: Point2D } {
  const fromCenter = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const toCenter = { x: to.x + to.width / 2, y: to.y + to.height / 2 };

  let startPt = getClosestPerimeterAnchor(from.shape, from.x, from.y, from.width, from.height, toCenter);
  let endPt = getClosestPerimeterAnchor(to.shape, to.x, to.y, to.width, to.height, startPt);

  for (let iter = 0; iter < 2; iter++) {
    startPt = getClosestPerimeterAnchor(from.shape, from.x, from.y, from.width, from.height, endPt);
    endPt = getClosestPerimeterAnchor(to.shape, to.x, to.y, to.width, to.height, startPt);
  }

  // Guard against degenerate overlapping nodes
  if (Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y) < 0.5) {
    startPt = getShapeBorderAnchor(from.shape, from.x, from.y, from.width, from.height, toCenter);
    endPt = getShapeBorderAnchor(to.shape, to.x, to.y, to.width, to.height, fromCenter);
  }

  return { startPt, endPt };
}

/**
 * Returns the local coordinates `{ x, y }` for the node's bottom connection handle,
 * aligned directly to the bottom border of the resized shape.
 */
export function getBottomHandlePosition(
  shape: EquipmentShape | undefined,
  width: number,
  height: number
): Point2D {
  if (shape === 'rhombus' || shape === 'hexagon' || shape === 'trapezoid' || shape === 'parallelogram') {
    return { x: width / 2, y: height - 2.5 };
  }
  if (shape === 'cloud' || shape === 'cloud-x2' || shape === 'cloud-x3') {
    return { x: width / 2, y: height * 0.975 };
  }
  return { x: width / 2, y: height };
}

