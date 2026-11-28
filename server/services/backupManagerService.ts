import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeTechnicalLog } from './loggerService.ts';

export const BACKUP_CONFIG_SETTING_KEY = 'backup_pro_config';

export type BackupSyncStatus = 'synced' | 'failed' | 'disabled' | 'pending' | 'unavailable';
export type BackupIntegrityStatus = 'ok' | 'error' | 'unknown';
export type BackupSnapshotType = 'auto' | 'safety' | 'manual' | 'airbag';

export interface BackupScheduleConfig {
  enabled: boolean;
  times: string[]; // Format HH:mm en heure locale serveur (ex. ["03:00", "14:00"])
  daysOfWeek: number[]; // 0 (Dimanche) .. 6 (Samedi)
  lastRunSlot?: string | null;
}

export interface BackupLocalConfig {
  retentionDays: number;
  keepMonthlyArchive: boolean;
  skipIfUnchanged: boolean;
  airbagEnabled: boolean;
}

export interface BackupNextcloudConfig {
  enabled: boolean;
  url: string;
  remoteFolder: string;
  username: string;
  appPassword?: string;
  retentionDays: number;
  keepMonthlyArchive: boolean;
  lastSyncStatus?: 'synced' | 'failed' | 'disabled' | null;
  lastSyncAt?: string | null;
  lastSyncError?: string | null;
}

export interface BackupMirrorConfig {
  enabled: boolean;
  path: string;
  lastStatus?: 'synced' | 'unavailable' | 'failed' | 'disabled' | null;
  lastSyncAt?: string | null;
  lastError?: string | null;
}

export interface BackupConfig {
  schedule: BackupScheduleConfig;
  local: BackupLocalConfig;
  nextcloud: BackupNextcloudConfig;
  mirror: BackupMirrorConfig;
}

export interface SanitizedNextcloudConfig extends Omit<BackupNextcloudConfig, 'appPassword'> {
  hasAppPassword: boolean;
}

export interface SanitizedBackupConfig extends Omit<BackupConfig, 'nextcloud'> {
  nextcloud: SanitizedNextcloudConfig;
}

export interface BackupSnapshotMetadata {
  relativePath: string;
  fileName: string;
  type: BackupSnapshotType;
  createdAt: string;
  sizeBytes: number;
  sha256: string | null;
  dbFingerprint: string | null;
  integrityStatus: BackupIntegrityStatus;
  integrityDetails: string | null;
  transactionCount: number | null;
  nextcloudStatus: 'synced' | 'failed' | 'disabled' | 'pending';
  nextcloudError: string | null;
  nextcloudRemotePath: string | null;
  mirrorStatus: 'synced' | 'unavailable' | 'failed' | 'disabled';
  mirrorError: string | null;
  pinned: boolean;
}

export interface BackupDestinationResult {
  status: 'synced' | 'failed' | 'disabled' | 'unavailable';
  message?: string;
  remotePath?: string;
  deletedRemoteCount?: number;
}

export interface BackupCycleResult {
  success: boolean;
  skipped?: boolean;
  reason?: string;
  localOk: boolean;
  snapshot?: BackupSnapshotMetadata;
  mirrorResult: BackupDestinationResult;
  nextcloudResult: BackupDestinationResult;
  prunedLocalCount: number;
  warnings: string[];
}

export interface MirrorAvailabilityResult {
  enabled: boolean;
  available: boolean;
  path: string;
  message: string;
}

