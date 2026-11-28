// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import FixedExpenses from './FixedExpenses';
import VariableExpenses from './VariableExpenses';

let mockAccounts: any[] = [];
let mockCategories: any[] = [];
let mockTransactions: any[] = [];
let mockRecurrenceTemplates: any[] = [];
const mockSaveTransaction = vi.fn().mockImplementation(async (item: any) => item);
const mockSaveRecurrenceTemplate = vi.fn().mockImplementation(async (item: any) => item);
const mockUpdateTransactionStatus = vi.fn().mockResolvedValue({ success: true });
const mockRefreshAll = vi.fn().mockResolvedValue(undefined);

vi.mock('../contexts/ServerDataContext', () => ({
  useServerDataOptional: () => ({
    accounts: mockAccounts,
    categories: mockCategories,
    transactions: mockTransactions,
    recurrenceTemplates: mockRecurrenceTemplates,
    incomePayers: [],
    loans: [],
    generateMonthlyOccurrences: vi.fn().mockResolvedValue({ success: true }),
    saveTransaction: mockSaveTransaction,
    deleteTransaction: vi.fn(),
    saveRecurrenceTemplate: mockSaveRecurrenceTemplate,
    deleteRecurrenceTemplate: vi.fn(),
    updateTransactionStatus: mockUpdateTransactionStatus,
    saveCategory: vi.fn(),
    refreshAll: mockRefreshAll,
  })
}));

