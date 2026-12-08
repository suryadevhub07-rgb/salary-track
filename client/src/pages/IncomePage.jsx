import { useCallback, useEffect, useRef, useState } from 'react';
import { Banknote, Pencil, Plus, Save, Smartphone, Trash2, TrendingUp, Wallet, X } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, displayDate, formatMoney, localDateString } from '../services/api';

export default function IncomePage() {
  const { user, setUser, settings } = useAuth();
  const [salaryForm, setSalaryForm] = useState({
    upiSalaryAmount: String(user.upiSalaryAmount || 0),
    cashSalaryAmount: String(user.cashSalaryAmount || 0),
    salaryPeriod: user.salaryPeriod || 'Monthly',
  });
  const [incomes, setIncomes] = useState([]);
  const [balances, setBalances] = useState(null);
  const [incomeForm, setIncomeForm] = useState({
    date: localDateString(),
    amount: '',
    paymentMethod: 'UPI',
  });
  const [editingIncomeId, setEditingIncomeId] = useState('');
  const [salaryMsg, setSalaryMsg] = useState({ text: '', error: false });
  const [incomeMsg, setIncomeMsg] = useState({ text: '', error: false });
  const [salaryBusy, setSalaryBusy] = useState(false);
  const [incomeBusy, setIncomeBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const requestIdRef = useRef(globalThis.crypto.randomUUID());

  const loadData = useCallback(async () => {
    try {
      const [incomeRes, dashRes] = await Promise.all([
        api.get('/additional-income'),
        api.get(`/dashboard?period=${encodeURIComponent(user.salaryPeriod)}`),
      ]);
      setIncomes(incomeRes.incomes || []);
      setBalances({
        income: dashRes.incomeBreakdown,
        available: dashRes.savingsBreakdown,
        additional: dashRes.additionalIncomeBreakdown,
        salary: dashRes.salaryBreakdown,
      });
    } catch (error) {
      setIncomeMsg({ text: error.message, error: true });
    }
  }, [user.salaryPeriod]);

  useEffect(() => {
    loadData();
    window.addEventListener('finance-data-changed', loadData);
    return () => window.removeEventListener('finance-data-changed', loadData);
  }, [loadData]);

  const saveSalary = async (event) => {
    event.preventDefault();
    setSalaryBusy(true);
    setSalaryMsg({ text: '', error: false });
    try {
      const { user: updated } = await api.patch('/profile', {
        upiSalaryAmount: Number(salaryForm.upiSalaryAmount),
        cashSalaryAmount: Number(salaryForm.cashSalaryAmount),
        salaryPeriod: salaryForm.salaryPeriod,
      });
      setUser(updated);
      setSalaryMsg({ text: 'Salary configuration updated for the active period.', error: false });
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setSalaryMsg({ text: error.message, error: true });
    } finally {
      setSalaryBusy(false);
    }
  };

  const submitIncome = async (event) => {
    event.preventDefault();
    setIncomeBusy(true);
    setIncomeMsg({ text: '', error: false });
    try {
      const payload = {
        date: incomeForm.date,
        amount: Number(incomeForm.amount),
        paymentMethod: incomeForm.paymentMethod,
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
      };
      if (editingIncomeId) {
        await api.patch(`/additional-income/${editingIncomeId}`, payload);
        setIncomeMsg({ text: 'Additional income updated.', error: false });
      } else {
        await api.post('/additional-income', { ...payload, requestId: requestIdRef.current });
        requestIdRef.current = globalThis.crypto.randomUUID();
        setIncomeMsg({ text: 'Additional income added to your balance.', error: false });
      }
      setEditingIncomeId('');
      setIncomeForm({ date: localDateString(), amount: '', paymentMethod: 'UPI' });
      await loadData();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setIncomeMsg({ text: error.message, error: true });
    } finally {
      setIncomeBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setIncomeBusy(true);
    try {
      await api.delete(`/additional-income/${deleteTarget._id}`);
      setDeleteTarget(null);
      setIncomeMsg({ text: 'Income record deleted.', error: false });
      await loadData();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setIncomeMsg({ text: error.message, error: true });
    } finally {
      setIncomeBusy(false);
    }
  };

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="page-kicker">Salary &amp; extra inflows</p>
          <h2>Income Management</h2>
          <p className="muted-copy">Configure your recurring salary split and log additional UPI or Cash income.</p>
        </div>
        {balances && (
          <div className="expense-total-pill">
            <span className="expense-pill-icon"><TrendingUp size={17} /></span>
            <span>
              <small>Period Total Income</small>
              <strong>{formatMoney(balances.income.total, settings.currency)}</strong>
            </span>
          </div>
        )}
      </section>

      {balances && (
        <section className="summary-grid" aria-label="Income & balance overview">
          <article className="summary-card">
            <div className="summary-top"><div className="summary-icon"><Wallet size={18} /></div><span className="summary-label">Configured Salary</span></div>
            <strong className="summary-value">{formatMoney(balances.salary.total, settings.currency)}</strong>
            <div className="summary-breakdown">
              <span>UPI: {formatMoney(balances.salary.upi, settings.currency)}</span>
              <span>Cash: {formatMoney(balances.salary.cash, settings.currency)}</span>
            </div>
          </article>
          <article className="summary-card">
            <div className="summary-top"><div className="summary-icon info"><Smartphone size={18} /></div><span className="summary-label">UPI Available Balance</span></div>
            <strong className="summary-value">{formatMoney(balances.available.upi, settings.currency)}</strong>
            <div className="summary-breakdown"><span>Extra UPI income: {formatMoney(balances.additional.upi, settings.currency)}</span></div>
          </article>
          <article className="summary-card">
            <div className="summary-top"><div className="summary-icon warning"><Banknote size={18} /></div><span className="summary-label">Cash Available Balance</span></div>
            <strong className="summary-value">{formatMoney(balances.available.cash, settings.currency)}</strong>
            <div className="summary-breakdown"><span>Extra Cash income: {formatMoney(balances.additional.cash, settings.currency)}</span></div>
          </article>
        </section>
      )}

      <div className="dashboard-two-col">
        <section className="surface-card">
          <div className="card-heading">
            <div><span className="section-overline">RECURRING BASELINE</span><h3>Salary Setup</h3></div>
          </div>
          <form className="form-stack" style={{ marginTop: 14 }} onSubmit={saveSalary}>
            <label className="field-label" htmlFor="inc-salary-period">Salary Period</label>
            <select id="inc-salary-period" className="text-input select-input" value={salaryForm.salaryPeriod} onChange={(e) => setSalaryForm({ ...salaryForm, salaryPeriod: e.target.value })}>
              <option>Weekly</option>
              <option>Monthly</option>
              <option>Yearly</option>
            </select>
            <label className="field-label" htmlFor="inc-upi-salary">UPI Salary Amount <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="inc-upi-salary" type="number" min="0" max="1000000000" step="0.01" value={salaryForm.upiSalaryAmount} onChange={(e) => setSalaryForm({ ...salaryForm, upiSalaryAmount: e.target.value })} required />
            </div>
            <label className="field-label" htmlFor="inc-cash-salary">Cash Salary Amount <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="inc-cash-salary" type="number" min="0" max="1000000000" step="0.01" value={salaryForm.cashSalaryAmount} onChange={(e) => setSalaryForm({ ...salaryForm, cashSalaryAmount: e.target.value })} required />
            </div>
            <p className="helper-text">Total salary: {formatMoney(Number(salaryForm.upiSalaryAmount || 0) + Number(salaryForm.cashSalaryAmount || 0), settings.currency)}</p>
            {salaryMsg.text && <div className={salaryMsg.error ? 'form-error' : 'form-success'}>{salaryMsg.text}</div>}
            <button type="submit" className="button button-primary profile-save" disabled={salaryBusy}>
              <Save size={16} />{salaryBusy ? 'Saving…' : 'Save salary setup'}
            </button>
          </form>
        </section>

        <section className="surface-card">
          <div className="card-heading">
            <div>
              <span className="section-overline">ADDITIONAL INFLOW</span>
              <h3>{editingIncomeId ? 'Edit additional income' : 'Add extra income'}</h3>
            </div>
            {editingIncomeId && (
              <button className="icon-button" onClick={() => { setEditingIncomeId(''); setIncomeForm({ date: localDateString(), amount: '', paymentMethod: 'UPI' }); }} aria-label="Cancel edit">
                <X size={18} />
              </button>
            )}
          </div>
          <form className="form-stack" style={{ marginTop: 14 }} onSubmit={submitIncome}>
            <label className="field-label" htmlFor="add-inc-date">Date</label>
            <input id="add-inc-date" className="text-input" type="date" max={localDateString()} value={incomeForm.date} onChange={(e) => setIncomeForm({ ...incomeForm, date: e.target.value })} required />
            <label className="field-label" htmlFor="add-inc-method">Payment Method</label>
            <select id="add-inc-method" className="text-input select-input" value={incomeForm.paymentMethod} onChange={(e) => setIncomeForm({ ...incomeForm, paymentMethod: e.target.value })}>
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
            </select>
            <label className="field-label" htmlFor="add-inc-amount">Amount <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="add-inc-amount" type="number" min="0.01" max="1000000000" step="0.01" placeholder="0.00" value={incomeForm.amount} onChange={(e) => setIncomeForm({ ...incomeForm, amount: e.target.value })} required />
            </div>
            {incomeMsg.text && <div className={incomeMsg.error ? 'form-error' : 'form-success'}>{incomeMsg.text}</div>}
            <button type="submit" className="button button-primary profile-save" disabled={incomeBusy}>
              {editingIncomeId ? <Pencil size={16} /> : <Plus size={16} />}
              {incomeBusy ? 'Saving…' : editingIncomeId ? 'Save income changes' : 'Add additional income'}
            </button>
          </form>
        </section>
      </div>

      <section className="surface-card">
        <div className="card-heading">
          <div><span className="section-overline">INCOME LEDGER</span><h3>Additional Income History</h3></div>
          <span className="count-pill">{incomes.length} {incomes.length === 1 ? 'record' : 'records'}</span>
        </div>
        {incomes.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Type</th><th>Date</th><th>Method</th><th className="amount-cell">Amount</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {incomes.map((inc) => (
                  <tr key={inc._id}>
                    <td data-label="Type"><div className="table-category"><span className="table-category-icon">+</span><span><strong>Additional Income</strong><small>Extra {inc.paymentMethod} credit</small></span></div></td>
                    <td data-label="Date">{displayDate(inc.date)}</td>
                    <td data-label="Method"><span className="payment-tag">{inc.paymentMethod}</span></td>
                    <td className="amount-cell" data-label="Amount">{formatMoney(inc.amount, settings.currency)}</td>
                    <td data-label="Actions">
                      <div className="row-actions">
                        <button className="icon-button" aria-label="Edit income" onClick={() => { setEditingIncomeId(inc._id); setIncomeForm({ date: new Date(inc.date).toISOString().slice(0, 10), amount: String(inc.amount), paymentMethod: inc.paymentMethod }); }}><Pencil size={16} /></button>
                        <button className="icon-button danger-icon" aria-label="Delete income" onClick={() => setDeleteTarget(inc)}><Trash2 size={16} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-soft-icon"><TrendingUp size={20} /></div>
            <strong>No additional income logged</strong>
            <span>Bonus payouts, freelance earnings, or cash credits added above will appear here.</span>
          </div>
        )}
      </section>

      {deleteTarget && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="delete-inc-title">
            <div className="modal-icon danger"><Trash2 size={20} /></div>
            <h2 id="delete-inc-title">Delete additional income?</h2>
            <p>Remove {formatMoney(deleteTarget.amount, settings.currency)} ({deleteTarget.paymentMethod}) from {displayDate(deleteTarget.date)}? Your available balance will recalculate immediately.</p>
            <div className="salary-modal-actions">
              <button className="button button-secondary" onClick={() => setDeleteTarget(null)} disabled={incomeBusy}>Cancel</button>
              <button className="button button-danger" onClick={confirmDelete} disabled={incomeBusy}>{incomeBusy ? 'Deleting…' : 'Delete income'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
