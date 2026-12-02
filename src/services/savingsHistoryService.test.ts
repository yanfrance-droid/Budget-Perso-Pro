import { describe, it, expect } from 'vitest';
import { getSavingsHistory, getAccountReferenceMonth } from './savingsHistoryService';
import type { Account, Transaction } from '../db/database';

const acc = (over: Partial<Account>): Account => ({
  id: 'a', name: 'Livret', type: 'savings', initialBalance: 0, referenceDate: '2026-10-28', ...over
});

const transfer = (id: string, date: string, amount: number, to: string, from = 'cc', status: Transaction['status'] = 'cleared'): Transaction => ({
  id, date, type: 'transfer', amount, status, accountId: from, destinationAccountId: to
});

describe('savingsHistoryService — Historique de l\'épargne du Dashboard', () => {

  it('1. Démarre au mois de référence des comptes : aucun solde inventé avant leur saisie', () => {
    const accounts = [
      acc({ id: 'lep', initialBalance: 1356.15 }),
      acc({ id: 'la', initialBalance: 18.02 }),
      acc({ id: 'ldds', initialBalance: 232.61 }),
      acc({ id: 'cc', type: 'checking', initialBalance: 0, referenceDate: '2026-10-26' })
    ];
    const txs = [
      transfer('t1', '2026-11-01', 200, 'lep'),
      transfer('t2', '2026-11-03', 1560.58, 'lep'),
      transfer('t3', '2026-11-03', 100, 'ldds'),
      transfer('t4', '2026-12-05', 50, 'la', 'cc', 'planned') // non pointé : ignoré
    ];

    const result = getSavingsHistory(accounts, txs, '2026-12');
    expect(result.map(r => r.month)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(result[0].totalSavings).toBe(1606.78);
    expect(result[1].totalSavings).toBe(3467.36);
    expect(result[2].totalSavings).toBe(3467.36);
  });

  it('2. Fenêtre glissante plafonnée à 12 mois pour des comptes anciens', () => {
    const result = getSavingsHistory([acc({ referenceDate: '2020-01-15', initialBalance: 1000 })], [], '2026-12');
    expect(result).toHaveLength(12);
    expect(result[0].month).toBe('2026-01');
    expect(result[11].month).toBe('2026-12');
    expect(result.every(r => r.totalSavings === 1000)).toBe(true);
  });

  it('3. Un compte saisi plus tard n\'est compté qu\'à partir de son propre mois de référence', () => {
    const accounts = [
      acc({ id: 'ancien', referenceDate: '2026-09-01', initialBalance: 500 }),
      acc({ id: 'nouveau', referenceDate: '2026-11-10', initialBalance: 300 })
    ];
    const result = getSavingsHistory(accounts, [], '2026-12');
    expect(result.map(r => [r.month, r.totalSavings])).toEqual([
      ['2026-09', 500], ['2026-10', 500], ['2026-11', 800], ['2026-12', 800]
    ]);
  });

  it('4. Un compte clôturé reste dans l\'historique des mois où il était ouvert', () => {
    const accounts = [
      acc({ id: 'ouvert', referenceDate: '2026-09-01', initialBalance: 100 }),
      acc({ id: 'clos', referenceDate: '2026-09-01', initialBalance: 400, isClosed: true, closedDate: '2026-11-20', closedBalance: 0 })
    ];
    // Clôture : le solde du livret est vidé vers l'autre livret avant la clôture
    const txs = [transfer('t1', '2026-11-20', 400, 'ouvert', 'clos')];
    const result = getSavingsHistory(accounts, txs, '2026-12');
    expect(result.map(r => [r.month, r.totalSavings])).toEqual([
      ['2026-09', 500], ['2026-10', 500], ['2026-11', 500], ['2026-12', 500]
    ]);
  });

  it('5. Après sa date de clôture, un compte clôturé compte pour 0 même si son solde calculé ne l\'est pas', () => {
    const accounts = [
      acc({ id: 'ouvert', referenceDate: '2026-09-01', initialBalance: 100 }),
      acc({ id: 'clos', referenceDate: '2026-09-01', initialBalance: 400, isClosed: true, closedDate: '2026-10-15' })
    ];
    const result = getSavingsHistory(accounts, [], '2026-12');
    expect(result.map(r => r.totalSavings)).toEqual([500, 500, 100, 100]);
  });

  it('6. États vides : aucun compte d\'épargne, ou uniquement des comptes clôturés', () => {
    expect(getSavingsHistory([], [], '2026-12')).toEqual([]);
    expect(getSavingsHistory([acc({ type: 'checking' })], [], '2026-12')).toEqual([]);
    expect(getSavingsHistory([acc({ isClosed: true, closedDate: '2026-11-01' })], [], '2026-12')).toEqual([]);
  });

  it('7. Compte sans date de référence : fenêtre complète de 12 mois (comportement historique)', () => {
    const result = getSavingsHistory([acc({ referenceDate: '' , initialBalance: 50 })], [], '2026-12');
    expect(result).toHaveLength(12);
    expect(getAccountReferenceMonth(acc({ referenceDate: '' }))).toBeNull();
    expect(getAccountReferenceMonth(acc({ referenceDate: '2026-10-28' }))).toBe('2026-10');
  });

  it('8. Lecture seule : aucune mutation des comptes ni des transactions', () => {
    const accounts = [acc({ initialBalance: 10 })];
    const txs = [transfer('t1', '2026-11-01', 5, 'a')];
    const snapshot = JSON.stringify({ accounts, txs });
    getSavingsHistory(accounts, txs, '2026-12');
    expect(JSON.stringify({ accounts, txs })).toBe(snapshot);
  });
});
