import React, { useState, useEffect, useRef } from 'react';
import { VisualNote } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation } from '../../i18n';
import { X, StickyNote, Trash2, Smile, CornerDownLeft, Maximize2, Minimize2, AlignLeft, AlignCenter, AlignRight } from 'lucide-react';
import { formatNoteLineBreaks } from '../../utils/noteUtils';
import { EmojiPickerModal } from '../common/EmojiPickerModal';

interface NoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  noteToEdit?: VisualNote | null;
  onSave: (noteData: Omit<VisualNote, 'id' | 'mapId'>) => void;
  onDelete?: () => void;
}

export const NoteModal: React.FC<NoteModalProps> = ({ isOpen, onClose, noteToEdit, onSave, onDelete }) => {
  const { language } = useAuth();
  const t = getTranslation(language);

  const [text, setText] = useState('');
  const [bgColor, setBgColor] = useState('#3076df');
  const [textColor, setTextColor] = useState('auto');
  const [fontSize, setFontSize] = useState<number>(15);
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('left');
  const [isDynamicSize, setIsDynamicSize] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [isWide, setIsWide] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (noteToEdit) {
      setText(noteToEdit.text);
      setBgColor(noteToEdit.bgColor || '#3076df');
      setTextColor(noteToEdit.textColor || 'auto');
      setFontSize(noteToEdit.fontSize || 15);
      setTextAlign(noteToEdit.textAlign || 'left');
      setIsDynamicSize(!!noteToEdit.isDynamicSize);
      setIsWide(noteToEdit.text.split('\n').length > 3 || noteToEdit.text.length > 80);
    } else {
      setText('');
      setBgColor('#3076df');
      setTextColor('auto');
      setFontSize(15);
      setTextAlign('left');
      setIsDynamicSize(false);
      setIsWide(false);
    }
    setConfirmDelete(false);
    setIsEmojiPickerOpen(false);
  }, [noteToEdit, isOpen]);

  // If user resizes textarea vertically, automatically expand window horizontally to provide more room
  useEffect(() => {
    if (!isOpen || !textareaRef.current) return;
    const el = textareaRef.current;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 110) {
          setIsWide(true);
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setText((prev) => prev + emoji);
      return;
    }
    const start = textarea.selectionStart ?? text.length;
    const end = textarea.selectionEnd ?? text.length;
    const before = text.substring(0, start);
    const after = text.substring(end);
    const updated = before + emoji + after;
    setText(updated);

    requestAnimationFrame(() => {
      textarea.focus();
      const newPos = start + emoji.length;
      textarea.setSelectionRange(newPos, newPos);
    });
  };

  const handleInsertNewline = () => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setText((prev) => prev + '\n');
      return;
    }
    const start = textarea.selectionStart ?? text.length;
    const end = textarea.selectionEnd ?? text.length;
    const before = text.substring(0, start);
    const after = text.substring(end);
    const updated = before + '\n' + after;
    setText(updated);

    requestAnimationFrame(() => {
      textarea.focus();
      const newPos = start + 1;
      textarea.setSelectionRange(newPos, newPos);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl+Enter or Cmd+Enter submits the form
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit(e);
    }
    // Plain Enter naturally creates a new line in textarea!
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = text.trim() ? text : (noteToEdit ? '' : t.typeNoteHere);
    if (!raw.trim()) return;

    // Convert explicit \n sequences to newlines while preserving literal backslashes
    const formattedText = formatNoteLineBreaks(raw);

    const fSize = Number(fontSize) || 15;
    const charW = Math.max(8, Math.round(fSize * 0.65));
    const lineH = Math.max(22, Math.round(fSize * 1.45 + 6));
    const lines = formattedText.split('\n');
    const maxLineLength = Math.max(...lines.map(l => l.length), 10);

    // Compute needed width so text lines fit comfortably without unnecessary wrapping
    const neededWidth = Math.min(560, Math.max(220, maxLineLength * charW + 48));
    const finalWidth = noteToEdit ? Math.max(noteToEdit.width || 220, neededWidth) : neededWidth;

    // Estimate number of lines with wrapping inside finalWidth
    const charsPerLine = Math.max(12, Math.floor((finalWidth - 48) / charW));
    const totalLinesCount = lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
    const neededHeight = Math.max(44, totalLinesCount * lineH + 16);
    const finalHeight = noteToEdit ? Math.max(noteToEdit.height || 44, neededHeight) : neededHeight;

    onSave({
      text: formattedText,
      x: noteToEdit ? noteToEdit.x : 150,
      y: noteToEdit ? noteToEdit.y : 100,
      width: finalWidth,
      height: finalHeight,
      bgColor,
      textColor,
      fontSize: fSize,
      isDynamicSize,
      textAlign
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/40 dark:bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto select-text">
      <div className={`w-full ${isWide ? 'max-w-4xl lg:max-w-5xl' : 'max-w-2xl'} max-h-[min(92vh,calc(100vh-1.5rem))] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 my-auto shrink-0 transition-all duration-200`}>
        <div className="shrink-0 flex items-center justify-between px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2 font-semibold text-purple-600 dark:text-purple-400">
            <StickyNote className="w-5 h-5" />
            <span>{noteToEdit ? t.edit : t.addNote}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsWide(!isWide)}
              title={isWide ? (t.normalSize || 'Звичайний розмір') : (t.expandHorizontally || 'Розширити по горизонталі')}
              className="text-slate-400 hover:text-purple-600 dark:hover:text-purple-300 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {isWide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5 scrollbar-thin">
            <div className="relative">
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  {t.noteText}
                </label>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleInsertNewline}
                    title={t.insertLineBreak || 'Вставити новий рядок'}
                    className="flex items-center justify-center p-1.5 text-slate-600 dark:text-slate-400 hover:text-purple-600 dark:hover:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/30 rounded-md border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                  >
                    <CornerDownLeft className="w-3.5 h-3.5 text-purple-500" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsEmojiPickerOpen(!isEmojiPickerOpen)}
                    className={`flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                      isEmojiPickerOpen
                        ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                        : 'text-slate-700 dark:text-slate-300 hover:text-purple-600 dark:hover:text-purple-300 bg-slate-50 dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Smile className={`w-3.5 h-3.5 ${isEmojiPickerOpen ? 'text-white' : 'text-purple-500 dark:text-purple-400'}`} />
                    <span>{t.emojis || 'Смайлики'}</span>
                  </button>
                </div>
              </div>

              {/* Popup Emoji Picker */}
              <EmojiPickerModal
                isOpen={isEmojiPickerOpen}
                onClose={() => setIsEmojiPickerOpen(false)}
                onSelectEmoji={handleSelectEmoji}
              />

              <textarea
                ref={textareaRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={t.typeNoteHere}
                rows={4}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-purple-500 resize-y min-h-[90px] max-h-[min(185px,25vh)]"
                required={!noteToEdit}
              />

              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500 px-0.5">
                <span>{t.noteLineBreakHint || 'Enter — перенос рядка (або через « \\n »). Ctrl+Enter — зберегти.'}</span>
                <span className="font-mono text-[10px] shrink-0 text-slate-400">{text.length}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">{t.bgColor}</label>
                  <button
                    type="button"
                    onClick={() => setBgColor('#3076df')}
                    className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Авто (#3076df)
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={bgColor === 'auto' ? '#3076df' : bgColor}
                    onChange={(e) => setBgColor(e.target.value)}
                    className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={bgColor}
                    onChange={(e) => setBgColor(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">{t.textColor}</label>
                  <button
                    type="button"
                    onClick={() => setTextColor('auto')}
                    className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Авто
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={textColor === 'auto' ? '#0F172A' : textColor}
                    onChange={(e) => setTextColor(e.target.value)}
                    className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={textColor}
                    onChange={(e) => setTextColor(e.target.value)}
                    placeholder="auto"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.fontSize} (px)</label>
                <input
                  type="number"
                  min={10}
                  max={36}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-purple-500 h-[30px]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">{t.alignment || 'Вирівнювання'}</label>
                <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 h-[30px]">
                  <button
                    type="button"
                    onClick={() => setTextAlign('left')}
                    className={`flex-1 flex items-center justify-center h-full rounded transition-colors cursor-pointer ${
                      textAlign === 'left' ? 'bg-purple-600 text-white font-bold shadow-xs' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title={language === 'UA' ? 'По лівому краю' : 'Align left'}
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTextAlign('center')}
                    className={`flex-1 flex items-center justify-center h-full rounded transition-colors cursor-pointer ${
                      textAlign === 'center' ? 'bg-purple-600 text-white font-bold shadow-xs' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title={language === 'UA' ? 'По центру' : 'Align center'}
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTextAlign('right')}
                    className={`flex-1 flex items-center justify-center h-full rounded transition-colors cursor-pointer ${
                      textAlign === 'right' ? 'bg-purple-600 text-white font-bold shadow-xs' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title={language === 'UA' ? 'По правому краю' : 'Align right'}
                  >
                    <AlignRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-0.5 pb-0.5">
              <input
                type="checkbox"
                id="isDynamicSizeCheckbox"
                checked={isDynamicSize}
                onChange={(e) => setIsDynamicSize(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-purple-600 focus:ring-purple-500 w-4 h-4 cursor-pointer"
              />
              <label htmlFor="isDynamicSizeCheckbox" className="text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-text">
                {t.noteConstantSize || 'Динамічний розмір (залишати розмір нотатки незалежно від масштабування карти)'}
              </label>
            </div>

            <div className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950/60 max-h-[140px] overflow-y-auto scrollbar-thin">
              <span className="block text-[11px] font-medium text-slate-400 mb-1.5">{t.preview}</span>
              <div
                style={{
                  backgroundColor: (!bgColor || bgColor === 'auto') ? '#3076df' : bgColor,
                  color: (!textColor || textColor === 'auto') ? (typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? '#F8FAFC' : '#0F172A') : textColor,
                  fontSize: `${fontSize}px`
                }}
                className="px-3 py-1.5 rounded-lg font-bold shadow-md block w-full whitespace-pre-wrap break-words leading-normal"
              >
                <div className="flex items-start gap-1.5 w-full">
                  <span className="shrink-0 text-sm leading-normal">📌</span>
                  <span 
                    style={{ textAlign }} 
                    className={`leading-normal flex-1 ${
                      textAlign === 'center' ? 'text-center' : textAlign === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    {formatNoteLineBreaks(text) || t.typeNoteHere}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="shrink-0 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
            {confirmDelete ? (
              <div className="flex items-center justify-between w-full bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-lg">
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {t.confirmDeleteNote || 'Видалити цю нотатку?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onDelete?.();
                      onClose();
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-lg shadow-sm cursor-pointer transition-colors"
                  >
                    {t.yes || 'Так'}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setConfirmDelete(false);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer transition-colors"
                  >
                    {t.no || 'Ні'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                {noteToEdit && onDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-600/10 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.delete || 'Видалити'}</span>
                  </button>
                ) : <div />}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-semibold bg-purple-600 hover:bg-purple-500 text-white rounded-lg shadow-md shadow-purple-500/25 cursor-pointer transition-colors"
                  >
                    {t.save}
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

