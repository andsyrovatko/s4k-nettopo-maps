import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Search, X, Clock, Sparkles } from 'lucide-react';
import { EMOJI_CATEGORIES, getRecentEmojis, saveRecentEmoji } from '../../utils/noteUtils';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';

interface EmojiPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectEmoji: (emoji: string) => void;
}

export const EmojiPickerModal: React.FC<EmojiPickerModalProps> = ({
  isOpen,
  onClose,
  onSelectEmoji
}) => {
  const { language } = useAuth();
  const t = getTranslation(language);

  const [activeCategory, setActiveCategory] = useState<string>('recent');
  const [searchQuery, setSearchQuery] = useState('');
  const [recentList, setRecentList] = useState<string[]>([]);
  const [hoveredEmoji, setHoveredEmoji] = useState<{ emoji: string; name: string } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setRecentList(getRecentEmojis());
      setSearchQuery('');
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  // Click outside to close
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  // Filter emojis based on search query
  const filteredEmojis = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const q = searchQuery.toLowerCase().trim();
    const results: { emoji: string; name: string }[] = [];
    const seen = new Set<string>();

    for (const cat of EMOJI_CATEGORIES) {
      for (const item of cat.emojis) {
        if (seen.has(item.emoji)) continue;
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesKeywords = item.keywords.some(k => k.toLowerCase().includes(q));
        const matchesEmoji = item.emoji.includes(q);
        if (matchesName || matchesKeywords || matchesEmoji) {
          seen.add(item.emoji);
          results.push({ emoji: item.emoji, name: item.name });
        }
      }
    }
    return results;
  }, [searchQuery]);

  if (!isOpen) return null;

  const handleEmojiClick = (emoji: string, name?: string) => {
    saveRecentEmoji(emoji);
    setRecentList(getRecentEmojis());
    onSelectEmoji(emoji);
  };

  const getCategoryTitle = (catId: string) => {
    const cat = EMOJI_CATEGORIES.find(c => c.id === catId);
    if (!cat) return '';
    if (language === 'UA') return cat.nameUA;
    if (language === 'RU') return cat.nameRU;
    return cat.nameEN;
  };

  return (
    <div
      ref={containerRef}
      className="absolute top-full right-0 mt-2 z-[400] w-80 sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95 duration-150"
      style={{ maxHeight: '420px' }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {language === 'UA' ? 'Вибір смайликів' : language === 'RU' ? 'Выбор смайликов' : 'Emoji Picker'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-md transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search Bar */}
      <div className="p-2.5 border-b border-slate-100 dark:border-slate-800">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-2.5 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              language === 'UA'
                ? 'Пошук (сервер, wi-fi, аварія, ок...)'
                : language === 'RU'
                ? 'Поиск (сервер, wi-fi, авария, ок...)'
                : 'Search (server, wifi, alert, ok...)'
            }
            className="w-full bg-slate-100 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 rounded-lg pl-8 pr-7 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 border border-transparent focus:border-purple-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Category Tabs (shown when not searching) */}
      {!searchQuery && (
        <div className="flex items-center gap-1 px-2 py-1.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveCategory('recent')}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors shrink-0 ${
              activeCategory === 'recent'
                ? 'bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={language === 'UA' ? 'Нещодавні' : language === 'RU' ? 'Недавние' : 'Recent'}
          >
            <Clock className="w-3 h-3" />
            <span>{language === 'UA' ? 'Часті' : language === 'RU' ? 'Частые' : 'Recent'}</span>
          </button>

          {EMOJI_CATEGORIES.map((cat) => {
            const isSelected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors shrink-0 ${
                  isSelected
                    ? 'bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title={getCategoryTitle(cat.id)}
              >
                <span>{cat.icon}</span>
                <span>{getCategoryTitle(cat.id).split(' ')[0]}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Emoji Grid Area */}
      <div className="flex-1 overflow-y-auto p-2.5 max-h-56 min-h-[160px] custom-scrollbar">
        {searchQuery ? (
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5 px-1">
              {filteredEmojis && filteredEmojis.length > 0
                ? `${language === 'UA' ? 'Знайдено' : language === 'RU' ? 'Найдено' : 'Found'}: ${filteredEmojis.length}`
                : language === 'UA' ? 'Нічого не знайдено' : language === 'RU' ? 'Ничего не найдено' : 'No results found'}
            </div>
            {filteredEmojis && filteredEmojis.length > 0 ? (
              <div className="grid grid-cols-8 gap-1">
                {filteredEmojis.map((item, idx) => (
                  <button
                    key={`${item.emoji}-${idx}`}
                    type="button"
                    onClick={() => handleEmojiClick(item.emoji, item.name)}
                    onMouseEnter={() => setHoveredEmoji({ emoji: item.emoji, name: item.name })}
                    onMouseLeave={() => setHoveredEmoji(null)}
                    className="h-9 flex items-center justify-center text-xl rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/40 hover:scale-125 transition-transform duration-75 cursor-pointer active:scale-95"
                  >
                    {item.emoji}
                  </button>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">
                🔍 {language === 'UA' ? 'Спробуйте інший запит' : language === 'RU' ? 'Попробуйте другой запрос' : 'Try another query'}
              </div>
            )}
          </div>
        ) : (
          <div>
            {activeCategory === 'recent' ? (
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5 px-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>{language === 'UA' ? 'Останні використані' : language === 'RU' ? 'Недавно использованные' : 'Recently Used'}</span>
                </div>
                <div className="grid grid-cols-8 gap-1 mb-3">
                  {recentList.map((emoji, idx) => (
                    <button
                      key={`recent-${emoji}-${idx}`}
                      type="button"
                      onClick={() => handleEmojiClick(emoji)}
                      onMouseEnter={() => setHoveredEmoji({ emoji, name: '' })}
                      onMouseLeave={() => setHoveredEmoji(null)}
                      className="h-9 flex items-center justify-center text-xl rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/40 hover:scale-125 transition-transform duration-75 cursor-pointer active:scale-95"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>

                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5 px-1 border-t border-slate-100 dark:border-slate-800 pt-2">
                  {language === 'UA' ? 'Популярні для схем' : language === 'RU' ? 'Популярные для схем' : 'Popular for diagrams'}
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {EMOJI_CATEGORIES[0].emojis.slice(0, 16).map((item, idx) => (
                    <button
                      key={`pop-${item.emoji}-${idx}`}
                      type="button"
                      onClick={() => handleEmojiClick(item.emoji, item.name)}
                      onMouseEnter={() => setHoveredEmoji({ emoji: item.emoji, name: item.name })}
                      onMouseLeave={() => setHoveredEmoji(null)}
                      className="h-9 flex items-center justify-center text-xl rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/40 hover:scale-125 transition-transform duration-75 cursor-pointer active:scale-95"
                    >
                      {item.emoji}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5 px-1">
                  {getCategoryTitle(activeCategory)}
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {EMOJI_CATEGORIES.find(c => c.id === activeCategory)?.emojis.map((item, idx) => (
                    <button
                      key={`${item.emoji}-${idx}`}
                      type="button"
                      onClick={() => handleEmojiClick(item.emoji, item.name)}
                      onMouseEnter={() => setHoveredEmoji({ emoji: item.emoji, name: item.name })}
                      onMouseLeave={() => setHoveredEmoji(null)}
                      className="h-9 flex items-center justify-center text-xl rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/40 hover:scale-125 transition-transform duration-75 cursor-pointer active:scale-95"
                    >
                      {item.emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Preview / Hint */}
      <div className="px-3 py-1.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 flex items-center justify-between text-[11px] text-slate-500 min-h-[28px]">
        {hoveredEmoji ? (
          <div className="flex items-center gap-1.5 truncate">
            <span className="text-sm">{hoveredEmoji.emoji}</span>
            <span className="truncate font-medium text-slate-700 dark:text-slate-300">{hoveredEmoji.name}</span>
          </div>
        ) : (
          <span className="text-slate-400 text-[10px]">
            {language === 'UA' ? 'Клікніть, щоб вставити в текст' : language === 'RU' ? 'Кликните, чтобы вставить в текст' : 'Click to insert into note'}
          </span>
        )}
        <span className="text-[10px] text-purple-600 dark:text-purple-400 font-medium shrink-0">
          {language === 'UA' ? '1 клік' : '1 click'}
        </span>
      </div>
    </div>
  );
};
