import { useEffect, useRef } from 'react';

export const QUICK_ADD_EVENT = 'pbp:quick-add';

/**
 * Écoute les déclenchements d'ajout rapide mobiles (événement personnalisé du FAB
 * ou paramètre d'URL ?quickAdd=1 lors d'une redirection depuis une autre page).
 * Indépendant de React Router pour préserver la compatibilité des tests unitaires isolés.
 */
export function useQuickAddListener(expectedPath: string, onOpen: () => void) {
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  useEffect(() => {
    const handleEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ pathname?: string }>).detail;
      if (!detail?.pathname || detail.pathname === expectedPath) {
        onOpenRef.current();
      }
    };
    window.addEventListener(QUICK_ADD_EVENT, handleEvent);
    return () => window.removeEventListener(QUICK_ADD_EVENT, handleEvent);
  }, [expectedPath]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('quickAdd') === '1' && window.location.pathname === expectedPath) {
      onOpenRef.current();
      params.delete('quickAdd');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', cleanUrl);
    }
  }, [expectedPath]);
}
