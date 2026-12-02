import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  closeDb,
  getDb,
  getSettingValue,
  getSqliteDbPath,
  isDatabaseRestoring,
  reopenDb,
  setDatabaseRestoring,
  setSettingValue,
} from './db';

export interface BackupConfig {
  enabled: boolean;
  intervalHours: number;
  retentionCount: number;
}

export interface BackupFileInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BackupServiceOptions {
  backupsDir: string;
  dbPath: string;
  demoMode: boolean;
  log: (
    level: 'info' | 'warn' | 'error' | 'success',
    message: string,
    user?: string,
    details?: Record<string, any>
  ) => void;
  onBeforeSwap?: () => void;
  onAfterRestore?: () => void;
}

export class BackupServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'BackupServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const BACKUP_SETTINGS_KEY = 'backup_config';
const SAFE_BACKUP_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\.db$/;
const SQLITE_MAGIC_HEADER = Buffer.from('SQLite format 3\0', 'ascii');
const REQUIRED_CORE_TABLES = ['maps', 'devices', 'users'] as const;
const MAX_SAFE_INTERVAL_MS = 2_000_000_000; // Stay safely below Node.js 32-bit signed int timer limit (2,147,483,647 ms)

let configuredOptions: BackupServiceOptions | null = null;
let backupIntervalTimer: NodeJS.Timeout | null = null;
let lastScheduledRunAt = Date.now();
let backupQueue: Promise<unknown> = Promise.resolve();

function getOptions(): BackupServiceOptions {
  if (!configuredOptions) {
    throw new Error('Backup service has not been configured');
  }
  return configuredOptions;
}

export function configureBackupService(options: BackupServiceOptions): void {
  configuredOptions = options;
  if (!options.demoMode && options.backupsDir && !fs.existsSync(options.backupsDir)) {
    fs.mkdirSync(options.backupsDir, { recursive: true });
  }
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.floor(num);
  return Math.max(min, Math.min(max, rounded));
}

function getEnvBackupDefaults(): BackupConfig {
  const rawEnabled = process.env.BACKUP_ENABLED?.trim().toLowerCase();
  const enabled = rawEnabled !== 'false' && rawEnabled !== '0';
  const intervalHours = clampInt(process.env.BACKUP_INTERVAL_HOURS, 1, 720, 24);
  const retentionCount = clampInt(process.env.BACKUP_RETENTION_COUNT, 1, 100, 7);
  return { enabled, intervalHours, retentionCount };
}

export function getBackupConfig(): BackupConfig {
  const envDefaults = getEnvBackupDefaults();
  if (configuredOptions?.demoMode) {
    return envDefaults;
  }

  let override: Partial<BackupConfig> | null = null;
  try {
    override = getSettingValue<Partial<BackupConfig>>(BACKUP_SETTINGS_KEY);
  } catch {
    override = null;
  }

  if (!override || typeof override !== 'object') {
    return envDefaults;
  }

  const enabled =
    typeof override.enabled === 'boolean' ? override.enabled : envDefaults.enabled;
  const intervalHours =
    typeof override.intervalHours === 'number' &&
    Number.isInteger(override.intervalHours) &&
    override.intervalHours >= 1 &&
    override.intervalHours <= 720
      ? override.intervalHours
      : envDefaults.intervalHours;
  const retentionCount =
    typeof override.retentionCount === 'number' &&
    Number.isInteger(override.retentionCount) &&
    override.retentionCount >= 1 &&
    override.retentionCount <= 100
      ? override.retentionCount
      : envDefaults.retentionCount;

  return { enabled, intervalHours, retentionCount };
}

export function saveBackupConfig(input: Partial<BackupConfig>): BackupConfig {
  const opts = getOptions();
  if (opts.demoMode) {
    throw new BackupServiceError(403, 'ERR_DEMO_READ_ONLY', 'Modifications are disabled in Live Demo mode.');
  }

  const current = getBackupConfig();
  const nextEnabled = input.enabled !== undefined ? input.enabled : current.enabled;
  const nextInterval =
    input.intervalHours !== undefined ? Number(input.intervalHours) : current.intervalHours;
  const nextRetention =
    input.retentionCount !== undefined ? Number(input.retentionCount) : current.retentionCount;

  if (typeof nextEnabled !== 'boolean') {
    throw new BackupServiceError(400, 'ERR_BACKUP_INVALID_CONFIG', 'Backup enabled flag must be a boolean.');
  }
  if (!Number.isInteger(nextInterval) || nextInterval < 1 || nextInterval > 720) {
    throw new BackupServiceError(
      400,
      'ERR_BACKUP_INVALID_CONFIG',
      'Backup interval (hours) must be an integer between 1 and 720.'
    );
  }
  if (!Number.isInteger(nextRetention) || nextRetention < 1 || nextRetention > 100) {
    throw new BackupServiceError(
      400,
      'ERR_BACKUP_INVALID_CONFIG',
      'Backup retention count must be an integer between 1 and 100.'
    );
  }

  const normalized: BackupConfig = {
    enabled: nextEnabled,
    intervalHours: nextInterval,
    retentionCount: nextRetention,
  };

  setSettingValue(BACKUP_SETTINGS_KEY, normalized);
  rescheduleBackupTimer();
  return normalized;
}

