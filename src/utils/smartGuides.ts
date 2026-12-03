export interface NodeRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AlignmentGuideLine {
  orientation: 'vertical' | 'horizontal';
  position: number;
  kind: 'node' | 'center';
}

export interface SpacingTick {
  orientation: 'horizontal' | 'vertical';
  start: number;
  end: number;
  crossPos: number;
}

export interface SmartSnapResult {
  x: number;
  y: number;
  guides: AlignmentGuideLine[];
  spacingTicks: SpacingTick[];
}

export interface ComputeSmartSnapParams {
  draggedRect: NodeRect;
  otherNodes: NodeRect[];
  canvasWidth: number;
  canvasHeight: number;
  hasBackgroundCenter: boolean;
  zoom: number;
  thresholdPx?: number;
}

interface AxisCandidate {
  snappedPos: number;
  delta: number;
  guidePos: number;
  kind: 'node' | 'center';
}

interface SpacingCandidate {
  snappedPos: number;
  delta: number;
  ticks: SpacingTick[];
}

const getHorizontalAnchorValues = (rect: { x: number; width: number }) => [
  rect.x,
  rect.x + rect.width / 2,
  rect.x + rect.width,
];

const getVerticalAnchorValues = (rect: { y: number; height: number }) => [
  rect.y,
  rect.y + rect.height / 2,
  rect.y + rect.height,
];

const findBestHorizontalSpacing = (
  dragged: NodeRect,
  others: NodeRect[],
  threshold: number
): SpacingCandidate | null => {
  const dragTop = dragged.y;
  const dragBottom = dragged.y + dragged.height;

  // Filter neighbors that vertically overlap with the dragged node
  const rowNeighbors = others
    .filter((o) => Math.min(dragBottom, o.y + o.height) > Math.max(dragTop, o.y))
    .sort((a, b) => a.x - b.x);

  if (rowNeighbors.length < 2) return null;

  let best: SpacingCandidate | null = null;
  const consider = (cand: SpacingCandidate) => {
    if (cand.delta <= threshold && (!best || cand.delta < best.delta)) {
      best = cand;
    }
  };

  const makeHTick = (left: NodeRect, right: NodeRect): SpacingTick => {
    const overlapTop = Math.max(left.y, right.y);
    const overlapBottom = Math.min(left.y + left.height, right.y + right.height);
    const crossPos =
      overlapBottom > overlapTop
        ? (overlapTop + overlapBottom) / 2
        : (left.y + left.height / 2 + right.y + right.height / 2) / 2;
    return {
      orientation: 'horizontal',
      start: left.x + left.width,
      end: right.x,
      crossPos,
    };
  };

  for (let i = 0; i < rowNeighbors.length - 1; i++) {
    const a = rowNeighbors[i];
    const b = rowNeighbors[i + 1];
    const gapAB = b.x - (a.x + a.width);
    if (gapAB <= 2) continue;

    // Case 1: Dragged node centered equally between A and B
    const spaceBetween = gapAB - dragged.width;
    if (spaceBetween > 4) {
      const equalGap = spaceBetween / 2;
      const targetX = Math.round(a.x + a.width + equalGap);
      const delta = Math.abs(dragged.x - targetX);
      const snappedRect: NodeRect = { ...dragged, x: targetX };
      consider({
        snappedPos: targetX,
        delta,
        ticks: [makeHTick(a, snappedRect), makeHTick(snappedRect, b)],
      });
    }

    // Case 2: Dragged node placed to the right of B with the same gap as A -> B
    const targetRightX = Math.round(b.x + b.width + gapAB);
    const deltaRight = Math.abs(dragged.x - targetRightX);
    if (deltaRight <= threshold) {
      const snappedRect: NodeRect = { ...dragged, x: targetRightX };
      consider({
        snappedPos: targetRightX,
        delta: deltaRight,
        ticks: [makeHTick(a, b), makeHTick(b, snappedRect)],
      });
    }

    // Case 3: Dragged node placed to the left of A with the same gap as A -> B
    const targetLeftX = Math.round(a.x - gapAB - dragged.width);
    const deltaLeft = Math.abs(dragged.x - targetLeftX);
    if (deltaLeft <= threshold) {
      const snappedRect: NodeRect = { ...dragged, x: targetLeftX };
      consider({
        snappedPos: targetLeftX,
        delta: deltaLeft,
        ticks: [makeHTick(snappedRect, a), makeHTick(a, b)],
      });
    }
  }

  return best;
};

