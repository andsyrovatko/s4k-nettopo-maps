import { Language } from './types';
import { uaTranslations } from './locales/ua';
import { enTranslations } from './locales/en';
import { ruTranslations } from './locales/ru';
import { plTranslations } from './locales/pl';
import { esTranslations } from './locales/es';
import { deTranslations } from './locales/de';

export type { Language };

export const translations = {
  UA: uaTranslations,
  EN: enTranslations,
  RU: ruTranslations,
  PL: plTranslations,
  ES: esTranslations,
  DE: deTranslations,
};

export function getTranslation(lang: Language) {
  return (translations as any)[lang] || translations.EN;
}

export function translateApiError(err: any, t: any): string {
  if (!err) return t?.unknownError || 'Unknown error';
  if (typeof err === 'string') {
    if (t?.apiErrors?.[err]) return t.apiErrors[err];
    return err;
  }
  const code = err?.code || err?.data?.code;
  if (code && t?.apiErrors?.[code]) {
    return t.apiErrors[code];
  }
  if (err?.error && typeof err.error === 'string' && t?.apiErrors?.[err.error]) {
    return t.apiErrors[err.error];
  }
  return err?.error || err?.message || t?.unknownError || 'Unknown error';
}

export function translateServerReason(codeOrMessage: string, lang: Language): string {
  const t = getTranslation(lang);
  if (!codeOrMessage) return '';

  const normalized = codeOrMessage.trim();

  // Match predefined machine codes
  switch (normalized) {
    case 'GROUP_NAME_REQUIRED':
      return t.groupNameRequired;
    case 'PARENT_GROUP_NOT_FOUND':
      return t.parentGroupNotFound;
    case 'CIRCULAR_PARENT_REFERENCE':
      return t.circularParentReference;
    case 'GROUP_NOT_FOUND':
      return t.groupNotFound;
    case 'INSUFFICIENT_PERMISSIONS':
      return t.insufficientPermissionsGroup;
    case 'ADMIN_CANNOT_ASSIGN_SUPER_ADMIN':
    case 'FORBIDDEN_SUPER_ADMIN_GROUP':
      return t.adminCannotAssignSuperAdmin;
    case 'ADMIN_CANNOT_EDIT_SUPER_ADMIN_GROUP':
      return t.adminCannotEditSuperAdminGroup;
    case 'CANNOT_DELETE_SUPER_ADMIN_GROUP':
      return t.cannotDeleteSuperAdminGroup;
    case 'SQL_INJECTION_DETECTED':
      return t.sqlInjectionDetected;
    case 'INVALID_USERNAME_FORMAT':
      return t.invalidUsernameFormat;
    case 'ACCOUNT_BLOCKED':
      return t.userBlockedContactAdmin;
    case 'INVALID_CREDENTIALS':
      return t.invalidCredentials;
    default:
      break;
  }

  // Fallback map for common raw server Ukrainian phrases to current active language
  if (normalized.includes("Назва групи обов'язкова")) return t.groupNameRequired;
  if (normalized.includes("Батьківську групу не знайдено")) return t.parentGroupNotFound;
  if (normalized.includes("самої себе") || normalized.includes("нащадків")) return t.circularParentReference;
  if (normalized.includes("Групу не знайдено")) return t.groupNotFound;
  if (normalized.includes("мають права для створення") || normalized.includes("мають права для редагування")) return t.insufficientPermissionsGroup;
  if (normalized.includes("не може створювати групи з роллю Super Admin") || normalized.includes("не може призначати роль Super Admin")) return t.adminCannotAssignSuperAdmin;
  if (normalized.includes("не може редагувати групу Super Admin")) return t.adminCannotEditSuperAdminGroup;
  if (normalized.includes("Неможливо видалити групу Super Admin")) return t.cannotDeleteSuperAdminGroup;
  if (normalized.includes("SQL-ін'єкції") || normalized.includes("SQL injection")) return t.sqlInjectionDetected;
  if (normalized.includes("Невірний логін або пароль")) return t.invalidCredentials;

  return normalized;
}