export const DEFAULT_BACKUP_CONFIG: BackupConfig = {
  schedule: {
    enabled: true,
    times: ['03:00'],
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    lastRunSlot: null
  },
  local: {
    retentionDays: 14,
    keepMonthlyArchive: true,
    skipIfUnchanged: true,
    airbagEnabled: true
  },
  nextcloud: {
    enabled: false,
    url: '',
    remoteFolder: '/Backups/BudgetPersoPro',
    username: '',
    appPassword: '',
    retentionDays: 30,
    keepMonthlyArchive: true,
    lastSyncStatus: 'disabled',
    lastSyncAt: null,
    lastSyncError: null
  },
  mirror: {
    enabled: false,
    path: '',
    lastStatus: 'disabled',
    lastSyncAt: null,
    lastError: null
  }
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDate(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatLocalTime(date: Date = new Date()): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatLocalSlot(date: Date = new Date()): string {
  return `${formatLocalDate(date)} ${formatLocalTime(date)}`;
}

export function formatLocalFileStamp(date: Date = new Date()): string {
  return `${formatLocalDate(date)}_${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`;
}

export function normalizeScheduleTimes(times: unknown): string[] {
  if (!Array.isArray(times)) return [...DEFAULT_BACKUP_CONFIG.schedule.times];
  const valid = new Set<string>();
  for (const t of times) {
    if (typeof t === 'string') {
      const trimmed = t.trim();
      if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(trimmed)) {
        valid.add(trimmed);
      }
    }
  }
  return Array.from(valid).sort();
}

export function normalizeDaysOfWeek(days: unknown): number[] {
  if (!Array.isArray(days)) return [...DEFAULT_BACKUP_CONFIG.schedule.daysOfWeek];
  const valid = new Set<number>();
  for (const d of days) {
    const num = Number(d);
    if (Number.isInteger(num) && num >= 0 && num <= 6) {
      valid.add(num);
    }
  }
  return Array.from(valid).sort((a, b) => a - b);
}

function cloneDefaultConfig(): BackupConfig {
  return JSON.parse(JSON.stringify(DEFAULT_BACKUP_CONFIG));
}

function mergeConfig(base: BackupConfig, incoming: any): BackupConfig {
  const src = incoming && typeof incoming === 'object' ? incoming : {};
  const nextSchedule = src.schedule && typeof src.schedule === 'object' ? src.schedule : {};
  const nextLocal = src.local && typeof src.local === 'object' ? src.local : {};
  const nextNc = src.nextcloud && typeof src.nextcloud === 'object' ? src.nextcloud : {};
  const nextMirror = src.mirror && typeof src.mirror === 'object' ? src.mirror : {};

  const parseRetention = (val: unknown, fallback: number): number => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(1, Math.min(3650, Math.round(num)));
  };

  // Ne jamais écraser le mot de passe d'application si absent ou vide, sauf clearAppPassword explicite
  let resolvedAppPassword = base.nextcloud.appPassword || '';
  if (nextNc.clearAppPassword === true) {
    resolvedAppPassword = '';
  } else if (typeof nextNc.appPassword === 'string' && nextNc.appPassword.trim().length > 0) {
    resolvedAppPassword = nextNc.appPassword.trim();
  }

  return {
    schedule: {
      enabled: nextSchedule.enabled !== undefined ? Boolean(nextSchedule.enabled) : base.schedule.enabled,
      times: nextSchedule.times !== undefined ? normalizeScheduleTimes(nextSchedule.times) : [...base.schedule.times],
      daysOfWeek: nextSchedule.daysOfWeek !== undefined ? normalizeDaysOfWeek(nextSchedule.daysOfWeek) : [...base.schedule.daysOfWeek],
      lastRunSlot: nextSchedule.lastRunSlot !== undefined ? (nextSchedule.lastRunSlot || null) : (base.schedule.lastRunSlot ?? null)
    },
    local: {
      retentionDays: nextLocal.retentionDays !== undefined
        ? parseRetention(nextLocal.retentionDays, base.local.retentionDays)
        : base.local.retentionDays,
      keepMonthlyArchive: nextLocal.keepMonthlyArchive !== undefined
        ? Boolean(nextLocal.keepMonthlyArchive)
        : base.local.keepMonthlyArchive,
      skipIfUnchanged: nextLocal.skipIfUnchanged !== undefined
        ? Boolean(nextLocal.skipIfUnchanged)
        : base.local.skipIfUnchanged,
      airbagEnabled: nextLocal.airbagEnabled !== undefined
        ? Boolean(nextLocal.airbagEnabled)
        : base.local.airbagEnabled
    },
    nextcloud: {
      enabled: nextNc.enabled !== undefined ? Boolean(nextNc.enabled) : base.nextcloud.enabled,
      url: nextNc.url !== undefined ? String(nextNc.url).trim() : base.nextcloud.url,
      remoteFolder: nextNc.remoteFolder !== undefined
        ? (String(nextNc.remoteFolder).trim() || '/Backups/BudgetPersoPro')
        : base.nextcloud.remoteFolder,
      username: nextNc.username !== undefined ? String(nextNc.username).trim() : base.nextcloud.username,
      appPassword: resolvedAppPassword,
      retentionDays: nextNc.retentionDays !== undefined
        ? parseRetention(nextNc.retentionDays, base.nextcloud.retentionDays)
        : base.nextcloud.retentionDays,
      keepMonthlyArchive: nextNc.keepMonthlyArchive !== undefined
        ? Boolean(nextNc.keepMonthlyArchive)
        : base.nextcloud.keepMonthlyArchive,
      lastSyncStatus: nextNc.lastSyncStatus !== undefined ? nextNc.lastSyncStatus : (base.nextcloud.lastSyncStatus ?? 'disabled'),
      lastSyncAt: nextNc.lastSyncAt !== undefined ? nextNc.lastSyncAt : (base.nextcloud.lastSyncAt ?? null),
      lastSyncError: nextNc.lastSyncError !== undefined ? nextNc.lastSyncError : (base.nextcloud.lastSyncError ?? null)
    },
    mirror: {
      enabled: nextMirror.enabled !== undefined ? Boolean(nextMirror.enabled) : base.mirror.enabled,
      path: nextMirror.path !== undefined ? String(nextMirror.path).trim() : base.mirror.path,
      lastStatus: nextMirror.lastStatus !== undefined ? nextMirror.lastStatus : (base.mirror.lastStatus ?? 'disabled'),
      lastSyncAt: nextMirror.lastSyncAt !== undefined ? nextMirror.lastSyncAt : (base.mirror.lastSyncAt ?? null),
      lastError: nextMirror.lastError !== undefined ? nextMirror.lastError : (base.mirror.lastError ?? null)
    }
  };
}

export function getBackupConfig(db: DatabaseSync): BackupConfig {
  try {
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(BACKUP_CONFIG_SETTING_KEY) as { value?: string } | undefined;
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      return mergeConfig(cloneDefaultConfig(), parsed);
    }
  } catch {
    // Repli sur la config par défaut
  }
  return cloneDefaultConfig();
}

export function sanitizeBackupConfig(config: BackupConfig): SanitizedBackupConfig {
  const { appPassword, ...safeNextcloud } = config.nextcloud;
  return {
    schedule: { ...config.schedule, times: [...config.schedule.times], daysOfWeek: [...config.schedule.daysOfWeek] },
    local: { ...config.local },
    nextcloud: {
      ...safeNextcloud,
      hasAppPassword: Boolean(appPassword && appPassword.trim().length > 0)
    },
    mirror: { ...config.mirror }
  };
}

export function getSanitizedBackupConfig(db: DatabaseSync): SanitizedBackupConfig {
  return sanitizeBackupConfig(getBackupConfig(db));
}

