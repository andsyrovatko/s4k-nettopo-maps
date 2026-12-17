/**
 * Utilities for formatting map notes, sizing, colors, and emojis
 */
import type { VisualNote } from '../types';

export const NOTE_MIN_WIDTH = 80;
export const NOTE_MIN_HEIGHT = 36;
export const NOTE_AUTO_MAX_WIDTH = 360;
export const NOTE_DEFAULT_BG = '#3076df';

export interface NoteColorPreset {
  id: string;
  hex: string;
  label: string;
}

export const NOTE_COLOR_PRESETS: readonly NoteColorPreset[] = [
  { id: 'blue', hex: '#3076df', label: 'Blue' },
  { id: 'indigo', hex: '#4f46e5', label: 'Indigo' },
  { id: 'emerald', hex: '#10b981', label: 'Emerald' },
  { id: 'amber', hex: '#f59e0b', label: 'Amber' },
  { id: 'rose', hex: '#e11d48', label: 'Rose' },
  { id: 'purple', hex: '#9333ea', label: 'Purple' },
  { id: 'slate', hex: '#334155', label: 'Slate' },
] as const;

/**
 * Returns true only when a note was explicitly custom-sized by the user
 * and has a positive finite width or height. Legacy notes without
 * `customSize: true` automatically migrate to tight content auto-fit.
 */
export function hasCustomNoteSize(
  note?: Pick<VisualNote, 'width' | 'height' | 'customSize'> | null
): boolean {
  if (!note || note.customSize !== true) return false;
  const hasW = typeof note.width === 'number' && Number.isFinite(note.width) && note.width > 0;
  const hasH = typeof note.height === 'number' && Number.isFinite(note.height) && note.height > 0;
  return hasW || hasH;
}

/**
 * Computes a high-contrast automatic text color for a given note background hex color.
 */
export function getAutoNoteTextColor(bgColor?: string): string {
  const raw = (!bgColor || bgColor === 'auto') ? NOTE_DEFAULT_BG : bgColor.trim();
  let hex = raw.startsWith('#') ? raw.slice(1) : raw;
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    hex = hex.split('').map((c) => c + c).join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
    hex = NOTE_DEFAULT_BG.slice(1);
  }
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.58 ? '#0F172A' : '#F8FAFC';
}

/**
 * Resolves effective background and text colors for a map note or modal preview.
 */
export function resolveNoteColors(
  bgColor?: string,
  textColor?: string
): { bg: string; text: string } {
  const bg = (!bgColor || bgColor === 'auto') ? NOTE_DEFAULT_BG : bgColor;
  const text = (!textColor || textColor === 'auto') ? getAutoNoteTextColor(bg) : textColor;
  return { bg, text };
}

/**
 * Replaces explicit escaped "\n" sequences with actual newlines,
 * while preserving literal backslash ("\") characters.
 */
export function formatNoteLineBreaks(text: string): string {
  if (!text) return '';
  return text.replace(/\\n/g, '\n');
}

export interface EmojiItem {
  emoji: string;
  name: string;
  keywords: string[];
}

