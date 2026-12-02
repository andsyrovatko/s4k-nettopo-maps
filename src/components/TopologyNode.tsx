import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BatteryCharging, Flame, GitBranch, Laptop, Layers, Monitor, Network, Radio, Server, User, Wifi, Zap } from 'lucide-react';
import { MapNode } from '../types';
import {
  NODE_TEXT_MAX_WIDTH,
  NODE_UPS_TEXT_MAX_WIDTH,
  estimateNodeContentSize,
  formatUpsSubtitle,
  getBottomHandlePosition,
  getShapeLayoutMetrics,
  getShapeSvgPath,
  getSideAnchorPoint,
  isSvgNodeShape,
} from '../utils/nodeGeometry';

export interface TopologyNodeProps {
  node: MapNode;
  x: number;
  y: number;
  displayName: string;
  ip?: string;
  pingMs?: number;
  notes?: string;
  isClientNode: boolean;
  customerLabel: string;
  isUnmanaged: boolean;
  isPingDisabledOnNode: boolean;
  isUp: boolean;
  isDown: boolean;
  isDetached?: boolean;
  detachedLabel?: string;
  isUpsOutage?: boolean;
  upsChargerLabel?: string | null;
  upsChargerOverridden?: boolean;
  globalShowGreenIndicator?: boolean;
  showGreenStatusIndicator?: boolean;
  compactMode?: boolean;
  nodeScale?: number;
  isDraggingThis: boolean;
  isActivePopover: boolean;
  isNodeSelected: boolean;
  isMatchedBySearch: boolean;
  isOverlapped: boolean;
  isDark: boolean;
  isEditable: boolean;
  isLocked: boolean;
  connectingFromNodeId: string | null;
  connectingFromWaypoint: { linkId: string; index: number; x: number; y: number } | null;
  descriptionLabel: string;
  ctrlSelectHint: string;
  onSizeChange: (nodeId: string, width: number, height: number) => void;
  onMouseDown: (e: React.MouseEvent, nodeId: string) => void;
  onClick: (e: React.MouseEvent, nodeId: string) => void;
  onDoubleClick: (node: MapNode, e: React.MouseEvent) => void;
  onStartConnecting: (nodeId: string) => void;
  onConnectorClick: (nodeId: string, e: React.MouseEvent) => void;
  popoverContent?: React.ReactNode;
}

export const renderNodeIcon = (nodeIcon?: string, nodeType?: string) => {
  const iconKey = nodeIcon || nodeType || 'switch';
  switch (iconKey) {
    case 'switch':
    case 'unmanaged_switch':
      return <Layers className="w-3.5 h-3.5 shrink-0 opacity-90" />;
    case 'router':
    case 'wifi_router':
      return <Network className="w-3.5 h-3.5 shrink-0 opacity-90" />;
    case 'wifi':
      return <Wifi className="w-3.5 h-3.5 shrink-0 opacity-90" />;
    case 'antenna':
      return <Radio className="w-3.5 h-3.5 shrink-0 opacity-90" />;
    case 'hotspot':
      return <Flame className="w-3.5 h-3.5 shrink-0 opacity-90" />;
    case 'client':
    case 'user':
    case 'person':
      return <User className="w-3.5 h-3.5 shrink-0 opacity-90" />;
    case 'pc':
    case 'desktop':
    case 'monitor':
      return <Monitor className="w-3.5 h-3.5 shrink-0 opacity-90" />;
    case 'laptop':
    case 'notebook':
      return <Laptop className="w-3.5 h-3.5 shrink-0 opacity-90" />;
    case 'ups':
      return <BatteryCharging className="w-4 h-4 shrink-0 text-amber-500" />;
    case 'zap':
      return <Zap className="w-3.5 h-3.5 shrink-0 text-amber-500" />;
    case 'server':
    default:
      return <Server className="w-3.5 h-3.5 shrink-0 opacity-90" />;
  }
};

