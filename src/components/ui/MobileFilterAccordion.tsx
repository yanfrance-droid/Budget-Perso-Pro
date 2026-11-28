import React, { useState } from 'react';
import { Filter, ChevronDown } from 'lucide-react';

interface MobileFilterAccordionProps {
  month: string;
  categoryName?: string;
  statusLabel?: string;
  hasActiveFilters?: boolean;
  children: React.ReactNode;
}

function formatCompactMonth(isoMonth: string): string {
  if (!isoMonth || !/^\d{4}-\d{2}$/.test(isoMonth)) return isoMonth;
  const [year, month] = isoMonth.split('-').map(Number);
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      month: 'short',
      year: 'numeric',
    }).format(new Date(year, month - 1, 1));
  } catch {
    return isoMonth;
  }
}

/**
 * Conteneur de filtres replié par défaut sur smartphone (< 768 px) derrière
 * un bouton résumé sur 1 ligne, et toujours déplié sur desktop (> 768 px).
 */
export const MobileFilterAccordion: React.FC<MobileFilterAccordionProps> = ({
  month,
  categoryName,
  statusLabel,
  hasActiveFilters = false,
  children,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const summaryParts = [
    formatCompactMonth(month),
    categoryName || undefined,
    statusLabel || 'Tous statuts',
  ].filter(Boolean);

  return (
    <div className="card mobile-filters-card" style={{ marginBottom: '1.5rem' }}>
      <button
        type="button"
        className="mobile-filters-toggle"
        onClick={() => setIsOpen(prev => !prev)}
        aria-expanded={isOpen}
      >
        <span className="mobile-filters-summary">
          <Filter size={15} color={hasActiveFilters ? 'var(--primary-color)' : undefined} />
          <span>{summaryParts.join(' • ')}</span>
          {hasActiveFilters && <span className="mobile-filters-active-dot" aria-hidden="true" />}
        </span>
        <span className="mobile-filters-action">
          <span>{isOpen ? 'Masquer' : 'Filtres'}</span>
          <ChevronDown
            size={16}
            style={{
              transform: isOpen ? 'rotate(180deg)' : 'none',
              transition: 'transform 0.15s ease',
            }}
          />
        </span>
      </button>
      <div className={`mobile-filters-body ${isOpen ? 'open' : ''}`}>
        {children}
      </div>
    </div>
  );
};
