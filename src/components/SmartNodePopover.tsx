import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '../utils/useIsMobile';

interface SmartNodePopoverProps {
  nodeId: string | null;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  zoom: number;
  pan: { x: number; y: number };
  onClose?: () => void;
  children: React.ReactNode;
}

const EDGE_PADDING = 16;
const NODE_GAP = 10;

export const SmartNodePopover: React.FC<SmartNodePopoverProps> = ({
  nodeId,
  canvasRef,
  zoom,
  pan,
  onClose,
  children,
}) => {
  const { isNarrowMobile } = useIsMobile();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<{
    left: number;
    top: number;
    maxHeight?: number;
    maxWidth?: number;
    ready: boolean;
  }>({ left: 0, top: 0, ready: false });

  useLayoutEffect(() => {
    if (isNarrowMobile) return;
    if (!nodeId || !children) {
      setStyle((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const updatePosition = () => {
      const canvasEl = canvasRef.current;
      const popEl = popoverRef.current;
      if (!canvasEl || !popEl) return;

      const nodeEl = canvasEl.querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`) as HTMLElement | null;
      if (!nodeEl) return;

      const canvasRect = canvasEl.getBoundingClientRect();
      const nodeRect = nodeEl.getBoundingClientRect();

      const viewportLeft = Math.max(0, canvasRect.left);
      const viewportTop = Math.max(0, canvasRect.top);
      const viewportRight = Math.min(window.innerWidth, canvasRect.right);
      const viewportBottom = Math.min(window.innerHeight, canvasRect.bottom);

      const availableWidth = Math.max(240, viewportRight - viewportLeft - EDGE_PADDING * 2);
      const availableTotalHeight = Math.max(160, viewportBottom - viewportTop - EDGE_PADDING * 2);

      const popRect = popEl.getBoundingClientRect();
      const popWidth = Math.min(popRect.width || 340, availableWidth);
      const popHeight = popEl.scrollHeight || popRect.height || 240;

      const spaceBelow = viewportBottom - EDGE_PADDING - (nodeRect.bottom + NODE_GAP);
      const spaceAbove = nodeRect.top - NODE_GAP - (viewportTop + EDGE_PADDING);

      let top: number;
      let maxHeight: number | undefined;

      const fitsBelow = popHeight <= spaceBelow;
      const fitsAbove = popHeight <= spaceAbove;

      if (fitsBelow) {
        top = nodeRect.bottom + NODE_GAP;
      } else if (!fitsBelow && spaceAbove > spaceBelow) {
        if (fitsAbove) {
          top = nodeRect.top - popHeight - NODE_GAP;
        } else {
          // Taller than space above; check if it fits in total viewport
          if (popHeight <= availableTotalHeight) {
            top = Math.max(viewportTop + EDGE_PADDING, viewportBottom - EDGE_PADDING - popHeight);
          } else {
            top = viewportTop + EDGE_PADDING;
            maxHeight = availableTotalHeight;
          }
        }
      } else {
        // Prefer below, but clamp if it overflows bottom
        if (popHeight <= availableTotalHeight) {
          top = Math.max(
            viewportTop + EDGE_PADDING,
            Math.min(nodeRect.bottom + NODE_GAP, viewportBottom - EDGE_PADDING - popHeight)
          );
        } else {
          top = viewportTop + EDGE_PADDING;
          maxHeight = availableTotalHeight;
        }
      }

      const maxLeft = Math.max(viewportLeft + EDGE_PADDING, viewportRight - popWidth - EDGE_PADDING);
      const left = Math.max(viewportLeft + EDGE_PADDING, Math.min(nodeRect.left, maxLeft));

      setStyle({
        left: Math.round(left),
        top: Math.round(top),
        maxHeight: maxHeight ? Math.round(maxHeight) : undefined,
        maxWidth: Math.round(availableWidth),
        ready: true,
      });
    };

    updatePosition();

    const popEl = popoverRef.current;
    let resizeObserver: ResizeObserver | null = null;
    if (popEl && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updatePosition();
      });
      resizeObserver.observe(popEl);
    }

    window.addEventListener('resize', updatePosition);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updatePosition);
    };
  }, [nodeId, canvasRef, zoom, pan.x, pan.y, children, isNarrowMobile]);

  if (!nodeId || !children || typeof document === 'undefined') return null;

  if (isNarrowMobile) {
    return createPortal(
      <>
        <div
          onClick={(e) => {
            e.stopPropagation();
            onClose?.();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="fixed inset-0 z-[249] bg-slate-950/40 backdrop-blur-[1px]"
        />
        <div
          ref={popoverRef}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="fixed inset-x-2 bottom-2 z-[250] w-auto max-w-none max-h-[82dvh] flex flex-col rounded-2xl shadow-2xl overflow-hidden select-text cursor-auto"
        >
          {children}
        </div>
      </>,
      document.body
    );
  }

  return createPortal(
    <div
      ref={popoverRef}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: `${style.left}px`,
        top: `${style.top}px`,
        maxHeight: style.maxHeight ? `${style.maxHeight}px` : undefined,
        maxWidth: style.maxWidth ? `${style.maxWidth}px` : undefined,
        overflowY: style.maxHeight ? 'auto' : 'visible',
        visibility: style.ready ? 'visible' : 'hidden',
        zIndex: 250,
      }}
      className="select-text cursor-auto"
    >
      {children}
    </div>,
    document.body
  );
};
