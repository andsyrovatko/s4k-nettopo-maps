import express from 'express';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import net from 'net';
import crypto from 'crypto';
import { execFile } from 'child_process';
import multer from 'multer';
import nodemailer from 'nodemailer';
import { VERSION } from './src/version';
import { normalizeBgRepeat } from './src/utils/bgRepeatLayout';
import { createDemoDatabase, createDemoPingLogs, createDemoPortStatuses } from './src/utils/demoSeed';
import {
  getUserEffectiveGroups as rbacGetUserEffectiveGroups,
  getUserEffectiveRole as rbacGetUserEffectiveRole,
  getEffectiveCategoryAccess as rbacGetEffectiveCategoryAccess,
  getEffectiveMapAccess as rbacGetEffectiveMapAccess,
  getManagedGroupIds as rbacGetManagedGroupIds,
} from './src/utils/rbac';
import {
  User, Group, Device, NetworkMap, MapNode, MapLink, VisualNote,
  GlobalSettings, LogEntry, LogType, PingStatus, MapCategory, UserRole, CategoryAccess, Language
} from './src/types';
import {
  initSqliteDb,
  getSqliteDb,
  closeSqliteDb,
  isDatabaseRestoring,
  loadCoreState,
  saveCoreState,
  loadSessionsFromSqlite,
  saveSessionsToSqlite,
  loadIpWhitelistFromSqlite,
  saveIpWhitelistToSqlite,
  loadIpBlacklistFromSqlite,
  saveIpBlacklistToSqlite,
  loadPingLogsFromSqlite,
  loadAuditLogsFromSqlite,
  insertPingLog,
  insertAuditLog,
  replacePingLogs,
  replaceAuditLogs,
  prunePingLogsSql,
  pruneAuditLogsSql,
  getTelemetryCache,
  setTelemetryCache,
  IpWhitelistEntry,
  IpBlacklistEntry,
  PersistedSessionItem,
} from './services/db';
import {
  BackupServiceError,
  configureBackupService,
  createBackup,
  getBackupConfig,
  listBackups,
  rescheduleBackupTimer,
  resolveSafeBackupPath,
  restoreDatabaseFromFile,
  saveBackupConfig,
  startBackupScheduler,
  stopBackupScheduler,
} from './services/backupService';
import { migrateFromJsonIfNeeded } from './services/migrateFromJson';

const PORT = Number(process.env.PORT) || 3000;
const DEMO_MODE = process.env.DEMO_MODE === 'true';
function parsePositiveMinutes(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
const DEMO_IDLE_TIMEOUT_MINUTES = parsePositiveMinutes(process.env.DEMO_IDLE_TIMEOUT_MINUTES, 10);
const DEMO_TAB_CLOSE_TIMEOUT_MINUTES = parsePositiveMinutes(process.env.DEMO_TAB_CLOSE_TIMEOUT_MINUTES, 3);
const DEMO_IDLE_TIMEOUT_MS = DEMO_IDLE_TIMEOUT_MINUTES * 60_000;
const BRAND_APP_NAME = DEMO_MODE
  ? (process.env.DEMO_APP_NAME?.trim() || 'NetTopo Maps')
  : (process.env.APP_NAME?.trim() || 'Topology Maps');
const BRAND_APP_SHORT_NAME = DEMO_MODE
  ? (process.env.DEMO_APP_SHORT_NAME?.trim() || 'NM')
  : (process.env.APP_SHORT_NAME?.trim() || 'NM');
const BRAND_APP_SUBTITLE = DEMO_MODE
  ? (process.env.DEMO_APP_SUBTITLE?.trim() || 'Live Network Topology & Monitoring Demo')
  : (process.env.APP_SUBTITLE?.trim() || 'Network Topology & Monitoring Platform');
const BRAND_ALERT_PREFIX = DEMO_MODE
  ? (process.env.DEMO_ALERT_PREFIX?.trim() || 'NetMap')
  : (process.env.ALERT_PREFIX?.trim() || 'NetMap');
const SHOW_GITHUB_LINK = (process.env.SHOW_GITHUB_LINK?.trim().toLowerCase() ?? 'true') !== 'false';
const RAW_GITHUB_URL = process.env.GITHUB_URL?.trim() || '';
const GITHUB_URL: string | null = SHOW_GITHUB_LINK && /^https?:\/\//i.test(RAW_GITHUB_URL) ? RAW_GITHUB_URL : null;
const ZABBIX_ENABLED = Boolean((process.env.ZABBIX_URL || '').trim() && (process.env.ZABBIX_TOKEN || '').trim());

const SUPPORTED_LANGUAGES: readonly Language[] = ['EN', 'UA', 'RU', 'PL', 'ES', 'DE'] as const;

function parseEnabledLanguages(raw?: string): Language[] {
  if (!raw || !raw.trim()) return [...SUPPORTED_LANGUAGES];
  const seen = new Set<Language>();
  const parsed: Language[] = [];
  for (const token of raw.split(',')) {
    const code = token.trim().toUpperCase() as Language;
    if ((SUPPORTED_LANGUAGES as readonly string[]).includes(code) && !seen.has(code)) {
      seen.add(code);
      parsed.push(code);
    }
  }
  return parsed.length > 0 ? parsed : [...SUPPORTED_LANGUAGES];
}

function normalizeLanguageInput(raw: unknown, allowed: readonly Language[], fallback: Language): Language {
  if (typeof raw !== 'string') return fallback;
  const code = raw.trim().toUpperCase() as Language;
  return allowed.includes(code) ? code : fallback;
}

const ENABLED_LANGUAGES: Language[] = parseEnabledLanguages(process.env.ENABLED_LANGUAGES);
const RAW_DEFAULT_LANGUAGE = (process.env.DEFAULT_LANGUAGE?.trim().toUpperCase() || 'EN') as Language;
const DEFAULT_LANGUAGE: Language = ENABLED_LANGUAGES.includes(RAW_DEFAULT_LANGUAGE)
  ? RAW_DEFAULT_LANGUAGE
  : ENABLED_LANGUAGES[0];
const DATA_DIR = path.join(process.cwd(), 'data');
const DOCS_DIR = path.join(process.cwd(), 'docs');
const LOGS_DIR = path.join(process.cwd(), 'logs');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

function resolveSqliteDbPath(): string {
  const envSqliteFile = process.env.SQLITE_DB_FILE?.trim();
  if (envSqliteFile) {
    return path.isAbsolute(envSqliteFile)
      ? envSqliteFile
      : path.resolve(process.cwd(), envSqliteFile);
  }
  return path.join(DATA_DIR, 'nettopo.db');
}

const SQLITE_DB_FILE = resolveSqliteDbPath();

// Ensure directories exist (skip in DEMO_MODE)
if (!DEMO_MODE) {
  [DATA_DIR, LOGS_DIR, UPLOADS_DIR, BACKUPS_DIR].forEach((dir) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}

// Atomic synchronous file write (temp file + fsync + atomic rename)
function atomicWriteFileSync(filePath: string, data: string) {
  if (DEMO_MODE) return;
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}_${Math.random().toString(36).slice(2, 7)}.tmp`
  );
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeFileSync(fd, data, 'utf-8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

// Validate uploaded image/document magic bytes and sanitize SVGs
function validateImageMagicBytes(buffer: Buffer, ext?: string): { valid: boolean; reason?: string } {
  if (!buffer || buffer.length === 0) {
    return { valid: false, reason: 'Empty file buffer' };
  }
  if (buffer.length > 25 * 1024 * 1024) {
    return { valid: false, reason: 'File exceeds maximum allowed size (25 MB)' };
  }

  const normalizedExt = (ext || '').toLowerCase();

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;

  // JPEG: FF D8 FF
  const isJpeg =
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;

  // WebP: RIFF....WEBP
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  // BMP: 42 4D ('BM')
  const isBmp = buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d;

  // PDF: %PDF-
  const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';

  if (isPng || isJpeg || isWebp || isBmp || isPdf) {
    return { valid: true };
  }

  // SVG: XML/SVG content check with XXE/XSS protection
  const textHead = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf-8').trimStart().toLowerCase();
  const looksLikeSvg = normalizedExt === '.svg' || textHead.startsWith('<svg') || textHead.startsWith('<?xml');
  if (looksLikeSvg) {
    const fullText = buffer.toString('utf-8').toLowerCase();
    if (!fullText.includes('<svg')) {
      return { valid: false, reason: 'Invalid SVG content: missing <svg> root element' };
    }
    if (
      fullText.includes('<!doctype') ||
      fullText.includes('<!entity') ||
      fullText.includes('<script') ||
      fullText.includes('javascript:') ||
      /\bon(?:load|error|mouseover|click|focus|mouseenter)\s*=/.test(fullText)
    ) {
      return { valid: false, reason: 'Unsafe SVG content blocked (DTD/ENTITY/script/event handler)' };
    }
    return { valid: true };
  }

  return { valid: false, reason: 'File signature does not match an allowed image/PDF format' };
}

function isValidMacAddress(mac: string): boolean {
  const clean = mac.trim();
  return /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$|^([0-9A-Fa-f]{4}\.){2}([0-9A-Fa-f]{4})$|^[0-9A-Fa-f]{12}$/.test(clean);
}

function isValidHostOrFqdn(host: string): boolean {
  const clean = host.trim();
  if (!clean || clean.length > 253) return false;
  if (net.isIP(clean) !== 0) return true;
  return /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(clean);
}

function isSafeRegex(pattern: string): { valid: boolean; error?: string } {
  if (pattern.length > 256) {
    return { valid: false, error: 'exceeds 256 characters limit' };
  }
  if (/(\+|\*|\?|\{\d+,?\d*\})\s*\)\s*(\+|\*|\?|\{\d+,?\d*\})/.test(pattern)) {
    return { valid: false, error: 'contains unsafe nested quantifiers (ReDoS protection)' };
  }
  try {
    new RegExp(pattern, 'i');
    return { valid: true };
  } catch {
    return { valid: false, error: 'is not a valid regular expression' };
  }
}

function resolveSafeDataFilePath(targetFilePath: string): { valid: boolean; resolvedPath?: string; error?: string } {
  const cleanInput = (targetFilePath || '').trim() || 'data/hosts';
  const dataDirResolved = path.resolve(DATA_DIR);
  const candidate = path.isAbsolute(cleanInput)
    ? path.resolve(cleanInput)
    : path.resolve(process.cwd(), cleanInput);

  if (!candidate.startsWith(dataDirResolved + path.sep)) {
    return { valid: false, error: 'Sync localFilePath must stay inside the data/ directory' };
  }
  return { valid: true, resolvedPath: candidate };
}

// Setup multer for background image uploads with strict limits and type filtering
const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.svg', '.pdf']);
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/bmp',
  'image/x-ms-bmp',
  'image/svg+xml',
  'application/pdf',
  'application/octet-stream'
]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const rawExt = path.extname(file.originalname).toLowerCase();
    const ext = ALLOWED_EXTENSIONS.has(rawExt) ? rawExt : '.png';
    const name = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}${ext}`;
    cb(null, name);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024 // 25 MB
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_EXTENSIONS.has(ext) && (ALLOWED_MIME_TYPES.has(file.mimetype) || !file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only image files (PNG, JPG, SVG, BMP, WebP) and PDF are allowed.'));
    }
  }
});

// Database Interface
interface DatabaseSchema {
  users: User[];
  groups: Group[];
  mapCategories?: MapCategory[];
  devices: Device[];
  maps: NetworkMap[];
  settings: GlobalSettings;
  logs: LogEntry[];
}

