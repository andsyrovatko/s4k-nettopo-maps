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
import {
  CoreDatabaseState,
  IpBlacklistEntry,
  IpWhitelistEntry,
  PersistedSessionItem,
  insertAuditLogsInCurrentTx,
  insertPingLogsInCurrentTx,
  isSqliteEmpty,
  getTelemetryCache,
  setTelemetryCache,
  writeCoreStateInCurrentTx,
  writeIpBlacklistInCurrentTx,
  writeIpWhitelistInCurrentTx,
  writeSessionsInCurrentTx,
} from './db';

export interface MigrationSummary {
  sourceDbFile: string | null;
  usersCount: number;
  groupsCount: number;
  categoriesCount: number;
  mapsCount: number;
  mapFilesCount: number;
  devicesCount: number;
  sessionsCount: number;
  whitelistCount: number;
  blacklistCount: number;
  pingLogsCount: number;
  auditLogsCount: number;
  renamedFilesCount: number;
}

function getJsonFilesRecursive(dir: string): string[] {
  let results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      results = results.concat(getJsonFilesRecursive(fullPath));
    } else if (
      dirent.isFile() &&
      dirent.name.endsWith('.json') &&
      !dirent.name.endsWith('.migrated.bak') &&
      !dirent.name.startsWith('.')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

function slugifySafe(text: string): string {
  return (text || 'map')
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w\u0400-\u04FF-]+/g, '')
    .replace(/--+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '') || 'map';
}

function renameToBackup(targetPath: string): boolean {
  try {
    if (!fs.existsSync(targetPath)) return false;
    let bakPath = `${targetPath}.migrated.bak`;
    if (fs.existsSync(bakPath)) {
      bakPath = `${targetPath}.migrated.bak.${Date.now()}`;
    }
    fs.renameSync(targetPath, bakPath);
    return true;
  } catch (renameErr) {
    console.warn(`[SQLite Migration] Warning: could not rename ${targetPath} to .migrated.bak:`, renameErr);
    return false;
  }
}

function migrateTelemetryCacheFromJson(dataDir: string, sqliteDb: Database.Database): void {
  const entries: Array<{ key: 'network_index' | 'ports_status'; filename: string }> = [
    { key: 'network_index', filename: 'network_index.json' },
    { key: 'ports_status', filename: 'ports_status.json' },
  ];

  const pending: Array<{ key: string; filePath: string; payload: unknown; updatedAt: string }> = [];
  for (const item of entries) {
    const filePath = path.join(dataDir, item.filename);
    if (!fs.existsSync(filePath)) continue;
    if (getTelemetryCache(item.key, sqliteDb) !== null) continue;

    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (!raw.trim()) continue;
      const parsed = JSON.parse(raw);
      const updatedAt =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString();
      pending.push({ key: item.key, filePath, payload: parsed, updatedAt });
    } catch (err) {
      console.error(`[SQLite Migration] Failed reading ${item.filename}:`, err);
    }
  }

  if (pending.length === 0) return;

  const tx = sqliteDb.transaction(() => {
    for (const item of pending) {
      setTelemetryCache(item.key, item.payload, sqliteDb, item.updatedAt);
    }
  });
  tx();

  let renamedCount = 0;
  for (const item of pending) {
    if (renameToBackup(item.filePath)) {
      renamedCount++;
    }
  }

  console.log(
    `[SQLite Migration] Migrated telemetry cache keys (${pending.map((p) => p.key).join(', ')}) -> data/nettopo.db; renamed ${renamedCount} legacy file(s) to *.migrated.bak.`
  );
}

