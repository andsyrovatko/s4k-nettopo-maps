import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Pencil, StickyNote, X } from 'lucide-react';
import { VisualNote } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';
import { formatNoteLineBreaks, resolveNoteColors } from '../../utils/noteUtils';

interface NoteViewerModalProps {
  isOpen: boolean;
  note: VisualNote | null;
  canEdit: boolean;
  onClose: () => void;
  onSaveText: (noteId: string, nextText: string) => void;
}

const IPV4_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const LINK_OR_PHONE_REGEX =
  /(https?:\/\/[^\s<>()]+)|(\+?\d[\d\s().-]{7,}\d)/g;

function renderLinkedNoteText(text: string): React.ReactNode {
  if (!text) return null;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  LINK_OR_PHONE_REGEX.lastIndex = 0;

  while ((match = LINK_OR_PHONE_REGEX.exec(text)) !== null) {
    const start = match.index;
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }

    const urlMatch = match[1];
    const phoneMatch = match[2];

    if (urlMatch) {
      let cleanUrl = urlMatch;
      let trailing = '';
      while (/[.,;!?)]$/.test(cleanUrl)) {
        trailing = cleanUrl.slice(-1) + trailing;
        cleanUrl = cleanUrl.slice(0, -1);
      }
      nodes.push(
        <a
          key={`url-${start}`}
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-600 dark:text-indigo-400 underline break-all hover:text-indigo-500"
        >
          {cleanUrl}
        </a>
      );
      if (trailing) nodes.push(trailing);
      lastIndex = start + urlMatch.length;
      continue;
    }

    if (phoneMatch) {
      const trimmed = phoneMatch.trim();
      const digitsOnly = trimmed.replace(/\D/g, '');
      const looksLikeIp = IPV4_REGEX.test(trimmed);
      const looksLikeDate = ISO_DATE_REGEX.test(trimmed);
      const hasSeparator = /[\s().+-]/.test(trimmed);
      const isValidPhone =
        !looksLikeIp &&
        !looksLikeDate &&
        digitsOnly.length >= 9 &&
        digitsOnly.length <= 15 &&
        (hasSeparator || trimmed.startsWith('+') || digitsOnly.length >= 10);

      if (isValidPhone) {
        const telHref = `tel:${trimmed.startsWith('+') ? '+' : ''}${digitsOnly}`;
        nodes.push(
          <a
            key={`tel-${start}`}
            href={telHref}
            className="text-indigo-600 dark:text-indigo-400 underline hover:text-indigo-500"
          >
            {phoneMatch}
          </a>
        );
      } else {
        nodes.push(phoneMatch);
      }
      lastIndex = start + phoneMatch.length;
    }
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : text;
}

export const NoteViewerModal: React.FC<NoteViewerModalProps> = ({
  isOpen,
  note,
  canEdit,
  onClose,
  onSaveText,
}) => {
  const { language } = useAuth();
  const t = getTranslation(language);

  const [isEditingText, setIsEditingText] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isOpen || !note) {
      setIsEditingText(false);
      setCopied(false);
      return;
    }
    setIsEditingText(false);
    setDraftText(note.text || '');
    setCopied(false);
  }, [isOpen, note?.id]);

  useEffect(() => {
    if (isEditingText && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isEditingText]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!isOpen || !note) return null;

  const { bg } = resolveNoteColors(note.bgColor, note.textColor);
  const formattedText = formatNoteLineBreaks(note.text);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(formattedText);
      } else {
        const el = document.createElement('textarea');
        el.value = formattedText;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !draftText.trim()) return;
    onSaveText(note.id, draftText);
    setIsEditingText(false);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/80 backdrop-blur-xs p-2 sm:p-4 select-text"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40 shadow-xs"
              style={{ backgroundColor: bg }}
            />
            <StickyNote className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
            <span className="truncate">
              {isEditingText ? (t.editNote || 'Edit Note') : (t.noteViewerTitle || 'Map Note')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close || 'Close'}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isEditingText ? (
          <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
            <div className="p-4 space-y-2 overflow-y-auto overscroll-contain">
              <textarea
                ref={textareaRef}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder={t.typeNoteHere}
                rows={6}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-purple-500 resize-y min-h-[140px]"
              />
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 gap-2">
                <span>{t.noteTextOnlyEditHint || 'Text-only quick edit'}</span>
                <span className="font-mono text-[10px] shrink-0">{draftText.length}</span>
              </div>
            </div>

            <div className="shrink-0 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraftText(note.text || '');
                  setIsEditingText(false);
                }}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer transition-colors"
              >
                {t.cancel || 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={!draftText.trim()}
                className="px-4 py-1.5 text-xs font-semibold bg-purple-600 hover:bg-purple-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg shadow-sm cursor-pointer transition-colors"
              >
                {t.save || 'Save'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="p-4 overflow-y-auto overscroll-contain max-h-[60dvh]">
              <div
                style={{ borderLeftColor: bg }}
                className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 border-l-4 px-3.5 py-3 text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words leading-relaxed select-text"
              >
                {renderLinkedNoteText(formattedText)}
              </div>
            </div>

            <div className="shrink-0 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  copied
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? (t.copied || 'Copied!') : (t.copy || 'Copy')}</span>
              </button>

              <div className="flex items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftText(note.text || '');
                      setIsEditingText(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-purple-600/10 text-purple-600 dark:text-purple-400 hover:bg-purple-600 hover:text-white border border-purple-500/20 transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{t.edit || 'Edit'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs font-medium bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer transition-colors"
                >
                  {t.close || 'Close'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
