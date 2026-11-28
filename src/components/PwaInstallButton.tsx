import React, { useState } from 'react';
import {
  Download,
  Smartphone,
  Share,
  PlusSquare,
  CheckCircle2,
  MoreVertical,
  Monitor,
  AppWindow,
  Info,
} from 'lucide-react';
import { Modal, Button } from './ui/Components';
import { usePwaInstall, type PwaPlatform } from '../hooks/usePwaInstall';

export interface PwaInstallButtonProps {
  variant?: 'sidebar' | 'card';
  onBeforeAction?: () => void;
}

interface InstallStep {
  icon: React.ReactNode;
  title: string;
  detail: string;
}

function getPlatformGuide(platform: PwaPlatform, isSecureContext: boolean): {
  subtitle: string;
  steps: InstallStep[];
  showHttpsNote: boolean;
} {
  switch (platform) {
    case 'ios':
      return {
        subtitle: 'Installation sur iPhone / iPad (Safari)',
        steps: [
          {
            icon: <Share size={18} color="#2563eb" />,
            title: '1. Toucher Partager',
            detail: 'Appuyez sur l’icône Partager (carré avec flèche vers le haut) dans la barre Safari.',
          },
          {
            icon: <PlusSquare size={18} color="#2563eb" />,
            title: '2. Sur l’écran d’accueil',
            detail: 'Faites défiler le menu et sélectionnez « Sur l’écran d’accueil ».',
          },
          {
            icon: <CheckCircle2 size={18} color="#16a34a" />,
            title: '3. Ajouter',
            detail: 'Confirmez en touchant « Ajouter » en haut à droite pour lancer Personal Budget Pro en plein écran.',
          },
        ],
        showHttpsNote: false,
      };

    case 'desktop-chromium':
      return {
        subtitle: isSecureContext
          ? 'Installation sur Chrome / Edge (Ordinateur)'
          : 'Installation manuelle Chrome / Edge (Réseau local HTTP)',
        steps: [
          {
            icon: <MoreVertical size={18} color="#2563eb" />,
            title: '1. Ouvrir le menu ⋮ du navigateur',
            detail: 'Cliquez sur le bouton ⋮ (Chrome) ou ⋯ (Edge) en haut à droite de la fenêtre.',
          },
          {
            icon: <AppWindow size={18} color="#2563eb" />,
            title: '2. Caster, enregistrer et partager (ou Applications)',
            detail: 'Survolez « Caster, enregistrer et partager » (Chrome) ou « Applications » (Edge).',
          },
          {
            icon: <Monitor size={18} color="#16a34a" />,
            title: '3. Installer / Créer un raccourci',
            detail: 'Cliquez sur « Installer la page en tant qu’application » ou « Créer un raccourci… » et cochez « Ouvrir dans une fenêtre ».',
          },
        ],
        showHttpsNote: true,
      };

    case 'desktop-safari':
      return {
        subtitle: 'Installation sur Safari (macOS)',
        steps: [
          {
            icon: <Share size={18} color="#2563eb" />,
            title: '1. Ouvrir le menu Fichier ou Partager',
            detail: 'Dans la barre de menus macOS, cliquez sur « Fichier » ou sur le bouton Partager de Safari.',
          },
          {
            icon: <PlusSquare size={18} color="#2563eb" />,
            title: '2. Ajouter au Dock',
            detail: 'Sélectionnez « Ajouter au Dock… » puis personnalisez si besoin le nom.',
          },
          {
            icon: <CheckCircle2 size={18} color="#16a34a" />,
            title: '3. Valider',
            detail: 'Cliquez sur « Ajouter » pour retrouver Personal Budget Pro dans votre Dock en fenêtre dédiée.',
          },
        ],
        showHttpsNote: false,
      };

    case 'android':
      return {
        subtitle: 'Installation sur Android',
        steps: [
          {
            icon: <MoreVertical size={18} color="#2563eb" />,
            title: '1. Ouvrir le menu ⋮ du navigateur',
            detail: 'Touchez les trois points ⋮ en haut à droite de Chrome, Edge ou Firefox.',
          },
          {
            icon: <Smartphone size={18} color="#2563eb" />,
            title: '2. Installer ou Ajouter à l’écran d’accueil',
            detail: 'Sélectionnez « Installer l’application » ou « Ajouter à l’écran d’accueil ».',
          },
          {
            icon: <CheckCircle2 size={18} color="#16a34a" />,
            title: '3. Confirmer l’ajout',
            detail: 'Validez pour épingler l’icône Personal Budget Pro sur votre écran d’accueil.',
          },
        ],
        showHttpsNote: true,
      };

    case 'firefox':
      return {
        subtitle: 'Installation depuis Firefox',
        steps: [
          {
            icon: <MoreVertical size={18} color="#2563eb" />,
            title: '1. Sur Android : Menu ⋮ → Installer',
            detail: 'Ouvrez le menu ⋮ de Firefox Mobile et choisissez « Installer » ou « Ajouter à l’écran d’accueil ».',
          },
          {
            icon: <Monitor size={18} color="#2563eb" />,
            title: '2. Sur ordinateur (Windows / macOS / Linux)',
            detail: 'Firefox Desktop ne propose pas encore d’installation PWA autonome : épinglez l’onglet ou ouvrez l’URL dans Chrome, Edge ou Safari pour l’installer en fenêtre dédiée.',
          },
        ],
        showHttpsNote: true,
      };

    default:
      return {
        subtitle: 'Installer sur votre appareil',
        steps: [
          {
            icon: <MoreVertical size={18} color="#2563eb" />,
            title: '1. Ouvrir le menu du navigateur',
            detail: 'Accédez aux options de votre navigateur (menu ⋮, ⋯ ou Partager).',
          },
          {
            icon: <Smartphone size={18} color="#16a34a" />,
            title: '2. Installer / Ajouter à l’écran d’accueil',
            detail: 'Choisissez « Installer l’application », « Ajouter au Dock » ou « Créer un raccourci (fenêtre dédiée) ».',
          },
        ],
        showHttpsNote: true,
      };
  }
}

