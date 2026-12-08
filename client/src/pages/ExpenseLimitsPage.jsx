import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Gauge, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, formatMoney } from '../services/api';

const now = new Date();

export default function ExpenseLimitsPage() {
  const { settings } = useAuth();
  const [month, setMonth] = useState(now.getUTCMonth() + 1);
  const [year, setYear] = useState(now.getUTCFullYear());
  const [categories, setCategories] = useState([]);
  const [extraSpent, setExtraSpent] = useState([]);
  const [newName, setNewName] = useState('');
  const [newLimit, setNewLimit] = useState('');
  const [editingCat, setEditingCat] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [message, setMessage] = useState({ text: '', error: false });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.get(`/categories?month=${month}&year=${year}`);
      setCategories(result.categories || []);
      setExtraSpent(result.extraSpentCategories || []);
    } catch (error) {
      setMessage({ text: error.message, error: true });
    }
  }, [month, year]);

  useEffect(() => {
    load();
    window.addEventListener('finance-data-changed', load);
    return () => window.removeEventListener('finance-data-changed', load);
  }, [load]);

  const createCategory = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage({ text: '', error: false });
    try {
      await api.post('/categories', {
        name: newName.trim(),
        monthlyLimit: newLimit === '' ? 0 : Number(newLimit),
      });
      setNewName('');
      setNewLimit('');
      setMessage({ text: 'Category created successfully.', error: false });
      await load();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editingCat) return;
    setBusy(true);
    setMessage({ text: '', error: false });
    try {
      await api.patch(`/categories/${editingCat._id}`, {
        name: editingCat.name.trim(),
        monthlyLimit: editingCat.monthlyLimit === '' ? 0 : Number(editingCat.monthlyLimit),
      });
      setEditingCat(null);
      setMessage({ text: 'Category limit updated.', error: false });
      await load();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.delete(`/categories/${deleteTarget._id}`);
      setDeleteTarget(null);
      setMessage({ text: 'Category deleted (existing expense history preserved).', error: false });
      await load();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const shiftMonth = (delta) => {
    const next = new Date(Date.UTC(year, month - 1 + delta, 1));
    setYear(next.getUTCFullYear());
    setMonth(next.getUTCMonth() + 1);
  };

  const periodLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const statusText = (cat) => {
    if (!cat.monthlyLimit) return 'No limit set';
    if (cat.status === 'exceeded') return `Exceeded by ${formatMoney(cat.exceededAmount, settings.currency)}`;
    if (cat.status === 'reached') return '100% Limit Reached';
    if (cat.status === 'warning') return `${cat.percentage.toFixed(0)}% Warning`;
    return `${cat.percentage.toFixed(0)}% Used`;
  };

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="page-kicker">Monthly budget guardrails</p>
          <h2>Expense Limits &amp; Categories</h2>
          <p className="muted-copy">Create unlimited categories and track monthly spending limits. Resets automatically on the 1st of each month while keeping history.</p>
        </div>
        <div className="report-filters">
          <button className="icon-button" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={18} /></button>
          <span className="period-pill">{periodLabel}</span>
          <button className="icon-button" aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={18} /></button>
        </div>
      </section>

      <section className="surface-card">
        <div className="card-heading">
          <div><span className="section-overline">CREATE CATEGORY</span><h3>Add custom expense category</h3></div>
        </div>
        <form className="expense-form" onSubmit={createCategory}>
          <div className="input-group">
            <label className="field-label" htmlFor="cat-name">Category Name</label>
            <input id="cat-name" className="text-input" maxLength="60" placeholder="e.g. Subscriptions, Gym, Groceries" value={newName} onChange={(e) => setNewName(e.target.value)} required />
          </div>
          <div className="input-group">
            <label className="field-label" htmlFor="cat-limit">Monthly Limit <span>({settings.currency}, 0 = unlimited)</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="cat-limit" type="number" min="0" max="1000000000" step="0.01" placeholder="0" value={newLimit} onChange={(e) => setNewLimit(e.target.value)} />
            </div>
          </div>
          <div className="form-actions input-wide">
            {message.text && <span className={message.error ? 'form-error' : 'form-success'}>{message.text}</span>}
            <button type="submit" className="button button-primary" disabled={busy}>
              <Plus size={16} />{busy ? 'Adding…' : 'Create Category'}
            </button>
          </div>
        </form>
      </section>

      <section className="cards-grid-2">
        {categories.map((cat) => {
          const fillClass = cat.status === 'exceeded' ? 'danger' : (cat.status === 'warning' || cat.status === 'reached') ? 'warning' : '';
          const badgeClass = cat.monthlyLimit ? cat.status : 'neutral';
          return (
            <article key={cat._id} className="surface-card" style={{ display: 'grid', gap: 12 }}>
              <div className="card-heading">
                <div>
                  <span className="section-overline">{cat.isDefault ? 'DEFAULT CATEGORY' : 'CUSTOM CATEGORY'}</span>
                  <h3>{cat.name}</h3>
                </div>
                <div className="row-actions">
                  <button className="icon-button" aria-label={`Edit ${cat.name}`} onClick={() => setEditingCat({ ...cat, monthlyLimit: String(cat.monthlyLimit) })}><Pencil size={16} /></button>
                  <button className="icon-button danger-icon" aria-label={`Delete ${cat.name}`} onClick={() => setDeleteTarget(cat)}><Trash2 size={16} /></button>
                </div>
              </div>

              <div className="progress-item-head">
                <span>Spent: <strong>{formatMoney(cat.spent, settings.currency)}</strong></span>
                <span className={`status-badge ${badgeClass}`}>{statusText(cat)}</span>
              </div>

              {cat.monthlyLimit > 0 && (
                <div className="progress-track">
                  <div className={`progress-fill ${fillClass}`} style={{ width: `${Math.min(100, cat.percentage)}%` }} />
                </div>
              )}

              <div className="helper-text" style={{ margin: 0, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <span>Limit: {cat.monthlyLimit > 0 ? formatMoney(cat.monthlyLimit, settings.currency) : 'Unlimited'}</span>
                <span>UPI: {formatMoney(cat.upiSpent, settings.currency)} · Cash: {formatMoney(cat.cashSpent, settings.currency)}</span>
              </div>
            </article>
          );
        })}
      </section>

      {extraSpent.length > 0 && (
        <section className="surface-card">
          <div className="card-heading">
            <div><span className="section-overline">HISTORICAL / PRESET SPENDING</span><h3>Other categories with spending in {periodLabel}</h3></div>
          </div>
          <div className="progress-list">
            {extraSpent.map((item) => (
              <div key={item.name} className="progress-item-head">
                <strong>{item.name}</strong>
                <span>{formatMoney(item.spent, settings.currency)} ({item.count} {item.count === 1 ? 'expense' : 'expenses'})</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {editingCat && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal-card" onSubmit={saveEdit} role="dialog" aria-modal="true" aria-labelledby="edit-cat-title">
            <button type="button" className="icon-button modal-close" onClick={() => setEditingCat(null)} aria-label="Close"><X size={18} /></button>
            <div className="modal-icon"><Gauge size={20} /></div>
            <h2 id="edit-cat-title">Edit category &amp; limit</h2>
            <p>Changes to monthly limits apply immediately while keeping all past expenses intact.</p>
            <label className="field-label" htmlFor="edit-cat-name">Category Name</label>
            <input id="edit-cat-name" className="text-input" maxLength="60" value={editingCat.name} onChange={(e) => setEditingCat({ ...editingCat, name: e.target.value })} required />
            <label className="field-label" htmlFor="edit-cat-limit" style={{ marginTop: 10 }}>Monthly Spending Limit <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="edit-cat-limit" type="number" min="0" max="1000000000" step="0.01" value={editingCat.monthlyLimit} onChange={(e) => setEditingCat({ ...editingCat, monthlyLimit: e.target.value })} required />
            </div>
            <div className="salary-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setEditingCat(null)} disabled={busy}>Cancel</button>
              <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Limit'}</button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="delete-cat-title">
            <div className="modal-icon danger"><Trash2 size={20} /></div>
            <h2 id="delete-cat-title">Delete category "{deleteTarget.name}"?</h2>
            <p>This removes the category limit setting. Existing expense records in your history will not be deleted.</p>
            <div className="salary-modal-actions">
              <button className="button button-secondary" onClick={() => setDeleteTarget(null)} disabled={busy}>Cancel</button>
              <button className="button button-danger" onClick={confirmDelete} disabled={busy}>{busy ? 'Deleting…' : 'Delete Category'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