const findBestVerticalSpacing = (
  dragged: NodeRect,
  others: NodeRect[],
  threshold: number
): SpacingCandidate | null => {
  const dragLeft = dragged.x;
  const dragRight = dragged.x + dragged.width;

  // Filter neighbors that horizontally overlap with the dragged node
  const colNeighbors = others
    .filter((o) => Math.min(dragRight, o.x + o.width) > Math.max(dragLeft, o.x))
    .sort((a, b) => a.y - b.y);

  if (colNeighbors.length < 2) return null;

  let best: SpacingCandidate | null = null;
  const consider = (cand: SpacingCandidate) => {
    if (cand.delta <= threshold && (!best || cand.delta < best.delta)) {
      best = cand;
    }
  };

  const makeVTick = (top: NodeRect, bottom: NodeRect): SpacingTick => {
    const overlapLeft = Math.max(top.x, bottom.x);
    const overlapRight = Math.min(top.x + top.width, bottom.x + bottom.width);
    const crossPos =
      overlapRight > overlapLeft
        ? (overlapLeft + overlapRight) / 2
        : (top.x + top.width / 2 + bottom.x + bottom.width / 2) / 2;
    return {
      orientation: 'vertical',
      start: top.y + top.height,
      end: bottom.y,
      crossPos,
    };
  };

  for (let i = 0; i < colNeighbors.length - 1; i++) {
    const a = colNeighbors[i];
    const b = colNeighbors[i + 1];
    const gapAB = b.y - (a.y + a.height);
    if (gapAB <= 2) continue;

    // Case 1: Dragged node centered equally between A and B
    const spaceBetween = gapAB - dragged.height;
    if (spaceBetween > 4) {
      const equalGap = spaceBetween / 2;
      const targetY = Math.round(a.y + a.height + equalGap);
      const delta = Math.abs(dragged.y - targetY);
      const snappedRect: NodeRect = { ...dragged, y: targetY };
      consider({
        snappedPos: targetY,
        delta,
        ticks: [makeVTick(a, snappedRect), makeVTick(snappedRect, b)],
      });
    }

    // Case 2: Dragged node placed below B with the same gap as A -> B
    const targetBottomY = Math.round(b.y + b.height + gapAB);
    const deltaBottom = Math.abs(dragged.y - targetBottomY);
    if (deltaBottom <= threshold) {
      const snappedRect: NodeRect = { ...dragged, y: targetBottomY };
      consider({
        snappedPos: targetBottomY,
        delta: deltaBottom,
        ticks: [makeVTick(a, b), makeVTick(b, snappedRect)],
      });
    }

    // Case 3: Dragged node placed above A with the same gap as A -> B
    const targetTopY = Math.round(a.y - gapAB - dragged.height);
    const deltaTop = Math.abs(dragged.y - targetTopY);
    if (deltaTop <= threshold) {
      const snappedRect: NodeRect = { ...dragged, y: targetTopY };
      consider({
        snappedPos: targetTopY,
        delta: deltaTop,
        ticks: [makeVTick(snappedRect, a), makeVTick(a, b)],
      });
    }
  }

  return best;
};

/**
 * Computes Photoshop/Figma-style smart alignment snapping and equal-spacing ticks
 * for the currently dragged node without mutating any other nodes.
 */