function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`;
}

export function resolveSafeBackupPath(rawFilename: string): {
  filename: string;
  filePath: string;
  stat: fs.Stats;
} {
  const opts = getOptions();
  const filename = typeof rawFilename === 'string' ? rawFilename.trim() : '';

  if (
    !filename ||
    filename.includes('\0') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('..') ||
    path.basename(filename) !== filename ||
    !SAFE_BACKUP_FILENAME_RE.test(filename)
  ) {
    throw new BackupServiceError(400, 'ERR_BACKUP_INVALID_FILENAME', 'Invalid backup filename.');
  }

  const resolvedDir = path.resolve(opts.backupsDir);
  const candidate = path.resolve(resolvedDir, filename);
  if (!candidate.startsWith(resolvedDir + path.sep)) {
    throw new BackupServiceError(400, 'ERR_BACKUP_INVALID_FILENAME', 'Invalid backup filename.');
  }

  if (!fs.existsSync(candidate)) {
    throw new BackupServiceError(404, 'ERR_BACKUP_NOT_FOUND', 'Backup file not found.');
  }

  const lstat = fs.lstatSync(candidate);
  if (!lstat.isFile() || lstat.isSymbolicLink()) {
    throw new BackupServiceError(404, 'ERR_BACKUP_NOT_FOUND', 'Backup file not found.');
  }

  return { filename, filePath: candidate, stat: lstat };
}

export function listBackups(): BackupFileInfo[] {
  const opts = getOptions();
  if (opts.demoMode || !fs.existsSync(opts.backupsDir)) {
    return [];
  }

  const entries = fs.readdirSync(opts.backupsDir);
  const items: Array<BackupFileInfo & { mtimeMs: number }> = [];

  for (const name of entries) {
    if (!SAFE_BACKUP_FILENAME_RE.test(name)) continue;
    const fullPath = path.join(opts.backupsDir, name);
    try {
      const stat = fs.lstatSync(fullPath);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      items.push({
        filename: name,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      // Skip transient or unreadable entries
    }
  }

  items.sort((a, b) => b.mtimeMs - a.mtimeMs || b.filename.localeCompare(a.filename));
  return items.map(({ filename, sizeBytes, createdAt }) => ({
    filename,
    sizeBytes,
    createdAt,
  }));
}

function rotateRegularBackups(retentionCount: number, actor?: string): string[] {
  const opts = getOptions();
  if (!fs.existsSync(opts.backupsDir)) return [];

  const entries = fs.readdirSync(opts.backupsDir);
  const regularFiles: Array<{ filename: string; filePath: string; mtimeMs: number }> = [];

  for (const name of entries) {
    if (!/^nettopo_.*\.db$/.test(name) || !SAFE_BACKUP_FILENAME_RE.test(name)) continue;
    const fullPath = path.join(opts.backupsDir, name);
    try {
      const stat = fs.lstatSync(fullPath);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      regularFiles.push({ filename: name, filePath: fullPath, mtimeMs: stat.mtimeMs });
    } catch {
      // Ignore entry if vanished concurrently
    }
  }

  regularFiles.sort((a, b) => b.mtimeMs - a.mtimeMs || b.filename.localeCompare(a.filename));
  const toDelete = regularFiles.slice(Math.max(1, retentionCount));
  const deletedNames: string[] = [];

  for (const item of toDelete) {
    try {
      fs.unlinkSync(item.filePath);
      deletedNames.push(item.filename);
    } catch (err) {
      console.error(`Failed deleting rotated backup ${item.filename}:`, err);
    }
  }

  if (deletedNames.length > 0) {
    opts.log(
      'info',
      `Rotated old database backups: deleted ${deletedNames.length} file(s), kept newest ${retentionCount}`,
      actor || 'system',
      { deleted: deletedNames, retentionCount }
    );
  }

  return deletedNames;
}

function enqueueBackupTask<T>(task: () => Promise<T>): Promise<T> {
  const run = backupQueue.then(task, task);
  backupQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function performCreateBackup(prefix = 'nettopo', actor?: string): Promise<BackupFileInfo> {
  const opts = getOptions();
  if (opts.demoMode) {
    throw new BackupServiceError(403, 'ERR_DEMO_READ_ONLY', 'Modifications are disabled in Live Demo mode.');
  }
  if (isDatabaseRestoring()) {
    throw new BackupServiceError(503, 'ERR_DB_RESTORING', 'Database restore in progress');
  }

  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'nettopo';
  if (!fs.existsSync(opts.backupsDir)) {
    fs.mkdirSync(opts.backupsDir, { recursive: true });
  }

  const timestamp = formatBackupTimestamp(new Date());
  let filename = `${safePrefix}_${timestamp}.db`;
  if (fs.existsSync(path.join(opts.backupsDir, filename))) {
    filename = `${safePrefix}_${timestamp}_${String(Date.now() % 1000).padStart(3, '0')}.db`;
  }

  const tmpPath = path.join(opts.backupsDir, `${filename}.tmp`);
  const finalPath = path.join(opts.backupsDir, filename);

  try {
    const db = getDb();
    await db.backup(tmpPath);

    if (!fs.existsSync(tmpPath)) {
      throw new Error('Backup temporary file was not created');
    }
    const tmpStat = fs.statSync(tmpPath);
    if (tmpStat.size <= 0) {
      throw new Error('Backup file is empty (0 bytes)');
    }

    fs.renameSync(tmpPath, finalPath);
    const finalStat = fs.statSync(finalPath);

    opts.log(
      'success',
      `Created database backup: ${filename} (${finalStat.size} bytes)`,
      actor || 'system',
      { filename, sizeBytes: finalStat.size, prefix: safePrefix }
    );

    if (safePrefix === 'nettopo') {
      const config = getBackupConfig();
      rotateRegularBackups(config.retentionCount, actor);
    }

    return {
      filename,
      sizeBytes: finalStat.size,
      createdAt: finalStat.mtime.toISOString(),
    };
  } catch (err: any) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore cleanup errors
    }

    if (!isDatabaseRestoring()) {
      opts.log(
        'error',
        `Database backup failed (${filename}): ${err?.message || 'Unknown error'}`,
        actor || 'system',
        { filename, prefix: safePrefix }
      );
    }
    throw err;
  }
}

export function createBackup(prefix = 'nettopo', actor?: string): Promise<BackupFileInfo> {
  return enqueueBackupTask(() => performCreateBackup(prefix, actor));
}

function validateSqliteBackupFile(sourceDbPath: string): void {
  if (!sourceDbPath || !fs.existsSync(sourceDbPath)) {
    throw new BackupServiceError(400, 'ERR_BACKUP_INVALID_DB', 'Uploaded database file does not exist.');
  }

  const stat = fs.lstatSync(sourceDbPath);
  if (!stat.isFile() || stat.size < 100) {
    throw new BackupServiceError(400, 'ERR_BACKUP_INVALID_DB', 'Invalid SQLite database file size.');
  }

  const headerBuf = Buffer.alloc(SQLITE_MAGIC_HEADER.length);
  const fd = fs.openSync(sourceDbPath, 'r');
  try {
    const bytesRead = fs.readSync(fd, headerBuf, 0, SQLITE_MAGIC_HEADER.length, 0);
    if (bytesRead < SQLITE_MAGIC_HEADER.length || !headerBuf.equals(SQLITE_MAGIC_HEADER)) {
      throw new BackupServiceError(
        400,
        'ERR_BACKUP_INVALID_DB',
        'Invalid database file: missing SQLite format 3 header.'
      );
    }
  } finally {
    fs.closeSync(fd);
  }

  let tempDb: Database.Database | null = null;
  try {
    tempDb = new Database(sourceDbPath, { readonly: true, fileMustExist: true });
    const integrity = tempDb.pragma('integrity_check') as Array<{ integrity_check?: string }>;
    const ok =
      Array.isArray(integrity) &&
      integrity.length === 1 &&
      String(integrity[0]?.integrity_check || '').toLowerCase() === 'ok';
    if (!ok) {
      throw new BackupServiceError(
        400,
        'ERR_BACKUP_INVALID_DB',
        'Database integrity check failed.'
      );
    }

    const tableRows = tempDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('maps', 'devices', 'users')")
      .all() as Array<{ name: string }>;
    const existingTables = new Set(tableRows.map((r) => r.name));
    const missing = REQUIRED_CORE_TABLES.filter((t) => !existingTables.has(t));
    if (missing.length > 0) {
      throw new BackupServiceError(
        400,
        'ERR_BACKUP_INVALID_DB',
        `Invalid database schema: missing required tables (${missing.join(', ')}).`
      );
    }
  } catch (err) {
    if (err instanceof BackupServiceError) throw err;
    throw new BackupServiceError(
      400,
      'ERR_BACKUP_INVALID_DB',
      `Failed validating SQLite backup file: ${(err as Error)?.message || 'corrupt database'}`
    );
  } finally {
    if (tempDb) {
      try {
        tempDb.close();
      } catch {
        // Ignore close errors on temp validation handle
      }
    }
  }
}

export async function restoreDatabaseFromFile(
  sourceDbPath: string,
  actor?: string,
  sourceLabel?: string
): Promise<{ success: true; preRestoreBackup: BackupFileInfo }> {
  const opts = getOptions();
  if (opts.demoMode) {
    throw new BackupServiceError(403, 'ERR_DEMO_READ_ONLY', 'Modifications are disabled in Live Demo mode.');
  }
  if (isDatabaseRestoring()) {
    throw new BackupServiceError(503, 'ERR_DB_RESTORING', 'Database restore in progress');
  }

  // Step A: Validate source file BEFORE touching live database
  validateSqliteBackupFile(sourceDbPath);

  // Step B: Create pre-restore safety snapshot of the live database
  const preRestoreBackup = await createBackup('pre_restore', actor);

  // Step C: Atomic WAL-safe swap
  const liveDbPath = getSqliteDbPath() || opts.dbPath;
  const restoreTmpPath = `${liveDbPath}.restore.tmp`;
  const displaySource = sourceLabel || path.basename(sourceDbPath);

  setDatabaseRestoring(true);
  try {
    opts.onBeforeSwap?.();
    closeDb();

    for (const sidecarPath of [`${liveDbPath}-wal`, `${liveDbPath}-shm`]) {
      if (fs.existsSync(sidecarPath)) {
        fs.unlinkSync(sidecarPath);
      }
    }

    fs.copyFileSync(sourceDbPath, restoreTmpPath);
    fs.renameSync(restoreTmpPath, liveDbPath);

    reopenDb(liveDbPath);
    opts.onAfterRestore?.();
  } catch (err: any) {
    try {
      if (fs.existsSync(restoreTmpPath)) {
        fs.unlinkSync(restoreTmpPath);
      }
    } catch {
      // Ignore cleanup errors
    }
    try {
      reopenDb(liveDbPath);
    } catch (reopenErr) {
      console.error('Failed reopening SQLite DB after restore error:', reopenErr);
    }
    setDatabaseRestoring(false);
    opts.log(
      'error',
      `Database restore failed from ${displaySource}: ${err?.message || 'Unknown error'}`,
      actor || 'system',
      { source: displaySource, preRestoreBackup: preRestoreBackup.filename }
    );
    throw err;
  } finally {
    setDatabaseRestoring(false);
  }

  opts.log(
    'success',
    `Restored SQLite database from ${displaySource} (pre-restore snapshot: ${preRestoreBackup.filename})`,
    actor || 'system',
    { source: displaySource, preRestoreBackup: preRestoreBackup.filename }
  );

  return { success: true, preRestoreBackup };
}

function runScheduledBackup(): void {
  if (isDatabaseRestoring()) return;
  createBackup('nettopo', 'system').catch((err) => {
    console.error('Scheduled database backup failed:', err);
  });
}

export function stopBackupScheduler(): void {
  if (backupIntervalTimer) {
    clearInterval(backupIntervalTimer);
    backupIntervalTimer = null;
  }
}

export function rescheduleBackupTimer(): void {
  stopBackupScheduler();
  if (!configuredOptions || configuredOptions.demoMode) {
    return;
  }

  const config = getBackupConfig();
  if (!config.enabled) {
    return;
  }

  const intervalMs = Math.max(1, config.intervalHours) * 60 * 60 * 1000;
  lastScheduledRunAt = Date.now();

  if (intervalMs <= MAX_SAFE_INTERVAL_MS) {
    backupIntervalTimer = setInterval(runScheduledBackup, intervalMs);
  } else {
    // Poll hourly when interval exceeds Node.js 32-bit timer cap (~596.5h)
    backupIntervalTimer = setInterval(() => {
      if (Date.now() - lastScheduledRunAt >= intervalMs) {
        lastScheduledRunAt = Date.now();
        runScheduledBackup();
      }
    }, 60 * 60 * 1000);
  }
}

export function startBackupScheduler(): void {
  rescheduleBackupTimer();
}
