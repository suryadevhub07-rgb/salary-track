import { useRef, useState } from 'react';
import {
  Bell,
  Check,
  Download,
  Gauge,
  IndianRupee,
  Laptop,
  Moon,
  PiggyBank,
  Settings as SettingsIcon,
  Sun,
  Upload,
  UserRound,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol } from '../services/api';

const currencies = [
  ['INR', 'Indian Rupee'],
  ['USD', 'US Dollar'],
  ['EUR', 'Euro'],
  ['GBP', 'British Pound'],
  ['AED', 'UAE Dirham'],
  ['SGD', 'Singapore Dollar'],
  ['CAD', 'Canadian Dollar'],
  ['AUD', 'Australian Dollar'],
  ['JPY', 'Japanese Yen'],
];

const themeOptions = [
  { key: 'Dark', title: 'Dark Mode', desc: 'Deep navy & charcoal fintech interface with emerald highlights.', icon: Moon },
  { key: 'Light', title: 'Light Mode', desc: 'Clean white & soft grey surfaces for crisp daytime readability.', icon: Sun },
  { key: 'System', title: 'System Default', desc: 'Automatically matches your OS dark or light appearance.', icon: Laptop },
];

export default function SettingsPage() {
  const { settings, updateSettings, settingsError } = useAuth();
  const [error, setError] = useState('');
  const [backupMessage, setBackupMessage] = useState({ text: '', error: false });
  const [saving, setSaving] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const fileInputRef = useRef(null);

  const savePreference = async (change) => {
    const previous = settings;
    updateSettings(change);
    setSaving(true);
    setError('');
    try {
      const { settings: saved } = await api.patch('/settings', change);
      updateSettings(saved);
    } catch (requestError) {
      updateSettings(previous);
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const exportBackup = async () => {
    setBackupBusy(true);
    setBackupMessage({ text: '', error: false });
    try {
      const { backup } = await api.get('/settings/export');
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `salary-track-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setBackupMessage({ text: 'Backup exported safely.', error: false });
    } catch (requestError) {
      setBackupMessage({ text: requestError.message, error: true });
    } finally {
      setBackupBusy(false);
    }
  };

  const restoreBackup = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBackupBusy(true);
    setBackupMessage({ text: '', error: false });
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const backupPayload = parsed.backup || parsed;
      const result = await api.post('/settings/import', { backup: backupPayload });
      const refreshed = await api.get('/settings');
      if (refreshed.settings) updateSettings(refreshed.settings);
      setBackupMessage({ text: result.message, error: false });
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (requestError) {
      setBackupMessage({ text: `Could not restore backup: ${requestError.message}`, error: true });
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="page-kicker">Workspace preferences</p>
          <h2>Settings</h2>
          <p className="muted-copy">Customize your theme, financial alerts, categories, savings, and account backups.</p>
        </div>
      </section>

      {(error || settingsError) && <div className="inline-alert" role="alert">{error || settingsError}</div>}

      <div className="settings-grid">
        <section className="surface-card">
          <div className="card-heading">
            <div><span className="section-overline">THEME APPEARANCE</span><h3>Choose your workspace theme</h3></div>
            <SettingsIcon size={19} className="muted-icon" />
          </div>
          <div className="theme-cards-grid" role="radiogroup" aria-label="Theme mode">
            {themeOptions.map(({ key, title, desc, icon: Icon }) => {
              const active = settings.appearance === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`theme-option-card ${active ? 'active' : ''}`}
                  onClick={() => savePreference({ appearance: key })}
                  disabled={saving}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Icon size={18} />
                    {active && <span className="status-badge ok">Active</span>}
                  </div>
                  <strong>{title}</strong>
                  <span>{desc}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="surface-card">
          <div className="card-heading">
            <div><span className="section-overline">FINANCIAL PREFERENCES</span><h3>Currency &amp; Alerts</h3></div>
          </div>
          <div className="settings-list">
            <div className="setting-row">
              <div className="setting-icon"><IndianRupee size={19} /></div>
              <div className="setting-copy">
                <strong>Currency display</strong>
                <span>Changes formatting only; saved amounts are never converted.</span>
              </div>
              <label className="setting-select-label">
                <span className="sr-only">Currency</span>
                <select className="text-input select-input setting-select" value={settings.currency} onChange={(event) => savePreference({ currency: event.target.value })} disabled={saving}>
                  {currencies.map(([code, name]) => <option key={code} value={code}>{code} — {name} ({currencySymbol(code)})</option>)}
                </select>
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-icon warning"><Gauge size={19} /></div>
              <div className="setting-copy">
                <strong>Expense limit warnings</strong>
                <span>Show 80% warnings and 100% alerts when logging expenses.</span>
              </div>
              <button
                className={`switch ${settings.limitWarnings !== false ? 'switch-on' : ''}`}
                role="switch"
                aria-checked={settings.limitWarnings !== false}
                aria-label="Toggle expense limit warnings"
                onClick={() => savePreference({ limitWarnings: settings.limitWarnings === false })}
                disabled={saving}
              >
                <span>{settings.limitWarnings !== false && <Check size={11} />}</span>
              </button>
            </div>

            <div className="setting-row">
              <div className="setting-icon info"><PiggyBank size={19} /></div>
              <div className="setting-copy">
                <strong>Savings goal completion alerts</strong>
                <span>Notify when a savings goal reaches 100% of its target.</span>
              </div>
              <button
                className={`switch ${settings.savingsGoalAlerts !== false ? 'switch-on' : ''}`}
                role="switch"
                aria-checked={settings.savingsGoalAlerts !== false}
                aria-label="Toggle savings goal alerts"
                onClick={() => savePreference({ savingsGoalAlerts: settings.savingsGoalAlerts === false })}
                disabled={saving}
              >
                <span>{settings.savingsGoalAlerts !== false && <Check size={11} />}</span>
              </button>
            </div>

            <div className="setting-row">
              <div className="setting-icon"><Bell size={19} /></div>
              <div className="setting-copy">
                <strong>General notifications</strong>
                <span>Show helpful reminders and period status notices.</span>
              </div>
              <button
                className={`switch ${settings.notifications ? 'switch-on' : ''}`}
                role="switch"
                aria-checked={settings.notifications}
                aria-label="Toggle general notifications"
                onClick={() => savePreference({ notifications: !settings.notifications })}
                disabled={saving}
              >
                <span>{settings.notifications && <Check size={11} />}</span>
              </button>
            </div>
          </div>
        </section>

        <section className="surface-card">
          <div className="card-heading">
            <div><span className="section-overline">QUICK MANAGEMENT</span><h3>Account &amp; Budget Modules</h3></div>
          </div>
          <div className="settings-list">
            <div className="setting-row">
              <div className="setting-icon"><UserRound size={18} /></div>
              <div className="setting-copy"><strong>Profile &amp; Security</strong><span>Update username, avatar, default salary split, or password.</span></div>
              <Link className="button button-secondary button-small" to="/profile">Open Profile</Link>
            </div>
            <div className="setting-row">
              <div className="setting-icon warning"><Gauge size={18} /></div>
              <div className="setting-copy"><strong>Expense Categories &amp; Limits</strong><span>Create custom categories and manage monthly spending limits.</span></div>
              <Link className="button button-secondary button-small" to="/limits">Manage Limits</Link>
            </div>
            <div className="setting-row">
              <div className="setting-icon info"><PiggyBank size={18} /></div>
              <div className="setting-copy"><strong>Savings Goals</strong><span>Configure target goals and manage UPI/Cash savings transfers.</span></div>
              <Link className="button button-secondary button-small" to="/savings">Manage Savings</Link>
            </div>
          </div>
        </section>

        <section className="surface-card">
          <div className="card-heading">
            <div><span className="section-overline">DATA PORTABILITY</span><h3>Backup &amp; Restore</h3></div>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Export your categories, expenses, income, salary history, savings goals, transfers, and settings. Restore merges missing records without overwriting existing financial history.
          </p>
          <div className="salary-modal-actions" style={{ justifyContent: 'flex-start', marginTop: 14 }}>
            <button type="button" className="button button-secondary" onClick={exportBackup} disabled={backupBusy}>
              <Download size={16} />Export JSON Backup
            </button>
            <input ref={fileInputRef} type="file" accept="application/json,.json" className="sr-only" onChange={restoreBackup} />
            <button type="button" className="button button-primary" onClick={() => fileInputRef.current?.click()} disabled={backupBusy}>
              <Upload size={16} />{backupBusy ? 'Working…' : 'Restore from Backup'}
            </button>
          </div>
          {backupMessage.text && (
            <p className={backupMessage.error ? 'form-error' : 'form-success'} style={{ marginTop: 10 }}>
              {backupMessage.text}
            </p>
          )}
          <div className="settings-note" style={{ marginTop: 14 }}>
            <p>Your theme and financial preferences are saved directly to your account and restored automatically across sessions.</p>
          </div>
        </section>
      </div>
    </div>
  );
}