// Password hashing & verification utilities (Seamless Scrypt Migration)
function hashPassword(password: string): string {
  if (!password) return '';
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash?: string): { valid: boolean; needsRehash: boolean } {
  if (!password || !storedHash) return { valid: false, needsRehash: false };

  // 1. Scrypt format: scrypt$<salt>$<hash>
  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length === 3) {
      const salt = parts[1];
      const expectedHash = parts[2];
      const derived = crypto.scryptSync(password, salt, 64).toString('hex');
      try {
        const bufA = Buffer.from(derived, 'hex');
        const bufB = Buffer.from(expectedHash, 'hex');
        const valid = bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
        return { valid, needsRehash: false };
      } catch {
        return { valid: false, needsRehash: false };
      }
    }
  }

  // 2. Legacy SHA-256 (64 hex characters) - seamless upgrade path
  if (/^[0-9a-f]{64}$/i.test(storedHash)) {
    const sha = crypto.createHash('sha256').update(password).digest('hex');
    try {
      const bufA = Buffer.from(sha, 'hex');
      const bufB = Buffer.from(storedHash, 'hex');
      const valid = bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
      return { valid, needsRehash: valid };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // 3. Fallback plaintext comparison (for unhashed legacy setups)
  if (storedHash === password) {
    return { valid: true, needsRehash: true };
  }

  return { valid: false, needsRehash: false };
}

function sanitizeUser<T extends { initialPassword?: string }>(user: T): Omit<T, 'initialPassword'> {
  const { initialPassword, ...rest } = user;
  return rest;
}

// Normalize map schema across manually created, imported (Dude/JSON), and persisted maps
function normalizeMapSchema(rawMap: any, overrides?: Partial<NetworkMap>): NetworkMap {
  const src = rawMap && typeof rawMap === 'object' ? rawMap : {};
  const mapId = overrides?.id || src.id || `map_${Date.now()}`;
  const rawBgUrl = src.bgImageUrl ?? src.backgroundUrl ?? src.backgroundImage;
  const rawBgType = src.bgType;
  const validBgTypes = new Set(['auto', 'color', 'image', 'leaflet']);
  const normalizedBgType: NetworkMap['bgType'] = validBgTypes.has(rawBgType)
    ? rawBgType
    : rawBgUrl
    ? 'image'
    : 'auto';

  const normalizedNodes = Array.isArray(src.nodes)
    ? src.nodes.map((n: any) => {
        const { status: _s, lastPingMs: _lp, pingMs: _pm, lastSeen: _ls, ...rest } = n && typeof n === 'object' ? n : {};
        return {
          ...rest,
          x: Number.isFinite(Number(n?.x)) ? Number(n.x) : 100,
          y: Number.isFinite(Number(n?.y)) ? Number(n.y) : 100,
          mapId
        };
      })
    : [];

  const normalizedLinks = Array.isArray(src.links)
    ? src.links.map((l: any) => ({
        ...l,
        waypoints: Array.isArray(l?.waypoints) ? l.waypoints : [],
        mapId
      }))
    : [];

  const normalizedNotes = Array.isArray(src.notes)
    ? src.notes.map((nt: any) => {
        const rawW = Number(nt?.width);
        const rawH = Number(nt?.height);
        const isCustom = nt?.customSize === true && (
          (Number.isFinite(rawW) && rawW > 0) ||
          (Number.isFinite(rawH) && rawH > 0)
        );
        const { width: _w, height: _h, customSize: _cs, sizeLocked: _sl, ...rest } = nt || {};
        if (isCustom) {
          return {
            ...rest,
            mapId,
            customSize: true,
            width: Math.max(80, Math.round(Number.isFinite(rawW) && rawW > 0 ? rawW : 160)),
            height: Math.max(36, Math.round(Number.isFinite(rawH) && rawH > 0 ? rawH : 44)),
            sizeLocked: Boolean(_sl),
          };
        }
        return {
          ...rest,
          mapId,
          customSize: false,
          sizeLocked: Boolean(_sl),
        };
      })
    : [];

  const normalizedZones = Array.isArray(src.zones)
    ? src.zones.map((z: any) => ({
        id: z?.id || `zone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mapId,
        title: typeof z?.title === 'string' ? z.title : '',
        x: Number.isFinite(Number(z?.x)) ? Number(z.x) : 100,
        y: Number.isFinite(Number(z?.y)) ? Number(z.y) : 100,
        width: Math.max(120, Number.isFinite(Number(z?.width)) ? Number(z.width) : 360),
        height: Math.max(80, Number.isFinite(Number(z?.height)) ? Number(z.height) : 240),
        color: typeof z?.color === 'string' && z.color ? z.color : '#6366f1',
        borderStyle: z?.borderStyle === 'solid' ? 'solid' : 'dashed',
        locked: Boolean(z?.locked),
      }))
    : [];

  return {
    ...src,
    bgType: normalizedBgType,
    bgColor: src.bgColor || '#18181b',
    ...(rawBgUrl !== undefined ? { bgImageUrl: rawBgUrl } : {}),
    bgAspectRatio: src.bgAspectRatio || '16:9',
    bgEnableCropAndZoom: Boolean(src.bgEnableCropAndZoom),
    bgImageScale: typeof src.bgImageScale === 'number' && Number.isFinite(src.bgImageScale) ? src.bgImageScale : 100,
    bgOpacity: typeof src.bgOpacity === 'number' && Number.isFinite(src.bgOpacity) ? src.bgOpacity : 100,
    bgDimming: typeof src.bgDimming === 'number' && Number.isFinite(src.bgDimming) ? src.bgDimming : 0,
    ...(src.bgImageWidth !== undefined ? { bgImageWidth: Number(src.bgImageWidth) || src.bgImageWidth } : (src.backgroundWidth !== undefined ? { bgImageWidth: Number(src.backgroundWidth) } : {})),
    ...(src.bgImageHeight !== undefined ? { bgImageHeight: Number(src.bgImageHeight) || src.bgImageHeight } : (src.backgroundHeight !== undefined ? { bgImageHeight: Number(src.backgroundHeight) } : {})),
    ...(src.bgRepeat && typeof src.bgRepeat === 'object' ? { bgRepeat: normalizeBgRepeat(src.bgRepeat) } : {}),
    nodes: normalizedNodes,
    links: normalizedLinks,
    notes: normalizedNotes,
    zones: normalizedZones,
    revision: typeof src.revision === 'number' && Number.isInteger(src.revision) && src.revision >= 1 ? src.revision : 1,
    ...(overrides || {}),
    id: mapId
  } as NetworkMap;
}

// Initial default seed database
const defaultDb: DatabaseSchema = {
  users: [
    {
      id: 'usr_superadmin',
      username: 'superadmin',
      name: 'Super Administrator',
      role: 'SUPER_ADMIN',
      groupId: 'grp_root',
      groupIds: ['grp_root'],
      language: 'UA',
      theme: 'dark',
      passwordChangeForbidden: false,
      isRoot: true,
      canManageSuperAdmins: true,
      initialPassword: '6aa348deb03e322d338039e2daf25e830796959f222e5779b26f51ceb30b78cc'
    },
    {
      id: 'usr_admin',
      username: 'admin',
      name: 'System Admin',
      role: 'ADMIN',
      groupId: 'grp_root',
      groupIds: ['grp_root'],
      language: 'UA',
      theme: 'dark',
      passwordChangeForbidden: false
    },
    {
      id: 'usr_maps_admin',
      username: 'maps_admin',
      name: 'Maps Administrator',
      role: 'MAPS_ADMIN',
      groupId: 'grp_root',
      groupIds: ['grp_root'],
      language: 'UA',
      theme: 'dark',
      passwordChangeForbidden: false
    },
    {
      id: 'usr_maps_op',
      username: 'maps_op',
      name: 'Maps Operator (RO)',
      role: 'MAPS_OPERATOR',
      groupId: 'grp_access',
      groupIds: ['grp_access'],
      language: 'UA',
      theme: 'light',
      passwordChangeForbidden: false
    },
    {
      id: 'usr_access_mgr',
      username: 'access_mgr',
      name: 'Access Manager',
      role: 'GROUP_MANAGER',
      groupId: 'grp_access_mgmt',
      groupIds: ['grp_access_mgmt'],
      language: 'UA',
      theme: 'dark',
      passwordChangeForbidden: false
    },
    {
      id: 'usr_access_user',
      username: 'access_viewer',
      name: 'Access Viewer',
      role: 'GROUP_VIEWER',
      groupId: 'grp_access',
      groupIds: ['grp_access'],
      language: 'UA',
      theme: 'light',
      passwordChangeForbidden: false
    },
    {
      id: 'usr_uncat_user',
      username: 'uncat_user',
      name: 'Uncategorized User',
      role: 'GROUP_VIEWER',
      groupId: null,
      groupIds: [],
      language: 'UA',
      theme: 'light',
      passwordChangeForbidden: false
    }
  ],
  mapCategories: [
    {
      id: 'cat_main',
      name: 'Main Maps',
      parentId: null,
      description: 'Primary network maps (Parent category)',
      createdAt: new Date().toISOString()
    },
    {
      id: 'cat_core',
      name: 'Core & Backbone',
      parentId: 'cat_main',
      description: 'Backbone network maps (Child category)',
      createdAt: new Date().toISOString()
    },
    {
      id: 'cat_access',
      name: 'Access Networks',
      parentId: 'cat_main',
      description: 'Access points and switch maps (Child category)',
      createdAt: new Date().toISOString()
    }
  ],
  groups: [
    {
      id: 'grp_root',
      name: 'Global Network',
      parentId: null,
      role: 'SUPER_ADMIN',
      categoryPermissions: { cat_main: 'RW' },
      description: 'Main network infrastructure (has RW on cat_main, automatically inheriting RW on cat_core and cat_access)',
      createdAt: new Date().toISOString()
    },
    {
      id: 'grp_access',
      name: 'Access Network',
      parentId: 'grp_root',
      role: 'ADMIN',
      categoryPermissions: { cat_access: 'RW' },
      description: 'Access network segment (RW on cat_access only)',
      createdAt: new Date().toISOString()
    },
    {
      id: 'grp_access_mgmt',
      name: 'Access MGMT',
      parentId: 'grp_access',
      role: 'GROUP_MANAGER',
      categoryPermissions: { cat_access: 'RW' },
      description: 'Access network management unit',
      createdAt: new Date().toISOString()
    },
    {
      id: 'grp_customers',
      name: 'Customers',
      parentId: 'grp_root',
      role: 'GROUP_VIEWER',
      categoryPermissions: { cat_access: 'RO' },
      description: 'Customers group',
      createdAt: new Date().toISOString()
    }
  ],
  devices: [
    {
      id: 'dev_1',
      name: 'core-sw-01',
      ip: '192.168.10.1',
      type: 'switch',
      shape: 'cloud',
      groupId: 'grp_access',
      pingEnabled: true,
      status: 'unknown',
      lastPingMs: 2,
      lastSeen: new Date().toISOString(),
      source: 'sync',
      notes: 'Core Distribution Switch'
    },
    {
      id: 'dev_2',
      name: 'des3200-28-pop1-bldg-a-fl1-sw1',
      ip: '192.168.10.2',
      type: 'switch',
      shape: 'rectangle',
      groupId: 'grp_access',
      pingEnabled: true,
      status: 'unknown',
      lastPingMs: 5,
      lastSeen: new Date().toISOString(),
      source: 'sync',
      notes: 'Floor 1, Rack 1'
    },
    {
      id: 'dev_3',
      name: 'ubiquiti-es-12f-pop1-bldg-a-fl1-sw2',
      ip: '192.168.10.3',
      type: 'switch',
      shape: 'rectangle',
      groupId: 'grp_access',
      pingEnabled: true,
      status: 'unknown',
      lastPingMs: 3,
      lastSeen: new Date().toISOString(),
      source: 'sync',
      notes: 'Ubiquiti ES-12F optical switch'
    },
    {
      id: 'dev_4',
      name: 'nomanagement_switch [8p]',
      ip: '192.168.10.4',
      type: 'unmanaged_switch',
      shape: 'rectangle',
      groupId: 'grp_access',
      pingEnabled: false,
      status: 'disabled',
      source: 'manual',
      notes: 'Unmanaged 8-port switch'
    },
    {
      id: 'dev_5',
      name: 'des3200-26-pop1-bldg-a-fl3',
      ip: '192.168.10.5',
      type: 'switch',
      shape: 'rectangle',
      groupId: 'grp_access',
      pingEnabled: true,
      status: 'unknown',
      lastPingMs: 7,
      lastSeen: new Date().toISOString(),
      source: 'sync'
    },
    {
      id: 'dev_6',
      name: 'des3200-26-pop1-bldg-a-fl4',
      ip: '192.168.10.6',
      type: 'switch',
      shape: 'rectangle',
      groupId: 'grp_access',
      pingEnabled: true,
      status: 'unknown',
      lastPingMs: 4,
      lastSeen: new Date().toISOString(),
      source: 'sync'
    },
    {
      id: 'dev_7',
      name: 'des3526-pop1-bldg-a-fl5',
      ip: '192.168.10.7',
      type: 'switch',
      shape: 'rectangle',
      groupId: 'grp_access',
      pingEnabled: true,
      status: 'unknown',
      lastPingMs: 6,
      lastSeen: new Date().toISOString(),
      source: 'sync'
    }
  ],
  maps: [
    {
      id: 'map_main',
      name: 'POP #1 - 100 Tech Ave, Bldg A',
      categoryId: 'cat_main',
      groupId: 'grp_access',
      bgType: 'color',
      bgColor: '#18181b',
      nodes: [
        {
          id: 'node_1',
          mapId: 'map_main',
          deviceId: 'dev_1',
          label: 'core-sw-01',
          x: 400,
          y: 80,
          shape: 'cloud',
          type: 'switch',
          customColor: '#22c55e'
        },
        {
          id: 'node_2',
          mapId: 'map_main',
          deviceId: 'dev_2',
          label: 'des3200-28-pop1-bldg-a-fl1-sw1',
          x: 400,
          y: 220,
          shape: 'rectangle',
          type: 'switch',
          customColor: '#22c55e'
        },
        {
          id: 'node_3',
          mapId: 'map_main',
          deviceId: 'dev_3',
          label: 'ubiquiti-es-12f-pop1-bldg-a-fl1-sw2',
          x: 400,
          y: 360,
          shape: 'rectangle',
          type: 'switch',
          customColor: '#22c55e'
        },
        {
          id: 'node_4',
          mapId: 'map_main',
          deviceId: 'dev_4',
          label: 'nomanagement_switch [8p]',
          x: 220,
          y: 470,
          shape: 'rectangle',
          type: 'unmanaged_switch',
          customColor: '#6b7280'
        },
        {
          id: 'node_5',
          mapId: 'map_main',
          deviceId: 'dev_5',
          label: 'des3200-26-pop1-bldg-a-fl3',
          x: 400,
          y: 580,
          shape: 'rectangle',
          type: 'switch',
          customColor: '#22c55e'
        },
        {
          id: 'node_6',
          mapId: 'map_main',
          deviceId: 'dev_6',
          label: 'des3200-26-pop1-bldg-a-fl4',
          x: 400,
          y: 720,
          shape: 'rectangle',
          type: 'switch',
          customColor: '#22c55e'
        },
        {
          id: 'node_7',
          mapId: 'map_main',
          deviceId: 'dev_7',
          label: 'des3526-pop1-bldg-a-fl5',
          x: 400,
          y: 850,
          shape: 'rectangle',
          type: 'switch',
          customColor: '#22c55e'
        }
      ],
      links: [
        {
          id: 'link_1',
          mapId: 'map_main',
          fromNodeId: 'node_1',
          toNodeId: 'node_2',
          fromPort: '11(F) port',
          toPort: '28(F) port',
          speed: '1G',
          lacpCount: 1,
          medium: 'optics',
          customStyle: 'dashed'
        },
        {
          id: 'link_2',
          mapId: 'map_main',
          fromNodeId: 'node_2',
          toNodeId: 'node_3',
          fromPort: '25(C) port',
          toPort: '16(C) port',
          speed: '1G',
          lacpCount: 1,
          medium: 'twisted_pair',
          customStyle: 'solid'
        },
        {
          id: 'link_3',
          mapId: 'map_main',
          fromNodeId: 'node_3',
          toNodeId: 'node_5',
          fromPort: '15(C) port',
          toPort: '25(C) port',
          speed: '1G',
          lacpCount: 1,
          medium: 'twisted_pair',
          customStyle: 'solid'
        },
        {
          id: 'link_4',
          mapId: 'map_main',
          fromNodeId: 'node_4',
          toNodeId: 'node_5',
          fromPort: '24(C) port',
          toPort: '26(C) port',
          speed: '100M',
          lacpCount: 1,
          medium: 'twisted_pair',
          customStyle: 'solid'
        },
        {
          id: 'link_5',
          mapId: 'map_main',
          fromNodeId: 'node_5',
          toNodeId: 'node_6',
          fromPort: '26(C) port',
          toPort: '25(C) port',
          speed: '1G',
          lacpCount: 1,
          medium: 'twisted_pair',
          customStyle: 'solid'
        },
        {
          id: 'link_6',
          mapId: 'map_main',
          fromNodeId: 'node_6',
          toNodeId: 'node_7',
          fromPort: '26(C) port',
          toPort: '25(C) port',
          speed: '1G',
          lacpCount: 1,
          medium: 'twisted_pair',
          customStyle: 'solid'
        }
      ],
      notes: [
        {
          id: 'note_1',
          mapId: 'map_main',
          text: 'On-duty technician: 000-000-00-00',
          x: 150,
          y: 70,
          bgColor: '#a855f7',
          textColor: '#ffffff',
          fontSize: 16
        }
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ],
  settings: {
    themeStorageMode: 'user',
    forbidUserPasswordChangeDefault: false,
    globalShowGreenIndicator: true,
    logRetentionDays: 30,
    logRetentionMonths: 6,
    appName: BRAND_APP_NAME,
    version: VERSION,
    pingSettings: {
      intervalSec: 30,
      timeoutMs: 2000,
      retries: 1,
      mode: 'tcp'
    },
    syncSettings: {
      syncSource: (process.env.SYNC_DEFAULT_HOST || '').trim() ? 'remote' : 'file',
      localFilePath: 'data/hosts',
      protocol: 'nc',
      host: process.env.SYNC_DEFAULT_HOST || '',
      port: Number(process.env.SYNC_DEFAULT_PORT) || 777,
      cronIntervalMinutes: 15,
      autoSyncEnabled: true,
      lastSyncStatus: 'idle',
      lastSyncTime: new Date().toISOString()
    },
    categoryRegexes: {
      managementSwitches: 'des-|dgs-|dlink|ubiquiti-es|zte-|cat-',
      semiManagementSwitches: '^dir100|^dgs1100-08',
      gpon: '^BDCOM|^C-DATA|^cdata',
      radioBases: 'ubiquiti-|ubiquity-',
      radioCustomers: '(ubiquiti-|ubiquity-).*(customer|client)|(customer|client).*(ubiquiti-|ubiquity-)',
      hotspots: 'hotspot|hot-spot',
      accessServers: process.env.DEFAULT_BRAS_REGEX || '^bras-\\d+',
      accessServerIps: process.env.DEFAULT_BRAS_IPS_REGEX || '192.0.2.',
      ignoreDevices: '^loop|^local',
      customCategories: []
    }
  },
  logs: []
};

// Database state accessor
let db: DatabaseSchema;

function translite(text: string): string {
  const ruUk: { [key: string]: string } = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'ґ': 'g', 'д': 'd', 'е': 'e', 'є': 'ye', 'ж': 'zh', 'з': 'z',
    'и': 'y', 'і': 'i', 'ї': 'yi', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p',
    'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'shch',
    'ь': '', 'ю': 'yu', 'я': 'ya', 'ы': 'y', 'э': 'e', 'ё': 'yo',
    'А': 'A', 'Б': 'B', 'В': 'V', 'Г': 'G', 'Ґ': 'G', 'Д': 'D', 'Е': 'E', 'Є': 'Ye', 'Ж': 'Zh', 'З': 'Z',
    'И': 'Y', 'І': 'I', 'Ї': 'Yi', 'Й': 'Y', 'К': 'K', 'Л': 'L', 'М': 'M', 'Н': 'N', 'О': 'O', 'П': 'P',
    'Р': 'R', 'С': 'S', 'Т': 'T', 'У': 'U', 'Ф': 'F', 'Х': 'Kh', 'Ц': 'Ts', 'Ч': 'Ch', 'Ш': 'Sh', 'Щ': 'Shch',
    'Ь': '', 'Ю': 'Yu', 'Я': 'Ya', 'Ы': 'Y', 'Э': 'E', 'Ё': 'Yo'
  };
  return text.split('').map(char => ruUk[char] !== undefined ? ruUk[char] : char).join('');
}

function slugify(text: string): string {
  if (!text) return 'unnamed';
  const transliterated = translite(text);
  return transliterated
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'map';
}

function loadDb(skipMigration = false): DatabaseSchema {
  const sqliteDb = initSqliteDb(SQLITE_DB_FILE, { inMemory: DEMO_MODE });

  if (DEMO_MODE) {
    const demoDb = createDemoDatabase();
    db = {
      ...demoDb,
      maps: demoDb.maps.map(m => normalizeMapSchema(m)),
    };
    pingLogs = createDemoPingLogs();
    return db;
  }

  try {
    if (!skipMigration) {
      migrateFromJsonIfNeeded({
        dataDir: DATA_DIR,
        demoMode: false,
        sqliteDb,
        defaultSettings: defaultDb.settings,
        defaultCategories: defaultDb.mapCategories || [],
        normalizeMapFn: normalizeMapSchema,
      });
    }

    const core = loadCoreState(defaultDb.settings, sqliteDb);
    const loadedAuditLogs = loadAuditLogsFromSqlite(MAX_TOTAL_LOGS, sqliteDb);
    db = {
      users: core.users,
      groups: core.groups,
      mapCategories: core.mapCategories,
      maps: core.maps,
      devices: core.devices,
      settings: core.settings,
      logs: loadedAuditLogs,
    };
    pingLogs = loadPingLogsFromSqlite(MAX_TOTAL_LOGS, sqliteDb);

    // Ensure missing structure defaults
    if (!db.users) db.users = [];
    if (!db.groups) db.groups = [];
    if (!db.devices) db.devices = [];
    if (!db.maps) db.maps = [];
    if (!db.mapCategories || db.mapCategories.length === 0) db.mapCategories = defaultDb.mapCategories || [];
    if (!db.settings) db.settings = { ...defaultDb.settings };
    if (!db.settings.syncSettings) {
      db.settings.syncSettings = { ...defaultDb.settings.syncSettings };
    } else {
      if (db.settings.syncSettings.syncSource === undefined) {
        db.settings.syncSettings.syncSource = (db.settings.syncSettings.host || '').trim() ? 'remote' : 'file';
      }
      if (db.settings.syncSettings.localFilePath === undefined) {
        db.settings.syncSettings.localFilePath = 'data/hosts';
      }
    }

    if (db.settings.lockoutTimeMinutes === undefined) db.settings.lockoutTimeMinutes = 60;
    if (db.settings.attemptResetMinutes === undefined) db.settings.attemptResetMinutes = 15;
    if (db.settings.attemptsResetTime === undefined) db.settings.attemptsResetTime = '6h';
    if (db.settings.userMaxFailedAttempts === undefined) db.settings.userMaxFailedAttempts = 5;
    if (db.settings.ipMaxFailedAttempts === undefined) db.settings.ipMaxFailedAttempts = 5;
    if (db.settings.userNotifyAfterAttempt === undefined) db.settings.userNotifyAfterAttempt = 3;
    if (db.settings.ipNotifyAfterAttempt === undefined) db.settings.ipNotifyAfterAttempt = 3;
    if (db.settings.notifyEmail === undefined) db.settings.notifyEmail = '';
    if (db.settings.emailSender === undefined || db.settings.emailSender === '') db.settings.emailSender = process.env.EMAIL_SENDER || 'noreply@topology-maps.local';
    if (db.settings.emailNotificationsEnabled === undefined) db.settings.emailNotificationsEnabled = false;
    if (db.settings.telegramBotToken === undefined) db.settings.telegramBotToken = '';
    if (db.settings.telegramChatId === undefined) db.settings.telegramChatId = '';
    if (db.settings.telegramNotificationsEnabled === undefined) db.settings.telegramNotificationsEnabled = false;

    // Migrate legacy roles if present in users & hash any unhashed passwords
    db.users.forEach(u => {
      const r = u.role as string;
      if (r === 'SUPPORT') u.role = 'MAPS_OPERATOR';
      else if (r === 'GROUP_MGMT') u.role = 'GROUP_MANAGER';
      else if (r === 'GROUP_USER') u.role = 'GROUP_VIEWER';
      
      const pwd = u.initialPassword || '';
      
      // Migrate legacy plain text passwords or default unhashed passwords (DO NOT overwrite valid 64-char hashes or scrypt)
      if ((u.isRoot === true || u.username === 'superadmin') && !pwd && process.env.INITIAL_SUPERADMIN_PASSWORD) {
        u.initialPassword = hashPassword(process.env.INITIAL_SUPERADMIN_PASSWORD.trim());
      } else if (pwd && !/^[0-9a-f]{64}$/i.test(pwd) && !pwd.startsWith('scrypt$')) {
        // Automatically hash any plain text passwords
        u.initialPassword = hashPassword(pwd);
      }
    });

    // Startup Root SuperAdmin migration: ensure primary superadmin (or earliest SUPER_ADMIN) has isRoot + canManageSuperAdmins
    if (Array.isArray(db.users) && db.users.length > 0 && !db.users.some(u => u.isRoot === true)) {
      const primaryRoot =
        db.users.find(u => u.username === 'superadmin') ||
        db.users.find(u => u.id === 'usr_superadmin') ||
        db.users.find(u => u.role === 'SUPER_ADMIN') ||
        db.users.find(u => getUserEffectiveRole(u) === 'SUPER_ADMIN');
      if (primaryRoot) {
        primaryRoot.isRoot = true;
        primaryRoot.canManageSuperAdmins = true;
      }
    }

    // Migrate legacy roles in groups
    db.groups.forEach(g => {
      const r = g.role as string;
      if (r === 'SUPPORT') g.role = 'MAPS_OPERATOR';
      else if (r === 'GROUP_MGMT') g.role = 'GROUP_MANAGER';
      else if (r === 'GROUP_USER') g.role = 'GROUP_VIEWER';
    });

    // Ensure parentId exists on categories
    if (db.mapCategories) {
      db.mapCategories.forEach(cat => {
        if (cat.parentId === undefined) cat.parentId = null;
      });
    }

    // Normalize all maps (imported, legacy, and manual) to a consistent schema
    if (Array.isArray(db.maps)) {
      db.maps = db.maps.map(m => normalizeMapSchema(m));
    }

    if (!db.settings.categoryRegexes) {
      db.settings.categoryRegexes = {
        managementSwitches: 'des-|dgs-|dlink|ubiquiti-es|zte-|cat-',
        semiManagementSwitches: '^dir100|^dgs1100-08',
        gpon: '^BDCOM|^C-DATA|^cdata',
        radioBases: 'ubiquiti-|ubiquity-',
        radioCustomers: '(ubiquiti-|ubiquity-).*(customer|client)|(customer|client).*(ubiquiti-|ubiquity-)',
        hotspots: 'hotspot|hot-spot',
        accessServers: process.env.DEFAULT_BRAS_REGEX || '^bras-\\d+',
        accessServerIps: process.env.DEFAULT_BRAS_IPS_REGEX || '192.0.2.',
        ignoreDevices: '^loop|^local',
        customCategories: []
      };
    } else {
      if (!db.settings.categoryRegexes.semiManagementSwitches) {
        db.settings.categoryRegexes.semiManagementSwitches = '^dir100|^dgs1100-08';
      }
      if (!db.settings.categoryRegexes.gpon) {
        db.settings.categoryRegexes.gpon = '^BDCOM|^C-DATA|^cdata';
      }
      if (!db.settings.categoryRegexes.radioBases) {
        db.settings.categoryRegexes.radioBases = 'ubiquiti-|ubiquity-';
      }
      if (!db.settings.categoryRegexes.radioCustomers) {
        db.settings.categoryRegexes.radioCustomers = '(ubiquiti-|ubiquity-).*(customer|client)|(customer|client).*(ubiquiti-|ubiquity-)';
      }
      if (!db.settings.categoryRegexes.ignoreDevices) {
        db.settings.categoryRegexes.ignoreDevices = '^loop|^local';
      }
      if (!db.settings.categoryRegexes.customCategories) {
        db.settings.categoryRegexes.customCategories = [];
      }
    }
    if (!db.logs) db.logs = [];
    if (db.settings.logRetentionDays === undefined) {
      db.settings.logRetentionDays = 30;
    }
    if (db.settings.logRetentionMonths === undefined) {
      db.settings.logRetentionMonths = 6;
    }

    pruneLogs();

    // Ensure standard unmanaged switches exist
    const unmanagedDefaults = [
      { name: 'NS 8 ports', id: 'dev_ns_8' },
      { name: 'NS 16 ports', id: 'dev_ns_16' },
      { name: 'NS 32 ports', id: 'dev_ns_32' }
    ];
    unmanagedDefaults.forEach(uns => {
      if (!db.devices.some(d => d.name === uns.name)) {
        db.devices.unshift({
          id: uns.id,
          name: uns.name,
          ip: '',
          type: 'unmanaged_switch',
          shape: 'rectangle',
          groupId: 'grp_root',
          pingEnabled: false,
          status: 'disabled',
          source: 'manual',
          notes: 'Unmanaged switch'
        });
      }
    });

    saveDb();
  } catch (err) {
    console.error('Failed loading SQLite DB, initializing defaults:', err);
    db = JSON.parse(JSON.stringify(defaultDb));
    saveDb();
  }
  return db;
}

function saveDb() {
  if (DEMO_MODE || isDatabaseRestoring()) return;
  try {
    if (db.maps && Array.isArray(db.maps)) {
      db.maps.forEach(map => {
        map.slug = slugify(map.name);
        map.fileName = `${map.slug}.json`;
      });
    }

    saveCoreState({
      users: db.users || [],
      groups: db.groups || [],
      mapCategories: db.mapCategories || [],
      maps: db.maps || [],
      devices: db.devices || [],
      settings: db.settings,
    });
  } catch (err) {
    console.error('Failed saving DB to SQLite:', err);
  }
}

function parseDurationToMs(durationStr: string): number {
  if (!durationStr) return 6 * 60 * 60 * 1000;
  const match = durationStr.trim().match(/^(\d+)([smhd])$/i);
  if (!match) return 6 * 60 * 60 * 1000;
  const value = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  switch (unit) {
    case 's': return value * 1000;
    case 'm': return value * 60 * 1000;
    case 'h': return value * 60 * 60 * 1000;
    case 'd': return value * 24 * 60 * 60 * 1000;
    default: return value * 60 * 60 * 1000;
  }
}

function checkAndResetUserAttempts(user: any) {
  if (!user) return;
  const now = Date.now();
  // If temporary lockout duration has passed, unlock user and clear failed attempts
  if (user.lockoutUntil && new Date(user.lockoutUntil).getTime() <= now) {
    user.failedLoginAttempts = 0;
    user.lastFailedLoginAttempt = null;
    user.lockoutUntil = null;
    saveDb();
    return;
  }
  // If attemptResetMinutes (default 15m) has passed since last failure
  if (user.failedLoginAttempts && user.failedLoginAttempts > 0 && user.lastFailedLoginAttempt) {
    const elapsed = now - new Date(user.lastFailedLoginAttempt).getTime();
    const resetMinutes = Math.max(1, Number(db.settings.attemptResetMinutes ?? 15));
    const resetMs = resetMinutes * 60 * 1000;
    if (elapsed > resetMs) {
      user.failedLoginAttempts = 0;
      user.lastFailedLoginAttempt = null;
      user.lockoutUntil = null;
      saveDb();
    }
  }
}

// IP Whitelist and Blacklist persistence (SQLite-backed)
let ipWhitelist: IpWhitelistEntry[] = [];
let ipBlacklist: IpBlacklistEntry[] = [];

// Track non-existent user login attempts by IP in memory
const ipFailedAttempts = new Map<string, { count: number; lastFailedAt: number; usernames: string[] }>();

function loadIpLists() {
  if (DEMO_MODE) {
    ipWhitelist = [];
    ipBlacklist = [];
    return;
  }
  try {
    ipWhitelist = loadIpWhitelistFromSqlite();
  } catch (err) {
    console.error('Error loading IP whitelist from SQLite:', err);
    ipWhitelist = [];
  }

  try {
    ipBlacklist = loadIpBlacklistFromSqlite();
  } catch (err) {
    console.error('Error loading IP blacklist from SQLite:', err);
    ipBlacklist = [];
  }
}

function saveIpWhitelist() {
  if (DEMO_MODE || isDatabaseRestoring()) return;
  try {
    saveIpWhitelistToSqlite(ipWhitelist);
  } catch (err) {
    console.error('Error saving IP whitelist to SQLite:', err);
  }
}

function saveIpBlacklist() {
  if (DEMO_MODE || isDatabaseRestoring()) return;
  try {
    saveIpBlacklistToSqlite(ipBlacklist);
  } catch (err) {
    console.error('Error saving IP blacklist to SQLite:', err);
  }
}

// Normalize IP address (stripping IPv4-mapped IPv6 ::ffff:, localhost loopback, or ports)
function normalizeIp(rawIp: string): string {
  if (!rawIp) return '127.0.0.1';
  let ip = rawIp.trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.substring(7);
  }
  if (ip === '::1') {
    ip = '127.0.0.1';
  }
  const portMatch = ip.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}):\d+$/);
  if (portMatch) {
    ip = portMatch[1];
  }
  return ip;
}

// Check if IP is currently blocked
function isIpBlocked(rawIp: string): { blocked: boolean; expiresAt: string | null; reason: string } {
  const ip = normalizeIp(rawIp);
  // 1. Whitelist always bypassed
  if (ipWhitelist.some(entry => normalizeIp(entry.ip) === ip)) {
    return { blocked: false, expiresAt: null, reason: '' };
  }

  // 2. Blacklist check
  const entry = ipBlacklist.find(entry => normalizeIp(entry.ip) === ip);
  if (entry) {
    if (entry.expiresAt === null) {
      return { blocked: true, expiresAt: null, reason: entry.reason };
    }
    const expiresMs = new Date(entry.expiresAt).getTime();
    if (expiresMs > Date.now()) {
      return { blocked: true, expiresAt: entry.expiresAt, reason: entry.reason };
    } else {
      // Temp block expired, remove it!
      ipBlacklist = ipBlacklist.filter(b => normalizeIp(b.ip) !== ip);
      saveIpBlacklist();
    }
  }

  return { blocked: false, expiresAt: null, reason: '' };
}

// Format date as DD.MM.YYYY, HH:MM:SS
function formatCustomDate(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  const d = pad(date.getDate());
  const m = pad(date.getMonth() + 1);
  const y = date.getFullYear();
  const h = pad(date.getHours());
  const min = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  return `${d}.${m}.${y}, ${h}:${min}:${s}`;
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildSecurityAlertEmailHtml(options: {
  title: string;
  accentColor: '#f59e0b' | '#ef4444';
  rows: Array<{ label: string; value: string }>;
}): string {
  const rowsHtml = options.rows
    .map(
      (row) => `
        <tr>
          <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; color: #64748b; font-size: 13px; width: 120px; vertical-align: top;">${escapeHtml(row.label)}</td>
          <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; color: #0f172a; text-align: right; word-break: break-word;">${escapeHtml(row.value)}</td>
        </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin: 0; padding: 16px; background: #f8fafc;">
  <div style="max-width: 560px; margin: 24px auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
    <div style="height: 4px; background: ${options.accentColor};"></div>
    <div style="padding: 20px 24px 8px 24px;">
      <div style="font-size: 16px; font-weight: 700; color: #0f172a; line-height: 1.4;">${escapeHtml(options.title)}</div>
    </div>
    <div style="padding: 8px 24px 16px 24px;">
      <table style="width: 100%; border-collapse: collapse;">
        ${rowsHtml}
      </table>
    </div>
    <div style="padding: 12px 24px; background: #f8fafc; border-top: 1px solid #f1f5f9; color: #94a3b8; font-size: 12px;">
      ${escapeHtml(BRAND_APP_NAME)} Security Monitor
    </div>
  </div>
</body>
</html>`;
}

// Send localized lockout block notification
async function sendBlockNotification(type: 'user' | 'ip', data: { ip: string; login: string; durationMin: number; maxAttempts?: number }) {
  const isEmailEnabled = db.settings.emailNotificationsEnabled && db.settings.notifyEmail;
  const isTgEnabled = db.settings.telegramNotificationsEnabled && db.settings.telegramBotToken && db.settings.telegramChatId;

  if (!isEmailEnabled && !isTgEnabled) return;

  const dateStr = formatCustomDate(new Date());
  const maxAtt = data.maxAttempts ?? 5;
  let subject = '';
  let body = '';
  let rows: Array<{ label: string; value: string }> = [];

  if (type === 'user') {
    subject = `[${BRAND_ALERT_PREFIX}]: 🚫 User Blocked!`;
    body = `👤 Login: ${data.login}\n⏰ Time: ${dateStr}\n🌐 IP: ${data.ip}\n⚠️ Attempt: ${maxAtt}/${maxAtt} (User Blocked)\n⏳ Duration: ${data.durationMin} minutes`;
    rows = [
      { label: 'Login', value: data.login },
      { label: 'Time', value: dateStr },
      { label: 'IP', value: data.ip },
      { label: 'Attempt', value: `${maxAtt}/${maxAtt} (User Blocked)` },
      { label: 'Duration', value: `${data.durationMin} minutes` }
    ];
  } else {
    subject = `[${BRAND_ALERT_PREFIX}]: 🚫 IP Address Blocked!`;
    body = `🌐 IP: ${data.ip}\n👤 Tried Login: ${data.login}\n⏰ Time: ${dateStr}\n⚠️ Reason: ${maxAtt}/${maxAtt} failed attempts (fail2ban)\n⏳ Duration: ${data.durationMin} minutes`;
    rows = [
      { label: 'Tried Login', value: data.login },
      { label: 'Time', value: dateStr },
      { label: 'IP', value: data.ip },
      { label: 'Reason', value: `${maxAtt}/${maxAtt} failed attempts (fail2ban)` },
      { label: 'Duration', value: `${data.durationMin} minutes` }
    ];
  }

  if (isEmailEnabled) {
    const html = buildSecurityAlertEmailHtml({
      title: subject,
      accentColor: '#ef4444',
      rows
    });
    await sendEmail(db.settings.notifyEmail!, subject, body, html);
  }

  if (isTgEnabled) {
    sendTelegramCurl(db.settings.telegramBotToken!, db.settings.telegramChatId!, `${subject}\n\n${body}`);
  }
}

// Security, Lockout, and Session helpers
function getClientIp(req: express.Request): string {
  const trust = process.env.TRUST_PROXY;
  if (trust === 'true' || trust === '1') {
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) {
      const list = typeof forwarded === 'string' ? forwarded.split(',') : forwarded;
      if (list && list.length > 0) {
        const first = list[0].trim();
        if (first) return normalizeIp(first);
      }
    }
    const realIp = req.headers['x-real-ip'];
    if (realIp && typeof realIp === 'string') {
      return normalizeIp(realIp.trim());
    }
  }
  return normalizeIp(req.socket.remoteAddress || '127.0.0.1');
}

async function sendEmail(to: string, subject: string, text: string, html?: string) {
  if (DEMO_MODE) return;
  try {
    const fromAddress = db.settings.emailSender || process.env.EMAIL_SENDER || 'noreply@topology-maps.local';
    const emailTransport = process.env.EMAIL_TRANSPORT || '';
    const smtpHost = process.env.SMTP_HOST || 'localhost';
    const smtpPort = Number(process.env.SMTP_PORT) || 25;
    const smtpSecure = process.env.SMTP_SECURE === 'true';
    const smtpUser = process.env.SMTP_USER || '';
    const smtpPass = process.env.SMTP_PASS || '';

    let transporter;
    if (emailTransport === 'sendmail') {
      transporter = nodemailer.createTransport({
        sendmail: true,
        newline: 'unix',
        path: '/usr/sbin/sendmail'
      });
    } else if (smtpUser && smtpPass) {
      transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        auth: {
          user: smtpUser,
          pass: smtpPass
        },
        tls: {
          rejectUnauthorized: false
        }
      });
    } else {
      transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        tls: {
          rejectUnauthorized: false
        }
      });
    }

    await transporter.sendMail({
      from: `"${BRAND_APP_NAME}" <${fromAddress}>`,
      to,
      subject,
      text,
      ...(html ? { html } : {})
    });
    console.log(`Email successfully sent to ${to} from ${fromAddress}`);
  } catch (err: any) {
    console.error(`Failed to send email to ${to}: ${err.message}`);
  }
}

async function sendTelegramMessage(token: string, chatId: string, text: string) {
  if (DEMO_MODE) return;
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text })
    });
    if (!res.ok) {
      const errorText = await res.text();
      console.error(`Telegram API error: ${res.status} - ${errorText}`);
    } else {
      console.log(`Telegram message sent successfully to chat: ${chatId}`);
    }
  } catch (err: any) {
    console.error(`Failed to send Telegram message: ${err.message}`);
  }
}

// Keep name alias for compatibility with other calls
const sendTelegramCurl = (token: string, chatId: string, text: string) => {
  sendTelegramMessage(token, chatId, text).catch(err => {
    console.error(`Error in sendTelegramCurl alias:`, err);
  });
};

async function sendLoginNotifications(user: any, ip: string, attempt: number, maxAttempts: number = 5) {
  const isEmailEnabled = db.settings.emailNotificationsEnabled && db.settings.notifyEmail;
  const isTgEnabled = db.settings.telegramNotificationsEnabled && db.settings.telegramBotToken && db.settings.telegramChatId;

  if (!isEmailEnabled && !isTgEnabled) return;

  const dateStr = new Date().toLocaleString('en-US');
  const subject = `[${BRAND_ALERT_PREFIX}]: ❌ Unsuccessful login request!`;
  const body = `👤 Login: ${user.username}\n🕒 Time: ${dateStr}\n🌐 IP: ${ip}\n⚠️ Attempt: ${attempt}/${maxAttempts}`;
  const rows: Array<{ label: string; value: string }> = [
    { label: 'Login', value: user.username },
    { label: 'Time', value: dateStr },
    { label: 'IP', value: ip },
    { label: 'Attempt', value: `${attempt}/${maxAttempts}` }
  ];

  if (isEmailEnabled) {
    const html = buildSecurityAlertEmailHtml({
      title: subject,
      accentColor: '#f59e0b',
      rows
    });
    await sendEmail(db.settings.notifyEmail!, subject, body, html);
  }

  if (isTgEnabled) {
    sendTelegramCurl(db.settings.telegramBotToken!, db.settings.telegramChatId!, `${subject}\n\n${body}`);
  }
}

function parseSessionLifetime(str: string): number | null {
  if (!str) return null;
  const normalized = str.trim();
  if (normalized.toLowerCase() === 'disabled' || normalized.toLowerCase() === 'off' || normalized === '') return null;

  const regex = /(\d+)\s*(mo|M|m|h|d|w)/g;
  let match;
  let totalMs = 0;
  let matched = false;

  while ((match = regex.exec(normalized)) !== null) {
    matched = true;
    const value = parseInt(match[1], 10);
    const unit = match[2];

    switch (unit) {
      case 'mo':
      case 'M':
        totalMs += value * 30 * 24 * 60 * 60 * 1000;
        break;
      case 'w':
        totalMs += value * 7 * 24 * 60 * 60 * 1000;
        break;
      case 'd':
        totalMs += value * 24 * 60 * 60 * 1000;
        break;
      case 'h':
        totalMs += value * 60 * 60 * 1000;
        break;
      case 'm':
        totalMs += value * 60 * 1000;
        break;
    }
  }

  return matched ? totalMs : null;
}

// Persistent Ping Logs & Audit Logs (stored in SQLite ping_logs and audit_logs tables)
let pingLogs: LogEntry[] = [];
const MAX_PING_LOGS_PER_DEVICE = 50;
const MAX_TOTAL_LOGS = 10000;

function flushPingLogsSync() {
  if (DEMO_MODE || isDatabaseRestoring()) return;
  try {
    replacePingLogs(pingLogs);
    replaceAuditLogs(db.logs || []);
  } catch (err) {
    console.error('Failed syncing logs to SQLite:', err);
  }
}

function pruneLogs(): boolean {
  if (isDatabaseRestoring()) return false;
  const retentionMonths = Math.max(1, Math.min(60, Math.floor(Number(db?.settings?.logRetentionMonths) || 6)));
  const cutoffDate = new Date();
  cutoffDate.setMonth(cutoffDate.getMonth() - retentionMonths);
  const cutoffMs = cutoffDate.getTime();
  let changed = false;

  if (!DEMO_MODE) {
    try {
      const pingDeleted = prunePingLogsSql(cutoffMs, MAX_PING_LOGS_PER_DEVICE, MAX_TOTAL_LOGS);
      const auditDeleted = pruneAuditLogsSql(cutoffMs, MAX_TOTAL_LOGS);
      if (pingDeleted > 0) {
        pingLogs = loadPingLogsFromSqlite(MAX_TOTAL_LOGS);
        changed = true;
      }
      if (auditDeleted > 0) {
        db.logs = loadAuditLogsFromSqlite(MAX_TOTAL_LOGS);
        changed = true;
      }
    } catch (err) {
      console.error('Error pruning SQLite logs:', err);
    }
  } else {
    // DEMO_MODE in-memory pruning only
    const perDeviceCounts = new Map<string, number>();
    const nextPingLogs: LogEntry[] = [];
    for (const entry of pingLogs) {
      const ts = new Date(entry.timestamp).getTime();
      if (Number.isFinite(ts) && ts < cutoffMs) {
        changed = true;
        continue;
      }
      const devKey = entry.deviceId || entry.details?.deviceId || entry.ip || entry.details?.ip || entry.message;
      const count = perDeviceCounts.get(devKey) || 0;
      if (count >= MAX_PING_LOGS_PER_DEVICE) {
        changed = true;
        continue;
      }
      perDeviceCounts.set(devKey, count + 1);
      nextPingLogs.push(entry);
      if (nextPingLogs.length >= MAX_TOTAL_LOGS) {
        if (pingLogs.length > nextPingLogs.length) changed = true;
        break;
      }
    }
    if (nextPingLogs.length !== pingLogs.length) changed = true;
    pingLogs = nextPingLogs;

    const nextDbLogs = db.logs.filter((entry) => {
      const ts = new Date(entry.timestamp).getTime();
      if (Number.isFinite(ts) && ts < cutoffMs) return false;
      return true;
    }).slice(0, MAX_TOTAL_LOGS);
    if (nextDbLogs.length !== db.logs.length) {
      db.logs = nextDbLogs;
      changed = true;
    }
  }

  // Prune all *.log files in LOGS_DIR atomically (skip disk access in DEMO_MODE)
  if (!DEMO_MODE) {
    try {
      if (fs.existsSync(LOGS_DIR)) {
        const dirents = fs.readdirSync(LOGS_DIR, { withFileTypes: true });
        for (const dirent of dirents) {
          if (!dirent.isFile() || !dirent.name.endsWith('.log')) continue;
          const filePath = path.join(LOGS_DIR, dirent.name);
          try {
            const content = fs.readFileSync(filePath, 'utf-8');
            if (!content) continue;
            const lines = content.split('\n');
            const keptLines: string[] = [];
            let fileChanged = false;
            let keepCurrentBlock = true;
            for (let i = 0; i < lines.length; i++) {
              const line = lines[i];
              if (line === '' && i === lines.length - 1) continue;
              const tsMatch = line.match(/^\[([^\]]+)\]/);
              if (tsMatch) {
                const ts = new Date(tsMatch[1]).getTime();
                if (Number.isFinite(ts) && ts < cutoffMs) {
                  keepCurrentBlock = false;
                  fileChanged = true;
                  continue;
                }
                keepCurrentBlock = true;
                keptLines.push(line);
              } else if (keepCurrentBlock) {
                keptLines.push(line);
              } else {
                fileChanged = true;
              }
            }
            if (fileChanged) {
              const nextContent = keptLines.length > 0 ? `${keptLines.join('\n')}\n` : '';
              atomicWriteFileSync(filePath, nextContent);
              changed = true;
            }
          } catch (fileErr) {
            console.error(`Error pruning log file ${dirent.name}:`, fileErr);
          }
        }
      }
    } catch (dirErr) {
      console.error('Error scanning LOGS_DIR for pruning:', dirErr);
    }
  }

  return changed;
}

// Initial DB load & startup log pruning
loadDb();
loadIpLists();
if (pruneLogs()) {
  saveDb();
}

// Daily (every 24h) background log retention pruning
setInterval(() => {
  if (pruneLogs()) {
    saveDb();
  }
}, 24 * 60 * 60 * 1000);

// Append Log helper to write to SQLite and ./logs/*.log
function appendLog(type: LogType, level: 'info' | 'warn' | 'error' | 'success', message: string, user?: string, details?: any) {
  const timestamp = new Date().toISOString();
  const entry: LogEntry = {
    id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    type,
    timestamp,
    user,
    message,
    level,
    ...(details?.deviceId ? { deviceId: details.deviceId } : {}),
    ...(details?.deviceName ? { deviceName: details.deviceName } : {}),
    ...(details?.ip ? { ip: details.ip } : {}),
    details
  };

  if (type === 'ping') {
    pingLogs.unshift(entry);
    if (pingLogs.length > MAX_TOTAL_LOGS) {
      pingLogs.length = MAX_TOTAL_LOGS;
    }
    if (!DEMO_MODE && !isDatabaseRestoring()) {
      try {
        insertPingLog(entry);
      } catch (err) {
        console.error('Failed inserting ping log into SQLite:', err);
      }
    }
  } else {
    db.logs.unshift(entry);
    if (db.logs.length > MAX_TOTAL_LOGS) {
      db.logs.length = MAX_TOTAL_LOGS;
    }
    if (!DEMO_MODE && !isDatabaseRestoring()) {
      try {
        insertAuditLog(entry);
      } catch (err) {
        console.error('Failed inserting audit log into SQLite:', err);
      }
    }
  }

  // Write to log file (skip disk writes in DEMO_MODE)
  if (!DEMO_MODE) {
    const logFilePath = path.join(LOGS_DIR, `${type}.log`);
    const logLine = `[${timestamp}] [${level.toUpperCase()}] ${user ? `[User: ${user}] ` : ''}${message}${details ? ` - ${JSON.stringify(details)}` : ''}\n`;
    
    fs.appendFile(logFilePath, logLine, (err) => {
      if (err) console.error(`Error writing to ${logFilePath}:`, err);
    });
  }
}

// Pre-log server start
appendLog('action', 'info', `${BRAND_APP_NAME} server started version ${VERSION}`);

// App Express instance
const app = express();
app.set('etag', false);
if (process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', true);
}
app.use(
  compression({
    filter: (req, res) => {
      if (
        req.path.startsWith('/uploads/') ||
        /^\/api\/admin\/backups\/[^/]+\.db$/i.test(req.path)
      ) {
        return false;
      }
      const contentType = String(res.getHeader('Content-Type') || '').toLowerCase();
      if (contentType.includes('application/octet-stream')) {
        return false;
      }
      return compression.filter(req, res);
    },
  })
);
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ limit: '20mb', extended: true }));

// Prevent browser HTTP caching (Chrome/Edge/Firefox) across all API telemetry & map endpoints
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  next();
});

// Reject incoming write requests while an atomic database restore swap is in progress
app.use('/api', (req, res, next) => {
  if (isDatabaseRestoring() && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    return res.status(503).json({
      code: 'ERR_DB_RESTORING',
      error: 'Database restore in progress',
      message: 'Database restore in progress',
    });
  }
  next();
});

// Live Demo Mode read-only guard (blocks all mutations except auth login/logout)
if (DEMO_MODE) {
  const DEMO_MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  const DEMO_ALLOWED_MUTATION_PATHS = new Set(['/auth/login', '/auth/logout']);
  app.use('/api', (req, res, next) => {
    if (DEMO_MUTATION_METHODS.has(req.method.toUpperCase())) {
      const normalizedPath = req.path.replace(/\/+$/, '');
      if (!DEMO_ALLOWED_MUTATION_PATHS.has(normalizedPath)) {
        return res.status(403).json({
          error: 'ERR_DEMO_READ_ONLY',
          message: 'Modifications are disabled in Live Demo mode.',
        });
      }
    }
    next();
  });
}

// Public branding & config endpoints (non-authenticated so LoginPage can render configured brand & demo state)
function getPublicConfigPayload() {
  return {
    appName: BRAND_APP_NAME,
    appShortName: BRAND_APP_SHORT_NAME,
    appSubtitle: BRAND_APP_SUBTITLE,
    version: VERSION,
    demoMode: DEMO_MODE,
    githubUrl: GITHUB_URL,
    zabbixEnabled: ZABBIX_ENABLED,
    enabledLanguages: ENABLED_LANGUAGES,
    defaultLanguage: DEFAULT_LANGUAGE,
    ...(DEMO_MODE ? {
      demoIdleTimeoutMinutes: DEMO_IDLE_TIMEOUT_MINUTES,
      demoTabCloseTimeoutMinutes: DEMO_TAB_CLOSE_TIMEOUT_MINUTES,
    } : {}),
  };
}

app.get('/api/branding', (_req, res) => {
  res.json(getPublicConfigPayload());
});

app.get('/api/config', (_req, res) => {
  res.json(getPublicConfigPayload());
});

app.get('/api/public-config', (_req, res) => {
  res.json(getPublicConfigPayload());
});

// Serve uploaded background images with security headers (disabled in DEMO_MODE)
app.use('/uploads', (req, res, next) => {
  if (DEMO_MODE) {
    return res.status(404).end();
  }
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.path.toLowerCase().endsWith('.svg')) {
    res.setHeader('Content-Disposition', 'attachment');
  }
  next();
}, express.static(UPLOADS_DIR));

// Serve documentation screenshots statically
app.use('/docs/images', express.static(path.join(DOCS_DIR, 'images')));

// Persistent session token store (SQLite-backed)
const activeSessions = new Map<string, PersistedSessionItem>();
let saveSessionsTimer: NodeJS.Timeout | null = null;

function cancelPendingSessionSave() {
  if (saveSessionsTimer) {
    clearTimeout(saveSessionsTimer);
    saveSessionsTimer = null;
  }
}

function saveSessions() {
  if (DEMO_MODE || isDatabaseRestoring()) return;
  cancelPendingSessionSave();
  try {
    saveSessionsToSqlite(activeSessions);
  } catch (err) {
    console.error('Failed to save sessions to SQLite:', err);
  }
}

function scheduleSaveSessions() {
  if (DEMO_MODE || isDatabaseRestoring()) return;
  if (saveSessionsTimer) return;
  saveSessionsTimer = setTimeout(() => {
    saveSessionsTimer = null;
    saveSessions();
  }, 5000);
}

function loadSessions() {
  if (DEMO_MODE) return;
  activeSessions.clear();
  try {
    const loaded = loadSessionsFromSqlite();
    if (loaded.size === 0) return;
    const now = Date.now();
    let prunedOnLoad = false;

    for (const [token, item] of loaded.entries()) {
      const userInDb = db.users.find(u => u.id === item.user.id);
      if (!userInDb || userInDb.isBlocked) {
        prunedOnLoad = true;
        continue;
      }
      const createdAt = typeof item.createdAt === 'number' ? item.createdAt : now;
      const lastActivityAt = typeof item.lastActivityAt === 'number' ? item.lastActivityAt : createdAt;
      const lifetimeStr = userInDb.sessionLifetime ?? item.user.sessionLifetime ?? '';
      const lifetimeMs = lifetimeStr ? parseSessionLifetime(lifetimeStr) : null;
      if (lifetimeMs !== null && lifetimeMs > 0 && now - lastActivityAt > lifetimeMs) {
        prunedOnLoad = true;
        continue;
      }
      const freshUser = sanitizeUser({ ...userInDb, role: getUserEffectiveRole(userInDb) });
      activeSessions.set(token, {
        user: freshUser,
        createdAt,
        lastActivityAt,
        expiresAt: lifetimeMs !== null && lifetimeMs > 0 ? lastActivityAt + lifetimeMs : null,
        ip: item.ip,
        tokenPrefix: item.tokenPrefix || token.slice(0, 10),
        loginAt: item.loginAt || new Date(createdAt).toISOString(),
        userAgent: item.userAgent
      });
    }

    if (prunedOnLoad) {
      saveSessions();
    }
  } catch (err) {
    console.error('Failed to load sessions from SQLite:', err);
  }
}

loadSessions();

configureBackupService({
  backupsDir: BACKUPS_DIR,
  dbPath: SQLITE_DB_FILE,
  demoMode: DEMO_MODE,
  log: (level, message, user, details) => appendLog('action', level, message, user, details),
  onBeforeSwap: () => {
    cancelPendingSessionSave();
  },
  onAfterRestore: () => {
    ipFailedAttempts.clear();
    failedPingsMap.clear();
    loadDb(true);
    loadIpLists();
    loadSessions();
    rescheduleBackupTimer();
  },
});

if (!DEMO_MODE) {
  startBackupScheduler();
}

function invalidateUserSessions(username: string) {
  let changed = false;
  for (const [token, item] of activeSessions.entries()) {
    if (item.user.username.toLowerCase() === username.toLowerCase()) {
      activeSessions.delete(token);
      changed = true;
    }
  }
  if (changed) saveSessions();
}

function invalidateIpSessions(ip: string) {
  let changed = false;
  for (const [token, item] of activeSessions.entries()) {
    if (item.ip === ip) {
      activeSessions.delete(token);
      changed = true;
    }
  }
  if (changed) saveSessions();
}

function sendApiError(res: express.Response, status: number, code: string, fallbackMessage: string, extra?: Record<string, any>) {
  return res.status(status).json({ code, error: fallbackMessage, ...(extra || {}) });
}

function isBackgroundPollingRequest(req: express.Request): boolean {
  if (req.headers['x-background-poll'] === '1' || req.headers['x-background-poll'] === 'true') {
    return true;
  }
  if (req.method === 'GET') {
    const reqPath = req.path || '';
    if (
      reqPath === '/api/status' ||
      reqPath === '/api/ping-status' ||
      reqPath === '/api/ports-status' ||
      reqPath.startsWith('/api/ports-status/') ||
      /^\/api\/maps\/[^/]+$/.test(reqPath)
    ) {
      return true;
    }
  }
  return false;
}

function authenticateUser(req: express.Request, res: express.Response, next: express.NextFunction) {
  let token = '';
  const authHeader = req.headers.authorization;
  if (authHeader) {
    token = authHeader.replace('Bearer ', '');
  } else if (req.query.token && typeof req.query.token === 'string') {
    token = req.query.token;
  }

  if (!token) {
    return sendApiError(res, 401, 'ERR_MISSING_TOKEN', 'Unauthorized: missing authorization token');
  }
  const session = activeSessions.get(token);
  if (!session) {
    return sendApiError(res, 401, 'ERR_SESSION_INVALID', 'Unauthorized: session expired or invalid');
  }

  // 1. Check if user is locked out or blocked in the database (or virtual demo operator)
  const isVirtualDemoOperator = DEMO_MODE && session.user.id === 'usr_demo_operator';
  const userInDb = db.users.find(u => u.id === session.user.id) || (isVirtualDemoOperator ? buildDemoOperatorUser() : undefined);
  if (!userInDb || userInDb.isBlocked || (!DEMO_MODE && userInDb.lockoutUntil && new Date(userInDb.lockoutUntil).getTime() > Date.now())) {
    activeSessions.delete(token);
    saveSessions();
    return sendApiError(res, 401, 'ERR_USER_BLOCKED', 'Unauthorized: user is blocked or locked out');
  }

  // 2. Check if IP is blocked
  const ip = getClientIp(req);
  const ipCheck = isIpBlocked(ip);
  if (ipCheck.blocked) {
    activeSessions.delete(token);
    saveSessions();
    return sendApiError(res, 401, 'ERR_IP_BLOCKED', 'Unauthorized: IP is blocked');
  }

  // 3. Idle-based session timeout evaluation against lastActivityAt
  const now = Date.now();
  const lifetimeStr = userInDb.sessionLifetime ?? session.user.sessionLifetime ?? '';
  const userLifetimeMs = lifetimeStr ? parseSessionLifetime(lifetimeStr) : null;
  const effectiveLifetimeMs = DEMO_MODE
    ? (userLifetimeMs !== null && userLifetimeMs > 0 ? Math.min(userLifetimeMs, DEMO_IDLE_TIMEOUT_MS) : DEMO_IDLE_TIMEOUT_MS)
    : userLifetimeMs;
  const lastActivityAt = session.lastActivityAt || session.createdAt || now;
  const isExpiredByIdle = effectiveLifetimeMs !== null && effectiveLifetimeMs > 0 && now - lastActivityAt > effectiveLifetimeMs;
  const isLegacyExpired = effectiveLifetimeMs === null && session.expiresAt !== null && now > session.expiresAt;

  if (isExpiredByIdle || isLegacyExpired) {
    activeSessions.delete(token);
    saveSessions();
    appendLog('auth', 'warn', `Session expired for user: ${session.user.username}`, session.user.username, {
      login: session.user.username,
      ip,
      reason: DEMO_MODE ? 'Demo idle session expired' : 'Session expired',
      sessionDuration: DEMO_MODE ? `${DEMO_IDLE_TIMEOUT_MINUTES}m` : (lifetimeStr || '-')
    });
    return sendApiError(res, 401, 'ERR_SESSION_INVALID', 'Unauthorized: session expired or invalid');
  }

  // Update lastActivityAt only on explicit user actions (exclude silent background polls)
  if (!isBackgroundPollingRequest(req)) {
    session.lastActivityAt = now;
    session.expiresAt = effectiveLifetimeMs !== null && effectiveLifetimeMs > 0 ? now + effectiveLifetimeMs : null;
    scheduleSaveSessions();
  }

  const freshUser = sanitizeUser({ ...userInDb, role: getUserEffectiveRole(userInDb) });
  session.user = freshUser;
  (req as any).currentUser = freshUser;
  next();
}

// Role hierarchy priority ranking (higher number = higher permission)
const ROLE_PRIORITY: Record<UserRole, number> = {
  SUPER_ADMIN: 6,
  ADMIN: 5,
  MAPS_ADMIN: 4,
  MAPS_OPERATOR: 3,
  GROUP_MANAGER: 2,
  GROUP_VIEWER: 1,
  NO_ACCESS: 0
};

// Helper: Build virtual in-memory GROUP_VIEWER operator for DEMO_MODE
function buildDemoOperatorUser(): User {
  const viewerUser = db.users.find(u => !u.isBlocked && rbacGetUserEffectiveRole(u, db.groups || []) === 'GROUP_VIEWER');
  const viewerGroup = (db.groups || []).find(g => g.role === 'GROUP_VIEWER');
  const groupIds = viewerUser
    ? (Array.isArray(viewerUser.groupIds) && viewerUser.groupIds.length > 0
        ? viewerUser.groupIds
        : viewerUser.groupId ? [viewerUser.groupId] : [])
    : (viewerGroup ? [viewerGroup.id] : []);
  return {
    id: 'usr_demo_operator',
    username: 'operator',
    name: 'Demo Operator',
    role: 'GROUP_VIEWER',
    groupId: groupIds[0] || null,
    groupIds,
    language: 'EN',
    theme: 'dark',
    passwordChangeForbidden: true,
  };
}

// Helper: Collect user's assigned groups and all their descendant (child) groups recursively (downward only)
function getUserEffectiveGroups(user: User): Group[] {
  return rbacGetUserEffectiveGroups(user, db.groups || []);
}

// Helper: Get user's effective system role derived from their effective groups
function getUserEffectiveRole(user: User): UserRole {
  const effective = rbacGetUserEffectiveRole(user, db.groups || []);
  if (DEMO_MODE && user.id === 'usr_demo_operator' && effective === 'NO_ACCESS') {
    return 'GROUP_VIEWER';
  }
  return effective;
}

/**
 * Helper: Determine effective per-category access (RW, RO, NO_ACCESS) for a user and category:
 * - Global roles (SUPER_ADMIN, ADMIN, MAPS_ADMIN): RW on all categories; MAPS_OPERATOR: RO on all categories.
 * - Group-based roles: each effective group grants its own role level (GROUP_MANAGER -> RW, GROUP_VIEWER -> RO)
 *   strictly for the categories assigned to that group (and their descendant subcategories), taking max (RW > RO > NO_ACCESS).
 * - A GROUP_MANAGER in one group with a child GROUP_VIEWER group only gets RW on manager-assigned categories
 *   and RO strictly on viewer-assigned categories.
 */
function getEffectiveCategoryAccess(user: User, categoryId: string): CategoryAccess {
  return rbacGetEffectiveCategoryAccess(user, categoryId, db.groups || [], db.mapCategories || []);
}

function getUserCategoryAccess(user: User, categoryId: string): CategoryAccess {
  return getEffectiveCategoryAccess(user, categoryId);
}

// Helper: Determine map access for a user
function getMapCategoryAccess(user: User, map: NetworkMap): CategoryAccess {
  return rbacGetEffectiveMapAccess(user, map, db.groups || [], db.mapCategories || []);
}

// Helper: Return group IDs a user can manage in User Management (strictly GROUP_MANAGER groups & their descendants)
function getManagedGroupIds(user: User): string[] | null {
  return rbacGetManagedGroupIds(user, db.groups || []);
}

// Helper: Check if user can access a map with required permission (RO or RW)
function canUserAccessMap(userId: string, mapId: string, requiredPermission: 'RO' | 'RW'): boolean {
  const user = db.users.find(u => u.id === userId);
  const map = db.maps.find(m => m.id === mapId);
  if (!user || !map) return false;

  const access = getMapCategoryAccess(user, map);

  if (requiredPermission === 'RO') {
    return access === 'RO' || access === 'RW';
  } else if (requiredPermission === 'RW') {
    return access === 'RW';
  }

  return false;
}

// Helper: Group hierarchy checker
function getAccessibleGroupIds(user: User): string[] | null {
  const role = getUserEffectiveRole(user);
  if (['SUPER_ADMIN', 'ADMIN'].includes(role)) {
    return null; // All groups accessible
  }

  const userGroupList: string[] = [];
  if (Array.isArray(user.groupIds) && user.groupIds.length > 0) {
    userGroupList.push(...user.groupIds);
  }
  if (user.groupId && !userGroupList.includes(user.groupId)) {
    userGroupList.push(user.groupId);
  }

  if (userGroupList.length === 0) return [];

  const allowed = new Set<string>();
  userGroupList.forEach(gId => allowed.add(gId));

  function collectChildren(parentId: string) {
    db.groups.forEach((g) => {
      if (g.parentId === parentId && !allowed.has(g.id)) {
        allowed.add(g.id);
        collectChildren(g.id);
      }
    });
  }

  userGroupList.forEach(gId => collectChildren(gId));
  return Array.from(allowed);
}

// Security helper: Check for SQL injection patterns
function hasSqlInjection(input: unknown): boolean {
  if (typeof input !== 'string') return false;
  const val = input.trim();
  if (!val) return false;

  // 1. Comments and SQL terminators: --, /*, */, ;
  if (/(--|\/\*|\*\/|;)/.test(val)) return true;

  // 2. Quotes with tautology expressions: ' OR '1'='1, " OR 1=1, ' OR 'a'='a, ' HAVING, ' UNION
  if (/('|"|`)\s*(OR|AND)\s*[\w\d'"\s=<>!-]+/i.test(val)) return true;

  // 3. Dangerous SQL commands / keywords
  if (/\b(UNION\s+ALL\s+SELECT|UNION\s+SELECT|SELECT\s+.*FROM|INSERT\s+INTO|DROP\s+TABLE|DROP\s+DATABASE|ALTER\s+TABLE|DELETE\s+FROM|EXEC\s*\(|EXECUTE\s*\(|WAITFOR\s+DELAY|BENCHMARK\s*\(|PG_SLEEP\s*\()/i.test(val)) {
    return true;
  }

  // 4. Typical SQL injection test payloads (e.g. admin' --, 1' OR '1' = '1)
  if (/(\badmin'|\broot'|'\s*OR\s*'\d+'\s*=\s*'\d+|'\s*OR\s*1\s*=\s*1|"\s*OR\s*"1"\s*=\s*"1")/i.test(val)) {
    return true;
  }

  return false;
}

// API Routes

// Authentication
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  const ip = getClientIp(req);

  // 1. Check IP blockage (disabled in DEMO_MODE)
  if (!DEMO_MODE) {
    const ipCheck = isIpBlocked(ip);
    if (ipCheck.blocked) {
      const remainingMin = ipCheck.expiresAt 
        ? Math.max(1, Math.ceil((new Date(ipCheck.expiresAt).getTime() - Date.now()) / 60000))
        : null;
      const msg = remainingMin 
        ? `Your IP address (${ip}) is temporarily blocked. Remaining time: ${remainingMin} min.`
        : `Your IP address (${ip}) is blocked. Reason: ${ipCheck.reason}`;
      return res.status(403).json({
        error: 'IP_BLOCKED',
        code: 'IP_BLOCKED',
        message: msg,
        blocked: true,
        isBlocked: true,
        blockType: 'ip',
        ...(remainingMin !== null ? { remainingMinutes: remainingMin } : {})
      });
    }
  }

  if (!username || typeof username !== 'string' || !password || typeof password !== 'string') {
    appendLog('auth', 'error', 'Empty credentials', undefined, { 
      login: username || '', 
      ip, 
      reason: 'Empty username or password', 
      sessionDuration: '-' 
    });
    return res.status(400).json({ 
      error: 'INVALID_CREDENTIALS',
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid username or password.' 
    });
  }

  // SQL Injection Defense Check
  if (hasSqlInjection(username) || hasSqlInjection(password)) {
    appendLog('auth', 'error', `SQL injection attempt detected during login for input: "${username.substring(0, 50)}"`, undefined, {
      login: username,
      ip,
      reason: 'SQL injection attempt',
      sessionDuration: '-'
    });
    return res.status(400).json({ 
      error: 'SQL_INJECTION_DETECTED',
      code: 'SQL_INJECTION_DETECTED',
      message: 'Invalid input detected.' 
    });
  }

  // Username format check (only Latin alphanumeric characters, underscore, hyphen, dot)
  if (!/^[a-zA-Z0-9._-]+$/.test(username.trim())) {
    appendLog('auth', 'error', `Invalid characters in username: "${username.substring(0, 50)}"`, undefined, {
      login: username,
      ip,
      reason: 'Invalid username format',
      sessionDuration: '-'
    });
    return res.status(400).json({ 
      error: 'INVALID_USERNAME_FORMAT',
      code: 'INVALID_USERNAME_FORMAT',
      message: 'Invalid username format.' 
    });
  }

  const trimmedUsername = username.trim().toLowerCase();
  const isDemoSuperAdminLogin = DEMO_MODE && trimmedUsername === 'superadmin' && password === 'superadmin';
  const isDemoOperatorLogin = DEMO_MODE && trimmedUsername === 'operator' && password === 'operator';

  const user = isDemoOperatorLogin
    ? (db.users.find((u) => u.username.toLowerCase() === 'operator') || buildDemoOperatorUser())
    : isDemoSuperAdminLogin
    ? (db.users.find((u) => u.username.toLowerCase() === 'superadmin') ||
       db.users.find((u) => u.isRoot || getUserEffectiveRole(u) === 'SUPER_ADMIN'))
    : db.users.find((u) => u.username.toLowerCase() === trimmedUsername);
  const isWhitelisted = ipWhitelist.some(entry => normalizeIp(entry.ip) === ip);
  const lockoutTimeMinutes = db.settings.lockoutTimeMinutes || 60;
  const attemptResetMinutes = Math.max(1, Number(db.settings.attemptResetMinutes ?? 15));
  const attemptResetMs = attemptResetMinutes * 60 * 1000;
  const userMax = Math.max(2, db.settings.userMaxFailedAttempts || 5);
  const ipMax = Math.max(2, db.settings.ipMaxFailedAttempts || 5);
  const userNotifyThreshold = Math.max(1, Math.min(userMax, db.settings.userNotifyAfterAttempt ?? 3));
  const ipNotifyThreshold = Math.max(1, Math.min(ipMax, db.settings.ipNotifyAfterAttempt ?? 3));

  // Case B helper: track unknown-username failed attempts per IP, auto-ban IP after reaching ipMax
  const recordIpUnknownFailure = (attemptedLogin: string): number => {
    if (DEMO_MODE || isWhitelisted) return 0;
    const now = Date.now();
    let attemptsObj = ipFailedAttempts.get(ip);
    if (!attemptsObj || (now - attemptsObj.lastFailedAt > attemptResetMs)) {
      attemptsObj = { count: 0, lastFailedAt: now, usernames: [] };
    }
    attemptsObj.count += 1;
    attemptsObj.lastFailedAt = now;
    if (attemptedLogin && !attemptsObj.usernames.includes(attemptedLogin)) {
      attemptsObj.usernames.push(attemptedLogin);
    }
    ipFailedAttempts.set(ip, attemptsObj);

    appendLog('ip', 'warn', `Failed login attempt for unknown user: "${attemptedLogin}" (attempt ${attemptsObj.count}/${ipMax} from IP: ${ip})`, undefined, {
      ip,
      attemptedUsername: attemptedLogin,
      attemptCount: attemptsObj.count
    });

    if (attemptsObj.count >= ipMax) {
      const expiresAt = new Date(Date.now() + lockoutTimeMinutes * 60 * 1000).toISOString();
      // Remove any existing entry for this IP
      ipBlacklist = ipBlacklist.filter(b => normalizeIp(b.ip) !== ip);
      ipBlacklist.push({
        ip,
        addedAt: new Date().toISOString(),
        addedBy: 'system',
        expiresAt,
        reason: `${ipMax}/${ipMax} failed login attempts (fail2ban)`
      });
      saveIpBlacklist();

      // Force logout all sessions from this blocked IP
      invalidateIpSessions(ip);

      sendBlockNotification('ip', { ip, login: attemptedLogin, durationMin: lockoutTimeMinutes, maxAttempts: ipMax }).catch(err => {
        console.error('Error sending IP block notification:', err);
      });

      appendLog('ip', 'error', `IP address blocked temporarily for ${lockoutTimeMinutes} minutes: ${ip}`, undefined, {
        ip,
        reason: `${ipMax}/${ipMax} failed login attempts (fail2ban)`
      });

      ipFailedAttempts.delete(ip);
    } else if (attemptsObj.count >= ipNotifyThreshold) {
      sendLoginNotifications({ username: attemptedLogin } as any, ip, attemptsObj.count, ipMax).catch(err => {
        console.error('Notification dispatch error:', err);
      });
    }

    return attemptsObj.count;
  };

  if (!user) {
    if (DEMO_MODE) {
      return res.status(401).json({
        error: 'INVALID_CREDENTIALS',
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid username or password.'
      });
    }

    const ipAttempts = recordIpUnknownFailure(username);

    if (!isWhitelisted && ipAttempts >= ipMax) {
      return res.status(403).json({
        error: 'IP_BLOCKED',
        code: 'IP_BLOCKED',
        message: `Too many failed login attempts. Your IP address (${ip}) is temporarily blocked for ${lockoutTimeMinutes} minutes.`,
        blocked: true,
        isBlocked: true,
        blockType: 'ip',
        remainingMinutes: lockoutTimeMinutes
      });
    }

    appendLog('auth', 'error', `Failed login attempt for non-existent username: ${username}`, undefined, {
      login: username,
      ip,
      reason: 'User not found / invalid login',
      sessionDuration: '-'
    });

    const remaining = isWhitelisted ? ipMax : Math.max(0, ipMax - ipAttempts);
    return res.status(401).json({ 
      error: 'INVALID_CREDENTIALS',
      code: 'INVALID_CREDENTIALS',
      message: `Invalid username or password. Remaining attempts: ${remaining}`,
      remainingAttempts: remaining,
      attemptsUsed: ipAttempts,
      maxAttempts: ipMax
    });
  }

  // Lockout check (also resets user.failedLoginAttempts if attemptResetMinutes elapsed; disabled in DEMO_MODE)
  if (!DEMO_MODE) {
    checkAndResetUserAttempts(user);
    if (user.lockoutUntil && new Date(user.lockoutUntil).getTime() > Date.now()) {
      const remainingMin = Math.max(1, Math.ceil((new Date(user.lockoutUntil).getTime() - Date.now()) / 60000));
      appendLog('auth', 'error', `Locked out user login attempt: ${username}`, username, {
        login: username,
        ip,
        reason: 'Temporary login attempts block',
        sessionDuration: '-'
      });

      return res.status(403).json({
        error: 'ACCOUNT_LOCKED_OUT',
        code: 'ACCOUNT_LOCKED_OUT',
        message: `Account is temporarily locked out. Remaining time: ${remainingMin} min.`,
        blocked: true,
        isBlocked: true,
        blockType: 'user',
        remainingMinutes: remainingMin
      });
    }
  }

  if (user.isBlocked) {
    appendLog('auth', 'error', `Login attempt for blocked user: ${username}`, username, {
      login: username,
      ip,
      reason: 'User is blocked',
      sessionDuration: '-'
    });

    return res.status(403).json({ 
      error: 'ACCOUNT_BLOCKED',
      code: 'ACCOUNT_BLOCKED',
      message: 'Account is blocked. Please contact the administrator.',
      blocked: true,
      isBlocked: true,
      blockType: 'user'
    });
  }

  const pwCheck = (isDemoSuperAdminLogin || isDemoOperatorLogin)
    ? { valid: true, needsRehash: false }
    : verifyPassword(password, user.initialPassword);

  if (!password || password.trim() === '' || !pwCheck.valid) {
    if (DEMO_MODE) {
      return res.status(401).json({
        error: 'INVALID_CREDENTIALS',
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid username or password.'
      });
    }

    // Case A: Existing user with wrong password — increment ONLY user's counter, never IP's unknown-login counter
    user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
    user.lastFailedLoginAttempt = new Date().toISOString();

    const userCanLockout = !user.disableAccountLockout;
    const userLockedNow = userCanLockout && user.failedLoginAttempts >= userMax;
    if (userLockedNow) {
      user.lockoutUntil = new Date(Date.now() + lockoutTimeMinutes * 60000).toISOString();
      user.failedLoginAttempts = userMax;
      saveDb();

      // Force logout all sessions of this user immediately
      invalidateUserSessions(user.username);

      // Send single User Blocked notification
      sendBlockNotification('user', { ip, login: user.username, durationMin: lockoutTimeMinutes, maxAttempts: userMax }).catch(err => {
        console.error('Error sending User Blocked notification:', err);
      });

      appendLog('auth', 'error', `Failed login: ${userMax}/${userMax} attempts. Lockout for ${lockoutTimeMinutes} min.`, username, {
        login: username,
        ip,
        reason: `Exceeded number of attempts (${userMax}/${userMax}) - Blocking`,
        sessionDuration: '-'
      });

      return res.status(403).json({
        error: 'ACCOUNT_LOCKED_OUT',
        code: 'ACCOUNT_LOCKED_OUT',
        message: `Too many failed login attempts. Account is temporarily locked out for ${lockoutTimeMinutes} minutes.`,
        blocked: true,
        isBlocked: true,
        blockType: 'user',
        remainingMinutes: lockoutTimeMinutes
      });
    }

    saveDb();

    // Record log for password failure
    appendLog('auth', 'warn', `Incorrect password for user: ${username} (attempt ${user.failedLoginAttempts}/${userMax}${user.disableAccountLockout ? ' [Lockout Disabled]' : ''})`, username, {
      login: username,
      ip,
      reason: `Incorrect password (attempt ${user.failedLoginAttempts}/${userMax})`,
      sessionDuration: '-'
    });

    // Send notification only when failed attempts reach configured threshold
    if (user.failedLoginAttempts >= userNotifyThreshold) {
      sendLoginNotifications(user, ip, user.failedLoginAttempts, userMax).catch(err => {
        console.error('Notification dispatch error:', err);
      });
    }

    const remainingAttempts = userCanLockout ? Math.max(0, userMax - user.failedLoginAttempts) : userMax;

    return res.status(401).json({ 
      error: 'INVALID_CREDENTIALS',
      code: 'INVALID_CREDENTIALS',
      message: `Invalid username or password. Remaining attempts: ${remainingAttempts}`,
      remainingAttempts,
      attemptsUsed: user.failedLoginAttempts,
      maxAttempts: userMax
    });
  }

  // Success login: reset attempts (skip DB mutation in DEMO_MODE)
  if (!DEMO_MODE) {
    user.failedLoginAttempts = 0;
    user.lastFailedLoginAttempt = null;
    user.lockoutUntil = undefined;

    // Transparent hybrid migration: if matched via legacy SHA-256 or plaintext, upgrade to salted scrypt
    if (pwCheck.needsRehash) {
      user.initialPassword = hashPassword(password);
    }
    saveDb();

    // Reset IP attempts as well on successful login
    ipFailedAttempts.delete(ip);
  }

  const token = crypto.randomBytes(32).toString('hex');
  const tokenPrefix = token.slice(0, 10);
  const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;
  const loginAt = new Date().toISOString();
  const responseUser = sanitizeUser({ ...user, role: getUserEffectiveRole(user) });

  const now = Date.now();
  let expiresAt: number | null = null;
  const userLifetimeMs = user.sessionLifetime ? parseSessionLifetime(user.sessionLifetime) : null;
  const effectiveLoginLifetimeMs = DEMO_MODE
    ? (userLifetimeMs !== null && userLifetimeMs > 0 ? Math.min(userLifetimeMs, DEMO_IDLE_TIMEOUT_MS) : DEMO_IDLE_TIMEOUT_MS)
    : userLifetimeMs;
  if (effectiveLoginLifetimeMs !== null && effectiveLoginLifetimeMs > 0) {
    expiresAt = now + effectiveLoginLifetimeMs;
  }

  activeSessions.set(token, {
    user: responseUser,
    createdAt: now,
    lastActivityAt: now,
    expiresAt,
    ip, // Save IP with session
    tokenPrefix,
    loginAt,
    userAgent
  });
  saveSessions();

  appendLog('auth', 'success', `User logged in: ${user.username}`, user.username, {
    login: user.username,
    ip,
    reason: 'Successful login',
    sessionDuration: user.sessionLifetime || '-'
  });

  res.json({
    token,
    user: responseUser
  });
});

function sanitizeSettingsForUser(settings: GlobalSettings, role: UserRole): GlobalSettings {
  if (role === 'SUPER_ADMIN' || role === 'ADMIN') {
    return settings;
  }
  return {
    ...settings,
    telegramBotToken: undefined,
    telegramChatId: undefined,
    notifyEmail: undefined,
    syncSettings: {
      ...settings.syncSettings,
      host: '',
      port: 0
    }
  };
}

app.get('/api/auth/me', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const freshUser = db.users.find((u) => u.id === user.id)
    || ((DEMO_MODE && user.id === 'usr_demo_operator') ? buildDemoOperatorUser() : user);
  const role = getUserEffectiveRole(freshUser);
  const responseUser = sanitizeUser({ ...freshUser, role });
  res.json({
    user: responseUser,
    globalSettings: sanitizeSettingsForUser(db.settings, role),
    demoMode: DEMO_MODE,
    githubUrl: GITHUB_URL,
    zabbixEnabled: ZABBIX_ENABLED,
    enabledLanguages: ENABLED_LANGUAGES,
    defaultLanguage: DEFAULT_LANGUAGE,
    ...(DEMO_MODE ? {
      demoIdleTimeoutMinutes: DEMO_IDLE_TIMEOUT_MINUTES,
      demoTabCloseTimeoutMinutes: DEMO_TAB_CLOSE_TIMEOUT_MINUTES,
    } : {}),
  });
});

app.post('/api/auth/logout', authenticateUser, (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const token = authHeader.replace('Bearer ', '');
    if (activeSessions.delete(token)) {
      saveSessions();
    }
  }
  res.json({ success: true });
});

app.post('/api/auth/change-password', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const dbUser = db.users.find((u) => u.id === user.id);

  if (!dbUser) return sendApiError(res, 404, 'ERR_USER_NOT_FOUND', 'User not found');

  if (dbUser.passwordChangeForbidden && dbUser.isRoot !== true) {
    appendLog('audit', 'warn', `Blocked password change attempt for user: ${dbUser.username}`, dbUser.username);
    return sendApiError(res, 403, 'ERR_PASSWORD_CHANGE_FORBIDDEN', 'Administrator has forbidden password changes for your account.');
  }

  const { currentPassword, newPassword: rawNewPassword, password: rawPassword } = req.body;
  const newPassword = rawNewPassword || rawPassword;

  // Verify current password if user is changing their own password and has an existing password
  if (dbUser.initialPassword) {
    if (!currentPassword || typeof currentPassword !== 'string') {
      return sendApiError(res, 400, 'ERR_CURRENT_PASSWORD_REQUIRED', 'Current password is required for verification');
    }
    const checkCurrent = verifyPassword(currentPassword, dbUser.initialPassword);
    if (!checkCurrent.valid) {
      return sendApiError(res, 401, 'ERR_INVALID_CURRENT_PASSWORD', 'Invalid current password');
    }
  }

  if (!newPassword || typeof newPassword !== 'string' || newPassword.trim().length < 4) {
    return sendApiError(res, 400, 'ERR_PASSWORD_TOO_SHORT', 'Password must be at least 4 characters long');
  }

  dbUser.initialPassword = hashPassword(newPassword.trim());

  // Invalidate all active sessions for this user except current request token if any
  const authHeader = req.headers.authorization;
  const currentToken = authHeader ? authHeader.replace('Bearer ', '') : '';
  let sessionsChanged = false;
  for (const [token, item] of activeSessions.entries()) {
    if (item.user.id === dbUser.id && token !== currentToken) {
      activeSessions.delete(token);
      sessionsChanged = true;
    }
  }
  if (sessionsChanged) saveSessions();

  saveDb();
  appendLog('audit', 'info', `Password changed for user: ${dbUser.username}`, dbUser.username);
  res.json({ success: true, code: 'PASSWORD_CHANGED_SUCCESS', message: 'Password changed successfully' });
});

// Update user preferences (theme, language, hint collapse, status indicator, overlap highlight)
app.put('/api/auth/preferences', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const { theme, language, hideSelectionHint, showGreenStatusIndicator, highlightOverlaps } = req.body;

  const dbUser = db.users.find((u) => u.id === user.id);
  if (dbUser) {
    if (theme) dbUser.theme = theme;
    if (typeof language === 'string') {
      const normalizedLang = language.trim().toUpperCase() as Language;
      if (ENABLED_LANGUAGES.includes(normalizedLang)) {
        dbUser.language = normalizedLang;
      }
    }
    if (typeof hideSelectionHint === 'boolean') dbUser.hideSelectionHint = hideSelectionHint;
    if (typeof showGreenStatusIndicator === 'boolean') dbUser.showGreenStatusIndicator = showGreenStatusIndicator;
    if (typeof highlightOverlaps === 'boolean') dbUser.highlightOverlaps = highlightOverlaps;
    saveDb();
    
    const token = req.headers.authorization!.replace('Bearer ', '');
    const currentSession = activeSessions.get(token);
    const responseUser = sanitizeUser({ ...dbUser, role: getUserEffectiveRole(dbUser) });
    activeSessions.set(token, {
      user: responseUser,
      createdAt: currentSession ? currentSession.createdAt : Date.now(),
      lastActivityAt: Date.now(),
      expiresAt: currentSession ? currentSession.expiresAt : null,
      ip: currentSession?.ip,
      tokenPrefix: currentSession?.tokenPrefix || token.slice(0, 10),
      loginAt: currentSession?.loginAt || new Date().toISOString(),
      userAgent: currentSession?.userAgent
    });
    saveSessions();
  }

  res.json({ user: dbUser ? sanitizeUser(dbUser) : null });
});

// User Management (Super Admin, Admin, and scoped Group Manager can view/add/edit/delete users)
app.get('/api/users', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(currentUser);
  if (!['SUPER_ADMIN', 'ADMIN', 'GROUP_MANAGER'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_USERS_ACCESS', 'Only Super Admin, Admin, or Group Manager can access the user list');
  }
  const managedGroupIds = getManagedGroupIds(currentUser) || [];
  const now = Date.now();
  const visibleUsers = userRole === 'GROUP_MANAGER'
    ? db.users.filter(u => {
        if (u.id === currentUser.id) return true;
        const effectiveRole = getUserEffectiveRole(u);
        if (['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(effectiveRole) || u.isRoot === true) return false;
        const uGroups = u.groupIds || (u.groupId ? [u.groupId] : []);
        if (uGroups.length === 0) {
          return u.createdBy === currentUser.username;
        }
        return uGroups.every(gid => managedGroupIds.includes(gid));
      })
    : db.users;

  const mappedUsers = visibleUsers.map(u => {
    checkAndResetUserAttempts(u);
    const { initialPassword, ...safeUser } = u as any;
    const isLockedOut = !!(u.lockoutUntil && new Date(u.lockoutUntil).getTime() > now);
    const lockoutRemainingMin = isLockedOut 
      ? Math.max(1, Math.ceil((new Date(u.lockoutUntil).getTime() - now) / 60000))
      : 0;

    const userSessions: { tokenPrefix: string; ip: string; loginAt: string; userAgent?: string }[] = [];
    for (const [token, session] of activeSessions.entries()) {
      const isMatch = Boolean(
        session &&
        session.user &&
        (
          (session.user.id && session.user.id === u.id) ||
          (session.user.username && u.username && session.user.username.toLowerCase() === u.username.toLowerCase())
        )
      );
      if (isMatch) {
        if (!session.expiresAt || session.expiresAt > now) {
          userSessions.push({
            tokenPrefix: session.tokenPrefix || token.slice(0, 10),
            ip: session.ip || '-',
            loginAt: session.loginAt || new Date(session.createdAt).toISOString(),
            userAgent: session.userAgent
          });
        }
      }
    }

    return {
      ...safeUser,
      role: getUserEffectiveRole(u),
      failedLoginAttempts: u.failedLoginAttempts || 0,
      isLockedOut,
      lockoutRemainingMin,
      isOnline: userSessions.length > 0,
      activeSessionsCount: userSessions.length,
      sessions: userSessions
    };
  });
  res.json(mappedUsers);
});

// Terminate specific user session
app.delete('/api/users/:userId/sessions/:tokenPrefix', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(currentUser);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }
  const { userId, tokenPrefix } = req.params;
  const targetUser = db.users.find(u => u.id === userId || (u.username && u.username.toLowerCase() === userId.toLowerCase()));
  if (targetUser?.isRoot === true && currentUser.id !== targetUser.id) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ROOT_PROTECTED', 'Root SuperAdmin account is protected');
  }
  if (userRole !== 'SUPER_ADMIN' && targetUser && (getUserEffectiveRole(targetUser) === 'SUPER_ADMIN' || targetUser.isRoot === true)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_REVOKE_SUPER_ADMIN', 'Access denied: Admin cannot revoke Super Admin sessions');
  }
  let revoked = 0;
  for (const [token, session] of activeSessions.entries()) {
    const isTarget = Boolean(
      session && session.user && (
        session.user.id === userId ||
        (targetUser && session.user.id === targetUser.id) ||
        (targetUser && session.user.username && targetUser.username && session.user.username.toLowerCase() === targetUser.username.toLowerCase()) ||
        (session.user.username && session.user.username.toLowerCase() === userId.toLowerCase())
      )
    );
    if (isTarget && token.startsWith(tokenPrefix)) {
      activeSessions.delete(token);
      revoked++;
      appendLog('auth', 'info', `Session revoked for user: ${session.user.username} (prefix: ${tokenPrefix}) by ${currentUser.username}`, currentUser.username);
    }
  }
  if (revoked > 0) saveSessions();
  res.json({ success: true, revoked });
});

// Terminate all sessions for a user
app.delete('/api/users/:userId/sessions', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(currentUser);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }
  const { userId } = req.params;
  const targetUser = db.users.find(u => u.id === userId || (u.username && u.username.toLowerCase() === userId.toLowerCase()));
  if (targetUser?.isRoot === true && currentUser.id !== targetUser.id) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ROOT_PROTECTED', 'Root SuperAdmin account is protected');
  }
  if (userRole !== 'SUPER_ADMIN' && targetUser && (getUserEffectiveRole(targetUser) === 'SUPER_ADMIN' || targetUser.isRoot === true)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_REVOKE_SUPER_ADMIN', 'Access denied: Admin cannot revoke Super Admin sessions');
  }
  let revoked = 0;
  for (const [token, session] of activeSessions.entries()) {
    const isTarget = Boolean(
      session && session.user && (
        session.user.id === userId ||
        (targetUser && session.user.id === targetUser.id) ||
        (targetUser && session.user.username && targetUser.username && session.user.username.toLowerCase() === targetUser.username.toLowerCase()) ||
        (session.user.username && session.user.username.toLowerCase() === userId.toLowerCase())
      )
    );
    if (isTarget) {
      activeSessions.delete(token);
      revoked++;
      appendLog('auth', 'info', `All sessions revoked for user: ${session.user.username} by ${currentUser.username}`, currentUser.username);
    }
  }
  if (revoked > 0) saveSessions();
  res.json({ success: true, revoked });
});