describe('Vérification du rendu réel des composants FixedExpenses et VariableExpenses', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockAccounts = [{
      id: 'acc_1',
      name: 'Compte Courant',
      type: 'checking',
      initialBalance: 2000,
      referenceDate: '2026-10-01'
    }];

    mockCategories = [
      {
        id: 'cat_fixed_1',
        name: 'Logement',
        type: 'fixed_expense',
        isArchived: false
      },
      {
        id: 'cat_var_1',
        name: 'Alimentation',
        type: 'variable_expense',
        isArchived: false
      }
    ];

    mockTransactions = [];
    mockRecurrenceTemplates = [];
  });

  it('Rendu sans crash de FixedExpenses (pas de violation des Rules of Hooks)', async () => {
    mockTransactions = [{
      id: 'tx_fixed_1',
      type: 'fixed_expense',
      amount: 500,
      date: `${new Date().toISOString().slice(0, 7)}-05`,
      recurrenceDay: 5,
      templateId: 'tpl_fixed_1',
      status: 'planned',
      accountId: 'acc_1',
      categoryId: 'cat_fixed_1',
      label: 'Loyer'
    }];

    render(<FixedExpenses />);

    expect(screen.getAllByText(/Charges fixes/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Loyer')).toBeDefined();
  });

  it('Rendu sans crash de VariableExpenses et ouverture du dialogue de suppression', async () => {
    mockTransactions = [{
      id: 'tx_var_1',
      type: 'variable_expense',
      amount: 150,
      date: `${new Date().toISOString().slice(0, 7)}-10`,
      recurrenceDay: 10,
      templateId: 'tpl_var_1',
      status: 'planned',
      accountId: 'acc_1',
      categoryId: 'cat_var_1',
      label: 'Courses hebdo'
    }];

    const { container } = render(<VariableExpenses />);

    expect(screen.getByText(/Charges variables/i)).toBeDefined();
    expect(screen.getByText('Courses hebdo')).toBeDefined();

    // Cliquer sur le bouton de suppression (icône corbeille)
    const deleteButtons = container.querySelectorAll('button.btn-icon');
    expect(deleteButtons.length).toBeGreaterThan(0);
    fireEvent.click(deleteButtons[deleteButtons.length - 1]);

    // Vérifier que le modal de suppression s'ouvre sans erreur
    await waitFor(() => {
      expect(screen.getByText(/Supprimer la charge récurrente/i)).toBeDefined();
      expect(screen.getByText(/Choix 1 — Supprimer pour ce mois de/i)).toBeDefined();
      expect(screen.getByText(/Choix 2 — Résilier le contrat/i)).toBeDefined();
    });
  });

  it('FixedExpenses : réactivation durable envoie explicitement disabledFromMonth: null (et jamais undefined)', async () => {
    const now = new Date();
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    mockRecurrenceTemplates = [{
      id: 'tpl_fixed_1',
      type: 'fixed_expense',
      amount: 500,
      recurrenceDay: 5,
      accountId: 'acc_1',
      categoryId: 'cat_fixed_1',
      label: 'Loyer',
      startDate: curMonth,
      isActive: false,
      disabledFromMonth: curMonth
    }];

    mockTransactions = [{
      id: 'tx_fixed_1',
      type: 'fixed_expense',
      amount: 500,
      date: `${curMonth}-05`,
      recurrenceDay: 5,
      templateId: 'tpl_fixed_1',
      status: 'disabled',
      accountId: 'acc_1',
      categoryId: 'cat_fixed_1',
      label: 'Loyer'
    }];

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<FixedExpenses />);

    fireEvent.click(screen.getByTitle('Cliquer pour changer le statut'));
    const dropdown = document.querySelector('.status-badge-dropdown') as HTMLElement;
    expect(dropdown).not.toBeNull();
    fireEvent.click(within(dropdown).getByText('Prévu'));

    await waitFor(() => {
      const payload = mockSaveRecurrenceTemplate.mock.calls[0]?.[0];
      expect(payload).toBeDefined();
      expect(payload.isActive).toBe(true);
      expect('disabledFromMonth' in payload).toBe(true);
      expect(payload.disabledFromMonth).toBeNull();
      expect(JSON.parse(JSON.stringify(payload)).disabledFromMonth).toBeNull();
    });

    confirmSpy.mockRestore();
  });

  it('VariableExpenses : réactivation durable envoie disabledFromMonth: null et passage en ponctuel envoie templateId/recurrenceDay: null', async () => {
    const now = new Date();
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    mockRecurrenceTemplates = [{
      id: 'tpl_var_1',
      type: 'variable_expense',
      amount: 150,
      recurrenceDay: 10,
      accountId: 'acc_1',
      categoryId: 'cat_var_1',
      label: 'Courses hebdo',
      startDate: curMonth,
      isActive: false,
      disabledFromMonth: curMonth
    }];

    mockTransactions = [{
      id: 'tx_var_1',
      type: 'variable_expense',
      amount: 150,
      date: `${curMonth}-10`,
      recurrenceDay: 10,
      templateId: 'tpl_var_1',
      status: 'disabled',
      accountId: 'acc_1',
      categoryId: 'cat_var_1',
      label: 'Courses hebdo'
    }];

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    const { container, rerender } = render(<VariableExpenses />);

    // 1. Réactivation durable via le sélecteur de statut
    fireEvent.click(screen.getByTitle('Cliquer pour changer le statut'));
    const dropdown = document.querySelector('.status-badge-dropdown') as HTMLElement;
    expect(dropdown).not.toBeNull();
    fireEvent.click(within(dropdown).getByText('Prévu'));

    await waitFor(() => {
      const payload = mockSaveRecurrenceTemplate.mock.calls[0]?.[0];
      expect(payload).toBeDefined();
      expect(payload.isActive).toBe(true);
      expect(payload.disabledFromMonth).toBeNull();
      expect(JSON.parse(JSON.stringify(payload)).disabledFromMonth).toBeNull();
    });

    // 2. Décocher la récurrence en modification envoie templateId: null et recurrenceDay: null
    mockSaveTransaction.mockClear();
    mockTransactions = [{
      ...mockTransactions[0],
      status: 'planned'
    }];
    rerender(<VariableExpenses />);

    const iconBtns = container.querySelectorAll('button.btn-icon');
    fireEvent.click(iconBtns[iconBtns.length - 2]);
    const checkbox = screen.getByLabelText(/Répéter tous les mois/i) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => {
      const txPayload = mockSaveTransaction.mock.calls[0]?.[0];
      expect(txPayload).toBeDefined();
      expect(txPayload.templateId).toBeNull();
      expect(txPayload.recurrenceDay).toBeNull();
      const serialized = JSON.parse(JSON.stringify(txPayload));
      expect(serialized.templateId).toBeNull();
      expect(serialized.recurrenceDay).toBeNull();
    });

    confirmSpy.mockRestore();
  });
});
