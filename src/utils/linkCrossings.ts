import { WaypointRef } from '../types';

export interface Point2D {
  x: number;
  y: number;
}

export interface LinkCrossingInput {
  id: string;
  fromNodeId?: string;
  toNodeId?: string;
  fromWaypoint?: WaypointRef;
  toWaypoint?: WaypointRef;
  points: Point2D[];
  isWireless?: boolean;
}

export interface SegmentCrossing {
  x: number;
  y: number;
  distAlongSeg: number;
  otherLinkId: string;
}

export interface LinkPathBuildResult {
  pathD: string;
  bridgeArcsD: string;
  crossingCount: number;
}

function sameWaypointRef(a?: WaypointRef, b?: WaypointRef): boolean {
  return Boolean(a && b && a.linkId === b.linkId && a.index === b.index);
}

/**
 * Returns true if two links share a node endpoint, a waypoint parent/child link,
 * or attach to the exact same waypoint index. Connected junctions should render
 * flush without bridge jump arcs.
 */
export function linksShareConnection(a: LinkCrossingInput, b: LinkCrossingInput): boolean {
  if (a.id === b.id) return true;

  if (a.fromNodeId && (a.fromNodeId === b.fromNodeId || a.fromNodeId === b.toNodeId)) {
    return true;
  }
  if (a.toNodeId && (a.toNodeId === b.fromNodeId || a.toNodeId === b.toNodeId)) {
    return true;
  }

  if (
    a.fromWaypoint?.linkId === b.id ||
    a.toWaypoint?.linkId === b.id ||
    b.fromWaypoint?.linkId === a.id ||
    b.toWaypoint?.linkId === a.id
  ) {
    return true;
  }

  if (
    sameWaypointRef(a.fromWaypoint, b.fromWaypoint) ||
    sameWaypointRef(a.fromWaypoint, b.toWaypoint) ||
    sameWaypointRef(a.toWaypoint, b.fromWaypoint) ||
    sameWaypointRef(a.toWaypoint, b.toWaypoint)
  ) {
    return true;
  }

  return false;
}

/**
 * Computes strict interior segment-to-segment intersection while rejecting
 * parallel/nearly-parallel overlaps and hits too close to endpoints/waypoints.
 */
export function computeSegmentIntersection(
  a0: Point2D,
  a1: Point2D,
  b0: Point2D,
  b1: Point2D,
  minMarginA = 10,
  minMarginB = 4
): { x: number; y: number; distA: number; distB: number } | null {
  if (
    Math.max(a0.x, a1.x) < Math.min(b0.x, b1.x) ||
    Math.min(a0.x, a1.x) > Math.max(b0.x, b1.x) ||
    Math.max(a0.y, a1.y) < Math.min(b0.y, b1.y) ||
    Math.min(a0.y, a1.y) > Math.max(b0.y, b1.y)
  ) {
    return null;
  }

  const dxA = a1.x - a0.x;
  const dyA = a1.y - a0.y;
  const dxB = b1.x - b0.x;
  const dyB = b1.y - b0.y;

  const denom = dxA * dyB - dyA * dxB;
  if (Math.abs(denom) < 1e-6) return null;

  const lenA = Math.hypot(dxA, dyA);
  const lenB = Math.hypot(dxB, dyB);
  if (lenA < 2 * minMarginA || lenB < 2 * minMarginB) return null;

  // Reject shallow intersections (< ~8.6 deg) so overlapping parallel lines do not flicker
  if (Math.abs(denom) / (lenA * lenB) < 0.15) return null;

  const rx = b0.x - a0.x;
  const ry = b0.y - a0.y;
  const t = (rx * dyB - ry * dxB) / denom;
  const u = (rx * dyA - ry * dxA) / denom;

  if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null;

  const distA = t * lenA;
  const distB = u * lenB;

  if (distA < minMarginA || distA > lenA - minMarginA) return null;
  if (distB < minMarginB || distB > lenB - minMarginB) return null;

  return {
    x: a0.x + t * dxA,
    y: a0.y + t * dyA,
    distA,
    distB,
  };
}

/**
 * Computes per-link, per-segment crossing points where non-connected cables intersect.
 * Physical cables jump over dotted wireless links; otherwise the later-rendered link jumps.
 */