app.post('/api/users/:id/unblock', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const currentRole = getUserEffectiveRole(currentUser);

  if (currentRole !== 'SUPER_ADMIN' && currentRole !== 'ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }

  const targetId = req.params.id;
  const targetUser = db.users.find(u => u.id === targetId);
  if (!targetUser) {
    return sendApiError(res, 404, 'ERR_USER_NOT_FOUND', 'User not found');
  }

  // Clear lockout and failed login attempts, as well as isBlocked flag
  targetUser.failedLoginAttempts = 0;
  targetUser.lockoutUntil = null;
  targetUser.isBlocked = false;

  saveDb();

  appendLog('action', 'info', `User unblocked: ${targetUser.username}`, currentUser.username);
  appendLog('auth', 'success', `User unblocked by ${currentUser.username}`, targetUser.username, {
    login: targetUser.username,
    ip: getClientIp(req),
    reason: `Unlocked by administrator ${currentUser.username}`,
    sessionDuration: '-'
  });

  res.json({ success: true, message: 'User successfully unlocked' });
});

app.post('/api/users', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(currentUser);
  if (!['SUPER_ADMIN', 'ADMIN', 'GROUP_MANAGER'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_USERS_ACCESS', 'Insufficient permissions to create users');
  }

  const { username, name, role, groupId, groupIds, language, theme, passwordChangeForbidden, isBlocked, disableAccountLockout, password, sessionLifetime, canManageSuperAdmins } = req.body;
  
  if (userRole !== 'SUPER_ADMIN' && role === 'SUPER_ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_CREATE_SUPER_ADMIN', 'Cannot create a Super Admin user');
  }

  if (sessionLifetime && sessionLifetime.trim() !== '') {
    const ms = parseSessionLifetime(sessionLifetime);
    if (ms === null) {
      return sendApiError(res, 400, 'ERR_INVALID_SESSION_LIFETIME', 'Invalid session lifetime format');
    }
    const minMs = 6 * 60 * 60 * 1000;
    if (ms < minMs) {
      return sendApiError(res, 400, 'ERR_MIN_SESSION_LIFETIME', 'Minimum session lifetime is 6h (e.g. 6h, 1d, 1w, 1M)');
    }
  }

  if (!username || typeof username !== 'string' || !username.trim()) {
    return sendApiError(res, 400, 'ERR_USERNAME_REQUIRED', 'Username is required');
  }

  const cleanUsername = username.trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(cleanUsername)) {
    return sendApiError(res, 400, 'ERR_INVALID_USERNAME_FORMAT', 'Invalid username format (only Latin letters, digits, and . _ - are allowed)');
  }

  if (db.users.some(u => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
    return sendApiError(res, 400, 'ERR_USERNAME_EXISTS', 'A user with this username already exists');
  }

  const assignedGroupIds: string[] = Array.isArray(groupIds) ? groupIds : (groupId ? [groupId] : []);

  // Scoped Group Manager validation: can only assign groups within their GROUP_MANAGER tree and not above GROUP_MANAGER
  if (userRole === 'GROUP_MANAGER') {
    const managedGroupIds = getManagedGroupIds(currentUser) || [];
    if (assignedGroupIds.length === 0) {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_GROUP_OUT_OF_SCOPE', 'Group Manager must assign at least one group within their scope');
    }
    for (const gid of assignedGroupIds) {
      const grp = db.groups.find(g => g.id === gid);
      if (!grp || !managedGroupIds.includes(gid) || (ROLE_PRIORITY[grp.role || 'NO_ACCESS'] || 0) > ROLE_PRIORITY['GROUP_MANAGER']) {
        return sendApiError(res, 403, 'ERR_FORBIDDEN_GROUP_OUT_OF_SCOPE', 'Group Manager cannot assign groups outside their scope or with elevated privileges');
      }
    }
  }

  const normalizedUserLang = normalizeLanguageInput(language, SUPPORTED_LANGUAGES, DEFAULT_LANGUAGE);

  const tempUser: User = {
    id: 'temp',
    username: cleanUsername,
    name: name || cleanUsername,
    role: role || 'GROUP_VIEWER',
    groupId: assignedGroupIds[0] || null,
    groupIds: assignedGroupIds,
    language: normalizedUserLang,
    theme: theme || 'dark',
    passwordChangeForbidden: !!passwordChangeForbidden
  };

  const derivedNewRole = getUserEffectiveRole(tempUser);
  const currentRolePrio = ROLE_PRIORITY[userRole] || 1;
  const newRolePrio = ROLE_PRIORITY[derivedNewRole] || 1;

  if (newRolePrio > currentRolePrio) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_HIGHER_ROLE', `Insufficient permissions: cannot create user with role ${derivedNewRole} higher than your role (${userRole})`);
  }

  if (!password || !password.trim()) {
    return sendApiError(res, 400, 'ERR_PASSWORD_REQUIRED', 'Password is required');
  }

  if (password.trim().length < 4) {
    return sendApiError(res, 400, 'ERR_PASSWORD_TOO_SHORT', 'Password must be at least 4 characters long');
  }

  const newUser: User = {
    id: `usr_${Date.now()}`,
    username: cleanUsername,
    name: name || cleanUsername,
    role: derivedNewRole,
    groupId: assignedGroupIds[0] || null,
    groupIds: assignedGroupIds,
    language: normalizedUserLang,
    theme: theme || 'dark',
    passwordChangeForbidden: !!passwordChangeForbidden,
    passwordForbiddenSetBy: passwordChangeForbidden ? userRole : undefined,
    isBlocked: !!isBlocked,
    disableAccountLockout: userRole === 'GROUP_MANAGER' ? false : !!disableAccountLockout,
    sessionLifetime: sessionLifetime && sessionLifetime.trim() !== '' ? sessionLifetime.trim() : undefined,
    initialPassword: hashPassword(password.trim()),
    canManageSuperAdmins: currentUser.isRoot === true && derivedNewRole === 'SUPER_ADMIN' ? !!canManageSuperAdmins : false,
    createdBy: currentUser.username,
    createdByRole: userRole
  };

  db.users.push(newUser);

  // Sync membership to db.groups
  db.groups.forEach(g => {
    const isMember = assignedGroupIds.includes(g.id);
    const gUsers = Array.isArray(g.users) ? g.users : (Array.isArray(g.userIds) ? g.userIds : []);
    if (isMember) {
      if (!gUsers.includes(newUser.id)) gUsers.push(newUser.id);
    } else {
      const idx = gUsers.indexOf(newUser.id);
      if (idx !== -1) gUsers.splice(idx, 1);
    }
    g.users = gUsers;
    g.userIds = gUsers;
  });

  saveDb();
  appendLog('action', 'info', `Created user: ${newUser.username}`, currentUser.username);
  res.json(sanitizeUser({ ...newUser, role: getUserEffectiveRole(newUser) }));
});

