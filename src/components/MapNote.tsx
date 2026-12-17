import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Unlock } from 'lucide-react';
import { VisualNote } from '../types';
import { formatNoteLineBreaks, resolveNoteColors } from '../utils/noteUtils';

export type NoteResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

interface MapNoteProps {
  note: VisualNote;
  renderX: number;
  renderY: number;
  explicitWidth?: number | null;
  explicitHeight?: number | null;
  isCustomSized: boolean;
  scaleVal: number;
  isEditMode: boolean;
  isMobile?: boolean;
  isSelected: boolean;
  isOverlapped: boolean;
  isDragging: boolean;
  isResizing: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: (e: React.MouseEvent) => void;
  onStartResize: (
    handle: NoteResizeHandle,
    e: React.MouseEvent,
    measuredRect: { w: number; h: number }
  ) => void;
  onResetSize: () => void;
  onToggleSizeLock: () => void;
  onMeasure: (id: string, w: number, h: number) => void;
  t: Record<string, any>;
}

const RESIZE_HANDLES: ReadonlyArray<{
  key: NoteResizeHandle;
  pos: string;
  cursor: string;
}> = [
  { key: 'nw', pos: '-top-1.5 -left-1.5', cursor: 'cursor-nwse-resize' },
  { key: 'ne', pos: '-top-1.5 -right-1.5', cursor: 'cursor-nesw-resize' },
  { key: 'sw', pos: '-bottom-1.5 -left-1.5', cursor: 'cursor-nesw-resize' },
  { key: 'se', pos: '-bottom-1.5 -right-1.5', cursor: 'cursor-nwse-resize' },
];

