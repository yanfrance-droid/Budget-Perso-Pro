// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import React from 'react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { MobileBottomNav } from './MobileBottomNav';
import { QUICK_ADD_EVENT, useQuickAddListener } from '../../hooks/useQuickAddListener';

function LocationDisplay() {
  const loc = useLocation();
  return <div data-testid="loc">{`${loc.pathname}${loc.search}`}</div>;
}

function QuickAddTarget({ expectedPath, onOpened }: { expectedPath: string; onOpened: () => void }) {
  useQuickAddListener(expectedPath, onOpened);
  return <div data-testid="target-page">{expectedPath}</div>;
}

describe('MobileBottomNav & Pilotage au pouce (Vague 1 Mobile)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('affiche les 5 actions (Accueil, Dépenses, FAB +, Fixes, Plus) et marque Accueil actif sur /', () => {
    const onToggleMenu = vi.fn();
    const onCloseMenu = vi.fn();

    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileBottomNav isMenuOpen={false} onToggleMenu={onToggleMenu} onCloseMenu={onCloseMenu} />
      </MemoryRouter>
    );

    const homeBtn = screen.getByRole('button', { name: 'Accueil' });
    const expensesBtn = screen.getByRole('button', { name: 'Dépenses' });
    const fabBtn = screen.getByRole('button', { name: 'Ajout rapide' });
    const fixedBtn = screen.getByRole('button', { name: 'Fixes' });
    const moreBtn = screen.getByRole('button', { name: 'Plus de rubriques' });

    expect(homeBtn.className).toContain('active');
    expect(expensesBtn.className).not.toContain('active');
    expect(fixedBtn.className).not.toContain('active');
    expect(moreBtn.className).not.toContain('active');
    expect(fabBtn).toBeTruthy();

    fireEvent.click(moreBtn);
    expect(onToggleMenu).toHaveBeenCalledTimes(1);
  });

  it('déclenche directement pbp:quick-add sur Dépenses, Charges fixes, Charges variables et Revenus', () => {
    for (const path of ['/depenses-courantes', '/charges-fixes', '/charges-variables', '/revenus']) {
      const onOpened = vi.fn();
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');

      render(
        <MemoryRouter initialEntries={[path]}>
          <QuickAddTarget expectedPath={path} onOpened={onOpened} />
          <MobileBottomNav isMenuOpen={false} onToggleMenu={vi.fn()} onCloseMenu={vi.fn()} />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Ajout rapide' }));
      expect(dispatchSpy).toHaveBeenCalled();
      const evt = dispatchSpy.mock.calls.find(c => c[0]?.type === QUICK_ADD_EVENT)?.[0] as CustomEvent | undefined;
      expect(evt?.detail?.pathname).toBe(path);
      expect(onOpened).toHaveBeenCalledTimes(1);

      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('redirige vers /depenses-courantes?quickAdd=1 si le FAB + est déclenché depuis l’Accueil', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <LocationDisplay />
        <Routes>
          <Route path="/" element={<div>Home</div>} />
          <Route path="/depenses-courantes" element={<div>Expenses</div>} />
        </Routes>
        <MobileBottomNav isMenuOpen={false} onToggleMenu={vi.fn()} onCloseMenu={vi.fn()} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ajout rapide' }));
    expect(screen.getByTestId('loc').textContent).toBe('/depenses-courantes?quickAdd=1');
  });

  it('active le bouton Plus sur les pages secondaires du tiroir', () => {
    render(
      <MemoryRouter initialEntries={['/epargne']}>
        <MobileBottomNav isMenuOpen={false} onToggleMenu={vi.fn()} onCloseMenu={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Plus de rubriques' }).className).toContain('active');
    expect(screen.getByRole('button', { name: 'Accueil' }).className).not.toContain('active');
  });
});
