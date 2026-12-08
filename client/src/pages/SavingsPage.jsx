import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  CheckCircle2,
  Pencil,
  PiggyBank,
  Plus,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, displayDate, formatMoney, localDateString } from '../services/api';

export default function SavingsPage() {
  const { settings } = useAuth();
  const [goals, setGoals] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [summary, setSummary] = useState({ totalSaved: 0, totalTarget: 0, remaining: 0, percentage: 0, goalCount: 0 });
  const [available, setAvailable] = useState({ upi: 0, cash: 0, total: 0 });
  const [goalForm, setGoalForm] = useState({ name: '', targetAmount: '', note: '' });
  const [editingGoal, setEditingGoal] = useState(null);
  const [transferModal, setTransferModal] = useState(null); // { goal, type: 'deposit' | 'withdraw' }
  const [transferForm, setTransferForm] = useState({ amount: '', paymentMethod: 'UPI', date: localDateString(), note: '' });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [message, setMessage] = useState({ text: '', error: false });
  const [completionBanner, setCompletionBanner] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.get('/savings');
      setGoals(result.goals || []);
      setTransactions(result.transactions || []);
      setSummary(result.summary || { totalSaved: 0, totalTarget: 0, remaining: 0, percentage: 0, goalCount: 0 });
      setAvailable(result.availableBalances || { upi: 0, cash: 0, total: 0 });
    } catch (error) {
      setMessage({ text: error.message, error: true });
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener('finance-data-changed', load);
    return () => window.removeEventListener('finance-data-changed', load);
  }, [load]);

  const createGoal = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage({ text: '', error: false });
    try {
      await api.post('/savings/goals', {
        name: goalForm.name.trim(),
        targetAmount: Number(goalForm.targetAmount),
        note: goalForm.note.trim(),
      });
      setGoalForm({ name: '', targetAmount: '', note: '' });
      setMessage({ text: 'Savings goal created.', error: false });
      await load();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const saveEditGoal = async (event) => {
    event.preventDefault();
    if (!editingGoal) return;
    setBusy(true);
    setMessage({ text: '', error: false });
    try {
      await api.patch(`/savings/goals/${editingGoal._id}`, {
        name: editingGoal.name.trim(),
        targetAmount: Number(editingGoal.targetAmount),
        note: editingGoal.note || '',
      });
      setEditingGoal(null);
      setMessage({ text: 'Savings goal updated.', error: false });
      await load();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteGoal = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const res = await api.delete(`/savings/goals/${deleteTarget._id}`);
      setDeleteTarget(null);
      setMessage({ text: res.message, error: false });
      await load();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const openTransfer = (goal, type) => {
    setTransferModal({ goal, type });
    setTransferForm({
      amount: '',
      paymentMethod: 'UPI',
      date: localDateString(),
      note: '',
      requestId: globalThis.crypto.randomUUID(),
    });
    setMessage({ text: '', error: false });
  };

  const submitTransfer = async (event) => {
    event.preventDefault();
    if (!transferModal) return;
    setBusy(true);
    setMessage({ text: '', error: false });
    try {
      const result = await api.post(`/savings/goals/${transferModal.goal._id}/transactions`, {
        type: transferModal.type,
        amount: Number(transferForm.amount),
        paymentMethod: transferForm.paymentMethod,
        date: transferForm.date,
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        note: transferForm.note.trim(),
        requestId: transferForm.requestId,
      });

      if (result.justCompleted && settings.savingsGoalAlerts !== false) {
        setCompletionBanner(`Goal completed! "${result.goal.name}" reached its ${formatMoney(result.goal.targetAmount, settings.currency)} target!`);
      }
      setMessage({
        text: transferModal.type === 'deposit'
          ? `Added ${formatMoney(Number(transferForm.amount), settings.currency)} from ${transferForm.paymentMethod} to "${transferModal.goal.name}".`
          : `Withdrew ${formatMoney(Number(transferForm.amount), settings.currency)} back to ${transferForm.paymentMethod}.`,
        error: false,
      });
      setTransferModal(null);
      await load();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="page-kicker">Dedicated goal vaults</p>
          <h2>Savings Goals</h2>
          <p className="muted-copy">Move funds from UPI or Cash into targeted goals without distorting your expenses or income.</p>
        </div>
        <div className="expense-total-pill">
          <span className="expense-pill-icon"><PiggyBank size={17} /></span>
          <span>
            <small>Total Goal Savings</small>
            <strong>{formatMoney(summary.totalSaved, settings.currency)}</strong>
          </span>
        </div>
      </section>

      {completionBanner && (
        <div className="inline-alert success" role="status">
          <span><CheckCircle2 size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />{completionBanner}</span>
          <button className="button button-secondary button-small" onClick={() => setCompletionBanner('')}>Dismiss</button>
        </div>
      )}

      <section className="summary-grid-fintech">
        <article className="summary-card summary-card-highlight">
          <div className="summary-top"><div className="summary-icon"><PiggyBank size={18} /></div><span className="summary-label">Total Saved</span></div>
          <strong className="summary-value">{formatMoney(summary.totalSaved, settings.currency)}</strong>
          <div className="summary-breakdown">
            <span>Target: {formatMoney(summary.totalTarget, settings.currency)}</span>
            <span>Remaining: {formatMoney(summary.remaining, settings.currency)} ({summary.percentage.toFixed(1)}%)</span>
          </div>
        </article>
        <article className="summary-card">
          <div className="summary-top"><div className="summary-icon info"><Smartphone size={18} /></div><span className="summary-label">Available UPI Balance</span></div>
          <strong className="summary-value">{formatMoney(available.upi, settings.currency)}</strong>
          <div className="summary-breakdown"><span>Available to allocate to goals</span></div>
        </article>
        <article className="summary-card">
          <div className="summary-top"><div className="summary-icon warning"><Banknote size={18} /></div><span className="summary-label">Available Cash Balance</span></div>
          <strong className="summary-value">{formatMoney(available.cash, settings.currency)}</strong>
          <div className="summary-breakdown"><span>Available to allocate to goals</span></div>
        </article>
      </section>

      <section className="surface-card">
        <div className="card-heading">
          <div><span className="section-overline">NEW GOAL</span><h3>Create a savings goal</h3></div>
        </div>
        <form className="expense-form" onSubmit={createGoal}>
          <div className="input-group">
            <label className="field-label" htmlFor="goal-name">Goal Name</label>
            <input id="goal-name" className="text-input" maxLength="80" placeholder="e.g. Emergency Fund, Bike Upgrade" value={goalForm.name} onChange={(e) => setGoalForm({ ...goalForm, name: e.target.value })} required />
          </div>
          <div className="input-group">
            <label className="field-label" htmlFor="goal-target">Target Amount <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="goal-target" type="number" min="1" max="1000000000" step="0.01" placeholder="3000" value={goalForm.targetAmount} onChange={(e) => setGoalForm({ ...goalForm, targetAmount: e.target.value })} required />
            </div>
          </div>
          <div className="input-group input-wide">
            <label className="field-label" htmlFor="goal-note">Note <span>(optional)</span></label>
            <input id="goal-note" className="text-input" maxLength="200" placeholder="Why are you saving for this?" value={goalForm.note} onChange={(e) => setGoalForm({ ...goalForm, note: e.target.value })} />
          </div>
          <div className="form-actions input-wide">
            {message.text && <span className={message.error ? 'form-error' : 'form-success'}>{message.text}</span>}
            <button type="submit" className="button button-primary" disabled={busy}>
              <Plus size={16} />{busy ? 'Creating…' : 'Create Savings Goal'}
            </button>
          </div>
        </form>
      </section>

      {goals.length ? (
        <section className="cards-grid-2">
          {goals.map((goal) => (
            <article key={goal._id} className={`goal-card ${goal.completed ? 'completed' : ''}`}>
              <div className="card-heading">
                <div>
                  <span className="section-overline">{goal.completed ? 'TARGET COMPLETED' : 'ACTIVE GOAL'}</span>
                  <h3>{goal.name}</h3>
                </div>
                <div className="row-actions">
                  <button className="icon-button" aria-label={`Edit ${goal.name}`} onClick={() => setEditingGoal({ ...goal, targetAmount: String(goal.targetAmount) })}><Pencil size={16} /></button>
                  <button className="icon-button danger-icon" aria-label={`Delete ${goal.name}`} onClick={() => setDeleteTarget(goal)}><Trash2 size={16} /></button>
                </div>
              </div>

              {goal.note && <p className="muted-copy">{goal.note}</p>}

              <div className="progress-item-head">
                <strong>Progress</strong>
                <span className={`status-badge ${goal.completed ? 'completed' : 'info'}`}>{goal.percentage.toFixed(1)}%</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${Math.min(100, goal.percentage)}%` }} />
              </div>

              <div className="goal-stats">
                <div><small>Target</small><strong>{formatMoney(goal.targetAmount, settings.currency)}</strong></div>
                <div><small>Saved</small><strong>{formatMoney(goal.savedAmount, settings.currency)}</strong></div>
                <div><small>Remaining</small><strong>{formatMoney(goal.remainingAmount, settings.currency)}</strong></div>
              </div>

              <div className="salary-modal-actions" style={{ marginTop: 4 }}>
                <button type="button" className="button button-primary button-small" onClick={() => openTransfer(goal, 'deposit')}>
                  <ArrowUpCircle size={15} />Add Money
                </button>
                <button type="button" className="button button-secondary button-small" onClick={() => openTransfer(goal, 'withdraw')} disabled={goal.savedAmount <= 0}>
                  <ArrowDownCircle size={15} />Withdraw
                </button>
              </div>
            </article>
          ))}
        </section>
      ) : (
        <section className="surface-card">
          <div className="empty-state">
            <div className="empty-soft-icon"><PiggyBank size={22} /></div>
            <strong>No savings goals yet</strong>
            <span>Create your first goal above to start setting aside UPI or Cash savings.</span>
          </div>
        </section>
      )}

      <section className="surface-card">
        <div className="card-heading">
          <div><span className="section-overline">SAVINGS LEDGER</span><h3>Savings Transaction History</h3></div>
          <span className="count-pill">{transactions.length} {transactions.length === 1 ? 'entry' : 'entries'}</span>
        </div>
        {transactions.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Goal</th><th>Type</th><th>Date</th><th>Source / Target</th><th className="amount-cell">Amount</th></tr></thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx._id}>
                    <td data-label="Goal"><div className="table-category"><span className="table-category-icon"><PiggyBank size={15} /></span><span><strong>{tx.goalName}</strong><small>{tx.note || (tx.type === 'deposit' ? 'Savings deposit' : 'Savings withdrawal')}</small></span></div></td>
                    <td data-label="Type"><span className={`status-badge ${tx.type === 'deposit' ? 'ok' : 'warning'}`}>{tx.type === 'deposit' ? 'Deposit' : 'Withdraw'}</span></td>
                    <td data-label="Date">{displayDate(tx.date)}</td>
                    <td data-label="Source / Target"><span className="payment-tag">{tx.paymentMethod}</span></td>
                    <td className="amount-cell" data-label="Amount">{tx.type === 'deposit' ? '+' : '-'}{formatMoney(tx.amount, settings.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-soft-icon"><PiggyBank size={20} /></div>
            <strong>No savings transfers yet</strong>
            <span>Deposits and withdrawals will be tracked here independently from expenses.</span>
          </div>
        )}
      </section>

      {transferModal && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal-card" onSubmit={submitTransfer} role="dialog" aria-modal="true" aria-labelledby="transfer-title">
            <button type="button" className="icon-button modal-close" onClick={() => setTransferModal(null)} aria-label="Close"><X size={18} /></button>
            <div className="modal-icon"><PiggyBank size={21} /></div>
            <h2 id="transfer-title">{transferModal.type === 'deposit' ? `Add savings to "${transferModal.goal.name}"` : `Withdraw from "${transferModal.goal.name}"`}</h2>
            <p>
              {transferModal.type === 'deposit'
                ? `Available ${transferForm.paymentMethod} balance: ${formatMoney(transferForm.paymentMethod === 'UPI' ? available.upi : available.cash, settings.currency)}`
                : `Current saved amount: ${formatMoney(transferModal.goal.savedAmount, settings.currency)}`}
            </p>
            <label className="field-label" htmlFor="tx-method">{transferModal.type === 'deposit' ? 'Source Balance' : 'Return To'}</label>
            <select id="tx-method" className="text-input select-input" value={transferForm.paymentMethod} onChange={(e) => setTransferForm({ ...transferForm, paymentMethod: e.target.value })}>
              <option value="UPI">UPI (Avail: {formatMoney(available.upi, settings.currency)})</option>
              <option value="Cash">Cash (Avail: {formatMoney(available.cash, settings.currency)})</option>
            </select>
            <label className="field-label" htmlFor="tx-amount" style={{ marginTop: 10 }}>Amount <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="tx-amount" type="number" min="0.01" max="1000000000" step="0.01" placeholder="500" value={transferForm.amount} onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })} required />
            </div>
            <label className="field-label" htmlFor="tx-date" style={{ marginTop: 10 }}>Date</label>
            <input id="tx-date" className="text-input" type="date" max={localDateString()} value={transferForm.date} onChange={(e) => setTransferForm({ ...transferForm, date: e.target.value })} required />
            <label className="field-label" htmlFor="tx-note" style={{ marginTop: 10 }}>Note <span>(optional)</span></label>
            <input id="tx-note" className="text-input" maxLength="200" placeholder="Optional note" value={transferForm.note} onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })} />
            {message.text && message.error && <p className="form-error" style={{ marginTop: 8 }}>{message.text}</p>}
            <div className="salary-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setTransferModal(null)} disabled={busy}>Cancel</button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? 'Processing…' : transferModal.type === 'deposit' ? 'Add to Savings' : 'Withdraw Savings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingGoal && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal-card" onSubmit={saveEditGoal} role="dialog" aria-modal="true" aria-labelledby="edit-goal-title">
            <button type="button" className="icon-button modal-close" onClick={() => setEditingGoal(null)} aria-label="Close"><X size={18} /></button>
            <div className="modal-icon"><PiggyBank size={20} /></div>
            <h2 id="edit-goal-title">Edit savings goal</h2>
            <label className="field-label" htmlFor="edit-goal-name">Goal Name</label>
            <input id="edit-goal-name" className="text-input" maxLength="80" value={editingGoal.name} onChange={(e) => setEditingGoal({ ...editingGoal, name: e.target.value })} required />
            <label className="field-label" htmlFor="edit-goal-target" style={{ marginTop: 10 }}>Target Amount <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="edit-goal-target" type="number" min="1" max="1000000000" step="0.01" value={editingGoal.targetAmount} onChange={(e) => setEditingGoal({ ...editingGoal, targetAmount: e.target.value })} required />
            </div>
            <label className="field-label" htmlFor="edit-goal-note" style={{ marginTop: 10 }}>Note</label>
            <input id="edit-goal-note" className="text-input" maxLength="200" value={editingGoal.note || ''} onChange={(e) => setEditingGoal({ ...editingGoal, note: e.target.value })} />
            <div className="salary-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setEditingGoal(null)} disabled={busy}>Cancel</button>
              <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Goal'}</button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="del-goal-title">
            <div className="modal-icon danger"><Trash2 size={20} /></div>
            <h2 id="del-goal-title">Delete "{deleteTarget.name}"?</h2>
            <p>
              {deleteTarget.savedAmount > 0
                ? `Deleting this goal will return ${formatMoney(deleteTarget.savedAmount, settings.currency)} back to your available UPI/Cash balances.`
                : 'This goal has no saved funds and will be permanently removed.'}
            </p>
            <div className="salary-modal-actions">
              <button className="button button-secondary" onClick={() => setDeleteTarget(null)} disabled={busy}>Cancel</button>
              <button className="button button-danger" onClick={confirmDeleteGoal} disabled={busy}>{busy ? 'Deleting…' : 'Delete Goal'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
