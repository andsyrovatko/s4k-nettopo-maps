export interface Rect2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface NodeObstacleRect extends Rect2D {
  id: string;
}

export interface BadgeLayoutLinkInput {
  linkId: string;
  points: Array<{ x: number; y: number }>;
  fromNodeId?: string;
  toNodeId?: string;
  waypoints?: Array<{ x: number; y: number }>;
  fullWidth: number;
  fullHeight: number;
  compactWidth: number;
  compactHeight: number;
}

export interface PlacedLinkBadge {
  linkId: string;
  x: number;
  y: number;
  t: number;
  isCompact: boolean;
  width: number;
  height: number;
}

export const BADGE_CANDIDATE_T = [0.5, 0.42, 0.58, 0.34, 0.66, 0.25, 0.75];

const NODE_CLEARANCE_PAD = 4;
const BADGE_CLEARANCE_PAD = 3;
const WAYPOINT_CLEARANCE_RADIUS = 9;

interface PolylineSegment {
  p0: { x: number; y: number };
  p1: { x: number; y: number };
  dx: number;
  dy: number;
  len: number;
  startDist: number;
  endDist: number;
}

interface PolylineMetrics {
  segments: PolylineSegment[];
  totalLen: number;
  points: Array<{ x: number; y: number }>;
}

/**
 * Liang-Barsky segment-to-AABB clipping returning normalized entry/exit [t0, t1] within [0, 1],
 * or null if the segment does not intersect the rectangle.
 */
export function clipSegmentToRect(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  rect: Rect2D
): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const p = [-dx, dx, -dy, dy];
  const q = [p0.x - rect.minX, rect.maxX - p0.x, p0.y - rect.minY, rect.maxY - p0.y];

  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] < 0) return null;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  return t0 <= t1 ? [t0, t1] : null;
}

function buildPolylineMetrics(points: Array<{ x: number; y: number }>): PolylineMetrics {
  const segments: PolylineSegment[] = [];
  let totalLen = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) {
      segments.push({
        p0,
        p1,
        dx,
        dy,
        len,
        startDist: totalLen,
        endDist: totalLen + len,
      });
      totalLen += len;
    }
  }
  return { segments, totalLen, points };
}

function samplePolylineAtLength(
  metrics: PolylineMetrics,
  dist: number
): { x: number; y: number; ux: number; uy: number } {
  if (metrics.segments.length === 0) {
    const pt = metrics.points[0] || { x: 0, y: 0 };
    return { x: pt.x, y: pt.y, ux: 1, uy: 0 };
  }
  const clamped = Math.max(0, Math.min(metrics.totalLen, dist));
  for (let i = 0; i < metrics.segments.length; i++) {
    const seg = metrics.segments[i];
    if (clamped <= seg.endDist || i === metrics.segments.length - 1) {
      const ratio = seg.len > 1e-6 ? Math.max(0, Math.min(1, (clamped - seg.startDist) / seg.len)) : 0;
      return {
        x: seg.p0.x + seg.dx * ratio,
        y: seg.p0.y + seg.dy * ratio,
        ux: seg.dx / seg.len,
        uy: seg.dy / seg.len,
      };
    }
  }
  const last = metrics.segments[metrics.segments.length - 1];
  return {
    x: last.p1.x,
    y: last.p1.y,
    ux: last.dx / last.len,
    uy: last.dy / last.len,
  };
}

