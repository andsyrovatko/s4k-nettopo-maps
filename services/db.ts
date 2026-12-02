import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import type {
  Device,
  GlobalSettings,
  Group,
  LogEntry,
  MapCategory,
  NetworkMap,
  User,
} from '../src/types';

export interface IpWhitelistEntry {
  ip: string;
  addedAt: string;
  addedBy: string;
  comment: string;
}

export interface IpBlacklistEntry {
  ip: string;
  addedAt: string;
  addedBy: string;
  expiresAt: string | null;
  reason: string;
}

export interface PersistedSessionItem {
  user: User;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number | null;
  ip?: string;
  tokenPrefix?: string;
  loginAt?: string;
  userAgent?: string;
}

export interface CoreDatabaseState {
  users: User[];
  groups: Group[];
  mapCategories: MapCategory[];
  maps: NetworkMap[];
  devices: Device[];
  settings: GlobalSettings;
}

let sqliteInstance: Database.Database | null = null;
let currentDbFilePath: string | null = null;
let lastDbFilePath: string | null = null;
let isCurrentInMemory = false;
let restoringFlag = false;

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toTimestampMs(isoOrMs: string | number | undefined): number {
  if (typeof isoOrMs === 'number' && Number.isFinite(isoOrMs)) return isoOrMs;
  if (typeof isoOrMs === 'string' && isoOrMs) {
    const parsed = Date.parse(isoOrMs);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

export function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'GROUP_VIEWER',
      group_id TEXT,
      group_ids_json TEXT NOT NULL DEFAULT '[]',
      language TEXT NOT NULL DEFAULT 'EN',
      theme TEXT NOT NULL DEFAULT 'dark',
      password_hash TEXT NOT NULL DEFAULT '',
      password_change_forbidden INTEGER NOT NULL DEFAULT 0,
      is_blocked INTEGER NOT NULL DEFAULT 0,
      is_root INTEGER NOT NULL DEFAULT 0,
      can_manage_super_admins INTEGER NOT NULL DEFAULT 0,
      extra_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      role TEXT NOT NULL DEFAULT 'GROUP_VIEWER',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT '',
      category_permissions_json TEXT NOT NULL DEFAULT '{}',
      users_json TEXT NOT NULL DEFAULT '[]',
      extra_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER,
      created_at TEXT NOT NULL DEFAULT '',
      extra_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS maps (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      category_id TEXT NOT NULL DEFAULT '',
      group_id TEXT,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT '',
      background_json TEXT NOT NULL DEFAULT '{}',
      nodes_json TEXT NOT NULL DEFAULT '[]',
      links_json TEXT NOT NULL DEFAULT '[]',
      notes_json TEXT NOT NULL DEFAULT '[]',
      zones_json TEXT NOT NULL DEFAULT '[]',
      extra_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE INDEX IF NOT EXISTS idx_maps_category_id ON maps(category_id);

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      short_name TEXT,
      ip TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'generic',
      shape TEXT NOT NULL DEFAULT 'rectangle',
      group_id TEXT NOT NULL DEFAULT 'grp_root',
      status TEXT NOT NULL DEFAULT 'disabled',
      ping_enabled INTEGER NOT NULL DEFAULT 0,
      disable_port_monitoring INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'manual',
      category_override TEXT,
      extra_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE INDEX IF NOT EXISTS idx_devices_ip ON devices(ip);
    CREATE INDEX IF NOT EXISTS idx_devices_name ON devices(name);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL,
      expires_at INTEGER,
      ip TEXT,
      token_prefix TEXT,
      login_at TEXT,
      user_agent TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS ip_whitelist (
      ip TEXT PRIMARY KEY,
      added_at TEXT NOT NULL,
      added_by TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS ip_blacklist (
      ip TEXT PRIMARY KEY,
      added_at TEXT NOT NULL,
      added_by TEXT NOT NULL DEFAULT '',
      expires_at TEXT,
      reason TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_ip_blacklist_expires_at ON ip_blacklist(expires_at);

    CREATE TABLE IF NOT EXISTS ping_logs (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL DEFAULT 'ping',
      timestamp TEXT NOT NULL,
      timestamp_ms INTEGER NOT NULL,
      user_name TEXT,
      message TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'info',
      device_id TEXT,
      device_name TEXT,
      ip TEXT,
      details_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_ping_logs_timestamp ON ping_logs(timestamp_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_ping_logs_device_id ON ping_logs(device_id, timestamp_ms DESC);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      timestamp_ms INTEGER NOT NULL,
      user_name TEXT,
      message TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'info',
      device_id TEXT,
      device_name TEXT,
      ip TEXT,
      details_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_type_ts ON audit_logs(type, timestamp_ms DESC);

    CREATE TABLE IF NOT EXISTS telemetry_cache (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

export function initSqliteDb(
  dbPath: string,
  options?: { inMemory?: boolean }
): Database.Database {
  if (sqliteInstance) {
    return sqliteInstance;
  }

  const inMemory = Boolean(options?.inMemory);
  isCurrentInMemory = inMemory;

  if (inMemory) {
    sqliteInstance = new Database(':memory:');
    currentDbFilePath = ':memory:';
    lastDbFilePath = ':memory:';
  } else {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    sqliteInstance = new Database(dbPath);
    currentDbFilePath = dbPath;
    lastDbFilePath = dbPath;
    sqliteInstance.pragma('journal_mode = WAL');
  }

  sqliteInstance.pragma('synchronous = NORMAL');
  sqliteInstance.pragma('foreign_keys = ON');
  sqliteInstance.pragma('busy_timeout = 5000');

  initSchema(sqliteInstance);
  return sqliteInstance;
}

export function getSqliteDb(): Database.Database {
  if (!sqliteInstance) {
    throw new Error('SQLite database has not been initialized yet');
  }
  return sqliteInstance;
}

export function getDb(): Database.Database {
  return getSqliteDb();
}

export function getSqliteDbPath(): string | null {
  return currentDbFilePath;
}

export function closeSqliteDb(): void {
  if (!sqliteInstance) return;
  try {
    if (!isCurrentInMemory) {
      sqliteInstance.pragma('wal_checkpoint(TRUNCATE)');
    }
  } catch (err) {
    console.error('SQLite WAL checkpoint warning during shutdown:', err);
  } finally {
    try {
      sqliteInstance.close();
    } catch (err) {
      console.error('Failed closing SQLite database cleanly:', err);
    }
    sqliteInstance = null;
    currentDbFilePath = null;
  }
}

export function closeDb(): void {
  closeSqliteDb();
}

export function reopenDb(dbPath?: string): Database.Database {
  if (sqliteInstance) {
    closeSqliteDb();
  }
  const targetPath = dbPath || lastDbFilePath;
  if (!targetPath) {
    throw new Error('Cannot reopen SQLite database: no database path recorded');
  }
  return initSqliteDb(targetPath, { inMemory: isCurrentInMemory });
}

export function isDatabaseRestoring(): boolean {
  return restoringFlag;
}

export function setDatabaseRestoring(value: boolean): void {
  restoringFlag = Boolean(value);
}

export function getSettingValue<T = unknown>(
  key: string,
  db: Database.Database = getSqliteDb()
): T | null {
  const row = db
    .prepare('SELECT value_json FROM settings WHERE key = ?')
    .get(key) as { value_json: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return null;
  }
}

export function setSettingValue(
  key: string,
  value: unknown,
  db: Database.Database = getSqliteDb()
): void {
  const serialized = JSON.stringify(value);
  db.prepare(`
    INSERT INTO settings (key, value_json)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
  `).run(key, serialized);
}

export function isSqliteEmpty(db: Database.Database = getSqliteDb()): boolean {
  const counts = [
    db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number },
    db.prepare('SELECT COUNT(*) AS cnt FROM groups').get() as { cnt: number },
    db.prepare('SELECT COUNT(*) AS cnt FROM categories').get() as { cnt: number },
    db.prepare('SELECT COUNT(*) AS cnt FROM maps').get() as { cnt: number },
    db.prepare('SELECT COUNT(*) AS cnt FROM devices').get() as { cnt: number },
    db.prepare('SELECT COUNT(*) AS cnt FROM settings').get() as { cnt: number },
  ];
  return counts.every((c) => Number(c?.cnt || 0) === 0);
}

// ---------- Serialization / Deserialization Helpers ----------

const USER_PRIMARY_KEYS = new Set([
  'id',
  'username',
  'name',
  'role',
  'groupId',
  'groupIds',
  'language',
  'theme',
  'initialPassword',
  'passwordChangeForbidden',
  'isBlocked',
  'isRoot',
  'canManageSuperAdmins',
]);

function serializeUserRow(u: User) {
  const extra: Record<string, any> = {};
  for (const [k, v] of Object.entries(u as Record<string, any>)) {
    if (!USER_PRIMARY_KEYS.has(k) && v !== undefined) {
      extra[k] = v;
    }
  }
  const groupIds = Array.isArray(u.groupIds)
    ? u.groupIds
    : u.groupId
    ? [u.groupId]
    : [];
  return {
    id: u.id,
    username: u.username,
    name: u.name || '',
    role: u.role || 'GROUP_VIEWER',
    group_id: u.groupId ?? null,
    group_ids_json: JSON.stringify(groupIds),
    language: u.language || 'EN',
    theme: u.theme || 'dark',
    password_hash: u.initialPassword || '',
    password_change_forbidden: u.passwordChangeForbidden ? 1 : 0,
    is_blocked: u.isBlocked ? 1 : 0,
    is_root: u.isRoot ? 1 : 0,
    can_manage_super_admins: u.canManageSuperAdmins ? 1 : 0,
    extra_json: JSON.stringify(extra),
  };
}

function deserializeUserRow(row: any): User {
  const extra = safeJsonParse<Record<string, any>>(row.extra_json, {});
  const groupIds = safeJsonParse<string[]>(row.group_ids_json, []);
  const user: User = {
    ...extra,
    id: row.id,
    username: row.username,
    name: row.name,
    role: row.role,
    groupId: row.group_id ?? null,
    groupIds,
    language: row.language || 'EN',
    theme: row.theme || 'dark',
    passwordChangeForbidden: Boolean(row.password_change_forbidden),
  };
  if (row.password_hash) user.initialPassword = row.password_hash;
  if (row.is_blocked) user.isBlocked = true;
  if (row.is_root) user.isRoot = true;
  if (row.can_manage_super_admins) user.canManageSuperAdmins = true;
  return user;
}

const GROUP_PRIMARY_KEYS = new Set([
  'id',
  'name',
  'parentId',
  'role',
  'description',
  'createdAt',
  'categoryPermissions',
  'users',
  'userIds',
]);

function serializeGroupRow(g: Group) {
  const extra: Record<string, any> = {};
  for (const [k, v] of Object.entries(g as Record<string, any>)) {
    if (!GROUP_PRIMARY_KEYS.has(k) && v !== undefined) {
      extra[k] = v;
    }
  }
  const memberIds = Array.isArray(g.users)
    ? g.users
    : Array.isArray(g.userIds)
    ? g.userIds
    : [];
  return {
    id: g.id,
    name: g.name,
    parent_id: g.parentId ?? null,
    role: g.role || 'GROUP_VIEWER',
    description: g.description || '',
    created_at: g.createdAt || '',
    category_permissions_json: JSON.stringify(g.categoryPermissions || {}),
    users_json: JSON.stringify(memberIds),
    extra_json: JSON.stringify(extra),
  };
}

function deserializeGroupRow(row: any): Group {
  const extra = safeJsonParse<Record<string, any>>(row.extra_json, {});
  const memberIds = safeJsonParse<string[]>(row.users_json, []);
  return {
    ...extra,
    id: row.id,
    name: row.name,
    parentId: row.parent_id ?? null,
    description: row.description || '',
    role: row.role,
    categoryPermissions: safeJsonParse(row.category_permissions_json, {}),
    createdAt: row.created_at || '',
    users: memberIds,
    userIds: memberIds,
  };
}

const CATEGORY_PRIMARY_KEYS = new Set([
  'id',
  'name',
  'parentId',
  'description',
  'order',
  'createdAt',
]);

function serializeCategoryRow(c: MapCategory) {
  const extra: Record<string, any> = {};
  for (const [k, v] of Object.entries(c as Record<string, any>)) {
    if (!CATEGORY_PRIMARY_KEYS.has(k) && v !== undefined) {
      extra[k] = v;
    }
  }
  return {
    id: c.id,
    name: c.name,
    parent_id: c.parentId ?? null,
    description: c.description || '',
    sort_order: typeof c.order === 'number' && Number.isFinite(c.order) ? c.order : null,
    created_at: c.createdAt || '',
    extra_json: JSON.stringify(extra),
  };
}

function deserializeCategoryRow(row: any): MapCategory {
  const extra = safeJsonParse<Record<string, any>>(row.extra_json, {});
  const cat: MapCategory = {
    ...extra,
    id: row.id,
    name: row.name,
    parentId: row.parent_id ?? null,
    description: row.description || '',
    createdAt: row.created_at || '',
  };
  if (typeof row.sort_order === 'number') {
    cat.order = row.sort_order;
  }
  return cat;
}

const MAP_BACKGROUND_KEYS = new Set([
  'bgType',
  'bgColor',
  'bgImageUrl',
  'bgAspectRatio',
  'bgCropScale',
  'bgCropPosition',
  'bgEnableCropAndZoom',
  'bgImageWidth',
  'bgImageHeight',
  'bgMarginLeft',
  'bgMarginRight',
  'bgMarginTop',
  'bgMarginBottom',
  'bgMarginColorType',
  'bgMarginColor',
  'bgImageScale',
  'bgOpacity',
  'bgDimming',
  'bgForceLightElements',
  'bgRepeat',
  'leafletCenter',
  'leafletZoom',
  'leafletUseRadius',
  'leafletRadiusH',
  'leafletUnitH',
  'leafletRadiusV',
  'leafletUnitV',
  'leafletSnapshot',
]);

const MAP_PRIMARY_KEYS = new Set([
  'id',
  'name',
  'slug',
  'fileName',
  'categoryId',
  'groupId',
  'revision',
  'createdAt',
  'updatedAt',
  'nodes',
  'links',
  'notes',
  'zones',
  ...MAP_BACKGROUND_KEYS,
]);

function serializeMapRow(m: NetworkMap) {
  const background: Record<string, any> = {};
  const extra: Record<string, any> = {};
  for (const [k, v] of Object.entries(m as Record<string, any>)) {
    if (v === undefined) continue;
    if (MAP_BACKGROUND_KEYS.has(k)) {
      background[k] = v;
    } else if (!MAP_PRIMARY_KEYS.has(k)) {
      extra[k] = v;
    }
  }
  const revision =
    typeof m.revision === 'number' && Number.isInteger(m.revision) && m.revision >= 1
      ? m.revision
      : 1;
  return {
    id: m.id,
    name: m.name,
    slug: m.slug || '',
    file_name: m.fileName || '',
    category_id: m.categoryId || '',
    group_id: m.groupId ?? null,
    revision,
    created_at: m.createdAt || '',
    updated_at: m.updatedAt || '',
    background_json: JSON.stringify(background),
    nodes_json: JSON.stringify(Array.isArray(m.nodes) ? m.nodes : []),
    links_json: JSON.stringify(Array.isArray(m.links) ? m.links : []),
    notes_json: JSON.stringify(Array.isArray(m.notes) ? m.notes : []),
    zones_json: JSON.stringify(Array.isArray(m.zones) ? m.zones : []),
    extra_json: JSON.stringify(extra),
  };
}

function deserializeMapRow(row: any): NetworkMap {
  const background = safeJsonParse<Record<string, any>>(row.background_json, {});
  const extra = safeJsonParse<Record<string, any>>(row.extra_json, {});
  const map: NetworkMap = {
    ...extra,
    ...background,
    id: row.id,
    name: row.name,
    slug: row.slug || undefined,
    fileName: row.file_name || undefined,
    categoryId: row.category_id || 'uncategorized',
    revision: typeof row.revision === 'number' && row.revision >= 1 ? row.revision : 1,
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || '',
    nodes: safeJsonParse(row.nodes_json, []),
    links: safeJsonParse(row.links_json, []),
    notes: safeJsonParse(row.notes_json, []),
    zones: safeJsonParse(row.zones_json, []),
  };
  if (row.group_id !== null && row.group_id !== undefined) {
    map.groupId = row.group_id;
  }
  return map;
}

const DEVICE_PRIMARY_KEYS = new Set([
  'id',
  'name',
  'shortName',
  'ip',
  'type',
  'shape',
  'groupId',
  'status',
  'pingEnabled',
  'disablePortMonitoring',
  'source',
  'manualCategory',
]);

function serializeDeviceRow(d: Device) {
  const extra: Record<string, any> = {};
  for (const [k, v] of Object.entries(d as Record<string, any>)) {
    if (!DEVICE_PRIMARY_KEYS.has(k) && v !== undefined) {
      extra[k] = v;
    }
  }
  return {
    id: d.id,
    name: d.name,
    short_name: d.shortName ?? null,
    ip: d.ip || '',
    type: d.type || 'generic',
    shape: d.shape || 'rectangle',
    group_id: d.groupId || 'grp_root',
    status: d.status || 'disabled',
    ping_enabled: d.pingEnabled ? 1 : 0,
    disable_port_monitoring: d.disablePortMonitoring ? 1 : 0,
    source: d.source || 'manual',
    category_override: d.manualCategory ?? null,
    extra_json: JSON.stringify(extra),
  };
}

function deserializeDeviceRow(row: any): Device {
  const extra = safeJsonParse<Record<string, any>>(row.extra_json, {});
  const dev: Device = {
    ...extra,
    id: row.id,
    name: row.name,
    ip: row.ip || '',
    type: row.type,
    shape: row.shape,
    groupId: row.group_id || 'grp_root',
    pingEnabled: Boolean(row.ping_enabled),
    status: row.status || 'disabled',
    source: row.source === 'sync' ? 'sync' : 'manual',
  };
  if (row.short_name !== null && row.short_name !== undefined) {
    dev.shortName = row.short_name;
  }
  if (row.disable_port_monitoring) {
    dev.disablePortMonitoring = true;
  }
  if (row.category_override !== null && row.category_override !== undefined) {
    dev.manualCategory = row.category_override;
  }
  return dev;
}

function serializeLogRow(entry: LogEntry) {
  return {
    id: entry.id,
    type: entry.type || 'action',
    timestamp: entry.timestamp || new Date().toISOString(),
    timestamp_ms: toTimestampMs(entry.timestamp),
    user_name: entry.user ?? null,
    message: entry.message || '',
    level: entry.level || 'info',
    device_id: entry.deviceId || entry.details?.deviceId || null,
    device_name: entry.deviceName || entry.details?.deviceName || null,
    ip: entry.ip || entry.details?.ip || null,
    details_json: entry.details !== undefined ? JSON.stringify(entry.details) : null,
  };
}

function deserializeLogRow(row: any): LogEntry {
  const details = row.details_json ? safeJsonParse<Record<string, any>>(row.details_json, undefined as any) : undefined;
  const entry: LogEntry = {
    id: row.id,
    type: row.type,
    timestamp: row.timestamp,
    message: row.message,
    level: row.level,
  };
  if (row.user_name) entry.user = row.user_name;
  if (row.device_id) entry.deviceId = row.device_id;
  if (row.device_name) entry.deviceName = row.device_name;
  if (row.ip) entry.ip = row.ip;
  if (details !== undefined) entry.details = details;
  return entry;
}

// ---------- Core State Read / Write ----------

function deleteMissingIds(db: Database.Database, table: string, column: string, keepIds: string[]): void {
  if (keepIds.length === 0) {
    db.exec(`DELETE FROM ${table}`);
    return;
  }
  const placeholders = keepIds.map(() => '?').join(',');
  db.prepare(`DELETE FROM ${table} WHERE ${column} NOT IN (${placeholders})`).run(...keepIds);
}

export function writeCoreStateInCurrentTx(
  db: Database.Database,
  state: CoreDatabaseState
): void {
  const users = Array.isArray(state.users) ? state.users : [];
  const groups = Array.isArray(state.groups) ? state.groups : [];
  const categories = Array.isArray(state.mapCategories) ? state.mapCategories : [];
  const maps = Array.isArray(state.maps) ? state.maps : [];
  const devices = Array.isArray(state.devices) ? state.devices : [];

  deleteMissingIds(db, 'users', 'id', users.map((u) => u.id));
  const upsertUser = db.prepare(`
    INSERT INTO users (
      id, username, name, role, group_id, group_ids_json, language, theme,
      password_hash, password_change_forbidden, is_blocked, is_root,
      can_manage_super_admins, extra_json
    ) VALUES (
      @id, @username, @name, @role, @group_id, @group_ids_json, @language, @theme,
      @password_hash, @password_change_forbidden, @is_blocked, @is_root,
      @can_manage_super_admins, @extra_json
    )
    ON CONFLICT(id) DO UPDATE SET
      username = excluded.username,
      name = excluded.name,
      role = excluded.role,
      group_id = excluded.group_id,
      group_ids_json = excluded.group_ids_json,
      language = excluded.language,
      theme = excluded.theme,
      password_hash = excluded.password_hash,
      password_change_forbidden = excluded.password_change_forbidden,
      is_blocked = excluded.is_blocked,
      is_root = excluded.is_root,
      can_manage_super_admins = excluded.can_manage_super_admins,
      extra_json = excluded.extra_json
  `);
  for (const u of users) {
    upsertUser.run(serializeUserRow(u));
  }

  deleteMissingIds(db, 'groups', 'id', groups.map((g) => g.id));
  const upsertGroup = db.prepare(`
    INSERT INTO groups (
      id, name, parent_id, role, description, created_at,
      category_permissions_json, users_json, extra_json
    ) VALUES (
      @id, @name, @parent_id, @role, @description, @created_at,
      @category_permissions_json, @users_json, @extra_json
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      parent_id = excluded.parent_id,
      role = excluded.role,
      description = excluded.description,
      created_at = excluded.created_at,
      category_permissions_json = excluded.category_permissions_json,
      users_json = excluded.users_json,
      extra_json = excluded.extra_json
  `);
  for (const g of groups) {
    upsertGroup.run(serializeGroupRow(g));
  }

  deleteMissingIds(db, 'categories', 'id', categories.map((c) => c.id));
  const upsertCat = db.prepare(`
    INSERT INTO categories (
      id, name, parent_id, description, sort_order, created_at, extra_json
    ) VALUES (
      @id, @name, @parent_id, @description, @sort_order, @created_at, @extra_json
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      parent_id = excluded.parent_id,
      description = excluded.description,
      sort_order = excluded.sort_order,
      created_at = excluded.created_at,
      extra_json = excluded.extra_json
  `);
  for (const c of categories) {
    upsertCat.run(serializeCategoryRow(c));
  }

  deleteMissingIds(db, 'maps', 'id', maps.map((m) => m.id));
  const upsertMapStmt = db.prepare(`
    INSERT INTO maps (
      id, name, slug, file_name, category_id, group_id, revision,
      created_at, updated_at, background_json, nodes_json, links_json,
      notes_json, zones_json, extra_json
    ) VALUES (
      @id, @name, @slug, @file_name, @category_id, @group_id, @revision,
      @created_at, @updated_at, @background_json, @nodes_json, @links_json,
      @notes_json, @zones_json, @extra_json
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      slug = excluded.slug,
      file_name = excluded.file_name,
      category_id = excluded.category_id,
      group_id = excluded.group_id,
      revision = excluded.revision,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      background_json = excluded.background_json,
      nodes_json = excluded.nodes_json,
      links_json = excluded.links_json,
      notes_json = excluded.notes_json,
      zones_json = excluded.zones_json,
      extra_json = excluded.extra_json
  `);
  for (const m of maps) {
    upsertMapStmt.run(serializeMapRow(m));
  }

  deleteMissingIds(db, 'devices', 'id', devices.map((d) => d.id));
  const upsertDevice = db.prepare(`
    INSERT INTO devices (
      id, name, short_name, ip, type, shape, group_id, status,
      ping_enabled, disable_port_monitoring, source, category_override, extra_json
    ) VALUES (
      @id, @name, @short_name, @ip, @type, @shape, @group_id, @status,
      @ping_enabled, @disable_port_monitoring, @source, @category_override, @extra_json
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      short_name = excluded.short_name,
      ip = excluded.ip,
      type = excluded.type,
      shape = excluded.shape,
      group_id = excluded.group_id,
      status = excluded.status,
      ping_enabled = excluded.ping_enabled,
      disable_port_monitoring = excluded.disable_port_monitoring,
      source = excluded.source,
      category_override = excluded.category_override,
      extra_json = excluded.extra_json
  `);
  for (const d of devices) {
    upsertDevice.run(serializeDeviceRow(d));
  }

  if (state.settings) {
    db.prepare(`
      INSERT INTO settings (key, value_json)
      VALUES ('global', ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `).run(JSON.stringify(state.settings));
  }
}

export function loadCoreState(
  defaultSettings: GlobalSettings,
  db: Database.Database = getSqliteDb()
): CoreDatabaseState {
  const userRows = db.prepare('SELECT * FROM users ORDER BY rowid ASC').all();
  const groupRows = db.prepare('SELECT * FROM groups ORDER BY rowid ASC').all();
  const categoryRows = db.prepare('SELECT * FROM categories ORDER BY COALESCE(sort_order, 2147483647) ASC, rowid ASC').all();
  const mapRows = db.prepare('SELECT * FROM maps ORDER BY rowid ASC').all();
  const deviceRows = db.prepare('SELECT * FROM devices ORDER BY rowid ASC').all();
  const settingsRow = db.prepare("SELECT value_json FROM settings WHERE key = 'global'").get() as { value_json: string } | undefined;

  return {
    users: userRows.map(deserializeUserRow),
    groups: groupRows.map(deserializeGroupRow),
    mapCategories: categoryRows.map(deserializeCategoryRow),
    maps: mapRows.map(deserializeMapRow),
    devices: deviceRows.map(deserializeDeviceRow),
    settings: settingsRow
      ? safeJsonParse<GlobalSettings>(settingsRow.value_json, defaultSettings)
      : JSON.parse(JSON.stringify(defaultSettings)),
  };
}

export function saveCoreState(
  state: CoreDatabaseState,
  db: Database.Database = getSqliteDb()
): void {
  const tx = db.transaction((payload: CoreDatabaseState) => {
    writeCoreStateInCurrentTx(db, payload);
  });
  tx(state);
}

// ---------- Sessions ----------

export function writeSessionsInCurrentTx(
  db: Database.Database,
  sessions: Map<string, PersistedSessionItem>
): void {
  db.exec('DELETE FROM sessions');
  const stmt = db.prepare(`
    INSERT INTO sessions (
      token, user_id, user_json, created_at, last_activity_at,
      expires_at, ip, token_prefix, login_at, user_agent
    ) VALUES (
      @token, @user_id, @user_json, @created_at, @last_activity_at,
      @expires_at, @ip, @token_prefix, @login_at, @user_agent
    )
  `);
  for (const [token, item] of sessions.entries()) {
    if (!token || !item?.user?.id) continue;
    stmt.run({
      token,
      user_id: item.user.id,
      user_json: JSON.stringify(item.user),
      created_at: item.createdAt,
      last_activity_at: item.lastActivityAt,
      expires_at: item.expiresAt ?? null,
      ip: item.ip ?? null,
      token_prefix: item.tokenPrefix ?? token.slice(0, 10),
      login_at: item.loginAt ?? new Date(item.createdAt).toISOString(),
      user_agent: item.userAgent ?? null,
    });
  }
}

export function loadSessionsFromSqlite(
  db: Database.Database = getSqliteDb()
): Map<string, PersistedSessionItem> {
  const rows = db.prepare('SELECT * FROM sessions').all() as any[];
  const result = new Map<string, PersistedSessionItem>();
  for (const row of rows) {
    const user = safeJsonParse<User | null>(row.user_json, null);
    if (!row.token || !user || !user.id) continue;
    result.set(row.token, {
      user,
      createdAt: Number(row.created_at),
      lastActivityAt: Number(row.last_activity_at),
      expiresAt: row.expires_at !== null && row.expires_at !== undefined ? Number(row.expires_at) : null,
      ip: row.ip ?? undefined,
      tokenPrefix: row.token_prefix ?? undefined,
      loginAt: row.login_at ?? undefined,
      userAgent: row.user_agent ?? undefined,
    });
  }
  return result;
}

export function saveSessionsToSqlite(
  sessions: Map<string, PersistedSessionItem>,
  db: Database.Database = getSqliteDb()
): void {
  const tx = db.transaction((items: Map<string, PersistedSessionItem>) => {
    writeSessionsInCurrentTx(db, items);
  });
  tx(sessions);
}

// ---------- IP Whitelist & Blacklist ----------

export function writeIpWhitelistInCurrentTx(
  db: Database.Database,
  entries: IpWhitelistEntry[]
): void {
  db.exec('DELETE FROM ip_whitelist');
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO ip_whitelist (ip, added_at, added_by, comment)
    VALUES (@ip, @added_at, @added_by, @comment)
  `);
  for (const item of entries) {
    if (!item?.ip) continue;
    stmt.run({
      ip: item.ip,
      added_at: item.addedAt || new Date().toISOString(),
      added_by: item.addedBy || '',
      comment: item.comment || '',
    });
  }
}

export function loadIpWhitelistFromSqlite(
  db: Database.Database = getSqliteDb()
): IpWhitelistEntry[] {
  const rows = db.prepare('SELECT * FROM ip_whitelist ORDER BY rowid ASC').all() as any[];
  return rows.map((r) => ({
    ip: r.ip,
    addedAt: r.added_at,
    addedBy: r.added_by || '',
    comment: r.comment || '',
  }));
}

export function saveIpWhitelistToSqlite(
  entries: IpWhitelistEntry[],
  db: Database.Database = getSqliteDb()
): void {
  const tx = db.transaction((list: IpWhitelistEntry[]) => {
    writeIpWhitelistInCurrentTx(db, list);
  });
  tx(entries);
}

export function writeIpBlacklistInCurrentTx(
  db: Database.Database,
  entries: IpBlacklistEntry[]
): void {
  db.exec('DELETE FROM ip_blacklist');
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO ip_blacklist (ip, added_at, added_by, expires_at, reason)
    VALUES (@ip, @added_at, @added_by, @expires_at, @reason)
  `);
  for (const item of entries) {
    if (!item?.ip) continue;
    stmt.run({
      ip: item.ip,
      added_at: item.addedAt || new Date().toISOString(),
      added_by: item.addedBy || '',
      expires_at: item.expiresAt ?? null,
      reason: item.reason || '',
    });
  }
}

export function loadIpBlacklistFromSqlite(
  db: Database.Database = getSqliteDb()
): IpBlacklistEntry[] {
  const rows = db.prepare('SELECT * FROM ip_blacklist ORDER BY rowid ASC').all() as any[];
  return rows.map((r) => ({
    ip: r.ip,
    addedAt: r.added_at,
    addedBy: r.added_by || '',
    expiresAt: r.expires_at ?? null,
    reason: r.reason || '',
  }));
}

export function saveIpBlacklistToSqlite(
  entries: IpBlacklistEntry[],
  db: Database.Database = getSqliteDb()
): void {
  const tx = db.transaction((list: IpBlacklistEntry[]) => {
    writeIpBlacklistInCurrentTx(db, list);
  });
  tx(entries);
}

// ---------- Ping Logs & Audit Logs ----------

export function insertPingLogsInCurrentTx(
  db: Database.Database,
  entries: LogEntry[]
): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO ping_logs (
      id, type, timestamp, timestamp_ms, user_name, message, level,
      device_id, device_name, ip, details_json
    ) VALUES (
      @id, @type, @timestamp, @timestamp_ms, @user_name, @message, @level,
      @device_id, @device_name, @ip, @details_json
    )
  `);
  for (const entry of entries) {
    if (!entry?.id) continue;
    stmt.run(serializeLogRow({ ...entry, type: 'ping' }));
  }
}

export function insertPingLog(
  entry: LogEntry,
  db: Database.Database = getSqliteDb()
): void {
  if (!entry?.id) return;
  db.prepare(`
    INSERT OR REPLACE INTO ping_logs (
      id, type, timestamp, timestamp_ms, user_name, message, level,
      device_id, device_name, ip, details_json
    ) VALUES (
      @id, @type, @timestamp, @timestamp_ms, @user_name, @message, @level,
      @device_id, @device_name, @ip, @details_json
    )
  `).run(serializeLogRow({ ...entry, type: 'ping' }));
}

export function loadPingLogsFromSqlite(
  limit = 10000,
  db: Database.Database = getSqliteDb()
): LogEntry[] {
  const rows = db
    .prepare('SELECT * FROM ping_logs ORDER BY timestamp_ms DESC, rowid DESC LIMIT ?')
    .all(limit);
  return rows.map(deserializeLogRow);
}

export function replacePingLogs(
  entries: LogEntry[],
  db: Database.Database = getSqliteDb()
): void {
  const tx = db.transaction((list: LogEntry[]) => {
    db.exec('DELETE FROM ping_logs');
    if (list.length > 0) {
      insertPingLogsInCurrentTx(db, list);
    }
  });
  tx(entries);
}

export function replaceAuditLogs(
  entries: LogEntry[],
  db: Database.Database = getSqliteDb()
): void {
  const tx = db.transaction((list: LogEntry[]) => {
    db.exec('DELETE FROM audit_logs');
    if (list.length > 0) {
      insertAuditLogsInCurrentTx(db, list);
    }
  });
  tx(entries);
}

export function insertAuditLogsInCurrentTx(
  db: Database.Database,
  entries: LogEntry[]
): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO audit_logs (
      id, type, timestamp, timestamp_ms, user_name, message, level,
      device_id, device_name, ip, details_json
    ) VALUES (
      @id, @type, @timestamp, @timestamp_ms, @user_name, @message, @level,
      @device_id, @device_name, @ip, @details_json
    )
  `);
  for (const entry of entries) {
    if (!entry?.id) continue;
    stmt.run(serializeLogRow(entry));
  }
}

export function insertAuditLog(
  entry: LogEntry,
  db: Database.Database = getSqliteDb()
): void {
  if (!entry?.id) return;
  db.prepare(`
    INSERT OR REPLACE INTO audit_logs (
      id, type, timestamp, timestamp_ms, user_name, message, level,
      device_id, device_name, ip, details_json
    ) VALUES (
      @id, @type, @timestamp, @timestamp_ms, @user_name, @message, @level,
      @device_id, @device_name, @ip, @details_json
    )
  `).run(serializeLogRow(entry));
}

export function loadAuditLogsFromSqlite(
  limit = 10000,
  db: Database.Database = getSqliteDb()
): LogEntry[] {
  const rows = db
    .prepare('SELECT * FROM audit_logs ORDER BY timestamp_ms DESC, rowid DESC LIMIT ?')
    .all(limit);
  return rows.map(deserializeLogRow);
}

export function prunePingLogsSql(
  cutoffMs: number,
  maxPerDevice: number,
  maxTotal: number,
  db: Database.Database = getSqliteDb()
): number {
  const tx = db.transaction(() => {
    let deleted = 0;
    const ttlRes = db.prepare('DELETE FROM ping_logs WHERE timestamp_ms < ?').run(cutoffMs);
    deleted += ttlRes.changes;

    const perDevRes = db
      .prepare(`
        DELETE FROM ping_logs
        WHERE id IN (
          SELECT id FROM (
            SELECT id,
                   ROW_NUMBER() OVER (
                     PARTITION BY COALESCE(NULLIF(device_id, ''), NULLIF(ip, ''), message)
                     ORDER BY timestamp_ms DESC, rowid DESC
                   ) AS rn
            FROM ping_logs
          )
          WHERE rn > ?
        )
      `)
      .run(maxPerDevice);
    deleted += perDevRes.changes;

    const totalRes = db
      .prepare(`
        DELETE FROM ping_logs
        WHERE id IN (
          SELECT id FROM ping_logs
          ORDER BY timestamp_ms DESC, rowid DESC
          LIMIT -1 OFFSET ?
        )
      `)
      .run(maxTotal);
    deleted += totalRes.changes;

    return deleted;
  });

  return tx();
}

export function pruneAuditLogsSql(
  cutoffMs: number,
  maxTotal: number,
  db: Database.Database = getSqliteDb()
): number {
  const tx = db.transaction(() => {
    let deleted = 0;
    const ttlRes = db.prepare('DELETE FROM audit_logs WHERE timestamp_ms < ?').run(cutoffMs);
    deleted += ttlRes.changes;

    const totalRes = db
      .prepare(`
        DELETE FROM audit_logs
        WHERE id IN (
          SELECT id FROM audit_logs
          ORDER BY timestamp_ms DESC, rowid DESC
          LIMIT -1 OFFSET ?
        )
      `)
      .run(maxTotal);
    deleted += totalRes.changes;

    return deleted;
  });

  return tx();
}

export function getTelemetryCache<T = any>(
  key: string,
  db: Database.Database = getSqliteDb()
): { payload: T; updatedAt: string } | null {
  const row = db
    .prepare('SELECT payload, updated_at FROM telemetry_cache WHERE key = ?')
    .get(key) as { payload: string; updated_at: string } | undefined;
  if (!row) return null;
  try {
    return {
      payload: JSON.parse(row.payload) as T,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

export function setTelemetryCache(
  key: string,
  payload: unknown,
  db: Database.Database = getSqliteDb(),
  updatedAt: string = new Date().toISOString()
): void {
  const serialized = JSON.stringify(payload);
  db.prepare(`
    INSERT OR REPLACE INTO telemetry_cache (key, payload, updated_at)
    VALUES (?, ?, ?)
  `).run(key, serialized, updatedAt);
}