export function saveBackupConfig(db: DatabaseSync, partialConfig: any): SanitizedBackupConfig {
  const current = getBackupConfig(db);
  const updated = mergeConfig(current, partialConfig);
  db.prepare(`
    INSERT INTO app_settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(BACKUP_CONFIG_SETTING_KEY, JSON.stringify(updated));
  return sanitizeBackupConfig(updated);
}

/**
 * Calcule le prochain créneau d'exécution prévu en heure locale du serveur.
 */
export function computeNextScheduledRun(schedule: BackupScheduleConfig, now: Date = new Date()): string | null {
  if (!schedule.enabled || schedule.times.length === 0 || schedule.daysOfWeek.length === 0) {
    return null;
  }

  const daysSet = new Set(schedule.daysOfWeek);
  const sortedTimes = normalizeScheduleTimes(schedule.times);

  for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
    const candidateDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 0, 0, 0, 0);
    if (!daysSet.has(candidateDay.getDay())) continue;

    const dateKey = formatLocalDate(candidateDay);
    for (const timeStr of sortedTimes) {
      const [hh, mm] = timeStr.split(':').map(Number);
      const slotDate = new Date(
        candidateDay.getFullYear(),
        candidateDay.getMonth(),
        candidateDay.getDate(),
        hh,
        mm,
        0,
        0
      );
      const slotKey = `${dateKey} ${timeStr}`;
      if (slotDate.getTime() > now.getTime() && schedule.lastRunSlot !== slotKey) {
        return slotKey;
      }
    }
  }
  return null;
}

/**
 * Évalue si un créneau planifié en heure locale doit être exécuté à l'instant `now`.
 * Tolère une fenêtre de 2 minutes après l'heure cible pour éviter tout saut de tick.
 */
export function findDueScheduleSlot(schedule: BackupScheduleConfig, now: Date = new Date()): string | null {
  if (!schedule.enabled || schedule.times.length === 0 || schedule.daysOfWeek.length === 0) {
    return null;
  }
  if (!schedule.daysOfWeek.includes(now.getDay())) {
    return null;
  }

  const dateKey = formatLocalDate(now);
  const sortedTimes = normalizeScheduleTimes(schedule.times);
  const nowMs = now.getTime();

  for (const timeStr of sortedTimes) {
    const [hh, mm] = timeStr.split(':').map(Number);
    const slotDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    const slotMs = slotDate.getTime();
    const slotKey = `${dateKey} ${timeStr}`;

    if (nowMs >= slotMs && nowMs < slotMs + 2 * 60 * 1000 && schedule.lastRunSlot !== slotKey) {
      return slotKey;
    }
  }
  return null;
}

export function resolveDbBackupsDir(db?: DatabaseSync): { dbPath: string; backupsDir: string } | null {
  let dbPath = process.env.DB_PATH || './data/budget.db';
  if (db && typeof (db as any).location === 'function') {
    const loc = (db as any).location();
    if (loc) dbPath = loc;
  }
  if (!dbPath || dbPath === ':memory:') return null;
  const resolved = path.resolve(dbPath);
  return {
    dbPath: resolved,
    backupsDir: path.join(path.dirname(resolved), 'backups')
  };
}

/**
 * Calcule une empreinte déterministe du contenu métier SQLite afin d'éviter
 * les sauvegardes automatiques redondantes si rien n'a changé.
 */
export function computeDbDataFingerprint(db: DatabaseSync): string {
  const hash = crypto.createHash('sha256');
  const tables = [
    'accounts',
    'categories',
    'income_payers',
    'transactions',
    'loans',
    'loan_payment_history',
    'loan_capital_history',
    'recurrence_templates',
    'planned_expenses'
  ];

  const schemaVer = db.prepare('PRAGMA schema_version;').get() as { schema_version?: number } | undefined;
  hash.update(`schema:${schemaVer?.schema_version ?? 0}|`);

  for (const tbl of tables) {
    try {
      const rows = db.prepare(`SELECT * FROM ${tbl} ORDER BY rowid`).all();
      hash.update(`${tbl}:${JSON.stringify(rows)}|`);
    } catch {
      hash.update(`${tbl}:missing|`);
    }
  }

  try {
    const settingsRows = db.prepare(
      'SELECT key, value FROM app_settings WHERE key != ? ORDER BY key'
    ).all(BACKUP_CONFIG_SETTING_KEY);
    hash.update(`settings:${JSON.stringify(settingsRows)}|`);
  } catch {
    hash.update('settings:missing|');
  }

  return hash.digest('hex');
}

export function verifySqliteBackupFile(backupFilePath: string): {
  integrityStatus: BackupIntegrityStatus;
  integrityDetails: string;
  transactionCount: number | null;
  sizeBytes: number;
  sha256: string;
} {
  const stat = fs.statSync(backupFilePath);
  const fileBuffer = fs.readFileSync(backupFilePath);
  const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  let tempDb: DatabaseSync | null = null;
  try {
    tempDb = new DatabaseSync(backupFilePath);
    const rows = tempDb.prepare('PRAGMA integrity_check;').all() as Array<{ integrity_check?: string }>;
    const messages = rows.map(r => r.integrity_check).filter(Boolean) as string[];
    const isOk = messages.length === 1 && messages[0].toLowerCase() === 'ok';

    let transactionCount: number | null = null;
    try {
      const countRow = tempDb.prepare('SELECT COUNT(*) as c FROM transactions WHERE deleted_at IS NULL').get() as { c?: number } | undefined;
      transactionCount = countRow?.c ?? 0;
    } catch {
      transactionCount = null;
    }

    return {
      integrityStatus: isOk ? 'ok' : 'error',
      integrityDetails: isOk ? 'ok' : (messages.join('; ') || 'integrity_check échoué'),
      transactionCount,
      sizeBytes: stat.size,
      sha256
    };
  } catch (err: any) {
    return {
      integrityStatus: 'error',
      integrityDetails: err?.message || 'Impossible d’ouvrir le fichier sauvegardé',
      transactionCount: null,
      sizeBytes: stat.size,
      sha256
    };
  } finally {
    if (tempDb) {
      try { tempDb.close(); } catch {}
    }
  }
}

export function upsertSnapshotMetadata(db: DatabaseSync, meta: BackupSnapshotMetadata): void {
  try {
    db.prepare(`
      INSERT INTO backup_snapshots (
        relativePath, fileName, type, createdAt, sizeBytes, sha256, dbFingerprint,
        integrityStatus, integrityDetails, transactionCount,
        nextcloudStatus, nextcloudError, nextcloudRemotePath,
        mirrorStatus, mirrorError, pinned
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(relativePath) DO UPDATE SET
        fileName = excluded.fileName,
        type = excluded.type,
        createdAt = excluded.createdAt,
        sizeBytes = excluded.sizeBytes,
        sha256 = excluded.sha256,
        dbFingerprint = excluded.dbFingerprint,
        integrityStatus = excluded.integrityStatus,
        integrityDetails = excluded.integrityDetails,
        transactionCount = excluded.transactionCount,
        nextcloudStatus = excluded.nextcloudStatus,
        nextcloudError = excluded.nextcloudError,
        nextcloudRemotePath = excluded.nextcloudRemotePath,
        mirrorStatus = excluded.mirrorStatus,
        mirrorError = excluded.mirrorError,
        pinned = COALESCE(backup_snapshots.pinned, excluded.pinned)
    `).run(
      meta.relativePath,
      meta.fileName,
      meta.type,
      meta.createdAt,
      meta.sizeBytes,
      meta.sha256,
      meta.dbFingerprint,
      meta.integrityStatus,
      meta.integrityDetails,
      meta.transactionCount,
      meta.nextcloudStatus,
      meta.nextcloudError,
      meta.nextcloudRemotePath,
      meta.mirrorStatus,
      meta.mirrorError,
      meta.pinned ? 1 : 0
    );
  } catch (err: any) {
    console.warn('Impossible d\'enregistrer les métadonnées snapshot:', err.message);
  }
}

export function getAllSnapshotMetadataMap(db: DatabaseSync): Map<string, BackupSnapshotMetadata> {
  const map = new Map<string, BackupSnapshotMetadata>();
  try {
    const rows = db.prepare('SELECT * FROM backup_snapshots').all() as any[];
    for (const r of rows) {
      map.set(r.relativePath, {
        relativePath: r.relativePath,
        fileName: r.fileName,
        type: r.type,
        createdAt: r.createdAt,
        sizeBytes: Number(r.sizeBytes || 0),
        sha256: r.sha256 || null,
        dbFingerprint: r.dbFingerprint || null,
        integrityStatus: (r.integrityStatus as BackupIntegrityStatus) || 'unknown',
        integrityDetails: r.integrityDetails || null,
        transactionCount: r.transactionCount !== null && r.transactionCount !== undefined ? Number(r.transactionCount) : null,
        nextcloudStatus: r.nextcloudStatus || 'disabled',
        nextcloudError: r.nextcloudError || null,
        nextcloudRemotePath: r.nextcloudRemotePath || null,
        mirrorStatus: r.mirrorStatus || 'disabled',
        mirrorError: r.mirrorError || null,
        pinned: Boolean(r.pinned)
      });
    }
  } catch {
    // Table peut être absente dans des bases de tests minimalistes
  }
  return map;
}

export function pinServerSnapshot(db: DatabaseSync, relativePath: string, pinned: boolean): {
  success: boolean;
  relativePath: string;
  pinned: boolean;
} {
  const normalized = relativePath.replace(/\\/g, '/').replace(/\.\./g, '');
  const paths = resolveDbBackupsDir(db);

  const existing = db.prepare('SELECT relativePath FROM backup_snapshots WHERE relativePath = ?').get(normalized) as { relativePath: string } | undefined;
  if (!existing) {
    if (paths) {
      const candidate = path.resolve(paths.backupsDir, normalized);
      if (!candidate.startsWith(paths.backupsDir) || !fs.existsSync(candidate)) {
        throw new Error('Instantané introuvable sur le serveur.');
      }
      const stat = fs.statSync(candidate);
      const fileName = path.basename(candidate);
      const type: BackupSnapshotType = normalized.startsWith('auto/') ? 'auto'
        : normalized.startsWith('airbag/') || fileName.includes('safety') || fileName.includes('airbag') ? 'airbag'
        : 'manual';
      upsertSnapshotMetadata(db, {
        relativePath: normalized,
        fileName,
        type,
        createdAt: new Date(stat.mtime).toISOString(),
        sizeBytes: stat.size,
        sha256: null,
        dbFingerprint: null,
        integrityStatus: 'unknown',
        integrityDetails: null,
        transactionCount: null,
        nextcloudStatus: 'disabled',
        nextcloudError: null,
        nextcloudRemotePath: null,
        mirrorStatus: 'disabled',
        mirrorError: null,
        pinned
      });
    }
  }

  db.prepare('UPDATE backup_snapshots SET pinned = ? WHERE relativePath = ?').run(pinned ? 1 : 0, normalized);
  return { success: true, relativePath: normalized, pinned };
}

export interface RetentionCandidate {
  id: string; // relativePath en local ou fileName en distant
  createdAt: Date;
  pinned?: boolean;
}

/**
 * Politique de rétention pure :
 * 1. Protège toujours les snapshots épinglés (`pinned === true`).
 * 2. Protège tous les snapshots dans les `retentionDays` derniers jours.
 * 3. Si `keepMonthlyArchive === true`, conserve 1 archive par mois (`YYYY-MM`),
 *    en privilégiant le 1er du mois (`DD === '01'`), sinon la plus ancienne du mois.
 */
export function applyRetentionPolicy<T extends RetentionCandidate>(
  entries: T[],
  retentionDays: number,
  keepMonthlyArchive: boolean,
  now: Date = new Date()
): { toKeep: T[]; toDelete: T[] } {
  const safeDays = Math.max(1, retentionDays);
  const cutoffDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - safeDays, 0, 0, 0, 0);

  const sortedAsc = [...entries].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const monthlyArchiveIds = new Set<string>();

  if (keepMonthlyArchive) {
    const byMonth = new Map<string, T[]>();
    for (const item of sortedAsc) {
      const monthKey = `${item.createdAt.getFullYear()}-${pad2(item.createdAt.getMonth() + 1)}`;
      if (!byMonth.has(monthKey)) byMonth.set(monthKey, []);
      byMonth.get(monthKey)!.push(item);
    }

    for (const [, monthItems] of byMonth.entries()) {
      // Privilégier la sauvegarde du 1er du mois en heure locale
      const firstOfMonth = monthItems.find(i => i.createdAt.getDate() === 1);
      const chosen = firstOfMonth || monthItems[0];
      if (chosen) {
        monthlyArchiveIds.add(chosen.id);
      }
    }
  }

  const toKeep: T[] = [];
  const toDelete: T[] = [];

  for (const item of entries) {
    if (item.pinned || item.createdAt.getTime() >= cutoffDate.getTime() || monthlyArchiveIds.has(item.id)) {
      toKeep.push(item);
    } else {
      toDelete.push(item);
    }
  }

  return { toKeep, toDelete };
}

export function extractDateFromBackupFilename(fileName: string, fallbackDate: Date): Date {
  const fullMatch = fileName.match(/(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})/);
  if (fullMatch) {
    return new Date(
      Number(fullMatch[1]),
      Number(fullMatch[2]) - 1,
      Number(fullMatch[3]),
      Number(fullMatch[4]),
      Number(fullMatch[5]),
      Number(fullMatch[6])
    );
  }
  const dateOnlyMatch = fileName.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (dateOnlyMatch) {
    return new Date(
      Number(dateOnlyMatch[1]),
      Number(dateOnlyMatch[2]) - 1,
      Number(dateOnlyMatch[3]),
      12, 0, 0
    );
  }
  return fallbackDate;
}

export function checkMirrorAvailability(mirrorConfig: BackupMirrorConfig): MirrorAvailabilityResult {
  const targetPath = (mirrorConfig.path || '').trim();
  if (!mirrorConfig.enabled) {
    return { enabled: false, available: false, path: targetPath, message: 'Miroir externe désactivé' };
  }
  if (!targetPath) {
    return { enabled: true, available: false, path: '', message: 'Chemin du dossier miroir non configuré' };
  }
  try {
    if (!fs.existsSync(targetPath)) {
      return { enabled: true, available: false, path: targetPath, message: 'Dossier miroir non monté ou introuvable' };
    }
    const stat = fs.statSync(targetPath);
    if (!stat.isDirectory()) {
      return { enabled: true, available: false, path: targetPath, message: 'Le chemin configuré n’est pas un répertoire' };
    }
    fs.accessSync(targetPath, fs.constants.W_OK);
    return { enabled: true, available: true, path: targetPath, message: 'Monté et accessible en écriture' };
  } catch (err: any) {
    return {
      enabled: true,
      available: false,
      path: targetPath,
      message: `Miroir inaccessible : ${err?.message || 'permissions insuffisantes'}`
    };
  }
}

function syncLocalToMirrorAndPrune(
  sourceFilePath: string,
  fileName: string,
  mirrorConfig: BackupMirrorConfig,
  retentionDays: number,
  keepMonthlyArchive: boolean,
  pinnedSet: Set<string>,
  now: Date
): BackupDestinationResult {
  if (!mirrorConfig.enabled) {
    return { status: 'disabled' };
  }

  const availability = checkMirrorAvailability(mirrorConfig);
  if (!availability.available) {
    return { status: 'unavailable', message: availability.message };
  }

  try {
    const destFilePath = path.join(availability.path, fileName);
    fs.copyFileSync(sourceFilePath, destFilePath);

    // Appliquer la rétention sur le miroir (uniquement nos fichiers budget_*.db)
    const files = fs.readdirSync(availability.path).filter(f => f.startsWith('budget_') && f.endsWith('.db'));
    const candidates: RetentionCandidate[] = files.map(f => {
      const stat = fs.statSync(path.join(availability.path, f));
      return {
        id: f,
        createdAt: extractDateFromBackupFilename(f, new Date(stat.mtime)),
        pinned: pinnedSet.has(f)
      };
    });

    const { toDelete } = applyRetentionPolicy(candidates, retentionDays, keepMonthlyArchive, now);
    for (const del of toDelete) {
      try {
        fs.unlinkSync(path.join(availability.path, del.id));
      } catch {}
    }

    return {
      status: 'synced',
      remotePath: destFilePath,
      message: `Copié vers ${availability.path}`
    };
  } catch (err: any) {
    return {
      status: 'failed',
      message: err?.message || 'Erreur lors de la copie vers le miroir externe'
    };
  }
}

/**
 * Construit les URLs WebDAV (base DAV + URL du dossier cible) à partir
 * soit d'une URL racine Nextcloud (ex: https://cloud.exemple.fr),
 * soit d'une URL WebDAV déjà complète (/remote.php/dav/files/user).
 */
export function buildNextcloudWebDavUrls(rawUrl: string, username: string, remoteFolder: string): {
  baseDavUrl: string;
  folderUrl: string;
  folderSegments: string[];
} {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  if (!cleaned) {
    throw new Error('URL Nextcloud manquante.');
  }
  const parsed = new URL(cleaned);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL Nextcloud invalide : protocole http:// ou https:// requis.');
  }

  let baseDavUrl: string;
  if (/\/remote\.php\/dav\/files\//i.test(cleaned) || /\/dav\/files\//i.test(cleaned)) {
    baseDavUrl = cleaned;
  } else if (/\/remote\.php\/webdav$/i.test(cleaned)) {
    baseDavUrl = cleaned;
  } else {
    if (!username.trim()) {
      throw new Error('Nom d’utilisateur Nextcloud requis.');
    }
    baseDavUrl = `${cleaned}/remote.php/dav/files/${encodeURIComponent(username.trim())}`;
  }

  const folderSegments = (remoteFolder || '/Backups/BudgetPersoPro')
    .split('/')
    .map(s => s.trim())
    .filter(Boolean);

  const encodedPath = folderSegments.map(seg => encodeURIComponent(seg)).join('/');
  const folderUrl = encodedPath ? `${baseDavUrl}/${encodedPath}` : baseDavUrl;

  return { baseDavUrl, folderUrl, folderSegments };
}

function buildBasicAuthHeader(username: string, appPassword: string): string {
  const token = Buffer.from(`${username}:${appPassword}`, 'utf-8').toString('base64');
  return `Basic ${token}`;
}

async function ensureWebDavFolder(
  baseDavUrl: string,
  folderSegments: string[],
  authHeader: string,
  fetchImpl: typeof fetch
): Promise<void> {
  // Vérifier l'accès à la racine WebDAV d'abord
  const rootCheck = await fetchImpl(baseDavUrl, {
    method: 'PROPFIND',
    headers: {
      Authorization: authHeader,
      Depth: '0'
    }
  });
  if (rootCheck.status === 401 || rootCheck.status === 403) {
    throw new Error(`Authentification Nextcloud refusée (HTTP ${rootCheck.status}). Vérifiez le nom d'utilisateur et le Mot de passe d'application (2FA).`);
  }
  if (!rootCheck.ok && rootCheck.status !== 207) {
    throw new Error(`Racine WebDAV inaccessible (HTTP ${rootCheck.status}).`);
  }

  let currentUrl = baseDavUrl;
  for (const segment of folderSegments) {
    currentUrl = `${currentUrl}/${encodeURIComponent(segment)}`;
    const probe = await fetchImpl(currentUrl, {
      method: 'PROPFIND',
      headers: {
        Authorization: authHeader,
        Depth: '0'
      }
    });
    if (probe.status === 404) {
      const mkRes = await fetchImpl(currentUrl, {
        method: 'MKCOL',
        headers: { Authorization: authHeader }
      });
      if (!mkRes.ok && mkRes.status !== 201 && mkRes.status !== 405) {
        throw new Error(`Impossible de créer le dossier distant "${segment}" (HTTP ${mkRes.status}).`);
      }
    } else if (!probe.ok && probe.status !== 207) {
      throw new Error(`Erreur d'accès au dossier distant "${segment}" (HTTP ${probe.status}).`);
    }
  }
}