app.put('/api/users/:id', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(currentUser);
  if (!['SUPER_ADMIN', 'ADMIN', 'GROUP_MANAGER'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_USERS_ACCESS', 'Insufficient permissions to edit users');
  }

  const { id } = req.params;
  const user = db.users.find(u => u.id === id);
  if (!user) return sendApiError(res, 404, 'ERR_USER_NOT_FOUND', 'User not found');

  const targetEffectiveRole = getUserEffectiveRole(user);
  const isTargetRoot = user.isRoot === true;
  const isTargetSuperAdmin = user.role === 'SUPER_ADMIN' || targetEffectiveRole === 'SUPER_ADMIN' || isTargetRoot;

  // Root protection: nobody except Root themselves can edit Root, and Root cannot be blocked or demoted
  if (isTargetRoot && currentUser.id !== user.id) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ROOT_PROTECTED', 'Root SuperAdmin account is protected and cannot be modified');
  }

  // Super Admin protection: Admin cannot edit, change password, block or reassign groups for Super Admin
  if (userRole !== 'SUPER_ADMIN' && isTargetSuperAdmin) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_EDIT_SUPER_ADMIN', 'Cannot modify Super Admin user');
  }

  // Delegated SuperAdmin hierarchy: non-root SuperAdmin needs canManageSuperAdmins and cannot edit another delegated SuperAdmin
  if (userRole === 'SUPER_ADMIN' && isTargetSuperAdmin && !isTargetRoot && currentUser.id !== user.id) {
    const canEditTargetSuperAdmin =
      currentUser.isRoot === true ||
      (currentUser.canManageSuperAdmins === true && !user.canManageSuperAdmins);
    if (!canEditTargetSuperAdmin) {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_EDIT_SUPER_ADMIN', 'Insufficient permissions to modify this Super Admin user');
    }
  }

  if (userRole === 'GROUP_MANAGER') {
    if (['ADMIN', 'SUPER_ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(targetEffectiveRole) || user.createdByRole === 'ADMIN' || user.createdByRole === 'SUPER_ADMIN') {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_EDIT_USER_OUT_OF_SCOPE', 'Group Manager cannot modify users created by Admin/SuperAdmin or with elevated roles');
    }
    const managedGroupIds = getManagedGroupIds(currentUser) || [];
    const targetGroups = user.groupIds || (user.groupId ? [user.groupId] : []);
    const inScope = user.id === currentUser.id || (
      targetGroups.length === 0
        ? user.createdBy === currentUser.username
        : targetGroups.every(gid => managedGroupIds.includes(gid))
    );
    if (!inScope) {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_EDIT_USER_OUT_OF_SCOPE', 'Group Manager cannot modify users outside their group scope');
    }
  }

  const { username, name, role, groupId, groupIds, language, theme, passwordChangeForbidden, isBlocked, disableAccountLockout, password, sessionLifetime, canManageSuperAdmins } = req.body;

  let pendingNewUsername: string | null = null;
  if (username !== undefined) {
    if (typeof username !== 'string' || username.trim() === '') {
      return sendApiError(res, 400, 'ERR_USERNAME_REQUIRED', 'Username is required');
    }
    const trimmedRawUsername = username.trim();
    const cleanUsername = trimmedRawUsername.toLowerCase();
    if (cleanUsername !== user.username) {
      if (userRole !== 'SUPER_ADMIN') {
        return sendApiError(res, 403, 'ERR_FORBIDDEN_EDIT_SUPER_ADMIN', 'Only Super Admin can change usernames');
      }
      if (!/^[a-zA-Z0-9._-]+$/.test(trimmedRawUsername)) {
        return sendApiError(res, 400, 'ERR_INVALID_USERNAME_FORMAT', 'Invalid username format (only Latin letters, digits, and . _ - are allowed)');
      }
      const usernameExists = db.users.some(u => u.username.toLowerCase() === cleanUsername && u.id !== user.id);
      if (usernameExists) {
        return sendApiError(res, 400, 'ERR_USERNAME_TAKEN', 'This username is already taken by another user');
      }
      pendingNewUsername = cleanUsername;
    }
  }

  if (sessionLifetime !== undefined) {
    if (sessionLifetime && sessionLifetime.trim() !== '') {
      const ms = parseSessionLifetime(sessionLifetime);
      if (ms === null) {
        return sendApiError(res, 400, 'ERR_INVALID_SESSION_LIFETIME', 'Invalid session lifetime format');
      }
      const minMs = 6 * 60 * 60 * 1000;
      if (ms < minMs) {
        return sendApiError(res, 400, 'ERR_MIN_SESSION_LIFETIME', 'Minimum session lifetime is 6h (e.g. 6h, 1d, 1w, 1M)');
      }
    }
  }

  if (password !== undefined && typeof password === 'string' && password.trim() !== '') {
    if (password.trim().length < 4) {
      return sendApiError(res, 400, 'ERR_PASSWORD_TOO_SHORT', 'Password must be at least 4 characters long');
    }
  }

  // Rule: User cannot toggle passwordChangeForbidden on themselves
  if (currentUser.id === user.id && passwordChangeForbidden !== undefined && passwordChangeForbidden !== user.passwordChangeForbidden) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_SELF_PASSWORD_LOCK', 'User cannot toggle password change restriction on themselves');
  }

  // Rule: Admin cannot override/remove password forbidden status set by SuperAdmin
  if (userRole !== 'SUPER_ADMIN' && user.passwordChangeForbidden && user.passwordForbiddenSetBy === 'SUPER_ADMIN' && passwordChangeForbidden === false) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_OVERRIDE_SUPER_ADMIN_LOCK', 'Cannot override password change restriction set by Super Admin');
  }

  // Calculate new groups
  let newGroupIds = user.groupIds || (user.groupId ? [user.groupId] : []);
  if (groupIds !== undefined) {
    newGroupIds = Array.isArray(groupIds) ? groupIds : [];
  } else if (groupId !== undefined) {
    newGroupIds = groupId ? [groupId] : [];
  }

  if (userRole === 'GROUP_MANAGER') {
    const managedGroupIds = getManagedGroupIds(currentUser) || [];
    for (const gid of newGroupIds) {
      const grp = db.groups.find(g => g.id === gid);
      if (!grp || !managedGroupIds.includes(gid) || (ROLE_PRIORITY[grp.role || 'NO_ACCESS'] || 0) > ROLE_PRIORITY['GROUP_MANAGER']) {
        return sendApiError(res, 403, 'ERR_FORBIDDEN_GROUP_OUT_OF_SCOPE', 'Group Manager cannot assign groups outside their scope or with elevated privileges');
      }
    }
  }

  // SuperAdmin group demotion / Root protection rules
  if (isTargetSuperAdmin) {
    const superAdminGroupIds = db.groups
      .filter(g => g.role === 'SUPER_ADMIN' || g.id === 'grp_root')
      .map(g => g.id);
    const existingGroupIds = user.groupIds || (user.groupId ? [user.groupId] : []);
    const existingSuperAdminGroupMemberships = existingGroupIds.filter(gid => superAdminGroupIds.includes(gid));
    const removedSuperAdminGroup = existingSuperAdminGroupMemberships.some(gid => !newGroupIds.includes(gid));

    if (removedSuperAdminGroup) {
      if (isTargetRoot) {
        return sendApiError(res, 403, 'ERR_FORBIDDEN_ROOT_PROTECTED', 'Root SuperAdmin account cannot be removed from Super Admin groups');
      }
      const canDemoteTargetSuperAdmin =
        currentUser.id !== user.id &&
        (currentUser.isRoot === true ||
          (userRole === 'SUPER_ADMIN' && currentUser.canManageSuperAdmins === true && !user.canManageSuperAdmins));
      if (!canDemoteTargetSuperAdmin) {
        // Preserve existing SuperAdmin group membership if caller cannot demote this SuperAdmin
        for (const gid of existingSuperAdminGroupMemberships) {
          if (!newGroupIds.includes(gid)) {
            newGroupIds.push(gid);
          }
        }
      }
    }
  }

  // Rule: User cannot remove themselves from their existing assigned base groups (only higher role can remove)
  if (currentUser.id === user.id && userRole !== 'SUPER_ADMIN') {
    const existingGroupIds = user.groupIds || (user.groupId ? [user.groupId] : []);
    const removedGroup = existingGroupIds.some(existingGid => !newGroupIds.includes(existingGid));
    if (removedGroup) {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_SELF_UNGROUP', 'You cannot remove yourself from assigned groups');
    }
  }

  // Check that resulting role does not exceed current user's role
  const effectiveBaseRoleForTemp =
    !isTargetRoot && groupIds !== undefined && newGroupIds.length === 0
      ? (role && role !== 'SUPER_ADMIN' ? role : 'NO_ACCESS')
      : (role || user.role);
  const tempUser: User = {
    ...user,
    role: effectiveBaseRoleForTemp,
    groupIds: newGroupIds,
    groupId: newGroupIds[0] || null
  };
  const resultingRole = getUserEffectiveRole(tempUser);
  const currentRolePrio = ROLE_PRIORITY[userRole] || 1;
  const resultingRolePrio = ROLE_PRIORITY[resultingRole] || 1;

  if (resultingRolePrio > currentRolePrio) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_HIGHER_ROLE', `Insufficient permissions: cannot assign role ${resultingRole} higher than your role (${userRole})`);
  }

  if (isTargetRoot) {
    if (isBlocked === true) {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_ROOT_PROTECTED', 'Root SuperAdmin account cannot be blocked');
    }
    if (resultingRole !== 'SUPER_ADMIN') {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_ROOT_PROTECTED', 'Root SuperAdmin account cannot be demoted');
    }
  }

  const authHeader = req.headers.authorization;
  const currentToken = authHeader ? authHeader.replace('Bearer ', '') : '';
  if (pendingNewUsername) {
    const oldUsername = user.username;
    user.username = pendingNewUsername;
    if (currentUser.id === user.id) {
      for (const [sessToken, item] of activeSessions.entries()) {
        if (item.user.id === user.id && sessToken !== currentToken) {
          activeSessions.delete(sessToken);
        }
      }
    } else {
      invalidateUserSessions(oldUsername);
    }
  }

  if (name !== undefined) user.name = name;
  user.role = resultingRole;
  user.groupIds = newGroupIds;
  user.groupId = newGroupIds[0] || null;
  if (isTargetRoot) {
    user.isRoot = true;
    user.canManageSuperAdmins = true;
  } else if (currentUser.isRoot === true && canManageSuperAdmins !== undefined) {
    user.canManageSuperAdmins = resultingRole === 'SUPER_ADMIN' ? Boolean(canManageSuperAdmins) : false;
  } else if (resultingRole !== 'SUPER_ADMIN') {
    user.canManageSuperAdmins = false;
  }

  // Sync membership to db.groups
  db.groups.forEach(g => {
    const isMember = newGroupIds.includes(g.id);
    const gUsers = Array.isArray(g.users) ? g.users : (Array.isArray(g.userIds) ? g.userIds : []);
    if (isMember) {
      if (!gUsers.includes(user.id)) gUsers.push(user.id);
    } else {
      const idx = gUsers.indexOf(user.id);
      if (idx !== -1) gUsers.splice(idx, 1);
    }
    g.users = gUsers;
    g.userIds = gUsers;
  });

  if (language !== undefined) {
    user.language = normalizeLanguageInput(language, SUPPORTED_LANGUAGES, user.language || DEFAULT_LANGUAGE);
  }
  if (theme !== undefined) user.theme = theme;
  if (sessionLifetime !== undefined) {
    user.sessionLifetime = sessionLifetime && sessionLifetime.trim() !== '' ? sessionLifetime.trim() : undefined;
  }
  
  if (passwordChangeForbidden !== undefined) {
    user.passwordChangeForbidden = passwordChangeForbidden;
    if (passwordChangeForbidden) {
      if (!user.passwordForbiddenSetBy || userRole === 'SUPER_ADMIN') {
        user.passwordForbiddenSetBy = userRole;
      }
    } else {
      user.passwordForbiddenSetBy = undefined;
    }
  }

  if (isBlocked !== undefined && currentUser.id !== user.id && !isTargetRoot) {
    user.isBlocked = isBlocked;
    if (isBlocked) {
      invalidateUserSessions(user.username);
    }
  }

  if (disableAccountLockout !== undefined) {
    user.disableAccountLockout = !!disableAccountLockout;
    // If disabling lockout, clear any active lockout timestamp
    if (user.disableAccountLockout && user.lockoutUntil) {
      user.lockoutUntil = null;
    }
  }

  if (password !== undefined && password.trim() !== '') {
    user.initialPassword = hashPassword(password.trim());
  }

  saveDb();
  const updatedSanitizedUser = sanitizeUser({ ...user, role: getUserEffectiveRole(user) });
  for (const [, activeSession] of activeSessions.entries()) {
    if (activeSession.user && activeSession.user.id === user.id) {
      activeSession.user = updatedSanitizedUser;
    }
  }
  appendLog('action', 'info', `Updated user: ${user.username}`, currentUser.username);
  res.json(updatedSanitizedUser);
});

app.delete('/api/users/:id', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(currentUser);
  if (!['SUPER_ADMIN', 'ADMIN', 'GROUP_MANAGER'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_USERS_ACCESS', 'Insufficient permissions to delete users');
  }

  const { id } = req.params;
  const user = db.users.find(u => u.id === id);
  if (!user) return sendApiError(res, 404, 'ERR_USER_NOT_FOUND', 'User not found');

  if (user.isRoot === true) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ROOT_PROTECTED', 'Root SuperAdmin account is protected and cannot be deleted');
  }

  if (currentUser.id === user.id) {
    return sendApiError(res, 400, 'ERR_CANNOT_DELETE_SELF', 'Cannot delete your own account');
  }

  const targetEffectiveRole = getUserEffectiveRole(user);
  const isTargetSuperAdmin = user.role === 'SUPER_ADMIN' || targetEffectiveRole === 'SUPER_ADMIN';
  if (userRole !== 'SUPER_ADMIN' && isTargetSuperAdmin) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_DELETE_SUPER_ADMIN', 'Cannot delete Super Admin user');
  }
  if (userRole === 'SUPER_ADMIN' && isTargetSuperAdmin) {
    const canDeleteTargetSuperAdmin =
      currentUser.isRoot === true ||
      (currentUser.canManageSuperAdmins === true && !user.canManageSuperAdmins);
    if (!canDeleteTargetSuperAdmin) {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_DELETE_SUPER_ADMIN', 'Insufficient permissions to delete this Super Admin user');
    }
  }

  if (userRole === 'GROUP_MANAGER') {
    const managedGroupIds = getManagedGroupIds(currentUser) || [];
    const targetGroups = user.groupIds || (user.groupId ? [user.groupId] : []);
    const outsideScope = targetGroups.length === 0
      ? user.createdBy !== currentUser.username
      : targetGroups.some(gid => !managedGroupIds.includes(gid));

    if (
      ['ADMIN', 'SUPER_ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(targetEffectiveRole) ||
      ['ADMIN', 'SUPER_ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(user.role) ||
      user.createdByRole === 'ADMIN' ||
      user.createdByRole === 'SUPER_ADMIN' ||
      outsideScope
    ) {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_DELETE_ADMIN_USER', 'Group Manager cannot delete users created by Admin/SuperAdmin or outside their group scope');
    }
  }

  if (isTargetSuperAdmin) {
    const allSuperAdmins = db.users.filter(u => getUserEffectiveRole(u) === 'SUPER_ADMIN' || u.role === 'SUPER_ADMIN' || u.isRoot === true);
    if (allSuperAdmins.length <= 1) {
      return sendApiError(res, 400, 'ERR_CANNOT_DELETE_LAST_SUPER_ADMIN', 'Cannot delete the last Super Admin user');
    }
  }

  const index = db.users.findIndex(u => u.id === id);
  const removed = db.users.splice(index, 1)[0];
  if (removed) {
    invalidateUserSessions(removed.username);
    db.groups.forEach(g => {
      const gUsers = Array.isArray(g.users) ? g.users : (Array.isArray(g.userIds) ? g.userIds : []);
      const uIdx = gUsers.indexOf(removed.id);
      if (uIdx !== -1) gUsers.splice(uIdx, 1);
      g.users = gUsers;
      g.userIds = gUsers;
    });
  }
  saveDb();
  appendLog('action', 'warn', `Deleted user: ${removed.username}`, currentUser.username);
  res.json({ success: true });
});

// Groups Management (Super Admin ONLY can create/edit/delete groups)
app.get('/api/groups', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const allowedGroups = getAccessibleGroupIds(user);

  const groupsWithUsers = (allowedGroups === null ? db.groups : db.groups.filter(g => allowedGroups.includes(g.id))).map(g => {
    const memberUserIds = db.users
      .filter(u => {
        const gList = u.groupIds || (u.groupId ? [u.groupId] : []);
        return gList.includes(g.id);
      })
      .map(u => u.id);
    return {
      ...g,
      users: memberUserIds,
      userIds: memberUserIds
    };
  });

  res.json(groupsWithUsers);
});

