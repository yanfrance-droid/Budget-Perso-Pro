import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, CreditCard, Plus, FileText, Menu } from 'lucide-react';
import { QUICK_ADD_EVENT } from '../../hooks/useQuickAddListener';

const QUICK_ADD_SUPPORTED_PATHS = new Set([
  '/depenses-courantes',
  '/charges-fixes',
  '/charges-variables',
  '/revenus',
]);

interface MobileBottomNavProps {
  isMenuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
}

/**
 * Barre de navigation basse dédiée au pilotage au pouce sur smartphone (< 768 px).
 * Masquée sur desktop (> 768 px) via CSS (.mobile-bottom-nav).
 */
export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  isMenuOpen,
  onToggleMenu,
  onCloseMenu,
}) => {
  const location = useLocation();
  const navigate = useNavigate();

  const isHomeActive = location.pathname === '/' && !isMenuOpen;
  const isExpensesActive = location.pathname === '/depenses-courantes' && !isMenuOpen;
  const isFixedActive = location.pathname === '/charges-fixes' && !isMenuOpen;
  const isMoreActive =
    isMenuOpen ||
    (!isHomeActive && !isExpensesActive && !isFixedActive);

  const handleNavigate = (targetPath: string) => {
    onCloseMenu();
    navigate(targetPath);
  };

  const handleQuickAdd = () => {
    onCloseMenu();
    if (QUICK_ADD_SUPPORTED_PATHS.has(location.pathname)) {
      window.dispatchEvent(
        new CustomEvent(QUICK_ADD_EVENT, { detail: { pathname: location.pathname } })
      );
    } else {
      navigate('/depenses-courantes?quickAdd=1');
    }
  };

  return (
    <nav className="mobile-bottom-nav" aria-label="Navigation rapide mobile">
      <button
        type="button"
        className={`mobile-bottom-nav-item ${isHomeActive ? 'active' : ''}`}
        onClick={() => handleNavigate('/')}
        aria-current={isHomeActive ? 'page' : undefined}
      >
        <LayoutDashboard size={20} strokeWidth={isHomeActive ? 2.4 : 2} />
        <span>Accueil</span>
      </button>

      <button
        type="button"
        className={`mobile-bottom-nav-item ${isExpensesActive ? 'active' : ''}`}
        onClick={() => handleNavigate('/depenses-courantes')}
        aria-current={isExpensesActive ? 'page' : undefined}
      >
        <CreditCard size={20} strokeWidth={isExpensesActive ? 2.4 : 2} />
        <span>Dépenses</span>
      </button>

      <div className="mobile-bottom-nav-fab-slot">
        <button
          type="button"
          className="mobile-bottom-nav-fab"
          onClick={handleQuickAdd}
          aria-label="Ajout rapide"
          title="Ajout rapide"
        >
          <Plus size={24} strokeWidth={2.6} />
        </button>
      </div>

      <button
        type="button"
        className={`mobile-bottom-nav-item ${isFixedActive ? 'active' : ''}`}
        onClick={() => handleNavigate('/charges-fixes')}
        aria-current={isFixedActive ? 'page' : undefined}
      >
        <FileText size={20} strokeWidth={isFixedActive ? 2.4 : 2} />
        <span>Fixes</span>
      </button>

      <button
        type="button"
        className={`mobile-bottom-nav-item ${isMoreActive ? 'active' : ''}`}
        onClick={onToggleMenu}
        aria-expanded={isMenuOpen}
        aria-label="Plus de rubriques"
      >
        <Menu size={20} strokeWidth={isMoreActive ? 2.4 : 2} />
        <span>Plus</span>
      </button>
    </nav>
  );
};