export function parseWebDavPropfindFiles(xmlText: string): string[] {
  const names = new Set<string>();
  const hrefRegex = /<(?:[a-z0-9_-]+:)?href>([^<]+)<\/(?:[a-z0-9_-]+:)?href>/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(xmlText)) !== null) {
    const rawHref = match[1].trim();
    if (!rawHref || rawHref.endsWith('/')) continue;
    try {
      const decoded = decodeURIComponent(rawHref);
      const base = path.posix.basename(decoded);
      if (base.startsWith('budget_') && base.endsWith('.db')) {
        names.add(base);
      }
    } catch {
      const base = path.posix.basename(rawHref);
      if (base.startsWith('budget_') && base.endsWith('.db')) {
        names.add(base);
      }
    }
  }
  return Array.from(names);
}

export async function testNextcloudConnection(
  db: DatabaseSync,
  overrideConfig?: Partial<BackupNextcloudConfig>,
  fetchImpl: typeof fetch = fetch
): Promise<{
  success: boolean;
  statusCode?: number;
  resolvedUrl?: string;
  message: string;
}> {
  const savedConfig = getBackupConfig(db);
  const effectiveUrl = (overrideConfig?.url !== undefined ? overrideConfig.url : savedConfig.nextcloud.url).trim();
  const effectiveUser = (overrideConfig?.username !== undefined ? overrideConfig.username : savedConfig.nextcloud.username).trim();
  const effectiveFolder = (overrideConfig?.remoteFolder !== undefined ? overrideConfig.remoteFolder : savedConfig.nextcloud.remoteFolder).trim() || '/Backups/BudgetPersoPro';
  const effectivePassword = (overrideConfig?.appPassword && overrideConfig.appPassword.trim().length > 0)
    ? overrideConfig.appPassword.trim()
    : (savedConfig.nextcloud.appPassword || '');

  if (!effectiveUrl || !effectiveUser || !effectivePassword) {
    return {
      success: false,
      message: 'Veuillez renseigner l’URL Nextcloud, le nom d’utilisateur et un Mot de passe d’application.'
    };
  }

  try {
    const { baseDavUrl, folderUrl, folderSegments } = buildNextcloudWebDavUrls(effectiveUrl, effectiveUser, effectiveFolder);
    const authHeader = buildBasicAuthHeader(effectiveUser, effectivePassword);
    await ensureWebDavFolder(baseDavUrl, folderSegments, authHeader, fetchImpl);
    return {
      success: true,
      statusCode: 207,
      resolvedUrl: folderUrl,
      message: `Connexion WebDAV Nextcloud réussie ! Dossier vérifié : ${folderUrl}`
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Échec de connexion au serveur Nextcloud WebDAV.'
    };
  }
}