export function migrateFromJsonIfNeeded(options: {
  dataDir: string;
  demoMode: boolean;
  sqliteDb: Database.Database;
  defaultSettings: GlobalSettings;
  defaultCategories: MapCategory[];
  normalizeMapFn?: (m: NetworkMap) => NetworkMap;
}): MigrationSummary | null {
  const { dataDir, demoMode, sqliteDb, defaultSettings, defaultCategories, normalizeMapFn } = options;

  if (demoMode) return null;

  // Migrate legacy telemetry cache files independently so existing SQLite DBs also pick them up
  migrateTelemetryCacheFromJson(dataDir, sqliteDb);

  if (!isSqliteEmpty(sqliteDb)) return null;

  // 1. Discover main database JSON in priority order
  const candidatePaths = [
    path.join(dataDir, 'nettopo_maps.json'),
    path.join(dataDir, 'nettopo_maps.json.def'),
  ];

  const chosenMainPath = candidatePaths.find((p) => fs.existsSync(p)) || null;
  const isDefSource = Boolean(chosenMainPath && chosenMainPath.endsWith('.def'));

  let mainJson: any = {};
  if (chosenMainPath) {
    const rawMain = fs.readFileSync(chosenMainPath, 'utf-8');
    mainJson = rawMain.trim() ? JSON.parse(rawMain) : {};
  }

  // Deduplicate core records defensively in case legacy JSON contained duplicate entries
  const usersById = new Map<string, User>();
  const seenUsernames = new Set<string>();
  for (const u of (Array.isArray(mainJson.users) ? mainJson.users : []) as User[]) {
    if (!u?.id || !u?.username) continue;
    const uname = u.username.toLowerCase();
    if (seenUsernames.has(uname)) continue;
    seenUsernames.add(uname);
    usersById.set(u.id, u);
  }

  const groupsById = new Map<string, Group>();
  for (const g of (Array.isArray(mainJson.groups) ? mainJson.groups : []) as Group[]) {
    if (g?.id) groupsById.set(g.id, g);
  }

  const categoriesById = new Map<string, MapCategory>();
  const rawCats =
    Array.isArray(mainJson.mapCategories) && mainJson.mapCategories.length > 0
      ? mainJson.mapCategories
      : defaultCategories;
  for (const c of rawCats as MapCategory[]) {
    if (c?.id) categoriesById.set(c.id, c);
  }

  const devicesById = new Map<string, Device>();
  for (const d of (Array.isArray(mainJson.devices) ? mainJson.devices : []) as Device[]) {
    if (d?.id) devicesById.set(d.id, d);
  }

  const mapsById = new Map<string, NetworkMap>();
  for (const m of (Array.isArray(mainJson.maps) ? mainJson.maps : []) as NetworkMap[]) {
    if (m?.id) {
      mapsById.set(m.id, normalizeMapFn ? normalizeMapFn(m) : m);
    }
  }

  // 2. Import per-category / per-map files from data/maps/**/*.json
  const mapsDir = path.join(dataDir, 'maps');
  const mapFiles = getJsonFilesRecursive(mapsDir);
  const importedMapFilePaths: string[] = [];
  for (const file of mapFiles) {
    try {
      const rawMap = fs.readFileSync(file, 'utf-8');
      if (!rawMap.trim()) continue;
      const parsedMap = JSON.parse(rawMap) as NetworkMap;
      if (parsedMap && parsedMap.id) {
        parsedMap.slug = parsedMap.slug || slugifySafe(parsedMap.name);
        parsedMap.fileName = parsedMap.fileName || `${parsedMap.slug}.json`;
        mapsById.set(parsedMap.id, normalizeMapFn ? normalizeMapFn(parsedMap) : parsedMap);
        importedMapFilePaths.push(file);
      }
    } catch (err) {
      console.error(`[SQLite Migration] Failed parsing map file ${file}:`, err);
    }
  }

  const settings: GlobalSettings = mainJson.settings
    ? { ...defaultSettings, ...mainJson.settings }
    : JSON.parse(JSON.stringify(defaultSettings));

  // 3. Import logs (splitting mainJson.logs + data/ping-logs.json)
  const pingLogsById = new Map<string, LogEntry>();
  const auditLogsById = new Map<string, LogEntry>();

  const pingLogsPath = path.join(dataDir, 'ping-logs.json');
  let hasPingLogsFile = false;
  if (fs.existsSync(pingLogsPath)) {
    try {
      const raw = fs.readFileSync(pingLogsPath, 'utf-8');
      const parsed = raw.trim() ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        hasPingLogsFile = true;
        for (const entry of parsed as LogEntry[]) {
          if (entry?.id) pingLogsById.set(entry.id, { ...entry, type: 'ping' });
        }
      }
    } catch (err) {
      console.error('[SQLite Migration] Failed reading ping-logs.json:', err);
    }
  }

  for (const entry of (Array.isArray(mainJson.logs) ? mainJson.logs : []) as LogEntry[]) {
    if (!entry?.id) continue;
    if (entry.type === 'ping') {
      if (!pingLogsById.has(entry.id)) {
        pingLogsById.set(entry.id, entry);
      }
    } else {
      auditLogsById.set(entry.id, entry);
    }
  }

  // 4. Import sessions.json
  const sessionsPath = path.join(dataDir, 'sessions.json');
  const sessionsMap = new Map<string, PersistedSessionItem>();
  let hasSessionsFile = false;
  if (fs.existsSync(sessionsPath)) {
    try {
      const raw = fs.readFileSync(sessionsPath, 'utf-8');
      const parsed = raw.trim() ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        hasSessionsFile = true;
        for (const [token, item] of Object.entries(parsed as Record<string, any>)) {
          if (!token || !item || typeof item !== 'object' || !item.user?.id) continue;
          const createdAt = typeof item.createdAt === 'number' ? item.createdAt : Date.now();
          const lastActivityAt = typeof item.lastActivityAt === 'number' ? item.lastActivityAt : createdAt;
          sessionsMap.set(token, {
            user: item.user,
            createdAt,
            lastActivityAt,
            expiresAt: typeof item.expiresAt === 'number' ? item.expiresAt : null,
            ip: item.ip,
            tokenPrefix: item.tokenPrefix || token.slice(0, 10),
            loginAt: item.loginAt || new Date(createdAt).toISOString(),
            userAgent: item.userAgent,
          });
        }
      }
    } catch (err) {
      console.error('[SQLite Migration] Failed reading sessions.json:', err);
    }
  }

  // 5. Import ip_whitelist.json & ip_blacklist.json
  const whitelistPath = path.join(dataDir, 'ip_whitelist.json');
  let whitelist: IpWhitelistEntry[] = [];
  let hasWhitelistFile = false;
  if (fs.existsSync(whitelistPath)) {
    try {
      const raw = fs.readFileSync(whitelistPath, 'utf-8');
      const parsed = raw.trim() ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        hasWhitelistFile = true;
        whitelist = parsed;
      }
    } catch (err) {
      console.error('[SQLite Migration] Failed reading ip_whitelist.json:', err);
    }
  }

  const blacklistPath = path.join(dataDir, 'ip_blacklist.json');
  let blacklist: IpBlacklistEntry[] = [];
  let hasBlacklistFile = false;
  if (fs.existsSync(blacklistPath)) {
    try {
      const raw = fs.readFileSync(blacklistPath, 'utf-8');
      const parsed = raw.trim() ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        hasBlacklistFile = true;
        blacklist = parsed;
      }
    } catch (err) {
      console.error('[SQLite Migration] Failed reading ip_blacklist.json:', err);
    }
  }

  const coreState: CoreDatabaseState = {
    users: Array.from(usersById.values()),
    groups: Array.from(groupsById.values()),
    mapCategories: Array.from(categoriesById.values()),
    maps: Array.from(mapsById.values()),
    devices: Array.from(devicesById.values()),
    settings,
  };

  const pingLogsList = Array.from(pingLogsById.values());
  const auditLogsList = Array.from(auditLogsById.values());

  // 6. Execute the ENTIRE import inside a single atomic SQLite transaction
  const runAtomicMigration = sqliteDb.transaction(() => {
    writeCoreStateInCurrentTx(sqliteDb, coreState);
    if (sessionsMap.size > 0) {
      writeSessionsInCurrentTx(sqliteDb, sessionsMap);
    }
    if (whitelist.length > 0) {
      writeIpWhitelistInCurrentTx(sqliteDb, whitelist);
    }
    if (blacklist.length > 0) {
      writeIpBlacklistInCurrentTx(sqliteDb, blacklist);
    }
    if (pingLogsList.length > 0) {
      insertPingLogsInCurrentTx(sqliteDb, pingLogsList);
    }
    if (auditLogsList.length > 0) {
      insertAuditLogsInCurrentTx(sqliteDb, auditLogsList);
    }
  });

  runAtomicMigration();

  // 7. ONLY AFTER the SQLite transaction commits, rename migrated JSON files and legacy maps dir to *.migrated.bak
  // Never rename .def template files and never delete originals.
  const pathsToBackup: string[] = [];
  if (chosenMainPath && !isDefSource) {
    pathsToBackup.push(chosenMainPath);
  }
  const legacyMapsDbPath = path.join(dataDir, 'maps_db.json');
  if (fs.existsSync(legacyMapsDbPath)) {
    pathsToBackup.push(legacyMapsDbPath);
  }
  if (fs.existsSync(mapsDir)) {
    pathsToBackup.push(mapsDir);
  }
  if (hasSessionsFile) pathsToBackup.push(sessionsPath);
  if (hasWhitelistFile) pathsToBackup.push(whitelistPath);
  if (hasBlacklistFile) pathsToBackup.push(blacklistPath);
  if (hasPingLogsFile) pathsToBackup.push(pingLogsPath);

  let renamedFilesCount = 0;
  for (const targetPath of pathsToBackup) {
    if (renameToBackup(targetPath)) {
      renamedFilesCount++;
    }
  }

  const summary: MigrationSummary = {
    sourceDbFile: chosenMainPath ? path.basename(chosenMainPath) : null,
    usersCount: coreState.users.length,
    groupsCount: coreState.groups.length,
    categoriesCount: coreState.mapCategories.length,
    mapsCount: coreState.maps.length,
    mapFilesCount: importedMapFilePaths.length,
    devicesCount: coreState.devices.length,
    sessionsCount: sessionsMap.size,
    whitelistCount: whitelist.length,
    blacklistCount: blacklist.length,
    pingLogsCount: pingLogsList.length,
    auditLogsCount: auditLogsList.length,
    renamedFilesCount,
  };

  console.log(
    `[SQLite Migration] Migrated (${summary.sourceDbFile || 'empty'}) -> data/nettopo.db: ` +
      `${summary.usersCount} users, ${summary.groupsCount} groups, ${summary.categoriesCount} categories, ` +
      `${summary.mapsCount} maps (${summary.mapFilesCount} map files), ${summary.devicesCount} devices, ` +
      `${summary.sessionsCount} sessions, ${summary.whitelistCount} whitelist, ${summary.blacklistCount} blacklist, ` +
      `${summary.pingLogsCount} ping logs, ${summary.auditLogsCount} audit logs. ` +
      `Renamed ${summary.renamedFilesCount} legacy JSON files to *.migrated.bak.`
  );

  return summary;
}
