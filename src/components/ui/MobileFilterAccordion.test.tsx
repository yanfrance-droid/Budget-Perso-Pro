// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import React from 'react';
import { MobileFilterAccordion } from './MobileFilterAccordion';

describe('MobileFilterAccordion (Vague 2 Mobile)', () => {
  afterEach(() => {
    cleanup();
  });

  it('affiche le résumé mois + statut, reste replié par défaut côté mobile et conserve le DOM monté pour desktop', () => {
    const { container } = render(
      <MobileFilterAccordion month="2026-11" statusLabel="Débité" hasActiveFilters={true}>
        <div data-testid="filters-content">Filtres internes</div>
      </MobileFilterAccordion>
    );

    const toggleBtn = screen.getByRole('button');
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.textContent).toContain('2026');
    expect(toggleBtn.textContent).toContain('Débité');
    expect(toggleBtn.textContent).toContain('Filtres');
    expect(container.querySelector('.mobile-filters-active-dot')).not.toBeNull();

    const body = container.querySelector('.mobile-filters-body')!;
    expect(body).not.toBeNull();
    expect(body.classList.contains('open')).toBe(false);
    // Toujours présent dans le DOM pour le rendu desktop (> 768px)
    expect(screen.getByTestId('filters-content')).toBeDefined();

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn.textContent).toContain('Masquer');
    expect(body.classList.contains('open')).toBe(true);
  });

  it('affiche "Tous statuts" par défaut quand aucun filtre n’est sélectionné', () => {
    const { container } = render(
      <MobileFilterAccordion month="2026-11" hasActiveFilters={false}>
        <div>Contenu</div>
      </MobileFilterAccordion>
    );

    const toggleBtn = screen.getByRole('button');
    expect(toggleBtn.textContent).toContain('Tous statuts');
    expect(container.querySelector('.mobile-filters-active-dot')).toBeNull();
  });
});