app.post('/api/groups', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return res.status(403).json({ 
      error: 'INSUFFICIENT_PERMISSIONS',
      code: 'INSUFFICIENT_PERMISSIONS',
      message: 'Only Super Admin or Admin can create groups' 
    });
  }

  const { name, parentId, description, role, categoryPermissions, userIds } = req.body;
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ 
      error: 'GROUP_NAME_REQUIRED',
      code: 'GROUP_NAME_REQUIRED',
      message: 'Group name is required' 
    });
  }

  const targetRole = role || 'GROUP_VIEWER';
  if (userRole === 'ADMIN' && targetRole === 'SUPER_ADMIN') {
    return res.status(403).json({ 
      error: 'ADMIN_CANNOT_ASSIGN_SUPER_ADMIN',
      code: 'ADMIN_CANNOT_ASSIGN_SUPER_ADMIN',
      message: 'Admin cannot create a group with Super Admin role' 
    });
  }

  if (targetRole === 'SUPER_ADMIN' && parentId) {
    return res.status(400).json({ 
      error: 'SUPER_ADMIN_GROUP_CANNOT_HAVE_PARENT',
      code: 'SUPER_ADMIN_GROUP_CANNOT_HAVE_PARENT',
      message: 'Super Admin group cannot have a parent group' 
    });
  }

  if (parentId) {
    const parentGroup = db.groups.find(g => g.id === parentId);
    if (!parentGroup) {
      return res.status(400).json({ 
        error: 'PARENT_GROUP_NOT_FOUND',
        code: 'PARENT_GROUP_NOT_FOUND',
        message: 'Parent group not found' 
      });
    }
  }

  const targetUserIds = Array.isArray(userIds) ? userIds : [];
  const newGroup: Group = {
    id: `grp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: name.trim(),
    parentId: parentId || null,
    role: targetRole,
    categoryPermissions: categoryPermissions || {},
    description: description || '',
    createdAt: new Date().toISOString(),
    userIds: targetUserIds,
    users: targetUserIds
  };

  db.groups.push(newGroup);

  // Sync assigned user IDs
  db.users.forEach(u => {
    const gList = u.groupIds || (u.groupId ? [u.groupId] : []);
    if (targetUserIds.includes(u.id)) {
      if (!gList.includes(newGroup.id)) gList.push(newGroup.id);
    } else {
      const idx = gList.indexOf(newGroup.id);
      if (idx !== -1) gList.splice(idx, 1);
    }
    u.groupIds = gList;
    u.groupId = gList[0] || null;
    u.role = getUserEffectiveRole(u);
  });

  saveDb();
  appendLog('action', 'info', `Created group: ${newGroup.name} (role: ${newGroup.role})`, user.username);
  res.status(201).json(newGroup);
});

app.put('/api/groups/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return res.status(403).json({ 
      error: 'INSUFFICIENT_PERMISSIONS',
      code: 'INSUFFICIENT_PERMISSIONS',
      message: 'Only Super Admin or Admin can edit groups' 
    });
  }

  const { id } = req.params;
  const group = db.groups.find(g => g.id === id);
  if (!group) {
    return res.status(404).json({ 
      error: 'GROUP_NOT_FOUND',
      code: 'GROUP_NOT_FOUND',
      message: 'Group not found' 
    });
  }

  if (userRole === 'ADMIN' && group.role === 'SUPER_ADMIN') {
    return res.status(403).json({ 
      error: 'ADMIN_CANNOT_EDIT_SUPER_ADMIN_GROUP',
      code: 'ADMIN_CANNOT_EDIT_SUPER_ADMIN_GROUP',
      message: 'Admin cannot edit Super Admin group' 
    });
  }

  const { name, parentId, description, role, categoryPermissions, userIds } = req.body;

  if (group.role === 'SUPER_ADMIN') {
    if (role !== undefined && role !== 'SUPER_ADMIN') {
      return res.status(400).json({ 
        error: 'CANNOT_CHANGE_SUPER_ADMIN_GROUP_ROLE',
        code: 'CANNOT_CHANGE_SUPER_ADMIN_GROUP_ROLE',
        message: 'Super Admin group role cannot be changed' 
      });
    }
    if (parentId) {
      return res.status(400).json({
        error: 'SUPER_ADMIN_GROUP_CANNOT_HAVE_PARENT',
        code: 'SUPER_ADMIN_GROUP_CANNOT_HAVE_PARENT',
        message: 'Super Admin group cannot have a parent group'
      });
    }
  } else if (role === 'SUPER_ADMIN' && parentId) {
    return res.status(400).json({
      error: 'SUPER_ADMIN_GROUP_CANNOT_HAVE_PARENT',
      code: 'SUPER_ADMIN_GROUP_CANNOT_HAVE_PARENT',
      message: 'Super Admin group cannot have a parent group'
    });
  }

  // Restore category permissions if Super Admin group
  let finalCategoryPermissions = categoryPermissions;
  if (group.role === 'SUPER_ADMIN' && categoryPermissions !== undefined) {
    finalCategoryPermissions = { ...categoryPermissions };
    const existingKeys = Object.keys(group.categoryPermissions || {});
    for (const key of existingKeys) {
      if (!(key in finalCategoryPermissions)) {
        finalCategoryPermissions[key] = (group.categoryPermissions || {})[key];
      }
    }
  }

  // Validate SuperAdmin group membership removals (Root protection + delegated hierarchy)
  let finalUserIds = userIds;
  const isEditingSuperAdminGroup = group.role === 'SUPER_ADMIN' || group.id === 'grp_root';
  if (isEditingSuperAdminGroup && Array.isArray(userIds)) {
    const prevMembers = db.users.filter(u => {
      const uGroups = u.groupIds || (u.groupId ? [u.groupId] : []);
      const inGroupArray = Array.isArray(group.userIds) ? group.userIds.includes(u.id) : false;
      return uGroups.includes(group.id) || inGroupArray;
    });
    for (const prevUser of prevMembers) {
      if (!userIds.includes(prevUser.id)) {
        if (prevUser.isRoot === true) {
          return sendApiError(res, 403, 'ERR_FORBIDDEN_ROOT_PROTECTED', 'Root SuperAdmin account cannot be removed from Super Admin groups');
        }
        const canDemoteMember =
          prevUser.id !== user.id &&
          (user.isRoot === true ||
            (userRole === 'SUPER_ADMIN' && user.canManageSuperAdmins === true && !prevUser.canManageSuperAdmins));
        if (!canDemoteMember) {
          return sendApiError(res, 403, 'ERR_FORBIDDEN_EDIT_SUPER_ADMIN', 'Insufficient permissions to remove this Super Admin from the group');
        }
      }
    }
    finalUserIds = [...userIds];
  }

  if (name !== undefined) {
    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ 
        error: 'GROUP_NAME_REQUIRED',
        code: 'GROUP_NAME_REQUIRED',
        message: 'Group name is required' 
      });
    }
    group.name = name.trim();
  }

  if (parentId !== undefined) {
    if (parentId === group.id) {
      return res.status(400).json({ 
        error: 'CIRCULAR_PARENT_REFERENCE',
        code: 'CIRCULAR_PARENT_REFERENCE',
        message: 'A group cannot be its own parent' 
      });
    }
    if (parentId) {
      const parentGroup = db.groups.find(g => g.id === parentId);
      if (!parentGroup) {
        return res.status(400).json({ 
          error: 'PARENT_GROUP_NOT_FOUND',
          code: 'PARENT_GROUP_NOT_FOUND',
          message: 'Parent group not found' 
        });
      }
      // Check cyclical descendant reference
      let currParent: Group | undefined = parentGroup;
      while (currParent && currParent.parentId) {
        if (currParent.parentId === group.id) {
          return res.status(400).json({ 
            error: 'CIRCULAR_PARENT_REFERENCE',
            code: 'CIRCULAR_PARENT_REFERENCE',
            message: 'A group cannot be a parent of its own descendants' 
          });
        }
        currParent = db.groups.find(g => g.id === currParent!.parentId);
      }
    }
    group.parentId = parentId || null;
  }

  if (description !== undefined) group.description = description || '';
  if (role !== undefined) {
    if (userRole === 'ADMIN' && role === 'SUPER_ADMIN') {
      return res.status(403).json({ 
        error: 'ADMIN_CANNOT_ASSIGN_SUPER_ADMIN',
        code: 'ADMIN_CANNOT_ASSIGN_SUPER_ADMIN',
        message: 'Admin cannot assign Super Admin role' 
      });
    }
    group.role = role;
  }
  if (finalCategoryPermissions !== undefined) group.categoryPermissions = finalCategoryPermissions;

  if (Array.isArray(finalUserIds)) {
    group.userIds = finalUserIds;
    group.users = finalUserIds;
    db.users.forEach(u => {
      const gList = u.groupIds || (u.groupId ? [u.groupId] : []);
      const wasMember = gList.includes(group.id);
      if (finalUserIds.includes(u.id)) {
        if (!wasMember) gList.push(group.id);
      } else {
        const idx = gList.indexOf(group.id);
        if (idx !== -1) gList.splice(idx, 1);
      }
      u.groupIds = gList;
      u.groupId = gList[0] || null;
      // Clear cached SUPER_ADMIN role before recalculating if removed from a SuperAdmin group
      if (isEditingSuperAdminGroup && wasMember && !finalUserIds.includes(u.id) && !u.isRoot) {
        u.role = 'NO_ACCESS';
      }
    });
  }

  // Synchronize effective roles across all users and refresh active sessions
  db.users.forEach(u => {
    u.role = getUserEffectiveRole(u);
    if (u.role !== 'SUPER_ADMIN' && !u.isRoot) {
      u.canManageSuperAdmins = false;
    }
    const sanitized = sanitizeUser({ ...u, role: u.role });
    for (const [, sess] of activeSessions.entries()) {
      if (sess.user && sess.user.id === u.id) {
        sess.user = sanitized;
      }
    }
  });

  saveDb();
  appendLog('action', 'info', `Updated group: ${group.name}`, user.username);
  res.json(group);
});

app.delete('/api/groups/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return res.status(403).json({ 
      error: 'INSUFFICIENT_PERMISSIONS',
      code: 'INSUFFICIENT_PERMISSIONS',
      message: 'Only Super Admin or Admin can delete groups' 
    });
  }

  const { id } = req.params;
  const index = db.groups.findIndex(g => g.id === id);
  if (index === -1) {
    return res.status(404).json({ 
      error: 'GROUP_NOT_FOUND',
      code: 'GROUP_NOT_FOUND',
      message: 'Group not found' 
    });
  }

  const group = db.groups[index];
  if (userRole !== 'SUPER_ADMIN' && group.role === 'SUPER_ADMIN') {
    return res.status(403).json({
      error: 'ADMIN_CANNOT_DELETE_SUPER_ADMIN_GROUP',
      code: 'ADMIN_CANNOT_DELETE_SUPER_ADMIN_GROUP',
      message: 'Admin cannot delete Super Admin group'
    });
  }
  if (group.role === 'SUPER_ADMIN') {
    const otherSuperAdminGroups = db.groups.filter((g, idx) => g.role === 'SUPER_ADMIN' && idx !== index);
    if (otherSuperAdminGroups.length === 0) {
      return res.status(400).json({ 
        error: 'LAST_SUPER_ADMIN_GROUP',
        code: 'LAST_SUPER_ADMIN_GROUP',
        message: 'Cannot delete the last Super Admin group' 
      });
    }

    // Protect the group of the last/only Super Admin user
    const superAdminUsers = db.users.filter(u => getUserEffectiveRole(u) === 'SUPER_ADMIN');
    if (superAdminUsers.length === 1) {
      const lastSuperAdmin = superAdminUsers[0];
      const lastSuperAdminGroupIds = lastSuperAdmin.groupIds || (lastSuperAdmin.groupId ? [lastSuperAdmin.groupId] : []);
      if (lastSuperAdminGroupIds.includes(id)) {
        const hasOtherSuperAdminGroup = otherSuperAdminGroups.some(g => lastSuperAdminGroupIds.includes(g.id));
        if (!hasOtherSuperAdminGroup) {
          return res.status(400).json({
            error: 'CANNOT_DELETE_LAST_SUPER_ADMIN_GROUP_WITH_MEMBER',
            code: 'CANNOT_DELETE_LAST_SUPER_ADMIN_GROUP_WITH_MEMBER',
            message: `Cannot delete this group because it contains the last Super Admin (${lastSuperAdmin.name || lastSuperAdmin.username}). Move the user to another Super Admin group first.`
          });
        }
      }
    }
  }

  const removed = db.groups.splice(index, 1)[0];

  // Re-parent orphan children of this group to this group's parent
  db.groups.forEach(g => {
    if (g.parentId === id) {
      g.parentId = removed.parentId || null;
    }
  });

  // Remove group ID from users' groupIds and update roles
  db.users.forEach(u => {
    if (u.groupIds) {
      u.groupIds = u.groupIds.filter(gId => gId !== id);
    }
    if (u.groupId === id) {
      u.groupId = u.groupIds?.[0] || null;
    }
    u.role = getUserEffectiveRole(u);
  });

  saveDb();
  appendLog('action', 'warn', `Deleted group: ${removed.name}`, user.username);
  res.json({ success: true, code: 'GROUP_DELETED_SUCCESS', message: 'Group deleted successfully' });
});

// Map Categories Management (Super Admin & Admin can create/edit/delete categories)
app.get('/api/map-categories', authenticateUser, (req, res) => {
  res.json(db.mapCategories || []);
});

app.post('/api/map-categories', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can create categories');
  }

  const { name, parentId, description, assignedGroupPermissions } = req.body;
  if (!name || !name.trim()) {
    return sendApiError(res, 400, 'ERR_CATEGORY_NAME_REQUIRED', 'Category name is required');
  }

  const targetParentId = parentId || null;
  const existingSiblings = (db.mapCategories || []).filter(
    c => (c.parentId || null) === targetParentId
  );
  const orderedSiblings = existingSiblings.filter(
    c => typeof c.order === 'number' && Number.isFinite(c.order)
  );
  const nextOrder = orderedSiblings.length > 0
    ? Math.max(...orderedSiblings.map(c => c.order as number)) + 1
    : undefined;

  const newCategory: MapCategory = {
    id: `cat_${Date.now()}`,
    name: name.trim(),
    parentId: targetParentId,
    description: description || '',
    ...(nextOrder !== undefined ? { order: nextOrder } : {}),
    createdAt: new Date().toISOString()
  };

  if (!db.mapCategories) db.mapCategories = [];
  db.mapCategories.push(newCategory);

  const callerPrio = ROLE_PRIORITY[userRole] || 1;
  const assignedIds: string[] = Array.isArray(req.body.assignedGroupIds)
    ? req.body.assignedGroupIds
    : Array.isArray(assignedGroupPermissions)
    ? assignedGroupPermissions.filter((p: any) => p.access !== 'NO_ACCESS').map((p: any) => p.groupId)
    : [];

  // Super Admin groups ALWAYS automatically receive RW access to all categories
  db.groups.forEach(grp => {
    if (grp.role === 'SUPER_ADMIN') {
      if (!grp.categoryPermissions) grp.categoryPermissions = {};
      grp.categoryPermissions[newCategory.id] = 'RW';
      return;
    }

    const grpPrio = ROLE_PRIORITY[grp.role] || 1;
    // Admins / Super Admins can assign categories to groups at or below their priority level
    if (grpPrio <= callerPrio) {
      if (!grp.categoryPermissions) grp.categoryPermissions = {};
      if (assignedIds.includes(grp.id)) {
        grp.categoryPermissions[newCategory.id] = (grp.role === 'MAPS_OPERATOR' || grp.role === 'GROUP_VIEWER') ? 'RO' : 'RW';
      } else {
        delete grp.categoryPermissions[newCategory.id];
      }
    }
  });

  saveDb();
  appendLog('action', 'info', `Created map category: ${newCategory.name}`, user.username);
  res.json(newCategory);
});

app.put('/api/map-categories/reorder', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can reorder categories');
  }

  const { orderedIds } = req.body;
  if (
    !Array.isArray(orderedIds) ||
    orderedIds.length === 0 ||
    !orderedIds.every((id: unknown) => typeof id === 'string' && id.trim().length > 0)
  ) {
    return sendApiError(res, 400, 'ERR_INVALID_CATEGORY_ORDER', 'orderedIds must be a non-empty array of category IDs');
  }

  const categories = db.mapCategories || [];
  const seen = new Set<string>();
  let updatedCount = 0;
  let orderIdx = 0;

  for (const rawId of orderedIds) {
    const catId = rawId.trim();
    if (seen.has(catId)) continue;
    seen.add(catId);
    const target = categories.find(c => c.id === catId);
    if (target) {
      target.order = orderIdx;
      orderIdx += 1;
      updatedCount += 1;
    }
  }

  if (updatedCount === 0) {
    return sendApiError(res, 400, 'ERR_INVALID_CATEGORY_ORDER', 'No matching categories found for reordering');
  }

  saveDb();
  appendLog('action', 'info', `Reordered map categories (${updatedCount})`, user.username);
  res.json(categories);
});

app.put('/api/map-categories/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can edit categories');
  }

  const { id } = req.params;
  const cat = db.mapCategories?.find(c => c.id === id);
  if (!cat) return sendApiError(res, 404, 'ERR_CATEGORY_NOT_FOUND', 'Category not found');

  const { name, parentId, description, assignedGroupPermissions, assignedGroupIds } = req.body;
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    return sendApiError(res, 400, 'ERR_CATEGORY_NAME_REQUIRED', 'Category name is required');
  }
  if (parentId !== undefined && parentId !== null && parentId !== '') {
    if (parentId === cat.id) {
      return sendApiError(res, 400, 'ERR_CATEGORY_SELF_PARENT', 'A category cannot be its own parent');
    }
    const visited = new Set<string>([cat.id]);
    let currParent = db.mapCategories?.find(c => c.id === parentId);
    if (!currParent) {
      return sendApiError(res, 400, 'ERR_PARENT_CATEGORY_NOT_FOUND', 'Parent category not found');
    }
    while (currParent && currParent.parentId) {
      if (visited.has(currParent.parentId)) {
        return sendApiError(res, 400, 'ERR_CATEGORY_CIRCULAR_PARENT', 'Circular reference detected in category hierarchy');
      }
      visited.add(currParent.parentId);
      currParent = db.mapCategories?.find(c => c.id === currParent!.parentId);
    }
  }
  const prevParentId = cat.parentId || null;
  if (name !== undefined) cat.name = name.trim();
  if (parentId !== undefined) cat.parentId = parentId || null;
  if (description !== undefined) cat.description = description;

  if (parentId !== undefined && (cat.parentId || null) !== prevParentId) {
    const destSiblings = (db.mapCategories || []).filter(
      c => c.id !== cat.id && (c.parentId || null) === (cat.parentId || null)
    );
    const orderedDestSiblings = destSiblings.filter(
      c => typeof c.order === 'number' && Number.isFinite(c.order)
    );
    if (orderedDestSiblings.length > 0) {
      cat.order = Math.max(...orderedDestSiblings.map(c => c.order as number)) + 1;
    } else {
      delete cat.order;
    }
  }

  const callerPrio = ROLE_PRIORITY[userRole] || 1;
  const assignedIds: string[] | null = Array.isArray(assignedGroupIds)
    ? assignedGroupIds
    : Array.isArray(assignedGroupPermissions)
    ? assignedGroupPermissions.filter((p: any) => p.access !== 'NO_ACCESS').map((p: any) => p.groupId)
    : null;

  // Super Admin groups ALWAYS keep RW access
  db.groups.forEach(grp => {
    if (grp.role === 'SUPER_ADMIN') {
      if (!grp.categoryPermissions) grp.categoryPermissions = {};
      grp.categoryPermissions[cat.id] = 'RW';
    }
  });

  if (assignedIds !== null) {
    db.groups.forEach(grp => {
      if (grp.role === 'SUPER_ADMIN') return;
      const grpPrio = ROLE_PRIORITY[grp.role] || 1;
      // Admins / Super Admins can assign categories to groups at or below their priority level
      if (grpPrio <= callerPrio) {
        if (!grp.categoryPermissions) grp.categoryPermissions = {};
        if (assignedIds.includes(grp.id)) {
          grp.categoryPermissions[cat.id] = (grp.role === 'MAPS_OPERATOR' || grp.role === 'GROUP_VIEWER') ? 'RO' : 'RW';
        } else {
          delete grp.categoryPermissions[cat.id];
        }
      }
    });
  }

  saveDb();
  appendLog('action', 'info', `Updated map category: ${cat.name}`, user.username);
  res.json(cat);
});

app.delete('/api/map-categories/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const userRole = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(userRole)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can delete categories');
  }

  const { id } = req.params;
  const idx = db.mapCategories?.findIndex(c => c.id === id) ?? -1;
  if (idx === -1) return sendApiError(res, 404, 'ERR_CATEGORY_NOT_FOUND', 'Category not found');

  const removed = db.mapCategories!.splice(idx, 1)[0];

  const fallbackCatId = db.mapCategories![0]?.id || 'cat_default';
  db.maps.forEach(m => {
    if (m.categoryId === id) {
      m.categoryId = fallbackCatId;
    }
  });

  saveDb();
  appendLog('action', 'warn', `Deleted map category: ${removed.name}`, user.username);
  res.json({ success: true });
});

// OpenStreetMap Tile Proxy to bypass CORS / iframe sandbox limitations and guarantee 100% reliable stitching
app.get('/api/tile-proxy', authenticateUser, async (req, res) => {
  const { z, x, y } = req.query;
  if (!z || !x || !y) {
    return res.status(400).send('Missing tile coordinates');
  }

  const strZ = String(z).trim();
  const strX = String(x).trim();
  const strY = String(y).trim();
  if (!/^\d+$/.test(strZ) || !/^\d+$/.test(strX) || !/^\d+$/.test(strY)) {
    return res.status(400).send('Invalid tile coordinates');
  }

  try {
    const tileUrl = `https://tile.openstreetmap.org/${strZ}/${strX}/${strY}.png`;
    const response = await fetch(tileUrl, {
      headers: {
        'User-Agent': 'TopologyMaps/1.0'
      }
    });
    if (!response.ok) {
      return res.status(response.status).send('Failed to fetch tile');
    }
    const buffer = await response.arrayBuffer();
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400'); // Cache for 1 day
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).send('Proxy error');
  }
});

// Network Maps
app.get('/api/maps', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);

  const sanitizeMap = (m: NetworkMap): NetworkMap => normalizeMapSchema(m);

  // Super Admin, Admin, Maps Admin, Maps Operator see all maps
  if (['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(role)) {
    return res.json(db.maps.map(sanitizeMap));
  }

  // Group Manager and Group Viewer see maps of categories where they have access
  const filtered = db.maps.filter(m => {
    const access = getMapCategoryAccess(user, m);
    return access === 'RW' || access === 'RO';
  }).map(sanitizeMap);
  res.json(filtered);
});

app.get('/api/maps/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  const { id } = req.params;
  const map = db.maps.find(m => m.id === id);
  if (!map) {
    return sendApiError(res, 404, 'ERR_MAP_NOT_FOUND', 'Map not found');
  }

  if (!['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN', 'MAPS_OPERATOR'].includes(role)) {
    const access = getMapCategoryAccess(user, map);
    if (access !== 'RW' && access !== 'RO') {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_MAP_READ', 'Access denied to this map');
    }
  }

  res.json(normalizeMapSchema(map));
});

app.post('/api/maps', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);

  if (!['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN', 'GROUP_MANAGER'].includes(role)) {
    return sendApiError(res, 403, 'ERR_MAP_CREATE_FORBIDDEN', 'Insufficient permissions to create maps');
  }

  const { name, categoryId, bgType, bgColor, bgImageUrl } = req.body;
  if (typeof name !== 'string' || !name.trim()) {
    return sendApiError(res, 400, 'ERR_MAP_NAME_REQUIRED', 'Map name is required');
  }
  const targetCatId = categoryId || 'uncategorized';

  if (!['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(role)) {
    if (!categoryId || targetCatId === 'uncategorized' || getEffectiveCategoryAccess(user, targetCatId) !== 'RW') {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_MAP_WRITE', 'Write access (RW) to the target category is required to create a map');
    }
  }

  const newMap: NetworkMap = {
    id: `map_${Date.now()}`,
    name: name.trim(),
    categoryId: targetCatId,
    createdBy: user.id,
    bgType: bgType || 'color',
    bgColor: bgColor || '#18181b',
    bgImageUrl,
    nodes: [],
    links: [],
    notes: [],
    zones: [],
    revision: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  db.maps.push(newMap);
  saveDb();
  appendLog('action', 'info', `Created map: ${newMap.name}`, user.username);
  res.json(newMap);
});

app.post('/api/maps/import', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);

  // Check if user is Admin, Super Admin, or Maps Admin
  if (!['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(role)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_MAP_WRITE', 'Only Super Admin, Admin, or Maps Admin can import maps');
  }

  const mapData = req.body;
  if (!mapData || typeof mapData !== 'object') {
    return sendApiError(res, 400, 'ERR_INVALID_MAP_FORMAT', 'Invalid map file format');
  }

  const rawCandidateId = typeof mapData.id === 'string' ? mapData.id.replace(/[^a-zA-Z0-9_-]/g, '') : '';
  let mapId = rawCandidateId || `map_${Date.now()}`;
  if (db.maps.some(m => m.id === mapId)) {
    mapId = `map_${Date.now()}`;
  }

  const name = mapData.name || 'Imported Map';
  const targetCatId = mapData.categoryId || 'uncategorized';

  // Verify category exists, otherwise use uncategorized
  const categories = db.mapCategories || [];
  const catExists = categories.some(c => c.id === targetCatId);
  const finalCatId = catExists ? targetCatId : 'uncategorized';

  const importedMap: NetworkMap = normalizeMapSchema(mapData, {
    id: mapId,
    name,
    categoryId: finalCatId,
    createdBy: user.id,
    slug: slugify(name),
    fileName: `${slugify(name)}.json`,
    createdAt: mapData.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  db.maps.push(importedMap);
  saveDb();
  appendLog('action', 'info', `Imported map: ${importedMap.name}`, user.username);
  res.json(importedMap);
});

// Helper for OCR error diagnosis
interface OcrDiagnosis {
  reason: string;
  missingType: 'module' | 'engine' | 'permission' | 'memory' | 'other';
  recommendation: string;
}

function diagnoseOcrError(error: any, stderr: string, stdout: string): OcrDiagnosis {
  const combined = `${stderr || ''}\n${stdout || ''}\n${error?.message || ''}`.trim();

  // 1. Python executable missing
  if (/python\d?:\s*not found|ENOENT.*python/i.test(combined)) {
    return {
      reason: 'Python 3 interpreter not found in the system or Docker container',
      missingType: 'engine',
      recommendation: 'Install Python in the container: apk add --no-cache python3'
    };
  }

  // 2. Missing Python module
  const modMatch = combined.match(/No module named ['"]([^'"]+)['"]/i) || combined.match(/MISSING_MODULES?:\s*([^\r\n]+)/i);
  if (modMatch) {
    const mod = modMatch[1].trim();
    let rec = `Install missing module: pip install ${mod}`;
    if (mod.includes('cv2') || mod.includes('OpenCV')) {
      rec = 'Install OpenCV in the container: apk add --no-cache py3-opencv py3-numpy';
    } else if (mod.includes('numpy')) {
      rec = 'Install NumPy: apk add --no-cache py3-numpy';
    } else if (mod.includes('pytesseract') || mod.includes('PIL') || mod.includes('Pillow')) {
      rec = 'Install Pillow and pytesseract: apk add --no-cache py3-pillow py3-pip && pip install pytesseract';
    }
    return {
      reason: `Missing Python module: "${mod}"`,
      missingType: 'module',
      recommendation: rec
    };
  }

  // 3. Tesseract missing
  if (/tesseract is not installed|TesseractNotFoundError|tesseract: not found|NO_OCR_ENGINE/i.test(combined)) {
    return {
      reason: 'Tesseract OCR engine not found (tesseract binary missing from PATH)',
      missingType: 'engine',
      recommendation: 'Install Tesseract: apk add --no-cache tesseract-ocr tesseract-ocr-data-eng tesseract-ocr-data-rus tesseract-ocr-data-ukr'
    };
  }

  // 4. Missing language data
  if (/Error opening data file.*tessdata|Failed loading language/i.test(combined)) {
    return {
      reason: 'Missing Tesseract OCR language models (eng, rus, or ukr traineddata)',
      missingType: 'engine',
      recommendation: 'Install language packages: apk add --no-cache tesseract-ocr-data-eng tesseract-ocr-data-rus tesseract-ocr-data-ukr'
    };
  }

  // 5. Permission / Access denied
  if (/Permission denied|EACCES|Errno 13/i.test(combined)) {
    return {
      reason: 'File or execution permission error (Permission denied)',
      missingType: 'permission',
      recommendation: 'Verify user/process permissions inside the Docker container or VM'
    };
  }

  // 6. Out of memory / killed
  if (/Killed|SIGKILL|MemoryError|out of memory/i.test(combined)) {
    return {
      reason: 'OCR process terminated by OS due to out-of-memory (OOM Killed)',
      missingType: 'memory',
      recommendation: 'Increase container RAM limit in compose.yaml (e.g. memory: 2048M)'
    };
  }

  // 7. SVG conversion
  if (/Cannot rasterize SVG|rsvg-convert/i.test(combined)) {
    return {
      reason: 'Failed to rasterize SVG: rsvg-convert (librsvg) utility is missing',
      missingType: 'module',
      recommendation: 'Install librsvg: apk add --no-cache librsvg'
    };
  }

  // 8. General fallback
  const lines = combined.split('\n').map(l => l.trim()).filter(Boolean);
  const lastLine = lines.slice(-2).join(' ') || error?.message || 'Unknown OCR execution error';
  return {
    reason: `OCR execution error: ${lastLine.slice(0, 160)}`,
    missingType: 'other',
    recommendation: 'Check server logs or restart the container'
  };
}

// The Dude Map OCR Backend Recognition Endpoint (POST /api/dude/recognize & POST /api/v1/maps/import-dude-image)
const handleDudeRecognizeEndpoint = async (req: express.Request, res: express.Response) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN', 'GROUP_MANAGER'].includes(role)) {
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch {}
    }
    return res.status(403).json({ error: 'Permission denied' });
  }

  let tempFilePath: string | null = null;
  let shouldUnlinkTemp = false;

  try {
    if (req.file) {
      tempFilePath = req.file.path;
      shouldUnlinkTemp = true;
      const uploadedBuf = fs.readFileSync(tempFilePath);
      const magicCheck = validateImageMagicBytes(uploadedBuf, path.extname(req.file.originalname));
      if (!magicCheck.valid) {
        try { fs.unlinkSync(tempFilePath); } catch {}
        return res.status(400).json({
          error: magicCheck.reason || 'Invalid uploaded image file',
          reason: magicCheck.reason || 'Invalid uploaded file format'
        });
      }
    } else if (req.body?.base64Data) {
      if (typeof req.body.base64Data !== 'string') {
        return res.status(400).json({ error: 'Invalid base64Data' });
      }
      const cleanBase64 = req.body.base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.length > 15 * 1024 * 1024) {
        return res.status(400).json({ error: 'Image size exceeds 15 MB limit' });
      }
      const magicCheck = validateImageMagicBytes(buffer);
      if (!magicCheck.valid) {
        return res.status(400).json({
          error: magicCheck.reason || 'Invalid image payload',
          reason: magicCheck.reason || 'Invalid image format'
        });
      }
      const tempFilename = `dude_recognize_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.png`;
      tempFilePath = path.join(UPLOADS_DIR, tempFilename);
      fs.writeFileSync(tempFilePath, buffer);
      shouldUnlinkTemp = true;
    } else if (req.body?.imageUrl && typeof req.body.imageUrl === 'string') {
      const sanitizedFilename = path.basename(req.body.imageUrl.trim());
      const resolvedPath = path.resolve(UPLOADS_DIR, sanitizedFilename);
      const uploadsDirResolved = path.resolve(UPLOADS_DIR);
      if (resolvedPath.startsWith(uploadsDirResolved + path.sep) && fs.existsSync(resolvedPath)) {
        tempFilePath = resolvedPath;
      }
    }

    if (!tempFilePath || !fs.existsSync(tempFilePath)) {
      return res.status(400).json({
        error: 'Image file or base64Data is required',
        reason: 'Image file missing or not provided in request'
      });
    }

    const scriptPath = path.join(process.cwd(), 'services', 'dude_ocr_service.py');
    if (!fs.existsSync(scriptPath)) {
      return res.status(500).json({
        error: 'Failed to process Dude map image via OCR service',
        reason: `Recognition script file not found: ${scriptPath}`,
        recommendation: 'Verify services/dude_ocr_service.py exists in the repository'
      });
    }

    const pythonCmd = process.platform === 'win32'
      ? 'python'
      : (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : (fs.existsSync('/usr/local/bin/python3') ? '/usr/local/bin/python3' : 'python3'));

    execFile(pythonCmd, [scriptPath, tempFilePath], { maxBuffer: 50 * 1024 * 1024, timeout: 120000 }, (error, stdout, stderr) => {
      if (shouldUnlinkTemp && tempFilePath && fs.existsSync(tempFilePath)) {
        try { fs.unlinkSync(tempFilePath); } catch {}
      }

      if (error) {
        const diag = diagnoseOcrError(error, stderr, stdout);
        console.error('Error executing dude_ocr_service.py:', error, stderr, 'Diagnosis:', diag);
        return res.status(500).json({
          error: 'Failed to process Dude map image via OCR service',
          reason: diag.reason,
          recommendation: diag.recommendation,
          missingType: diag.missingType,
          details: stderr || stdout || error.message
        });
      }

      try {
        const jsonStartIndex = stdout.indexOf('{');
        if (jsonStartIndex === -1) {
          const diag = diagnoseOcrError(new Error('No JSON output'), stderr, stdout);
          return res.status(500).json({
            error: 'Failed to process Dude map image via OCR service',
            reason: diag.reason || 'OCR script did not return a JSON result',
            recommendation: diag.recommendation,
            missingType: diag.missingType,
            details: stderr || stdout
          });
        }
        const jsonStr = stdout.substring(jsonStartIndex);
        const parsed = JSON.parse(jsonStr);
        return res.json(parsed);
      } catch (parseErr: any) {
        console.error('Failed to parse Python OCR service JSON output:', parseErr, stdout);
        return res.status(500).json({
          error: 'Invalid JSON response from OCR service',
          reason: 'Failed to parse JSON output from OCR script',
          details: parseErr.message,
          stdout
        });
      }
    });
  } catch (err: any) {
    if (shouldUnlinkTemp && tempFilePath && fs.existsSync(tempFilePath)) {
      try { fs.unlinkSync(tempFilePath); } catch {}
    }
    console.error('Unexpected error in handleDudeRecognizeEndpoint:', err);
    res.status(500).json({
      error: err.message || 'Internal server error',
      reason: err.message,
      details: err.stack
    });
  }
};

