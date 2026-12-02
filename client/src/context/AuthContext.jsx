import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './authContextStore';
import { api } from '../services/api';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState({ currency: 'INR', appearance: 'Light', notifications: true });
  const [settingsError, setSettingsError] = useState('');

  const refreshUser = useCallback(async () => {
    const result = await api.get('/auth/me');
    setUser(result.user);
    return result.user;
  }, []);

  const updateSettings = useCallback((nextSettings) => {
    setSettings((current) => ({ ...current, ...nextSettings }));
    setSettingsError('');
  }, []);

  useEffect(() => {
    api.get('/auth/me')
      .then(({ user: currentUser }) => setUser(currentUser))
      .catch((error) => {
        if (error.status !== 401) console.error('Could not restore the session:', error);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    api.get('/settings')
      .then(({ settings: userSettings }) => {
        if (active) {
          setSettings(userSettings);
          setSettingsError('');
        }
      })
      .catch((error) => {
        if (active) setSettingsError(`Preferences could not be loaded: ${error.message}`);
      });
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.appearance.toLowerCase();
  }, [settings.appearance]);

  const value = useMemo(() => ({
    user,
    loading,
    setUser,
    refreshUser,
    settings,
    updateSettings,
    settingsError,
  }), [user, loading, refreshUser, settings, updateSettings, settingsError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
