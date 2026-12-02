import type { Account, Transaction } from '../db/database';
import { calculateRealBalance } from '../engine/calculations';
import { shiftMonth } from './loanCapitalHistoryService';

export interface MonthlySavingsRecord {
  month: string; // AAAA-MM
  totalSavings: number;
}

/**
 * Mois (AAAA-MM) à partir duquel le solde d'un compte est connu de l'application :
 * le mois de sa date de référence (date à laquelle son solde initial a été saisi).
 * Retourne null si la date de référence est absente ou invalide.
 */
export function getAccountReferenceMonth(account: Account): string | null {
  const ref = account.referenceDate;
  if (!ref || !/^\d{4}-\d{2}/.test(ref)) return null;
  return ref.substring(0, 7);
}

/**
 * Historique du total de l'épargne (comptes `savings`) sur une fenêtre glissante se terminant au mois courant.
 *
 * Règles :
 * - Un compte n'est compté qu'à partir du mois de sa date de référence : avant, l'application ne connaît pas son solde.
 * - La courbe démarre au premier mois où au moins un compte d'épargne est connu (au plus tôt `monthsBack - 1` mois avant
 *   le mois courant) : aucune valeur n'est inventée pour la période antérieure à la saisie des comptes.
 * - Les comptes clôturés restent comptés : leur solde réel est ramené à 0 par les opérations de clôture
 *   (la clôture exige un solde nul), ce qui préserve l'historique des mois où ils étaient ouverts.
 *   Après la date de clôture, ils comptent pour 0.
 * - Le solde de chaque mois est le solde réel (opérations pointées) jusqu'à la fin de ce mois, identique
 *   au calcul de l'onglet Épargne pour le mois courant.
 * Fonction pure : ne modifie ni les comptes ni les transactions.
 */
export function getSavingsHistory(
  accounts: Account[] | undefined,
  transactions: Transaction[] | undefined,
  currentMonth: string,
  monthsBack = 12
): MonthlySavingsRecord[] {
  const savingsAccs = (accounts || []).filter(a => a.type === 'savings');
  if (savingsAccs.length === 0) return [];
  // Aucun compte d'épargne ouvert : même comportement qu'avant (état vide du graphique)
  if (!savingsAccs.some(a => !a.isClosed)) return [];

  const windowStart = shiftMonth(currentMonth, -(Math.max(1, monthsBack) - 1));

  const refMonths = savingsAccs.map(getAccountReferenceMonth);
  // Si un compte n'a pas de date de référence, on ne peut pas borner son début : fenêtre complète
  const earliestKnown = refMonths.some(m => m === null)
    ? windowStart
    : (refMonths as string[]).reduce((min, m) => (m < min ? m : min));
  const firstMonth = earliestKnown > windowStart ? earliestKnown : windowStart;
  if (firstMonth > currentMonth) return [];

  const months: string[] = [];
  for (let m = firstMonth; m <= currentMonth; m = shiftMonth(m, 1)) {
    months.push(m);
  }

  const txs = (transactions || []).filter(t => Boolean(t.date));

  return months.map(m => {
    const txUpToMonth = txs.filter(t => t.date.substring(0, 7) <= m);
    const total = savingsAccs.reduce((sum, acc, i) => {
      const refMonth = refMonths[i];
      if (refMonth && m < refMonth) return sum;
      const closedMonth = acc.isClosed && acc.closedDate ? acc.closedDate.substring(0, 7) : null;
      if (closedMonth && m > closedMonth) return sum;
      return sum + calculateRealBalance(acc, txUpToMonth);
    }, 0);
    return { month: m, totalSavings: Math.round(total * 100) / 100 };
  });
}