async function uploadToNextcloudAndPrune(
  filePath: string,
  fileName: string,
  nextcloud: BackupNextcloudConfig,
  pinnedFileNames: Set<string>,
  now: Date,
  fetchImpl: typeof fetch = fetch
): Promise<BackupDestinationResult> {
  if (!nextcloud.enabled) {
    return { status: 'disabled' };
  }

  if (!nextcloud.url.trim() || !nextcloud.username.trim() || !nextcloud.appPassword?.trim()) {
    return {
      status: 'failed',
      message: 'Configuration Nextcloud incomplète (URL, utilisateur ou Mot de passe d’application manquant).'
    };
  }

  try {
    const { baseDavUrl, folderUrl, folderSegments } = buildNextcloudWebDavUrls(
      nextcloud.url,
      nextcloud.username,
      nextcloud.remoteFolder
    );
    const authHeader = buildBasicAuthHeader(nextcloud.username.trim(), nextcloud.appPassword.trim());

    await ensureWebDavFolder(baseDavUrl, folderSegments, authHeader, fetchImpl);

    const fileUrl = `${folderUrl}/${encodeURIComponent(fileName)}`;
    const content = fs.readFileSync(filePath);
    const putRes = await fetchImpl(fileUrl, {
      method: 'PUT',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/x-sqlite3',
        'Content-Length': String(content.byteLength)
      },
      body: content
    });

    if (!putRes.ok && putRes.status !== 201 && putRes.status !== 204) {
      throw new Error(`Échec de l’envoi WebDAV PUT (HTTP ${putRes.status}).`);
    }

    // Rétention distante indépendante (PROPFIND Depth: 1 -> DELETE expirés)
    let deletedRemoteCount = 0;
    try {
      const listRes = await fetchImpl(folderUrl, {
        method: 'PROPFIND',
        headers: {
          Authorization: authHeader,
          Depth: '1'
        }
      });
      if (listRes.ok || listRes.status === 207) {
        const xmlText = await listRes.text();
        const remoteFiles = parseWebDavPropfindFiles(xmlText);
        const candidates: RetentionCandidate[] = remoteFiles.map(name => ({
          id: name,
          createdAt: extractDateFromBackupFilename(name, now),
          pinned: pinnedFileNames.has(name) || name === fileName
        }));
        const { toDelete } = applyRetentionPolicy(
          candidates,
          nextcloud.retentionDays,
          nextcloud.keepMonthlyArchive,
          now
        );
        for (const item of toDelete) {
          try {
            const delRes = await fetchImpl(`${folderUrl}/${encodeURIComponent(item.id)}`, {
              method: 'DELETE',
              headers: { Authorization: authHeader }
            });
            if (delRes.ok || delRes.status === 204 || delRes.status === 404) {
              deletedRemoteCount++;
            }
          } catch {}
        }
      }
    } catch {
      // Une erreur de purge distante n'invalide pas l'envoi réussi
    }

    return {
      status: 'synced',
      remotePath: fileUrl,
      deletedRemoteCount,
      message: `Synchronisé sur Nextcloud (${fileName})`
    };
  } catch (err: any) {
    return {
      status: 'failed',
      message: err?.message || 'Erreur réseau lors de la synchronisation Nextcloud'
    };
  }
}