function computeVisibleSpan(
  metrics: PolylineMetrics,
  fromRect?: Rect2D,
  toRect?: Rect2D
): { sFrom: number; sTo: number; visibleLen: number } {
  const { totalLen, segments } = metrics;
  if (totalLen <= 1e-6 || segments.length === 0) {
    return { sFrom: 0, sTo: 0, visibleLen: 0 };
  }

  let sFrom = 0;
  let sTo = totalLen;

  if (fromRect) {
    for (const seg of segments) {
      const hit = clipSegmentToRect(seg.p0, seg.p1, fromRect);
      if (hit) {
        const exitDist = seg.startDist + hit[1] * seg.len;
        if (exitDist > sFrom) {
          sFrom = exitDist;
        }
      }
    }
  }

  if (toRect) {
    for (const seg of segments) {
      const hit = clipSegmentToRect(seg.p0, seg.p1, toRect);
      if (hit) {
        const enterDist = seg.startDist + hit[0] * seg.len;
        if (enterDist < sTo) {
          sTo = enterDist;
        }
      }
    }
  }

  sFrom = Math.max(0, Math.min(totalLen, sFrom));
  sTo = Math.max(0, Math.min(totalLen, sTo));

  if (sTo > sFrom) {
    return { sFrom, sTo, visibleLen: sTo - sFrom };
  }

  const mid = totalLen / 2;
  return { sFrom: mid, sTo: mid, visibleLen: 0 };
}

function rectOverlapArea(a: Rect2D, b: Rect2D): number {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  if (w <= 0) return 0;
  const h = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  if (h <= 0) return 0;
  return w * h;
}

function makeCenteredRect(x: number, y: number, width: number, height: number, pad = 0): Rect2D {
  const hw = width / 2 + pad;
  const hh = height / 2 + pad;
  return {
    minX: x - hw,
    minY: y - hh,
    maxX: x + hw,
    maxY: y + hh,
  };
}

/**
 * Computes collision-free link badge coordinates along each link's visible segment
 * (outside node perimeters), sliding `t` away from 0.5 to avoid nodes, waypoints, and
 * previously placed badges, and falling back to adaptive compact pill dimensions when
 * the available gap cannot fit a full multi-row badge.
 */
