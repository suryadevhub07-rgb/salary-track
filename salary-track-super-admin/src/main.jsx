import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, LineChart, Line,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import './styles.css';

const api = window.salaryAdmin;

function App() {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [authScreen, setAuthScreen] = useState('login');
  const [section, setSection] = useState('Dashboard');
  const [dark, setDark] = useState(false);

  useEffect(() => {
    api.request('GET', '/api/admin/setup/status')
      .then(async (status) => {
        setSetupRequired(status.setupRequired);
        if (!status.setupRequired) {
          try {
            const data = await api.request('GET', '/api/admin/auth/me');
            setAdmin(data.admin);
          } catch {
            setAdmin(null);
          }
        }
      })
      .catch(() => setSetupRequired(true))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);

  if (checking) return <div className="startup"><span className="spinner" /><strong>Checking secure session...</strong></div>;
  if (setupRequired) return <Setup onComplete={() => { setSetupRequired(false); setAuthScreen('login'); }} />;
  if (!admin) {
    if (authScreen === 'recovery') return <Recovery onBack={() => setAuthScreen('login')} />;
    return <Login onLogin={setAdmin} onForgot={() => setAuthScreen('recovery')} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">ST</div><div><strong>Salary Track</strong><span>Super Admin</span></div></div>
        <nav>
          {['Dashboard', 'Users', 'Analytics', 'Monitoring', 'Activity Logs', 'Settings'].map((item) => (
            <button className={section === item ? 'active' : ''} key={item} onClick={() => setSection(item)}>
              <span className="nav-dot" />{item}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button className="theme-button" onClick={() => setDark((value) => !value)}>{dark ? 'Light theme' : 'Dark theme'}</button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div><span className="eyebrow">Administration</span><h1>{section}</h1></div>
          <div className="admin-menu"><div className="avatar">{admin.username?.[0]?.toUpperCase() || 'A'}</div><div><strong>{admin.username}</strong><span>Super Admin</span></div>
            <button onClick={async () => { try { await api.request('POST', '/api/admin/auth/logout'); } catch {} setAdmin(null); }}>Logout</button>
          </div>
        </header>
        <div className="content">
          {section === 'Dashboard' && <Dashboard />}
          {section === 'Users' && <Users />}
          {section === 'Analytics' && <Analytics />}
          {section === 'Monitoring' && <Monitoring />}
          {section === 'Activity Logs' && <ActivityLogs />}
          {section === 'Settings' && <Settings admin={admin} />}
        </div>
      </main>
    </div>
  );
}

function Login({ onLogin, onForgot }) {
  const [username, setUsername] = useState(localStorage.getItem('salary-admin-username') || '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(Boolean(username));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await api.request('POST', '/api/admin/auth/login', { username, password });
      if (remember) localStorage.setItem('salary-admin-username', username);
      else localStorage.removeItem('salary-admin-username');
      onLogin(data.admin);
    } catch (err) {
      setError(err.message || 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-brand"><div className="brand-lockup"><div className="brand-mark large">ST</div><div><strong>Salary Track</strong><span>Administration Console</span></div></div><div className="login-visual"><span className="visual-ring" /><h2>Secure operations.<br />Clear insights.</h2><p>Manage users and monitor the Salary Track platform from a protected desktop workspace.</p></div></section>
      <section className="login-panel"><form onSubmit={submit}>
        <span className="eyebrow">AUTHORIZED ACCESS ONLY</span><h1>Welcome back</h1><p className="muted">Sign in with your Super Admin account.</p>
        {error && <div className="alert">{error}</div>}
        <label>Admin username<input type="text" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={24} placeholder="Enter username" /></label>
        <label>Password<div className="password-row"><input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={72} /><button type="button" onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</button></div></label>
        <label className="checkbox"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember username</label>
        <button className="primary" disabled={loading}>{loading ? <><span className="spinner small" />Signing in...</> : 'Sign in securely'}</button>
        <button type="button" className="forgot-link" onClick={onForgot}>Forgot Username or Password?</button>
      </form></section>
    </div>
  );
}

function passwordStrength(password) {
  let score = 0;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  return { score, label: ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'][score] };
}

function Setup({ onComplete }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryNumber, setRecoveryNumber] = useState('');
  const [confirmRecoveryNumber, setConfirmRecoveryNumber] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const [stored, setStored] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const strength = passwordStrength(password);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!strongPassword(password)) return setError('Use 12+ characters with uppercase, lowercase, number and symbol.');
    if (!/^\d{12,64}$/.test(recoveryNumber) || recoveryNumber !== confirmRecoveryNumber) return setError('Recovery number must contain 12-64 digits and both entries must match.');
    if (!stored) return setError('Confirm that you have safely stored the recovery number.');
    setLoading(true);
    try {
      await api.request('POST', '/api/admin/setup/initialize', { username, password, confirmPassword, recoveryNumber, confirmRecoveryNumber });
      onComplete();
    } catch (err) {
      setError(err.message || 'Unable to create the Super Admin account.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page setup-page">
      <section className="login-brand"><div className="brand-lockup"><div className="brand-mark large">ST</div><div><strong>Salary Track</strong><span>First-Time Administration Setup</span></div></div><div className="login-visual"><span className="visual-ring" /><h2>Create your<br />admin account.</h2><p>This one-time setup secures the separate Super Admin application.</p></div></section>
      <section className="login-panel setup-panel"><form onSubmit={submit}>
        <span className="eyebrow">ONE-TIME SECURE SETUP</span><h1>Admin account</h1><p className="muted">Create credentials and a 12-digit or longer recovery number.</p>
        {error && <div className="alert">{error}</div>}
        <label>Admin username<input value={username} onChange={(e) => setUsername(e.target.value)} minLength={3} maxLength={24} pattern="[a-zA-Z0-9_]+" required /></label>
        <label>Password<div className="password-row"><input type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} minLength={12} maxLength={72} required /><button type="button" onClick={() => setShowPassword((v) => !v)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
        {password && <div className={`strength strength-${strength.score}`}><span /><span /><span /><span /><small>{strength.label}</small></div>}
        <label>Confirm password<input type={showPassword ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={12} maxLength={72} required /></label>
        <label>Secret recovery number<div className="password-row"><input type={showRecovery ? 'text' : 'password'} inputMode="numeric" value={recoveryNumber} onChange={(e) => setRecoveryNumber(e.target.value.replace(/\D/g, '').slice(0, 64))} minLength={12} maxLength={64} required /><button type="button" onClick={() => setShowRecovery((v) => !v)}>{showRecovery ? 'Hide' : 'Show'}</button></div></label>
        <label>Confirm secret recovery number<input type={showRecovery ? 'text' : 'password'} inputMode="numeric" value={confirmRecoveryNumber} onChange={(e) => setConfirmRecoveryNumber(e.target.value.replace(/\D/g, '').slice(0, 64))} minLength={12} maxLength={64} required /></label>
        <label className="checkbox"><input type="checkbox" checked={stored} onChange={(e) => setStored(e.target.checked)} /> I have safely stored this recovery number.</label>
        <button className="primary" disabled={loading}>{loading ? <><span className="spinner small" />Creating securely...</> : 'Create Super Admin'}</button>
      </form></section>
    </div>
  );
}

function strongPassword(password) {
  return password.length >= 12 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
}

function Recovery({ onBack }) {
  const [step, setStep] = useState('verify');
  const [recoveryNumber, setRecoveryNumber] = useState('');
  const [showRecovery, setShowRecovery] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const strength = passwordStrength(password);

  async function verify(event) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api.request('POST', '/api/admin/auth/recovery/verify', { recoveryNumber });
      setChallenge(data.challenge);
      setStep('reset');
    } catch (err) {
      setError('The recovery details could not be verified.');
    } finally {
      setLoading(false);
    }
  }

  async function reset(event) {
    event.preventDefault();
    setError('');
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!strongPassword(password)) return setError('Use 12+ characters with uppercase, lowercase, number and symbol.');
    setLoading(true);
    try {
      await api.request('POST', '/api/admin/auth/recovery/reset', { challenge, username, password, confirmPassword });
      setStep('success');
    } catch (err) {
      setError(err.message || 'Unable to reset admin credentials.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page setup-page">
      <section className="login-brand"><div className="brand-lockup"><div className="brand-mark large">ST</div><div><strong>Salary Track</strong><span>Account Recovery</span></div></div><div className="login-visual"><span className="visual-ring" /><h2>{step === 'success' ? 'Recovery complete.' : <>Recover your<br />admin account.</>}</h2><p>Use the protected recovery number that was created during first-time setup.</p></div></section>
      <section className="login-panel setup-panel">
        {step === 'verify' && <form onSubmit={verify}>
          <span className="eyebrow">SECURE RECOVERY</span><h1>Verify recovery number</h1><p className="muted">Enter the secret number associated with this Super Admin account.</p>
          {error && <div className="alert">{error}</div>}
          <label>Secret recovery number<div className="password-row"><input type={showRecovery ? 'text' : 'password'} inputMode="numeric" value={recoveryNumber} onChange={(e) => setRecoveryNumber(e.target.value.replace(/\D/g, '').slice(0, 64))} minLength={12} maxLength={64} required /><button type="button" onClick={() => setShowRecovery((v) => !v)}>{showRecovery ? 'Hide' : 'Show'}</button></div></label>
          <button className="primary" disabled={loading}>{loading ? <><span className="spinner small" />Verifying...</> : 'Verify recovery number'}</button>
          <button type="button" className="forgot-link" onClick={onBack}>Back to login</button>
        </form>}
        {step === 'reset' && <form onSubmit={reset}>
          <span className="eyebrow">RECOVERY VERIFIED</span><h1>Create new credentials</h1><p className="muted">You can change both your username and password.</p>
          {error && <div className="alert">{error}</div>}
          <label>New admin username<input value={username} onChange={(e) => setUsername(e.target.value)} minLength={3} maxLength={24} pattern="[a-zA-Z0-9_]+" required /></label>
          <label>New password<div className="password-row"><input type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} minLength={12} maxLength={72} required /><button type="button" onClick={() => setShowPassword((v) => !v)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
          {password && <div className={`strength strength-${strength.score}`}><span /><span /><span /><span /><small>{strength.label}</small></div>}
          <label>Confirm new password<input type={showPassword ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={12} maxLength={72} required /></label>
          <button className="primary" disabled={loading}>{loading ? <><span className="spinner small" />Saving credentials...</> : 'Reset and sign in'}</button>
        </form>}
        {step === 'success' && <div className="recovery-success"><div className="success-mark">✓</div><span className="eyebrow">RECOVERY COMPLETE</span><h1>Credentials updated</h1><p>Your new username and password are active. Existing sessions have been revoked.</p><button className="primary" onClick={onBack}>Return to login</button></div>}
      </section>
    </div>
  );
}

function useLoad(loader) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function reload() {
    setLoading(true); setError('');
    try { setData(await loader()); } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { reload(); }, []);
  return { data, loading, error, reload };
}

function Loading({ message = 'Loading...' }) { return <div className="loading-state"><span className="spinner" />{message}</div>; }
function ErrorState({ error, reload }) { return <div className="error-state"><strong>{error}</strong><button onClick={reload}>Try again</button></div>; }

function Dashboard() {
  const state = useLoad(() => api.request('GET', '/api/admin/dashboard'));
  if (state.loading) return <Loading />;
  if (state.error) return <ErrorState {...state} />;
  const { stats, userGrowth, recentUsers, recentActivity } = state.data;
  const cards = [
    ['Total users', stats.totalUsers, 'All registered accounts'],
    ['Active users', stats.activeUsers, 'Currently allowed'],
    ['Inactive users', stats.inactiveUsers, 'No activity in configured period'],
    ['Blocked users', stats.blockedUsers, 'Backend enforced'],
    ['Activity unknown', stats.unknownUsers, 'No reliable activity recorded'],
    ['Transactions', stats.transactionCount, 'Financial records'],
  ];
  return <>
    <div className="section-actions"><span>Live platform overview</span><button onClick={state.reload}>Refresh</button></div>
    <div className="stat-grid">{cards.map(([label, value, caption]) => <article className="stat-card" key={label}><span>{label}</span><strong>{value.toLocaleString()}</strong><small>{caption}</small></article>)}</div>
    <div className="grid-two">
      <article className="panel"><div className="panel-head"><div><span>Growth</span><h3>User registrations</h3></div></div>
        <ResponsiveContainer width="100%" height={280}><AreaChart data={userGrowth}><defs><linearGradient id="growth" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#5b6cff" stopOpacity={0.28}/><stop offset="95%" stopColor="#5b6cff" stopOpacity={0}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month"/><YAxis allowDecimals={false}/><Tooltip/><Area type="monotone" dataKey="users" stroke="#5b6cff" fill="url(#growth)" strokeWidth={3}/></AreaChart></ResponsiveContainer>
      </article>
      <article className="panel"><div className="panel-head"><div><span>Accounts</span><h3>Recent registrations</h3></div></div>
        <div className="recent-list">{recentUsers.map((user) => <div className="recent-row" key={user.id}><div className="mini-avatar">{user.username[0]?.toUpperCase()}</div><div><strong>{user.username}</strong><span>{user.email}</span></div><em className={user.isBlocked ? 'blocked' : 'active'}>{user.isBlocked ? 'Blocked' : 'Active'}</em></div>)}</div>
      </article>
    </div>
    <article className="panel activity-panel"><div className="panel-head"><div><span>Security</span><h3>Recent admin activity</h3></div></div><div className="activity-list">{recentActivity.map((item) => <div key={item._id}><span className="activity-icon"/><div><strong>{item.action.replaceAll('_', ' ')}</strong><small>{item.adminEmail || 'Unknown admin'} · {new Date(item.createdAt).toLocaleString()}</small></div><em>{item.result}</em></div>)}</div></article>
  </>;
}

function Users() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  async function load() {
    setLoading(true); setError('');
    try { setData(await api.request('GET', `/api/admin/users?search=${encodeURIComponent(search)}&status=${status}&page=${page}&limit=20`)); }
    catch (err) { setError(err.message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [search, status, page, refresh]);
  async function changeBlock(user, block) {
    if (!confirm(`Are you sure you want to ${block ? 'temporarily block' : 'unblock'} ${user.username}?`)) return;
    const reason = block ? (prompt('Optional block reason:', '') || '') : '';
    try {
      await api.request('PATCH', `/api/admin/users/${user._id}/${block ? 'block' : 'unblock'}`, { reason });
      setRefresh((v) => v + 1);
    } catch (err) { alert(err.message); }
  }
  async function permanentDelete(user) {
    setDeleteTarget(user);
    setDeletePassword('');
    setDeletePhrase('');
    setDeleteError('');
  }
  async function confirmPermanentDelete(event) {
    event.preventDefault();
    if (!deleteTarget) return;
    if (deletePhrase !== 'DELETE USER') {
      setDeleteError('Type DELETE USER exactly to confirm.');
      return;
    }
    setDeleting(true);
    setDeleteError('');
    try {
      await api.request('DELETE', `/api/admin/users/${deleteTarget._id}`, {
        adminPassword: deletePassword,
        confirmation: deletePhrase,
      });
      setDeleteTarget(null);
      setRefresh((v) => v + 1);
    } catch (err) {
      setDeleteError(err.message || 'Permanent deletion failed.');
    } finally {
      setDeleting(false);
    }
  }
  return <><article className="panel users-panel">
    <div className="table-toolbar"><div className="search-box"><input value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} placeholder="Search username, email or user ID..." /></div><select value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}><option value="all">All users</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="blocked">Blocked</option><option value="unknown">Activity Unknown</option></select><button onClick={() => setRefresh((v) => v + 1)}>Refresh</button></div>
    {loading ? <Loading /> : error ? <ErrorState error={error} reload={load} /> :
      <><div className="table-wrap"><table><thead><tr><th>User</th><th>Email</th><th>Registered</th><th>Last active</th><th>Activity</th><th>Status</th><th>Actions</th></tr></thead><tbody>{data.users.map((user) => <tr key={user._id}><td><div className="user-cell"><span>{user.username[0]?.toUpperCase()}</span><strong>{user.username}</strong></div></td><td>{user.email}</td><td>{new Date(user.createdAt).toLocaleDateString()}</td><td>{user.lastActiveAt ? new Date(user.lastActiveAt).toLocaleString() : 'Activity Unknown'}</td><td>{user.activityStatus === 'inactive' ? `${user.daysInactive} days inactive` : user.activityStatus === 'unknown' ? 'Unknown' : 'Active'}</td><td><em className={user.isBlocked ? 'blocked' : 'active'}>{user.isBlocked ? 'Blocked' : 'Active'}</em></td><td><div className="table-actions"><button className={user.isBlocked ? 'secondary' : 'danger'} onClick={() => changeBlock(user, !user.isBlocked)}>{user.isBlocked ? 'Unblock' : 'Block'}</button><button className="delete-button" onClick={() => permanentDelete(user)}>Delete</button></div></td></tr>)}</tbody></table>{data.users.length === 0 && <div className="empty-state">No users match this filter.</div>}</div>
      <div className="pagination"><span>Page {data.pagination.page} of {Math.max(1, data.pagination.pages)}</span><div><button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button><button disabled={page >= data.pagination.pages} onClick={() => setPage((p) => p + 1)}>Next</button></div></div></>}
  </article>
  {deleteTarget && <div className="modal-backdrop" role="presentation">
    <form className="delete-modal" onSubmit={confirmPermanentDelete}>
      <div className="danger-mark">!</div>
      <span className="eyebrow">PERMANENT ACTION</span>
      <h2>Delete user permanently</h2>
      <p><strong>{deleteTarget.username}</strong><br /><code>{deleteTarget._id}</code></p>
      <p className="delete-warning">This permanently removes the account and all associated salary, expense, income, savings and settings records. This cannot be undone.</p>
      {deleteError && <div className="alert">{deleteError}</div>}
      <label>Super Admin password<input type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} required maxLength={72} /></label>
      <label>Type DELETE USER exactly<input value={deletePhrase} onChange={(e) => setDeletePhrase(e.target.value)} required /></label>
      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</button>
        <button type="submit" className="delete-confirm" disabled={deleting || deletePhrase !== 'DELETE USER' || !deletePassword}>{deleting ? 'Deleting...' : 'Permanently Delete'}</button>
      </div>
    </form>
  </div>}
  </>;
}

function Analytics() {
  const state = useLoad(() => api.request('GET', '/api/admin/analytics'));
  if (state.loading) return <Loading />;
  if (state.error) return <ErrorState {...state} />;
  return <><div className="section-actions"><span>Real aggregated platform data</span><button onClick={state.reload}>Refresh</button></div><div className="grid-two">
    <article className="panel"><div className="panel-head"><h3>Monthly registrations</h3></div><ResponsiveContainer width="100%" height={300}><LineChart data={state.data.registrations}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month"/><YAxis allowDecimals={false}/><Tooltip/><Line type="monotone" dataKey="users" stroke="#5b6cff" strokeWidth={3}/></LineChart></ResponsiveContainer></article>
    <article className="panel"><div className="panel-head"><h3>Transaction trends</h3></div><ResponsiveContainer width="100%" height={300}><BarChart data={state.data.transactions}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" fill="#12b886" radius={[6,6,0,0]}/></BarChart></ResponsiveContainer></article>
  </div><article className="panel status-panel"><div className="panel-head"><h3>Active vs blocked accounts</h3></div><ResponsiveContainer width="100%" height={260}><PieChart><Pie data={[{name:'Active',value:state.data.accountStatus.active},{name:'Blocked',value:state.data.accountStatus.blocked}]} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} fill="#5b6cff" label/></PieChart></ResponsiveContainer></article></>;
}

function Monitoring() {
  const state = useLoad(() => api.request('GET', '/api/admin/monitoring'));
  if (state.loading) return <Loading />;
  if (state.error) return <ErrorState {...state} />;
  const d = state.data;
  const rows = [['Backend API health', d.apiHealth], ['MongoDB connection', d.mongodbStatus], ['Server uptime', `${Math.floor(d.serverUptimeSeconds / 3600)}h ${Math.floor((d.serverUptimeSeconds % 3600) / 60)}m`], ['Application version', d.applicationVersion], ['API errors', d.apiErrorCount], ['System availability', d.availability], ['Last health check', new Date(d.lastHealthCheck).toLocaleString()]];
  return <><div className="section-actions"><span>Live system status</span><button onClick={state.reload}>Run health check</button></div><div className="monitor-grid">{rows.map(([label, value]) => <article className="monitor-card" key={label}><span>{label}</span><strong className={String(value).match(/healthy|connected|available/i) ? 'ok' : ''}>{String(value)}</strong></article>)}</div></>;
}

function ActivityLogs() {
  const [page, setPage] = useState(1);
  const state = useLoad(() => api.request('GET', `/api/admin/activity-logs?page=${page}&limit=30`));
  useEffect(() => { state.reload(); }, [page]);
  if (state.loading) return <Loading />;
  if (state.error) return <ErrorState {...state} />;
  return <article className="panel"><div className="table-wrap"><table><thead><tr><th>Timestamp</th><th>Admin</th><th>Action</th><th>Result</th><th>Details</th></tr></thead><tbody>{state.data.logs.map((log) => <tr key={log._id}><td>{new Date(log.createdAt).toLocaleString()}</td><td>{log.adminEmail || '-'}</td><td>{log.action.replaceAll('_', ' ')}</td><td><em className={log.result === 'SUCCESS' ? 'active' : 'blocked'}>{log.result}</em></td><td>{log.details || '-'}</td></tr>)}</tbody></table></div><div className="pagination"><span>Page {state.data.pagination.page}</span><div><button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button><button disabled={page >= state.data.pagination.pages} onClick={() => setPage((p) => p + 1)}>Next</button></div></div></article>;
}

function Settings({ admin }) {
  const [username, setUsername] = useState(admin.username || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [inactivityDays, setInactivityDays] = useState(30);
  const [message, setMessage] = useState('');
  useEffect(() => {
    api.request('GET', '/api/admin/settings')
      .then((data) => setInactivityDays(data.inactivityDays || 30))
      .catch(() => {});
  }, []);
  async function saveProfile(event) {
    event.preventDefault(); setMessage('');
    try { await api.request('PATCH', '/api/admin/settings/profile', { username }); setMessage('Profile updated.'); } catch (err) { setMessage(err.message); }
  }
  async function savePassword(event) {
    event.preventEvent?.(); event.preventDefault(); setMessage('');
    try { await api.request('PATCH', '/api/admin/settings/password', { currentPassword, newPassword }); setCurrentPassword(''); setNewPassword(''); setMessage('Password changed successfully.'); } catch (err) { setMessage(err.message); }
  }
  async function saveInactivity(event) {
    event.preventDefault();
    setMessage('');
    try {
      const data = await api.request('PATCH', '/api/admin/settings/activity-inactivity', { inactivityDays: Number(inactivityDays) });
      setInactivityDays(data.inactivityDays);
      setMessage('Activity inactivity threshold updated.');
    } catch (err) {
      setMessage(err.message);
    }
  }
  return <div className="settings-grid"><article className="panel"><h3>Admin profile</h3><form onSubmit={saveProfile}><label>Username<input value={username} onChange={(e) => setUsername(e.target.value)} minLength={3} maxLength={24} /></label><button className="primary">Save profile</button></form></article><article className="panel"><h3>Change password</h3><form onSubmit={savePassword}><label>Current password<input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} /></label><label>New password<input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={12} /></label><button className="primary">Update password</button></form></article><article className="panel"><h3>Inactive account threshold</h3><form onSubmit={saveInactivity}><label>Days without recorded activity<input type="number" value={inactivityDays} onChange={(e) => setInactivityDays(e.target.value)} min={1} max={3650} /></label><button className="primary">Save threshold</button></form></article><article className="panel about-panel"><h3>About</h3><p><strong>Salary Track Super Admin</strong></p><p>Standalone administrative desktop application.</p><p>Version 1.0.0</p>{message && <div className="inline-message">{message}</div>}</article></div>;
}

createRoot(document.getElementById('root')).render(<App />);
