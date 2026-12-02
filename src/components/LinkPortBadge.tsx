import React, { useState } from 'react';
import { MediumType } from '../types';
import { measureTextWidth } from '../utils/nodeGeometry';

const PORT_TEXT_FONT = '700 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const SPEED_TEXT_FONT = '700 10px ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const COMPACT_BADGE_FONT = '700 9.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const ARROW_BOX_SIZE = 14;
const ARROW_TEXT_GAP = 4;
const BADGE_PADDING_X = 10;

/**
 * Computes an 8-way quantized clockwise angle in degrees (0° = Up, 45° = Up-Right, 90° = Right, ...)
 * pointing from `fromPt` toward `toPt`.
 */
export function getDirectionAngleDeg(
  fromPt: { x: number; y: number },
  toPt: { x: number; y: number }
): number {
  const dx = toPt.x - fromPt.x;
  const dy = toPt.y - fromPt.y;
  if (dx === 0 && dy === 0) return 0;

  const angle = Math.atan2(dy, dx) * (180 / Math.PI); // -180..180 where 0 is Right, -90 is Up
  if (angle >= -22.5 && angle < 22.5) return 90;   // Right
  if (angle >= 22.5 && angle < 67.5) return 135;   // Down-Right
  if (angle >= 67.5 && angle < 112.5) return 180;  // Down
  if (angle >= 112.5 && angle < 157.5) return 225; // Down-Left
  if (angle >= 157.5 || angle < -157.5) return 270;// Left
  if (angle >= -157.5 && angle < -112.5) return 315; // Up-Left
  if (angle >= -112.5 && angle < -67.5) return 0;  // Up
  if (angle >= -67.5 && angle < -22.5) return 45;  // Up-Right
  return 0;
}

export function formatPortWithTransceiver(
  port: string | null,
  transceiver?: 'none' | 'sfp' | 'mc',
  medium?: MediumType
): string | null {
  if (!port) return null;
  if (medium === 'optics') {
    if (transceiver === 'sfp') return `${port} [SFP]`;
    if (transceiver === 'mc') return `${port} [MC]`;
  }
  return port;
}

/**
 * Renders a port label with numeric port digits emphasized in bold, plus optional [SFP]/[MC] tag.
 */