app.get('/api/dude/ocr-status', authenticateUser, async (req, res) => {
  const pythonCmd = process.platform === 'win32' ? 'python' : (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
  const testScript = 'import sys; res = {};\n' +
    'for m in ["numpy", "cv2", "pytesseract", "PIL", "requests"]:\n' +
    '  try:\n' +
    '    __import__(m)\n' +
    '    res[m] = True\n' +
    '  except Exception as e:\n' +
    '    res[m] = str(e)\n' +
    'import json; print(json.dumps(res))';

  execFile(pythonCmd, ['-c', testScript], { shell: false, timeout: 15000 }, (pyErr, pyStdout, pyStderr) => {
    let modules: Record<string, any> = {};
    try {
      modules = JSON.parse(pyStdout || '{}');
    } catch {}

    execFile('tesseract', ['--version'], { shell: false, timeout: 10000 }, (tessErr, tessStdout) => {
      const tesseractAvailable = !tessErr && Boolean(tessStdout);
      const issues: string[] = [];

      if (pyErr) issues.push('Python 3 not found or failed to launch: ' + pyStderr);
      if (modules['cv2'] !== true) issues.push('Missing OpenCV (cv2) module. Install: apk add --no-cache py3-opencv py3-numpy');
      if (modules['numpy'] !== true) issues.push('Missing NumPy module. Install: apk add --no-cache py3-numpy');
      if (modules['pytesseract'] !== true) issues.push('Missing pytesseract module. Install: pip install pytesseract');
      if (!tesseractAvailable) issues.push('tesseract-ocr not found. Install: apk add --no-cache tesseract-ocr tesseract-ocr-data-eng tesseract-ocr-data-rus tesseract-ocr-data-ukr');

      return res.json({
        ready: issues.length === 0,
        pythonCmd,
        modules,
        tesseract: {
          available: tesseractAvailable,
          version: tesseractAvailable ? tessStdout.split('\n')[0].trim() : null
        },
        issues
      });
    });
  });
});

app.post('/api/dude/recognize', authenticateUser, upload.single('image'), handleDudeRecognizeEndpoint);
app.post('/api/v1/maps/import-dude-image', authenticateUser, upload.single('image'), handleDudeRecognizeEndpoint);
app.post('/api/maps/import-dude-image', authenticateUser, upload.single('image'), handleDudeRecognizeEndpoint);

// Background static converter
app.post('/api/maps/:id/background', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const rawId = req.params.id;
  const id = (rawId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) {
    return sendApiError(res, 400, 'ERR_INVALID_MAP_ID', 'Invalid map ID');
  }

  const map = db.maps.find(m => m.id === id);
  const role = getUserEffectiveRole(user);
  if (map) {
    const access = getMapCategoryAccess(user, map);
    if (access !== 'RW') {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_MAP_WRITE', 'Write access (RW) is required to update map background');
    }
  } else if (!['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(role)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_MAP_WRITE', 'Write access (RW) is required to upload map background');
  }

  const { base64Data, bgRepeat } = req.body;
  if (!base64Data) {
    return sendApiError(res, 400, 'ERR_BASE64_REQUIRED', 'Base64 data is required');
  }

  try {
    const cleanBase64 = String(base64Data).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length > 15 * 1024 * 1024) {
      return sendApiError(res, 413, 'ERR_PAYLOAD_TOO_LARGE', 'Background snapshot exceeds 15 MB limit');
    }
    const magicCheck = validateImageMagicBytes(buffer, '.png');
    if (!magicCheck.valid) {
      return sendApiError(res, 400, 'ERR_INVALID_IMAGE_FORMAT', magicCheck.reason || 'Invalid image format');
    }

    const filename = `map_bg_${id}_${Date.now()}.png`;
    const filepath = path.join(UPLOADS_DIR, filename);

    // Clean old files for this map to preserve disk storage
    if (fs.existsSync(UPLOADS_DIR)) {
      const files = fs.readdirSync(UPLOADS_DIR);
      for (const f of files) {
        if (f.startsWith(`map_bg_${id}_`)) {
          try {
            fs.unlinkSync(path.join(UPLOADS_DIR, f));
          } catch (e) {
            console.error('Failed to remove old map bg file:', e);
          }
        }
      }
    }

    fs.writeFileSync(filepath, buffer);
    const bgUrl = `/uploads/${filename}`;
    if (map && bgRepeat !== undefined) {
      map.bgRepeat = bgRepeat === null ? undefined : normalizeBgRepeat(bgRepeat);
      map.revision = (typeof map.revision === 'number' && map.revision >= 1 ? map.revision : 1) + 1;
      map.updatedAt = new Date().toISOString();
      saveDb();
    }
    res.json({ url: bgUrl, ...(map?.bgRepeat ? { bgRepeat: map.bgRepeat } : {}) });
  } catch (err: any) {
    console.error('Error saving background file:', err);
    res.status(500).json({ error: 'Failed to convert background snapshot' });
  }
});

app.put('/api/maps/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const { id } = req.params;
  const map = db.maps.find(m => m.id === id);
  if (!map) return sendApiError(res, 404, 'ERR_MAP_NOT_FOUND', 'Map not found');

  const access = getMapCategoryAccess(user, map);
  if (access !== 'RW') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_MAP_WRITE', 'Write access (RW) is required to save this map');
  }

  map.revision = typeof map.revision === 'number' && Number.isInteger(map.revision) && map.revision >= 1 ? map.revision : 1;

  const { 
    name, categoryId, bgType, bgColor, bgImageUrl, bgAspectRatio, bgCropScale, bgCropPosition, 
    bgEnableCropAndZoom, bgImageWidth, bgImageHeight, bgMarginLeft, bgMarginRight, bgMarginTop, bgMarginBottom,
    bgMarginColorType, bgMarginColor, bgImageScale, bgOpacity, bgDimming, bgForceLightElements, bgRepeat,
    leafletCenter, leafletZoom, leafletUseRadius, leafletRadiusH, leafletUnitH, leafletRadiusV, leafletUnitV,
    nodes, links, notes, zones, baseRevision
  } = req.body;

  if (baseRevision !== undefined && baseRevision !== null && Number(baseRevision) !== map.revision) {
    return res.status(409).json({
      error: 'Map was modified by another user',
      code: 'ERR_MAP_REVISION_CONFLICT',
      latestMap: normalizeMapSchema(map),
    });
  }

  if (categoryId !== undefined && categoryId !== map.categoryId && !['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN'].includes(getUserEffectiveRole(user))) {
    const targetAccess = categoryId && categoryId !== 'uncategorized' ? getEffectiveCategoryAccess(user, categoryId) : 'NO_ACCESS';
    if (targetAccess !== 'RW') {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_MAP_WRITE', 'Write access (RW) to the target category is required to move this map');
    }
  }

  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    return sendApiError(res, 400, 'ERR_MAP_NAME_REQUIRED', 'Map name is required');
  }

  if (name !== undefined) map.name = name.trim();
  if (categoryId !== undefined) map.categoryId = categoryId;
  if (bgType !== undefined) map.bgType = bgType;
  if (bgColor !== undefined) map.bgColor = bgColor;
  if (bgImageUrl !== undefined) map.bgImageUrl = bgImageUrl;
  if (bgAspectRatio !== undefined) map.bgAspectRatio = bgAspectRatio;
  if (bgCropScale !== undefined) map.bgCropScale = bgCropScale;
  if (bgCropPosition !== undefined) map.bgCropPosition = bgCropPosition;
  if (bgEnableCropAndZoom !== undefined) map.bgEnableCropAndZoom = bgEnableCropAndZoom;
  if (bgImageWidth !== undefined) map.bgImageWidth = bgImageWidth;
  if (bgImageHeight !== undefined) map.bgImageHeight = bgImageHeight;
  if (bgMarginLeft !== undefined) map.bgMarginLeft = bgMarginLeft;
  if (bgMarginRight !== undefined) map.bgMarginRight = bgMarginRight;
  if (bgMarginTop !== undefined) map.bgMarginTop = bgMarginTop;
  if (bgMarginBottom !== undefined) map.bgMarginBottom = bgMarginBottom;
  if (bgMarginColorType !== undefined) map.bgMarginColorType = bgMarginColorType;
  if (bgMarginColor !== undefined) map.bgMarginColor = bgMarginColor;
  if (bgImageScale !== undefined) map.bgImageScale = Number(bgImageScale);
  if (bgOpacity !== undefined) map.bgOpacity = Number(bgOpacity);
  if (bgDimming !== undefined) map.bgDimming = Number(bgDimming);
  if (bgForceLightElements !== undefined) map.bgForceLightElements = Boolean(bgForceLightElements);
  if (bgRepeat !== undefined) map.bgRepeat = bgRepeat === null ? undefined : normalizeBgRepeat(bgRepeat);
  if (leafletCenter !== undefined) map.leafletCenter = leafletCenter;
  if (leafletZoom !== undefined) map.leafletZoom = leafletZoom;
  if (leafletUseRadius !== undefined) map.leafletUseRadius = leafletUseRadius;
  if (leafletRadiusH !== undefined) map.leafletRadiusH = leafletRadiusH;
  if (leafletUnitH !== undefined) map.leafletUnitH = leafletUnitH;
  if (leafletRadiusV !== undefined) map.leafletRadiusV = leafletRadiusV;
  if (leafletUnitV !== undefined) map.leafletUnitV = leafletUnitV;
  if (req.body.leafletSnapshot !== undefined) map.leafletSnapshot = req.body.leafletSnapshot;
  if (req.body.slug !== undefined) map.slug = req.body.slug;
  if (req.body.fileName !== undefined) map.fileName = req.body.fileName;
  if (Array.isArray(nodes)) {
    const cleanedNodes: MapNode[] = [];
    for (const n of nodes) {
      if (n && n.type === 'gpon_optic') {
        const inSide = n.ponInSide || 'left';
        const outSide = n.ponOutSide || 'right';
        if (inSide === outSide) {
          return sendApiError(res, 400, 'ERR_PON_SAME_SIDES', 'Input side (IN) and Output side (OUT) cannot be the same');
        }
        n.disablePing = true;
      }
      if (n && typeof n === 'object') {
        const { status: _s, lastPingMs: _lp, pingMs: _pm, lastSeen: _ls, ...rest } = n;
        cleanedNodes.push(rest as MapNode);
      }
    }
    map.nodes = cleanedNodes;
  }
  if (Array.isArray(links)) map.links = links;
  if (Array.isArray(notes)) {
    map.notes = normalizeMapSchema({ ...map, notes }).notes;
  }
  if (Array.isArray(zones)) map.zones = zones;

  map.revision = (map.revision || 1) + 1;
  map.updatedAt = new Date().toISOString();
  saveDb();
  appendLog(
    'audit',
    'info',
    `Map updated: "${map.name}" (${map.id}) rev=${map.revision} nodes=${map.nodes?.length || 0} links=${map.links?.length || 0}`,
    user.username,
    {
      mapId: map.id,
      username: user.username,
      revision: map.revision,
      nodesCount: map.nodes?.length || 0,
      linksCount: map.links?.length || 0,
    }
  );
  res.json(normalizeMapSchema(map));
});

app.delete('/api/maps/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const { id } = req.params;
  const index = db.maps.findIndex(m => m.id === id);
  if (index === -1) return sendApiError(res, 404, 'ERR_MAP_NOT_FOUND', 'Map not found');

  const map = db.maps[index];
  const access = getMapCategoryAccess(user, map);
  if (access !== 'RW') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_MAP_WRITE', 'Write access (RW) is required to delete this map');
  }

  const removed = db.maps.splice(index, 1)[0];
  saveDb();
  appendLog('action', 'warn', `Deleted map: ${removed.name}`, user.username);
  res.json({ success: true });
});

// Background Image Upload endpoint
app.post('/api/upload', authenticateUser, upload.single('image'), (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN', 'MAPS_ADMIN', 'GROUP_MANAGER'].includes(role)) {
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch {}
    }
    return sendApiError(res, 403, 'ERR_UPLOAD_FORBIDDEN', 'Insufficient permissions to upload images');
  }
  if (!req.file) {
    return sendApiError(res, 400, 'ERR_NO_FILE_UPLOADED', 'No file was uploaded');
  }
  try {
    const fileBuf = fs.readFileSync(req.file.path);
    const ext = path.extname(req.file.originalname).toLowerCase();
    const magicCheck = validateImageMagicBytes(fileBuf, ext);
    if (!magicCheck.valid) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return sendApiError(res, 400, 'ERR_INVALID_IMAGE_FORMAT', magicCheck.reason || 'Invalid file format or content');
    }
  } catch {
    try { fs.unlinkSync(req.file.path); } catch {}
    return sendApiError(res, 400, 'ERR_INVALID_IMAGE_FORMAT', 'Failed to verify uploaded file');
  }
  const imageUrl = `/uploads/${req.file.filename}`;
  appendLog('action', 'info', `Uploaded background image: ${req.file.filename}`, user.username);
  res.json({ url: imageUrl });
});

// Device Management (Super Admin & Admin can manage devices, all authenticated users can view status)
app.get('/api/devices', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (role === 'NO_ACCESS') {
    return res.json([]);
  }
  if (role === 'SUPER_ADMIN') {
    return res.json(db.devices);
  }
  res.json(db.devices.filter(d => !d.isHiddenFromOthers));
});

app.post('/api/devices', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  const reqCategory = String(req.body?.manualCategory || req.body?.category || '').trim().toLowerCase();
  const isCustomerCreation = reqCategory === 'customers' || (req.body?.type === 'client' && reqCategory !== 'ups');
  const canCreate = ['SUPER_ADMIN', 'ADMIN'].includes(role) || (role === 'GROUP_MANAGER' && isCustomerCreation);
  if (!canCreate) {
    return sendApiError(res, 403, 'ERR_ADMIN_ONLY_DEVICES', 'Only Super Admin or Admin can add devices');
  }

  const {
    name, ip, type, shape, groupId, groupIds, pingEnabled, notes, isHiddenFromOthers,
    manualCategory, customerSubcategory, powerConsumptionW, upsType, upsVoltage, upsCapacityValue, upsCapacityUnit,
    upsCapacityAh, upsCapacityWh, upsHasInverter, upsInverterInputVoltage,
    upsHasCharger, upsChargerValue, upsChargerUnit, shortName, mac, deviceType,
    contract, phone, vlan, ponElementType, ponSplitRatio, ponInSide, ponOutSide
  } = req.body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return sendApiError(res, 400, 'ERR_DEVICE_NAME_REQUIRED', 'Device name is required');
  }

  // Validate IP address format (must be valid IPv4/IPv6 or empty for unmanaged switches / UPS)
  if (ip && typeof ip === 'string' && ip.trim()) {
    if (net.isIP(ip.trim()) === 0) {
      return sendApiError(res, 400, 'ERR_INVALID_IP', 'Invalid IP address format');
    }
  }

  // Validate MAC address if provided
  if (mac !== undefined && typeof mac === 'string' && mac.trim() !== '') {
    if (!isValidMacAddress(mac)) {
      return sendApiError(res, 400, 'ERR_INVALID_MAC', 'Invalid MAC address format');
    }
  }

  // Duplicate Check for Name or IP
  const trimmedName = name.trim().toLowerCase();
  const trimmedIp = typeof ip === 'string' ? ip.trim() : '';
  const duplicate = db.devices.find(d =>
    (d.name && d.name.trim().toLowerCase() === trimmedName) ||
    (trimmedIp !== '' && d.ip && d.ip.trim() === trimmedIp)
  );
  if (duplicate) {
    return sendApiError(res, 400, 'ERR_DEVICE_DUPLICATE', 'A device with this name or IP address already exists');
  }

  const assignedGroups: string[] = Array.isArray(groupIds) && groupIds.length > 0 
    ? groupIds 
    : [groupId || db.groups[0]?.id || 'grp_root'];

  const isHidden = role === 'SUPER_ADMIN' ? !!isHiddenFromOthers : false;
  const effectiveType = role === 'GROUP_MANAGER' ? 'client' : (type || 'switch');
  const effectiveManualCategory = role === 'GROUP_MANAGER' ? 'customers' : manualCategory;
  const isUps = effectiveType === 'ups';
  const isPonOptic = effectiveType === 'gpon_optic';
  const hasIp = !isUps && !isPonOptic && trimmedIp !== '';

  const validPonSides = new Set(['top', 'bottom', 'left', 'right']);
  const normalizedInSide = validPonSides.has(String(ponInSide)) ? String(ponInSide) as Device['ponInSide'] : 'left';
  const normalizedOutSide = validPonSides.has(String(ponOutSide)) ? String(ponOutSide) as Device['ponOutSide'] : 'right';
  if (isPonOptic && normalizedInSide === normalizedOutSide) {
    return sendApiError(res, 400, 'ERR_PON_SAME_SIDES', 'Input side (IN) and Output side (OUT) cannot be the same');
  }

  const newDevice: Device = {
    id: `dev_${Date.now()}`,
    name: name.trim(),
    ip: (isUps || isPonOptic) ? '' : trimmedIp,
    type: effectiveType,
    shape: (isUps || isPonOptic) ? 'rectangle' : (shape || 'rectangle'),
    groupId: assignedGroups[0] || 'grp_root',
    groupIds: assignedGroups,
    pingEnabled: (isHidden || isUps || isPonOptic || !hasIp) ? false : (pingEnabled !== undefined ? pingEnabled : true),
    status: (isHidden || isUps || isPonOptic || !hasIp) ? 'disabled' : (pingEnabled !== undefined && !pingEnabled ? 'disabled' : 'unknown'),
    source: 'manual',
    notes,
    isHiddenFromOthers: isHidden,
    disablePortMonitoring: (isUps || isPonOptic) ? true : !!req.body.disablePortMonitoring,
    ...(!isUps && effectiveManualCategory && effectiveManualCategory !== 'ups' && effectiveManualCategory !== 'auto' ? { manualCategory: effectiveManualCategory } : {}),
    ...(isPonOptic ? {
      ponElementType: (['splitter', 'pon_box', 'fob'].includes(String(ponElementType)) ? ponElementType : 'splitter'),
      ponSplitRatio: (['none', '1:2', '1:4', '1:8', '1:16', '1:32', '1:64'].includes(String(ponSplitRatio)) ? ponSplitRatio : '1:8'),
      ponInSide: normalizedInSide,
      ponOutSide: normalizedOutSide,
    } : {}),
    ...(!isUps && ['residential', 'campus', 'leased_line', 'wireless', 'other'].includes(String(customerSubcategory))
      ? { customerSubcategory: String(customerSubcategory) as Device['customerSubcategory'] }
      : {}),
    ...(powerConsumptionW !== undefined ? { powerConsumptionW: Number(powerConsumptionW) } : {}),
    ...(upsType !== undefined ? { upsType } : {}),
    ...(upsVoltage !== undefined ? { upsVoltage } : {}),
    ...(upsCapacityValue !== undefined ? { upsCapacityValue: Number(upsCapacityValue) } : {}),
    ...(upsCapacityUnit !== undefined ? { upsCapacityUnit } : {}),
    ...(upsCapacityAh !== undefined ? { upsCapacityAh } : {}),
    ...(upsCapacityWh !== undefined ? { upsCapacityWh } : {}),
    ...(upsHasInverter !== undefined ? { upsHasInverter: !!upsHasInverter } : {}),
    ...(upsInverterInputVoltage !== undefined ? { upsInverterInputVoltage } : {}),
    ...(upsHasCharger !== undefined ? { upsHasCharger: !!upsHasCharger } : {}),
    ...(upsChargerValue !== undefined ? { upsChargerValue: Number(upsChargerValue) } : {}),
    ...(upsChargerUnit !== undefined ? { upsChargerUnit } : {}),
    ...(shortName !== undefined ? { shortName: String(shortName).trim() } : {}),
    ...(mac !== undefined ? { mac: String(mac).trim() } : {}),
    ...(deviceType !== undefined ? { deviceType: String(deviceType).trim() } : {}),
    ...(contract !== undefined && String(contract).trim() ? { contract: String(contract).trim().slice(0, 120) } : {}),
    ...(phone !== undefined && String(phone).trim() ? { phone: String(phone).trim().slice(0, 120) } : {}),
    ...(vlan !== undefined && String(vlan).trim() ? { vlan: String(vlan).trim().slice(0, 120) } : {}),
    createdBy: user.id,
    createdByRole: role,
  };

  db.devices.push(newDevice);
  saveDb();
  appendLog('action', 'info', `Added device: ${newDevice.name} (${newDevice.ip})`, user.username);
  res.json(newDevice);
});

function isCustomerCategoryDevice(device: Device): boolean {
  if (device.type === 'ups') return false;
  if (device.manualCategory === 'customers') return true;
  if (device.type === 'client' && !device.manualCategory) return true;
  const customersPattern = db.settings?.categoryRegexes?.customers?.trim();
  if (customersPattern) {
    try {
      const custRegex = new RegExp(customersPattern, 'i');
      if (custRegex.test(device.name)) return true;
    } catch {
      // ignore invalid regex
    }
  }
  return false;
}

app.put('/api/devices/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN', 'GROUP_MANAGER'].includes(role)) {
    return sendApiError(res, 403, 'ERR_ADMIN_ONLY_DEVICES', 'Only Super Admin or Admin can edit devices');
  }

  const { id } = req.params;
  const device = db.devices.find(d => d.id === id);
  if (!device) return sendApiError(res, 404, 'ERR_DEVICE_NOT_FOUND', 'Device not found');

  if (role === 'GROUP_MANAGER') {
    if (!isCustomerCategoryDevice(device)) {
      return sendApiError(res, 403, 'ERR_ADMIN_ONLY_DEVICES', 'Only Super Admin or Admin can edit devices');
    }
    if (!device.createdByRole || device.createdByRole === 'ADMIN' || device.createdByRole === 'SUPER_ADMIN') {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_CUSTOMER', 'Group Manager cannot modify or delete customer devices created by Admin or Super Admin');
    }
  }

  const {
    name, ip, type, shape, groupId, groupIds, pingEnabled, notes, isHiddenFromOthers, disablePortMonitoring,
    manualCategory, customerSubcategory, powerConsumptionW, upsType, upsVoltage, upsCapacityValue, upsCapacityUnit,
    upsCapacityAh, upsCapacityWh, upsHasInverter, upsInverterInputVoltage,
    upsHasCharger, upsChargerValue, upsChargerUnit, shortName, mac, deviceType,
    contract, phone, vlan, ponElementType, ponSplitRatio, ponInSide, ponOutSide
  } = req.body;

  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    return sendApiError(res, 400, 'ERR_DEVICE_NAME_REQUIRED', 'Device name is required');
  }

  // Validate IP address format (must be valid IPv4/IPv6 or empty for unmanaged switches)
  if (ip && typeof ip === 'string' && ip.trim()) {
    if (net.isIP(ip.trim()) === 0) {
      return sendApiError(res, 400, 'ERR_INVALID_IP', 'Invalid IP address format');
    }
  }

  // Validate MAC address if provided
  if (mac !== undefined && typeof mac === 'string' && mac.trim() !== '') {
    if (!isValidMacAddress(mac)) {
      return sendApiError(res, 400, 'ERR_INVALID_MAC', 'Invalid MAC address format');
    }
  }

  // Synced Device protection: Cannot change name or IP
  if (device.source === 'sync') {
    if (name !== undefined && name !== device.name) {
      return sendApiError(res, 400, 'ERR_SYNC_DEVICE_NAME_LOCKED', 'Cannot change name for a synced device');
    }
    if (ip !== undefined && ip !== device.ip) {
      return sendApiError(res, 400, 'ERR_SYNC_DEVICE_IP_LOCKED', 'Cannot change IP address for a synced device');
    }
  }

  // Duplicate Check for Name or IP
  if (name !== undefined || ip !== undefined) {
    const checkName = (name !== undefined ? String(name) : device.name).trim().toLowerCase();
    const checkIp = (ip !== undefined ? String(ip) : device.ip).trim();
    const duplicate = db.devices.find(d => 
      d.id !== id && (
        (d.name && d.name.trim().toLowerCase() === checkName) || 
        (checkIp !== '' && d.ip && d.ip.trim() === checkIp)
      )
    );
    if (duplicate) {
      return sendApiError(res, 400, 'ERR_DEVICE_DUPLICATE', 'A device with this name or IP address already exists');
    }
  }

  if (name !== undefined) device.name = name.trim();
  if (ip !== undefined) device.ip = String(ip).trim();
  if (role === 'GROUP_MANAGER') {
    device.type = 'client';
  } else if (type !== undefined) {
    device.type = type;
  }
  if (shape !== undefined) device.shape = shape;
  if (groupIds !== undefined && Array.isArray(groupIds)) {
    device.groupIds = groupIds;
    device.groupId = groupIds[0] || device.groupId || 'grp_root';
  } else if (groupId !== undefined) {
    device.groupId = groupId;
    if (!device.groupIds) device.groupIds = [groupId];
  }
  if (role === 'SUPER_ADMIN' && isHiddenFromOthers !== undefined) {
    device.isHiddenFromOthers = !!isHiddenFromOthers;
    if (isHiddenFromOthers) {
      device.pingEnabled = false;
      device.status = 'disabled';
    } else if (pingEnabled !== undefined) {
      device.pingEnabled = pingEnabled;
      if (!pingEnabled) device.status = 'disabled';
    }
  } else if (pingEnabled !== undefined) {
    device.pingEnabled = pingEnabled;
    if (!pingEnabled) device.status = 'disabled';
  }
  if (device.type === 'ups' || device.type === 'gpon_optic' || !device.ip || !device.ip.trim()) {
    device.pingEnabled = false;
    device.status = 'disabled';
  }
  if (device.type === 'gpon_optic') {
    const validPonSides = new Set(['top', 'bottom', 'left', 'right']);
    const nextIn = validPonSides.has(String(ponInSide)) ? (String(ponInSide) as Device['ponInSide']) : (device.ponInSide || 'left');
    const nextOut = validPonSides.has(String(ponOutSide)) ? (String(ponOutSide) as Device['ponOutSide']) : (device.ponOutSide || 'right');
    if (nextIn === nextOut) {
      return sendApiError(res, 400, 'ERR_PON_SAME_SIDES', 'Input side (IN) and Output side (OUT) cannot be the same');
    }
    device.ponInSide = nextIn;
    device.ponOutSide = nextOut;
    if (['splitter', 'pon_box', 'fob'].includes(String(ponElementType))) {
      device.ponElementType = ponElementType;
    }
    if (['none', '1:2', '1:4', '1:8', '1:16', '1:32', '1:64'].includes(String(ponSplitRatio))) {
      device.ponSplitRatio = ponSplitRatio;
    }
  }

  if (notes !== undefined) device.notes = notes;
  if (disablePortMonitoring !== undefined) device.disablePortMonitoring = !!disablePortMonitoring;
  if (role === 'GROUP_MANAGER') {
    (device as any).manualCategory = 'customers';
  } else if (manualCategory !== undefined) {
    if (!manualCategory || manualCategory === 'auto' || manualCategory === 'ups' || device.type === 'ups') {
      delete (device as any).manualCategory;
    } else {
      (device as any).manualCategory = manualCategory;
    }
  }
  if (customerSubcategory !== undefined) {
    if (!customerSubcategory || customerSubcategory === 'auto' || device.type === 'ups') {
      delete device.customerSubcategory;
    } else if (['residential', 'campus', 'leased_line', 'wireless', 'other'].includes(String(customerSubcategory))) {
      device.customerSubcategory = String(customerSubcategory) as Device['customerSubcategory'];
    }
  }
  if (powerConsumptionW !== undefined) (device as any).powerConsumptionW = Number(powerConsumptionW);
  if (upsType !== undefined) (device as any).upsType = upsType;
  if (upsVoltage !== undefined) (device as any).upsVoltage = upsVoltage;
  if (upsCapacityValue !== undefined) (device as any).upsCapacityValue = Number(upsCapacityValue);
  if (upsCapacityUnit !== undefined) (device as any).upsCapacityUnit = upsCapacityUnit;
  if (upsCapacityAh !== undefined) (device as any).upsCapacityAh = upsCapacityAh;
  if (upsCapacityWh !== undefined) (device as any).upsCapacityWh = upsCapacityWh;
  if (upsHasInverter !== undefined) (device as any).upsHasInverter = !!upsHasInverter;
  if (upsInverterInputVoltage !== undefined) (device as any).upsInverterInputVoltage = upsInverterInputVoltage;
  if (upsHasCharger !== undefined) (device as any).upsHasCharger = !!upsHasCharger;
  if (upsChargerValue !== undefined) (device as any).upsChargerValue = Number(upsChargerValue);
  if (upsChargerUnit !== undefined) (device as any).upsChargerUnit = upsChargerUnit;
  if (shortName !== undefined) (device as any).shortName = String(shortName).trim() || undefined;
  if (mac !== undefined) (device as any).mac = String(mac).trim() || undefined;
  if (deviceType !== undefined) (device as any).deviceType = String(deviceType).trim() || undefined;
  if (contract !== undefined) (device as any).contract = String(contract).trim().slice(0, 120) || undefined;
  if (phone !== undefined) (device as any).phone = String(phone).trim().slice(0, 120) || undefined;
  if (vlan !== undefined) (device as any).vlan = String(vlan).trim().slice(0, 120) || undefined;

  saveDb();
  appendLog('action', 'info', `Updated device: ${device.name}`, user.username);
  res.json(device);
});

app.delete('/api/devices/:id', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN', 'GROUP_MANAGER'].includes(role)) {
    return sendApiError(res, 403, 'ERR_ADMIN_ONLY_DEVICES', 'Only Super Admin or Admin can delete devices');
  }

  const { id } = req.params;
  const index = db.devices.findIndex(d => d.id === id);
  if (index === -1) return sendApiError(res, 404, 'ERR_DEVICE_NOT_FOUND', 'Device not found');

  const device = db.devices[index];
  if (role === 'GROUP_MANAGER') {
    if (!isCustomerCategoryDevice(device)) {
      return sendApiError(res, 403, 'ERR_ADMIN_ONLY_DEVICES', 'Only Super Admin or Admin can delete devices');
    }
    if (!device.createdByRole || device.createdByRole === 'ADMIN' || device.createdByRole === 'SUPER_ADMIN') {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_CUSTOMER', 'Group Manager cannot modify or delete customer devices created by Admin or Super Admin');
    }
    if (device.createdBy !== user.id) {
      return sendApiError(res, 403, 'ERR_FORBIDDEN_DELETE_OTHER_MANAGER_CUSTOMER', 'Group Manager cannot delete customer devices created by another manager');
    }
  }

  const removed = db.devices.splice(index, 1)[0];
  failedPingsMap.delete(removed.id);

  // Purge all ping/status logs associated with the deleted deviceId (and orphaned legacy IP logs)
  const activeIps = new Set(db.devices.filter(d => d.ip).map(d => d.ip.trim()));
  const shouldKeepPingLog = (l: LogEntry) => {
    if (l.type !== 'ping') return true;
    const logDeviceId = l.deviceId || l.details?.deviceId;
    if (logDeviceId) {
      return logDeviceId !== removed.id;
    }
    if (removed.ip && !activeIps.has(removed.ip.trim()) && l.message?.includes(`(${removed.ip.trim()})`)) {
      return false;
    }
    return true;
  };
  pingLogs = pingLogs.filter(shouldKeepPingLog);
  db.logs = db.logs.filter(shouldKeepPingLog);
  flushPingLogsSync();

  // Handle map nodes referencing the deleted device
  const rawMapAction = (req.query?.mapAction || req.body?.mapAction || 'detach') as string;
  const mapAction = rawMapAction === 'remove' ? 'remove' : 'detach';
  let affectedMapsCount = 0;

  db.maps.forEach((m) => {
    const hasMatch = (m.nodes || []).some(n => n.deviceId === removed.id);
    if (!hasMatch) return;
    affectedMapsCount += 1;

    if (mapAction === 'remove') {
      const removedNodeIds = new Set(
        (m.nodes || []).filter(n => n.deviceId === removed.id).map(n => n.id)
      );
      m.nodes = (m.nodes || []).filter(n => !removedNodeIds.has(n.id));
      m.links = (m.links || []).filter(
        l => !removedNodeIds.has(l.fromNodeId) && !removedNodeIds.has(l.toNodeId)
      );
    } else {
      m.nodes = (m.nodes || []).map((n) => {
        if (n.deviceId !== removed.id) return n;
        return {
          ...n,
          deviceId: null,
          isDetached: true,
          disablePing: true,
          mac: undefined,
          contract: undefined,
          phone: undefined,
          vlan: undefined,
          deviceType: undefined,
          powerConsumptionW: undefined,
        };
      });
    }
  });

  saveDb();
  appendLog('action', 'warn', `Deleted device: ${removed.name}`, user.username, {
    deviceId: removed.id,
    mapAction,
    affectedMapsCount
  });
  res.json({ success: true, mapAction, affectedMapsCount });
});

// Helper: parse lines from any *.log file in LOGS_DIR into LogEntry[] (newest first)
function parseLogFileEntries(filename: string): LogEntry[] {
  const safeName = path.basename(filename);
  const filePath = path.join(LOGS_DIR, safeName);
  if (!fs.existsSync(filePath)) return [];

  const content = fs.readFileSync(filePath, 'utf-8');
  if (!content.trim()) return [];

  const baseType = safeName.replace(/\.log$/i, '') as LogType;
  const lines = content.split('\n');
  const entries: LogEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const match = line.match(/^\[([^\]]+)\]\s+\[([A-Z]+)\]\s+(?:\[User:\s*([^\]]+)\]\s+)?(.*)$/);
    if (!match) {
      if (entries.length > 0) {
        entries[entries.length - 1].message += `\n${line}`;
      }
      continue;
    }

    const timestamp = match[1];
    const rawLevel = match[2].toLowerCase();
    const level: 'info' | 'warn' | 'error' | 'success' =
      rawLevel === 'warn' || rawLevel === 'error' || rawLevel === 'success' ? rawLevel : 'info';
    const user = match[3] ? match[3].trim() : undefined;
    let message = match[4];
    let details: Record<string, any> | undefined;

    const jsonSepIdx = message.lastIndexOf(' - {');
    if (jsonSepIdx !== -1) {
      const candidateJson = message.slice(jsonSepIdx + 3);
      try {
        const parsedDetails = JSON.parse(candidateJson);
        if (parsedDetails && typeof parsedDetails === 'object') {
          details = parsedDetails;
          message = message.slice(0, jsonSepIdx);
        }
      } catch {
        // Keep full message if trailing text is not valid JSON
      }
    }

    entries.push({
      id: `${baseType}_${i}_${timestamp}`,
      type: baseType,
      timestamp,
      user,
      message,
      level,
      ...(details?.deviceId ? { deviceId: details.deviceId } : {}),
      ...(details?.deviceName ? { deviceName: details.deviceName } : {}),
      ...(details?.ip ? { ip: details.ip } : {}),
      ...(details ? { details } : {})
    });
  }

  return entries.reverse();
}

