import { useState } from 'react';
import { Bell, Check, IndianRupee, Palette, Settings as SettingsIcon } from 'lucide-react';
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

export default function SettingsPage() {
  const { settings, updateSettings, settingsError } = useAuth();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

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

  return (
    <div className="page-stack">
      <section className="welcome-row"><div><p className="page-kicker">The details that feel right</p><h2>Settings</h2><p className="muted-copy">A few simple preferences for your Finance Track experience.</p></div></section>
      {(error || settingsError) && <div className="inline-alert" role="alert">{error || settingsError}</div>}
      <section className="surface-card settings-card">
        <div className="card-heading"><div><span className="section-overline">YOUR PREFERENCES</span><h3>Personalise your space</h3></div><SettingsIcon size={19} className="muted-icon" /></div>
        <div className="settings-list">
          <div className="setting-row"><div className="setting-icon currency-setting"><IndianRupee size={19} /></div><div className="setting-copy"><strong>Currency display</strong><span>Changes formatting only; saved amounts are not converted.</span></div><label className="setting-select-label"><span className="sr-only">Currency</span><select className="text-input select-input setting-select" value={settings.currency} onChange={(event) => savePreference({ currency: event.target.value })} disabled={saving}>{currencies.map(([code, name]) => <option key={code} value={code}>{code} — {name} ({currencySymbol(code)})</option>)}</select></label></div>
          <div className="setting-row"><div className="setting-icon bell-setting"><Bell size={19} /></div><div className="setting-copy"><strong>Notifications</strong><span>Show helpful reminders in your experience.</span></div><button className={`switch ${settings.notifications ? 'switch-on' : ''}`} role="switch" aria-checked={settings.notifications} aria-label="Toggle notifications" onClick={() => savePreference({ notifications: !settings.notifications })} disabled={saving}><span>{settings.notifications && <Check size={11} />}</span></button></div>
          <div className="setting-row"><div className="setting-icon appearance-setting"><Palette size={19} /></div><div className="setting-copy"><strong>Appearance</strong><span>Choose light or dark glassmorphism throughout the app.</span></div><label className="setting-select-label"><span className="sr-only">Appearance</span><select className="text-input select-input setting-select" value={settings.appearance} onChange={(event) => savePreference({ appearance: event.target.value })} disabled={saving}><option value="Light">Light</option><option value="Dark">Dark</option></select></label></div>
        </div>
        <div className="settings-note"><span className="note-sparkle">✦</span><p>Your currency and appearance preferences are private to your account and saved to your Finance Track profile.</p></div>
      </section>
    </div>
  );
}
