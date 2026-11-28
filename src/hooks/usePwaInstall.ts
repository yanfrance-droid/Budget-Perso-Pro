import { useEffect, useState, useCallback } from 'react';

export type PwaPlatform =
  | 'ios'
  | 'android'
  | 'desktop-chromium'
  | 'desktop-safari'
  | 'firefox'
  | 'other';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface UsePwaInstallResult {
  isStandalone: boolean;
  canPromptNatively: boolean;
  platform: PwaPlatform;
  isSecureContext: boolean;
  triggerNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

/**
 * Détecte la plateforme / le navigateur courant à partir du User-Agent et des capacités tactiles.
 */
export function detectPwaPlatform(userAgent?: string, maxTouchPoints?: number): PwaPlatform {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  const touchPoints =
    maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);

  // iPhone, iPad, iPod et iPadOS (qui s'annonce comme Macintosh avec écran tactile)
  if (/iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) {
    return 'ios';
  }

  // Android (Chrome, Edge, Firefox Android, Samsung Internet, etc.)
  if (/Android/i.test(ua)) {
    return 'android';
  }

  // Firefox Desktop
  if (/Firefox/i.test(ua) && !/Seamonkey/i.test(ua)) {
    return 'firefox';
  }

  // Navigateurs Chromium Desktop (Chrome, Edge, Brave, Opera, Vivaldi)
  if (/Edg\/|Chrome\/|Chromium\/|OPR\/|Brave/i.test(ua)) {
    return 'desktop-chromium';
  }

  // Safari macOS
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR/i.test(ua)) {
    return 'desktop-safari';
  }

  return 'other';
}

/**
 * Vérifie si l'application tourne déjà en mode installé (standalone).
 */
export function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;

  const navStandalone = Boolean((window.navigator as unknown as { standalone?: boolean })?.standalone);
  const mediaStandalone =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)').matches
      : false;

  return navStandalone || mediaStandalone;
}

// Store partagé léger pour synchroniser App.tsx (sidebar) et Settings.tsx (carte relais)
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedInstalledFlag = false;
const listeners = new Set<() => void>();
let windowListenersAttached = false;

function notifyListeners() {
  listeners.forEach((cb) => cb());
}

function handleBeforeInstallPrompt(event: Event) {
  event.preventDefault();
  sharedDeferredPrompt = event as BeforeInstallPromptEvent;
  notifyListeners();
}

function handleAppInstalled() {
  sharedDeferredPrompt = null;
  sharedInstalledFlag = true;
  notifyListeners();
}

function attachGlobalListeners() {
  if (windowListenersAttached || typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);
  windowListenersAttached = true;
}

function detachGlobalListenersAndReset() {
  if (typeof window !== 'undefined' && windowListenersAttached) {
    window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.removeEventListener('appinstalled', handleAppInstalled);
  }
  windowListenersAttached = false;
  sharedDeferredPrompt = null;
  sharedInstalledFlag = false;
}

/**
 * Réinitialise l'état interne du store PWA (utile pour l'isolation stricte entre tests).
 */
export function resetPwaInstallStoreForTests() {
  detachGlobalListenersAndReset();
  listeners.clear();
}

/**
 * Hook centralisé de détection et d'installation PWA universelle.
 */
export function usePwaInstall(): UsePwaInstallResult {
  const [, setTick] = useState(0);
  const [mediaStandalone, setMediaStandalone] = useState<boolean>(() => detectStandaloneMode());

  useEffect(() => {
    attachGlobalListeners();

    const forceUpdate = () => setTick((n) => n + 1);
    listeners.add(forceUpdate);

    // Synchroniser immédiatement l'état standalone courant
    setMediaStandalone(detectStandaloneMode());

    let mql: MediaQueryList | null = null;
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setMediaStandalone(Boolean(e.matches) || detectStandaloneMode());
    };

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mql = window.matchMedia('(display-mode: standalone)');
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handleMediaChange);
      } else if (typeof (mql as unknown as { addListener?: (fn: (e: MediaQueryListEvent) => void) => void }).addListener === 'function') {
        (mql as unknown as { addListener: (fn: (e: MediaQueryListEvent) => void) => void }).addListener(handleMediaChange);
      }
    }

    return () => {
      listeners.delete(forceUpdate);
      if (mql) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', handleMediaChange);
        } else if (typeof (mql as unknown as { removeListener?: (fn: (e: MediaQueryListEvent) => void) => void }).removeListener === 'function') {
          (mql as unknown as { removeListener: (fn: (e: MediaQueryListEvent) => void) => void }).removeListener(handleMediaChange);
        }
      }
      if (listeners.size === 0) {
        detachGlobalListenersAndReset();
      }
    };
  }, []);

  const isStandalone = sharedInstalledFlag || mediaStandalone || detectStandaloneMode();
  const canPromptNatively = !isStandalone && sharedDeferredPrompt !== null;
  const platform = detectPwaPlatform();
  const isSecureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false;

  const triggerNativeInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!sharedDeferredPrompt) {
      return 'unavailable';
    }
    try {
      await sharedDeferredPrompt.prompt();
      const choice = await sharedDeferredPrompt.userChoice;
      sharedDeferredPrompt = null;
      if (choice?.outcome === 'accepted') {
        sharedInstalledFlag = true;
      }
      notifyListeners();
      return choice?.outcome ?? 'dismissed';
    } catch {
      sharedDeferredPrompt = null;
      notifyListeners();
      return 'unavailable';
    }
  }, []);

  return {
    isStandalone,
    canPromptNatively,
    platform,
    isSecureContext,
    triggerNativeInstall,
  };
}