const CANONICAL_LOG_ORDER = ['action.log', 'audit.log', 'ping.log', 'sync.log', 'ip.log', 'auth.log'];

// Dynamic Log Files Discovery Endpoint (Super Admin & Admin only)
app.get('/api/logs/files', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can access event logs');
  }

  try {
    const fileMap = new Map<string, { filename: string; name: string; size: number; updatedAt: string }>();

    if (DEMO_MODE) {
      for (const canonicalFile of CANONICAL_LOG_ORDER) {
        const baseType = canonicalFile.replace(/\.log$/i, '');
        const matching = baseType === 'ping'
          ? pingLogs
          : db.logs.filter(l => l.type === baseType);
        fileMap.set(canonicalFile, {
          filename: canonicalFile,
          name: baseType,
          size: matching.length,
          updatedAt: matching[0]?.timestamp || '',
        });
      }
      return res.json(Array.from(fileMap.values()));
    }

    if (fs.existsSync(LOGS_DIR)) {
      const dirents = fs.readdirSync(LOGS_DIR, { withFileTypes: true });
      for (const d of dirents) {
        if (!d.isFile() || !d.name.endsWith('.log')) continue;
        const fullPath = path.join(LOGS_DIR, d.name);
        const stat = fs.statSync(fullPath);
        fileMap.set(d.name, {
          filename: d.name,
          name: d.name.replace(/\.log$/i, ''),
          size: stat.size,
          updatedAt: stat.mtime.toISOString()
        });
      }
    }

    for (const canonicalFile of CANONICAL_LOG_ORDER) {
      if (!fileMap.has(canonicalFile)) {
        fileMap.set(canonicalFile, {
          filename: canonicalFile,
          name: canonicalFile.replace(/\.log$/i, ''),
          size: 0,
          updatedAt: ''
        });
      }
    }

    const files = Array.from(fileMap.values()).sort((a, b) => {
      const idxA = CANONICAL_LOG_ORDER.indexOf(a.filename);
      const idxB = CANONICAL_LOG_ORDER.indexOf(b.filename);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.filename.localeCompare(b.filename);
    });
    res.json(files);
  } catch (err) {
    console.error('Failed to list log files:', err);
    return sendApiError(res, 500, 'ERR_LOGS_LIST_FAILED', 'Failed to list log files');
  }
});

// Dynamic Single Log File Reader Endpoint (Super Admin & Admin only)
app.get('/api/logs/:filename', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can access event logs');
  }

  const { filename } = req.params;
  if (!filename || !/^[a-zA-Z0-9._-]+\.log$/.test(filename)) {
    return sendApiError(res, 400, 'ERR_INVALID_LOG_FILENAME', 'Invalid log filename');
  }

  const { deviceId } = req.query;
  let result: LogEntry[];
  if (DEMO_MODE) {
    const baseType = filename.replace(/\.log$/i, '');
    result = baseType === 'ping'
      ? [...pingLogs]
      : db.logs.filter(l => l.type === baseType);
  } else {
    result = parseLogFileEntries(filename);
    if (filename === 'ping.log' && result.length === 0 && pingLogs.length > 0) {
      result = pingLogs;
    }
  }
  if (deviceId && typeof deviceId === 'string') {
    result = result.filter(l => (l.deviceId || l.details?.deviceId) === deviceId);
  }
  res.json(result);
});

// Logs Endpoint (Super Admin & Admin only)
app.get('/api/logs', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can access event logs');
  }

  const { type, deviceId } = req.query;
  let result: LogEntry[];
  if (type === 'ping') {
    result = pingLogs;
  } else if (type && typeof type === 'string') {
    result = db.logs.filter(l => l.type === type);
  } else {
    result = [...pingLogs, ...db.logs].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
  if (deviceId && typeof deviceId === 'string') {
    result = result.filter(l => (l.deviceId || l.details?.deviceId) === deviceId);
  }
  res.json(result);
});

// Settings Management (Super Admin ONLY)
app.get('/api/settings', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (role !== 'SUPER_ADMIN') {
    return sendApiError(res, 403, 'ERR_SUPER_ADMIN_ONLY', 'Only Super Admin can access global settings');
  }
  // Fallback to process.env.EMAIL_SENDER if not set in database (skip in DEMO_MODE)
  const settingsCopy = { ...db.settings };
  if (!DEMO_MODE && !settingsCopy.emailSender) {
    settingsCopy.emailSender = process.env.EMAIL_SENDER || '';
  }
  res.json(settingsCopy);
});

app.put('/api/settings', authenticateUser, (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (role !== 'SUPER_ADMIN') {
    return sendApiError(res, 403, 'ERR_SUPER_ADMIN_ONLY', 'Only Super Admin can update global settings');
  }

  const { 
    pingSettings, syncSettings, categoryRegexes, deviceCategoryOrder, themeStorageMode, forbidUserPasswordChangeDefault, globalShowGreenIndicator, logRetentionDays, logRetentionMonths,
    lockoutTimeMinutes, attemptResetMinutes, attemptsResetTime, userMaxFailedAttempts, ipMaxFailedAttempts, userNotifyAfterAttempt, ipNotifyAfterAttempt, notifyEmail, emailSender, emailNotificationsEnabled, telegramBotToken, telegramChatId, telegramNotificationsEnabled
  } = req.body;

  const changesList: string[] = [];

  if (pingSettings) {
    if (pingSettings.intervalSec !== undefined) {
      pingSettings.intervalSec = Math.max(30, Number(pingSettings.intervalSec) || 30);
    }
    db.settings.pingSettings = { ...db.settings.pingSettings, ...pingSettings };
    changesList.push('Ping Settings');
  }
  if (syncSettings) {
    if (syncSettings.host !== undefined && typeof syncSettings.host === 'string' && syncSettings.host.trim() !== '') {
      if (!isValidHostOrFqdn(syncSettings.host)) {
        return sendApiError(res, 400, 'ERR_INVALID_SYNC_HOST', 'Invalid sync host/FQDN format');
      }
    }
    if (syncSettings.port !== undefined && syncSettings.port !== '') {
      const portNum = Number(syncSettings.port);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return sendApiError(res, 400, 'ERR_INVALID_SYNC_PORT', 'Sync port must be an integer between 1 and 65535');
      }
    }
    if (syncSettings.localFilePath !== undefined && typeof syncSettings.localFilePath === 'string' && syncSettings.localFilePath.trim() !== '') {
      const pathCheck = resolveSafeDataFilePath(syncSettings.localFilePath);
      if (!pathCheck.valid) {
        return sendApiError(res, 400, 'ERR_INVALID_SYNC_PATH', pathCheck.error || 'Invalid localFilePath');
      }
    }
    db.settings.syncSettings = { ...db.settings.syncSettings, ...syncSettings };
    changesList.push('Sync Settings');
  }
  if (categoryRegexes && typeof categoryRegexes === 'object') {
    const validatedRegexes = { ...categoryRegexes };
    for (const [key, val] of Object.entries(validatedRegexes)) {
      if (typeof val === 'string') {
        const check = isSafeRegex(val);
        if (!check.valid) {
          const code = check.error?.includes('256') ? 'ERR_REGEX_TOO_LONG' : check.error?.includes('ReDoS') ? 'ERR_REGEX_REDOS' : 'ERR_INVALID_REGEX';
          return sendApiError(res, 400, code, `Regex for '${key}' ${check.error}.`, { field: key });
        }
      }
    }
    if (Array.isArray(validatedRegexes.customCategories)) {
      for (const cat of validatedRegexes.customCategories) {
        if (cat && typeof cat.regex === 'string') {
          const check = isSafeRegex(cat.regex);
          if (!check.valid) {
            const code = check.error?.includes('256') ? 'ERR_REGEX_TOO_LONG' : check.error?.includes('ReDoS') ? 'ERR_REGEX_REDOS' : 'ERR_INVALID_REGEX';
            const catLabel = cat.labelEN || cat.labelUA || cat.id || 'unknown';
            return sendApiError(res, 400, code, `Regex for custom category '${catLabel}' ${check.error}.`, { field: cat.id || catLabel });
          }
        }
      }
    }
    db.settings.categoryRegexes = { ...db.settings.categoryRegexes, ...validatedRegexes };
    changesList.push('Category Regexes');
  }
  if (Array.isArray(deviceCategoryOrder)) {
    db.settings.deviceCategoryOrder = deviceCategoryOrder.filter((k): k is string => typeof k === 'string' && k !== 'ups' && k !== 'other');
    changesList.push('Device Category Order');
  }
  if (themeStorageMode) {
    db.settings.themeStorageMode = themeStorageMode;
    changesList.push('Theme Mode');
  }
  if (forbidUserPasswordChangeDefault !== undefined) {
    db.settings.forbidUserPasswordChangeDefault = forbidUserPasswordChangeDefault;
    changesList.push('Password Change Policy');
  }
  if (typeof globalShowGreenIndicator === 'boolean') {
    db.settings.globalShowGreenIndicator = globalShowGreenIndicator;
    changesList.push(`Global Green Status Indicator (${globalShowGreenIndicator ? 'on' : 'off'})`);
  }
  if (logRetentionMonths !== undefined) {
    const parsedMonths = Math.max(1, Math.min(60, Math.floor(Number(logRetentionMonths) || 6)));
    db.settings.logRetentionMonths = parsedMonths;
    changesList.push(`Log Retention (${parsedMonths}mo)`);
    if (pruneLogs()) {
      flushPingLogsSync();
    }
  }
  if (logRetentionDays !== undefined) {
    const parsedDays = Math.max(1, Math.min(365, Math.floor(Number(logRetentionDays) || 30)));
    db.settings.logRetentionDays = parsedDays;
    if (logRetentionMonths === undefined) {
      changesList.push(`Log Retention (${parsedDays}d)`);
      if (pruneLogs()) {
        flushPingLogsSync();
      }
    }
  }
  if (lockoutTimeMinutes !== undefined) {
    db.settings.lockoutTimeMinutes = Number(lockoutTimeMinutes) || 60;
    changesList.push(`Lockout Time (${lockoutTimeMinutes}m)`);
  }
  if (attemptResetMinutes !== undefined) {
    const parsed = Math.max(1, Math.min(1440, Math.floor(Number(attemptResetMinutes) || 15)));
    db.settings.attemptResetMinutes = parsed;
    changesList.push(`Attempt Reset Window (${parsed}m)`);
  }
  if (attemptsResetTime !== undefined) {
    db.settings.attemptsResetTime = attemptsResetTime;
    changesList.push(`Attempts Reset Time (${attemptsResetTime})`);
  }
  if (userMaxFailedAttempts !== undefined) {
    const parsed = Math.max(2, Math.floor(Number(userMaxFailedAttempts) || 5));
    db.settings.userMaxFailedAttempts = parsed;
    changesList.push(`User Max Attempts (${parsed})`);
  }
  if (ipMaxFailedAttempts !== undefined) {
    const parsed = Math.max(2, Math.floor(Number(ipMaxFailedAttempts) || 5));
    db.settings.ipMaxFailedAttempts = parsed;
    changesList.push(`IP Max Attempts (${parsed})`);
  }
  {
    const maxUserAtt = Math.max(2, db.settings.userMaxFailedAttempts || 5);
    if (userNotifyAfterAttempt !== undefined) {
      const parsed = Math.max(1, Math.min(maxUserAtt, Math.floor(Number(userNotifyAfterAttempt) || 1)));
      db.settings.userNotifyAfterAttempt = parsed;
      changesList.push(`User Notify After Attempt (${parsed})`);
    } else if (db.settings.userNotifyAfterAttempt !== undefined && db.settings.userNotifyAfterAttempt > maxUserAtt) {
      db.settings.userNotifyAfterAttempt = maxUserAtt;
    }
    const maxIpAtt = Math.max(2, db.settings.ipMaxFailedAttempts || 5);
    if (ipNotifyAfterAttempt !== undefined) {
      const parsed = Math.max(1, Math.min(maxIpAtt, Math.floor(Number(ipNotifyAfterAttempt) || 1)));
      db.settings.ipNotifyAfterAttempt = parsed;
      changesList.push(`IP Notify After Attempt (${parsed})`);
    } else if (db.settings.ipNotifyAfterAttempt !== undefined && db.settings.ipNotifyAfterAttempt > maxIpAtt) {
      db.settings.ipNotifyAfterAttempt = maxIpAtt;
    }
  }
  if (notifyEmail !== undefined) {
    db.settings.notifyEmail = notifyEmail;
    changesList.push('Notify Email');
  }
  if (emailSender !== undefined) {
    db.settings.emailSender = emailSender;
    process.env.EMAIL_SENDER = emailSender;
    changesList.push('Email Sender');
  }
  if (emailNotificationsEnabled !== undefined) {
    db.settings.emailNotificationsEnabled = !!emailNotificationsEnabled;
    changesList.push(`Email Notifications (${emailNotificationsEnabled ? 'on' : 'off'})`);
  }
  if (telegramBotToken !== undefined) {
    db.settings.telegramBotToken = telegramBotToken;
    changesList.push('Telegram Token');
  }
  if (telegramChatId !== undefined) {
    db.settings.telegramChatId = telegramChatId;
    changesList.push('Telegram Chat ID');
  }
  if (telegramNotificationsEnabled !== undefined) {
    db.settings.telegramNotificationsEnabled = !!telegramNotificationsEnabled;
    changesList.push(`Telegram Notifications (${telegramNotificationsEnabled ? 'on' : 'off'})`);
  }
  if (req.body.portPollingIntervalMinutes !== undefined) {
    db.settings.portPollingIntervalMinutes = Math.max(1, Math.min(60, Number(req.body.portPollingIntervalMinutes) || 5));
    changesList.push(`Port Polling Interval (${db.settings.portPollingIntervalMinutes}m)`);
  }

  saveDb();
  
  const changesStr = changesList.length > 0 ? `: changed ${changesList.join(', ')}` : '';
  const logMsg = `Updated global settings by ${user.username}${changesStr}`;
  appendLog('action', 'info', logMsg, user.username);
  
  res.json(db.settings);
});

// Database Backups & Restore Endpoints (Super Admin ONLY)
function requireSuperAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = (req as any).currentUser as User | undefined;
  if (!user || getUserEffectiveRole(user) !== 'SUPER_ADMIN') {
    return sendApiError(res, 403, 'ERR_SUPER_ADMIN_ONLY', 'Only Super Admin can manage database backups');
  }
  next();
}

const backupUploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    }
    cb(null, BACKUPS_DIR);
  },
  filename: (_req, _file, cb) => {
    const tempName = `.upload_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.tmp`;
    cb(null, tempName);
  },
});

const backupUpload = multer({
  storage: backupUploadStorage,
  limits: {
    fileSize: 200 * 1024 * 1024, // 200 MB
  },
});

function handleBackupEndpointError(res: express.Response, err: any, fallbackMessage: string) {
  if (err instanceof BackupServiceError) {
    return sendApiError(res, err.statusCode, err.code, err.message);
  }
  console.error(fallbackMessage, err);
  return sendApiError(res, 500, 'ERR_INTERNAL_SERVER', err?.message || fallbackMessage);
}

app.get('/api/admin/backups', authenticateUser, requireSuperAdmin, (_req, res) => {
  try {
    const config = getBackupConfig();
    const backups = listBackups();
    res.json({
      ...config,
      config,
      backups,
      demoMode: DEMO_MODE,
    });
  } catch (err: any) {
    handleBackupEndpointError(res, err, 'Failed listing database backups');
  }
});

app.put('/api/admin/backups/config', authenticateUser, requireSuperAdmin, (req, res) => {
  if (DEMO_MODE) {
    return sendApiError(res, 403, 'ERR_DEMO_READ_ONLY', 'Modifications are disabled in Live Demo mode.');
  }
  const user = (req as any).currentUser as User;
  try {
    const saved = saveBackupConfig({
      enabled: req.body?.enabled,
      intervalHours: req.body?.intervalHours,
      retentionCount: req.body?.retentionCount,
    });
    appendLog(
      'action',
      'info',
      `Updated database backup settings (enabled=${saved.enabled}, intervalHours=${saved.intervalHours}, retentionCount=${saved.retentionCount})`,
      user.username,
      saved
    );
    res.json({ success: true, ...saved, config: saved });
  } catch (err: any) {
    handleBackupEndpointError(res, err, 'Failed saving backup configuration');
  }
});

app.post('/api/admin/backups/now', authenticateUser, requireSuperAdmin, async (req, res) => {
  if (DEMO_MODE) {
    return sendApiError(res, 403, 'ERR_DEMO_READ_ONLY', 'Modifications are disabled in Live Demo mode.');
  }
  const user = (req as any).currentUser as User;
  try {
    const created = await createBackup('nettopo', user.username);
    res.json(created);
  } catch (err: any) {
    handleBackupEndpointError(res, err, 'Failed creating manual database backup');
  }
});

app.post('/api/admin/backups/restore/upload', authenticateUser, requireSuperAdmin, (req, res) => {
  if (DEMO_MODE) {
    return sendApiError(res, 403, 'ERR_DEMO_READ_ONLY', 'Modifications are disabled in Live Demo mode.');
  }
  if (isDatabaseRestoring()) {
    return sendApiError(res, 503, 'ERR_DB_RESTORING', 'Database restore in progress');
  }

  backupUpload.single('file')(req, res, async (uploadErr: any) => {
    const uploadedPath = req.file?.path;
    try {
      if (uploadErr) {
        if (uploadErr.code === 'LIMIT_FILE_SIZE') {
          return sendApiError(res, 413, 'ERR_BACKUP_FILE_TOO_LARGE', 'Backup file exceeds maximum allowed size (200 MB)');
        }
        return sendApiError(res, 400, 'ERR_BACKUP_INVALID_DB', uploadErr.message || 'Failed uploading database file');
      }
      if (!req.file || !uploadedPath) {
        return sendApiError(res, 400, 'ERR_BACKUP_UPLOAD_REQUIRED', 'Database backup file is required');
      }

      const user = (req as any).currentUser as User;
      const result = await restoreDatabaseFromFile(uploadedPath, user.username, req.file.originalname);
      res.json({
        success: true,
        restoredFrom: req.file.originalname,
        preRestoreBackup: result.preRestoreBackup,
      });
    } catch (err: any) {
      handleBackupEndpointError(res, err, 'Failed restoring database from uploaded file');
    } finally {
      if (uploadedPath) {
        try {
          if (fs.existsSync(uploadedPath)) {
            fs.unlinkSync(uploadedPath);
          }
        } catch {
          // Ignore temp upload cleanup error
        }
      }
    }
  });
});

app.post('/api/admin/backups/restore/:filename', authenticateUser, requireSuperAdmin, async (req, res) => {
  if (DEMO_MODE) {
    return sendApiError(res, 403, 'ERR_DEMO_READ_ONLY', 'Modifications are disabled in Live Demo mode.');
  }
  if (isDatabaseRestoring()) {
    return sendApiError(res, 503, 'ERR_DB_RESTORING', 'Database restore in progress');
  }
  const user = (req as any).currentUser as User;
  try {
    const { filename, filePath } = resolveSafeBackupPath(req.params.filename);
    const result = await restoreDatabaseFromFile(filePath, user.username, filename);
    res.json({
      success: true,
      restoredFrom: filename,
      preRestoreBackup: result.preRestoreBackup,
    });
  } catch (err: any) {
    handleBackupEndpointError(res, err, 'Failed restoring database from backup file');
  }
});

app.get('/api/admin/backups/:filename', authenticateUser, requireSuperAdmin, (req, res) => {
  if (DEMO_MODE) {
    return sendApiError(res, 403, 'ERR_DEMO_READ_ONLY', 'Downloads are disabled in Live Demo mode.');
  }
  const user = (req as any).currentUser as User;
  try {
    const { filename, filePath, stat } = resolveSafeBackupPath(req.params.filename);
    appendLog('action', 'info', `Downloaded database backup: ${filename} (${stat.size} bytes)`, user.username, {
      filename,
      sizeBytes: stat.size,
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(stat.size));
    const stream = fs.createReadStream(filePath);
    stream.on('error', (streamErr) => {
      console.error('Error streaming backup file:', streamErr);
      if (!res.headersSent) {
        sendApiError(res, 500, 'ERR_INTERNAL_SERVER', 'Failed streaming backup file');
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  } catch (err: any) {
    handleBackupEndpointError(res, err, 'Failed downloading database backup');
  }
});

app.delete('/api/admin/backups/:filename', authenticateUser, requireSuperAdmin, (req, res) => {
  if (DEMO_MODE) {
    return sendApiError(res, 403, 'ERR_DEMO_READ_ONLY', 'Modifications are disabled in Live Demo mode.');
  }
  const user = (req as any).currentUser as User;
  try {
    const { filename, filePath } = resolveSafeBackupPath(req.params.filename);
    fs.unlinkSync(filePath);
    appendLog('action', 'warn', `Deleted database backup: ${filename}`, user.username, { filename });
    res.json({ success: true, filename });
  } catch (err: any) {
    handleBackupEndpointError(res, err, 'Failed deleting database backup');
  }
});

// IP Access Control Management Endpoints (Super Admin & Admin only)
app.get('/api/ip-management', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const currentRole = getUserEffectiveRole(currentUser);

  if (currentRole !== 'SUPER_ADMIN' && currentRole !== 'ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }

  // Check and purge expired blocks first
  let changed = false;
  ipBlacklist = ipBlacklist.filter(entry => {
    if (entry.expiresAt !== null) {
      const expiresMs = new Date(entry.expiresAt).getTime();
      if (expiresMs <= Date.now()) {
        changed = true;
        return false;
      }
    }
    return true;
  });
  if (changed) {
    saveIpBlacklist();
  }

  res.json({
    whitelist: ipWhitelist,
    blacklist: ipBlacklist,
    attempts: Array.from(ipFailedAttempts.entries()).map(([ip, data]) => ({
      ip,
      count: data.count,
      usernames: data.usernames
    }))
  });
});

app.post('/api/ip-management/whitelist', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const currentRole = getUserEffectiveRole(currentUser);

  if (currentRole !== 'SUPER_ADMIN' && currentRole !== 'ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }

  const { ip, comment } = req.body;
  if (!ip || typeof ip !== 'string') {
    return sendApiError(res, 400, 'ERR_INVALID_IP', 'Invalid IP address');
  }

  const cleanIp = normalizeIp(ip);
  if (!cleanIp || net.isIP(cleanIp) === 0) {
    return sendApiError(res, 400, 'ERR_INVALID_IP', 'Invalid IP address format');
  }

  // Remove from blacklist if present
  ipBlacklist = ipBlacklist.filter(entry => normalizeIp(entry.ip) !== cleanIp);
  saveIpBlacklist();

  if (!ipWhitelist.some(entry => normalizeIp(entry.ip) === cleanIp)) {
    ipWhitelist.push({
      ip: cleanIp,
      addedAt: new Date().toISOString(),
      addedBy: currentUser.username,
      comment: comment || ''
    });
    saveIpWhitelist();
    appendLog('ip', 'info', `Added IP to whitelist: ${cleanIp}`, currentUser.username);
  }

  res.json({ success: true });
});

app.delete('/api/ip-management/whitelist/:ip', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const currentRole = getUserEffectiveRole(currentUser);

  if (currentRole !== 'SUPER_ADMIN' && currentRole !== 'ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }

  const cleanIp = normalizeIp(req.params.ip);
  ipWhitelist = ipWhitelist.filter(entry => normalizeIp(entry.ip) !== cleanIp);
  saveIpWhitelist();

  appendLog('ip', 'info', `Removed IP from whitelist: ${cleanIp}`, currentUser.username);
  res.json({ success: true });
});

app.post('/api/ip-management/blacklist', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const currentRole = getUserEffectiveRole(currentUser);

  if (currentRole !== 'SUPER_ADMIN' && currentRole !== 'ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }

  const { ip, reason, type, durationMinutes } = req.body;
  if (!ip || typeof ip !== 'string') {
    return sendApiError(res, 400, 'ERR_INVALID_IP', 'Invalid IP address');
  }

  const cleanIp = normalizeIp(ip);
  if (!cleanIp || net.isIP(cleanIp) === 0) {
    return sendApiError(res, 400, 'ERR_INVALID_IP', 'Invalid IP address format');
  }

  // Cannot block whitelisted IP
  if (ipWhitelist.some(entry => normalizeIp(entry.ip) === cleanIp)) {
    return sendApiError(res, 400, 'ERR_IP_CANNOT_BLOCK_WHITELISTED', 'This IP address is whitelisted and cannot be blocked');
  }

  let expiresAt: string | null = null;
  if (type === 'tmp') {
    const mins = Number(durationMinutes) || 15;
    expiresAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
  }

  // Remove existing blacklist entry if any
  ipBlacklist = ipBlacklist.filter(entry => normalizeIp(entry.ip) !== cleanIp);

  ipBlacklist.push({
    ip: cleanIp,
    addedAt: new Date().toISOString(),
    addedBy: currentUser.username,
    expiresAt,
    reason: reason || 'Blocked by administrator'
  });
  saveIpBlacklist();

  // Force logout all active sessions from this blocked IP
  invalidateIpSessions(cleanIp);

  appendLog('ip', 'error', `Added IP to blacklist: ${cleanIp} (${type === 'tmp' ? `temporary, ${durationMinutes} min` : 'permanent'})`, currentUser.username);
  res.json({ success: true });
});

app.delete('/api/ip-management/blacklist/:ip', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const currentRole = getUserEffectiveRole(currentUser);

  if (currentRole !== 'SUPER_ADMIN' && currentRole !== 'ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }

  const cleanIp = normalizeIp(req.params.ip);
  ipBlacklist = ipBlacklist.filter(entry => normalizeIp(entry.ip) !== cleanIp);
  saveIpBlacklist();

  appendLog('ip', 'success', `Removed IP from blacklist: ${cleanIp}`, currentUser.username);
  res.json({ success: true });
});

app.post('/api/users/:id/reset-attempts', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const currentRole = getUserEffectiveRole(currentUser);

  if (currentRole !== 'SUPER_ADMIN' && currentRole !== 'ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }

  const targetId = req.params.id;
  const targetUser = db.users.find(u => u.id === targetId);
  if (!targetUser) {
    return sendApiError(res, 404, 'ERR_USER_NOT_FOUND', 'User not found');
  }

  targetUser.failedLoginAttempts = 0;
  targetUser.lockoutUntil = null;
  saveDb();

  appendLog('action', 'info', `Reset login attempts for user: ${targetUser.username}`, currentUser.username);
  res.json({ success: true, message: 'Failed attempt counter reset successfully' });
});

app.delete('/api/ip-management/attempts/:ip', authenticateUser, (req, res) => {
  const currentUser = (req as any).currentUser as User;
  const currentRole = getUserEffectiveRole(currentUser);

  if (currentRole !== 'SUPER_ADMIN' && currentRole !== 'ADMIN') {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Access denied: Super Admin or Admin only');
  }

  const ip = req.params.ip;
  ipFailedAttempts.delete(ip);
  appendLog('ip', 'success', `Reset login failure attempt counter for IP: ${ip}`, currentUser.username);
  res.json({ success: true });
});

// Trigger Ping Execution immediately (Super Admin & Admin only)
app.post('/api/ping/run', authenticateUser, async (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can trigger ping manually');
  }

  const results = await executePingCheck();
  res.json({ success: true, checkedCount: results.length, results });
});

// Trigger Remote Equipment Sync (Telnet/NC) - Super Admin & Admin ONLY
app.post('/api/sync/run', authenticateUser, async (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can trigger sync');
  }
  appendLog('sync', 'info', `Manual equipment sync triggered by ${user.username}`, user.username);
  const result = await executeRemoteEquipmentSync();
  res.json(result);
});

// PING WORKER IMPLEMENTATION WITH HYSTERESIS
const failedPingsMap = new Map<string, number>();

function performIcmpPing(ip: string, timeoutMs = 2000): Promise<{ alive: boolean; pingMs: number }> {
  if (DEMO_MODE) {
    return Promise.resolve({ alive: false, pingMs: 0 });
  }
  return new Promise((resolve) => {
    if (!ip || typeof ip !== 'string' || net.isIP(ip.trim()) === 0) {
      resolve({ alive: false, pingMs: 0 });
      return;
    }
    const cleanIp = ip.trim();
    if (cleanIp.startsWith('-')) {
      resolve({ alive: false, pingMs: 0 });
      return;
    }
    const timeoutSec = Math.max(1, Math.round(timeoutMs / 1000));
    const args = process.platform === 'win32'
      ? ['-n', '1', '-w', String(timeoutMs), cleanIp]
      : ['-c', '1', '-W', String(timeoutSec), cleanIp];

    const start = Date.now();
    execFile('ping', args, { shell: false, timeout: Math.max(3000, timeoutMs + 2000) }, (error, stdout, stderr) => {
      if (error) {
        resolve({ alive: false, pingMs: 0 });
        return;
      }
      const duration = Date.now() - start;
      const match = stdout.match(/(?:time[=<]|час[=<]|время[=<])\s*([\d.]+)\s*ms/i);
      let pingMs = duration;
      if (match && match[1]) {
        pingMs = Math.round(parseFloat(match[1]));
      }
      resolve({ alive: true, pingMs });
    });
  });
}

async function runWithConcurrencyLimit<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const currentIndex = index++;
      const item = items[currentIndex];
      try {
        results[currentIndex] = await fn(item);
      } catch (err) {
        // Safe fallback
      }
    }
  }

  const workers = [];
  const limit = Math.min(concurrency, items.length);
  for (let i = 0; i < limit; i++) {
    workers.push(worker());
  }
  await Promise.all(workers);
  return results;
}

let demoPingTick = 0;

function getDemoDeterministicLatency(deviceId: string): number {
  let hash = 0;
  for (let i = 0; i < deviceId.length; i++) {
    hash = ((hash << 5) - hash + deviceId.charCodeAt(i)) | 0;
  }
  return 2 + (Math.abs(hash) % 12);
}

function simulateDemoPing(device: Device, tick: number): { alive: boolean; pingMs: number } {
  const ip = (device.ip || '').trim();
  const name = device.name || '';
  if (ip.endsWith('.99') || /offline/i.test(name)) {
    return { alive: false, pingMs: 0 };
  }
  if (/flap/i.test(name)) {
    // Deterministically toggle every 3 cycles (~15s) for visual liveliness
    const isUp = Math.floor(tick / 3) % 2 === 0;
    return isUp
      ? { alive: true, pingMs: getDemoDeterministicLatency(device.id) }
      : { alive: false, pingMs: 0 };
  }
  return { alive: true, pingMs: getDemoDeterministicLatency(device.id) };
}

function runDemoPingCycle() {
  const enabledDevices = db.devices.filter(d => d.pingEnabled && !d.isHiddenFromOthers);
  const nowIso = new Date().toISOString();
  const currentTick = demoPingTick++;
  return enabledDevices.map((device) => {
    const probe = simulateDemoPing(device, currentTick);
    if (probe.alive) {
      failedPingsMap.set(device.id, 0);
      device.status = 'up';
      device.lastPingMs = probe.pingMs;
      device.lastSeen = nowIso;
    } else {
      failedPingsMap.set(device.id, 2);
      device.status = 'down';
      device.lastPingMs = undefined;
    }
    return { id: device.id, status: device.status, pingMs: probe.pingMs };
  });
}

async function executePingCheck() {
  if (DEMO_MODE) {
    return runDemoPingCycle();
  }
  const enabledDevices = db.devices.filter(d => d.pingEnabled && !d.isHiddenFromOthers);
  const concurrencyLimit = 30; // Highly efficient parallel probes

  const results = await runWithConcurrencyLimit(enabledDevices, concurrencyLimit, async (device) => {
    const timeoutMs = db.settings.pingSettings.timeoutMs || 2000;
    const probe = await performIcmpPing(device.ip, timeoutMs);

    const previousStatus = device.status;
    let currentFails = failedPingsMap.get(device.id) || 0;

    if (probe.alive) {
      failedPingsMap.set(device.id, 0);
      device.status = 'up';
      device.lastPingMs = probe.pingMs;
      device.lastSeen = new Date().toISOString();
    } else {
      currentFails += 1;
      failedPingsMap.set(device.id, currentFails);
      // Require at least 2 consecutive failed probes before marking device as DOWN
      if (currentFails >= 2) {
        device.status = 'down';
        device.lastPingMs = undefined;
      }
    }

    if (previousStatus !== device.status) {
      appendLog(
        'ping',
        device.status === 'up' ? 'success' : 'error',
        `Device ${device.name} (${device.ip}) changed status: ${previousStatus} -> ${device.status}`,
        undefined,
        { deviceId: device.id, deviceName: device.name, ip: device.ip }
      );
    }

    return { id: device.id, status: device.status, pingMs: probe.pingMs };
  });

  saveDb();
  return results;
}

// Rolling batch ping scheduler state
let pingBatchIndex = 0;

