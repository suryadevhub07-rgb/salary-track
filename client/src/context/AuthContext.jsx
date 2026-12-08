import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './authContextStore';
import { api } from '../services/api';

const THEME_STORAGE_KEY = 'salary-track-appearance';
const SESSION_RESTORE_TIMEOUT_MS = 15000;
const validAppearances = new Set(['Light', 'Dark', 'System']);

function getInitialAppearance() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && validAppearances.has(saved)) return saved;
  } catch {
    // Ignore storage read failures in restricted environments
  }
  return 'Dark';
}

function resolveTheme(appearance) {
  if (appearance === 'Dark') return 'dark';
  if (appearance === 'Light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'dark';
}

function applyThemeToDocument(appearance) {
  const resolved = resolveTheme(appearance);
  document.documentElement.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#090e1a' : '#f8fafc');
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState(() => ({
    currency: 'INR',
    appearance: getInitialAppearance(),
    notifications: true,
    limitWarnings: true,
    savingsGoalAlerts: true,
  }));
  const [settingsError, setSettingsError] = useState('');

  // Apply stored/initial theme immediately before network calls settle
  useEffect(() => {
    applyThemeToDocument(settings.appearance);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, settings.appearance);
    } catch {
      // Ignore storage write errors
    }
    if (settings.appearance !== 'System' || !window.matchMedia) return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyThemeToDocument('System');
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [settings.appearance]);

  const refreshUser = useCallback(async () => {
    const result = await api.get('/auth/me');
    setUser(result.user);
    return result.user;
  }, []);

  const updateSettings = useCallback((nextSettings) => {
    setSettings((current) => {
      const merged = { ...current, ...nextSettings };
      if (merged.appearance && validAppearances.has(merged.appearance)) {
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, merged.appearance);
        } catch {
          // Ignore storage write errors
        }
      }
      return merged;
    });
    setSettingsError('');
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), SESSION_RESTORE_TIMEOUT_MS);

    api.get('/auth/me', { signal: controller.signal })
      .then(({ user: currentUser }) => {
        if (active) setUser(currentUser);
      })
      .catch((error) => {
        if (active) {
          if (error.status !== 401) console.error('Could not restore the session:', error);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    api.get('/settings')
      .then(({ settings: userSettings }) => {
        if (active) {
          setSettings((current) => ({ ...current, ...userSettings }));
          if (userSettings?.appearance) {
            try {
              window.localStorage.setItem(THEME_STORAGE_KEY, userSettings.appearance);
            } catch {
              // Ignore storage write errors
            }
          }
          setSettingsError('');
        }
      })
      .catch((error) => {
        if (active) setSettingsError(`Preferences could not be loaded: ${error.message}`);
      });
    return () => { active = false; };
  }, [user]);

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
