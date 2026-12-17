import React, { useEffect, useState, useRef } from 'react';
import { X, BookOpen, Loader2, AlertCircle, Globe } from 'lucide-react';
import { Language } from '../../types';
import { getTranslation } from '../../i18n';
import { useAuth } from '../../context/AuthContext';

interface ReadmeModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: Language;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function resolveReadmeImageSrc(rawSrc: string): string {
  const trimmed = rawSrc.trim();
  if (trimmed.startsWith('./docs/')) return trimmed.slice(1);
  if (trimmed.startsWith('docs/')) return `/${trimmed}`;
  return trimmed;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|!\[([^\]]*)\]\(((?:https?:\/\/|\.\/docs\/|\/docs\/)[^\s)]+)\)|\[([^\]]+)\]\(([^)]+)\))/g;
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
          key={`rm-code-${keyIdx++}`}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-indigo-600 dark:text-indigo-300 font-mono text-[11px]"
        >
          {full.slice(1, -1)}
        </code>
      );
    } else if (full.startsWith('**') && full.endsWith('**')) {
      nodes.push(
        <strong key={`rm-bold-${keyIdx++}`} className="font-semibold text-slate-900 dark:text-slate-100">
          {renderInlineMarkdown(full.slice(2, -2))}
        </strong>
      );
    } else if (full.startsWith('*') && full.endsWith('*')) {
      nodes.push(
        <em key={`rm-em-${keyIdx++}`} className="italic text-slate-700 dark:text-slate-300">
          {full.slice(1, -1)}
        </em>
      );
    } else if (full.startsWith('![') && match[3]) {
      const resolvedSrc = resolveReadmeImageSrc(match[3]);
      nodes.push(
        <img
          key={`rm-img-${keyIdx++}`}
          src={resolvedSrc}
          alt={match[2] || ''}
          className="inline-block h-6 mr-1.5 my-0.5 rounded"
        />
      );
    } else if (match[4] && match[5]) {
      const href = match[5];
      if (href.startsWith('#')) {
        nodes.push(
          <a
            key={`rm-anchor-${keyIdx++}`}
            href={href}
            onClick={(e) => {
              e.preventDefault();
              const target = document.getElementById(`readme-${href.slice(1)}`);
              target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
          >
            {match[4]}
          </a>
        );
      } else if (/^https?:\/\//.test(href)) {
        nodes.push(
          <a
            key={`rm-link-${keyIdx++}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
          >
            {match[4]}
          </a>
        );
      } else {
        nodes.push(
          <span key={`rm-path-${keyIdx++}`} className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
            {match[4]}
          </span>
        );
      }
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
  let codeBlock: { lang: string; lines: string[] } | null = null;
  let tableRows: string[][] | null = null;
  let keyIdx = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const ListTag = isOrdered ? 'ol' : 'ul';
    elements.push(
      <ListTag
        key={`rm-list-${keyIdx++}`}
        className={`space-y-1.5 my-2 ${isOrdered ? 'list-decimal pl-5' : 'pl-1'}`}
      >
        {listItems.map((item, idx) => (
          <li
            key={`rm-li-${keyIdx}-${idx}`}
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

  const flushTable = () => {
    if (!tableRows || tableRows.length === 0) return;
    const [header, ...body] = tableRows;
    elements.push(
      <div key={`rm-tbl-${keyIdx++}`} className="my-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200">
            <tr>
              {header.map((cell, cIdx) => (
                <th key={cIdx} className="px-3 py-2 font-semibold border-b border-slate-200 dark:border-slate-700">
                  {renderInlineMarkdown(cell)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900/50">
            {body.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="px-3 py-2 text-slate-700 dark:text-slate-300">
                    {renderInlineMarkdown(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    tableRows = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      flushList();
      flushTable();
      if (!codeBlock) {
        codeBlock = { lang: line.trim().slice(3).trim(), lines: [] };
      } else {
        elements.push(
          <pre
            key={`rm-pre-${keyIdx++}`}
            className="my-2.5 p-3 rounded-lg bg-slate-900 dark:bg-slate-950 text-slate-100 border border-slate-800 overflow-x-auto text-[11px] font-mono leading-relaxed"
          >
            <code>{codeBlock.lines.join('\n')}</code>
          </pre>
        );
        codeBlock = null;
      }
      continue;
    }

    if (codeBlock) {
      codeBlock.lines.push(line);
      continue;
    }

    const trimmed = line.trim();

    if (trimmed === '<div align="center">' || trimmed === '</div>') {
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      flushList();
      const cells = trimmed.slice(1, -1).split('|').map(c => c.trim());
      if (cells.every(c => /^:?-{2,}:?$/.test(c))) {
        continue;
      }
      if (!tableRows) tableRows = [];
      tableRows.push(cells);
      continue;
    } else {
      flushTable();
    }

    if (!trimmed) {
      flushList();
      continue;
    }

    if (trimmed === '---' || trimmed === '***') {
      flushList();
      elements.push(<hr key={`rm-hr-${keyIdx++}`} className="my-4 border-slate-200 dark:border-slate-800" />);
      continue;
    }

    const standaloneImgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (standaloneImgMatch && !standaloneImgMatch[2].includes('img.shields.io')) {
      flushList();
      const resolvedSrc = resolveReadmeImageSrc(standaloneImgMatch[2]);
      elements.push(
        <div key={`rm-fig-${keyIdx++}`} className="my-3">
          <img
            src={resolvedSrc}
            alt={standaloneImgMatch[1] || ''}
            className="w-full max-w-full h-auto rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm"
          />
        </div>
      );
      continue;
    }

    if (trimmed.startsWith('#### ')) {
      flushList();
      const title = trimmed.slice(5);
      elements.push(
        <h4 id={`readme-${slugifyHeading(title)}`} key={`rm-h4-${keyIdx++}`} className="text-xs font-bold text-slate-800 dark:text-slate-100 mt-3 mb-1">
          {renderInlineMarkdown(title)}
        </h4>
      );
      continue;
    }

    if (trimmed.startsWith('### ')) {
      flushList();
      const title = trimmed.slice(4);
      elements.push(
        <h3 id={`readme-${slugifyHeading(title)}`} key={`rm-h3-${keyIdx++}`} className="text-[13px] font-bold text-indigo-700 dark:text-indigo-300 mt-4 mb-1.5">
          {renderInlineMarkdown(title)}
        </h3>
      );
      continue;
    }

    if (trimmed.startsWith('## ')) {
      flushList();
      const title = trimmed.slice(3);
      elements.push(
        <h2 id={`readme-${slugifyHeading(title)}`} key={`rm-h2-${keyIdx++}`} className="text-sm font-bold text-slate-900 dark:text-white mt-5 mb-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
          {renderInlineMarkdown(title)}
        </h2>
      );
      continue;
    }

    if (trimmed.startsWith('# ')) {
      flushList();
      const title = trimmed.slice(2);
      elements.push(
        <h1 id={`readme-${slugifyHeading(title)}`} key={`rm-h1-${keyIdx++}`} className="text-base font-bold text-slate-900 dark:text-white mt-4 mb-2">
          {renderInlineMarkdown(title)}
        </h1>
      );
      continue;
    }

    const bulletMatch = line.match(/^(\s*)[-*•]\s+(.*)$/);
    if (bulletMatch) {
      listItems.push({
        indent: Math.floor(bulletMatch[1].length / 2),
        content: bulletMatch[2],
        ordered: false,
      });
      continue;
    }

    const orderedMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (orderedMatch) {
      listItems.push({
        indent: Math.floor(orderedMatch[1].length / 2),
        content: orderedMatch[2],
        ordered: true,
      });
      continue;
    }

    flushList();
    elements.push(
      <p key={`rm-p-${keyIdx++}`} className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 my-1.5">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }

  flushList();
  flushTable();
  return elements;
}

type ReadmeLang = 'en' | 'uk';

const mapUiLangToReadmeLang = (lang: Language): ReadmeLang => {
  if (lang === 'UA') return 'uk';
  return 'en';
};

export const ReadmeModal: React.FC<ReadmeModalProps> = ({ isOpen, onClose, language }) => {
  const t = getTranslation(language);
  const { branding, githubUrl } = useAuth();
  const [selectedLang, setSelectedLang] = useState<ReadmeLang>(() => mapUiLangToReadmeLang(language));
  const [content, setContent] = useState<string>('');
  const [fileName, setFileName] = useState<string>('README.md');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedLang(mapUiLangToReadmeLang(language));
    }
  }, [isOpen, language]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/readme?lang=${selectedLang}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        if (!cancelled) {
          setContent(data.content || '');
          setFileName(data.fileName || 'README.md');
          scrollContainerRef.current?.scrollTo({ top: 0 });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load README');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedLang]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[320] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/80 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto select-text"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto shrink-0 max-h-[92dvh] flex flex-col text-slate-800 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 shrink-0 gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {t.projectDocumentation || 'Project Documentation (README)'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">{branding.appName} • {fileName}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 text-[11px]">
              <Globe className="w-3 h-3 text-slate-400 ml-1.5" />
              {([
                { id: 'en', label: 'English' },
                { id: 'uk', label: 'Українська' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedLang(tab.id)}
                  className={`px-2 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    selectedLang === tab.id
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {githubUrl && (
              <a
                href={githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="GitHub Repository"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold transition-colors shrink-0"
              >
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true">
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
                </svg>
                <span>GitHub ↗</span>
              </a>
            )}

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title={t.close || 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div ref={scrollContainerRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 custom-scrollbar">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500 dark:text-slate-400 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
              <span className="text-xs">Loading README.md...</span>
            </div>
          ) : error ? (
            <div className="flex items-center gap-2.5 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : (
            <div className="space-y-1">{renderMarkdownBlocks(content)}</div>
          )}
        </div>
      </div>
    </div>
  );
};
