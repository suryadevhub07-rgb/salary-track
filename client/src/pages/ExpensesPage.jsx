import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDownLeft, Pencil, Plus, ReceiptText, Trash2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, currencySymbol, displayDate, formatMoney, localDateString } from '../services/api';
import { useAuth } from '../context/useAuth';

const initialForm = (defaultCat = 'Personal Expenses') => ({
  date: localDateString(),
  category: defaultCat,
  amount: '',
  paymentMethod: 'UPI',
  description: '',
});

export default function ExpensesPage() {
  const { settings } = useAuth();
  const [categorySummary, setCategorySummary] = useState([]);
  const [presetCategories, setPresetCategories] = useState([]);
  const [form, setForm] = useState(() => initialForm('Personal Expenses'));
  const [expenses, setExpenses] = useState([]);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [limitAlert, setLimitAlert] = useState('');
  const [exceedDialog, setExceedDialog] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const requestIdRef = useRef(globalThis.crypto.randomUUID());

  const loadData = useCallback(async () => {
    try {
      const targetDate = form.date ? new Date(`${form.date}T00:00:00.000Z`) : new Date();
      const month = Number.isNaN(targetDate.getTime()) ? new Date().getUTCMonth() + 1 : targetDate.getUTCMonth() + 1;
      const year = Number.isNaN(targetDate.getTime()) ? new Date().getUTCFullYear() : targetDate.getUTCFullYear();
      const [expRes, catRes] = await Promise.all([
        api.get('/expenses'),
        api.get(`/categories?month=${month}&year=${year}`),
      ]);
      setExpenses(expRes.expenses || []);
      setCategorySummary(catRes.categories || []);
      setPresetCategories(catRes.presets || []);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }, [form.date]);

  useEffect(() => {
    loadData();
    window.addEventListener('finance-data-changed', loadData);
    return () => window.removeEventListener('finance-data-changed', loadData);
  }, [loadData]);

  const categoryOptions = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const cat of categorySummary) {
      const key = cat.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(cat.name);
      }
    }
    for (const preset of presetCategories) {
      const key = preset.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(preset);
      }
    }
    if (form.category && !seen.has(form.category.toLowerCase())) {
      list.push(form.category);
    }
    return list;
  }, [categorySummary, presetCategories, form.category]);

  const liveLimitPreview = useMemo(() => {
    const match = categorySummary.find((c) => c.name.toLowerCase() === String(form.category).trim().toLowerCase());
    if (!match || !match.monthlyLimit || match.monthlyLimit <= 0) return null;

    let existingSpent = Number(match.spent || 0);
    if (editingId) {
      const prevExp = expenses.find((e) => e._id === editingId);
      if (prevExp && prevExp.category.trim().toLowerCase() === match.name.toLowerCase()) {
        existingSpent = Math.max(0, existingSpent - Number(prevExp.amount || 0));
      }
    }
    const newSpending = Number(form.amount) > 0 ? Number(form.amount) : 0;
    const totalSpending = existingSpent + newSpending;
    const monthlyLimit = Number(match.monthlyLimit);
    const percentage = (totalSpending / monthlyLimit) * 100;
    const exceededAmount = Math.max(0, totalSpending - monthlyLimit);

    let status = 'ok';
    if (totalSpending > monthlyLimit) status = 'exceeded';
    else if (totalSpending === monthlyLimit) status = 'reached';
    else if (percentage >= 80) status = 'warning';

    return {
      category: match.name,
      existingSpent,
      newSpending,
      totalSpending,
      monthlyLimit,
      exceededAmount,
      percentage,
      status,
    };
  }, [categorySummary, form.category, form.amount, editingId, expenses]);

  const performSave = async (payload) => {
    const wasEditing = Boolean(editingId);
    setBusy(true);
    setError('');
    setSuccess('');
    setLimitAlert('');
    try {
      const response = editingId
        ? await api.patch(`/expenses/${editingId}`, payload)
        : await api.post('/expenses', payload);

      const status = response.limitStatus;
      if (settings.limitWarnings !== false && status?.hasLimit) {
        if (status.status === 'exceeded') {
          setLimitAlert(`Limit exceeded for ${status.category}: spent ${formatMoney(status.totalSpending, settings.currency)} of ${formatMoney(status.monthlyLimit, settings.currency)} (exceeded by ${formatMoney(status.exceededAmount, settings.currency)}).`);
        } else if (status.status === 'reached') {
          setLimitAlert(`Monthly limit reached (100%) for ${status.category}: ${formatMoney(status.totalSpending, settings.currency)} / ${formatMoney(status.monthlyLimit, settings.currency)}.`);
        } else if (status.status === 'warning') {
          setLimitAlert(`Heads up: ${status.category} has reached ${status.percentage.toFixed(0)}% of its monthly limit (${formatMoney(status.totalSpending, settings.currency)} / ${formatMoney(status.monthlyLimit, settings.currency)}).`);
        }
      }

      setSuccess(editingId ? 'Expense updated successfully.' : 'Expense added successfully.');
      if (!wasEditing) requestIdRef.current = globalThis.crypto.randomUUID();
      setEditingId('');
      setForm(initialForm(categoryOptions[0] || 'Personal Expenses'));
      setExceedDialog(null);
      await loadData();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (requestError) {
      if (requestError.requiresConfirmation && requestError.limitStatus) {
        setExceedDialog({ payload, limitStatus: requestError.limitStatus });
        return;
      }
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    const payload = {
      ...form,
      amount: Number(form.amount),
      timezoneOffsetMinutes: new Date().getTimezoneOffset(),
      ...(!editingId ? { requestId: requestIdRef.current } : {}),
    };
    if (!payload.paymentMethod) delete payload.paymentMethod;

    setBusy(true);
    try {
      const { limitStatus } = await api.post('/expenses/check-limit', {
        date: payload.date,
        timezoneOffsetMinutes: payload.timezoneOffsetMinutes,
        category: payload.category,
        amount: payload.amount,
        ...(editingId ? { excludeExpenseId: editingId } : {}),
      });

      if (limitStatus?.hasLimit && limitStatus.status === 'exceeded') {
        setBusy(false);
        setExceedDialog({ payload, limitStatus });
        return;
      }
    } catch (checkError) {
      setBusy(false);
      setError(checkError.message);
      return;
    }

    await performSave(payload);
  };

  const startEditing = (expense) => {
    setEditingId(expense._id);
    setForm({
      date: new Date(expense.date).toISOString().slice(0, 10),
      category: expense.category,
      amount: String(expense.amount),
      paymentMethod: expense.paymentMethod || '',
      description: expense.description || '',
    });
    setError('');
    setSuccess('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.delete(`/expenses/${deleteTarget._id}`);
      setDeleteTarget(null);
      setSuccess('Expense deleted.');
      if (editingId === deleteTarget._id) {
        setEditingId('');
        setForm(initialForm(categoryOptions[0] || 'Personal Expenses'));
      }
      await loadData();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const cancelEdit = () => {
    setEditingId('');
    setForm(initialForm(categoryOptions[0] || 'Personal Expenses'));
    setError('');
  };

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="page-kicker">Smart spending capture</p>
          <h2>{editingId ? 'Edit expense' : 'Expense Management'}</h2>
          <p className="muted-copy">Log UPI &amp; Cash expenses with real-time monthly category limit checks.</p>
        </div>
        <div className="expense-total-pill">
          <span className="expense-pill-icon"><ArrowDownLeft size={17} /></span>
          <span>
            <small>Logged total</small>
            <strong>{formatMoney(expenses.reduce((sum, item) => sum + item.amount, 0), settings.currency)}</strong>
          </span>
        </div>
      </section>

      {limitAlert && (
        <div className="inline-alert warning" role="status">
          <span><AlertTriangle size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />{limitAlert}</span>
          <button className="button button-secondary button-small" onClick={() => setLimitAlert('')}>Dismiss</button>
        </div>
      )}

      <section className="surface-card">
        <div className="card-heading">
          <div>
            <span className="section-overline">EXPENSE DETAILS</span>
            <h3>{editingId ? 'Update transaction' : 'Add a new expense'}</h3>
          </div>
          {editingId ? (
            <button className="icon-button" onClick={cancelEdit} aria-label="Cancel editing"><X size={19} /></button>
          ) : (
            <Link className="text-link" to="/limits">Customize categories &amp; limits →</Link>
          )}
        </div>

        <form className="expense-form" onSubmit={submit}>
          <div className="input-group">
            <label className="field-label" htmlFor="expense-date">Expense date</label>
            <input id="expense-date" className="text-input" type="date" value={form.date} max={localDateString()} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
          </div>
          <div className="input-group">
            <label className="field-label" htmlFor="expense-category">Category</label>
            <select id="expense-category" className="text-input select-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required>
              {categoryOptions.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </div>
          <div className="input-group">
            <label className="field-label" htmlFor="expense-amount">Amount <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="expense-amount" type="number" min="0.01" step="0.01" max="1000000000" placeholder="0.00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
            </div>
          </div>
          <div className="input-group">
            <label className="field-label" htmlFor="expense-payment">Payment method</label>
            <select id="expense-payment" className="text-input select-input" value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })} required={!editingId || Boolean(form.paymentMethod)}>
              {!form.paymentMethod && editingId && <option value="">Unclassified (unchanged)</option>}
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
            </select>
          </div>
          <div className="input-group input-wide">
            <label className="field-label" htmlFor="expense-description">Description <span>(optional)</span></label>
            <input id="expense-description" className="text-input" maxLength="240" placeholder="Short note about this expense" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>

          {liveLimitPreview && (
            <div className="limit-preview-box input-wide">
              <div className="progress-item-head">
                <strong>{liveLimitPreview.category} monthly limit</strong>
                <span className={`status-badge ${liveLimitPreview.status}`}>
                  {liveLimitPreview.status === 'exceeded'
                    ? `Exceeds by ${formatMoney(liveLimitPreview.exceededAmount, settings.currency)}`
                    : liveLimitPreview.status === 'reached'
                      ? '100% Limit Reached'
                      : liveLimitPreview.status === 'warning'
                        ? `Warning: ${liveLimitPreview.percentage.toFixed(0)}% used`
                        : `${liveLimitPreview.percentage.toFixed(0)}% of limit`}
                </span>
              </div>
              <div className="progress-track">
                <div
                  className={`progress-fill ${liveLimitPreview.status === 'exceeded' ? 'danger' : (liveLimitPreview.status === 'warning' || liveLimitPreview.status === 'reached') ? 'warning' : ''}`}
                  style={{ width: `${Math.min(100, liveLimitPreview.percentage)}%` }}
                />
              </div>
              <div className="helper-text" style={{ margin: 0 }}>
                Existing: {formatMoney(liveLimitPreview.existingSpent, settings.currency)} · Projected total: {formatMoney(liveLimitPreview.totalSpending, settings.currency)} / {formatMoney(liveLimitPreview.monthlyLimit, settings.currency)}
              </div>
            </div>
          )}

          <div className="form-actions input-wide">
            {error && <span className="form-error" role="alert">{error}</span>}
            {success && <span className="form-success" role="status">{success}</span>}
            <button type="submit" className="button button-primary" disabled={busy}>
              {busy ? 'Checking…' : <>{editingId ? <Pencil size={16} /> : <Plus size={17} />}{editingId ? 'Save changes' : 'Add expense'}</>}
            </button>
          </div>
        </form>
      </section>

      <section className="surface-card">
        <div className="card-heading">
          <div><span className="section-overline">YOUR RECORDS</span><h3>Recent expenses</h3></div>
          <span className="count-pill">{expenses.length} {expenses.length === 1 ? 'transaction' : 'transactions'}</span>
        </div>
        {expenses.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Expense</th><th>Date</th><th>Payment</th><th className="amount-cell">Amount</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {expenses.map((expense) => (
                  <tr key={expense._id}>
                    <td data-label="Expense">
                      <div className="table-category">
                        <span className="table-category-icon">{expense.category.slice(0, 1)}</span>
                        <span><strong>{expense.category}</strong><small>{expense.description || 'Personal expense'}</small></span>
                      </div>
                    </td>
                    <td data-label="Date">{displayDate(expense.date)}</td>
                    <td data-label="Payment"><span className="payment-tag">{expense.paymentMethod || 'Unclassified'}</span></td>
                    <td className="amount-cell" data-label="Amount">{formatMoney(expense.amount, settings.currency)}</td>
                    <td data-label="Actions">
                      <div className="row-actions">
                        <button className="icon-button" aria-label={`Edit ${expense.category} expense`} onClick={() => startEditing(expense)}><Pencil size={16} /></button>
                        <button className="icon-button danger-icon" aria-label={`Delete ${expense.category} expense`} onClick={() => setDeleteTarget(expense)}><Trash2 size={16} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-soft-icon"><ReceiptText size={22} /></div>
            <strong>No expenses just yet</strong>
            <span>Add your first expense above. It’ll be saved securely to your account.</span>
          </div>
        )}
      </section>

      {exceedDialog && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="exceed-limit-title">
            <div className="modal-icon warning"><AlertTriangle size={22} /></div>
            <span className="eyebrow">MONTHLY BUDGET ALERT</span>
            <h2 id="exceed-limit-title">Monthly limit exceeded for {exceedDialog.limitStatus.category}</h2>
            <p>Adding this expense pushes your monthly spending above your configured budget limit. Review the details before confirming.</p>
            <div className="limit-breakdown-card">
              <div><span>Existing spending</span><strong>{formatMoney(exceedDialog.limitStatus.existingSpent, settings.currency)}</strong></div>
              <div><span>New spending</span><strong>{formatMoney(exceedDialog.limitStatus.newSpending, settings.currency)}</strong></div>
              <div><span>Total spending</span><strong>{formatMoney(exceedDialog.limitStatus.totalSpending, settings.currency)}</strong></div>
              <div><span>Monthly limit</span><strong>{formatMoney(exceedDialog.limitStatus.monthlyLimit, settings.currency)}</strong></div>
              <div className="exceed-row"><span>Exceeded amount</span><strong>{formatMoney(exceedDialog.limitStatus.exceededAmount, settings.currency)}</strong></div>
            </div>
            <div className="salary-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setExceedDialog(null)} disabled={busy}>
                Cancel (Do not save)
              </button>
              <button type="button" className="button button-primary" onClick={() => performSave({ ...exceedDialog.payload, allowLimitExceeded: true })} disabled={busy}>
                {busy ? 'Saving…' : 'Confirm & Save Expense'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="delete-exp-title">
            <div className="modal-icon danger"><Trash2 size={20} /></div>
            <h2 id="delete-exp-title">Delete this expense?</h2>
            <p>Remove {deleteTarget.category} ({formatMoney(deleteTarget.amount, settings.currency)}) from {displayDate(deleteTarget.date)}?</p>
            <div className="salary-modal-actions">
              <button className="button button-secondary" onClick={() => setDeleteTarget(null)} disabled={busy}>Cancel</button>
              <button className="button button-danger" onClick={confirmDelete} disabled={busy}>{busy ? 'Deleting…' : 'Delete expense'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