export const PwaInstallButton: React.FC<PwaInstallButtonProps> = ({
  variant = 'sidebar',
  onBeforeAction,
}) => {
  const { isStandalone, canPromptNatively, platform, isSecureContext, triggerNativeInstall } =
    usePwaInstall();
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Auto-masquage strict dès que l'application tourne en mode installé (standalone)
  if (isStandalone) {
    return null;
  }

  const handleActionClick = async () => {
    onBeforeAction?.();
    if (canPromptNatively) {
      const outcome = await triggerNativeInstall();
      if (outcome === 'unavailable') {
        setIsModalOpen(true);
      }
      return;
    }
    setIsModalOpen(true);
  };

  const guide = getPlatformGuide(platform, isSecureContext);

  const modalNode = (
    <Modal
      isOpen={isModalOpen}
      onClose={() => setIsModalOpen(false)}
      title="Installer Personal Budget Pro"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* En-tête façon App Store */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.95rem',
            padding: '0.9rem 1rem',
            borderRadius: '12px',
            background: 'linear-gradient(135deg, rgba(2, 19, 42, 0.96), rgba(29, 78, 216, 0.9))',
            color: '#ffffff',
            boxShadow: '0 6px 18px rgba(2, 19, 42, 0.18)',
          }}
        >
          <img
            src="/icon-192.png?v=2"
            alt="Icône Personal Budget Pro"
            width={60}
            height={60}
            style={{
              width: 60,
              height: 60,
              borderRadius: '14px',
              flexShrink: 0,
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.35)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
            }}
          />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '1.05rem', lineHeight: 1.25 }}>
              Personal Budget Pro
            </div>
            <div style={{ fontSize: '0.8rem', color: 'rgba(255, 255, 255, 0.85)', marginTop: '0.2rem' }}>
              {guide.subtitle}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'rgba(191, 219, 254, 0.95)', marginTop: '0.25rem' }}>
              Application plein écran • Accès direct sans barre d’adresse
            </div>
          </div>
        </div>

        {/* Étapes visuelles adaptées */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          {guide.steps.map((step) => (
            <div
              key={step.title}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.75rem',
                padding: '0.75rem 0.85rem',
                borderRadius: '10px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-color)',
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '8px',
                  backgroundColor: 'rgba(37, 99, 235, 0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {step.icon}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)' }}>
                  {step.title}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.2rem', lineHeight: 1.45 }}>
                  {step.detail}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Note discrète HTTPS / LAN */}
        {guide.showHttpsNote && (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.55rem',
              padding: '0.7rem 0.85rem',
              borderRadius: '8px',
              backgroundColor: 'rgba(59, 130, 246, 0.07)',
              border: '1px solid rgba(59, 130, 246, 0.22)',
              fontSize: '0.78rem',
              color: 'var(--text-muted)',
              lineHeight: 1.45,
            }}
          >
            <Info size={16} color="#2563eb" style={{ flexShrink: 0, marginTop: '0.1rem' }} />
            <span>
              {!isSecureContext
                ? 'Accès HTTP local détecté : l’installation automatique en 1 clic s’active dès que l’accès passe par HTTPS (ex. Tailscale ou reverse proxy).'
                : 'Astuce : l’installation automatique en 1 clic s’active dès que l’accès passe par HTTPS (ex. Tailscale / reverse proxy) sur un navigateur compatible.'}
            </span>
          </div>
        )}

        <div className="modal-footer">
          <Button variant="primary" onClick={() => setIsModalOpen(false)}>
            Compris
          </Button>
        </div>
      </div>
    </Modal>
  );

  if (variant === 'card') {
    return (
      <>
        <div
          className="card"
          data-testid="pwa-install-card"
          style={{ padding: '1.5rem', marginTop: '1.5rem' }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '8px',
                  backgroundColor: 'rgba(37, 99, 235, 0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Smartphone size={22} color="var(--primary-color)" />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Installer sur cet appareil</h3>
                <p style={{ margin: '0.2rem 0 0', color: 'var(--text-secondary, #666)', fontSize: '0.85rem' }}>
                  {canPromptNatively
                    ? 'Installation directe disponible en 1 clic (mode application autonome).'
                    : 'Ajoutez Personal Budget Pro sur votre écran d’accueil ou votre bureau.'}
                </p>
              </div>
            </div>

            <Button
              variant="primary"
              icon={<Download size={16} />}
              onClick={handleActionClick}
              data-testid="pwa-install-card-btn"
            >
              Installer l&apos;application
            </Button>
          </div>
        </div>
        {modalNode}
      </>
    );
  }

  return (
    <>
      <div style={{ padding: '0.45rem 1rem 0.15rem 1rem' }}>
        <button
          type="button"
          onClick={handleActionClick}
          data-testid="pwa-install-sidebar-btn"
          title="Installer Personal Budget Pro sur cet appareil"
          style={{
            width: '100%',
            background: 'rgba(37, 99, 235, 0.18)',
            border: '1px solid rgba(96, 165, 250, 0.35)',
            color: '#e0f2fe',
            padding: '0.45rem 0.75rem',
            borderRadius: '4px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.5rem',
            cursor: 'pointer',
            fontSize: '0.8rem',
            fontWeight: 500,
          }}
        >
          <Download size={14} /> Installer l&apos;application
        </button>
      </div>
      {modalNode}
    </>
  );
};

export default PwaInstallButton;