export function computeLinkBadgeLayouts(
  nodeObstacles: NodeObstacleRect[],
  links: BadgeLayoutLinkInput[]
): Map<string, PlacedLinkBadge> {
  const result = new Map<string, PlacedLinkBadge>();
  if (links.length === 0) return result;

  const paddedNodes: NodeObstacleRect[] = nodeObstacles.map((n) => ({
    id: n.id,
    minX: n.minX - NODE_CLEARANCE_PAD,
    minY: n.minY - NODE_CLEARANCE_PAD,
    maxX: n.maxX + NODE_CLEARANCE_PAD,
    maxY: n.maxY + NODE_CLEARANCE_PAD,
  }));

  const paddedNodeById = new Map<string, NodeObstacleRect>();
  for (const n of paddedNodes) {
    paddedNodeById.set(n.id, n);
  }

  const prepared = links.map((lnk, idx) => {
    const metrics = buildPolylineMetrics(lnk.points);
    const fromRect = lnk.fromNodeId ? paddedNodeById.get(lnk.fromNodeId) : undefined;
    const toRect = lnk.toNodeId ? paddedNodeById.get(lnk.toNodeId) : undefined;
    const span = computeVisibleSpan(metrics, fromRect, toRect);
    const wpRects: Rect2D[] = (lnk.waypoints || []).map((wp) => ({
      minX: wp.x - WAYPOINT_CLEARANCE_RADIUS,
      minY: wp.y - WAYPOINT_CLEARANCE_RADIUS,
      maxX: wp.x + WAYPOINT_CLEARANCE_RADIUS,
      maxY: wp.y + WAYPOINT_CLEARANCE_RADIUS,
    }));
    return {
      lnk,
      idx,
      metrics,
      span,
      wpRects,
    };
  });

  // Sort tightly constrained links first so they claim valid spots before longer links slide
  prepared.sort((a, b) => {
    const diff = a.span.visibleLen - b.span.visibleLen;
    return Math.abs(diff) > 1e-3 ? diff : a.idx - b.idx;
  });

  const placedRects: Rect2D[] = [];

  const evaluateCandidate = (x: number, y: number, width: number, height: number, wpRects: Rect2D[]) => {
    const rect = makeCenteredRect(x, y, width, height, 0);
    const paddedForBadges = makeCenteredRect(x, y, width, height, BADGE_CLEARANCE_PAD);

    let nodeOverlap = 0;
    for (const n of paddedNodes) {
      nodeOverlap += rectOverlapArea(rect, n);
    }

    let badgeOverlap = 0;
    for (const prev of placedRects) {
      badgeOverlap += rectOverlapArea(paddedForBadges, prev);
    }

    let wpOverlap = 0;
    for (const wp of wpRects) {
      wpOverlap += rectOverlapArea(rect, wp);
    }

    return { nodeOverlap, badgeOverlap, wpOverlap };
  };

  for (const item of prepared) {
    const { lnk, metrics, span, wpRects } = item;
    let chosen: PlacedLinkBadge | null = null;

    // Pass 1: Attempt Full Badge placement along visible segment
    if (span.visibleLen >= 20) {
      for (const t of BADGE_CANDIDATE_T) {
        const dist = span.sFrom + t * span.visibleLen;
        const sample = samplePolylineAtLength(metrics, dist);
        const ev = evaluateCandidate(sample.x, sample.y, lnk.fullWidth, lnk.fullHeight, wpRects);
        if (ev.nodeOverlap === 0 && ev.badgeOverlap === 0 && ev.wpOverlap === 0) {
          chosen = {
            linkId: lnk.linkId,
            x: sample.x,
            y: sample.y,
            t,
            isCompact: false,
            width: lnk.fullWidth,
            height: lnk.fullHeight,
          };
          break;
        }
      }
    }

    // Pass 2: Fall back to Adaptive Compact Pill when space is tight or full candidates collide
    if (!chosen) {
      for (const t of BADGE_CANDIDATE_T) {
        const dist = span.visibleLen > 0 ? span.sFrom + t * span.visibleLen : metrics.totalLen / 2;
        const sample = samplePolylineAtLength(metrics, dist);
        const ev = evaluateCandidate(sample.x, sample.y, lnk.compactWidth, lnk.compactHeight, wpRects);
        if (ev.nodeOverlap === 0 && ev.badgeOverlap === 0 && ev.wpOverlap === 0) {
          chosen = {
            linkId: lnk.linkId,
            x: sample.x,
            y: sample.y,
            t,
            isCompact: true,
            width: lnk.compactWidth,
            height: lnk.compactHeight,
          };
          break;
        }
      }
    }

    // Fallback scoring (including slight perpendicular nudge) if every candidate still has overlap
    if (!chosen) {
      let bestScore = Infinity;
      const nudgeTs = [0.5, 0.42, 0.58];
      const nudgeDist = lnk.compactHeight / 2 + 8;

      const tryCandidate = (x: number, y: number, t: number, isNudged: boolean) => {
        const ev = evaluateCandidate(x, y, lnk.compactWidth, lnk.compactHeight, wpRects);
        const score =
          ev.nodeOverlap * 1000 +
          ev.badgeOverlap * 100 +
          ev.wpOverlap * 20 +
          Math.abs(t - 0.5) * 50 +
          (isNudged ? 15 : 0);
        if (score < bestScore) {
          bestScore = score;
          chosen = {
            linkId: lnk.linkId,
            x,
            y,
            t,
            isCompact: true,
            width: lnk.compactWidth,
            height: lnk.compactHeight,
          };
        }
      };

      for (const t of BADGE_CANDIDATE_T) {
        const dist = span.visibleLen > 0 ? span.sFrom + t * span.visibleLen : metrics.totalLen / 2;
        const sample = samplePolylineAtLength(metrics, dist);
        tryCandidate(sample.x, sample.y, t, false);
        if (nudgeTs.includes(t)) {
          const nx = -sample.uy;
          const ny = sample.ux;
          tryCandidate(sample.x + nx * nudgeDist, sample.y + ny * nudgeDist, t, true);
          tryCandidate(sample.x - nx * nudgeDist, sample.y - ny * nudgeDist, t, true);
        }
      }
    }

    if (chosen) {
      const placed = chosen as PlacedLinkBadge;
      result.set(lnk.linkId, placed);
      placedRects.push(makeCenteredRect(placed.x, placed.y, placed.width, placed.height, 0));
    }
  }

  return result;
}