export function computeLinkCrossings(
  links: LinkCrossingInput[],
  minMargin = 10
): Map<string, Map<number, SegmentCrossing[]>> {
  const result = new Map<string, Map<number, SegmentCrossing[]>>();
  if (links.length < 2) return result;

  const bounds = links.map((lnk) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of lnk.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    return { minX, maxX, minY, maxY };
  });

  for (let i = 0; i < links.length; i++) {
    const linkA = links[i];
    if (linkA.points.length < 2) continue;
    const bA = bounds[i];

    for (let j = i + 1; j < links.length; j++) {
      const linkB = links[j];
      if (linkB.points.length < 2) continue;
      const bB = bounds[j];

      if (bA.maxX < bB.minX || bA.minX > bB.maxX || bA.maxY < bB.minY || bA.minY > bB.maxY) {
        continue;
      }

      if (linksShareConnection(linkA, linkB)) {
        continue;
      }

      let upper = linkB;
      let lower = linkA;
      if (linkA.isWireless && !linkB.isWireless) {
        upper = linkB;
        lower = linkA;
      } else if (!linkA.isWireless && linkB.isWireless) {
        upper = linkA;
        lower = linkB;
      }

      for (let sU = 0; sU < upper.points.length - 1; sU++) {
        const u0 = upper.points[sU];
        const u1 = upper.points[sU + 1];

        for (let sL = 0; sL < lower.points.length - 1; sL++) {
          const hit = computeSegmentIntersection(
            u0,
            u1,
            lower.points[sL],
            lower.points[sL + 1],
            minMargin,
            4
          );
          if (!hit) continue;

          let segMap = result.get(upper.id);
          if (!segMap) {
            segMap = new Map<number, SegmentCrossing[]>();
            result.set(upper.id, segMap);
          }
          let list = segMap.get(sU);
          if (!list) {
            list = [];
            segMap.set(sU, list);
          }
          list.push({
            x: hit.x,
            y: hit.y,
            distAlongSeg: hit.distA,
            otherLinkId: lower.id,
          });
        }
      }
    }
  }

  for (const segMap of result.values()) {
    for (const list of segMap.values()) {
      list.sort((a, b) => a.distAlongSeg - b.distAlongSeg);
    }
  }

  return result;
}

/**
 * Builds an SVG polyline path with semicircular jump arcs at each crossing on this link,
 * plus a standalone `bridgeArcsD` path covering only the jump arcs (for under-bridge halo
 * and solid dashed-link bridge caps).
 */
export function buildPolylinePathWithBridges(
  points: Point2D[],
  segCrossings?: Map<number, SegmentCrossing[]>,
  bridgeRadius = 6
): LinkPathBuildResult {
  if (points.length === 0) {
    return { pathD: '', bridgeArcsD: '', crossingCount: 0 };
  }
  if (points.length === 1) {
    return { pathD: `M ${points[0].x} ${points[0].y}`, bridgeArcsD: '', crossingCount: 0 };
  }

  const pathParts: string[] = [`M ${points[0].x} ${points[0].y}`];
  const bridgeParts: string[] = [];
  let crossingCount = 0;

  for (let s = 0; s < points.length - 1; s++) {
    const p0 = points[s];
    const p1 = points[s + 1];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const segLen = Math.hypot(dx, dy);
    const crossings = segCrossings?.get(s);

    if (!crossings || crossings.length === 0 || segLen < bridgeRadius * 2 + 4) {
      pathParts.push(`L ${p1.x} ${p1.y}`);
      continue;
    }

    const rawIntervals: Array<{ start: number; end: number }> = [];
    for (const c of crossings) {
      const start = Math.max(3, c.distAlongSeg - bridgeRadius);
      const end = Math.min(segLen - 3, c.distAlongSeg + bridgeRadius);
      if (end > start + 1) {
        rawIntervals.push({ start, end });
      }
    }

    if (rawIntervals.length === 0) {
      pathParts.push(`L ${p1.x} ${p1.y}`);
      continue;
    }

    rawIntervals.sort((a, b) => a.start - b.start);
    const merged: Array<{ start: number; end: number }> = [rawIntervals[0]];
    for (let k = 1; k < rawIntervals.length; k++) {
      const next = rawIntervals[k];
      const cur = merged[merged.length - 1];
      if (next.start <= cur.end + 1.5) {
        cur.end = Math.max(cur.end, next.end);
      } else {
        merged.push(next);
      }
    }

    const ux = dx / segLen;
    const uy = dy / segLen;
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    // Direction-invariant orientation: arches upward on horizontal/diagonal segments and right on vertical segments
    const sweepFlag = dx > 0 || (Math.abs(dx) < 1e-3 && dy > 0) ? 1 : 0;

    for (const interval of merged) {
      const rx = (interval.end - interval.start) / 2;
      const ry = bridgeRadius;
      const ex1 = (p0.x + ux * interval.start).toFixed(2);
      const ey1 = (p0.y + uy * interval.start).toFixed(2);
      const ex2 = (p0.x + ux * interval.end).toFixed(2);
      const ey2 = (p0.y + uy * interval.end).toFixed(2);

      const arcCmd = `A ${rx.toFixed(2)} ${ry.toFixed(2)} ${angleDeg.toFixed(2)} 0 ${sweepFlag} ${ex2} ${ey2}`;
      pathParts.push(`L ${ex1} ${ey1}`);
      pathParts.push(arcCmd);
      bridgeParts.push(`M ${ex1} ${ey1} ${arcCmd}`);
      crossingCount++;
    }

    pathParts.push(`L ${p1.x} ${p1.y}`);
  }

  return {
    pathD: pathParts.join(' '),
    bridgeArcsD: bridgeParts.join(' '),
    crossingCount,
  };
}