async function executeRollingPingBatch() {
  const enabledDevices = db.devices.filter(d => d.pingEnabled && !d.isHiddenFromOthers);
  if (enabledDevices.length === 0) return;

  const intervalSec = db.settings?.pingSettings?.intervalSec || 30;
  const batchSize = Math.max(1, Math.ceil(enabledDevices.length / intervalSec));

  if (pingBatchIndex >= enabledDevices.length) {
    pingBatchIndex = 0;
  }

  const batch = enabledDevices.slice(pingBatchIndex, pingBatchIndex + batchSize);
  pingBatchIndex = (pingBatchIndex + batchSize) % enabledDevices.length;

  const timeoutMs = db.settings?.pingSettings?.timeoutMs || 2000;

  for (const device of batch) {
    const probe = await performIcmpPing(device.ip, timeoutMs);
    const previousStatus = device.status;
    let currentFails = failedPingsMap.get(device.id) || 0;

    if (probe.alive) {
      failedPingsMap.set(device.id, 0);
      device.status = 'up';
      device.lastPingMs = probe.pingMs;
      device.lastSeen = new Date().toISOString();
    } else {
      currentFails += 1;
      failedPingsMap.set(device.id, currentFails);
      if (currentFails >= 2) {
        device.status = 'down';
        device.lastPingMs = undefined;
      }
    }

    if (previousStatus !== device.status) {
      appendLog(
        'ping',
        device.status === 'up' ? 'success' : 'error',
        `Device ${device.name} (${device.ip}) changed status: ${previousStatus} -> ${device.status}`,
        undefined,
        { deviceId: device.id, deviceName: device.name, ip: device.ip }
      );
    }
  }

  if (batch.length > 0) {
    saveDb();
  }
}

// Start background rolling ping ticker every 1 second (or simulated demo cycle every 5 seconds)
if (DEMO_MODE) {
  runDemoPingCycle();
  setInterval(runDemoPingCycle, 5000);
} else {
  setInterval(executeRollingPingBatch, 1000);
}

// REMOTE TELNET / NC / FILE SYNC ENGINE IMPLEMENTATION
async function executeRemoteEquipmentSync() {
  if (DEMO_MODE) {
    return { added: 0, updated: 0, removed: 0 };
  }
  const { host, port, protocol, syncSource, localFilePath } = db.settings.syncSettings;
  db.settings.syncSettings.lastSyncStatus = 'idle';

  if (syncSource === 'file') {
    const pathCheck = resolveSafeDataFilePath(localFilePath || 'data/hosts');
    if (!pathCheck.valid || !pathCheck.resolvedPath) {
      const msg = pathCheck.error || 'Invalid local sync file path';
      db.settings.syncSettings.lastSyncStatus = 'failed';
      db.settings.syncSettings.lastSyncMessage = msg;
      db.settings.syncSettings.lastSyncTime = new Date().toISOString();
      saveDb();
      appendLog('sync', 'warn', msg);
      return { success: false, message: msg, added: 0, updated: 0, removed: 0 };
    }
    const resolvedPath = pathCheck.resolvedPath;
    appendLog('sync', 'info', `Attempting local file sync from ${resolvedPath}`);

    try {
      if (!fs.existsSync(resolvedPath)) {
        const msg = `Local file not found at path: ${resolvedPath}`;
        db.settings.syncSettings.lastSyncStatus = 'failed';
        db.settings.syncSettings.lastSyncMessage = msg;
        db.settings.syncSettings.lastSyncTime = new Date().toISOString();
        saveDb();
        appendLog('sync', 'warn', msg);

        return {
          success: false,
          message: msg,
          added: 0,
          updated: 0,
          removed: 0
        };
      }

      const fileContent = fs.readFileSync(resolvedPath, 'utf-8');
      const diffResult = processSyncDiff(fileContent);
      db.settings.syncSettings.lastSyncStatus = 'success';
      db.settings.syncSettings.lastSyncTime = new Date().toISOString();
      db.settings.syncSettings.lastSyncMessage = `Successfully synced from file. Added: ${diffResult.added}, Updated: ${diffResult.updated}, Removed: ${diffResult.removed}`;
      saveDb();

      appendLog('sync', 'success', db.settings.syncSettings.lastSyncMessage);

      return {
        success: true,
        message: db.settings.syncSettings.lastSyncMessage,
        ...diffResult
      };
    } catch (err: any) {
      const msg = `File read error: ${err.message}`;
      db.settings.syncSettings.lastSyncStatus = 'failed';
      db.settings.syncSettings.lastSyncMessage = msg;
      db.settings.syncSettings.lastSyncTime = new Date().toISOString();
      saveDb();
      appendLog('sync', 'warn', msg);

      return {
        success: false,
        message: msg,
        added: 0,
        updated: 0,
        removed: 0
      };
    }
  }

  appendLog('sync', 'info', `Attempting Telnet/NC sync to ${protocol}://${host}:${port}`);

  return new Promise<{ success: boolean; message: string; added: number; updated: number; removed: number }>((resolve) => {
    const client = new net.Socket();
    let responseData = '';
    let isConnected = false;

    client.setTimeout(6000);

    client.on('connect', () => {
      isConnected = true;
      // Send newline trigger if telnet
      if (protocol === 'telnet') {
        client.write('\r\n');
      }
    });

    client.on('data', (data) => {
      responseData += data.toString('utf-8');
    });

    client.on('timeout', () => {
      client.destroy();
    });

    client.on('error', (err) => {
      client.destroy();
    });

    client.on('close', () => {
      if (!isConnected || !responseData.trim()) {
        // REMOTE SERVER CONNECTION UNREACHABLE OR TIMED OUT
        const msg = `Could not fetch remote equipment from ${host}:${port}. Retaining current topology without changes.`;
        db.settings.syncSettings.lastSyncStatus = 'failed';
        db.settings.syncSettings.lastSyncMessage = msg;
        db.settings.syncSettings.lastSyncTime = new Date().toISOString();
        saveDb();
        appendLog('sync', 'warn', msg);

        return resolve({
          success: false,
          message: msg,
          added: 0,
          updated: 0,
          removed: 0
        });
      }

      // SUCCESSFUL FETCH: Process Differential Update
      const diffResult = processSyncDiff(responseData);
      db.settings.syncSettings.lastSyncStatus = 'success';
      db.settings.syncSettings.lastSyncTime = new Date().toISOString();
      db.settings.syncSettings.lastSyncMessage = `Successfully synced. Added: ${diffResult.added}, Updated: ${diffResult.updated}, Removed: ${diffResult.removed}`;
      saveDb();

      appendLog('sync', 'success', db.settings.syncSettings.lastSyncMessage);

      resolve({
        success: true,
        message: db.settings.syncSettings.lastSyncMessage,
        ...diffResult
      });
    });

    client.connect(port, host);
  });
}

// Helper to check if a device is explicitly categorized by full name in any other category
function isDeviceExplicitlyCategorized(name: string, categoryRegexes: any): boolean {
  if (!categoryRegexes) return false;
  const patterns: string[] = [
    categoryRegexes.managementSwitches,
    categoryRegexes.semiManagementSwitches,
    categoryRegexes.gpon,
    categoryRegexes.radioBases,
    categoryRegexes.radioCustomers,
    categoryRegexes.hotspots,
    categoryRegexes.accessServers,
    ...(categoryRegexes.customCategories || []).map((c: any) => c.regex)
  ].filter(Boolean);

  for (const pattern of patterns) {
    const parts = pattern.split('|');
    for (const part of parts) {
      const cleanPart = part.replace(/^[\^]/, '').replace(/[\$]$/, '').trim();
      if (cleanPart && cleanPart.toLowerCase() === name.toLowerCase()) {
        return true;
      }
    }
  }
  return false;
}

// Differential Sync Parsing Logic with Stream Safety
function processSyncDiff(rawOutput: string) {
  const lines = rawOutput.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const parsedMap = new Map<string, string>(); // IP -> Name

  const ignorePattern = db.settings.categoryRegexes?.ignoreDevices || '^loop|^local';
  let ignoreRegex: RegExp | null = null;
  try {
    ignoreRegex = new RegExp(ignorePattern, 'i');
  } catch (err) {
    ignoreRegex = /^loop|^local/i;
  }

  lines.forEach((line) => {
    // Expected format: "192.168.1.1 switch-name" or "switch-name 192.168.1.1"
    const parts = line.split(/\s+/);
    if (parts.length >= 2) {
      const ipCandidate = parts.find(p => /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(p));
      const nameCandidate = parts.find(p => p !== ipCandidate);
      if (ipCandidate && nameCandidate) {
        const isExplicit = isDeviceExplicitlyCategorized(nameCandidate, db.settings.categoryRegexes);
        if (ignoreRegex && ignoreRegex.test(nameCandidate) && !isExplicit) {
          // Skip ignored devices unless explicitly categorized by name
          return;
        }
        parsedMap.set(ipCandidate, nameCandidate);
      }
    }
  });

  let added = 0;
  let updated = 0;
  let removed = 0;

  const currentSyncDevices = db.devices.filter(d => d.source === 'sync');
  const allowDeletion = currentSyncDevices.length <= 10 || parsedMap.size >= currentSyncDevices.length * 0.5;

  // Track matched remote item IPs
  const matchedRemoteIps = new Set<string>();
  // Keep track of active device IDs that were matched
  const matchedDeviceIds = new Set<string>();

  // 1. First, try to match remote items to existing devices by NAME (case-insensitive)
  parsedMap.forEach((name, ip) => {
    const cleanName = name.trim().toLowerCase();
    
    // Find device with the exact same name
    const existingDeviceByName = db.devices.find(
      d => d.source === 'sync' && d.name.trim().toLowerCase() === cleanName
    );

    if (existingDeviceByName) {
      matchedDeviceIds.add(existingDeviceByName.id);
      matchedRemoteIps.add(ip);
      
      let isChanged = false;
      // If IP has changed, update it!
      if (existingDeviceByName.ip !== ip) {
        existingDeviceByName.ip = ip;
        isChanged = true;
      }
      
      // Keep Name formatted exactly as in remote list
      if (existingDeviceByName.name !== name) {
        existingDeviceByName.name = name;
        isChanged = true;
      }

      if (isChanged) {
        updated++;
      }
    }
  });

  // 2. Second, try to match remaining remote items by IP
  parsedMap.forEach((name, ip) => {
    if (matchedRemoteIps.has(ip)) return;

    const existingDeviceByIp = db.devices.find(
      d => d.source === 'sync' && d.ip === ip
    );

    if (existingDeviceByIp) {
      matchedDeviceIds.add(existingDeviceByIp.id);
      matchedRemoteIps.add(ip);

      let isChanged = false;
      if (existingDeviceByIp.name !== name) {
        existingDeviceByIp.name = name;
        isChanged = true;
      }

      if (isChanged) {
        updated++;
      }
    }
  });

  // 3. Add new devices for any remote items that were NOT matched by name or IP
  parsedMap.forEach((name, ip) => {
    if (matchedRemoteIps.has(ip)) return;

    const newDevice: Device = {
      id: `dev_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name,
      ip,
      type: 'switch',
      shape: 'rectangle',
      groupId: db.groups[0]?.id || 'grp_root',
      pingEnabled: true,
      status: 'unknown',
      source: 'sync',
      lastSeen: new Date().toISOString()
    };

    db.devices.push(newDevice);
    matchedDeviceIds.add(newDevice.id);
    added++;
  });

  // 4. Flag/remove devices no longer present on remote list ONLY IF stream was complete (allowDeletion)
  if (allowDeletion) {
    const deletedIds = new Set<string>();
    
    db.devices.forEach((device) => {
      if (device.source === 'sync' && !matchedDeviceIds.has(device.id)) {
        deletedIds.add(device.id);
      }
    });

    db.devices = db.devices.filter((device) => {
      if (device.source === 'sync' && !matchedDeviceIds.has(device.id)) {
        removed++;
        return false; // Remove device deleted on remote server
      }
      return true;
    });

    // Also clear from maps
    if (deletedIds.size > 0 && db.maps) {
      db.maps.forEach((map) => {
        if (map.nodes) {
          map.nodes.forEach((node) => {
            if (node.deviceId && deletedIds.has(node.deviceId)) {
              node.deviceId = null;
              node.isDetached = true;
              node.disablePing = true;
            }
          });
        }
      });
    }
  } else {
    appendLog('sync', 'warn', `Skipped deletion check: received ${parsedMap.size} devices, expected ~${currentSyncDevices.length}. Stream may be partial.`);
  }

  saveDb();
  return { added, updated, removed };
}

// Background Sync Scheduler
if (!DEMO_MODE) {
  setInterval(() => {
    if (db.settings.syncSettings.autoSyncEnabled) {
      executeRemoteEquipmentSync().catch(err => console.error('Remote sync error:', err));
    }
  }, (db.settings.syncSettings.cronIntervalMinutes || 15) * 60 * 1000);
}

// Port Metrics Collection (Zabbix)
const IGNORE_RULES_FILE = path.join(process.cwd(), 'ignore_rules.json');

async function executePortMetricsCollection(): Promise<void> {
  if (DEMO_MODE) return;
  const zabbixUrl = (process.env.ZABBIX_URL || '').trim().replace(/\/+$/, '');
  const zabbixToken = (process.env.ZABBIX_TOKEN || '').trim();
  if (!zabbixUrl || !zabbixToken) {
    return;
  }

  // 1. Try python script execution if python is installed
  const runPythonBuildIndex = (pythonCmd: string): Promise<boolean> => new Promise((resolve) => {
    execFile(pythonCmd, [path.join(process.cwd(), 'build_index.py')], { cwd: process.cwd(), timeout: 90000, shell: false }, (err) => {
      if (!err && getTelemetryCache('ports_status') !== null) {
        resolve(true);
      } else {
        resolve(false);
      }
    });
  });
  const tryPython = async (): Promise<boolean> => {
    if (await runPythonBuildIndex('python3')) return true;
    return runPythonBuildIndex('python');
  };

  const pySuccess = await tryPython();
  if (pySuccess) {
    appendLog('action', 'info', 'Port metrics successfully collected via build_index.py', 'system');
    return;
  }

  // 2. Node native fallback
  try {
    let ignorePrefixes: string[] = [];
    let ignoreIfaces: string[] = [];
    if (fs.existsSync(IGNORE_RULES_FILE)) {
      try {
        const rules = JSON.parse(fs.readFileSync(IGNORE_RULES_FILE, 'utf-8'));
        ignorePrefixes = rules.ignore_host_prefixes || [];
        ignoreIfaces = rules.ignore_interfaces || [];
      } catch {}
    }

    // Dynamic ignore devices: devices marked with disablePortMonitoring
    const dynamicIgnore = new Set<string>();
    (db.devices || []).forEach(d => {
      if (d.disablePortMonitoring) {
        if (d.name) dynamicIgnore.add(d.name.toLowerCase().trim());
        if (d.ip) dynamicIgnore.add(d.ip.trim());
      }
    });

    const apiUrl = zabbixUrl.endsWith('api_jsonrpc.php') ? zabbixUrl : `${zabbixUrl}/api_jsonrpc.php`;
    
    // 1. Fetch monitored hosts first (fast indexed query)
    const hostsResp = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json-rpc', 'User-Agent': 'TopologyMapsNodeCollector/1.0' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'host.get',
        params: {
          output: ['hostid', 'host', 'name'],
          monitored: true
        },
        auth: zabbixToken,
        id: 1
      })
    });

    if (!hostsResp.ok) return;
    const hostsJson: any = await hostsResp.json();
    if (hostsJson.error || !Array.isArray(hostsJson.result)) return;

    const hostMap: Record<string, any> = {};
    const activeHostIds: string[] = [];
    for (const h of hostsJson.result) {
      const vHost = h.name || h.host;
      const tHost = h.host || '';
      if (ignorePrefixes.some(p => vHost.startsWith(p) || tHost.startsWith(p))) continue;
      if (dynamicIgnore.has(vHost.toLowerCase().trim()) || dynamicIgnore.has(tHost.toLowerCase().trim())) continue;
      activeHostIds.push(h.hostid);
      hostMap[h.hostid] = h;
    }

    // 2. Fetch items in parallel batches of 20 hosts
    const batchSize = 20;
    const batches: string[][] = [];
    for (let i = 0; i < activeHostIds.length; i += batchSize) {
      batches.push(activeHostIds.slice(i, i + batchSize));
    }

    const batchPromises = batches.map(async (bHostIds, bIdx) => {
      try {
        const itemResp = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json-rpc', 'User-Agent': 'TopologyMapsNodeCollector/1.0' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'item.get',
            params: {
              output: ['itemid', 'hostid', 'name', 'key_', 'lastvalue', 'prevvalue'],
              hostids: bHostIds,
              search: { name: 'Interface' },
              monitored: true
            },
            auth: zabbixToken,
            id: 10 + bIdx
          })
        });
        if (!itemResp.ok) return [];
        const itemJson: any = await itemResp.json();
        return Array.isArray(itemJson.result) ? itemJson.result : [];
      } catch {
        return [];
      }
    });

    const batchResults = await Promise.all(batchPromises);
    const jsonResult = batchResults.flat();

    const hostsMap: Record<string, Record<string, any>> = {};
    const netIndex: any[] = [{ desc: 'Type descr here...', host: 'NONE', port: 'NONE' }];

    for (const item of jsonResult) {
      const h = hostMap[item.hostid];
      if (!h) continue;
      const visibleHost = h.name || h.host;
      const hostTech = h.host || '';

      const itemName = item.name || '';
      if (!itemName.startsWith('Interface ')) continue;

      const rawIface = itemName.replace('Interface ', '').split(':')[0].trim();
      if (ignoreIfaces.some(i => rawIface.toLowerCase().startsWith(i.toLowerCase()))) continue;

      let portNum = rawIface;
      let desc = '-';
      if (rawIface.includes('(') && rawIface.includes(')')) {
        portNum = rawIface.split('(')[0].trim();
        desc = rawIface.split('(')[1].split(')')[0].trim() || '-';
      }

      if (!hostsMap[visibleHost]) hostsMap[visibleHost] = {};
      if (!hostsMap[visibleHost][rawIface]) {
        hostsMap[visibleHost][rawIface] = {
          num: portNum,
          rawIface,
          description: desc,
          status: 'DOWN',
          adminStatus: 'UP',
          speedDuplex: '-',
          speedBps: 0,
          duplex: '-',
          inSpeed: '0 bps',
          inSpeedBps: 0,
          outSpeed: '0 bps',
          outSpeedBps: 0,
          crcErrors: 0,
          crcGrowth: false
        };
      }

      const entry = hostsMap[visibleHost][rawIface];
      const subName = itemName.includes(':') ? itemName.split(':')[1].trim() : '';
      const lastVal = String(item.lastvalue || '').trim();

      if (subName.includes('Operational status')) {
        if (lastVal === '1' || lastVal.toLowerCase().includes('up')) {
          if (entry.status !== 'ADM.DOWN') entry.status = 'UP';
        } else if (lastVal === '2' || lastVal.toLowerCase().includes('down')) {
          if (entry.status !== 'ADM.DOWN') entry.status = 'DOWN';
        }
      } else if (subName.includes('Administrative status')) {
        if (lastVal === '2' || lastVal.toLowerCase().includes('down')) {
          entry.adminStatus = 'DOWN';
          entry.status = 'ADM.DOWN';
        } else if (lastVal === '1' || lastVal.toLowerCase().includes('up')) {
          entry.adminStatus = 'UP';
        }
      } else if (subName.toLowerCase().includes('speed')) {
        const spd = Number(lastVal) || 0;
        entry.speedBps = spd;
        entry.speedText = spd >= 1e10 ? '10 Gbps' : spd >= 1e9 ? '1 Gbps' : spd >= 1e8 ? '100 Mbps' : spd >= 1e7 ? '10 Mbps' : spd > 0 ? `${Math.round(spd / 1e6)} Mbps` : '-';
      } else if (subName.toLowerCase().includes('duplex')) {
        if (lastVal === '2' || lastVal.toLowerCase().includes('full')) entry.duplex = 'Full';
        else if (lastVal === '1' || lastVal.toLowerCase().includes('half')) entry.duplex = 'Half';
      } else if (subName.includes('Bits received')) {
        const bps = Number(lastVal) || 0;
        entry.inSpeedBps = bps;
        entry.inSpeed = bps >= 1e9 ? `${(bps / 1e9).toFixed(1)} Gbps` : bps >= 1e6 ? `${(bps / 1e6).toFixed(1)} Mbps` : bps >= 1e3 ? `${Math.round(bps / 1e3)} kbps` : `${Math.round(bps)} bps`;
        if (bps > 1000 && entry.status !== 'ADM.DOWN') entry.status = 'UP';
      } else if (subName.includes('Bits sent')) {
        const bps = Number(lastVal) || 0;
        entry.outSpeedBps = bps;
        entry.outSpeed = bps >= 1e9 ? `${(bps / 1e9).toFixed(1)} Gbps` : bps >= 1e6 ? `${(bps / 1e6).toFixed(1)} Mbps` : bps >= 1e3 ? `${Math.round(bps / 1e3)} kbps` : `${Math.round(bps)} bps`;
        if (bps > 1000 && entry.status !== 'ADM.DOWN') entry.status = 'UP';
      } else if (subName.toLowerCase().includes('errors') || subName.toLowerCase().includes('crc')) {
        const errVal = Number(lastVal) || 0;
        const prevVal = Number(item.prevvalue) || 0;
        entry.crcErrors = errVal;
        entry.crcGrowth = errVal > prevVal && prevVal > 0;
      }
    }

    const finalHosts: Record<string, any[]> = {};
    for (const [host, pMap] of Object.entries(hostsMap)) {
      const list = Object.values(pMap);
      list.sort((a, b) => {
        const numA = parseInt(a.num.replace(/\D/g, ''), 10) || 0;
        const numB = parseInt(b.num.replace(/\D/g, ''), 10) || 0;
        return numA - numB || a.num.localeCompare(b.num);
      });
      list.forEach(p => {
        const spd = p.speedText || '-';
        const dpx = p.duplex || '';
        p.speedDuplex = spd !== '-' && dpx && dpx !== '-' ? `${spd} ${dpx}` : spd;
        netIndex.push({
          desc: p.description !== '-' ? `${p.description} [${host} -> ${p.num}]` : `No Desc [${host} -> ${p.num}]`,
          host,
          port: p.rawIface
        });
      });
      finalHosts[host] = list;
    }

    const payload = {
      updatedAt: new Date().toISOString(),
      hostsCount: Object.keys(finalHosts).length,
      hosts: finalHosts
    };

    if (isDatabaseRestoring()) return;
    const sqlite = getSqliteDb();
    const saveTelemetryTx = sqlite.transaction(() => {
      setTelemetryCache('ports_status', payload, sqlite, payload.updatedAt);
      setTelemetryCache('network_index', netIndex, sqlite, payload.updatedAt);
    });
    saveTelemetryTx();
    appendLog('action', 'info', `Port metrics collected for ${payload.hostsCount} hosts`, 'system');
  } catch (err: any) {
    console.error('Node native Zabbix port collector error:', err);
  }
}

function extractSwitchIdentifiers(rawName: string): { cleanName: string; ip: string | null } {
  let s = rawName.trim();
  let ip: string | null = null;
  const ipMatch = s.match(/\(([\d]{1,3}(?:\.[\d]{1,3}){3})\)/);
  if (ipMatch) {
    ip = ipMatch[1];
    s = s.substring(0, ipMatch.index).trim();
  }
  const tokens = s.split(/\s+/).filter(Boolean);
  const cleanName = tokens.length > 0 ? tokens[tokens.length - 1] : s;
  return { cleanName, ip };
}

const demoPortsStatus = DEMO_MODE ? createDemoPortStatuses() : null;

// Ports Status API Endpoints
app.get('/api/ports-status', authenticateUser, (req, res) => {
  if (DEMO_MODE && demoPortsStatus) {
    return res.json(demoPortsStatus);
  }
  const cached = getTelemetryCache('ports_status');
  if (cached?.payload) {
    return res.json(cached.payload);
  }
  res.json({ updatedAt: null, hostsCount: 0, hosts: {} });
});

app.get('/api/ports-status/:host', authenticateUser, (req, res) => {
  const hostParam = decodeURIComponent(req.params.host || '').trim();
  const queryIp = typeof req.query.ip === 'string' ? req.query.ip.trim() : null;
  if (!hostParam && !queryIp) return res.json({ host: '', ports: [], updatedAt: null });

  const resolvePortsFromPayload = (data: any) => {
    const hosts = data.hosts || {};
    const aliases = data.aliases || {};

    // 1. Direct key match
    if (hosts[hostParam]) {
      return { host: hostParam, ports: hosts[hostParam], updatedAt: data.updatedAt };
    }

    // 2. Query IP match
    if (queryIp && hosts[queryIp]) {
      return { host: queryIp, ports: hosts[queryIp], updatedAt: data.updatedAt };
    }

    // 3. Alias dictionary match
    const hostParamLow = hostParam.toLowerCase();
    if (aliases[hostParamLow] && hosts[aliases[hostParamLow]]) {
      const rawKey = aliases[hostParamLow];
      return { host: rawKey, ports: hosts[rawKey], updatedAt: data.updatedAt };
    }
    if (queryIp && aliases[queryIp] && hosts[aliases[queryIp]]) {
      const rawKey = aliases[queryIp];
      return { host: rawKey, ports: hosts[rawKey], updatedAt: data.updatedAt };
    }

    const { cleanName: targetClean, ip: targetIp } = extractSwitchIdentifiers(hostParam);
    const targetCleanLow = targetClean.toLowerCase();
    const effectiveTargetIp = queryIp || targetIp;

    // 4. Match against clean switch names and IPs
    let bestMatchKey: string | null = null;
    for (const k of Object.keys(hosts)) {
      if (k.toLowerCase() === hostParamLow) {
        bestMatchKey = k;
        break;
      }

      const { cleanName: kClean, ip: kIp } = extractSwitchIdentifiers(k);
      const kCleanLow = kClean.toLowerCase();

      if (kCleanLow === targetCleanLow || kCleanLow === hostParamLow) {
        bestMatchKey = k;
        break;
      }

      if (effectiveTargetIp && (kIp === effectiveTargetIp || kClean === effectiveTargetIp)) {
        bestMatchKey = k;
        break;
      }

      if (targetCleanLow && kCleanLow && (kCleanLow.includes(targetCleanLow) || targetCleanLow.includes(kCleanLow))) {
        if (!bestMatchKey) bestMatchKey = k;
      }
    }

    if (bestMatchKey && hosts[bestMatchKey]) {
      return { host: bestMatchKey, ports: hosts[bestMatchKey], updatedAt: data.updatedAt };
    }
    return null;
  };

  if (DEMO_MODE && demoPortsStatus) {
    const matched = resolvePortsFromPayload(demoPortsStatus);
    if (matched) return res.json(matched);
    if (queryIp) {
      const matchedDev = db.devices.find(d => d.ip === queryIp);
      if (matchedDev) {
        const byName = resolvePortsFromPayload({ ...demoPortsStatus, hosts: demoPortsStatus.hosts });
        if (byName) return res.json(byName);
        if (demoPortsStatus.hosts[matchedDev.name]) {
          return res.json({ host: matchedDev.name, ports: demoPortsStatus.hosts[matchedDev.name], updatedAt: demoPortsStatus.updatedAt });
        }
      }
    }
    return res.json({ host: hostParam, ports: [], updatedAt: demoPortsStatus.updatedAt });
  }

  const cached = getTelemetryCache('ports_status');
  if (cached?.payload) {
    try {
      const matched = resolvePortsFromPayload(cached.payload);
      if (matched) {
        return res.json(matched);
      }
    } catch (e) {
      console.error('Error reading ports status:', e);
    }
  }
  res.json({ host: hostParam, ports: [], updatedAt: null });
});

app.post('/api/ports-status/sync', authenticateUser, async (req, res) => {
  const user = (req as any).currentUser as User;
  const role = getUserEffectiveRole(user);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
    return sendApiError(res, 403, 'ERR_FORBIDDEN_ADMIN_ONLY', 'Only Super Admin or Admin can trigger port status sync');
  }

  executePortMetricsCollection().catch(() => {});
  res.json({ success: true, message: 'Port collection started' });
});

// Trigger initial sync on application startup
if (!DEMO_MODE && db.settings.syncSettings.autoSyncEnabled) {
  setTimeout(() => {
    executeRemoteEquipmentSync().catch(err => console.error('Initial startup sync error:', err));
  }, 3000);
}

// Trigger initial port metrics collection 4 seconds after startup
if (!DEMO_MODE) {
  setTimeout(() => {
    executePortMetricsCollection().catch(err => console.error('Initial port metrics error:', err));
  }, 4000);

  // Background Port Metrics Collector Scheduler
  setInterval(() => {
    executePortMetricsCollection().catch(err => console.error('Periodic port metrics error:', err));
  }, Math.max(1, Math.min(60, db.settings.portPollingIntervalMinutes || 5)) * 60 * 1000);
}

function applyRuntimeDocBranding(markdown: string): string {
  let result = markdown;
  const targetAppName = DEMO_MODE ? BRAND_APP_NAME : process.env.APP_NAME?.trim();
  if (targetAppName && targetAppName !== 'NetTopo Maps') {
    result = result.replace(/NetTopo Maps/g, targetAppName);
  }
  const targetDbFilename = !DEMO_MODE ? process.env.DB_FILENAME?.trim() : '';
  if (targetDbFilename && targetDbFilename !== 'nettopo_maps.json') {
    result = result.replace(/nettopo_maps\.json/g, targetDbFilename);
  }
  return result;
}

// Public localized changelog endpoint reading Markdown files from ./docs/
app.get('/api/changelog', (req, res) => {
  const rawLang = String(req.query.lang || 'EN').toUpperCase();
  const localeMap: Record<string, string> = {
    UA: 'uk',
    UK: 'uk',
    EN: 'en',
    PL: 'pl',
    ES: 'es',
    DE: 'de',
  };
  const locale = localeMap[rawLang] || 'en';
  const requestedVersion = typeof req.query.version === 'string' ? req.query.version.trim() : VERSION;

  const primaryPath = path.join(DOCS_DIR, `changelog_${locale}.md`);
  const fallbackPath = path.join(DOCS_DIR, 'changelog_en.md');
  const usePrimary = fs.existsSync(primaryPath);
  const filePath = usePrimary ? primaryPath : fallbackPath;
  const resolvedLocale = usePrimary ? locale : 'en';

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Changelog not found', version: requestedVersion, locale: resolvedLocale, markdown: '', currentReleaseMarkdown: '' });
  }

  try {
    const markdown = applyRuntimeDocBranding(fs.readFileSync(filePath, 'utf-8'));
    let currentReleaseMarkdown = markdown;

    if (requestedVersion) {
      const escapedVer = requestedVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const sectionRegex = new RegExp(`(^##\\s+${escapedVer}\\b[\\s\\S]*?)(?=\\n##\\s+|(?![\\s\\S]))`, 'm');
      const match = markdown.match(sectionRegex);
      if (match && match[1]) {
        currentReleaseMarkdown = match[1].trim();
      }
    }

    res.json({
      version: requestedVersion || VERSION,
      locale: resolvedLocale,
      markdown,
      currentReleaseMarkdown,
    });
  } catch (err) {
    console.error('Error reading changelog:', err);
    res.status(500).json({ error: 'Failed to read changelog' });
  }
});

// Public README documentation endpoint reading README.md / localized README files from disk (falls back to English)
app.get('/api/readme', (req, res) => {
  const rawLang = typeof req.query.lang === 'string' ? req.query.lang.toLowerCase().trim() : 'en';
  const fileMap: Record<string, string> = {
    en: 'README.md',
    uk: 'README_UK.md',
    ua: 'README_UK.md',
    pl: 'README_PL.md',
    es: 'README_ES.md',
    de: 'README_DE.md',
  };
  const requestedFileName = fileMap[rawLang] || 'README.md';
  const primaryPath = path.join(process.cwd(), requestedFileName);
  const fallbackPath = path.join(process.cwd(), 'README.md');
  const usePrimary = fs.existsSync(primaryPath);
  const readmePath = usePrimary ? primaryPath : fallbackPath;
  const fileName = usePrimary ? requestedFileName : 'README.md';
  if (!fs.existsSync(readmePath)) {
    return res.status(404).json({ error: `${fileName} not found`, content: '', fileName });
  }
  try {
    const content = applyRuntimeDocBranding(fs.readFileSync(readmePath, 'utf-8'));
    res.json({ content, fileName, lang: usePrimary ? rawLang : 'en' });
  } catch (err) {
    console.error(`Error reading ${fileName}:`, err);
    res.status(500).json({ error: `Failed to read ${fileName}` });
  }
});

// Start Vite / Static Express Application
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const assetsPath = path.join(distPath, 'assets');

    // Serve Vite hashed assets (/assets/index-*.js, /assets/index-*.css) with immutable 1-year caching
    app.use(
      '/assets',
      express.static(assetsPath, {
        maxAge: '1y',
        immutable: true,
        setHeaders: (res) => {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        },
      })
    );

    // Serve remaining static files while keeping index.html uncached
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (path.basename(filePath) === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );

    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[${BRAND_APP_NAME} ${VERSION}] Running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

const gracefulShutdown = (signal: string) => {
  console.log(`[${BRAND_APP_NAME}] Received ${signal}, flushing sessions and SQLite database...`);
  stopBackupScheduler();
  saveSessions();
  saveDb();
  closeSqliteDb();
  process.exit(0);
};
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