export interface EmojiCategory {
  id: string;
  nameUA: string;
  nameEN: string;
  nameRU: string;
  icon: string;
  emojis: EmojiItem[];
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'network',
    nameUA: 'Мережа та IT',
    nameEN: 'Network & IT',
    nameRU: 'Сеть и IT',
    icon: '🌐',
    emojis: [
      { emoji: '🖥️', name: 'Компʼютер / Сервер', keywords: ['комп', 'пк', 'сервер', 'server', 'desktop', 'pc'] },
      { emoji: '💻', name: 'Ноутбук', keywords: ['ноут', 'ноутбук', 'laptop'] },
      { emoji: '🖨️', name: 'Принтер / МФУ', keywords: ['принтер', 'мфу', 'printer'] },
      { emoji: '📡', name: 'Антена / Wi-Fi', keywords: ['антена', 'wifi', 'вайфай', 'ap', 'радіо', 'radio'] },
      { emoji: '🌐', name: 'Інтернет / WAN', keywords: ['інтернет', 'wan', 'web', 'мережа', 'internet'] },
      { emoji: '🔌', name: 'Кабель / Патч-корд', keywords: ['кабель', 'живлення', 'вилка', 'розетка', 'cable', 'power'] },
      { emoji: '🔋', name: 'ДБЖ / Батарея', keywords: ['дбж', 'ups', 'акумулятор', 'батарея', 'battery'] },
      { emoji: '⚡', name: 'Живлення / 220V', keywords: ['фаза', '220v', 'напруга', 'струм', 'електрика', 'volt', 'power'] },
      { emoji: '💾', name: 'Сховище / NAS', keywords: ['диск', 'нас', 'nas', 'дисковод', 'storage', 'hdd', 'ssd'] },
      { emoji: '🗄️', name: 'Серверна стійка', keywords: ['стійка', 'шафа', 'серверна', 'rack', 'cabinet'] },
      { emoji: '🖲️', name: 'Обладнання / Світч', keywords: ['комутатор', 'світч', 'switch', 'hub'] },
      { emoji: '🔧', name: 'Техроботи / Сервіс', keywords: ['ремонт', 'налаштування', 'сервіс', 'ключ', 'repair'] },
      { emoji: '🔨', name: 'Монтаж / Будівництво', keywords: ['монтаж', 'молоток', 'робота', 'build'] },
      { emoji: '⚙️', name: 'Конфігурація', keywords: ['налаштування', 'конфіг', 'шестірня', 'settings'] },
      { emoji: '🔒', name: 'Захищено / Заблоковано', keywords: ['замок', 'пароль', 'блок', 'lock'] },
      { emoji: '🔓', name: 'Відкрито / Доступ', keywords: ['відкрито', 'unlock', 'open'] },
      { emoji: '🔑', name: 'Ключ / Доступ', keywords: ['ключ', 'пароль', 'key', 'access'] },
      { emoji: '🛡️', name: 'Firewall / Захист', keywords: ['фаєрвол', 'захист', 'щит', 'shield', 'security'] },
      { emoji: '🚨', name: 'Аварія / Тривога', keywords: ['тривога', 'аварія', 'сирена', 'alert', 'alarm'] },
      { emoji: '📶', name: 'Рівень сигналу', keywords: ['сигнал', 'антена', 'лінк', 'signal'] },
      { emoji: '🏢', name: 'Офіс / Будівля', keywords: ['будинок', 'офіс', 'вузол', 'building'] },
      { emoji: '🏠', name: 'Абонент / Дім', keywords: ['дім', 'хата', 'клієнт', 'home'] },
      { emoji: '📦', name: 'Муфта / Бокс', keywords: ['бокс', 'коробка', 'муфта', 'box'] },
      { emoji: '🏷️', name: 'Маркування / Тег', keywords: ['тег', 'мітка', 'назва', 'tag', 'label'] },
      { emoji: '📍', name: 'Локація / Вузол', keywords: ['точка', 'вузол', 'адреса', 'location', 'pin'] },
      { emoji: '📌', name: 'Пін / Нотатка', keywords: ['пін', 'нотатка', 'закріпити', 'pin', 'note'] },
      { emoji: '🧭', name: 'Напрямок / Траса', keywords: ['компас', 'напрям', 'траса'] },
      { emoji: '📸', name: 'Камера / Відео', keywords: ['камера', 'відео', 'cctv', 'camera'] },
      { emoji: '📞', name: 'IP-Телефонія / SIP', keywords: ['телефон', 'sip', 'voip', 'phone'] },
      { emoji: '🛜', name: 'Бездротова мережа', keywords: ['вайфай', 'wifi', 'wireless'] },
      { emoji: '🛰️', name: 'Супутник / Starlink', keywords: ['старлінк', 'супутник', 'starlink', 'satellite'] },
      { emoji: '🚀', name: 'Швидкість / Гігабіт', keywords: ['швидкість', 'лінк', 'гігабіт', 'fast', 'speed'] }
    ]
  },
  {
    id: 'status',
    nameUA: 'Статуси та Індикатори',
    nameEN: 'Status & Indicators',
    nameRU: 'Статусы и Индикаторы',
    icon: '🟢',
    emojis: [
      { emoji: '🟢', name: 'Працює (В нормі)', keywords: ['онлайн', 'працює', 'зелений', 'ok', 'up', 'online'] },
      { emoji: '🟡', name: 'Попередження', keywords: ['варнінг', 'попередження', 'жовтий', 'warning', 'warn'] },
      { emoji: '🔴', name: 'Аварія (Не працює)', keywords: ['офлайн', 'впав', 'аварія', 'червоний', 'down', 'offline', 'error'] },
      { emoji: '🟣', name: 'Техобслуговування', keywords: ['то', 'роботи', 'фіолетовий', 'maintenance'] },
      { emoji: '🔵', name: 'Інформація', keywords: ['інфо', 'синій', 'info'] },
      { emoji: '🟠', name: 'Очікування / Буфер', keywords: ['очікування', 'помаранчевий', 'pending'] },
      { emoji: '⚪', name: 'Невідомо', keywords: ['сірий', 'білий', 'невідомо', 'unknown'] },
      { emoji: '⚫', name: 'Відключено', keywords: ['вимкнено', 'чорний', 'disabled'] },
      { emoji: '✅', name: 'Підтверджено / OK', keywords: ['галочка', 'так', 'ok', 'check', 'done'] },
      { emoji: '❌', name: 'Збій / Помилка', keywords: ['хрестик', 'помилка', 'ні', 'fail', 'cross'] },
      { emoji: '⚠️', name: 'Увага / Застереження', keywords: ['увага', 'трикутник', 'warning'] },
      { emoji: '⛔', name: 'Заборонено', keywords: ['заборона', 'проїзд', 'stop', 'forbidden'] },
      { emoji: '🛑', name: 'Стоп', keywords: ['стоп', 'зупинка', 'stop'] },
      { emoji: '🔔', name: 'Сповіщення', keywords: ['дзвінок', 'сповіщення', 'нотифікація', 'bell'] },
      { emoji: '🔕', name: 'Без звуку', keywords: ['тиша', 'вимкнено звук', 'mute'] },
      { emoji: '💡', name: 'Ідея / Світло', keywords: ['лампа', 'світло', 'ідея', 'idea', 'light'] },
      { emoji: '💤', name: 'Спить / Простій', keywords: ['сон', 'простій', 'sleep'] },
      { emoji: '⏳', name: 'Обробка / Таймер', keywords: ['годинник', 'пісок', 'чекайте', 'wait'] },
      { emoji: '⏱️', name: 'Секундомір / Пінг', keywords: ['пінг', 'мс', 'час', 'ping', 'ms'] },
      { emoji: '⏰', name: 'Будильник / Дедлайн', keywords: ['термін', 'дедлайн', 'alarm'] },
      { emoji: '📅', name: 'Дата / План', keywords: ['календар', 'дата', 'date'] },
      { emoji: '🔥', name: 'Критично / Горить', keywords: ['вогонь', 'пожежа', 'критично', 'fire', 'critical'] },
      { emoji: '💥', name: 'Вибух / Обрив', keywords: ['обрив', 'краш', 'crash'] },
      { emoji: '✨', name: 'Нове обладнання', keywords: ['нове', 'новий', 'new'] },
      { emoji: '💯', name: '100% Норма', keywords: ['100', 'ідеально', 'perfect'] },
      { emoji: '🆗', name: 'OK', keywords: ['ок', 'добре', 'ok'] },
      { emoji: '🆘', name: 'SOS', keywords: ['сос', 'допомога', 'sos'] },
      { emoji: 'ℹ️', name: 'Довідка', keywords: ['інформація', 'довідка', 'info'] }
    ]
  },
  {
    id: 'symbols',
    nameUA: 'Значки та Стрілки',
    nameEN: 'Symbols & Arrows',
    nameRU: 'Значки и Стрелки',
    icon: '➡️',
    emojis: [
      { emoji: '➡️', name: 'Праворуч', keywords: ['вправо', 'вхід', 'вихід', 'right'] },
      { emoji: '⬅️', name: 'Ліворуч', keywords: ['вліво', 'left'] },
      { emoji: '⬆️', name: 'Вгору', keywords: ['вгору', 'up'] },
      { emoji: '⬇️', name: 'Вниз', keywords: ['вниз', 'down'] },
      { emoji: '↗️', name: 'Вгору-Праворуч', keywords: ['діагональ'] },
      { emoji: '↘️', name: 'Вниз-Праворуч', keywords: ['діагональ'] },
      { emoji: '🔄', name: 'Рестарт / Синхронізація', keywords: ['рестарт', 'оновлення', 'sync', 'reload'] },
      { emoji: '🔁', name: 'Кільце / Петля', keywords: ['петля', 'кільце', 'loop'] },
      { emoji: '➕', name: 'Плюс / Додати', keywords: ['плюс', 'plus', 'add'] },
      { emoji: '➖', name: 'Мінус / Відняти', keywords: ['мінус', 'minus'] },
      { emoji: '✖️', name: 'Множення / Закрити', keywords: ['хрест', 'multiply'] },
      { emoji: '➗', name: 'Ділення / Сплітер', keywords: ['поділ', 'сплітер', 'divide'] },
      { emoji: '❓', name: 'Питання', keywords: ['питання', 'question'] },
      { emoji: '❗', name: 'Знак оклику', keywords: ['важливо', 'увага', 'exclamation'] },
      { emoji: '💬', name: 'Коментар', keywords: ['чат', 'коментар', 'comment'] },
      { emoji: '💭', name: 'Думка', keywords: ['думка', 'thought'] },
      { emoji: '📢', name: 'Оголошення', keywords: ['рупор', 'оголошення', 'broadcast'] },
      { emoji: '📝', name: 'Замітка', keywords: ['нотатка', 'лист', 'memo', 'note'] },
      { emoji: '📋', name: 'Акт / Наряд', keywords: ['планшет', 'наряд', 'clipboard'] },
      { emoji: '📄', name: 'Документ / Договір', keywords: ['договір', 'документ', 'file'] },
      { emoji: '📁', name: 'Папка', keywords: ['папка', 'folder'] },
      { emoji: '⭐', name: 'Зірка / Магістраль', keywords: ['зірка', 'магістраль', 'star'] },
      { emoji: '🌟', name: 'Важливий вузол', keywords: ['сяйво', 'вузол'] },
      { emoji: '🎯', name: 'Цільовий вузол', keywords: ['ціль', 'таргет', 'target'] },
      { emoji: '🚩', name: 'Прапорець', keywords: ['прапор', 'flag'] },
      { emoji: '🔗', name: 'Лінк / Звʼязок', keywords: ['лінк', 'звʼязок', 'link'] },
      { emoji: '✂️', name: 'Обрив / Обрізати', keywords: ['ножиці', 'обрив', 'cut'] }
    ]
  },
  {
    id: 'smileys',
    nameUA: 'Смайлики',
    nameEN: 'Smileys',
    nameRU: 'Смайлики',
    icon: '😀',
    emojis: [
      { emoji: '😀', name: 'Посмішка', keywords: ['усмішка', 'радість', 'smile', 'happy'] },
      { emoji: '😃', name: 'Веселий', keywords: ['веселий', 'joy'] },
      { emoji: '😄', name: 'Радісний', keywords: ['радість', 'laugh'] },
      { emoji: '😁', name: 'Сяючий', keywords: ['зуби', 'grin'] },
      { emoji: '😆', name: 'Сміх', keywords: ['сміх', 'haha'] },
      { emoji: '😅', name: 'Полегшення', keywords: ['піт', 'фух', 'sweat'] },
      { emoji: '😂', name: 'Сльози від сміху', keywords: ['лол', 'lol', 'rofl'] },
      { emoji: '🤣', name: 'Качається зі сміху', keywords: ['rofl'] },
      { emoji: '😊', name: 'Задоволений', keywords: ['добре', 'smile'] },
      { emoji: '😇', name: 'Ангел', keywords: ['святий', 'angel'] },
      { emoji: '🙂', name: 'Легка посмішка', keywords: ['спокій', 'fine'] },
      { emoji: '🙃', name: 'Догори дриґом', keywords: ['іронія', 'upside'] },
      { emoji: '😉', name: 'Підморгування', keywords: ['wink'] },
      { emoji: '😌', name: 'Спокійний', keywords: ['мир', 'relieved'] },
      { emoji: '😍', name: 'Закоханий', keywords: ['серця', 'love'] },
      { emoji: '😎', name: 'Крутий / Сисадмін', keywords: ['окуляри', 'круто', 'cool'] },
      { emoji: '🤓', name: 'Інженер / Гік', keywords: ['гік', 'інженер', 'ботанік', 'nerd'] },
      { emoji: '🧐', name: 'Дослідник / Аудит', keywords: ['монокль', 'аналіз', 'перевірка'] },
      { emoji: '🥳', name: 'Свято / Запуск', keywords: ['свято', 'реліз', 'party'] },
      { emoji: '🤔', name: 'Замислений', keywords: ['думаю', 'хм', 'think'] },
      { emoji: '🫡', name: 'Честь / Прийнято', keywords: ['салют', 'прийняв', 'roger', 'salute'] },
      { emoji: '🤫', name: 'Таємниця', keywords: ['секрет', 'shh'] },
      { emoji: '🥱', name: 'Втомлений / Ніч', keywords: ['втома', 'позіхання', 'yawn'] },
      { emoji: '😴', name: 'Спить', keywords: ['сон', 'sleep'] },
      { emoji: '🤯', name: 'Вибух мозку', keywords: ['шок', 'паніка', 'mindblown'] },
      { emoji: '😳', name: 'Здивований', keywords: ['шок', 'surprise'] },
      { emoji: '🥵', name: 'Перегрів', keywords: ['жарко', 'температура', 'гаряче', 'hot'] },
      { emoji: '🥶', name: 'Замерз / Мороз', keywords: ['холодно', 'мороз', 'cold'] },
      { emoji: '😱', name: 'Жах / Падіння ядра', keywords: ['жах', 'паніка', 'scream'] },
      { emoji: '😭', name: 'Сльози / Все зламалось', keywords: ['плач', 'сльози', 'cry'] },
      { emoji: '😤', name: 'Рішучий', keywords: ['злість', 'triumph'] },
      { emoji: '😠', name: 'Сердитий', keywords: ['сердитий', 'angry'] },
      { emoji: '🤬', name: 'Лють / Аварія', keywords: ['мат', 'лють', 'swear'] }
    ]
  },
  {
    id: 'gestures',
    nameUA: 'Жести',
    nameEN: 'Gestures',
    nameRU: 'Жесты',
    icon: '👍',
    emojis: [
      { emoji: '👍', name: 'Добре / Лайк', keywords: ['ок', 'лайк', 'добре', 'like', 'up'] },
      { emoji: '👎', name: 'Погано / Дизлайк', keywords: ['дизлайк', 'погано', 'dislike'] },
      { emoji: '👌', name: 'Чудово / OK', keywords: ['ок', 'супер', 'ok'] },
      { emoji: '✌️', name: 'Перемога', keywords: ['мир', 'peace', 'victory'] },
      { emoji: '🤞', name: 'Надіюсь', keywords: ['удача', 'luck'] },
      { emoji: '🫰', name: 'Оплата / Гроші', keywords: ['гроші', 'ціна'] },
      { emoji: '🤘', name: 'Рок / Вогонь', keywords: ['рок', 'rock'] },
      { emoji: '🤙', name: 'Подзвони', keywords: ['дзвінок', 'call'] },
      { emoji: '👈', name: 'Вказівник вліво', keywords: ['ліворуч', 'point'] },
      { emoji: '👉', name: 'Вказівник вправо', keywords: ['праворуч', 'point'] },
      { emoji: '👆', name: 'Вказівник вгору', keywords: ['вгору', 'point'] },
      { emoji: '👇', name: 'Вказівник вниз', keywords: ['вниз', 'point'] },
      { emoji: '👋', name: 'Привіт / Бувай', keywords: ['рука', 'привіт', 'wave'] },
      { emoji: '🤝', name: 'Угода / Партнерство', keywords: ['домовленість', 'рукостискання', 'handshake'] },
      { emoji: '👏', name: 'Оплески', keywords: ['молодці', 'clap'] },
      { emoji: '🙌', name: 'Ура', keywords: ['ура', 'celebrate'] },
      { emoji: '🙏', name: 'Будь ласка / Дякую', keywords: ['прохання', 'дякую', 'pray'] },
      { emoji: '💪', name: 'Сила / Надійно', keywords: ['сила', 'мʼяз', 'strong'] }
    ]
  }
];

const RECENT_KEY = 'nettopo_recent_emojis';

export function getRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return ['🟢', '🔴', '⚠️', '⚡', '🌐', '💻', '📌', '👍'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : ['🟢', '🔴', '⚠️', '⚡', '🌐', '💻', '📌', '👍'];
  } catch {
    return ['🟢', '🔴', '⚠️', '⚡', '🌐', '💻', '📌', '👍'];
  }
}

export function saveRecentEmoji(emoji: string): void {
  try {
    const current = getRecentEmojis().filter(e => e !== emoji);
    const updated = [emoji, ...current].slice(0, 24);
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Error saving recent emoji:', err);
  }
}