function renderFormattedPortLabel(
  port: string,
  transceiver?: 'none' | 'sfp' | 'mc',
  medium?: MediumType
): React.ReactNode {
  const parts = port.split(/(\d+)/);
  const tag =
    medium === 'optics'
      ? transceiver === 'sfp'
        ? ' [SFP]'
        : transceiver === 'mc'
        ? ' [MC]'
        : ''
      : '';
  return (
    <>
      {parts.map((part, idx) =>
        /^\d+$/.test(part) ? (
          <strong key={idx} style={{ fontWeight: 800 }}>
            {part}
          </strong>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
      {tag && <span style={{ opacity: 0.85, fontWeight: 700 }}>{tag}</span>}
    </>
  );
}

export function getLinkBadgeDimensions(
  topRowPort: string | null,
  rowSpeedText: string,
  bottomRowPort: string | null,
  topTransceiver?: 'none' | 'sfp' | 'mc',
  bottomTransceiver?: 'none' | 'sfp' | 'mc',
  medium?: MediumType
): { badgeWidth: number; badgeHeight: number } {
  const topFormatted = formatPortWithTransceiver(topRowPort, topTransceiver, medium);
  const bottomFormatted = formatPortWithTransceiver(bottomRowPort, bottomTransceiver, medium);
  const portRowWidth = (port: string) =>
    ARROW_BOX_SIZE + ARROW_TEXT_GAP + measureTextWidth(port, PORT_TEXT_FONT) + BADGE_PADDING_X * 2;
  const speedRowWidth = measureTextWidth(rowSpeedText, SPEED_TEXT_FONT) + BADGE_PADDING_X * 2;

  const widths = [speedRowWidth];
  if (topFormatted) widths.push(portRowWidth(topFormatted));
  if (bottomFormatted) widths.push(portRowWidth(bottomFormatted));

  const badgeWidth = Math.max(90, Math.ceil(Math.max(...widths)));

  let badgeHeight = 24;
  if (topFormatted && bottomFormatted) badgeHeight = 60;
  else if (topFormatted || bottomFormatted) badgeHeight = 40;

  return { badgeWidth, badgeHeight };
}

/**
 * Formats condensed pill text for tight spaces (e.g. "5 ↔ 25F", "25F • 1G", "5 GHz", or "1G").
 */
export function getCompactLinkBadgeText(
  topRowPort: string | null,
  bottomRowPort: string | null,
  speedLabel: string,
  medium?: MediumType,
  wirelessFreqLabel?: string,
  wirelessSummary?: string
): string {
  if (medium === 'wireless') {
    return wirelessFreqLabel || wirelessSummary || speedLabel;
  }
  if (topRowPort && bottomRowPort) {
    return `${topRowPort} ↔ ${bottomRowPort}`;
  }
  if (topRowPort || bottomRowPort) {
    return `${topRowPort || bottomRowPort} • ${speedLabel}`;
  }
  return speedLabel;
}

export function getCompactLinkBadgeDimensions(compactText: string): {
  compactWidth: number;
  compactHeight: number;
} {
  const compactWidth = Math.max(
    44,
    Math.min(130, Math.ceil(measureTextWidth(compactText, COMPACT_BADGE_FONT) + 16))
  );
  return { compactWidth, compactHeight: 20 };
}

interface UnifiedDirectionArrowProps {
  angleDeg: number;
}

/**
 * Single unified 14x14 inline SVG upward arrow rotated via CSS transform
 * so all 8 directions share identical stroke width, geometry, and proportions.
 */
export const UnifiedDirectionArrow: React.FC<UnifiedDirectionArrowProps> = ({ angleDeg }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{
      display: 'block',
      flexShrink: 0,
      transform: `rotate(${angleDeg}deg)`,
      transformOrigin: 'center',
    }}
    aria-hidden="true"
  >
    <path d="M12 19V5" />
    <path d="M5 12l7-7 7 7" />
  </svg>
);

export interface LinkPortBadgeProps {
  x: number;
  y: number;
  badgeWidth: number;
  badgeHeight: number;
  topRowPort: string | null;
  bottomRowPort: string | null;
  topTransceiver?: 'none' | 'sfp' | 'mc';
  bottomTransceiver?: 'none' | 'sfp' | 'mc';
  topArrowAngleDeg: number;
  bottomArrowAngleDeg: number;
  rowSpeedText: string;
  speedTextColor: string;
  portTextColor: string;
  borderColor: string;
  statusBorderColor?: string;
  badgeBg: string;
  isCompact?: boolean;
  compactText?: string;
  compactWidth?: number;
  compactHeight?: number;
  isSelected?: boolean;
  isUnmonitored?: boolean;
  isDark?: boolean;
  medium?: MediumType;
  zoom?: number;
  visible?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
}

export const LinkPortBadge: React.FC<LinkPortBadgeProps> = ({
  x,
  y,
  badgeWidth,
  badgeHeight,
  topRowPort,
  bottomRowPort,
  topTransceiver,
  bottomTransceiver,
  topArrowAngleDeg,
  bottomArrowAngleDeg,
  rowSpeedText,
  speedTextColor,
  portTextColor,
  borderColor,
  statusBorderColor,
  badgeBg,
  isCompact = false,
  compactText,
  compactWidth = 60,
  compactHeight = 20,
  isSelected = false,
  isUnmonitored = false,
  isDark,
  medium,
  zoom = 1,
  visible = true,
  onClick,
  onDoubleClick,
}) => {
  const [isHovered, setIsHovered] = useState(false);

  if (!visible || zoom < 0.5 || medium === 'power' || (medium === 'wireless' && !rowSpeedText)) {
    return null;
  }

  const resolvedDark = isDark ?? badgeBg.trim().toLowerCase() === '#0b132b';
  // High-legibility muted slate palette for unmonitored/grey links across dark and light themes
  const unmonitoredSlateColor = resolvedDark ? '#cbd5e1' : '#475569';
  const effectiveSpeedTextColor = isUnmonitored ? unmonitoredSlateColor : speedTextColor;
  const effectivePortTextColor = isUnmonitored ? unmonitoredSlateColor : portTextColor;

  const hasTopPort = !!topRowPort;
  const hasBottomPort = !!bottomRowPort;
  const showCompactPill = isCompact && !isHovered;

  const activeBorderColor = isSelected
    ? '#6366f1'
    : isHovered || showCompactPill
    ? statusBorderColor || borderColor
    : borderColor;

  const wrapperZIndex = isHovered ? 80 : isSelected ? 28 : 25;

  const selectionRing = isSelected
    ? '0 0 0 2px rgba(99, 102, 241, 0.55)'
    : isHovered
    ? '0 10px 28px rgba(0, 0, 0, 0.42)'
    : showCompactPill
    ? '0 2px 6px rgba(0, 0, 0, 0.22)'
    : '0 2px 8px rgba(0, 0, 0, 0.18)';

  return (
    <div
      style={{
        position: 'absolute',
        left: `${x}px`,
        top: `${y}px`,
        transform: 'translate(-50%, -50%)',
        zIndex: wrapperZIndex,
        pointerEvents: 'auto',
        cursor: 'pointer',
        userSelect: 'none',
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      {showCompactPill ? (
        <div
          style={{
            minWidth: `${compactWidth}px`,
            maxWidth: '140px',
            height: `${compactHeight}px`,
            backgroundColor: badgeBg,
            borderColor: activeBorderColor,
            borderWidth: '1.5px',
            borderStyle: 'solid',
            borderRadius: '9999px',
            padding: '0 7px',
            opacity: 0.97,
            boxShadow: selectionRing,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: effectiveSpeedTextColor,
            fontSize: '9.5px',
            fontWeight: 700,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            lineHeight: 1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            boxSizing: 'border-box',
            transition: 'all 120ms ease-out',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {compactText || rowSpeedText}
          </span>
        </div>
      ) : (
        <div
          style={{
            width: `${badgeWidth}px`,
            height: `${badgeHeight}px`,
            backgroundColor: badgeBg,
            borderColor: activeBorderColor,
            borderWidth: isHovered || isSelected ? '1.5px' : '1px',
            borderStyle: 'solid',
            borderRadius: '6px',
            opacity: isHovered ? 1 : 0.96,
            boxShadow: selectionRing,
            transform: isHovered ? 'scale(1.04)' : 'scale(1)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            boxSizing: 'border-box',
            overflow: 'hidden',
            transition: 'transform 120ms ease-out, box-shadow 120ms ease-out, border-color 120ms ease-out',
          }}
        >
          {hasTopPort && (
            <div
              style={{
                width: '100%',
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 8px',
                borderBottom: `1px solid ${borderColor}`,
                color: effectivePortTextColor,
                boxSizing: 'border-box',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '10px',
                  fontWeight: 700,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  lineHeight: 1,
                  whiteSpace: 'nowrap',
                }}
              >
                <UnifiedDirectionArrow angleDeg={topArrowAngleDeg} />
                <span>{renderFormattedPortLabel(topRowPort!, topTransceiver, medium)}</span>
              </span>
            </div>
          )}

          <div
            style={{
              width: '100%',
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 8px',
              color: effectiveSpeedTextColor,
              fontSize: '10px',
              fontWeight: 700,
              fontFamily: 'sans-serif',
              lineHeight: 1,
              whiteSpace: 'nowrap',
              boxSizing: 'border-box',
            }}
          >
            {rowSpeedText}
          </div>

          {hasBottomPort && (
            <div
              style={{
                width: '100%',
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 8px',
                borderTop: `1px solid ${borderColor}`,
                color: effectivePortTextColor,
                boxSizing: 'border-box',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '10px',
                  fontWeight: 700,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  lineHeight: 1,
                  whiteSpace: 'nowrap',
                }}
              >
                <UnifiedDirectionArrow angleDeg={bottomArrowAngleDeg} />
                <span>{renderFormattedPortLabel(bottomRowPort!, bottomTransceiver, medium)}</span>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
