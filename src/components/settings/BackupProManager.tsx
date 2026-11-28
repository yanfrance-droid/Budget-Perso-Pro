import React, { useState, useEffect, useCallback } from 'react';
import {
  Clock, HardDrive, Cloud, FolderSync, Play, Save, CheckCircle,
  AlertTriangle, Plus, X, ShieldCheck, Pin, RefreshCw, Info
} from 'lucide-react';
import { Button } from '../ui/Components';
import {
  apiClient,
  type BackupConfigDto,
  type BackupConfigResponseDto
} from '../../services/apiClient';

interface BackupProManagerProps {
  isAuthenticated: boolean;
  onBackupExecuted?: () => Promise<void> | void;
  onMessage?: (msg: { type: 'success' | 'error'; text: string } | null) => void;
}

const WEEK_DAYS: Array<{ value: number; short: string; label: string }> = [
  { value: 1, short: 'Lun', label: 'Lundi' },
  { value: 2, short: 'Mar', label: 'Mardi' },
  { value: 3, short: 'Mer', label: 'Mercredi' },
  { value: 4, short: 'Jeu', label: 'Jeudi' },
  { value: 5, short: 'Ven', label: 'Vendredi' },
  { value: 6, short: 'Sam', label: 'Samedi' },
  { value: 0, short: 'Dim', label: 'Dimanche' }
];

const INITIAL_CONFIG: BackupConfigDto = {
  schedule: {
    enabled: true,
    times: ['03:00'],
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    lastRunSlot: null
  },
  local: {
    retentionDays: 14,
    keepMonthlyArchive: true,
    skipIfUnchanged: true,
    airbagEnabled: true
  },
  nextcloud: {
    enabled: false,
    url: '',
    remoteFolder: '/Backups/BudgetPersoPro',
    username: '',
    hasAppPassword: false,
    retentionDays: 30,
    keepMonthlyArchive: true,
    lastSyncStatus: 'disabled',
    lastSyncAt: null,
    lastSyncError: null
  },
  mirror: {
    enabled: false,
    path: '',
    lastStatus: 'disabled',
    lastSyncAt: null,
    lastError: null
  }
};