export const MapNote: React.FC<MapNoteProps> = ({
  note,
  renderX,
  renderY,
  explicitWidth,
  explicitHeight,
  isCustomSized,
  scaleVal,
  isEditMode,
  isMobile = false,
  isSelected,
  isOverlapped,
  isDragging,
  isResizing,
  onMouseDown,
  onClick,
  onDoubleClick,
  onStartResize,
  onResetSize,
  onToggleSizeLock,
  onMeasure,
  t,
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const [isOverflowing, setIsOverflowing] = useState(false);
  const [hoveredRect, setHoveredRect] = useState<DOMRect | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false,
  });

  const { bg, text } = resolveNoteColors(note.bgColor, note.textColor);
  const formattedText = formatNoteLineBreaks(note.text);
  const sizeLocked = Boolean(note.sizeLocked);

  const measureNoteAndOverflow = () => {
    const outerEl = outerRef.current;
    const contentEl = contentRef.current;
    if (!outerEl || !contentEl) return;

    onMeasure(note.id, outerEl.offsetWidth, outerEl.offsetHeight);

    const overflowing =
      isCustomSized &&
      (contentEl.scrollHeight > contentEl.clientHeight + 1 ||
        contentEl.scrollWidth > contentEl.clientWidth + 1);
    setIsOverflowing((prev) => (prev === overflowing ? prev : overflowing));
  };

  useLayoutEffect(() => {
    measureNoteAndOverflow();
  }, [
    note.id,
    note.text,
    note.fontSize,
    note.textAlign,
    explicitWidth,
    explicitHeight,
    isCustomSized,
  ]);

  useEffect(() => {
    const outerEl = outerRef.current;
    const contentEl = contentRef.current;
    if (!outerEl || !contentEl || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      measureNoteAndOverflow();
    });
    observer.observe(outerEl);
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, [note.id, isCustomSized]);

  useEffect(() => {
    if (isDragging || isResizing || !isOverflowing) {
      setHoveredRect(null);
    }
  }, [isDragging, isResizing, isOverflowing]);

  useLayoutEffect(() => {
    if (!hoveredRect || !isOverflowing || !isCustomSized || isDragging || isResizing) {
      setTooltipPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const tipEl = tooltipRef.current;
    const tipWidth = tipEl?.offsetWidth || 320;
    const tipHeight = tipEl?.offsetHeight || 120;
    const margin = 12;
    const gap = 8;

    const spaceBelow = window.innerHeight - hoveredRect.bottom - gap - margin;
    const spaceAbove = hoveredRect.top - gap - margin;

    let top = hoveredRect.bottom + gap;
    if (tipHeight > spaceBelow && spaceAbove > spaceBelow) {
      top = Math.max(margin, hoveredRect.top - tipHeight - gap);
    } else if (tipHeight > spaceBelow) {
      top = Math.max(margin, window.innerHeight - tipHeight - margin);
    }

    const maxLeft = Math.max(margin, window.innerWidth - tipWidth - margin);
    const left = Math.max(margin, Math.min(hoveredRect.left, maxLeft));

    setTooltipPos({ left: Math.round(left), top: Math.round(top), ready: true });
  }, [hoveredRect, isOverflowing, isCustomSized, isDragging, isResizing, formattedText]);

  const handleMouseEnter = () => {
    if (isMobile || !isCustomSized || !isOverflowing || isDragging || isResizing) return;
    if (outerRef.current) {
      setHoveredRect(outerRef.current.getBoundingClientRect());
    }
  };

  const handleMouseLeave = () => {
    if (hoveredRect) setHoveredRect(null);
  };

  const showResizeHandles = isEditMode && !sizeLocked;

  const sizeStyle: React.CSSProperties = isCustomSized
    ? {
        width: explicitWidth ? `${explicitWidth}px` : undefined,
        height: explicitHeight ? `${explicitHeight}px` : undefined,
      }
    : {};

  return (
    <>
      <div
        ref={outerRef}
        onMouseDown={onMouseDown}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={{
          left: `${renderX}px`,
          top: `${renderY}px`,
          ...sizeStyle,
          backgroundColor: bg,
          color: text,
          fontSize: `${note.fontSize || 15}px`,
          transform: isDragging
            ? `scale(${scaleVal * 1.05})`
            : scaleVal !== 1
              ? `scale(${scaleVal})`
              : undefined,
          transformOrigin: 'center',
          boxSizing: 'border-box',
        }}
        className={`group/note absolute z-20 rounded-lg shadow-xl font-bold tracking-wide border overflow-visible ${
          !isCustomSized ? 'w-fit h-fit max-w-[360px]' : ''
        } ${isEditMode ? 'cursor-move' : isMobile ? 'cursor-pointer' : 'cursor-default'} ${
          isDragging || isResizing ? '' : 'transition-colors transition-shadow'
        } ${
          isNoteSelectedStyle(isSelected, isOverlapped, isDragging)
        }`}
      >
        <div
          ref={contentRef}
          className={`w-full h-full rounded-[inherit] px-3.5 py-2.5 relative ${
            isCustomSized ? 'overflow-hidden' : ''
          }`}
        >
          <div className="flex items-start gap-2 w-full">
            <span className="shrink-0 leading-snug select-none">📌</span>
            <span
              style={{ textAlign: note.textAlign || 'left' }}
              className={`whitespace-pre-wrap break-words min-w-0 flex-1 leading-snug select-none ${
                note.textAlign === 'center'
                  ? 'text-center'
                  : note.textAlign === 'right'
                    ? 'text-right'
                    : 'text-left'
              }`}
            >
              {formattedText}
            </span>
          </div>

          {isCustomSized && isOverflowing && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-5 flex items-end justify-center pb-0.5 rounded-b-[inherit]"
              style={{ background: `linear-gradient(to bottom, transparent, ${bg} 85%)` }}
            >
              <span className="text-[10px] leading-none opacity-85 font-bold tracking-widest">
                •••
              </span>
            </div>
          )}
        </div>

        {/* Quick Size Lock Toggle (Edit Mode) */}
        {isEditMode && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSizeLock();
            }}
            title={
              sizeLocked
                ? t.noteSizeUnlockTooltip || 'Unlock size (enable resize handles)'
                : t.noteSizeLockTooltip || 'Lock size (prevent accidental resizing)'
            }
            className={`absolute -top-2.5 right-2.5 z-30 flex items-center justify-center w-5 h-5 rounded-full border shadow-md transition-opacity cursor-pointer ${
              sizeLocked
                ? 'bg-amber-500 text-slate-950 border-white opacity-100 hover:bg-amber-400'
                : 'bg-slate-800/90 text-slate-100 border-white/70 opacity-0 group-hover/note:opacity-100 hover:bg-slate-700'
            }`}
          >
            {sizeLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
          </button>
        )}

        {/* 4 Corner Resize Handles (Edit Mode & unlocked size) */}
        {showResizeHandles &&
          RESIZE_HANDLES.map((h) => (
            <div
              key={h.key}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                const measuredW = outerRef.current?.offsetWidth || explicitWidth || 160;
                const measuredH = outerRef.current?.offsetHeight || explicitHeight || 44;
                onStartResize(h.key, e, { w: measuredW, h: measuredH });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onResetSize();
              }}
              title={t.noteResizeHandleHint || 'Drag to resize • Double-click to auto-size'}
              style={{ backgroundColor: bg }}
              className={`absolute ${h.pos} z-30 w-3 h-3 rounded-sm border border-white shadow-sm pointer-events-auto ${h.cursor} hover:scale-125 transition-all ${
                isSelected || isResizing
                  ? 'opacity-100'
                  : 'opacity-0 group-hover/note:opacity-100'
              }`}
            />
          ))}
      </div>

      {/* Full-Text Hover Tooltip when manually resized note clips text */}
      {!isMobile &&
        isCustomSized &&
        isOverflowing &&
        hoveredRect &&
        !isDragging &&
        !isResizing &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            style={{
              left: `${tooltipPos.left}px`,
              top: `${tooltipPos.top}px`,
              borderLeftColor: bg,
              visibility: tooltipPos.ready ? 'visible' : 'hidden',
            }}
            className="pointer-events-none fixed z-[260] max-w-[420px] bg-slate-900/95 text-slate-100 border border-slate-700/80 border-l-4 rounded-xl shadow-2xl px-3.5 py-2.5 backdrop-blur-md"
          >
            <div className="flex items-start gap-2 text-xs leading-snug">
              <span className="shrink-0 select-none">📌</span>
              <span className="whitespace-pre-wrap break-words font-medium">{formattedText}</span>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

function isNoteSelectedStyle(
  isSelected: boolean,
  isOverlapped: boolean,
  isDragging: boolean
): string {
  if (isSelected) {
    return 'ring-4 ring-white border-white shadow-[0_0_25px_rgba(255,255,255,1)] brightness-125 animate-pulse z-50';
  }
  if (isOverlapped) {
    return 'ring-4 ring-amber-400 border-amber-300 shadow-amber-500/80 brightness-110 animate-pulse';
  }
  if (isDragging) {
    return 'border-white/20 shadow-2xl ring-2 ring-white/50 z-30';
  }
  return 'border-white/20';
}
