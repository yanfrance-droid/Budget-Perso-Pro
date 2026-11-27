import { describe, it, expect, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { initDatabase, cleanupParasiteVariableTemplates } from './db';

describe('Migration: cleanupParasiteVariableTemplates', () => {
  let db: DatabaseSync;
  let accountId: string;

  beforeEach(() => {
    db = initDatabase(':memory:');
    // Supprimer l'éventuelle trace déjà enregistrée par initDatabase() pour tester la fonction isolément
    db.exec("DELETE FROM app_settings WHERE key = 'migration_cleanup_parasite_variable_templates';");

    // Récupérer le compte par défaut seedé par initDatabase()
    const acc = db.prepare("SELECT id FROM accounts LIMIT 1").get() as { id: string };
    accountId = acc.id;

    // Créer la catégorie Gazoil
    db.prepare(`
      INSERT INTO categories (id, name, type)
      VALUES ('cat-gazoil', 'Gazoil', 'variable_expense')
    `).run();
  });

  it('nettoie les templates parasites, détache les tickets passés et supprime les occurrences futures', () => {
    const legitimateId = 'legit-gazoil-240';
    const parasite1Id = '70504fe2-65f3-4cd4-a1be-db64926b6d38';
    const parasite2Id = 'bc528502-925d-4b62-9a9b-bf4554bd068f';

    // 1. Insertion du template légitime (240 €)
    db.prepare(`
      INSERT INTO recurrence_templates (id, type, amount, recurrenceDay, accountId, categoryId, label, notes, startDate, isActive, createdAt, updatedAt)
      VALUES (?, 'variable_expense', 240.0, 5, ?, 'cat-gazoil', 'Gazoil prévision', '', '2026-11', 1, datetime('now'), datetime('now'))
    `).run(legitimateId, accountId);

    // 2. Insertion des deux templates parasites créés pour des tickets ponctuels
    db.prepare(`
      INSERT INTO recurrence_templates (id, type, amount, recurrenceDay, accountId, categoryId, label, notes, startDate, isActive, createdAt, updatedAt)
      VALUES (?, 'variable_expense', 99.49, 15, ?, 'cat-gazoil', 'gazoil s4', '', '2026-11', 1, datetime('now'), datetime('now'))
    `).run(parasite1Id, accountId);

    db.prepare(`
      INSERT INTO recurrence_templates (id, type, amount, recurrenceDay, accountId, categoryId, label, notes, startDate, isActive, createdAt, updatedAt)
      VALUES (?, 'variable_expense', 28.48, 23, ?, 'cat-gazoil', 'Gazoil', '', '2026-11', 1, datetime('now'), datetime('now'))
    `).run(parasite2Id, accountId);

    // 3. Transactions novembre (< 2026-12-01)
    db.prepare(`
      INSERT INTO transactions (id, type, label, amount, accountId, categoryId, date, status, templateId, recurrenceDay)
      VALUES 
        ('tx-legit-nov', 'variable_expense', 'Gazoil prévision', 44.47, ?, 'cat-gazoil', '2026-11-05', 'planned', ?, 5),
        ('tx-para1-nov', 'variable_expense', 'gazoil s4', 99.49, ?, 'cat-gazoil', '2026-11-15', 'cleared', ?, 15),
        ('tx-para2-nov', 'variable_expense', 'Gazoil', 28.48, ?, 'cat-gazoil', '2026-11-23', 'cleared', ?, 23)
    `).run(accountId, legitimateId, accountId, parasite1Id, accountId, parasite2Id);

    // 4. Transactions décembre (>= 2026-12-01)
    db.prepare(`
      INSERT INTO transactions (id, type, label, amount, accountId, categoryId, date, status, templateId, recurrenceDay)
      VALUES 
        ('tx-legit-dec', 'variable_expense', 'Gazoil prévision', 240.0, ?, 'cat-gazoil', '2026-12-05', 'planned', ?, 5),
        ('tx-para1-dec', 'variable_expense', 'gazoil s4', 99.49, ?, 'cat-gazoil', '2026-12-15', 'planned', ?, 15),
        ('tx-para2-dec', 'variable_expense', 'Gazoil', 28.48, ?, 'cat-gazoil', '2026-12-23', 'planned', ?, 23)
    `).run(accountId, legitimateId, accountId, parasite1Id, accountId, parasite2Id);

    // 5. Exécution de la migration
    const res = cleanupParasiteVariableTemplates(db);
    expect(res.executed).toBe(true);
    expect(res.cleanedCount).toBe(2);

    // 6. Vérifications :
    // A. Templates : seul le légitime subsiste
    const remainingTemplates = db.prepare("SELECT id, label, amount FROM recurrence_templates WHERE type = 'variable_expense'").all() as any[];
    expect(remainingTemplates).toHaveLength(1);
    expect(remainingTemplates[0].id).toBe(legitimateId);
    expect(remainingTemplates[0].amount).toBe(240.0);

    // B. Transactions de novembre pour les parasites : conservées mais détachées
    const novPara1 = db.prepare("SELECT * FROM transactions WHERE id = 'tx-para1-nov'").get() as any;
    expect(novPara1).toBeDefined();
    expect(novPara1.amount).toBe(99.49);
    expect(novPara1.status).toBe('cleared');
    expect(novPara1.templateId).toBeNull();
    expect(novPara1.recurrenceDay).toBeNull();

    const novPara2 = db.prepare("SELECT * FROM transactions WHERE id = 'tx-para2-nov'").get() as any;
    expect(novPara2).toBeDefined();
    expect(novPara2.amount).toBe(28.48);
    expect(novPara2.status).toBe('cleared');
    expect(novPara2.templateId).toBeNull();
    expect(novPara2.recurrenceDay).toBeNull();

    // C. Transactions futures pour les parasites : supprimées
    const decPara1 = db.prepare("SELECT * FROM transactions WHERE id = 'tx-para1-dec'").get();
    const decPara2 = db.prepare("SELECT * FROM transactions WHERE id = 'tx-para2-dec'").get();
    expect(decPara1).toBeUndefined();
    expect(decPara2).toBeUndefined();

    // D. Transaction future légitime : intacte
    const decLegit = db.prepare("SELECT * FROM transactions WHERE id = 'tx-legit-dec'").get() as any;
    expect(decLegit).toBeDefined();
    expect(decLegit.templateId).toBe(legitimateId);
    expect(decLegit.amount).toBe(240.0);

    // E. Idempotence : une seconde exécution ne fait rien
    const res2 = cleanupParasiteVariableTemplates(db);
    expect(res2.executed).toBe(false);
    expect(res2.cleanedCount).toBe(0);
  });
});
