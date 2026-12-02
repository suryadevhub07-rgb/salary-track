import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Eye, EyeOff, LockKeyhole, Plus, Save, UserRound, Wallet, X } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, formatMoney, localDateString } from '../services/api';

const emptyPassword = { currentPassword: '', newPassword: '', confirmPassword: '' };
const MAX_AVATAR_BYTES = 200 * 1024;
const allowedAvatarTypes = ['image/jpeg', 'image/png', 'image/webp'];

export default function ProfilePage() {
  const { user, setUser, settings } = useAuth();
  const [form, setForm] = useState({ username: user.username, upiSalaryAmount: user.upiSalaryAmount || 0, cashSalaryAmount: user.cashSalaryAmount || 0, unallocatedSalaryAmount: user.unallocatedSalaryAmount || 0, salaryPeriod: user.salaryPeriod, avatar: user.avatar || '' });
  const [password, setPassword] = useState(emptyPassword);
  const [profileMessage, setProfileMessage] = useState({ text: '', error: false });
  const [passwordMessage, setPasswordMessage] = useState({ text: '', error: false });
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [showPasswords, setShowPasswords] = useState({ current: false, new: false, confirm: false });
  const [busy, setBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [pictureBusy, setPictureBusy] = useState(false);
  const [incomeMethod, setIncomeMethod] = useState('');
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeError, setIncomeError] = useState('');
  const [incomeBusy, setIncomeBusy] = useState(false);
  const [incomeSubmitLocked, setIncomeSubmitLocked] = useState(false);
  const [balances, setBalances] = useState(null);
  const [balanceError, setBalanceError] = useState('');
  const pictureInput = useRef(null);
  const incomeInput = useRef(null);
  const incomeRequestId = useRef('');
  const incomeSubmitLock = useRef(false);
  const balanceRequestId = useRef(0);

  const loadBalances = useCallback(() => {
    const requestId = ++balanceRequestId.current;
    api.get(`/dashboard?period=${encodeURIComponent(user.salaryPeriod)}`)
      .then((result) => {
        if (requestId !== balanceRequestId.current) return;
        setBalances(result.savingsBreakdown);
        setBalanceError('');
      })
      .catch((error) => {
        if (requestId === balanceRequestId.current) setBalanceError(error.message);
      });
  }, [user.salaryPeriod]);

  useEffect(() => {
    api.get('/profile')
      .then(({ user: profile }) => setForm({ username: profile.username, upiSalaryAmount: profile.upiSalaryAmount || 0, cashSalaryAmount: profile.cashSalaryAmount || 0, unallocatedSalaryAmount: profile.unallocatedSalaryAmount || 0, salaryPeriod: profile.salaryPeriod, avatar: profile.avatar || '' }))
      .catch((error) => setProfileMessage({ text: error.message, error: true }));
  }, []);

  useEffect(() => {
    loadBalances();
    window.addEventListener('finance-data-changed', loadBalances);
    return () => {
      window.removeEventListener('finance-data-changed', loadBalances);
      balanceRequestId.current += 1;
    };
  }, [loadBalances]);

  useEffect(() => {
    if (!incomeMethod) return undefined;
    incomeInput.current?.focus();
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !incomeBusy) setIncomeMethod('');
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [incomeBusy, incomeMethod]);

  const openIncomeDialog = (paymentMethod) => {
    incomeRequestId.current = globalThis.crypto.randomUUID();
    setIncomeMethod(paymentMethod);
    setIncomeAmount('');
    setIncomeError('');
  };

  const addIncome = async (event) => {
    event.preventDefault();
    if (incomeSubmitLock.current) return;
    const amount = Number(incomeAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
      setIncomeError('Enter an amount greater than zero.');
      return;
    }

    incomeSubmitLock.current = true;
    setIncomeSubmitLocked(true);
    setIncomeBusy(true);
    setIncomeError('');
    try {
      await api.post('/additional-income', {
        amount,
        paymentMethod: incomeMethod,
        date: localDateString(),
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        requestId: incomeRequestId.current,
      });
      setIncomeMethod('');
      setIncomeAmount('');
      incomeRequestId.current = '';
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setIncomeError(error.message);
    } finally {
      incomeSubmitLock.current = false;
      setIncomeSubmitLocked(false);
      setIncomeBusy(false);
    }
  };

  const selectPicture = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!allowedAvatarTypes.includes(file.type)) {
      setProfileMessage({ text: 'Choose a JPEG, PNG, or WebP profile picture.', error: true });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setProfileMessage({ text: 'Your profile picture must be smaller than 200 KB.', error: true });
      return;
    }
    setPictureBusy(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setProfileMessage({ text: 'The selected image could not be read.', error: true });
        setPictureBusy(false);
        return;
      }
      setForm((current) => ({ ...current, avatar: reader.result }));
      setUser((current) => ({ ...current, avatar: reader.result }));
      setProfileMessage({ text: 'Picture selected. Save your profile to keep it on this account.', error: false });
      setPictureBusy(false);
    };
    reader.onerror = () => {
      setProfileMessage({ text: 'The selected image could not be read.', error: true });
      setPictureBusy(false);
    };
    reader.readAsDataURL(file);
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy(true);
    setProfileMessage({ text: '', error: false });
    try {
      const upiAmount = Number(form.upiSalaryAmount);
      const cashAmount = Number(form.cashSalaryAmount);
      if (![upiAmount, cashAmount].every((amount) => Number.isFinite(amount) && amount >= 0)) {
        throw new Error('Enter valid UPI and Cash salary amounts.');
      }
      const { user: updated } = await api.patch('/profile', {
        username: form.username.trim(),
        upiSalaryAmount: upiAmount,
        cashSalaryAmount: cashAmount,
        unallocatedSalaryAmount: Number(form.unallocatedSalaryAmount || 0),
        salaryPeriod: form.salaryPeriod,
        avatar: form.avatar,
      });
      setUser(updated);
      setForm({ username: updated.username, upiSalaryAmount: updated.upiSalaryAmount, cashSalaryAmount: updated.cashSalaryAmount, unallocatedSalaryAmount: updated.unallocatedSalaryAmount, salaryPeriod: updated.salaryPeriod, avatar: updated.avatar || '' });
      setProfileMessage({ text: 'Your profile has been updated. The current salary period now uses your saved UPI and Cash amounts; previous salary history is unchanged.', error: false });
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setProfileMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setPasswordMessage({ text: '', error: false });
    if (password.newPassword !== password.confirmPassword) {
      setPasswordMessage({ text: 'Your new passwords do not match.', error: true });
      return;
    }
    setPasswordBusy(true);
    try {
      const result = await api.patch('/profile/password', {
        currentPassword: password.currentPassword,
        newPassword: password.newPassword,
      });
      setPassword(emptyPassword);
      setPasswordOpen(false);
      setPasswordMessage({ text: result.message, error: false });
    } catch (error) {
      setPasswordMessage({ text: error.message, error: true });
    } finally {
      setPasswordBusy(false);
    }
  };

  const closePassword = () => {
    setPasswordOpen(false);
    setPassword(emptyPassword);
    setPasswordMessage({ text: '', error: false });
    setShowPasswords({ current: false, new: false, confirm: false });
  };

  const avatar = form.avatar;
  return (
    <div className="page-stack">
      <section className="welcome-row"><div><p className="page-kicker">Make this space yours</p><h2>Your profile</h2><p className="muted-copy">Manage your account details and salary preferences.</p></div></section>
      <div className="profile-grid">
        <section className="surface-card profile-card">
          <div className="card-heading"><div><span className="section-overline">PERSONAL DETAILS</span><h3>Account information</h3></div><div className="profile-heading-icon"><UserRound size={18} /></div></div>
          <div className="profile-avatar-row"><div className="avatar avatar-large">{avatar ? <img src={avatar} alt="Profile" /> : user.username.slice(0, 1).toUpperCase()}<span className="avatar-camera"><Camera size={13} /></span></div><div><strong>{user.username}</strong><span>{user.email}</span><div className="avatar-actions"><input className="sr-only" ref={pictureInput} id="profile-picture" type="file" accept="image/jpeg,image/png,image/webp" onChange={selectPicture} /><button className="button button-secondary button-small" type="button" onClick={() => pictureInput.current?.click()} disabled={pictureBusy}>{pictureBusy ? 'Loading…' : 'Choose picture'}</button>{avatar && <button className="text-button" type="button" onClick={() => { setForm({ ...form, avatar: '' }); setUser({ ...user, avatar: '' }); }}>Remove</button>}</div></div></div>
          <form className="form-stack profile-form" onSubmit={saveProfile}>
            <label className="field-label" htmlFor="profile-username">Username</label><input className="text-input" id="profile-username" minLength="3" maxLength="24" pattern="[A-Za-z0-9_]+" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
            <div className="salary-settings-heading"><div><span className="section-overline">SALARY PREFERENCES</span><p>Set a default for upcoming periods.</p></div><span className="salary-current-tag">Current total: {formatMoney(user.salaryAmount, settings.currency)}</span></div>
            <label className="field-label" htmlFor="profile-upi-salary">Monthly UPI Salary Amount <span>({settings.currency})</span></label><div className="profile-income-row"><div className="currency-input form-currency"><span>{currencySymbol(settings.currency)}</span><input id="profile-upi-salary" type="number" min="0" max="1000000000" step="0.01" value={form.upiSalaryAmount} onChange={(e) => setForm({ ...form, upiSalaryAmount: e.target.value })} required /></div><button type="button" className="button button-secondary button-small" onClick={() => openIncomeDialog('UPI')}><Plus size={14} />Add More Amount (+)</button></div>
            <p className="helper-text">UPI available balance: {balances ? formatMoney(balances.upi, settings.currency) : 'Loading…'}</p>
            <label className="field-label" htmlFor="profile-cash-salary">Monthly Cash Salary Amount <span>({settings.currency})</span></label><div className="profile-income-row"><div className="currency-input form-currency"><span>{currencySymbol(settings.currency)}</span><input id="profile-cash-salary" type="number" min="0" max="1000000000" step="0.01" value={form.cashSalaryAmount} onChange={(e) => setForm({ ...form, cashSalaryAmount: e.target.value })} required /></div><button type="button" className="button button-secondary button-small" onClick={() => openIncomeDialog('Cash')}><Plus size={14} />Add More Amount (+)</button></div>
            <p className="helper-text">Cash available balance: {balances ? formatMoney(balances.cash, settings.currency) : 'Loading…'}</p>
            {balanceError && <p className="form-error" role="alert">Available balances could not be loaded: {balanceError}</p>}
            {Number(form.unallocatedSalaryAmount) > 0 && <><label className="field-label" htmlFor="profile-unallocated-salary">Legacy unallocated salary <span>({settings.currency})</span></label><div className="currency-input form-currency"><span>{currencySymbol(settings.currency)}</span><input id="profile-unallocated-salary" type="number" min="0" max="1000000000" step="0.01" value={form.unallocatedSalaryAmount} onChange={(e) => setForm({ ...form, unallocatedSalaryAmount: e.target.value })} /></div><p className="helper-text">This amount has no recorded payment method. Set it to zero if you have split it between UPI and Cash.</p></>}
            <p className="helper-text">Total monthly salary: {formatMoney(Number(form.upiSalaryAmount || 0) + Number(form.cashSalaryAmount || 0) + Number(form.unallocatedSalaryAmount || 0), settings.currency)}</p>
            <label className="field-label" htmlFor="profile-period">Salary period</label><select className="text-input select-input" id="profile-period" value={form.salaryPeriod} onChange={(e) => setForm({ ...form, salaryPeriod: e.target.value })}><option>Weekly</option><option>Monthly</option><option>Yearly</option></select>
            <p className="helper-text">Changes apply to the current selected salary period when it has a record. Previous salary history is unchanged.</p>
            {profileMessage.text && <div className={profileMessage.error ? 'form-error' : 'form-success'} role={profileMessage.error ? 'alert' : 'status'}>{profileMessage.text}</div>}
            <button className="button button-primary profile-save" disabled={busy || pictureBusy}><Save size={16} />{busy ? 'Saving…' : 'Save profile'}</button>
          </form>
        </section>
        <section className="surface-card password-card">
          <div className="card-heading"><div><span className="section-overline">SECURITY</span><h3>Password</h3></div><div className="profile-heading-icon"><LockKeyhole size={18} /></div></div>
          <p className="muted-copy password-intro">Choose a strong password you don't use anywhere else.</p>
          {passwordMessage.text && <div className={passwordMessage.error ? 'form-error' : 'form-success'} role={passwordMessage.error ? 'alert' : 'status'}>{passwordMessage.text}</div>}
          <button type="button" className="button button-secondary profile-save" onClick={() => { setPasswordMessage({ text: '', error: false }); setPasswordOpen(true); }}>Change Password</button>
        </section>
      </div>

      {passwordOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closePassword(); }}>
        <form className="modal-card password-modal form-stack" onSubmit={changePassword} role="dialog" aria-modal="true" aria-labelledby="password-title">
          <button type="button" className="icon-button modal-close" aria-label="Close change password dialog" onClick={closePassword}><X size={18} /></button>
          <div className="modal-icon"><LockKeyhole size={22} /></div><h2 id="password-title">Change password</h2><p>Enter your current password and choose a new one.</p>
          <label className="field-label" htmlFor="current-password">Current password</label><div className="password-wrap"><input className="text-input" id="current-password" type={showPasswords.current ? 'text' : 'password'} autoComplete="current-password" value={password.currentPassword} onChange={(e) => setPassword({ ...password, currentPassword: e.target.value })} required /><button type="button" className="password-toggle" onClick={() => setShowPasswords({ ...showPasswords, current: !showPasswords.current })} aria-label={showPasswords.current ? 'Hide current password' : 'Show current password'}>{showPasswords.current ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
          <label className="field-label" htmlFor="new-password">New password</label><div className="password-wrap"><input className="text-input" id="new-password" type={showPasswords.new ? 'text' : 'password'} minLength="8" maxLength="72" autoComplete="new-password" value={password.newPassword} onChange={(e) => setPassword({ ...password, newPassword: e.target.value })} required /><button type="button" className="password-toggle" onClick={() => setShowPasswords({ ...showPasswords, new: !showPasswords.new })} aria-label={showPasswords.new ? 'Hide new password' : 'Show new password'}>{showPasswords.new ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
          <label className="field-label" htmlFor="confirm-new-password">Confirm new password</label><div className="password-wrap"><input className="text-input" id="confirm-new-password" type={showPasswords.confirm ? 'text' : 'password'} minLength="8" maxLength="72" autoComplete="new-password" value={password.confirmPassword} onChange={(e) => setPassword({ ...password, confirmPassword: e.target.value })} required /><button type="button" className="password-toggle" onClick={() => setShowPasswords({ ...showPasswords, confirm: !showPasswords.confirm })} aria-label={showPasswords.confirm ? 'Hide confirmation password' : 'Show confirmation password'}>{showPasswords.confirm ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
          {passwordMessage.text && <div className="form-error" role="alert">{passwordMessage.text}</div>}
          <div className="salary-modal-actions"><button type="button" className="button button-secondary" onClick={closePassword} disabled={passwordBusy}>Cancel</button><button type="submit" className="button button-primary" disabled={passwordBusy}>{passwordBusy ? 'Saving…' : 'Save Password'}</button></div>
        </form>
      </div>}

      {incomeMethod && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !incomeBusy) setIncomeMethod(''); }}>
        <form className="modal-card" onSubmit={addIncome} role="dialog" aria-modal="true" aria-labelledby="additional-income-title">
          <button type="button" className="icon-button modal-close" aria-label="Close dialog" onClick={() => setIncomeMethod('')} disabled={incomeBusy}><X size={18} /></button>
          <div className="modal-icon"><Wallet size={20} /></div>
          <h2 id="additional-income-title">Add {incomeMethod} amount</h2>
          <p>This will be saved as a separate {incomeMethod} income transaction.</p>
          <label className="field-label" htmlFor="additional-income-amount">Amount <span>({settings.currency})</span></label>
          <div className="currency-input"><span>{currencySymbol(settings.currency)}</span><input id="additional-income-amount" ref={incomeInput} type="number" min="0.01" max="1000000000" step="0.01" placeholder="0.00" value={incomeAmount} onChange={(event) => setIncomeAmount(event.target.value)} required disabled={incomeBusy} /></div>
          {incomeError && <p className="form-error" role="alert">{incomeError}</p>}
          <div className="salary-modal-actions"><button type="button" className="button button-secondary" onClick={() => setIncomeMethod('')} disabled={incomeBusy}>Cancel</button><button type="submit" className="button button-primary" disabled={incomeBusy || incomeSubmitLocked || !incomeAmount}>{incomeBusy ? 'Adding…' : 'Add Amount'}</button></div>
        </form>
      </div>}
    </div>
  );
}
