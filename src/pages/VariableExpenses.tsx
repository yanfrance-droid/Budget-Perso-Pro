import React, { useState, useMemo, useEffect, useRef } from 'react';
import { generateId } from '../db/database';
import type { Transaction } from '../db/database';
import { Card, Button, Modal, StatusBadgeSelect, AccountSelect, AmountInput } from '../components/ui/Components';
import { MobileFilterAccordion } from '../components/ui/MobileFilterAccordion';
import { Plus, Edit2, Trash2, Filter, AlertTriangle, CheckCircle, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';

const VARIABLE_EXPENSE_STATUS_OPTIONS = [
  { value: 'cleared', label: 'Débité' },
  { value: 'pending', label: 'En attente' },
  { value: 'planned', label: 'Prévu' },
  { value: 'disabled', label: 'Désactivé' }
];

import { useServerDataOptional } from '../contexts/ServerDataContext';
import { getCurrentMonth, getCurrentDate, formatDateFr } from '../utils/dateUtils';
import { IntegritySectionBadge } from '../components/IntegritySectionBadge';
import { useQuickAddListener } from '../hooks/useQuickAddListener';

export default function VariableExpenses() {
  const serverData = useServerDataOptional();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isRecurring, setIsRecurring] = useState(false);
  const quickAddRef = useRef<() => void>(() => {});
  useQuickAddListener('/charges-variables', () => quickAddRef.current());
  
  // Modal de choix explicite pour la désactivation d'une charge récurrente
  const [deactivateChoiceModal, setDeactivateChoiceModal] = useState<{
    isOpen: boolean;
    source: 'table' | 'form';
    expense?: Transaction;
    pendingFormData?: {
      date: string;
      amount: number;
      recurrenceDay: number;
      formData: Partial<Transaction>;
    };
  }>({ isOpen: false, source: 'table' });
  
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    expense?: Transaction;
  }>({ isOpen: false });
  
  const currentMonth = getCurrentMonth();
  const [selectedMonth, setSelectedMonth] = useState(() => currentMonth);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  const toggleCategoryCollapse = (catId: string) => {
    setCollapsedCategories(prev => ({
      ...prev,
      [catId]: !prev[catId]
    }));
  };

  const expenses = (serverData?.transactions || []).filter(t => t.type === 'variable_expense');
  const categories = (serverData?.categories || []).filter(c => c.type === 'variable_expense');
  const accounts = serverData?.accounts || [];

  const [formData, setFormData] = useState<Partial<Transaction>>({});

  // Notification du Watchdog universel & génération des échéances uniquement si selectedMonth >= currentMonth (passé 100% lecture seule)
  useEffect(() => {
    if (selectedMonth) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pbp-active-month-changed', { detail: { month: selectedMonth } }));
      }
      if (serverData && selectedMonth >= currentMonth) {
        serverData.generateMonthlyOccurrences(selectedMonth).catch(console.error);
      }
    }
  }, [selectedMonth, currentMonth, serverData]);

  // Charges impayées des mois précédents (non réglées)
  const pastUnpaidExpenses = useMemo(() => {
    if (!expenses) return [];
    const startOfSelectedMonth = `${selectedMonth}-01`;
    return expenses.filter(exp => 
      exp.date < startOfSelectedMonth &&
      exp.status !== 'cleared' &&
      exp.status !== 'disabled'
    ).sort((a, b) => a.date.localeCompare(b.date));
  }, [expenses, selectedMonth]);

  const totalPastUnpaid = useMemo(() => {
    return pastUnpaidExpenses.reduce((sum, exp) => sum + (Number(exp.amount) || 0), 0);
  }, [pastUnpaidExpenses]);

  const monthExpenses = useMemo(() => {
    if (!expenses) return [];
    
    return expenses
      .filter(exp => selectedMonth ? exp.date.startsWith(selectedMonth) : true)
      .map(exp => ({ ...exp, _computedDate: exp.date }))
      .sort((a, b) => (a._computedDate || a.date).localeCompare(b._computedDate || b.date));
  }, [expenses, selectedMonth]);

  const displayedExpenses = useMemo(() => {
    return monthExpenses.filter(expense => {
      const matchCategory = selectedCategory ? expense.categoryId === selectedCategory : true;
      const matchStatus = selectedStatus ? expense.status === selectedStatus : true;
      return matchCategory && matchStatus;
    });
  }, [monthExpenses, selectedCategory, selectedStatus]);

  const { totalMonth, totalPaid, totalPending, totalPlanned } = useMemo(() => {
    let totalMonth = 0;
    let totalPaid = 0;
    let totalPending = 0;
    let totalPlanned = 0;

    monthExpenses.forEach(exp => {
      if (exp.status !== 'disabled') {
        const amt = Number(exp.amount) || 0;
        totalMonth += amt;
        if (exp.status === 'cleared') totalPaid += amt;
        else if (exp.status === 'pending') totalPending += amt;
        else if (exp.status === 'planned') totalPlanned += amt;
      }
    });

    return { totalMonth, totalPaid, totalPending, totalPlanned };
  }, [monthExpenses]);

  const groupedExpenses = useMemo(() => {
    if (!displayedExpenses) return [];

    const groupsMap = new Map<string, {
      id: string;
      name: string;
      expenses: typeof displayedExpenses;
      total: number;
    }>();

    const knownCatMap = new Map((categories || []).map(c => [c.id, c]));

    displayedExpenses.forEach(exp => {
      const catId = exp.categoryId && knownCatMap.has(exp.categoryId) ? exp.categoryId : '__uncategorized__';
      const cat = exp.categoryId ? knownCatMap.get(exp.categoryId) : undefined;
      const catName = cat?.name || (exp.categoryId ? 'Catégorie inconnue' : 'Sans catégorie');

      if (!groupsMap.has(catId)) {
        groupsMap.set(catId, {
          id: catId,
          name: catName,
          expenses: [],
          total: 0
        });
      }
      const group = groupsMap.get(catId)!;
      group.expenses.push(exp);
      if (exp.status !== 'disabled') {
        group.total += Number(exp.amount) || 0;
      }
    });

    return Array.from(groupsMap.values()).sort((a, b) => {
      if (a.id === '__uncategorized__') return 1;
      if (b.id === '__uncategorized__') return -1;
      const idxA = (categories || []).findIndex(c => c.id === a.id);
      const idxB = (categories || []).findIndex(c => c.id === b.id);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      return a.name.localeCompare(b.name, 'fr');
    });
  }, [displayedExpenses, categories]);

  if (expenses === undefined || categories === undefined || accounts === undefined) {
    return <div style={{ padding: '2rem', textAlign: 'center' }}>Chargement des données...</div>;
  }

  const handleMarkCleared = async (expense: Transaction) => {
    if (serverData) {
      await serverData.updateTransactionStatus(expense.id, 'cleared');
    }
  };

  // Actions du modal à 3 choix de désactivation
  const handleConfirmDeactivateDurable = async () => {
    if (deactivateChoiceModal.source === 'table' && deactivateChoiceModal.expense) {
      const exp = deactivateChoiceModal.expense;
      if (serverData) {
        if (exp.templateId) {
          const tpl = serverData.recurrenceTemplates.find(t => t.id === exp.templateId);
          if (tpl) {
            await serverData.saveRecurrenceTemplate({
              ...tpl,
              disabledFromMonth: selectedMonth
            });
          }
        }
        await serverData.updateTransactionStatus(exp.id, 'disabled');
        await serverData.refreshAll();
      }
    } else if (deactivateChoiceModal.source === 'form' && editingId && deactivateChoiceModal.pendingFormData) {
      const { formData: pendingData, date, amount, recurrenceDay } = deactivateChoiceModal.pendingFormData;
      if (serverData) {
        if (pendingData.templateId) {
          const tpl = serverData.recurrenceTemplates.find(t => t.id === pendingData.templateId);
          if (tpl) {
            await serverData.saveRecurrenceTemplate({
              ...tpl,
              disabledFromMonth: selectedMonth
            });
          }
        }
        await serverData.saveTransaction({
          ...pendingData,
          id: editingId,
          date,
          amount,
          recurrenceDay,
          status: 'disabled',
          isCustomized: true
        });
        await serverData.refreshAll();
      }
      setIsModalOpen(false);
    }
    setDeactivateChoiceModal({ isOpen: false, source: 'table' });
  };

  const handleConfirmDeactivateSingle = async () => {
    if (deactivateChoiceModal.source === 'table' && deactivateChoiceModal.expense) {
      const exp = deactivateChoiceModal.expense;
      if (serverData) {
        await serverData.updateTransactionStatus(exp.id, 'disabled');
      }
    } else if (deactivateChoiceModal.source === 'form' && editingId && deactivateChoiceModal.pendingFormData) {
      const { formData: pendingData, date, amount, recurrenceDay } = deactivateChoiceModal.pendingFormData;
      if (serverData) {
        await serverData.saveTransaction({
          ...pendingData,
          id: editingId,
          date,
          amount,
          recurrenceDay,
          status: 'disabled',
          isCustomized: true
        });
      }
      setIsModalOpen(false);
    }
    setDeactivateChoiceModal({ isOpen: false, source: 'table' });
  };

  const handleCancelDeactivate = () => {
    setDeactivateChoiceModal({ isOpen: false, source: 'table' });
  };

  const handleUpdateStatus = async (expense: Transaction, newStatus: string) => {
    if (newStatus === 'disabled') {
      if (expense.templateId || expense.recurrenceDay) {
        setDeactivateChoiceModal({
          isOpen: true,
          source: 'table',
          expense
        });
      } else if (serverData) {
        await serverData.updateTransactionStatus(expense.id, 'disabled');
      }
      return;
    }

    if (expense.status === 'disabled' && newStatus !== 'disabled') {
      if (expense.templateId) {
        const tpl = serverData?.recurrenceTemplates.find(t => t.id === expense.templateId);
        if (tpl && (tpl.disabledFromMonth || !tpl.isActive)) {
          const isDurable = window.confirm(
            "Cette charge variable était désactivée pour les mois futurs.\n\n" +
            "• Cliquez sur OK pour RÉACTIVER CETTE CHARGE POUR CE MOIS ET TOUS LES MOIS FUTURS.\n" +
            "• Cliquez sur Annuler pour RÉACTIVER UNIQUEMENT POUR CE MOIS (les mois suivants resteront désactivés)."
          );
          if (serverData) {
            if (isDurable) {
              await serverData.saveRecurrenceTemplate({
                ...tpl,
                disabledFromMonth: null as any,
                isActive: true
              });
            }
            await serverData.updateTransactionStatus(expense.id, newStatus as any);
            if (isDurable) {
              await serverData.refreshAll();
            }
            return;
          }
        }
      }
    }

    if (serverData) {
      await serverData.updateTransactionStatus(expense.id, newStatus as any);
    }
  };

  const handleOpen = (expense?: Transaction) => {
    if (expense) {
      setEditingId(expense.id);
      setFormData(expense);
      setIsRecurring(Boolean(expense.templateId || expense.recurrenceDay));
    } else {
      setEditingId(null);
      const today = getCurrentDate();
      const defaultDate = today.startsWith(selectedMonth) ? today : `${selectedMonth}-01`;
      setFormData({
        date: defaultDate,
        recurrenceDay: new Date().getDate(),
        amount: 0,
        status: 'planned',
        label: '',
        notes: '',
        categoryId: categories?.[0]?.id || '',
        accountId: accounts?.[0]?.id || '',
        type: 'variable_expense'
      });
      setIsRecurring(false);
    }
    setIsModalOpen(true);
  };
  quickAddRef.current = () => handleOpen();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.accountId || !formData.categoryId || formData.amount === undefined || isNaN(formData.amount)) {
      alert("Veuillez remplir tous les champs obligatoires.");
      return;
    }
    
    const finalAmount = Number(formData.amount);
    const [selYear, selMonth] = selectedMonth.split('-').map(Number);
    const daysInMonth = new Date(selYear, selMonth, 0).getDate();
    const safeDay = Math.min(Math.max(1, formData.recurrenceDay || 1), daysInMonth);
    const realDate = isRecurring
      ? `${selYear}-${String(selMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`
      : (formData.date || `${selYear}-${String(selMonth).padStart(2, '0')}-01`);

    if (editingId) {
      const existing = serverData?.transactions.find(t => t.id === editingId);
      const targetStatus = formData.status;

      // Cas 1 : Désactivation depuis le formulaire Modifier (avec ou sans templateId pour charge récurrente)
      if (targetStatus === 'disabled' && existing?.status !== 'disabled' && (formData.templateId || (isRecurring && formData.recurrenceDay))) {
        setDeactivateChoiceModal({
          isOpen: true,
          source: 'form',
          pendingFormData: {
            date: realDate,
            amount: finalAmount,
            recurrenceDay: safeDay,
            formData
          }
        });
        return;
      }

      if (formData.templateId) {
        if (!isRecurring) {
          // L'utilisateur a explicitement décoché la récurrence : détacher cette occurrence du template
          if (serverData) {
            await serverData.saveTransaction({
              ...formData,
              id: editingId,
              date: realDate,
              amount: finalAmount,
              templateId: null as any,
              recurrenceDay: null as any,
              isCustomized: true,
              type: 'variable_expense'
            });
            await serverData.refreshAll();
          }
        } else {
          // Cas 2 : Réactivation depuis le formulaire Modifier
          if (existing?.status === 'disabled' && targetStatus && targetStatus !== 'disabled') {
            const tpl = serverData?.recurrenceTemplates.find(t => t.id === formData.templateId);
            if (tpl && (tpl.disabledFromMonth || !tpl.isActive)) {
              const isDurable = window.confirm(
                "Cette charge variable était désactivée pour les mois futurs.\n\n" +
                "• Cliquez sur OK pour RÉACTIVER CETTE CHARGE POUR CE MOIS ET TOUS LES MOIS FUTURS.\n" +
                "• Cliquez sur Annuler pour RÉACTIVER UNIQUEMENT POUR CE MOIS (les mois suivants resteront désactivés)."
              );

              if (serverData) {
                if (isDurable) {
                  await serverData.saveRecurrenceTemplate({
                    ...tpl,
                    disabledFromMonth: null as any,
                    isActive: true
                  });
                }
                await serverData.saveTransaction({
                  ...formData,
                  id: editingId,
                  date: realDate,
                  amount: finalAmount,
                  recurrenceDay: safeDay,
                  isCustomized: true
                });
                if (isDurable) {
                  await serverData.refreshAll();
                }
              }
            } else {
              if (serverData) {
                await serverData.saveTransaction({
                  ...formData,
                  id: editingId,
                  date: realDate,
                  amount: finalAmount,
                  recurrenceDay: safeDay,
                  isCustomized: true
                });
              }
            }
          } 
          // Cas 3 : Modification classique de l'occurrence du mois sélectionné :
          // Proposer le choix entre modifier ce mois uniquement ou tous les mois futurs
          else {
            const updateFutureMonths = window.confirm(
              "Souhaitez-vous appliquer ces modifications (montant, libellé, etc.) également pour TOUS LES MOIS FUTURS ?\n\n" +
              "• Cliquez sur OK pour mettre à jour ce mois et tous les mois suivants.\n" +
              "• Cliquez sur Annuler pour modifier UNIQUEMENT ce mois-ci."
            );

            if (serverData) {
              if (updateFutureMonths) {
                const tpl = serverData.recurrenceTemplates.find(t => t.id === formData.templateId);
                if (tpl) {
                  await serverData.saveRecurrenceTemplate({
                    ...tpl,
                    amount: finalAmount,
                    label: formData.label || tpl.label,
                    accountId: formData.accountId || tpl.accountId,
                    categoryId: formData.categoryId || tpl.categoryId,
                    notes: formData.notes !== undefined ? formData.notes : tpl.notes,
                    recurrenceDay: safeDay,
                    updateFutureOccurrencesFromDate: realDate
                  });
                }
              }

              await serverData.saveTransaction({
                ...formData,
                id: editingId,
                date: realDate,
                amount: finalAmount,
                recurrenceDay: safeDay,
                isCustomized: !updateFutureMonths
              });

              if (updateFutureMonths) {
                await serverData.refreshAll();
              }
            }
          }
        }
      } else if (isRecurring) {
        // Conversion d'une dépense ponctuelle existante en modèle récurrent
        if (serverData) {
          const tpl = await serverData.saveRecurrenceTemplate({
            type: 'variable_expense',
            amount: finalAmount,
            recurrenceDay: safeDay,
            accountId: formData.accountId,
            categoryId: formData.categoryId,
            label: formData.label || '',
            notes: formData.notes || '',
            startDate: selectedMonth,
            isActive: true
          });
          await serverData.saveTransaction({
            ...formData,
            id: editingId,
            templateId: tpl.id,
            recurrenceDay: safeDay,
            amount: finalAmount,
            date: realDate,
            status: formData.status
          });
          await serverData.generateMonthlyOccurrences(selectedMonth);
          await serverData.refreshAll();
        }
      } else {
        // Dépense ponctuelle normale
        if (serverData) {
          await serverData.saveTransaction({
            ...formData,
            id: editingId,
            date: realDate,
            amount: finalAmount,
            templateId: null as any,
            recurrenceDay: null as any,
            type: 'variable_expense'
          });
        }
      }
    } else {
      const targetStatus = formData.status || 'planned';
      if (serverData) {
        if (isRecurring) {
          const tpl = await serverData.saveRecurrenceTemplate({
            type: 'variable_expense',
            amount: finalAmount,
            recurrenceDay: safeDay,
            accountId: formData.accountId,
            categoryId: formData.categoryId,
            label: formData.label || '',
            notes: formData.notes || '',
            startDate: selectedMonth,
            isActive: true
          });
          const occId = `${tpl.id}_${selectedMonth}`;
          await serverData.saveTransaction({
            id: occId,
            type: 'variable_expense',
            label: formData.label || '',
            amount: finalAmount,
            accountId: formData.accountId,
            categoryId: formData.categoryId,
            recurrenceDay: safeDay,
            date: realDate,
            expectedDate: realDate,
            status: targetStatus,
            templateId: tpl.id,
            isCustomized: targetStatus !== 'planned',
            notes: formData.notes || ''
          });
          await serverData.generateMonthlyOccurrences(selectedMonth);
          await serverData.refreshAll();
        } else {
          // Dépense ponctuelle : enregistrée uniquement pour ce mois sans créer de template récurrent
          await serverData.saveTransaction({
            id: generateId(),
            type: 'variable_expense',
            label: formData.label || '',
            amount: finalAmount,
            accountId: formData.accountId,
            categoryId: formData.categoryId,
            recurrenceDay: undefined,
            date: realDate,
            expectedDate: realDate,
            status: targetStatus,
            templateId: undefined,
            isCustomized: true,
            notes: formData.notes || ''
          });
          await serverData.refreshAll();
        }
      }
    }
    setIsModalOpen(false);
  };

  const handleDelete = async (expense: Transaction) => {
    // 1. Charge récurrente (avec templateId) : ouvrir la boîte de dialogue avec 2 choix explicites
    if (expense.templateId) {
      setDeleteModalState({
        isOpen: true,
        expense
      });
      return;
    }

    // 2. Charge ponctuelle : confirmation puis suppression (soft-delete avec Undo)
    const isCleared = expense.status === 'cleared';
    const confirmMsg = isCleared
      ? "Cette charge a déjà été pointée comme débitée.\n\nVoulez-vous vraiment la supprimer ? (Vous pourrez annuler l'action avec Ctrl+Z)"
      : "Voulez-vous supprimer cette charge variable ?";

    if (window.confirm(confirmMsg)) {
      if (serverData) {
        await serverData.deleteTransaction(expense.id);
      }
    }
  };

  const handleConfirmTerminateContract = async () => {
    if (!deleteModalState.expense?.templateId) return;
    try {
      if (serverData) {
        // Résiliation du contrat à partir du mois sélectionné :
        // Purge les occurrences prévisionnelles futures (planned), conserve intact tout le passé pointé
        await serverData.deleteRecurrenceTemplate(deleteModalState.expense.templateId, `${selectedMonth}-01`);
      }
      setDeleteModalState({ isOpen: false });
    } catch (err: any) {
      console.error("Erreur lors de la résiliation du contrat :", err);
      alert(err.message || "Erreur lors de la résiliation du contrat.");
    }
  };

  const handleConfirmDeactivateMonthOnly = async () => {
    if (!deleteModalState.expense) return;
    try {
      if (serverData) {
        await serverData.deleteTransaction(deleteModalState.expense.id);
      }
      setDeleteModalState({ isOpen: false });
    } catch (err: any) {
      console.error("Erreur lors de la suppression de l'échéance :", err);
      alert(err.message || "Erreur lors de la suppression de l'échéance.");
    }
  };

  const handleAddCategory = async () => {
    const name = window.prompt('Nom de la nouvelle catégorie :');
    if (name) {
      const newCat = { id: generateId(), name, type: 'variable_expense' as const, isArchived: false };
      if (serverData) {
        const saved = await serverData.saveCategory(newCat);
        setFormData({...formData, categoryId: saved.id});
      }
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <h1 style={{ margin: 0 }}>Charges variables</h1>
          <IntegritySectionBadge type="variable_expense" month={selectedMonth} />
        </div>
        <Button onClick={() => handleOpen()} icon={<Plus size={16} />}>Ajouter une charge</Button>
      </div>

      <MobileFilterAccordion
        month={selectedMonth}
        categoryName={selectedCategory ? categories?.find(c => c.id === selectedCategory)?.name : undefined}
        statusLabel={selectedStatus ? VARIABLE_EXPENSE_STATUS_OPTIONS.find(o => o.value === selectedStatus)?.label : undefined}
        hasActiveFilters={Boolean(selectedCategory || selectedStatus)}
      >
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: '150px' }}>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Filter size={16}/> Mois</label>
            <input 
              type="month" 
              className="form-control" 
              value={selectedMonth} 
              onChange={e => setSelectedMonth(e.target.value)} 
            />
          </div>
          <div className="form-group" style={{ marginBottom: 0, flex: 1, minWidth: '180px' }}>
            <label className="form-label">Catégorie</label>
            <select 
              className="form-control" 
              value={selectedCategory} 
              onChange={e => setSelectedCategory(e.target.value)}
            >
              <option value="">Toutes les catégories</option>
              {categories?.map(c => (
                <option key={c.id} value={c.id}>{c.name} {c.isArchived ? '(Archivée)' : ''}</option>
              ))}
            </select>
          </div>
          <div className="form-group" style={{ marginBottom: 0, flex: 1, minWidth: '180px' }}>
            <label className="form-label">Statut</label>
            <select 
              className="form-control" 
              value={selectedStatus} 
              onChange={e => setSelectedStatus(e.target.value)}
            >
              <option value="">Tous les statuts</option>
              {VARIABLE_EXPENSE_STATUS_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          {(selectedCategory || selectedStatus) && (
            <div style={{ marginBottom: 0 }}>
              <Button 
                variant="outline" 
                onClick={() => { setSelectedCategory(''); setSelectedStatus(''); }}
                icon={<RotateCcw size={14} />}
                style={{ height: '38px', whiteSpace: 'nowrap' }}
              >
                Réinitialiser les filtres
              </Button>
            </div>
          )}
        </div>
      </MobileFilterAccordion>

      <div className="cards-grid mobile-compact-kpis" style={{ marginBottom: '1.5rem' }}>
        <Card title="Total mensuel" value={`${totalMonth.toLocaleString('fr-FR', {minimumFractionDigits: 2})} €`} />
        <Card title="Déjà payé" value={`${totalPaid.toLocaleString('fr-FR', {minimumFractionDigits: 2})} €`} />
        <Card title="Reste à payer (Prévu + En attente)" value={`${(totalPending + totalPlanned).toLocaleString('fr-FR', {minimumFractionDigits: 2})} €`} />
      </div>

      {pastUnpaidExpenses.length > 0 && (
        <div style={{
          marginBottom: '1.5rem',
          backgroundColor: '#fffbeb',
          border: '1px solid #fcd34d',
          borderRadius: '0.5rem',
          padding: '1.25rem',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#b45309', fontWeight: 700 }}>
              <AlertTriangle size={18} />
              <span>Charges impayées / En retard des mois précédents ({pastUnpaidExpenses.length})</span>
            </div>
            <span style={{ fontSize: '0.875rem', color: '#92400e', fontWeight: 600 }}>
              Total dû : -{totalPastUnpaid.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €
            </span>
          </div>
          <div className="table-container" style={{ margin: 0, backgroundColor: '#ffffff', borderRadius: '0.375rem' }}>
            <table className="table mobile-card-table" style={{ margin: 0 }}>
              <thead>
                <tr>
                  <th>Date d'origine</th>
                  <th>Libellé</th>
                  <th>Catégorie</th>
                  <th>Montant</th>
                  <th>Statut</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pastUnpaidExpenses.map(exp => {
                  const cat = categories?.find(c => c.id === exp.categoryId);
                  return (
                    <tr key={exp.id}>
                      <td className="mc-date"><strong>{exp.date}</strong></td>
                      <td className="mc-label">{exp.label}</td>
                      <td className="mc-meta">{cat?.name || 'Inconnue'}</td>
                      <td className="mc-amount" style={{ color: 'var(--danger-color)', fontWeight: 'bold' }}>
                        -{(Number(exp.amount) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €
                      </td>
                      <td className="mc-status">
                        <StatusBadgeSelect
                          status={exp.status}
                          options={VARIABLE_EXPENSE_STATUS_OPTIONS}
                          onChange={newStatus => handleUpdateStatus(exp, newStatus)}
                          size="sm"
                        />
                      </td>
                      <td className="mc-actions">
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <Button 
                            variant="outline"
                            onClick={() => handleMarkCleared(exp)}
                            icon={<CheckCircle size={14} color="#16a34a" />}
                            style={{ color: '#16a34a', borderColor: '#86efac', fontWeight: 600, padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                          >
                            Marquer réglé
                          </Button>
                          <Button 
                            variant="icon" 
                            onClick={() => handleDelete(exp)}
                            title="Supprimer cette charge"
                          >
                            <Trash2 size={16} color="var(--danger-color)" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="table-container">
        <table className="table mobile-card-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Libellé</th>
              <th>Montant</th>
              <th>Statut</th>
              <th>Note</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {groupedExpenses.map(group => {
              const isCollapsed = !!collapsedCategories[group.id];
              return (
                <React.Fragment key={group.id}>
                  <tr 
                    className="category-header-row"
                    onClick={() => toggleCategoryCollapse(group.id)}
                  >
                    <td colSpan={6}>
                      <div className="category-header-content">
                        <div className="category-header-left">
                          <span className="category-chevron-box">
                            {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                          </span>
                          <span className="category-header-title">
                            {group.name}
                          </span>
                          <span className="category-count-badge">
                            {group.expenses.length} {group.expenses.length > 1 ? 'opérations' : 'opération'}
                          </span>
                        </div>
                        <div className="category-header-right">
                          <span className="category-subtotal-label">Sous-total :</span>
                          <span className="category-subtotal-value">
                            -{group.total.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €
                          </span>
                        </div>
                      </div>
                    </td>
                  </tr>
                  {!isCollapsed && group.expenses.map(expense => {
                    // @ts-ignore
                    const displayDate = expense.recurrenceDay ? `Le ${expense.recurrenceDay} de chaque mois (réel: ${expense._computedDate})` : expense.date;
                    return (
                      <tr key={expense.id} style={{ opacity: expense.status === 'disabled' ? 0.5 : 1 }}>
                        <td className="mc-date">{displayDate}</td>
                        <td className="mc-label">{expense.label}</td>
                        <td className="mc-amount" style={{ color: 'var(--danger-color)', fontWeight: 'bold' }}>
                          -{(Number(expense.amount) || 0).toLocaleString('fr-FR', {minimumFractionDigits: 2})} €
                        </td>
                        <td className="mc-status">
                          <StatusBadgeSelect
                            status={expense.status}
                            options={VARIABLE_EXPENSE_STATUS_OPTIONS}
                            onChange={newStatus => handleUpdateStatus(expense, newStatus)}
                          />
                        </td>
                        <td className="mc-note">{expense.notes}</td>
                        <td className="mc-actions">
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <Button variant="icon" onClick={() => handleOpen(expense)}><Edit2 size={16} /></Button>
                            <Button variant="icon" onClick={() => handleDelete(expense)}><Trash2 size={16} color="var(--danger-color)" /></Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              );
            })}
            {groupedExpenses.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-light)' }}>
                  {monthExpenses.length === 0 
                    ? `Aucune charge variable trouvée pour ce mois.` 
                    : "Aucune charge variable ne correspond aux filtres sélectionnés."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingId ? 'Modifier la charge' : 'Ajouter une charge'}>
        <form onSubmit={handleSave}>
          <div className="form-group" style={{ marginBottom: '1.25rem', padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '0.5rem', border: '1px solid var(--border-color)' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer', fontWeight: 600, fontSize: '0.95rem' }}>
              <input 
                type="checkbox" 
                checked={isRecurring} 
                onChange={e => setIsRecurring(e.target.checked)} 
                style={{ width: '1.15rem', height: '1.15rem', cursor: 'pointer' }} 
              />
              <span>Répéter tous les mois (Abonnement ou Enveloppe récurrente)</span>
            </label>
            <small style={{ color: 'var(--text-light)', display: 'block', marginTop: '0.35rem', marginLeft: '1.75rem', fontSize: '0.82rem' }}>
              {isRecurring 
                ? "Crée un modèle récurrent projeté sur chaque mois futur (ex: enveloppe carburant)." 
                : "Dépense ponctuelle pour ce mois uniquement (ex: ticket d'essence, imprévu). Ne crée aucun modèle futur."}
            </small>
          </div>

          {isRecurring ? (
            <div className="form-group">
              <label className="form-label">Jour de prélèvement (1-31)</label>
              <input 
                type="number" 
                min="1" 
                max="31" 
                className="form-control" 
                required 
                value={formData.recurrenceDay || ''} 
                onChange={e => setFormData({...formData, recurrenceDay: parseInt(e.target.value, 10)})} 
              />
              <small style={{ color: 'var(--text-light)', display: 'block', marginTop: '0.25rem' }}>
                Ce jour sera appliqué tous les mois. S'il n'existe pas (ex: 31 février), le dernier jour du mois sera utilisé.
              </small>
            </div>
          ) : (
            <div className="form-group">
              <label className="form-label">Date de la dépense</label>
              <input 
                type="date" 
                className="form-control" 
                required 
                value={formData.date || ''} 
                onChange={e => setFormData({...formData, date: e.target.value})} 
              />
            </div>
          )}
          <div className="form-group">
            <label className="form-label">Libellé</label>
            <input type="text" className="form-control" required placeholder="Ex: Facture eau, réparation voiture..." value={formData.label || ''} onChange={e => setFormData({...formData, label: e.target.value})} />
          </div>
          <div className="form-group">
            <label className="form-label">Montant (€)</label>
            <AmountInput className="form-control" required value={formData.amount === undefined ? '' : formData.amount} onValueChange={val => setFormData({...formData, amount: val})} />
          </div>
          <div className="form-group">
            <label className="form-label">Catégorie</label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <select className="form-control" required value={formData.categoryId || ''} onChange={e => setFormData({...formData, categoryId: e.target.value})}>
                <option value="">Sélectionner...</option>
                {categories?.filter(c => !c.isArchived || c.id === formData.categoryId).map(c => <option key={c.id} value={c.id}>{c.name}{c.isArchived ? ' (Archivée)' : ''}</option>)}
              </select>
              <Button variant="outline" onClick={handleAddCategory} type="button" icon={<Plus size={16} />}></Button>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Compte</label>
            <AccountSelect
              value={formData.accountId || ''}
              onChange={id => setFormData({ ...formData, accountId: id })}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Statut</label>
            <select className="form-control" required value={formData.status || 'planned'} onChange={e => setFormData({...formData, status: e.target.value as any})}>
              <option value="cleared">Débité</option>
              <option value="pending">En attente</option>
              <option value="planned">Prévu</option>
              <option value="disabled">Désactivé</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Note</label>
            <input type="text" className="form-control" value={formData.notes || ''} onChange={e => setFormData({...formData, notes: e.target.value})} />
          </div>
          <div className="modal-footer">
            <Button variant="outline" onClick={() => setIsModalOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary">Enregistrer</Button>
          </div>
        </form>
      </Modal>

      {/* Modal de désactivation récurrente avec 3 choix explicites */}
      <Modal 
        isOpen={deactivateChoiceModal.isOpen} 
        onClose={handleCancelDeactivate} 
        title="Désactivation d'une charge récurrente"
      >
        <div style={{ padding: '0.5rem 0' }}>
          <p style={{ marginBottom: '1rem', lineHeight: '1.5', color: 'var(--text-main, #1e293b)' }}>
            Cette charge variable est associée à une récurrence mensuelle. Quel type de désactivation souhaitez-vous appliquer ?
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1.25rem' }}>
            <Button 
              type="button"
              variant="danger" 
              onClick={handleConfirmDeactivateDurable}
              style={{ justifyContent: 'center', padding: '0.75rem 1rem', textAlign: 'center' }}
            >
              1. Désactiver définitivement (ce mois et tous les mois futurs)
            </Button>
            
            <Button 
              type="button"
              variant="outline" 
              onClick={handleConfirmDeactivateSingle}
              style={{ justifyContent: 'center', padding: '0.75rem 1rem', textAlign: 'center' }}
            >
              2. Désactiver ce mois uniquement (les mois suivants resteront actifs)
            </Button>

            <Button 
              type="button"
              variant="outline" 
              onClick={handleCancelDeactivate}
              style={{ justifyContent: 'center', padding: '0.5rem 1rem', textAlign: 'center', opacity: 0.8 }}
            >
              3. Annuler (ne rien modifier)
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal de suppression d'une charge récurrente */}
      <Modal
        isOpen={deleteModalState.isOpen}
        onClose={() => setDeleteModalState({ isOpen: false })}
        title="Supprimer la charge récurrente"
      >
        <div style={{ padding: '0.5rem 0' }}>
          <p style={{ marginBottom: '1rem' }}>
            Que souhaitez-vous faire pour la charge <strong>{deleteModalState.expense?.label || 'Charge variable'}</strong> ({Number(deleteModalState.expense?.amount).toFixed(2)} €) ?
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {/* Choix 1 : Supprimer ce mois uniquement */}
            <div style={{ border: '1px solid var(--border-color)', borderRadius: '6px', padding: '0.75rem', backgroundColor: '#f8fafc' }}>
              <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: '0.25rem', color: '#1e293b' }}>
                Choix 1 — Supprimer pour ce mois de {formatDateFr(selectedMonth)} uniquement
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                Supprime cette échéance ponctuelle. Le contrat reste actif et continuera à être généré normalement sur les mois suivants.
              </div>
              <Button
                variant="outline"
                onClick={handleConfirmDeactivateMonthOnly}
              >
                Supprimer uniquement ce mois ({formatDateFr(selectedMonth)})
              </Button>
            </div>

            {/* Choix 2 : Résilier le contrat */}
            <div style={{ border: '1px solid #fed7aa', backgroundColor: '#fff7ed', borderRadius: '6px', padding: '0.75rem' }}>
              <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#c2410c', marginBottom: '0.25rem' }}>
                Choix 2 — Résilier le contrat (à partir de {formatDateFr(selectedMonth)})
              </div>
              <div style={{ fontSize: '0.8rem', color: '#9a3412', marginBottom: '0.5rem' }}>
                Arrête définitivement ce contrat à compter de {formatDateFr(selectedMonth)}. Les échéances futures prévisionnelles sont supprimées, et l'intégralité des factures passées déjà enregistrées reste strictement conservée.
              </div>
              <Button
                variant="primary"
                style={{ backgroundColor: '#ea580c', borderColor: '#c2410c' }}
                onClick={handleConfirmTerminateContract}
              >
                Résilier le contrat à partir de {formatDateFr(selectedMonth)}
              </Button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
              <Button variant="outline" onClick={() => setDeleteModalState({ isOpen: false })}>
                Annuler
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
