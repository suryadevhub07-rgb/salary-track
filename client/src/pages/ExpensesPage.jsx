import { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, Pencil, Plus, ReceiptText, Trash2, X } from 'lucide-react';
import { api, currencySymbol, displayDate, formatMoney, localDateString } from '../services/api';
import { useAuth } from '../context/useAuth';

const categories = [
  'Food & Dining', 'Groceries', 'Snacks & Beverages', 'Transportation', 'Fuel', 'Bus & Train',
  'Shopping', 'Clothing', 'Rent', 'Electricity', 'Water Bill', 'Internet & Mobile Recharge',
  'Education', 'Books & Stationery', 'Health & Medical', 'Insurance', 'Entertainment',
  'Subscriptions', 'Travel', 'Personal Care', 'Home & Household', 'Family Expenses',
  'Gifts & Donations', 'EMI & Loan Payments', 'Savings & Investments', 'Other',
];
const legacyCategories = ['Food', 'Bills', 'Health'];
const initialForm = () => ({ date: localDateString(), category: 'Food & Dining', amount: '', paymentMethod: 'UPI', description: '' });

export default function ExpensesPage() {
  const { settings } = useAuth();
  const [form, setForm] = useState(initialForm);
  const [expenses, setExpenses] = useState([]);
  const [editingId, setEditingId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const loadExpenses = useCallback(async () => {
    try {
      const result = await api.get('/expenses');
      setExpenses(result.expenses);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.get('/expenses')
      .then((result) => {
        if (active) setExpenses(result.expenses);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => { active = false; };
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const payload = { ...form, amount: Number(form.amount), timezoneOffsetMinutes: new Date().getTimezoneOffset() };
      if (!payload.paymentMethod) delete payload.paymentMethod;
      if (editingId) await api.patch(`/expenses/${editingId}`, payload);
      else await api.post('/expenses', payload);
      setSuccess(editingId ? 'Expense updated successfully.' : 'Expense added successfully.');
      setEditingId('');
      setForm(initialForm());
      await loadExpenses();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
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

  const removeExpense = async (expense) => {
    if (!window.confirm(`Delete this ${expense.category.toLowerCase()} expense of ${formatMoney(expense.amount, settings.currency)}?`)) return;
    setError('');
    setSuccess('');
    try {
      await api.delete(`/expenses/${expense._id}`);
      setSuccess('Expense deleted.');
      if (editingId === expense._id) {
        setEditingId('');
        setForm(initialForm());
      }
      await loadExpenses();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const cancelEdit = () => { setEditingId(''); setForm(initialForm()); setError(''); };

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div><p className="page-kicker">Every little thing adds up</p><h2>{editingId ? 'Edit an expense' : 'Add an expense'}</h2><p className="muted-copy">Keep a kind, honest record of where your money goes.</p></div>
        <div className="expense-total-pill"><span className="expense-pill-icon"><ArrowDownLeft size={17} /></span><span><small>Recent total</small><strong>{formatMoney(expenses.reduce((sum, item) => sum + item.amount, 0), settings.currency)}</strong></span></div>
      </section>

      <section className="surface-card expense-form-card">
        <div className="card-heading"><div><span className="section-overline">EXPENSE DETAILS</span><h3>{editingId ? 'Make an update' : 'What did you spend on?'}</h3></div>{editingId && <button className="icon-button" onClick={cancelEdit} aria-label="Cancel editing"><X size={19} /></button>}</div>
        <form className="expense-form" onSubmit={submit}>
          <div className="input-group"><label className="field-label" htmlFor="expense-date">Expense date</label><input id="expense-date" className="text-input" type="date" value={form.date} max={localDateString()} onChange={(e) => setForm({ ...form, date: e.target.value })} required /></div>
          <div className="input-group"><label className="field-label" htmlFor="expense-category">Category</label><select id="expense-category" className="text-input select-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required>{[...categories, ...(legacyCategories.includes(form.category) ? [form.category] : [])].map((category) => <option key={category}>{category}</option>)}</select></div>
          <div className="input-group"><label className="field-label" htmlFor="expense-amount">Amount <span>({settings.currency})</span></label><div className="currency-input form-currency"><span>{currencySymbol(settings.currency)}</span><input id="expense-amount" type="number" min="0.01" step="0.01" max="1000000000" placeholder="0.00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required /></div></div>
          <div className="input-group"><label className="field-label" htmlFor="expense-payment">Payment method</label><select id="expense-payment" className="text-input select-input" value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })} required={!editingId || Boolean(form.paymentMethod)}>{!form.paymentMethod && editingId && <option value="">Unclassified (unchanged)</option>}<option>UPI</option><option>Cash</option></select></div>
          <div className="input-group input-wide"><label className="field-label" htmlFor="expense-description">Description <span>(optional)</span></label><input id="expense-description" className="text-input" maxLength="240" placeholder="A short note to help you remember" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="form-actions input-wide">
            {error && <span className="form-error" role="alert">{error}</span>}
            {success && <span className="form-success" role="status">{success}</span>}
            <button type="submit" className="button button-primary">{busy ? 'Saving…' : <>{editingId ? <Pencil size={17} /> : <Plus size={18} />}{editingId ? 'Save changes' : 'Add expense'}</>}</button>
          </div>
        </form>
      </section>

      <section className="surface-card recent-card">
        <div className="card-heading"><div><span className="section-overline">YOUR RECORDS</span><h3>Recent expenses</h3></div><span className="count-pill">{expenses.length} {expenses.length === 1 ? 'transaction' : 'transactions'}</span></div>
        {expenses.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Expense</th><th>Date</th><th>Payment</th><th className="amount-cell">Amount</th><th aria-label="Actions" /></tr></thead><tbody>{expenses.map((expense) => <tr key={expense._id}><td><div className="table-category"><span className="table-category-icon">{expense.category.slice(0, 1)}</span><span><strong>{expense.category}</strong><small>{expense.description || 'Personal expense'}</small></span></div></td><td>{displayDate(expense.date)}</td><td><span className="payment-tag">{expense.paymentMethod || 'Unclassified'}</span></td><td className="amount-cell">{formatMoney(expense.amount, settings.currency)}</td><td><div className="row-actions"><button className="icon-button" aria-label={`Edit ${expense.category} expense`} onClick={() => startEditing(expense)}><Pencil size={16} /></button><button className="icon-button danger-icon" aria-label={`Delete ${expense.category} expense`} onClick={() => removeExpense(expense)}><Trash2 size={16} /></button></div></td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-soft-icon"><ReceiptText size={22} /></div><strong>No expenses just yet</strong><span>Add your first expense above. It’ll be saved securely to your account.</span></div>}
      </section>
    </div>
  );
}