export function computeSmartSnap({
  draggedRect,
  otherNodes,
  canvasWidth,
  canvasHeight,
  hasBackgroundCenter,
  zoom,
  thresholdPx = 6,
}: ComputeSmartSnapParams): SmartSnapResult {
  const worldThreshold = thresholdPx / Math.max(0.1, zoom);

  let bestX: AxisCandidate | null = null;
  let bestY: AxisCandidate | null = null;

  const dragXAnchors = getHorizontalAnchorValues(draggedRect);
  const dragYAnchors = getVerticalAnchorValues(draggedRect);

  const considerX = (snappedPos: number, delta: number, guidePos: number, kind: 'node' | 'center') => {
    if (delta <= worldThreshold && (!bestX || delta < bestX.delta)) {
      bestX = { snappedPos, delta, guidePos, kind };
    }
  };

  const considerY = (snappedPos: number, delta: number, guidePos: number, kind: 'node' | 'center') => {
    if (delta <= worldThreshold && (!bestY || delta < bestY.delta)) {
      bestY = { snappedPos, delta, guidePos, kind };
    }
  };

  // 1. Node-to-node alignment (left, centerX, right / top, centerY, bottom)
  for (const other of otherNodes) {
    const otherXAnchors = getHorizontalAnchorValues(other);
    for (let i = 0; i < 3; i++) {
      const dragAnchor = dragXAnchors[i];
      const offsetFromLeft = dragAnchor - draggedRect.x;
      for (let j = 0; j < 3; j++) {
        const targetAnchor = otherXAnchors[j];
        const diff = Math.abs(dragAnchor - targetAnchor);
        considerX(Math.round(targetAnchor - offsetFromLeft), diff, targetAnchor, 'node');
      }
    }

    const otherYAnchors = getVerticalAnchorValues(other);
    for (let i = 0; i < 3; i++) {
      const dragAnchor = dragYAnchors[i];
      const offsetFromTop = dragAnchor - draggedRect.y;
      for (let j = 0; j < 3; j++) {
        const targetAnchor = otherYAnchors[j];
        const diff = Math.abs(dragAnchor - targetAnchor);
        considerY(Math.round(targetAnchor - offsetFromTop), diff, targetAnchor, 'node');
      }
    }
  }

  // 2. Background image / canvas center alignment
  if (hasBackgroundCenter) {
    const bgCenterX = canvasWidth / 2;
    const bgCenterY = canvasHeight / 2;
    const dragCenterX = draggedRect.x + draggedRect.width / 2;
    const dragCenterY = draggedRect.y + draggedRect.height / 2;

    considerX(
      Math.round(bgCenterX - draggedRect.width / 2),
      Math.abs(dragCenterX - bgCenterX),
      bgCenterX,
      'center'
    );
    considerY(
      Math.round(bgCenterY - draggedRect.height / 2),
      Math.abs(dragCenterY - bgCenterY),
      bgCenterY,
      'center'
    );
  }

  // 3. Equal-spacing indicator (checked if no closer node/center snap won, or if equal-spacing is closer)
  const hSpacing = findBestHorizontalSpacing(draggedRect, otherNodes, worldThreshold);
  const vSpacing = findBestVerticalSpacing(draggedRect, otherNodes, worldThreshold);

  const guides: AlignmentGuideLine[] = [];
  const spacingTicks: SpacingTick[] = [];

  let finalX = draggedRect.x;
  if (bestX && (!hSpacing || (bestX as AxisCandidate).delta <= hSpacing.delta)) {
    const bx = bestX as AxisCandidate;
    finalX = Math.max(0, Math.min(canvasWidth - draggedRect.width, bx.snappedPos));
    guides.push({ orientation: 'vertical', position: bx.guidePos, kind: bx.kind });
  } else if (hSpacing) {
    finalX = Math.max(0, Math.min(canvasWidth - draggedRect.width, hSpacing.snappedPos));
    spacingTicks.push(...hSpacing.ticks);
  }

  let finalY = draggedRect.y;
  if (bestY && (!vSpacing || (bestY as AxisCandidate).delta <= vSpacing.delta)) {
    const by = bestY as AxisCandidate;
    finalY = Math.max(0, Math.min(canvasHeight - draggedRect.height, by.snappedPos));
    guides.push({ orientation: 'horizontal', position: by.guidePos, kind: by.kind });
  } else if (vSpacing) {
    finalY = Math.max(0, Math.min(canvasHeight - draggedRect.height, vSpacing.snappedPos));
    spacingTicks.push(...vSpacing.ticks);
  }

  return {
    x: finalX,
    y: finalY,
    guides,
    spacingTicks,
  };
}
