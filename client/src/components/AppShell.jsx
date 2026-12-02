import { useEffect, useRef, useState } from 'react';
import {
  BadgeIndianRupee,
  BarChart3,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings,
  UserRound,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, formatMoney } from '../services/api';

const navigation = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/expenses', label: 'Add Expense', icon: Plus },
  { to: '/reports', label: 'My Reports', icon: BarChart3 },
];

const pageNames = {
  '/': 'Dashboard',
  '/expenses': 'Add Expense',
  '/reports': 'My Reports',
  '/profile': 'My Profile',
  '/settings': 'Settings',
};

function getPeriodStart(periodType) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  if (periodType === 'Yearly') return new Date(Date.UTC(year, 0, 1));
  if (periodType === 'Weekly') {
    const start = new Date(Date.UTC(year, month, day));
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    return start;
  }
  return new Date(Date.UTC(year, month, 1));
}

export default function AppShell() {
  const { user, setUser, refreshUser, settings, settingsError } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const upiAmountRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [salaryPrompt, setSalaryPrompt] = useState(null);
  const [upiSalaryAmount, setUpiSalaryAmount] = useState('');
  const [cashSalaryAmount, setCashSalaryAmount] = useState('');
  const [salaryPeriod, setSalaryPeriod] = useState(user.salaryPeriod);
  const [editingSalary, setEditingSalary] = useState(false);
  const [salaryError, setSalaryError] = useState('');
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    api.get(`/salaries/current?period=${encodeURIComponent(user.salaryPeriod)}`)
      .then((result) => {
        if (active) {
          setSalaryError('');
          setSalaryPrompt(result.needsConfirmation ? result : null);
          if (result.needsConfirmation) {
            setUpiSalaryAmount(String(result.previousUpiAmount || 0));
            setCashSalaryAmount(String(result.previousCashAmount || 0));
            setSalaryPeriod(result.periodType);
            setEditingSalary(!result.hasPreviousSalary);
          }
        }
      })
      .catch((error) => {
        if (active) setSalaryError(`Salary period could not be checked: ${error.message}`);
      });
    return () => { active = false; };
  }, [user.id, user.salaryPeriod]);

  const confirmSalary = async (event) => {
    event.preventDefault();
    setBusy(true);
    setSalaryError('');
    try {
      await api.post('/salaries', {
        periodType: salaryPeriod,
        upiAmount: Number(upiSalaryAmount),
        cashAmount: Number(cashSalaryAmount),
      });
      setSalaryPrompt(null);
      await refreshUser();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setSalaryError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const selectSalaryPeriod = (periodType) => {
    setSalaryPeriod(periodType);
    setSalaryPrompt((current) => current && ({
      ...current,
      periodType,
      startDate: getPeriodStart(periodType),
    }));
  };

  const logout = async () => {
    setBusy(true);
    try {
      await api.post('/auth/logout', {});
      setUser(null);
      setLogoutOpen(false);
      navigate('/login', { replace: true });
    } catch (error) {
      setSalaryError(`Could not log out: ${error.message}`);
    } finally {
      setBusy(false);
    }
  };

  const initials = user.username.slice(0, 1).toUpperCase();
  const title = pageNames[location.pathname] || 'Finance Track';

  return (
    <div className="app-frame">
      {menuOpen && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><BadgeIndianRupee size={21} /></div>
          <div><strong>Finance Track</strong><span>Personal finance</span></div>
          <button className="icon-button mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={20} /></button>
        </div>
        <div className="nav-caption">MENU</div>
        <nav className="nav-list" aria-label="Main navigation">
          {navigation.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}>
              <Icon size={19} strokeWidth={1.8} /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="nav-caption nav-caption-account">ACCOUNT</div>
        <nav className="nav-list" aria-label="Account navigation">
          <NavLink to="/profile" onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}>
            <UserRound size={19} strokeWidth={1.8} /><span>My Profile</span>
          </NavLink>
          <NavLink to="/settings" onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}>
            <Settings size={19} strokeWidth={1.8} /><span>Settings</span>
          </NavLink>
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><CircleHelp size={17} /></div>
            <div><strong>Need a hand?</strong><span>Your money, your rules.</span></div>
          </div>
          <button className="nav-link logout-link" onClick={() => setLogoutOpen(true)}>
            <LogOut size={19} /><span>Log out</span>
          </button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-title">
            <button className="icon-button mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={21} /></button>
            <div><span className="eyebrow">YOUR MONEY, IN BALANCE</span><h1>{title}</h1></div>
          </div>
          <div className="today-date" aria-label={`Today, ${new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(today)}`}>
            <CalendarDays size={17} aria-hidden="true" />
            <span><small>TODAY</small><strong className="today-date-full">{new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(today)}</strong><strong className="today-date-compact">{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(today)}</strong></span>
          </div>
          <div className="topbar-user">
            <div className="avatar avatar-small">{user.avatar ? <img src={user.avatar} alt="" /> : initials}</div>
            <div className="topbar-user-name"><strong>{user.username}</strong><span>Personal account</span></div>
            <ChevronDown size={16} className="muted-icon" />
          </div>
        </header>
        {(salaryError || settingsError) && <div className="global-error" role="alert">{salaryError || settingsError}<button onClick={() => setSalaryError('')} aria-label="Dismiss">×</button></div>}
        <div className="page-content"><Outlet /></div>
      </main>

      {salaryPrompt && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal-card salary-modal" onSubmit={confirmSalary} role="dialog" aria-modal="true" aria-labelledby="salary-title">
            <div className="modal-icon"><BadgeIndianRupee size={24} /></div>
            <span className="eyebrow">A FRESH START</span>
            <h2 id="salary-title">Confirm your {salaryPeriod.toLowerCase()} salary</h2>
            <p>Your new salary period starts {new Date(salaryPrompt.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}. This manual entry helps you track your own budget.</p>
            <label className="field-label" htmlFor="salary-period">Salary period</label>
            <select id="salary-period" className="text-input select-input" value={salaryPeriod} onChange={(event) => selectSalaryPeriod(event.target.value)}><option>Weekly</option><option>Monthly</option><option>Yearly</option></select>
            <label className="field-label" htmlFor="salary-upi-amount">UPI Salary Amount <span>({settings.currency})</span></label>
            <div className="currency-input"><span>{currencySymbol(settings.currency)}</span><input id="salary-upi-amount" ref={upiAmountRef} type="number" min="0" max="1000000000" step="0.01" value={upiSalaryAmount} onChange={(event) => setUpiSalaryAmount(event.target.value)} required disabled={!editingSalary} /></div>
            <label className="field-label" htmlFor="salary-cash-amount">Cash Salary Amount <span>({settings.currency})</span></label>
            <div className="currency-input"><span>{currencySymbol(settings.currency)}</span><input id="salary-cash-amount" type="number" min="0" max="1000000000" step="0.01" value={cashSalaryAmount} onChange={(event) => setCashSalaryAmount(event.target.value)} required disabled={!editingSalary} /></div>
            <p className="helper-text">Total salary: {formatMoney(Number(upiSalaryAmount || 0) + Number(cashSalaryAmount || 0), settings.currency)}</p>
            <div className="salary-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => { setEditingSalary(true); upiAmountRef.current?.focus(); }}>Edit salary</button>
              <button className="button button-primary" type="submit" disabled={busy || ![upiSalaryAmount, cashSalaryAmount].every((amount) => Number.isFinite(Number(amount)) && Number(amount) >= 0)}>{busy ? 'Saving…' : 'Confirm salary'}</button>
            </div>
            {salaryError && <p className="form-error" role="alert">{salaryError}</p>}
            <small>Previous salary: {formatMoney(salaryPrompt.previousAmount, settings.currency)} · No bank connection is used.</small>
          </form>
        </div>
      )}

      {logoutOpen && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="logout-title">
            <div className="modal-icon"><LogOut size={22} /></div>
            <h2 id="logout-title">Log out of Finance Track?</h2>
            <p>Your data is safely saved to your account. You can sign back in anytime.</p>
            <div className="salary-modal-actions">
              <button className="button button-secondary" onClick={() => setLogoutOpen(false)} disabled={busy}>Stay here</button>
              <button className="button button-primary" onClick={logout} disabled={busy}>{busy ? 'Logging out…' : 'Yes, log out'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
