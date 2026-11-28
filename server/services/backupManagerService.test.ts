import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type http from 'node:http';
import { initDatabase } from '../db.ts';
import { createServer } from '../app.ts';
import { apiClient } from '../../src/services/apiClient.ts';
import {
  getBackupConfig,
  getSanitizedBackupConfig,
  saveBackupConfig,
  computeNextScheduledRun,
  findDueScheduleSlot,
  applyRetentionPolicy,
  runBackupCycle,
  testNextcloudConnection,
  pinServerSnapshot,
  triggerAirbagBackupIfEnabled,
  tickBackupScheduler,
  stopBackupScheduler
} from './backupManagerService.ts';
import { listServerSnapshots, purgeServerBackups } from './maintenanceService.ts';

describe('backupManagerService — Module Sauvegardes Pro', () => {
  let tempDir: string;
  let dbPath: string;
  let db: DatabaseSync;
  const originalDbPath = process.env.DB_PATH;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'budget_backup_pro_test_'));
    dbPath = path.join(tempDir, 'budget.db');
    process.env.DB_PATH = dbPath;
    db = initDatabase(dbPath);
  });

  afterEach(() => {
    stopBackupScheduler();
    process.env.DB_PATH = originalDbPath;
    if (db && db.isOpen) {
      db.close();
    }
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  it('1. crée un backup SQLite à chaud, exécute PRAGMA integrity_check et enregistre ses métadonnées', async () => {
    const acc = db.prepare('SELECT id FROM accounts LIMIT 1').get() as { id: string };
    db.prepare(`
      INSERT INTO transactions (id, date, type, amount, status, accountId, label)
      VALUES ('tx-pro-1', '2026-11-28', 'daily', 42.5, 'cleared', ?, 'Courses Pro')
    `).run(acc.id);

    const res = await runBackupCycle(db, { trigger: 'manual', force: true });
    expect(res.success).toBe(true);
    expect(res.localOk).toBe(true);
    expect(res.snapshot).toBeDefined();
    expect(res.snapshot!.integrityStatus).toBe('ok');
    expect(res.snapshot!.transactionCount).toBe(1);
    expect(res.snapshot!.sizeBytes).toBeGreaterThan(0);

    const fullPath = path.join(tempDir, 'backups', res.snapshot!.relativePath);
    expect(fs.existsSync(fullPath)).toBe(true);

    const list = listServerSnapshots(db);
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list[0].integrityStatus).toBe('ok');
    expect(list[0].transactionCount).toBe(1);
  });

  it('2. respecte l’option Ignorer si la base n’a pas changé (skipIfUnchanged)', async () => {
    saveBackupConfig(db, { local: { skipIfUnchanged: true } });

    const first = await runBackupCycle(db, { trigger: 'scheduled', force: false, slotKey: '2026-11-28 03:00' });
    expect(first.skipped).toBeFalsy();
    expect(first.snapshot?.fileName).toMatch(/^budget_auto_/);

    // Sans aucune écriture métier -> ignoré
    const second = await runBackupCycle(db, { trigger: 'scheduled', force: false, slotKey: '2026-11-28 14:00' });
    expect(second.skipped).toBe(true);
    expect(second.success).toBe(true);

    // Après modification d'une transaction -> recrée un instantané
    const acc = db.prepare('SELECT id FROM accounts LIMIT 1').get() as { id: string };
    db.prepare(`
      INSERT INTO transactions (id, date, type, amount, status, accountId, label)
      VALUES ('tx-pro-2', '2026-11-28', 'daily', 18, 'cleared', ?, 'Café')
    `).run(acc.id);

    const third = await runBackupCycle(db, { trigger: 'scheduled', force: false, slotKey: '2026-11-28 18:00' });
    expect(third.skipped).toBeFalsy();
    expect(third.snapshot?.transactionCount).toBe(1);
  });

  it('3. protège les snapshots épinglés (📌) et conserve 1 archive par mois (1er du mois)', async () => {
    const now = new Date(2026, 10, 28, 12, 0, 0); // 28 nov 2026 (local)
    const candidates = [
      { id: 'auto/budget_auto_2026-10-01.db', createdAt: new Date(2026, 9, 1, 3, 0, 0), pinned: false }, // 1er octobre -> archive mensuelle
      { id: 'auto/budget_auto_2026-10-05.db', createdAt: new Date(2026, 9, 5, 3, 0, 0), pinned: true },  // épinglé 📌 -> conservé
      { id: 'auto/budget_auto_2026-10-12.db', createdAt: new Date(2026, 9, 12, 3, 0, 0), pinned: false }, // expiré -> supprimé
      { id: 'auto/budget_auto_2026-11-01.db', createdAt: new Date(2026, 10, 1, 3, 0, 0), pinned: false }, // 1er novembre -> archive mensuelle
      { id: 'auto/budget_auto_2026-11-25.db', createdAt: new Date(2026, 10, 25, 3, 0, 0), pinned: false } // dans 7 jours -> conservé
    ];

    const { toKeep, toDelete } = applyRetentionPolicy(candidates, 7, true, now);
    const keepIds = toKeep.map(i => i.id);
    const deleteIds = toDelete.map(i => i.id);

    expect(keepIds).toContain('auto/budget_auto_2026-10-01.db');
    expect(keepIds).toContain('auto/budget_auto_2026-10-05.db');
    expect(keepIds).toContain('auto/budget_auto_2026-11-01.db');
    expect(keepIds).toContain('auto/budget_auto_2026-11-25.db');
    expect(deleteIds).toEqual(['auto/budget_auto_2026-10-12.db']);

    // Vérification aussi sur purgeServerBackups() avec épingle en base
    const created = await runBackupCycle(db, { trigger: 'manual', force: true });
    pinServerSnapshot(db, created.snapshot!.relativePath, true);
    const purgeRes = purgeServerBackups(db);
    expect(purgeRes.skippedPinnedCount).toBe(1);
    expect(fs.existsSync(path.join(tempDir, 'backups', created.snapshot!.relativePath))).toBe(true);
  });

  it('4. planification en heure locale serveur sans décalage UTC (horaires multiples + jours choisis)', async () => {
    // Samedi 28 nov 2026 à 00:15 heure locale (en UTC c'est encore vendredi 27 à 23:15 en CET)
    const localMidnightNow = new Date(2026, 10, 28, 0, 15, 0);
    const saturday = 6;
    const sunday = 0;

    const schedule = {
      enabled: true,
      times: ['00:15', '14:30'],
      daysOfWeek: [saturday, sunday],
      lastRunSlot: null
    };

    // Doit matcher le créneau local 2026-11-28 00:15 (Samedi)
    const due = findDueScheduleSlot(schedule, localMidnightNow);
    expect(due).toBe('2026-11-28 00:15');

    // Prochain créneau prévu = même samedi à 14:30
    const nextRun = computeNextScheduledRun(schedule, localMidnightNow);
    expect(nextRun).toBe('2026-11-28 14:30');

    // Exécution via tickBackupScheduler en passant cette config et now locale
    saveBackupConfig(db, { schedule });
    const tickRes = await tickBackupScheduler(db, localMidnightNow);
    expect(tickRes?.success).toBe(true);
    expect(getBackupConfig(db).schedule.lastRunSlot).toBe('2026-11-28 00:15');

    // Même créneau immédiatement re-testé -> ne doit pas se relancer deux fois
    expect(await tickBackupScheduler(db, new Date(2026, 10, 28, 0, 15, 30))).toBeNull();
  });

  it('5. masque le Mot de passe d’application Nextcloud en GET et ne l’écrase pas si omis', () => {
    saveBackupConfig(db, {
      nextcloud: {
        enabled: true,
        url: 'https://cloud.exemple.fr',
        username: 'yann',
        appPassword: 'super-secret-2fa-app-password',
        remoteFolder: '/Backups/Budget'
      }
    });

    const sanitized = getSanitizedBackupConfig(db);
    expect((sanitized.nextcloud as any).appPassword).toBeUndefined();
    expect(sanitized.nextcloud.hasAppPassword).toBe(true);

    // Mise à jour sans ressaisir appPassword -> le mot de passe existant est préservé
    saveBackupConfig(db, {
      nextcloud: {
        enabled: true,
        url: 'https://cloud.exemple.fr',
        username: 'yann',
        remoteFolder: '/Backups/BudgetV2',
        appPassword: ''
      }
    });

    expect(getBackupConfig(db).nextcloud.appPassword).toBe('super-secret-2fa-app-password');
    expect(getSanitizedBackupConfig(db).nextcloud.hasAppPassword).toBe(true);
  });

  it('6. teste la connexion Nextcloud WebDAV (PROPFIND + MKCOL) et envoie/purge avec auth Basic', async () => {
    const calls: Array<{ url: string; method: string; auth: string | null }> = [];
    const mockFetch: typeof fetch = vi.fn(async (input: any, init?: any) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      const auth = init?.headers?.Authorization || init?.headers?.authorization || null;
      calls.push({ url, method, auth });

      if (method === 'PROPFIND' && url.endsWith('/remote.php/dav/files/yann')) {
        return new Response('<d:multistatus/>', { status: 207 });
      }
      if (method === 'PROPFIND' && url.endsWith('/Backups')) {
        return new Response('', { status: 404 });
      }
      if (method === 'MKCOL') {
        return new Response('', { status: 201 });
      }
      if (method === 'PROPFIND' && url.endsWith('/BudgetPro')) {
        const xml = `<?xml version="1.0"?>
          <d:multistatus xmlns:d="DAV:">
            <d:response><d:href>/remote.php/dav/files/yann/Backups/BudgetPro/budget_auto_2026-09-10.db</d:href></d:response>
            <d:response><d:href>/remote.php/dav/files/yann/Backups/BudgetPro/budget_backup_2026-11-28_16-00-00.db</d:href></d:response>
          </d:multistatus>`;
        return new Response(xml, { status: 207 });
      }
      if (method === 'PUT') {
        return new Response('', { status: 201 });
      }
      if (method === 'DELETE') {
        return new Response('', { status: 204 });
      }
      return new Response('', { status: 200 });
    }) as any;

    saveBackupConfig(db, {
      nextcloud: {
        enabled: true,
        url: 'https://cloud.exemple.fr',
        username: 'yann',
        appPassword: 'app-pwd-2fa',
        remoteFolder: '/Backups/BudgetPro',
        retentionDays: 7,
        keepMonthlyArchive: false
      }
    });

    const testRes = await testNextcloudConnection(db, undefined, mockFetch);
    expect(testRes.success).toBe(true);
    expect(testRes.resolvedUrl).toBe('https://cloud.exemple.fr/remote.php/dav/files/yann/Backups/BudgetPro');
    expect(calls.some(c => c.method === 'MKCOL' && c.url.endsWith('/Backups'))).toBe(true);
    expect(calls[0].auth).toBe(`Basic ${Buffer.from('yann:app-pwd-2fa').toString('base64')}`);

    const cycleRes = await runBackupCycle(db, {
      trigger: 'manual',
      force: true,
      now: new Date(2026, 10, 28, 16, 0, 0),
      fetchImpl: mockFetch
    });

    expect(cycleRes.localOk).toBe(true);
    expect(cycleRes.nextcloudResult.status).toBe('synced');
    expect(cycleRes.snapshot?.nextcloudStatus).toBe('synced');
    expect(calls.some(c => c.method === 'PUT' && c.url.includes('budget_backup_2026-11-28_16-00-00.db'))).toBe(true);
    expect(calls.some(c => c.method === 'DELETE' && c.url.endsWith('budget_auto_2026-09-10.db'))).toBe(true);
  });

  it('7. résilience absolue : erreur réseau Nextcloud et miroir absent ne bloquent jamais le backup local SSD', async () => {
    const mirrorMissingPath = path.join(tempDir, 'nas_non_monte');
    const failingFetch: typeof fetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED Nextcloud offline');
    }) as any;

    saveBackupConfig(db, {
      nextcloud: {
        enabled: true,
        url: 'https://cloud.offline.test',
        username: 'yann',
        appPassword: 'pwd',
        remoteFolder: '/Backups'
      },
      mirror: {
        enabled: true,
        path: mirrorMissingPath
      }
    });

    const res = await runBackupCycle(db, {
      trigger: 'manual',
      force: true,
      fetchImpl: failingFetch
    });

    expect(res.localOk).toBe(true);
    expect(res.success).toBe(true);
    expect(res.snapshot?.integrityStatus).toBe('ok');
    expect(res.mirrorResult.status).toBe('unavailable');
    expect(res.nextcloudResult.status).toBe('failed');
    expect(res.nextcloudResult.message).toContain('ECONNREFUSED');
    expect(res.warnings.length).toBe(2);

    // Le fichier local SSD doit bien exister et être intègre
    expect(fs.existsSync(path.join(tempDir, 'backups', res.snapshot!.relativePath))).toBe(true);

    // Test avec miroir monté
    const mirrorOkPath = path.join(tempDir, 'nas_monte');
    fs.mkdirSync(mirrorOkPath, { recursive: true });
    saveBackupConfig(db, { mirror: { enabled: true, path: mirrorOkPath }, nextcloud: { enabled: false } });
    const resMirror = await runBackupCycle(db, { trigger: 'manual', force: true });
    expect(resMirror.mirrorResult.status).toBe('synced');
    expect(fs.existsSync(path.join(mirrorOkPath, resMirror.snapshot!.fileName))).toBe(true);
  });

  it('8. crée un Airbag automatique avant restauration / Safe Healer lorsque l’option est activée', async () => {
    saveBackupConfig(db, { local: { airbagEnabled: true } });
    const airbag = await triggerAirbagBackupIfEnabled(db, 'pre_healer');
    expect(airbag).not.toBeNull();
    expect(airbag!.type).toBe('airbag');
    expect(airbag!.integrityStatus).toBe('ok');

    saveBackupConfig(db, { local: { airbagEnabled: false } });
    const disabledAirbag = await triggerAirbagBackupIfEnabled(db, 'pre_restore');
    expect(disabledAirbag).toBeNull();
  });

  it('9. flux HTTP complet via routes /api/maintenance/backups/* (config, masquage mot de passe, run-now, pin 📌)', async () => {
    const server: http.Server = createServer(db);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      apiClient.setBaseUrl(baseUrl);
      const auth = await apiClient.auth.setup('admin_backup', 'password123');
      apiClient.setToken(auth.token);

      // Enregistrer la config via POST
      const postRes = await apiClient.maintenance.saveBackupConfig({
        schedule: {
          enabled: true,
          times: ['03:00', '14:00'],
          daysOfWeek: [1, 3, 5]
        },
        nextcloud: {
          enabled: false,
          url: 'https://cloud.test',
          remoteFolder: '/Backups',
          username: 'yann',
          hasAppPassword: false,
          appPassword: 'secret-token-2fa',
          retentionDays: 30,
          keepMonthlyArchive: true
        }
      });

      expect(postRes.success).toBe(true);
      expect(postRes.config.nextcloud.hasAppPassword).toBe(true);
      expect((postRes.config.nextcloud as any).appPassword).toBeUndefined();
      expect(postRes.nextScheduledRun).toBeTruthy();

      // Relire via GET : jamais de mot de passe en clair
      const getRes = await apiClient.maintenance.getBackupConfig();
      expect(getRes.config.nextcloud.hasAppPassword).toBe(true);
      expect((getRes.config.nextcloud as any).appPassword).toBeUndefined();
      expect(getRes.config.schedule.times).toEqual(['03:00', '14:00']);

      // Lancer Sauvegarder maintenant via POST /run-now
      const runRes = await apiClient.maintenance.runBackupNow();
      expect(runRes.localOk).toBe(true);
      expect(runRes.snapshot?.integrityStatus).toBe('ok');

      // Épingler 📌 via PATCH /pin
      const pinRes = await apiClient.maintenance.pinSnapshot(runRes.snapshot!.relativePath, true);
      expect(pinRes.success).toBe(true);
      expect(pinRes.pinned).toBe(true);

      // Vérifier dans /list
      const listRes = await apiClient.maintenance.listSnapshots();
      const target = listRes.snapshots.find(s => s.relativePath === runRes.snapshot!.relativePath);
      expect(target).toBeDefined();
      expect(target?.pinned).toBe(true);
      expect(target?.integrityStatus).toBe('ok');
    } finally {
      apiClient.setToken(null);
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});