export const TopologyNode: React.FC<TopologyNodeProps> = ({
  node,
  x,
  y,
  displayName,
  ip,
  pingMs,
  notes,
  isClientNode,
  customerLabel,
  isUnmanaged,
  isPingDisabledOnNode,
  isUp,
  isDown,
  isDetached = false,
  detachedLabel = 'Detached',
  isUpsOutage = false,
  upsChargerLabel = null,
  upsChargerOverridden = false,
  globalShowGreenIndicator = true,
  showGreenStatusIndicator = true,
  compactMode = false,
  nodeScale = 1,
  isDraggingThis,
  isActivePopover,
  isNodeSelected,
  isMatchedBySearch,
  isOverlapped,
  isDark,
  isEditable,
  isLocked,
  connectingFromNodeId,
  connectingFromWaypoint,
  descriptionLabel,
  ctrlSelectHint,
  onSizeChange,
  onMouseDown,
  onClick,
  onDoubleClick,
  onStartConnecting,
  onConnectorClick,
  popoverContent,
}) => {
  const outerShapeRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);

  const isUpsNode = node.type === 'ups';
  const isPonOpticNode = node.type === 'gpon_optic';
  const effectiveShape = (isUpsNode || isPonOpticNode) ? 'rectangle' : node.shape;
  const isSvgShape = !isUpsNode && !isPonOpticNode && isSvgNodeShape(effectiveShape);
  const isRatioShape = !isUpsNode && !isPonOpticNode && (effectiveShape === 'cloud' || effectiveShape === 'cloud-x2' || effectiveShape === 'cloud-x3' || effectiveShape === 'rhombus');

  const upsSubtitle = useMemo(
    () => (isUpsNode ? formatUpsSubtitle(node.upsType, node.upsVoltage, node.upsCapacityAh, node.upsCapacityWh) : ''),
    [isUpsNode, node.upsType, node.upsVoltage, node.upsCapacityAh, node.upsCapacityWh]
  );
  const subtitleText = isUpsNode ? upsSubtitle : isPonOpticNode ? '' : ip;

  const showPingMs = !isUpsNode && !isPonOpticNode && !compactMode && !node.disablePing && pingMs !== undefined;
  const effectiveIsDown = isUpsNode ? isUpsOutage : isPonOpticNode ? false : isDown;
  const shouldShowGreenDot = globalShowGreenIndicator && showGreenStatusIndicator;
  // Red alert dot is always visible during an outage; green UP dot respects global policy & user preference
  const showStatusDot = isPonOpticNode
    ? false
    : isUpsNode
      ? isUpsOutage
      : !isPingDisabledOnNode && (isDown || shouldShowGreenDot);

  const estimatedContent = useMemo(
    () =>
      estimateNodeContentSize({
        displayName,
        ip: subtitleText,
        isClientNode: !isUpsNode && isClientNode,
        clientLabel: `(${customerLabel})`,
        showPingMs,
        pingMs,
        showStatusDot,
        isDown: effectiveIsDown,
        compact: compactMode,
        isUps: isUpsNode,
      }),
    [displayName, subtitleText, isUpsNode, isClientNode, customerLabel, showPingMs, pingMs, showStatusDot, effectiveIsDown, compactMode]
  );

  const [measuredContentSize, setMeasuredContentSize] = useState<{ width: number; height: number } | null>(null);
  const [measuredOuterSize, setMeasuredOuterSize] = useState<{ width: number; height: number } | null>(null);
  const [isLabelTruncated, setIsLabelTruncated] = useState(false);

  // Measure natural inner content synchronously for ratio-dependent shapes (cloud, rhombus)
  useLayoutEffect(() => {
    if (!isRatioShape) {
      setMeasuredContentSize(null);
      return;
    }
    const el = contentRef.current;
    if (!el) return;

    const update = () => {
      const nextW = el.offsetWidth;
      const nextH = el.offsetHeight;
      if (nextW > 0 && nextH > 0) {
        setMeasuredContentSize((prev) =>
          prev && prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
        );
      }
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isRatioShape, displayName, ip, isClientNode, showPingMs, pingMs, showStatusDot, isDown, compactMode]);

  const activeContentSize = isRatioShape && measuredContentSize ? measuredContentSize : estimatedContent;
  const layout = useMemo(
    () => getShapeLayoutMetrics(effectiveShape, activeContentSize.width, activeContentSize.height, compactMode, isUpsNode),
    [effectiveShape, activeContentSize.width, activeContentSize.height, compactMode, isUpsNode]
  );

  // Measure actual rendered outer bounding box synchronously & report exact bounds upward
  useLayoutEffect(() => {
    const el = outerShapeRef.current;
    if (!el) return;

    const update = () => {
      const nextW = isRatioShape ? layout.width : el.offsetWidth;
      const nextH = isRatioShape ? layout.height : el.offsetHeight;
      if (nextW > 0 && nextH > 0) {
        setMeasuredOuterSize((prev) =>
          prev && prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
        );
        onSizeChange(node.id, nextW, nextH);
      }

      const lbl = labelRef.current;
      if (lbl) {
        const truncated = lbl.scrollHeight > lbl.clientHeight + 1 || lbl.scrollWidth > lbl.clientWidth + 1;
        setIsLabelTruncated((prev) => (prev === truncated ? prev : truncated));
      }
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    node.id,
    node.shape,
    isRatioShape,
    layout.width,
    layout.height,
    displayName,
    ip,
    isClientNode,
    showPingMs,
    pingMs,
    showStatusDot,
    globalShowGreenIndicator,
    showGreenStatusIndicator,
    compactMode,
    isDown,
    isNodeSelected,
    isMatchedBySearch,
    isOverlapped,
    upsChargerLabel,
    onSizeChange,
  ]);

  const effectiveWidth = isRatioShape ? layout.width : (measuredOuterSize?.width || layout.width);
  const effectiveHeight = isRatioShape ? layout.height : (measuredOuterSize?.height || layout.height);

  const neutralCardBg = isPonOpticNode
    ? (isDark ? '#0c2231' : '#f0f9ff')
    : (isDark ? '#1E293B' : '#FFFFFF');
  const statusColor = isDetached
    ? isDark
      ? '#475569'
      : '#94A3B8'
    : isPonOpticNode
      ? isDark
        ? '#38bdf8'
        : '#0284c7'
      : isUpsNode
        ? isUpsOutage
          ? isDark
            ? '#EF4444'
            : '#DC2626'
          : isDark
            ? '#f59e0b'
            : '#d97706'
        : isUnmanaged
          ? node.customColor || '#6b7280'
          : isPingDisabledOnNode
            ? isDark
              ? '#64748B'
              : '#475569'
            : isUp
              ? isDark
                ? '#10B981'
                : '#059669'
              : isDown
                ? isDark
                  ? '#EF4444'
                  : '#DC2626'
                : isDark
                  ? '#64748B'
                  : '#475569';

  const strokeColor = isUpsNode
    ? isMatchedBySearch
      ? '#a3e635'
      : isOverlapped
        ? '#fbbf24'
        : statusColor
    : isNodeSelected
      ? '#6366f1'
      : isMatchedBySearch
        ? '#a3e635'
        : isOverlapped
          ? '#fbbf24'
          : statusColor;

  let filterStyle = '';
  if (isSvgShape) {
    if (isNodeSelected) {
      filterStyle = 'drop-shadow(0 0 8px rgba(255,255,255,0.95)) drop-shadow(0 0 3px rgba(255,255,255,0.7))';
    } else if (isMatchedBySearch) {
      filterStyle = 'drop-shadow(0 0 8px rgba(163,230,53,0.95))';
    } else if (isOverlapped) {
      filterStyle = 'drop-shadow(0 0 8px rgba(251,191,36,0.95))';
    }
  }

  const nodeShapeStyle: React.CSSProperties = {
    paddingTop: `${layout.paddingTop}px`,
    paddingRight: `${layout.paddingRight}px`,
    paddingBottom: `${layout.paddingBottom}px`,
    paddingLeft: `${layout.paddingLeft}px`,
    boxSizing: 'border-box',
  };

  if (isRatioShape) {
    nodeShapeStyle.width = `${layout.width}px`;
    nodeShapeStyle.height = `${layout.height}px`;
  } else {
    nodeShapeStyle.width = 'max-content';
    nodeShapeStyle.minWidth = `${layout.minWidth}px`;
    nodeShapeStyle.minHeight = `${layout.minHeight}px`;
    nodeShapeStyle.height = 'auto';
  }

  if (isSvgShape) {
    nodeShapeStyle.backgroundColor = 'transparent';
    nodeShapeStyle.borderWidth = '0px';
    nodeShapeStyle.borderColor = 'transparent';
    nodeShapeStyle.boxShadow = 'none';
    if (filterStyle) {
      nodeShapeStyle.filter = filterStyle;
    }
  } else {
    nodeShapeStyle.backgroundColor = neutralCardBg;
    nodeShapeStyle.borderColor = strokeColor;
    nodeShapeStyle.borderWidth = !isUpsNode && (isNodeSelected || isMatchedBySearch || isOverlapped) ? '4.5px' : '3px';
    nodeShapeStyle.borderStyle = 'solid';
    nodeShapeStyle.color = isDark ? '#F8FAFC' : '#0F172A';
    nodeShapeStyle.opacity = 1;
  }

  const svgPath = useMemo(() => {
    if (!isSvgShape) return '';
    return getShapeSvgPath(effectiveShape || 'rectangle', effectiveWidth, effectiveHeight);
  }, [isSvgShape, effectiveShape, effectiveWidth, effectiveHeight]);

  const ponInSide = node.ponInSide || 'left';
  const ponOutSide = node.ponOutSide || 'right';
  const handlePos = isPonOpticNode
    ? getSideAnchorPoint(ponOutSide, 0, 0, effectiveWidth, effectiveHeight)
    : getBottomHandlePosition(effectiveShape, effectiveWidth, effectiveHeight);
  const fullNameTooltip =
    node.shortName && node.shortName.trim() && node.shortName.trim() !== node.label
      ? `${displayName} (${node.label})`
      : node.label || displayName;
  const shouldShowFullNameHoverBadge =
    !isActivePopover &&
    (isLabelTruncated || !!(node.shortName && node.shortName.trim() && node.shortName.trim() !== node.label));

  return (
    <div
      data-node-id={node.id}
      onMouseDown={(e) => onMouseDown(e, node.id)}
      onClick={(e) => onClick(e, node.id)}
      onDoubleClick={(e) => onDoubleClick(node, e)}
      style={{
        left: `${x}px`,
        top: `${y}px`,
        width: 'max-content',
        transform: nodeScale !== 1 ? `scale(${nodeScale})` : undefined,
        transformOrigin: 'center',
      }}
      className={`absolute group/node cursor-move overflow-visible transition-none ${isDraggingThis
          ? 'z-[90]'
          : isActivePopover
            ? 'z-[100]'
            : 'z-20 hover:z-[75]'
        }`}
    >
      {/* SHAPE CONTAINER */}
      <div
        ref={outerShapeRef}
        style={nodeShapeStyle}
        title={fullNameTooltip}
        className={`font-bold text-xs flex flex-col justify-center relative overflow-visible ${isDetached ? 'opacity-75' : ''
          } ${isDraggingThis ? 'transition-none' : 'transition-colors transition-shadow'
          } ${isSvgShape ? '' : `shadow-xl border-[3px] ${isDetached ? 'border-dashed' : ''}`} ${isNodeSelected
            ? isUpsNode
              ? `${isUpsOutage ? 'ring-2 ring-red-500' : 'ring-2 ring-amber-500'} ring-offset-2 ring-offset-slate-100 dark:ring-offset-slate-900`
              : `${isSvgShape ? '' : 'ring-4 ring-white border-white'} shadow-[0_0_25px_rgba(255,255,255,1)] brightness-125`
            : isMatchedBySearch
              ? `${isSvgShape ? '' : 'ring-4 ring-lime-400 border-lime-400'} shadow-[0_0_20px_rgba(163,230,53,0.9)] brightness-125`
              : isOverlapped
                ? 'ring-4 ring-amber-400 border-amber-300 shadow-amber-500/80 brightness-110'
                : ''
          } ${isSvgShape
            ? 'relative bg-transparent border-0 shadow-none text-white'
            : isUpsNode
              ? 'rounded-md'
              : node.shape === 'oval'
                ? 'rounded-full'
                : 'rounded-xl'
          } ${isSvgShape ? 'text-white' : 'shadow-md'}`}
      >
        {/* Dynamic pixel-matched SVG shape background */}
        {isSvgShape && (
          <div className="absolute inset-0 -z-10 overflow-visible pointer-events-none">
            <svg
              width={effectiveWidth}
              height={effectiveHeight}
              viewBox={`0 0 ${effectiveWidth} ${effectiveHeight}`}
              className="absolute inset-0 w-full h-full overflow-visible"
            >
              <path
                d={svgPath}
                fill={neutralCardBg}
                stroke={strokeColor}
                strokeWidth={isNodeSelected || isMatchedBySearch || isOverlapped ? 4 : 3}
                strokeDasharray={isDetached ? '5 4' : undefined}
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}

        {/* INNER CONTENT ROW */}
        <div
          ref={contentRef}
          style={isRatioShape ? { width: 'max-content', minWidth: '120px' } : undefined}
          className={`flex items-center justify-between gap-2.5 relative z-10 ${isRatioShape ? 'mx-auto' : 'w-full'
            }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {isUpsNode ? (
              <BatteryCharging className={`w-4 h-4 shrink-0 ${isUpsOutage ? 'text-red-500' : 'text-amber-500'}`} />
            ) : isPonOpticNode ? (
              <GitBranch className="w-4 h-4 shrink-0 text-sky-500 dark:text-sky-400" />
            ) : (
              renderNodeIcon(node.icon, node.type)
            )}
            <div className="min-w-0 flex flex-col flex-1">
              {isPonOpticNode && (
                <div className="flex items-center gap-1 mb-0.5">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                    {node.ponElementType === 'pon_box' ? 'PON-BOX' : node.ponElementType === 'fob' ? 'FOB' : 'Splitter'}
                  </span>
                  {node.ponSplitRatio && node.ponSplitRatio !== 'none' && !displayName.includes(node.ponSplitRatio) && (
                    <span className="px-1 py-0 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[9px] font-mono font-bold">
                      {node.ponSplitRatio}
                    </span>
                  )}
                </div>
              )}
              <span
                ref={labelRef}
                title={fullNameTooltip}
                style={{
                  color: isDark ? '#F8FAFC' : '#0F172A',
                  fontWeight: 600,
                  opacity: 1,
                  maxWidth: `${isUpsNode ? NODE_UPS_TEXT_MAX_WIDTH : NODE_TEXT_MAX_WIDTH}px`,
                  display: '-webkit-box',
                  WebkitBoxOrient: 'vertical',
                  WebkitLineClamp: 2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  overflowWrap: 'anywhere',
                  wordBreak: 'normal',
                }}
                className="leading-tight text-xs"
              >
                {displayName}
              </span>
              {isDetached && (
                <span className="inline-flex items-center self-start mt-0.5 px-1.5 py-0.2 rounded bg-slate-500/15 border border-slate-400/40 text-slate-500 dark:text-slate-400 text-[9px] font-semibold uppercase tracking-wide whitespace-nowrap">
                  {detachedLabel}
                </span>
              )}
              {!compactMode && !isDetached && !isUpsNode && isClientNode && (
                <span
                  style={{ color: isDark ? '#34d399' : '#059669', opacity: 1 }}
                  className="text-[10px] font-medium leading-tight whitespace-nowrap"
                >
                  ({customerLabel})
                </span>
              )}
              {!compactMode && subtitleText && (
                <span
                  style={{
                    color: isUpsNode
                      ? isUpsOutage
                        ? isDark
                          ? '#f87171'
                          : '#dc2626'
                        : isDark
                          ? '#fbbf24'
                          : '#92400e'
                      : isDark
                        ? '#94A3B8'
                        : '#475569',
                    fontWeight: isUpsNode && !isDark ? 500 : 400,
                    opacity: 1,
                  }}
                  className="text-[10px] font-mono leading-tight mt-0.5 whitespace-nowrap block"
                >
                  {subtitleText}
                </span>
              )}
              {!compactMode && isUpsNode && upsChargerLabel && (
                <span
                  className={`inline-flex items-center gap-1 self-start mt-1 px-1.5 py-0.5 rounded text-[9px] font-mono leading-tight whitespace-nowrap border ${isDark
                      ? upsChargerOverridden
                        ? 'bg-amber-500/25 text-amber-200 border-amber-400/50 font-semibold'
                        : 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-semibold'
                      : upsChargerOverridden
                        ? 'bg-amber-500 text-slate-950 border-amber-600 font-bold'
                        : 'bg-amber-100 text-amber-950 border-amber-400 font-semibold'
                    }`}
                  title={upsChargerLabel}
                >
                  <Zap className="w-2.5 h-2.5 shrink-0" />
                  <span>{upsChargerLabel}</span>
                </span>
              )}
            </div>
          </div>

          {(showPingMs || showStatusDot) && (
            <div className="flex items-center gap-2 shrink-0">
              {showPingMs && (
                <span
                  style={{ color: isDark ? '#94A3B8' : '#64748B', opacity: 1 }}
                  className="text-[10px] font-mono shrink-0 whitespace-nowrap"
                >
                  {pingMs}ms
                </span>
              )}
              {showStatusDot && (
                isUpsNode && isUpsOutage ? (
                  <div className="relative flex items-center justify-center w-4 h-4 shrink-0" title="OUTAGE / DISCHARGED">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75 animate-ping" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.9)]" />
                  </div>
                ) : (
                  <div
                    className={`rounded-full shrink-0 ${effectiveIsDown ? 'animate-pulse' : ''}`}
                    style={{
                      width: effectiveIsDown ? '22px' : '5px',
                      height: effectiveIsDown ? '22px' : '5px',
                      backgroundColor: effectiveIsDown ? '#ef4444' : '#10b981',
                      boxShadow: effectiveIsDown
                        ? '0 0 14px rgba(239, 68, 68, 0.9), 0 0 4px rgba(239, 68, 68, 0.6)'
                        : 'none',
                    }}
                    title={effectiveIsDown ? 'DOWN' : 'UP'}
                  />
                )
              )}
            </div>
          )}
        </div>

        {/* Active IN / OUT Port Markers for GPON / Passive Optic boxes */}
        {isPonOpticNode && (
          <>
            {(['in', 'out'] as const).map((dir) => {
              const side = dir === 'in' ? ponInSide : ponOutSide;
              const posClass =
                side === 'top'
                  ? '-top-2.5 left-1/2 -translate-x-1/2'
                  : side === 'bottom'
                    ? '-bottom-2.5 left-1/2 -translate-x-1/2'
                    : side === 'left'
                      ? 'top-1/2 -left-3.5 -translate-y-1/2'
                      : 'top-1/2 -right-4.5 -translate-y-1/2';
              return (
                <span
                  key={dir}
                  className={`pointer-events-none absolute z-20 ${posClass} px-1 py-0.2 rounded text-[8px] font-mono font-bold uppercase leading-none shadow-xs border ${dir === 'in'
                      ? 'bg-emerald-500 text-white border-emerald-600'
                      : 'bg-sky-500 text-white border-sky-600'
                    }`}
                >
                  {dir.toUpperCase()}
                </span>
              );
            })}
          </>
        )}
      </div>

      {/* Full-name hover tooltip when truncated or aliased via shortName */}
      {shouldShowFullNameHoverBadge && (
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/node:block bg-slate-900/95 dark:bg-slate-950/95 text-slate-100 text-[11px] font-medium px-2.5 py-1.5 rounded-lg border border-slate-700/80 shadow-xl z-[115] max-w-[420px] w-max break-words pointer-events-none backdrop-blur-md">
          {fullNameTooltip}
        </div>
      )}

      {/* Dynamic Bottom Connector Circle on Hover / Select / Connecting */}
      {isEditable && !isLocked && (
        <div
          className={`absolute -translate-x-1/2 -translate-y-1/2 transition-opacity z-50 pointer-events-auto ${isNodeSelected || connectingFromNodeId || connectingFromWaypoint
              ? 'opacity-100'
              : 'opacity-0 group-hover/node:opacity-100'
            }`}
          style={{
            position: 'absolute',
            zIndex: 50,
            left: `${handlePos.x}px`,
            top: `${handlePos.y}px`,
          }}
        >
          <button
            onMouseDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (!isEditable || isLocked) return;
              if (!connectingFromNodeId && !connectingFromWaypoint) {
                onStartConnecting(node.id);
              }
            }}
            onMouseUp={(e) => {
              if ((connectingFromNodeId && connectingFromNodeId !== node.id) || connectingFromWaypoint) {
                e.stopPropagation();
                e.preventDefault();
                onConnectorClick(node.id, e);
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onConnectorClick(node.id, e);
            }}
            title={
              connectingFromNodeId === node.id
                ? "Початок з'єднання"
                : connectingFromNodeId || connectingFromWaypoint
                  ? "З'єднати з цим пристроєм"
                  : 'Провести лінк від цього пристрою'
            }
            className={`w-5 h-5 rounded-full border-2 border-white shadow-lg cursor-pointer transition-transform hover:scale-125 ${connectingFromNodeId === node.id
                ? 'bg-amber-400 animate-pulse ring-4 ring-amber-300/50'
                : connectingFromNodeId || connectingFromWaypoint
                  ? 'bg-emerald-500 animate-pulse ring-4 ring-emerald-300/60'
                  : 'bg-indigo-600'
              }`}
          />
        </div>
      )}

      {/* Hover Side Description Tooltip (ONLY description/notes) */}
      {notes && !isActivePopover && (
        <div className="absolute left-full top-0 ml-3 hidden group-hover/node:block bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 text-xs rounded-xl p-3 border border-slate-300 dark:border-slate-700/80 shadow-2xl z-[110] w-60 pointer-events-none backdrop-blur-md">
          <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 mb-1">
            {descriptionLabel}
          </div>
          <div className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
            {notes}
          </div>
          <div className="text-[10px] text-indigo-500 dark:text-indigo-400 font-medium border-t border-slate-100 dark:border-slate-800/80 pt-1.5 mt-1.5">
            {ctrlSelectHint}
          </div>
        </div>
      )}

      {/* Single Click Ping History & Description Popover */}
      {popoverContent}
    </div>
  );
};