export default function BackupProManager({
  isAuthenticated,
  onBackupExecuted,
  onMessage
}: BackupProManagerProps) {
  const [config, setConfig] = useState<BackupConfigDto>(INITIAL_CONFIG);
  const [appPasswordInput, setAppPasswordInput] = useState('');
  const [newTimeInput, setNewTimeInput] = useState('14:00');
  const [nextScheduledRun, setNextScheduledRun] = useState<string | null>(null);
  const [mirrorAvailability, setMirrorAvailability] = useState<BackupConfigResponseDto['mirrorAvailability']>({
    enabled: false,
    available: false,
    path: '',
    message: 'Miroir externe désactivé'
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isRunningNow, setIsRunningNow] = useState(false);
  const [isTestingNextcloud, setIsTestingNextcloud] = useState(false);
  const [nextcloudTestResult, setNextcloudTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [runSummary, setRunSummary] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const loadConfig = useCallback(async () => {
    if (!isAuthenticated || typeof apiClient.maintenance.getBackupConfig !== 'function') return;
    setIsLoading(true);
    try {
      const res = await apiClient.maintenance.getBackupConfig();
      if (res?.config) {
        setConfig(res.config);
        setNextScheduledRun(res.nextScheduledRun ?? null);
        if (res.mirrorAvailability) {
          setMirrorAvailability(res.mirrorAvailability);
        }
      }
    } catch {
      // Tolérant en cas de montage hors ligne ou mock partiel
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSaveConfig = async (customConfig?: BackupConfigDto) => {
    const target = customConfig || config;
    setIsSaving(true);
    setRunSummary(null);
    onMessage?.(null);
    try {
      const payload: Partial<BackupConfigDto> = {
        schedule: target.schedule,
        local: target.local,
        nextcloud: {
          ...target.nextcloud,
          ...(appPasswordInput.trim().length > 0 ? { appPassword: appPasswordInput.trim() } : {})
        },
        mirror: target.mirror
      };
      const res = await apiClient.maintenance.saveBackupConfig(payload);
      if (res?.config) {
        setConfig(res.config);
        setNextScheduledRun(res.nextScheduledRun ?? null);
        if (res.mirrorAvailability) setMirrorAvailability(res.mirrorAvailability);
      }
      setAppPasswordInput('');
      setRunSummary({
        type: 'success',
        text: 'Configuration Sauvegardes Pro enregistrée et planificateur rechargé instantanément.'
      });
    } catch (err: any) {
      setRunSummary({
        type: 'error',
        text: err?.message || 'Erreur lors de l’enregistrement de la configuration.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRunNow = async () => {
    setIsRunningNow(true);
    setRunSummary(null);
    onMessage?.(null);
    try {
      // Enregistrer d'abord les éventuelles modifications non sauvegardées du formulaire
      if (typeof apiClient.maintenance.saveBackupConfig === 'function') {
        const saved = await apiClient.maintenance.saveBackupConfig({
          schedule: config.schedule,
          local: config.local,
          nextcloud: {
            ...config.nextcloud,
            ...(appPasswordInput.trim().length > 0 ? { appPassword: appPasswordInput.trim() } : {})
          },
          mirror: config.mirror
        });
        if (saved?.config) setConfig(saved.config);
        setAppPasswordInput('');
      }

      const res = await apiClient.maintenance.runBackupNow();
      if (res?.config) setConfig(res.config);
      if (res?.nextScheduledRun !== undefined) setNextScheduledRun(res.nextScheduledRun);
      if (res?.mirrorAvailability) setMirrorAvailability(res.mirrorAvailability);

      if (res.warnings && res.warnings.length > 0) {
        setRunSummary({
          type: 'warning',
          text: `Sauvegarde locale SSD réussie (${res.snapshot?.fileName || 'OK'}), avec avertissement(s) : ${res.warnings.join(' | ')}`
        });
      } else {
        setRunSummary({
          type: 'success',
          text: `Sauvegarde à chaud créée et vérifiée (${res.snapshot?.fileName || 'OK'}).`
        });
      }
      await onBackupExecuted?.();
    } catch (err: any) {
      setRunSummary({
        type: 'error',
        text: err?.message || 'Échec de la sauvegarde immédiate.'
      });
    } finally {
      setIsRunningNow(false);
    }
  };

  const handleTestNextcloud = async () => {
    setIsTestingNextcloud(true);
    setNextcloudTestResult(null);
    try {
      const res = await apiClient.maintenance.testNextcloudConnection({
        url: config.nextcloud.url,
        remoteFolder: config.nextcloud.remoteFolder,
        username: config.nextcloud.username,
        ...(appPasswordInput.trim().length > 0 ? { appPassword: appPasswordInput.trim() } : {})
      });
      setNextcloudTestResult({
        success: Boolean(res.success),
        message: res.message
      });
    } catch (err: any) {
      setNextcloudTestResult({
        success: false,
        message: err?.message || 'Échec du test de connexion Nextcloud WebDAV.'
      });
    } finally {
      setIsTestingNextcloud(false);
    }
  };

  const handleAddTime = () => {
    const clean = newTimeInput.trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(clean)) return;
    if (config.schedule.times.includes(clean)) return;
    const nextTimes = [...config.schedule.times, clean].sort();
    setConfig(prev => ({
      ...prev,
      schedule: { ...prev.schedule, times: nextTimes }
    }));
  };

  const handleRemoveTime = (timeStr: string) => {
    setConfig(prev => ({
      ...prev,
      schedule: {
        ...prev.schedule,
        times: prev.schedule.times.filter(t => t !== timeStr)
      }
    }));
  };

  const handleToggleDay = (dayValue: number) => {
    setConfig(prev => {
      const exists = prev.schedule.daysOfWeek.includes(dayValue);
      const nextDays = exists
        ? prev.schedule.daysOfWeek.filter(d => d !== dayValue)
        : [...prev.schedule.daysOfWeek, dayValue].sort((a, b) => a - b);
      return {
        ...prev,
        schedule: { ...prev.schedule, daysOfWeek: nextDays }
      };
    });
  };

  const handleSelectAllDays = () => {
    setConfig(prev => ({
      ...prev,
      schedule: { ...prev.schedule, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] }
    }));
  };

  return (
    <div className="card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <ShieldCheck size={24} color="var(--primary-color)" />
          <div>
            <h3 style={{ margin: 0, fontSize: '1.18rem' }}>Sauvegardes Pro (SSD Proxmox, Nextcloud 2FA & Miroir)</h3>
            <p style={{ margin: '0.2rem 0 0', color: 'var(--text-secondary, #666)', fontSize: '0.85rem' }}>
              Planification flexible en heure locale serveur, sauvegarde SQLite à chaud vérifiée et réplication résiliente.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <Button
            variant="primary"
            icon={<Play size={15} />}
            onClick={handleRunNow}
            disabled={isRunningNow || isSaving}
          >
            {isRunningNow ? 'Sauvegarde en cours...' : 'Sauvegarder maintenant'}
          </Button>
          <Button
            variant="outline"
            icon={<Save size={15} />}
            onClick={() => handleSaveConfig()}
            disabled={isSaving || isLoading}
          >
            {isSaving ? 'Enregistrement...' : 'Enregistrer la configuration'}
          </Button>
        </div>
      </div>

      {runSummary && (
        <div style={{
          padding: '0.8rem 1rem',
          borderRadius: '8px',
          marginBottom: '1.1rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
          backgroundColor:
            runSummary.type === 'success' ? 'rgba(34, 197, 94, 0.1)'
            : runSummary.type === 'warning' ? 'rgba(245, 158, 11, 0.12)'
            : 'rgba(239, 68, 68, 0.1)',
          border:
            runSummary.type === 'success' ? '1px solid #22c55e'
            : runSummary.type === 'warning' ? '1px solid #f59e0b'
            : '1px solid #ef4444',
          color:
            runSummary.type === 'success' ? '#166534'
            : runSummary.type === 'warning' ? '#92400e'
            : '#991b1b',
          fontSize: '0.88rem',
          fontWeight: 500
        }}>
          {runSummary.type === 'success' ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
          <span>{runSummary.text}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))', gap: '1.1rem' }}>
        {/* BLOC 1 : PLANNING FLEXIBLE */}
        <div style={{ padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary, rgba(0,0,0,0.015))' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
              <Clock size={18} color="#2563eb" />
              <span>Planning automatique (Heure locale)</span>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={config.schedule.enabled}
                onChange={e => setConfig(prev => ({ ...prev, schedule: { ...prev.schedule, enabled: e.target.checked } }))}
              />
              {config.schedule.enabled ? 'Activé' : 'Désactivé'}
            </label>
          </div>

          <div style={{ marginBottom: '0.85rem' }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem' }}>Horaires d’exécution quotidiens</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.5rem' }}>
              {config.schedule.times.map(timeStr => (
                <span
                  key={timeStr}
                  className="badge"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.25rem 0.55rem',
                    backgroundColor: 'rgba(37, 99, 235, 0.12)',
                    color: '#1d4ed8',
                    borderRadius: '999px',
                    fontSize: '0.82rem',
                    fontWeight: 600
                  }}
                >
                  {timeStr}
                  <button
                    type="button"
                    aria-label={`Supprimer l'horaire ${timeStr}`}
                    onClick={() => handleRemoveTime(timeStr)}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'inline-flex', color: '#1d4ed8' }}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
              {config.schedule.times.length === 0 && (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #888)', fontStyle: 'italic' }}>
                  Aucun horaire configuré
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <input
                type="time"
                aria-label="Nouvel horaire de sauvegarde"
                className="form-control"
                style={{ width: '130px', fontSize: '0.85rem' }}
                value={newTimeInput}
                onChange={e => setNewTimeInput(e.target.value)}
              />
              <Button variant="outline" icon={<Plus size={14} />} onClick={handleAddTime} style={{ fontSize: '0.82rem' }}>
                Ajouter
              </Button>
            </div>
          </div>

          <div style={{ marginBottom: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>Jours de la semaine</span>
              <button
                type="button"
                onClick={handleSelectAllDays}
                style={{ border: 'none', background: 'transparent', color: '#2563eb', fontSize: '0.78rem', cursor: 'pointer', textDecoration: 'underline' }}
              >
                Tous les jours
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {WEEK_DAYS.map(d => {
                const active = config.schedule.daysOfWeek.includes(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    title={d.label}
                    aria-pressed={active}
                    onClick={() => handleToggleDay(d.value)}
                    style={{
                      padding: '0.28rem 0.55rem',
                      borderRadius: '6px',
                      border: active ? '1px solid #2563eb' : '1px solid var(--border-color)',
                      backgroundColor: active ? '#2563eb' : 'transparent',
                      color: active ? '#ffffff' : 'inherit',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ fontSize: '0.82rem', padding: '0.5rem 0.65rem', borderRadius: '6px', backgroundColor: 'rgba(37, 99, 235, 0.06)', color: 'var(--text-secondary, #444)' }}>
            <strong>Prochaine sauvegarde prévue :</strong>{' '}
            {config.schedule.enabled && nextScheduledRun ? nextScheduledRun : 'Planification inactive'}
          </div>
        </div>

        {/* BLOC 2 : SSD PROXMOX (LOCAL) */}
        <div style={{ padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary, rgba(0,0,0,0.015))' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, marginBottom: '0.85rem' }}>
            <HardDrive size={18} color="#059669" />
            <span>SSD Proxmox (Local — Prioritaire)</span>
          </div>

          <div style={{ marginBottom: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
              <label htmlFor="local-retention-days" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Rétention locale (jours)
              </label>
              <input
                id="local-retention-days"
                type="number"
                min={1}
                max={365}
                className="form-control"
                style={{ width: '80px', fontSize: '0.84rem', textAlign: 'right' }}
                value={config.local.retentionDays}
                onChange={e => setConfig(prev => ({
                  ...prev,
                  local: { ...prev.local, retentionDays: Math.max(1, Number(e.target.value) || 7) }
                }))}
              />
            </div>
            <input
              type="range"
              aria-label="Curseur rétention locale en jours"
              min={1}
              max={90}
              value={Math.min(90, config.local.retentionDays)}
              onChange={e => setConfig(prev => ({
                ...prev,
                local: { ...prev.local, retentionDays: Number(e.target.value) || 7 }
              }))}
              style={{ width: '100%' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', fontSize: '0.84rem' }}>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={config.local.keepMonthlyArchive}
                onChange={e => setConfig(prev => ({ ...prev, local: { ...prev.local, keepMonthlyArchive: e.target.checked } }))}
              />
              <span>Garder 1 archive par mois (1er du mois)</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={config.local.skipIfUnchanged}
                onChange={e => setConfig(prev => ({ ...prev, local: { ...prev.local, skipIfUnchanged: e.target.checked } }))}
              />
              <span>Ignorer si la base n’a pas changé depuis la dernière sauvegarde</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={config.local.airbagEnabled}
                onChange={e => setConfig(prev => ({ ...prev, local: { ...prev.local, airbagEnabled: e.target.checked } }))}
              />
              <span>Airbag automatique (sauvegarde éclair avant restauration ou Safe Healer)</span>
            </label>
          </div>
        </div>

        {/* BLOC 3 : NEXTCLOUD WEBDAV (2FA) */}
        <div style={{ padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary, rgba(0,0,0,0.015))' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
              <Cloud size={18} color="#0284c7" />
              <span>Nextcloud (WebDAV 2FA)</span>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={config.nextcloud.enabled}
                onChange={e => setConfig(prev => ({ ...prev, nextcloud: { ...prev.nextcloud, enabled: e.target.checked } }))}
              />
              {config.nextcloud.enabled ? 'Activé' : 'Désactivé'}
            </label>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', fontSize: '0.83rem' }}>
            <div>
              <label htmlFor="nc-url" style={{ display: 'block', fontWeight: 600, marginBottom: '0.2rem' }}>URL Nextcloud ou WebDAV</label>
              <input
                id="nc-url"
                type="url"
                className="form-control"
                placeholder="https://cloud.exemple.fr"
                value={config.nextcloud.url}
                onChange={e => setConfig(prev => ({ ...prev, nextcloud: { ...prev.nextcloud, url: e.target.value } }))}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              <div>
                <label htmlFor="nc-user" style={{ display: 'block', fontWeight: 600, marginBottom: '0.2rem' }}>Utilisateur</label>
                <input
                  id="nc-user"
                  type="text"
                  className="form-control"
                  placeholder="yann"
                  value={config.nextcloud.username}
                  onChange={e => setConfig(prev => ({ ...prev, nextcloud: { ...prev.nextcloud, username: e.target.value } }))}
                />
              </div>
              <div>
                <label htmlFor="nc-folder" style={{ display: 'block', fontWeight: 600, marginBottom: '0.2rem' }}>Dossier cible</label>
                <input
                  id="nc-folder"
                  type="text"
                  className="form-control"
                  placeholder="/Backups/BudgetPersoPro"
                  value={config.nextcloud.remoteFolder}
                  onChange={e => setConfig(prev => ({ ...prev, nextcloud: { ...prev.nextcloud, remoteFolder: e.target.value } }))}
                />
              </div>
            </div>

            <div>
              <label htmlFor="nc-app-pass" style={{ display: 'block', fontWeight: 600, marginBottom: '0.2rem' }}>
                Mot de passe d’application
              </label>
              <input
                id="nc-app-pass"
                type="password"
                autoComplete="new-password"
                className="form-control"
                placeholder={config.nextcloud.hasAppPassword ? '•••••••• (enregistré — laisser vide pour conserver)' : 'xxxx-xxxx-xxxx-xxxx'}
                value={appPasswordInput}
                onChange={e => setAppPasswordInput(e.target.value)}
              />
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.35rem', marginTop: '0.28rem', fontSize: '0.76rem', color: 'var(--text-secondary, #666)', lineHeight: 1.35 }}>
                <Info size={13} style={{ marginTop: '0.1rem', flexShrink: 0, color: '#0284c7' }} />
                <span>
                  Compatible 2FA : générez un <strong>Mot de passe d’application</strong> dédié dans{' '}
                  <strong>Nextcloud → Paramètres → Sécurité</strong>.
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginTop: '0.2rem' }}>
              <label htmlFor="nc-retention" style={{ fontWeight: 600 }}>Rétention distante (jours)</label>
              <input
                id="nc-retention"
                type="number"
                min={1}
                max={365}
                className="form-control"
                style={{ width: '80px', textAlign: 'right' }}
                value={config.nextcloud.retentionDays}
                onChange={e => setConfig(prev => ({
                  ...prev,
                  nextcloud: { ...prev.nextcloud, retentionDays: Math.max(1, Number(e.target.value) || 30) }
                }))}
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={config.nextcloud.keepMonthlyArchive}
                onChange={e => setConfig(prev => ({ ...prev, nextcloud: { ...prev.nextcloud, keepMonthlyArchive: e.target.checked } }))}
              />
              <span>Garder 1 archive par mois sur Nextcloud</span>
            </label>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
              <Button
                variant="outline"
                icon={<RefreshCw size={14} />}
                onClick={handleTestNextcloud}
                disabled={isTestingNextcloud}
                style={{ fontSize: '0.8rem' }}
              >
                {isTestingNextcloud ? 'Test en cours...' : 'Tester la connexion'}
              </Button>

              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: config.nextcloud.lastSyncStatus === 'synced' ? '#166534' : config.nextcloud.lastSyncStatus === 'failed' ? '#b91c1c' : '#64748b' }}>
                {config.nextcloud.lastSyncStatus === 'synced' && '🟢 Dernier envoi : Réussi'}
                {config.nextcloud.lastSyncStatus === 'failed' && `🔴 Dernier envoi : Échec${config.nextcloud.lastSyncError ? ` (${config.nextcloud.lastSyncError})` : ''}`}
                {(!config.nextcloud.lastSyncStatus || config.nextcloud.lastSyncStatus === 'disabled') && '⚪ Synchro distante non exécutée'}
              </span>
            </div>

            {nextcloudTestResult && (
              <div style={{
                marginTop: '0.3rem',
                padding: '0.45rem 0.6rem',
                borderRadius: '6px',
                fontSize: '0.78rem',
                backgroundColor: nextcloudTestResult.success ? 'rgba(34, 197, 94, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                color: nextcloudTestResult.success ? '#166534' : '#991b1b',
                border: nextcloudTestResult.success ? '1px solid #86efac' : '1px solid #fca5a5'
              }}>
                {nextcloudTestResult.message}
              </div>
            )}
          </div>
        </div>

        {/* BLOC 4 : MIROIR EXTERNE OPTIONNEL */}
        <div style={{ padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary, rgba(0,0,0,0.015))' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
              <FolderSync size={18} color="#7c3aed" />
              <span>Miroir externe (NAS / Volume Docker)</span>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={config.mirror.enabled}
                onChange={e => setConfig(prev => ({ ...prev, mirror: { ...prev.mirror, enabled: e.target.checked } }))}
              />
              {config.mirror.enabled ? 'Activé' : 'Désactivé'}
            </label>
          </div>

          <div style={{ fontSize: '0.83rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div>
              <label htmlFor="mirror-path" style={{ display: 'block', fontWeight: 600, marginBottom: '0.2rem' }}>
                Chemin du dossier monté (optionnel)
              </label>
              <input
                id="mirror-path"
                type="text"
                className="form-control"
                placeholder="/mnt/freebox/budget_backups"
                value={config.mirror.path}
                onChange={e => setConfig(prev => ({ ...prev, mirror: { ...prev.mirror, path: e.target.value } }))}
              />
            </div>

            <div style={{
              padding: '0.55rem 0.7rem',
              borderRadius: '6px',
              backgroundColor: mirrorAvailability.available ? 'rgba(34, 197, 94, 0.1)' : 'rgba(100, 116, 139, 0.08)',
              border: mirrorAvailability.available ? '1px solid #86efac' : '1px solid var(--border-color)',
              fontSize: '0.8rem'
            }}>
              <strong>État du montage :</strong>{' '}
              {!config.mirror.enabled
                ? '⚪ Désactivé'
                : mirrorAvailability.available
                  ? `🟢 Monté (${mirrorAvailability.message})`
                  : `🟠 Non monté / inaccessible (${mirrorAvailability.message})`}
            </div>

            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary, #666)', lineHeight: 1.4 }}>
              La sauvegarde locale sur le SSD Proxmox reste toujours prioritaire : si le NAS ou Nextcloud est injoignable, l’instantané local reste valide et protégé.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function formatSnapshotIntegrityBadge(status?: 'ok' | 'error' | 'unknown'): {
  label: string;
  bg: string;
  color: string;
} {
  if (status === 'ok') return { label: '✅ Sain', bg: 'rgba(34, 197, 94, 0.12)', color: '#166534' };
  if (status === 'error') return { label: '❌ Corrompu', bg: 'rgba(239, 68, 68, 0.12)', color: '#991b1b' };
  return { label: '❔ Non vérifié', bg: 'rgba(100, 116, 139, 0.12)', color: '#475569' };
}

export { Pin };
