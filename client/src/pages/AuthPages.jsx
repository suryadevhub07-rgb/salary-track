import { useState } from 'react';
import { Eye, EyeOff, Laptop, Moon, Sun } from 'lucide-react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/useAuth';

function AuthLayout({ children, subtitle }) {
  const { settings, updateSettings } = useAuth();
  const themes = [
    { key: 'Dark', label: 'Dark', icon: Moon },
    { key: 'Light', label: 'Light', icon: Sun },
    { key: 'System', label: 'System', icon: Laptop },
  ];

  return (
    <main className="auth-page">
      <div className="auth-gradient-mesh" aria-hidden="true" />
      <div className="auth-particles" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>

      <div className="auth-theme-bar" role="group" aria-label="Theme preference">
        {themes.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            className={`auth-theme-btn ${settings.appearance === key ? 'active' : ''}`}
            onClick={() => updateSettings({ appearance: key })}
          >
            <Icon size={13} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <section className="auth-card glass-card">
        <Link className="auth-brand" to="/login">
          <img src="/favicon.svg" alt="" className="brand-logo" />
          <strong>Salary Track</strong>
        </Link>
        <div className="auth-heading">
          <span className="eyebrow">PERSONAL FINTECH SUITE</span>
          <h1>{subtitle}</h1>
        </div>
        {children}
        <p className="auth-footnote">Private by design. Encrypted session authentication.</p>
      </section>

      <div className="auth-aside">
        <span className="eyebrow">CLARITY OVER COMPLEXITY</span>
        <h2>Every rupee.<br />In sharp focus.</h2>
        <p>
          Track monthly salaries, set smart category spending limits, grow dedicated UPI &amp; Cash savings goals,
          and view real-time analytics in one secure workspace.
        </p>
        <div className="auth-feature-pills">
          <span>UPI &amp; Cash Split</span>
          <span>Category Limits</span>
          <span>Savings Goals</span>
          <span>Real-Time Reports</span>
        </div>
      </div>
    </main>
  );
}

export function LoginPage() {
  const { user, loading, setUser } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  if (!loading && user && !success) return <Navigate to="/" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const result = await api.post('/auth/login', form);
      setUser(result.user);
      setSuccess('Login Successful! Opening your workspace…');
      window.setTimeout(() => navigate('/', { replace: true }), 650);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout subtitle="Welcome back">
      <p className="auth-description">Sign in to access your financial dashboard.</p>
      <form className="form-stack" onSubmit={submit}>
        <label className="field-label" htmlFor="login-username">Username or email</label>
        <input
          id="login-username"
          className="text-input"
          autoComplete="username"
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          required
        />
        <label className="field-label" htmlFor="login-password">Password</label>
        <div className="password-wrap">
          <input
            id="login-password"
            className="text-input"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        {success && <div className="form-success" role="status">{success}</div>}
        <button className="button button-primary auth-submit" disabled={busy}>
          {busy ? <><span className="button-spinner" />Signing in…</> : 'Sign in'}
        </button>
      </form>
      <p className="auth-switch">
        New to Salary Track? <Link to="/register">Create an account</Link>
      </p>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', email: '', password: '', confirmPassword: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  if (!loading && user && !success) return <Navigate to="/" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (form.password !== form.confirmPassword) {
      setError('Your passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/register', {
        username: form.username,
        email: form.email,
        password: form.password,
      });
      setSuccess('Account created. Redirecting to sign in…');
      window.setTimeout(() => navigate('/login', { replace: true }), 850);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout subtitle="Create your account">
      <p className="auth-description">Start building a sharper picture of your money.</p>
      <form className="form-stack" onSubmit={submit}>
        <label className="field-label" htmlFor="register-username">Username</label>
        <input
          id="register-username"
          className="text-input"
          autoComplete="username"
          minLength="3"
          maxLength="24"
          pattern="[A-Za-z0-9_]+"
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          required
        />
        <label className="field-label" htmlFor="register-email">Email address</label>
        <input
          id="register-email"
          className="text-input"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          required
        />
        <label className="field-label" htmlFor="register-password">Password</label>
        <div className="password-wrap">
          <input
            id="register-password"
            className="text-input"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            minLength="8"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <label className="field-label" htmlFor="register-confirm">Confirm password</label>
        <input
          id="register-confirm"
          className="text-input"
          type="password"
          autoComplete="new-password"
          value={form.confirmPassword}
          onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
          required
        />
        {error && <div className="form-error" role="alert">{error}</div>}
        {success && <div className="form-success" role="status">{success}</div>}
        <button className="button button-primary auth-submit" disabled={busy}>
          {busy ? <><span className="button-spinner" />Creating account…</> : 'Create account'}
        </button>
      </form>
      <p className="auth-switch">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