export function pruneLocalBackupsWithRetention(
  db: DatabaseSync,
  backupsDir: string,
  retentionDays: number,
  keepMonthlyArchive: boolean,
  now: Date = new Date()
): number {
  const metaMap = getAllSnapshotMetadataMap(db);
  const autoDir = path.join(backupsDir, 'auto');
  const airbagDir = path.join(backupsDir, 'airbag');
  let pruned = 0;

  const collectFromDir = (dir: string, prefix: string): RetentionCandidate[] => {
    if (!fs.existsSync(dir)) return [];
    const results: RetentionCandidate[] = [];
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.db')) continue;
      const fullPath = path.join(dir, file);
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        const rel = `${prefix}${file}`;
        const meta = metaMap.get(rel);
        results.push({
          id: rel,
          createdAt: extractDateFromBackupFilename(file, new Date(stat.mtime)),
          pinned: meta?.pinned ?? false
        });
      } catch {}
    }
    return results;
  };

  // La rétention automatique porte sur les sauvegardes auto & airbag (les manuels ne sont supprimés que par purge manuelle, sauf épinglés)
  const candidates = [
    ...collectFromDir(autoDir, 'auto/'),
    ...collectFromDir(airbagDir, 'airbag/')
  ];

  const { toDelete } = applyRetentionPolicy(candidates, retentionDays, keepMonthlyArchive, now);
  for (const item of toDelete) {
    const fullPath = path.resolve(backupsDir, item.id);
    if (!fullPath.startsWith(backupsDir)) continue;
    try {
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
        pruned++;
      }
      db.prepare('DELETE FROM backup_snapshots WHERE relativePath = ? AND pinned = 0').run(item.id);
    } catch {}
  }

  return pruned;
}

