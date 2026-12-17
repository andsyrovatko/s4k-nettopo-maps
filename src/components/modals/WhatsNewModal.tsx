import React, { useEffect, useState } from 'react';
import { X, Sparkles, Loader2, AlertCircle, History } from 'lucide-react';
import { Language } from '../../types';
import { VERSION } from '../../version';
import { useAuth } from '../../context/AuthContext';

interface WhatsNewModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: Language;
}

const BADGE_STYLES: Record<string, string> = {
  NEW: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  FIX: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
  UI: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/30',
  IMPROVED: 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30',
  ALERT: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
};

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Match `[BADGE]`, inline `` `code` ``, `**bold**`, `*italic*`, or `[label](https://...)`
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([A-Z]{2,10})\]|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const full = match[0];
    if (full.startsWith('`') && full.endsWith('`')) {
      nodes.push(
        <code
          key={`md-code-${keyIdx++}`}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-indigo-600 dark:text-indigo-300 font-mono text-[11px]"
        >
          {full.slice(1, -1)}
        </code>
      );
    } else if (full.startsWith('**') && full.endsWith('**')) {
      nodes.push(
        <strong key={`md-bold-${keyIdx++}`} className="font-semibold text-slate-900 dark:text-slate-100">
          {renderInlineMarkdown(full.slice(2, -2))}
        </strong>
      );
    } else if (full.startsWith('*') && full.endsWith('*')) {
      nodes.push(
        <em key={`md-em-${keyIdx++}`} className="italic text-slate-700 dark:text-slate-300">
          {full.slice(1, -1)}
        </em>
      );
    } else if (match[2]) {
      const badgeKey = match[2].toUpperCase();
      const style =
        BADGE_STYLES[badgeKey] ||
        'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30';
      nodes.push(
        <span
          key={`md-badge-${keyIdx++}`}
          className={`inline-flex items-center px-1.5 py-0.5 mr-1.5 rounded text-[10px] font-bold tracking-wide uppercase border align-middle ${style}`}
        >
          {badgeKey}
        </span>
      );
    } else if (match[3] && match[4]) {
      nodes.push(
        <a
          key={`md-link-${keyIdx++}`}
          href={match[4]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
        >
          {match[3]}
        </a>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function renderMarkdownBlocks(markdown: string): React.ReactNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: { indent: number; content: string; ordered: boolean }[] = [];
  let keyIdx = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const ListTag = isOrdered ? 'ol' : 'ul';
    elements.push(
      <ListTag
        key={`md-list-${keyIdx++}`}
        className={`space-y-2 my-2 ${isOrdered ? 'list-decimal pl-5' : 'pl-1'}`}
      >
        {listItems.map((item, idx) => (
          <li
            key={`md-li-${keyIdx}-${idx}`}
            style={item.indent > 0 ? { marginLeft: `${Math.min(item.indent, 4) * 12}px` } : undefined}
            className={
              isOrdered
                ? 'text-xs leading-relaxed text-slate-700 dark:text-slate-300'
                : 'flex items-start gap-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300'
            }
          >
            {!isOrdered && (
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400 mt-1.5 shrink-0" />
            )}
            <span className="flex-1 min-w-0">{renderInlineMarkdown(item.content)}</span>
          </li>
        ))}
      </ListTag>
    );
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      flushList();
      elements.push(<hr key={`md-hr-${keyIdx++}`} className="my-3 border-slate-200 dark:border-slate-800" />);
      continue;
    }

    if (trimmed.startsWith('# ')) {
      flushList();
      elements.push(
        <h2
          key={`md-h1-${keyIdx++}`}
          className="text-base font-bold text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-200 dark:border-slate-800 mb-3"
        >
          {renderInlineMarkdown(trimmed.slice(2).trim())}
        </h2>
      );
      continue;
    }

    if (trimmed.startsWith('## ')) {
      flushList();
      const headingText = trimmed.slice(3).trim();
      const parts = headingText.split(/\s+[—–-]\s+/);
      elements.push(
        <div
          key={`md-h2-${keyIdx++}`}
          className="flex flex-wrap items-center justify-between gap-2 pt-2 pb-1.5 mt-3 first:mt-0 border-b border-slate-200/80 dark:border-slate-800"
        >
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-indigo-500/10 border border-indigo-500/25 text-indigo-600 dark:text-indigo-300 font-mono text-xs font-bold">
            {parts[0]}
          </span>
          {parts[1] && (
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{parts[1]}</span>
          )}
        </div>
      );
      continue;
    }

    if (trimmed.startsWith('### ')) {
      flushList();
      elements.push(
        <h3
          key={`md-h3-${keyIdx++}`}
          className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mt-4 mb-2"
        >
          {renderInlineMarkdown(trimmed.slice(4).trim())}
        </h3>
      );
      continue;
    }

    if (trimmed.startsWith('> ')) {
      flushList();
      elements.push(
        <blockquote
          key={`md-quote-${keyIdx++}`}
          className="border-l-2 border-indigo-500 pl-3 py-1 my-2 text-xs italic text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 rounded-r"
        >
          {renderInlineMarkdown(trimmed.slice(2).trim())}
        </blockquote>
      );
      continue;
    }

    const ulMatch = rawLine.match(/^(\s*)[-*]\s+(.+)$/);
    if (ulMatch) {
      const indent = Math.floor(ulMatch[1].length / 2);
      listItems.push({ indent, content: ulMatch[2].trim(), ordered: false });
      continue;
    }

    const olMatch = rawLine.match(/^(\s*)\d+\.\s+(.+)$/);
    if (olMatch) {
      const indent = Math.floor(olMatch[1].length / 2);
      listItems.push({ indent, content: olMatch[2].trim(), ordered: true });
      continue;
    }

    flushList();
    elements.push(
      <p key={`md-p-${keyIdx++}`} className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 my-1.5">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }

  flushList();
  return elements;
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({ isOpen, onClose, language }) => {
  const { branding } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fullMarkdown, setFullMarkdown] = useState('');
  const [currentReleaseMarkdown, setCurrentReleaseMarkdown] = useState('');
  const [showFullHistory, setShowFullHistory] = useState(false);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Fetch localized changelog markdown from ./docs/ via /api/changelog
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setError('');

    fetch(`/api/changelog?lang=${encodeURIComponent(language)}&version=${encodeURIComponent(VERSION)}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Failed to load release notes');
        }
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setFullMarkdown(data.markdown || '');
        setCurrentReleaseMarkdown(data.currentReleaseMarkdown || data.markdown || '');
      })
      .catch(() => {
        if (cancelled) return;
        const errMap: Record<Language, string> = {
          UA: 'Не вдалося завантажити журнал змін.',
          EN: 'Failed to load changelog.',
          RU: 'Не удалось загрузить журнал изменений.',
          PL: 'Nie udało się załadować dziennika zmian.',
          ES: 'Error al cargar el registro de cambios.',
          DE: 'Änderungsprotokoll konnte nicht geladen werden.',
        };
        setError(errMap[language] || errMap.EN);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, language]);

  if (!isOpen) return null;

  const titleMap: Record<Language, string> = {
    UA: 'Що нового',
    EN: "What's New",
    RU: 'Что нового',
    PL: 'Co nowego',
    ES: 'Novedades',
    DE: 'Neuigkeiten',
  };
  const closeMap: Record<Language, string> = {
    UA: 'Закрити',
    EN: 'Close',
    RU: 'Закрыть',
    PL: 'Zamknij',
    ES: 'Cerrar',
    DE: 'Schließen',
  };
  const currentReleaseMap: Record<Language, string> = {
    UA: 'Поточний реліз',
    EN: 'Current release',
    RU: 'Текущий релиз',
    PL: 'Bieżące wydanie',
    ES: 'Versión actual',
    DE: 'Aktuelle Version',
  };
  const fullHistoryMap: Record<Language, string> = {
    UA: 'Уся історія',
    EN: 'Full history',
    RU: 'Вся история',
    PL: 'Pełna historia',
    ES: 'Historial completo',
    DE: 'Gesamter Verlauf',
  };

  const titleText = titleMap[language] || titleMap.EN;
  const closeLabel = closeMap[language] || closeMap.EN;
  const historyToggleLabel = showFullHistory
    ? (currentReleaseMap[language] || currentReleaseMap.EN)
    : (fullHistoryMap[language] || fullHistoryMap.EN);

  const hasMultipleReleases = (fullMarkdown.match(/^##\s+/gm) || []).length > 1;
  const activeMarkdown = showFullHistory ? fullMarkdown : currentReleaseMarkdown;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-modal-title"
      className="fixed inset-0 z-[350] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-100 my-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 id="whats-new-modal-title" className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                  {titleText}
                </h3>
                <span className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/25 text-indigo-600 dark:text-indigo-300 font-semibold">
                  {VERSION}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{branding.appName}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {hasMultipleReleases && (
              <button
                type="button"
                onClick={() => setShowFullHistory((prev) => !prev)}
                className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/80 transition-colors cursor-pointer"
              >
                <History className="w-3 h-3" />
                <span>{historyToggleLabel}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-3.5 sm:p-5 overflow-y-auto overscroll-contain flex-1 min-h-0 space-y-1">
          {loading ? (
            <div className="flex items-center justify-center py-12 gap-2 text-indigo-600 dark:text-indigo-400 text-xs">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{language === 'UA' ? 'Завантаження...' : language === 'RU' ? 'Загрузка...' : 'Loading...'}</span>
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : (
            <div className="space-y-1">{renderMarkdownBlocks(activeMarkdown)}</div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            {closeLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