export function translateBlockReason(reason: string, lang: Language): string {
  if (!reason) return '';
  const normalized = reason.trim();

  const reasonTranslations: Record<string, Record<Language, string>> = {
    'Час сесії витік': {
      UA: 'Час сесії закінчився',
      EN: 'Session expired',
      RU: 'Время сессии истекло',
      PL: 'Sesja wygasła',
      ES: 'La sesión ha caducado',
      DE: 'Sitzung abgelaufen'
    },
    'Невірний логін або пароль': {
      UA: 'Неправильний логін або пароль',
      EN: 'Invalid login or password',
      RU: 'Неверный логин или пароль',
      PL: 'Nieprawidłowy login lub hasło',
      ES: 'Usuario o contraseña incorrectos',
      DE: 'Ungültiger Benutzername oder Passwort'
    },
    'Спроба SQL-ін\'єкції': {
      UA: "Спроба SQL-ін'єкції",
      EN: 'SQL injection attempt',
      RU: 'Попытка SQL-инъекции',
      PL: 'Próba wstrzyknięcia SQL',
      ES: 'Intento de inyección SQL',
      DE: 'SQL-Injection-Versuch'
    },
    'Неприпустимий формат імені користувача': {
      UA: 'Неприпустимий формат імені користувача',
      EN: 'Invalid username format',
      RU: 'Недопустимый формат имени пользователя',
      PL: 'Nieprawidłowy format nazwy użytkownika',
      ES: 'Formato de nombre de usuario no válido',
      DE: 'Ungültiges Benutzernamen-Format'
    },
    '5/5 failed attempts (unknown user)': {
      UA: '5/5 невдалих спроб (невідомий користувач)',
      EN: '5/5 failed attempts (unknown user)',
      RU: '5/5 неудачных попыток (неизвестный пользователь)',
      PL: '5/5 nieudanych prób (nieznany użytkownik)',
      ES: '5/5 intentos fallidos (usuario desconocido)',
      DE: '5/5 fehlgeschlagene Versuche (unbekannter Benutzer)'
    },
    'Користувача не знайдено / невірний логін': {
      UA: 'Користувача не знайдено / невірний логін',
      EN: 'User not found / invalid login',
      RU: 'Пользователь не найден / неверный логин',
      PL: 'Nie znaleziono użytkownika / nieprawidłowy login',
      ES: 'Usuario no encontrado / login incorrecto',
      DE: 'Benutzer nicht gefunden / ungültiger Login'
    },
    'Тимчасове блокування спроб входу': {
      UA: 'Тимчасове блокування спроб входу',
      EN: 'Temporary login attempts block',
      RU: 'Временная блокировка попыток входа',
      PL: 'Tymczasowa blokada prób logowania',
      ES: 'Bloqueo temporal de intentos de inicio de sesión',
      DE: 'Vorübergehende Sperre der Anmeldeversuche'
    },
    'Користувач заблокований': {
      UA: 'Користувач заблокований',
      EN: 'User is blocked',
      RU: 'Пользователь заблокирован',
      PL: 'Użytkownik jest zablokowany',
      ES: 'El usuario está bloqueado',
      DE: 'Benutzer ist gesperrt'
    },
    'Перевищено кількість спроб (5/5) - Блокування': {
      UA: 'Перевищено кількість спроб (5/5) - Блокування',
      EN: 'Exceeded number of attempts (5/5) - Blocking',
      RU: 'Превышено количество попыток (5/5) - Блокировка',
      PL: 'Przekroczono liczbę prób (5/5) - Blokada',
      ES: 'Número de intentos superado (5/5) - Bloqueo',
      DE: 'Anzahl der Versuche überschritten (5/5) - Sperrung'
    },
    'Успішний вхід': {
      UA: 'Успішний вхід',
      EN: 'Successful login',
      RU: 'Успешный вход',
      PL: 'Pomyślne logowanie',
      ES: 'Inicio de sesión exitoso',
      DE: 'Erfolgreiche Anmeldung'
    },
    'Заблоковано адміністратором': {
      UA: 'Заблоковано адміністратором',
      EN: 'Blocked by administrator',
      RU: 'Заблокировано администратором',
      PL: 'Zablokowano przez administratora',
      ES: 'Bloqueado por el administrador',
      DE: 'Vom Administrator gesperrt'
    },
    'Заблоковано вручну': {
      UA: 'Заблоковано вручну',
      EN: 'Blocked manually',
      RU: 'Заблокировано вручную',
      PL: 'Zablokowano ręcznie',
      ES: 'Bloqueado manualmente',
      DE: 'Manuell gesperrt'
    }
  };

  if (reasonTranslations[normalized]) {
    return reasonTranslations[normalized][lang] || reasonTranslations[normalized].EN;
  }

  if (normalized.startsWith('Невірний пароль (спроба')) {
    const attemptMatch = normalized.match(/\d+/);
    const attemptNum = attemptMatch ? attemptMatch[0] : '';
    const attemptMap: Record<Language, string> = {
      UA: `Неправильний пароль (спроба ${attemptNum}/5)`,
      EN: `Incorrect password (attempt ${attemptNum}/5)`,
      RU: `Неверный пароль (попытка ${attemptNum}/5)`,
      PL: `Nieprawidłowe hasło (próba ${attemptNum}/5)`,
      ES: `Contraseña incorrecta (intento ${attemptNum}/5)`,
      DE: `Falsches Passwort (Versuch ${attemptNum}/5)`
    };
    return attemptMap[lang] || attemptMap.EN;
  }

  if (normalized.startsWith('Розблоковано адміністратором')) {
    const adminName = normalized.replace('Розблоковано адміністратором', '').trim();
    const unlockMap: Record<Language, string> = {
      UA: `Розблоковано адміністратором ${adminName}`,
      EN: `Unlocked by administrator ${adminName}`,
      RU: `Разблокировано администратором ${adminName}`,
      PL: `Odblokowano przez administratora ${adminName}`,
      ES: `Desbloqueado por el administrador ${adminName}`,
      DE: `Vom Administrator ${adminName} entsperrt`
    };
    return unlockMap[lang] || unlockMap.EN;
  }

  if (normalized.includes('SQL-ін\'єкції') || normalized.includes('SQL injection')) {
    return reasonTranslations['Спроба SQL-ін\'єкції'][lang] || reasonTranslations['Спроба SQL-ін\'єкції'].EN;
  }
  if (normalized.includes('failed attempts') && normalized.includes('unknown user')) {
    return reasonTranslations['5/5 failed attempts (unknown user)'][lang] || reasonTranslations['5/5 failed attempts (unknown user)'].EN;
  }
  if (normalized.includes('Перевищено кількість спроб') || normalized.includes('exceeded')) {
    return reasonTranslations['Перевищено кількість спроб (5/5) - Блокування'][lang] || reasonTranslations['Перевищено кількість спроб (5/5) - Блокування'].EN;
  }
  if (normalized.includes('Заблоковано адміністратором') || normalized.includes('Blocked by admin')) {
    return reasonTranslations['Заблоковано адміністратором'][lang] || reasonTranslations['Заблоковано адміністратором'].EN;
  }
  if (normalized.includes('Невірний логін або пароль') || normalized.includes('Invalid credentials')) {
    return reasonTranslations['Невірний логін або пароль'][lang] || reasonTranslations['Невірний логін або пароль'].EN;
  }

  return normalized;
}