/**
 * Exécute un cycle complet Sauvegardes Pro :
 * 1. Vérifie si la base a changé (si skipIfUnchanged et non forcé).
 * 2. Crée un vrai backup SQLite à chaud (VACUUM INTO) sur le SSD local + PRAGMA integrity_check.
 * 3. Applique la rétention locale (jours + archive mensuelle 1er du mois + respect strict de pinned 📌).
 * 4. Réplique vers le miroir externe si activé et monté (jamais bloquant).
 * 5. Envoie vers Nextcloud WebDAV si activé (jamais bloquant).
 */
export async function runBackupCycle(
  db: DatabaseSync,
  options?: {
    trigger?: 'scheduled' | 'manual' | 'airbag';
    force?: boolean;
    slotKey?: string;
    skipRemoteSync?: boolean;
    now?: Date;
    fetchImpl?: typeof fetch;
    reasonLabel?: string;
  }
): Promise<BackupCycleResult> {
  const trigger = options?.trigger || 'manual';
  const now = options?.now || new Date();
  const force = options?.force ?? (trigger !== 'scheduled');
  const fetchImpl = options?.fetchImpl || fetch;
  const config = getBackupConfig(db);
  const warnings: string[] = [];

  const paths = resolveDbBackupsDir(db);
  if (!paths) {
    return {
      success: false,
      localOk: false,
      reason: 'Base SQLite en mémoire (:memory:) : sauvegarde disque ignorée.',
      mirrorResult: { status: 'disabled' },
      nextcloudResult: { status: 'disabled' },
      prunedLocalCount: 0,
      warnings: []
    };
  }

  // Vérifier si la base a changé depuis la dernière sauvegarde réussie
  const currentFingerprint = computeDbDataFingerprint(db);
  if (!force && config.local.skipIfUnchanged) {
    const lastOk = db.prepare(`
      SELECT dbFingerprint, relativePath FROM backup_snapshots
      WHERE integrityStatus = 'ok' AND type = 'auto'
      ORDER BY createdAt DESC LIMIT 1
    `).get() as { dbFingerprint?: string; relativePath?: string } | undefined;

    if (lastOk?.dbFingerprint && lastOk.dbFingerprint === currentFingerprint) {
      if (options?.slotKey) {
        saveBackupConfig(db, { schedule: { ...config.schedule, lastRunSlot: options.slotKey } });
      }
      writeTechnicalLog('INFO', `Sauvegarde automatique ignorée : aucune modification détectée depuis ${lastOk.relativePath}.`);
      return {
        success: true,
        skipped: true,
        reason: 'Base de données inchangée depuis le dernier instantané valide.',
        localOk: true,
        mirrorResult: { status: config.mirror.enabled ? 'disabled' : 'disabled' },
        nextcloudResult: { status: config.nextcloud.enabled ? 'disabled' : 'disabled' },
        prunedLocalCount: 0,
        warnings: []
      };
    }
  }

  // 1. PRIORITÉ ABSOLUE : Écriture locale SSD Proxmox à chaud via VACUUM INTO
  const subFolder = trigger === 'scheduled' ? 'auto' : trigger === 'airbag' ? 'airbag' : '';
  const targetDir = subFolder ? path.join(paths.backupsDir, subFolder) : paths.backupsDir;
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const stamp = formatLocalFileStamp(now);
  const prefix = trigger === 'scheduled'
    ? 'budget_auto'
    : trigger === 'airbag'
      ? `budget_airbag_${options?.reasonLabel || 'safety'}`
      : 'budget_backup';
  let fileName = `${prefix}_${stamp}.db`;
  let backupFilePath = path.join(targetDir, fileName);
  if (fs.existsSync(backupFilePath)) {
    fileName = `${prefix}_${stamp}_${now.getMilliseconds()}.db`;
    backupFilePath = path.join(targetDir, fileName);
  }

  const normalizedSqlPath = backupFilePath.replace(/\\/g, '/').replace(/'/g, "''");
  db.exec(`VACUUM INTO '${normalizedSqlPath}'`);

  // Contrôle d'intégrité immédiat + métadonnées
  const verify = verifySqliteBackupFile(backupFilePath);
  const relativePath = path.relative(paths.backupsDir, backupFilePath).replace(/\\/g, '/');
  const snapshotType: BackupSnapshotType = trigger === 'scheduled' ? 'auto' : trigger === 'airbag' ? 'airbag' : 'manual';

  if (verify.integrityStatus !== 'ok') {
    warnings.push(`Contrôle d'intégrité SQLite en alerte : ${verify.integrityDetails}`);
    writeTechnicalLog('ERROR', `Sauvegarde locale ${relativePath} corrompue : ${verify.integrityDetails}`);
  } else {
    writeTechnicalLog('INFO', `Sauvegarde locale à chaud créée et vérifiée : ${relativePath} (${verify.sizeBytes} o, ${verify.transactionCount ?? 0} tx).`);
  }

  // 2. Rétention locale (avant ou après enregistrement : après, en préservant l'instantané qui vient d'être créé)
  const meta: BackupSnapshotMetadata = {
    relativePath,
    fileName,
    type: snapshotType,
    createdAt: now.toISOString(),
    sizeBytes: verify.sizeBytes,
    sha256: verify.sha256,
    dbFingerprint: currentFingerprint,
    integrityStatus: verify.integrityStatus,
    integrityDetails: verify.integrityDetails,
    transactionCount: verify.transactionCount,
    nextcloudStatus: (!options?.skipRemoteSync && config.nextcloud.enabled) ? 'pending' : 'disabled',
    nextcloudError: null,
    nextcloudRemotePath: null,
    mirrorStatus: (!options?.skipRemoteSync && config.mirror.enabled) ? 'disabled' : 'disabled',
    mirrorError: null,
    pinned: false
  };
  upsertSnapshotMetadata(db, meta);

  const prunedLocalCount = pruneLocalBackupsWithRetention(
    db,
    paths.backupsDir,
    config.local.retentionDays,
    config.local.keepMonthlyArchive,
    now
  );

  // Construire l'ensemble des noms épinglés pour la rétention miroir/distante
  const metaMap = getAllSnapshotMetadataMap(db);
  const pinnedFileNames = new Set<string>();
  for (const m of metaMap.values()) {
    if (m.pinned) pinnedFileNames.add(m.fileName);
  }

  // 3. Miroir externe optionnel (non bloquant)
  let mirrorResult: BackupDestinationResult = { status: 'disabled' };
  if (!options?.skipRemoteSync && config.mirror.enabled) {
    mirrorResult = syncLocalToMirrorAndPrune(
      backupFilePath,
      fileName,
      config.mirror,
      config.local.retentionDays,
      config.local.keepMonthlyArchive,
      pinnedFileNames,
      now
    );
    meta.mirrorStatus = mirrorResult.status === 'synced' ? 'synced'
      : mirrorResult.status === 'unavailable' ? 'unavailable'
      : mirrorResult.status === 'failed' ? 'failed' : 'disabled';
    meta.mirrorError = mirrorResult.status === 'synced' ? null : (mirrorResult.message || null);

    if (mirrorResult.status === 'unavailable' || mirrorResult.status === 'failed') {
      warnings.push(`Miroir externe : ${mirrorResult.message}`);
      writeTechnicalLog('WARN', `Miroir externe non synchronisé pour ${fileName} : ${mirrorResult.message}`);
    }
  }

  // 4. Synchronisation Nextcloud WebDAV optionnelle (non bloquante)
  let nextcloudResult: BackupDestinationResult = { status: 'disabled' };
  if (!options?.skipRemoteSync && config.nextcloud.enabled) {
    nextcloudResult = await uploadToNextcloudAndPrune(
      backupFilePath,
      fileName,
      config.nextcloud,
      pinnedFileNames,
      now,
      fetchImpl
    );
    meta.nextcloudStatus = nextcloudResult.status === 'synced' ? 'synced'
      : nextcloudResult.status === 'failed' ? 'failed' : 'disabled';
    meta.nextcloudError = nextcloudResult.status === 'synced' ? null : (nextcloudResult.message || null);
    meta.nextcloudRemotePath = nextcloudResult.remotePath || null;

    if (nextcloudResult.status === 'failed') {
      warnings.push(`Nextcloud WebDAV : ${nextcloudResult.message}`);
      writeTechnicalLog('WARN', `Échec synchro Nextcloud pour ${fileName} (sauvegarde locale SSD intacte) : ${nextcloudResult.message}`);
    } else if (nextcloudResult.status === 'synced') {
      writeTechnicalLog('INFO', `Sauvegarde ${fileName} synchronisée sur Nextcloud WebDAV.`);
    }
  }

  upsertSnapshotMetadata(db, meta);

  // Mettre à jour les statuts dans la config persistée
  const configPatch: any = {};
  if (options?.slotKey) {
    configPatch.schedule = { lastRunSlot: options.slotKey };
  }
  if (!options?.skipRemoteSync && config.nextcloud.enabled) {
    configPatch.nextcloud = {
      lastSyncStatus: nextcloudResult.status === 'synced' ? 'synced' : 'failed',
      lastSyncAt: now.toISOString(),
      lastSyncError: nextcloudResult.status === 'synced' ? null : (nextcloudResult.message || null)
    };
  }
  if (!options?.skipRemoteSync && config.mirror.enabled) {
    configPatch.mirror = {
      lastStatus: mirrorResult.status === 'synced' ? 'synced'
        : mirrorResult.status === 'unavailable' ? 'unavailable' : 'failed',
      lastSyncAt: now.toISOString(),
      lastError: mirrorResult.status === 'synced' ? null : (mirrorResult.message || null)
    };
  }
  if (Object.keys(configPatch).length > 0) {
    saveBackupConfig(db, configPatch);
  }

  return {
    success: verify.integrityStatus === 'ok',
    localOk: verify.integrityStatus === 'ok',
    snapshot: meta,
    mirrorResult,
    nextcloudResult,
    prunedLocalCount,
    warnings
  };
}

/**
 * Déclenche une sauvegarde éclair « Airbag » si l'option est activée.
 */
export async function triggerAirbagBackupIfEnabled(
  db: DatabaseSync,
  reasonLabel: 'pre_restore' | 'pre_healer'
): Promise<BackupSnapshotMetadata | null> {
  try {
    const config = getBackupConfig(db);
    if (!config.local.airbagEnabled) return null;
    const res = await runBackupCycle(db, {
      trigger: 'airbag',
      force: true,
      skipRemoteSync: true,
      reasonLabel
    });
    return res.snapshot || null;
  } catch (err: any) {
    writeTechnicalLog('WARN', `Avertissement airbag automatique (${reasonLabel}) : ${err.message}`);
    return null;
  }
}

// =========================================================================
// Planificateur dynamique en mémoire (rechargé à chaud sans redémarrage)
// =========================================================================
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let schedulerRunning = false;
let activeSchedulerDb: DatabaseSync | null = null;

export async function tickBackupScheduler(db: DatabaseSync, now: Date = new Date()): Promise<BackupCycleResult | null> {
  if (schedulerRunning) return null;
  try {
    if (!(db as any).isOpen) return null;
    const config = getBackupConfig(db);
    const dueSlot = findDueScheduleSlot(config.schedule, now);
    if (!dueSlot) return null;

    schedulerRunning = true;
    return await runBackupCycle(db, {
      trigger: 'scheduled',
      force: false,
      slotKey: dueSlot,
      now
    });
  } catch (err: any) {
    writeTechnicalLog('WARN', `Erreur planificateur de sauvegarde : ${err.message}`);
    return null;
  } finally {
    schedulerRunning = false;
  }
}

export function startBackupScheduler(db: DatabaseSync): void {
  activeSchedulerDb = db;
  reloadBackupScheduler(db);
}

export function reloadBackupScheduler(db: DatabaseSync = activeSchedulerDb!): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  if (!db) return;
  activeSchedulerDb = db;

  const config = getBackupConfig(db);
  if (!config.schedule.enabled) return;

  // Vérification immédiate puis toutes les 30 secondes en heure locale
  void tickBackupScheduler(db);
  schedulerTimer = setInterval(() => {
    void tickBackupScheduler(db);
  }, 30 * 1000);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
}

export function stopBackupScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  activeSchedulerDb = null;
  schedulerRunning = false;
}
