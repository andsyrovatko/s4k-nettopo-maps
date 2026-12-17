import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MapCategory, NetworkMap } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { getTranslation, translateApiError } from '../../i18n';
import { 
  X, 
  FileCode2, 
  ImageIcon, 
  Upload, 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight,
  Layers,
  Server,
  Network,
  StickyNote
} from 'lucide-react';

interface ImportChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  mapCategories: MapCategory[];
  onImportSuccess: (newMap: NetworkMap) => void;
  onOpenImageRecognizer: (file: File) => void;
}

export const ImportChoiceModal: React.FC<ImportChoiceModalProps> = ({
  isOpen,
  onClose,
  mapCategories,
  onImportSuccess,
  onOpenImageRecognizer
}) => {
  const { language, token } = useAuth();
  const t = getTranslation(language);

  const [selectedMode, setSelectedMode] = useState<'choice' | 'json'>('choice');
  const [jsonFile, setJsonFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<any | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isValid, setIsValid] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Editable fields for confirmed JSON import
  const [mapName, setMapName] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');

  const jsonInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const resetState = () => {
    setSelectedMode('choice');
    setJsonFile(null);
    setParsedData(null);
    setValidationError(null);
    setIsValid(false);
    setIsSubmitting(false);
    setMapName('');
    setSelectedCategoryId('');
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  // Validate JSON schema and template
  const validateJsonMapData = (data: any): { valid: boolean; error?: string } => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return {
        valid: false,
        error: language === 'UA'
          ? "Файл повинен містити коректний JSON-об'єкт карти."
          : language === 'RU'
          ? "Файл должен содержать корректный JSON-объект карты."
          : "File must contain a valid JSON map object."
      };
    }

    if (!data.name || typeof data.name !== 'string' || !data.name.trim()) {
      return {
        valid: false,
        error: language === 'UA'
          ? "Файл не відповідає шаблону: відсутнє або порожнє обов'язкове поле 'name' (назва карти)."
          : language === 'RU'
          ? "Файл не соответствует шаблону: отсутствует или пусто обязательное поле 'name' (название карты)."
          : "File does not match template: missing or empty required 'name' field."
      };
    }

    if (!Array.isArray(data.nodes)) {
      return {
        valid: false,
        error: language === 'UA'
          ? "Файл не відповідає шаблону: обов'язкове поле 'nodes' має бути масивом хостів."
          : language === 'RU'
          ? "Файл не соответствует шаблону: обязательное поле 'nodes' должно быть массивом хостов."
          : "File does not match template: required 'nodes' field must be an array of hosts."
      };
    }

    if (!Array.isArray(data.links)) {
      return {
        valid: false,
        error: language === 'UA'
          ? "Файл не відповідає шаблону: обов'язкове поле 'links' має бути масивом зв'язків."
          : language === 'RU'
          ? "Файл не соответствует шаблону: обязательное поле 'links' должно быть массивом связей."
          : "File does not match template: required 'links' field must be an array of links."
      };
    }

    // Additional check on nodes structure
    for (let i = 0; i < Math.min(data.nodes.length, 5); i++) {
      const node = data.nodes[i];
      if (!node || typeof node !== 'object' || typeof node.x !== 'number' || typeof node.y !== 'number') {
        return {
          valid: false,
          error: language === 'UA'
            ? `Вузол #${i + 1} у масиві 'nodes' не має коректних числових координат (x, y).`
            : language === 'RU'
            ? `Узел #${i + 1} в массиве 'nodes' не имеет корректных числовых координат (x, y).`
            : `Node #${i + 1} in 'nodes' array lacks valid numeric coordinates (x, y).`
        };
      }
    }

    return { valid: true };
  };

  const handleJsonFileSelected = (file: File) => {
    setJsonFile(file);
    setValidationError(null);
    setIsValid(false);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result;
        if (typeof text !== 'string') throw new Error("Could not read file text");

        let parsed: any;
        try {
          parsed = JSON.parse(text);
        } catch (syntaxErr: any) {
          setValidationError(
            language === 'UA'
              ? `Синтаксична помилка JSON: ${syntaxErr.message}`
              : language === 'RU'
              ? `Синтаксическая ошибка JSON: ${syntaxErr.message}`
              : `JSON syntax error: ${syntaxErr.message}`
          );
          return;
        }

        const validation = validateJsonMapData(parsed);
        if (!validation.valid) {
          setValidationError(validation.error || "Невалідна структура карти");
          return;
        }

        // Schema is valid!
        setParsedData(parsed);
        setMapName(parsed.name || file.name.replace(/\.[^/.]+$/, ''));
        setSelectedCategoryId(parsed.categoryId || mapCategories[0]?.id || 'uncategorized');
        setIsValid(true);
      } catch (err: any) {
        setValidationError(err.message || "Помилка обробки файлу");
      }
    };
    reader.onerror = () => {
      setValidationError("Не вдалося прочитати файл.");
    };
    reader.readAsText(file);
  };

  const handleExecuteJsonImport = async () => {
    if (!parsedData || !isValid) return;

    setIsSubmitting(true);
    setValidationError(null);

    try {
      const payload = {
        ...parsedData,
        name: mapName.trim() || parsedData.name,
        categoryId: selectedCategoryId === 'uncategorized' ? undefined : selectedCategoryId
      };

      const response = await fetch('/api/maps/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(translateApiError(errData, t) || response.statusText);
      }

      const createdMap = await response.json();
      onImportSuccess(createdMap);
      handleClose();
    } catch (err: any) {
      setValidationError(translateApiError(err, t) || err.message || "Помилка при збереженні імпортованої карти");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onOpenImageRecognizer(file);
      handleClose();
    }
  };

  const content = (
    <div className="fixed inset-0 z-[320] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto select-none">
      <div className="w-full max-w-2xl max-h-[92dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100 flex flex-col my-auto transition-all animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 rounded-xl shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 truncate">
                {language === 'UA' ? "Імпорт карти мережі" : language === 'RU' ? "Импорт карты сети" : "Network Map Import"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                {language === 'UA' 
                  ? "Оберіть спосіб імпорту: файл структури JSON або розпізнавання карти The Dude із зображення"
                  : language === 'RU'
                  ? "Выберите способ импорта: файл структуры JSON или распознавание карты The Dude с изображения"
                  : "Choose import method: standard JSON file or recognize The Dude map from image"}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-6 space-y-5 sm:space-y-6">
          {selectedMode === 'choice' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              
              {/* Option 1: Standard JSON Import */}
              <div
                onClick={() => {
                  setSelectedMode('json');
                  setTimeout(() => jsonInputRef.current?.click(), 50);
                }}
                className="group relative flex flex-col justify-between p-5 rounded-xl border-2 border-slate-200 dark:border-slate-800 hover:border-indigo-500 dark:hover:border-indigo-500 bg-slate-50/50 dark:bg-slate-950/40 hover:bg-indigo-500/5 transition-all cursor-pointer shadow-xs hover:shadow-md"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="p-3 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl">
                      <FileCode2 className="w-6 h-6" />
                    </div>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      .JSON
                    </span>
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                      {language === 'UA' ? "Стандартний JSON файл" : language === 'RU' ? "Стандартный JSON файл" : "Standard JSON file"}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {language === 'UA'
                        ? "Імпорт карти у стандартному форматі Topology Maps. Перевіряється валідність структури та схеми."
                        : language === 'RU'
                        ? "Импорт карты в стандартном формате Topology Maps. Проверяется валидность структуры и схемы."
                        : "Import map in standard Topology Maps format. Validates structure syntax and template schema."}
                    </p>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  <span>{language === 'UA' ? "Обрати .json файл" : language === 'RU' ? "Выбрать .json файл" : "Select .json file"}</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>

              {/* Option 2: The Dude Image Recognition */}
              <div
                onClick={() => imageInputRef.current?.click()}
                className="group relative flex flex-col justify-between p-5 rounded-xl border-2 border-slate-200 dark:border-slate-800 hover:border-purple-500 dark:hover:border-purple-500 bg-slate-50/50 dark:bg-slate-950/40 hover:bg-purple-500/5 transition-all cursor-pointer shadow-xs hover:shadow-md"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="p-3 bg-purple-500/10 text-purple-600 dark:text-purple-400 rounded-xl">
                      <ImageIcon className="w-6 h-6" />
                    </div>
                    <span className="text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded-full uppercase tracking-wider">
                      {language === 'UA' ? "Тестова функція" : language === 'RU' ? "Тестовая функция" : "Experimental"}
                    </span>
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100 group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
                      {language === 'UA' ? "Експорт карти The Dude (.svg, .png, .pdf...)" : language === 'RU' ? "Экспорт карты The Dude (.svg, .png, .pdf...)" : "The Dude Map Export (.svg, .png, .pdf...)"}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {language === 'UA'
                        ? "Розпізнавання та імпорт з векторних файлів SVG (найкраща точність 100%), PDF, або зображень PNG, BMP, JPG."
                        : language === 'RU'
                        ? "Распознавание и импорт из векторных файлов SVG (лучшая точность 100%), PDF или изображений PNG, BMP, JPG."
                        : "Recognition and import from vector SVG files (best 100% precision), PDF, or PNG, BMP, JPG images."}
                    </p>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-xs font-semibold text-purple-600 dark:text-purple-400">
                  <span>{language === 'UA' ? "Обрати файл карти (.svg, .png, .pdf, .bmp...)" : language === 'RU' ? "Выбрать файл карты (.svg, .png, .pdf, .bmp...)" : "Select map file (.svg, .png, .pdf, .bmp...)"}</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </div>

            </div>
          ) : (
            /* Selected Mode: JSON Detailed Inspector & Validator */
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setSelectedMode('choice')}
                  className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                >
                  ← {language === 'UA' ? "Назад до вибору" : language === 'RU' ? "Назад к выбору" : "Back to options"}
                </button>
                {jsonFile && (
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {jsonFile.name} ({(jsonFile.size / 1024).toFixed(1)} KB)
                  </span>
                )}
              </div>

              {/* Drag & Drop or Click Zone */}
              <div
                onClick={() => jsonInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleJsonFileSelected(file);
                }}
                className={`p-6 border-2 border-dashed rounded-xl flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                  isValid
                    ? 'border-emerald-500/50 bg-emerald-50/30 dark:bg-emerald-950/10'
                    : validationError
                    ? 'border-rose-500/50 bg-rose-50/30 dark:bg-rose-950/10'
                    : 'border-slate-300 dark:border-slate-700 hover:border-indigo-500 bg-slate-50 dark:bg-slate-950/30'
                }`}
              >
                <Upload className="w-8 h-8 text-slate-400 mb-2" />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {language === 'UA' 
                    ? "Натисніть або перетягніть сюди .json файл карти" 
                    : language === 'RU' 
                    ? "Нажмите или перетащите сюда .json файл карты" 
                    : "Click or drag & drop .json map file here"}
                </span>
                <span className="text-[11px] text-slate-400 mt-1">
                  {language === 'UA' ? "Формат: Topology Maps Network Map JSON" : "Format: Topology Maps Network Map JSON"}
                </span>
              </div>

              {/* Validation Error Message */}
              {validationError && (
                <div className="flex items-start gap-2.5 p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded-xl text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
                  <div className="space-y-0.5">
                    <span className="font-bold">
                      {language === 'UA' ? "Помилка валідації:" : language === 'RU' ? "Ошибка валидации:" : "Validation Error:"}
                    </span>
                    <p className="leading-relaxed">{validationError}</p>
                  </div>
                </div>
              )}

              {/* Validated Map Preview & Edit Form */}
              {isValid && parsedData && (
                <div className="space-y-4 bg-slate-50 dark:bg-slate-950/40 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {language === 'UA' 
                        ? "Файл успішно пройшов валідацію шаблону Topology Maps!" 
                        : language === 'RU' 
                        ? "Файл успешно прошел валидацию шаблона Topology Maps!" 
                        : "File successfully passed Topology Maps template validation!"}
                    </span>
                  </div>

                  {/* Summary badges */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 py-1">
                    <div className="flex items-center gap-2 p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
                      <Server className="w-4 h-4 text-indigo-500" />
                      <div>
                        <div className="text-[10px] text-slate-400 uppercase font-semibold">
                          {language === 'UA' ? "Хости" : language === 'RU' ? "Хосты" : "Hosts"}
                        </div>
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {parsedData.nodes?.length || 0}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
                      <Network className="w-4 h-4 text-emerald-500" />
                      <div>
                        <div className="text-[10px] text-slate-400 uppercase font-semibold">
                          {language === 'UA' ? "Зв'язки" : language === 'RU' ? "Связи" : "Links"}
                        </div>
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {parsedData.links?.length || 0}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
                      <StickyNote className="w-4 h-4 text-amber-500" />
                      <div>
                        <div className="text-[10px] text-slate-400 uppercase font-semibold">
                          {language === 'UA' ? "Нотатки" : language === 'RU' ? "Заметки" : "Notes"}
                        </div>
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {parsedData.notes?.length || 0}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Name and Category Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                        {language === 'UA' ? "Назва карти" : language === 'RU' ? "Название карты" : "Map Name"} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={mapName}
                        onChange={(e) => setMapName(e.target.value)}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                        {language === 'UA' ? "Категорія" : language === 'RU' ? "Категория" : "Category"} <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={selectedCategoryId}
                        onChange={(e) => setSelectedCategoryId(e.target.value)}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      >
                        <option value="uncategorized">
                          {language === 'UA' ? "Без категорії (Корінь)" : language === 'RU' ? "Без категории (Корень)" : "Uncategorized (Root)"}
                        </option>
                        {mapCategories.map(cat => (
                          <option key={cat.id} value={cat.id}>{cat.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 shrink-0">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {t.cancel}
          </button>

          {selectedMode === 'json' && isValid && (
            <button
              type="button"
              disabled={isSubmitting || !mapName.trim()}
              onClick={handleExecuteJsonImport}
              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-indigo-500/20 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? (language === 'UA' ? "Імпортування..." : language === 'RU' ? "Импортирование..." : "Importing...")
                  : (language === 'UA' ? "Імпортувати карту" : language === 'RU' ? "Импортировать карту" : "Import Map")}
              </span>
            </button>
          )}
        </div>

        {/* Hidden File Inputs */}
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleJsonFileSelected(file);
            e.target.value = '';
          }}
        />

        <input
          ref={imageInputRef}
          type="file"
          accept=".svg,.png,.bmp,.jpg,.jpeg,.pdf,.ps,image/*,image/svg+xml,application/pdf"
          className="hidden"
          onChange={handleImageFileChange}
        />

      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : null;
};
