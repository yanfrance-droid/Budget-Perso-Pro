// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import React from 'react';
import {
  usePwaInstall,
  detectPwaPlatform,
  resetPwaInstallStoreForTests,
} from './usePwaInstall';
import { PwaInstallButton } from '../components/PwaInstallButton';

function HookProbe() {
  const state = usePwaInstall();
  return (
    <div>
      <span data-testid="standalone">{String(state.isStandalone)}</span>
      <span data-testid="native">{String(state.canPromptNatively)}</span>
      <span data-testid="platform">{state.platform}</span>
      <span data-testid="secure">{String(state.isSecureContext)}</span>
    </div>
  );
}

describe('usePwaInstall & PwaInstallButton (PWA multi-plateforme)', () => {
  const originalUserAgent = navigator.userAgent;
  const originalMaxTouchPoints = navigator.maxTouchPoints;
  const originalMatchMedia = window.matchMedia;
  const originalIsSecureContext = window.isSecureContext;

  const setUserAgent = (ua: string, touchPoints = 0) => {
    Object.defineProperty(navigator, 'userAgent', {
      value: ua,
      configurable: true,
    });
    Object.defineProperty(navigator, 'maxTouchPoints', {
      value: touchPoints,
      configurable: true,
    });
  };

  const setMatchMediaStandalone = (matches: boolean) => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(display-mode: standalone)' ? matches : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  };

  const setSecureContext = (secure: boolean) => {
    Object.defineProperty(window, 'isSecureContext', {
      value: secure,
      configurable: true,
    });
  };

  beforeEach(() => {
    resetPwaInstallStoreForTests();
    setMatchMediaStandalone(false);
    setSecureContext(true);
    Object.defineProperty(navigator, 'standalone', {
      value: undefined,
      configurable: true,
    });
    setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      0
    );
  });

  afterEach(() => {
    cleanup();
    resetPwaInstallStoreForTests();
    Object.defineProperty(navigator, 'userAgent', {
      value: originalUserAgent,
      configurable: true,
    });
    Object.defineProperty(navigator, 'maxTouchPoints', {
      value: originalMaxTouchPoints,
      configurable: true,
    });
    Object.defineProperty(window, 'matchMedia', {
      value: originalMatchMedia,
      configurable: true,
    });
    Object.defineProperty(window, 'isSecureContext', {
      value: originalIsSecureContext,
      configurable: true,
    });
    Object.defineProperty(navigator, 'standalone', {
      value: undefined,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it('1. Masque strictement le bouton et la carte lorsque l\'app tourne en mode standalone (display-mode ou navigator.standalone)', () => {
    setMatchMediaStandalone(true);

    render(
      <>
        <HookProbe />
        <PwaInstallButton variant="sidebar" />
        <PwaInstallButton variant="card" />
      </>
    );

    expect(screen.getByTestId('standalone').textContent).toBe('true');
    expect(screen.queryByTestId('pwa-install-sidebar-btn')).toBeNull();
    expect(screen.queryByTestId('pwa-install-card')).toBeNull();

    cleanup();
    resetPwaInstallStoreForTests();
    setMatchMediaStandalone(false);
    Object.defineProperty(navigator, 'standalone', {
      value: true,
      configurable: true,
    });

    render(
      <>
        <HookProbe />
        <PwaInstallButton variant="sidebar" />
      </>
    );

    expect(screen.getByTestId('standalone').textContent).toBe('true');
    expect(screen.queryByTestId('pwa-install-sidebar-btn')).toBeNull();
  });

  it('2. Capture beforeinstallprompt, déclenche l\'installation native en 1 clic puis masque le bouton après acceptation', async () => {
    render(
      <>
        <HookProbe />
        <PwaInstallButton variant="sidebar" />
      </>
    );

    expect(screen.getByTestId('native').textContent).toBe('false');
    expect(screen.getByTestId('pwa-install-sidebar-btn')).toBeTruthy();

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const evt = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    };
    evt.prompt = promptMock;
    evt.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });

    act(() => {
      window.dispatchEvent(evt);
    });

    expect(evt.defaultPrevented).toBe(true);
    expect(screen.getByTestId('native').textContent).toBe('true');

    await act(async () => {
      fireEvent.click(screen.getByTestId('pwa-install-sidebar-btn'));
    });

    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('standalone').textContent).toBe('true');
    expect(screen.queryByTestId('pwa-install-sidebar-btn')).toBeNull();
  });

  it('3. Détecte iOS / iPadOS et affiche la modale visuelle avec logo officiel et étapes Safari', () => {
    expect(
      detectPwaPlatform(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        5
      )
    ).toBe('ios');

    setUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      5
    );

    render(
      <>
        <HookProbe />
        <PwaInstallButton variant="sidebar" />
      </>
    );

    expect(screen.getByTestId('platform').textContent).toBe('ios');
    expect(screen.getByTestId('native').textContent).toBe('false');

    fireEvent.click(screen.getByTestId('pwa-install-sidebar-btn'));

    expect(screen.getByText('Installer Personal Budget Pro')).toBeTruthy();
    const logo = screen.getByAltText('Icône Personal Budget Pro') as HTMLImageElement;
    expect(logo.getAttribute('src')).toBe('/icon-192.png?v=2');
    expect(screen.getByText('1. Toucher Partager')).toBeTruthy();
    expect(screen.getByText('2. Sur l’écran d’accueil')).toBeTruthy();
    expect(screen.getByText('3. Ajouter')).toBeTruthy();
  });

  it('4. Détecte un accès http:// LAN non sécurisé sur Chrome Desktop et affiche le guide adapté + note HTTPS', () => {
    setSecureContext(false);
    setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      0
    );

    render(
      <>
        <HookProbe />
        <PwaInstallButton variant="card" />
      </>
    );

    expect(screen.getByTestId('platform').textContent).toBe('desktop-chromium');
    expect(screen.getByTestId('secure').textContent).toBe('false');

    fireEvent.click(screen.getByTestId('pwa-install-card-btn'));

    expect(screen.getByText(/2\. Caster, enregistrer et partager/)).toBeTruthy();
    expect(screen.getByText(/Accès HTTP local détecté/)).toBeTruthy();
  });

  it('5. Détecte Safari macOS et Firefox correctement', () => {
    expect(
      detectPwaPlatform(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
        0
      )
    ).toBe('desktop-safari');

    expect(
      detectPwaPlatform(
        'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
        0
      )
    ).toBe('firefox');
  });
});
