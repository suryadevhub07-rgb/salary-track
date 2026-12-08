import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Eye,
  Pencil,
  PiggyBank,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, displayDate, formatMoney, localDateString } from '../services/api';

export default function TransactionsPage() {
  const { settings } = useAuth();
  const [expenses, setExpenses] = useState([]);
  const [incomes, setIncomes] = useState([]);
  const [savingsTxs, setSavingsTxs] = useState([]);
  const [categories, setCategories] = useState([]);

  const [typeFilter, setTypeFilter] = useState('all'); // all | expense | income | savings
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [detailTx, setDetailTx] = useState(null);
  const [editingTx, setEditingTx] = useState(null);
  const [limitConfirm, setLimitConfirm] = useState(null);
  const [deleteTx, setDeleteTx] = useState(null);
  const [message, setMessage] = useState({ text: '', error: false });
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [expRes, incRes, savRes, catRes] = await Promise.all([
        api.get('/expenses'),
        api.get('/additional-income'),
        api.get('/savings'),
        api.get('/categories'),
      ]);
      setExpenses(expRes.expenses || []);
      setIncomes(incRes.incomes || []);
      setSavingsTxs(savRes.transactions || []);
      setCategories(catRes.categories || []);
    } catch (error) {
      setMessage({ text: error.message, error: true });
    }
  }, []);

  useEffect(() => {
    loadAll();
    window.addEventListener('finance-data-changed', loadAll);
    return () => window.removeEventListener('finance-data-changed', loadAll);
  }, [loadAll]);

  const allCategoryNames = useMemo(() => {
    const names = new Set(categories.map((c) => c.name));
    expenses.forEach((e) => names.add(e.category));
    savingsTxs.forEach((tx) => names.add(tx.goalName));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [categories, expenses, savingsTxs]);

  const combined = useMemo(() => {
    const list = [
      ...expenses.map((e) => ({
        id: e._id,
        kind: 'expense',
        label: 'Expense',
        title: e.category,
        subtitle: e.description || 'Personal expense',
        category: e.category,
        amount: e.amount,
        paymentMethod: e.paymentMethod || 'Unclassified',
        date: e.date,
        createdAt: e.createdAt,
        raw: e,
      })),
      ...incomes.map((i) => ({
        id: i._id,
        kind: 'income',
        label: 'Additional Income',
        title: 'Additional Income',
        subtitle: `${i.paymentMethod} inflow`,
        category: 'Additional Income',
        amount: i.amount,
        paymentMethod: i.paymentMethod,
        date: i.date,
        createdAt: i.createdAt,
        raw: i,
      })),
      ...savingsTxs.map((s) => ({
        id: s._id,
        kind: 'savings',
        label: s.type === 'deposit' ? 'Savings Deposit' : 'Savings Withdrawal',
        title: s.goalName,
        subtitle: s.note || (s.type === 'deposit' ? 'Moved to savings goal' : 'Returned from savings goal'),
        category: s.goalName,
        amount: s.amount,
        paymentMethod: s.paymentMethod,
        date: s.date,
        createdAt: s.createdAt,
        raw: s,
      })),
    ];

    return list
      .filter((tx) => {
        if (typeFilter !== 'all' && tx.kind !== typeFilter) return false;
        if (methodFilter && tx.paymentMethod !== methodFilter) return false;
        if (categoryFilter && tx.category.toLowerCase() !== categoryFilter.toLowerCase()) return false;
        const isoDate = new Date(tx.date).toISOString().slice(0, 10);
        if (startDate && isoDate < startDate) return false;
        if (endDate && isoDate > endDate) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const match = [tx.title, tx.subtitle, tx.paymentMethod, tx.label].some((v) => String(v).toLowerCase().includes(q));
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.date) - new Date(a.date) || new Date(b.createdAt) - new Date(a.createdAt));
  }, [expenses, incomes, savingsTxs, typeFilter, methodFilter, categoryFilter, startDate, endDate, search]);

  const filteredStats = useMemo(() => {
    let totalExpenses = 0;
    let totalIncome = 0;
    let netSavings = 0;
    for (const tx of combined) {
      if (tx.kind === 'expense') totalExpenses += tx.amount;
      else if (tx.kind === 'income') totalIncome += tx.amount;
      else if (tx.kind === 'savings') netSavings += tx.raw.type === 'deposit' ? tx.amount : -tx.amount;
    }
    return { totalExpenses, totalIncome, netSavings };
  }, [combined]);

  const openEdit = (tx) => {
    setMessage({ text: '', error: false });
    if (tx.kind === 'expense') {
      setEditingTx({
        id: tx.id,
        kind: 'expense',
        date: new Date(tx.date).toISOString().slice(0, 10),
        category: tx.raw.category,
        amount: String(tx.raw.amount),
        paymentMethod: tx.raw.paymentMethod || '',
        description: tx.raw.description || '',
      });
    } else if (tx.kind === 'income') {
      setEditingTx({
        id: tx.id,
        kind: 'income',
        date: new Date(tx.date).toISOString().slice(0, 10),
        amount: String(tx.raw.amount),
        paymentMethod: tx.raw.paymentMethod,
      });
    } else if (tx.kind === 'savings') {
      setEditingTx({
        id: tx.id,
        kind: 'savings',
        date: new Date(tx.date).toISOString().slice(0, 10),
        type: tx.raw.type,
        amount: String(tx.raw.amount),
        paymentMethod: tx.raw.paymentMethod,
        note: tx.raw.note || '',
      });
    }
  };

  const persistEdit = async (allowLimitExceeded = false) => {
    if (!editingTx) return;
    setBusy(true);
    setMessage({ text: '', error: false });
    try {
      let result;
      if (editingTx.kind === 'expense') {
        result = await api.patch(`/expenses/${editingTx.id}`, {
          date: editingTx.date,
          category: editingTx.category,
          amount: Number(editingTx.amount),
          description: editingTx.description,
          timezoneOffsetMinutes: new Date().getTimezoneOffset(),
          ...(editingTx.paymentMethod ? { paymentMethod: editingTx.paymentMethod } : {}),
          ...(allowLimitExceeded ? { allowLimitExceeded: true } : {}),
        });
      } else if (editingTx.kind === 'income') {
        result = await api.patch(`/additional-income/${editingTx.id}`, {
          date: editingTx.date,
          amount: Number(editingTx.amount),
          paymentMethod: editingTx.paymentMethod,
          timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        });
      } else if (editingTx.kind === 'savings') {
        result = await api.patch(`/savings/transactions/${editingTx.id}`, {
          date: editingTx.date,
          type: editingTx.type,
          amount: Number(editingTx.amount),
          paymentMethod: editingTx.paymentMethod,
          note: editingTx.note,
          timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        });
      }
      setEditingTx(null);
      setLimitConfirm(null);
      const status = result?.limitStatus;
      const limitMessage = status?.status === 'reached'
        ? ` Monthly limit reached for ${status.category}.`
        : status?.status === 'warning'
          ? ` ${status.category} is at ${status.percentage.toFixed(0)}% of its monthly limit.`
          : status?.status === 'exceeded'
            ? ` ${status.category} exceeds its monthly limit by ${formatMoney(status.exceededAmount, settings.currency)}.`
            : '';
      setMessage({ text: `Transaction updated and balances recalculated.${limitMessage}`, error: false });
      await loadAll();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      if (error.requiresConfirmation && error.limitStatus) {
        setLimitConfirm(error.limitStatus);
      } else {
        setMessage({ text: error.message, error: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = (event) => {
    event.preventDefault();
    void persistEdit();
  };

  const confirmDelete = async () => {
    if (!deleteTx) return;
    setBusy(true);
    setMessage({ text: '', error: false });
    try {
      if (deleteTx.kind === 'expense') {
        await api.delete(`/expenses/${deleteTx.id}`);
      } else if (deleteTx.kind === 'income') {
        await api.delete(`/additional-income/${deleteTx.id}`);
      } else if (deleteTx.kind === 'savings') {
        await api.delete(`/savings/transactions/${deleteTx.id}`);
      }
      setDeleteTx(null);
      setMessage({ text: 'Transaction deleted and balances updated.', error: false });
      await loadAll();
      window.dispatchEvent(new Event('finance-data-changed'));
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const resetFilters = () => {
    setTypeFilter('all');
    setSearch('');
    setCategoryFilter('');
    setMethodFilter('');
    setStartDate('');
    setEndDate('');
  };

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="page-kicker">Complete financial ledger</p>
          <h2>Transaction History</h2>
          <p className="muted-copy">Search, filter, inspect, edit, or remove transactions across expenses, extra income, and savings.</p>
        </div>
        <div className="tab-pills" role="tablist" aria-label="Transaction type filter">
          {[
            ['all', 'All'],
            ['expense', 'Expenses'],
            ['income', 'Income'],
            ['savings', 'Savings'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={typeFilter === key}
              className={`tab-pill ${typeFilter === key ? 'active' : ''}`}
              onClick={() => setTypeFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="summary-grid">
        <article className="summary-card">
          <div className="summary-top"><div className="summary-icon danger"><ArrowUpRight size={18} /></div><span className="summary-label">Filtered Expenses</span></div>
          <strong className="summary-value">{formatMoney(filteredStats.totalExpenses, settings.currency)}</strong>
        </article>
        <article className="summary-card">
          <div className="summary-top"><div className="summary-icon"><ArrowDownLeft size={18} /></div><span className="summary-label">Filtered Extra Income</span></div>
          <strong className="summary-value">{formatMoney(filteredStats.totalIncome, settings.currency)}</strong>
        </article>
        <article className="summary-card">
          <div className="summary-top"><div className="summary-icon info"><PiggyBank size={18} /></div><span className="summary-label">Filtered Net Savings Transfers</span></div>
          <strong className="summary-value">{formatMoney(filteredStats.netSavings, settings.currency)}</strong>
        </article>
      </section>

      <section className="surface-card">
        <div className="card-heading">
          <div><span className="section-overline">SEARCH &amp; FILTERS</span><h3>Refine transactions</h3></div>
          <button type="button" className="button button-secondary button-small" onClick={resetFilters}>Reset filters</button>
        </div>
        <div className="filter-toolbar">
          <div className="currency-input">
            <Search size={15} style={{ marginRight: 8, color: 'var(--text-muted)' }} />
            <input type="search" placeholder="Search category, note, goal…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search transactions" />
          </div>
          <select className="text-input select-input" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Filter by category">
            <option value="">All categories</option>
            {allCategoryNames.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
          </select>
          <select className="text-input select-input" value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)} aria-label="Filter by payment method">
            <option value="">All methods (UPI &amp; Cash)</option>
            <option value="UPI">UPI</option>
            <option value="Cash">Cash</option>
          </select>
          <input className="text-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="Start date" title="Start date" />
          <input className="text-input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-label="End date" title="End date" />
        </div>
        {message.text && <p className={message.error ? 'form-error' : 'form-success'} style={{ marginTop: 10 }}>{message.text}</p>}
      </section>

      <section className="surface-card">
        <div className="card-heading">
          <div><span className="section-overline">MATCHING RECORDS</span><h3>All transactions</h3></div>
          <span className="count-pill">{combined.length} {combined.length === 1 ? 'item' : 'items'}</span>
        </div>

        {combined.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Transaction</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th>Method</th>
                  <th className="amount-cell">Amount</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {combined.map((tx) => {
                  const sign = tx.kind === 'income' || (tx.kind === 'savings' && tx.raw.type === 'withdraw') ? '+' : '-';
                  return (
                    <tr key={`${tx.kind}-${tx.id}`}>
                      <td data-label="Transaction">
                        <div className="table-category">
                          <span className="table-category-icon">
                            {tx.kind === 'income' ? '+' : tx.kind === 'savings' ? <PiggyBank size={14} /> : tx.title.slice(0, 1)}
                          </span>
                          <span><strong>{tx.title}</strong><small>{tx.subtitle}</small></span>
                        </div>
                      </td>
                      <td data-label="Type">
                        <span className={`status-badge ${tx.kind === 'income' ? 'ok' : tx.kind === 'savings' ? 'info' : 'neutral'}`}>
                          {tx.label}
                        </span>
                      </td>
                      <td data-label="Date">{displayDate(tx.date)}</td>
                      <td data-label="Method"><span className="payment-tag">{tx.paymentMethod}</span></td>
                      <td className="amount-cell" data-label="Amount">{sign}{formatMoney(tx.amount, settings.currency)}</td>
                      <td data-label="Actions">
                        <div className="row-actions">
                          <button className="icon-button" aria-label="View transaction details" onClick={() => setDetailTx(tx)}><Eye size={16} /></button>
                          {(tx.kind === 'expense' || tx.kind === 'income' || tx.kind === 'savings') && (
                            <>
                              <button className="icon-button" aria-label="Edit transaction" onClick={() => openEdit(tx)}><Pencil size={16} /></button>
                              <button className="icon-button danger-icon" aria-label="Delete transaction" onClick={() => setDeleteTx(tx)}><Trash2 size={16} /></button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-soft-icon"><ArrowLeftRight size={20} /></div>
            <strong>No matching transactions</strong>
            <span>Try clearing a filter or logging new expenses, income, or savings transfers.</span>
          </div>
        )}
      </section>

      {detailTx && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setDetailTx(null); }}>
          <div className="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="tx-detail-title">
            <button type="button" className="icon-button modal-close" onClick={() => setDetailTx(null)} aria-label="Close"><X size={18} /></button>
            <span className="eyebrow">{detailTx.label}</span>
            <h2 id="tx-detail-title">{detailTx.title}</h2>
            <div className="limit-breakdown-card">
              <div><span>Amount</span><strong>{formatMoney(detailTx.amount, settings.currency)}</strong></div>
              <div><span>Date</span><strong>{displayDate(detailTx.date)}</strong></div>
              <div><span>Payment Method</span><strong>{detailTx.paymentMethod}</strong></div>
              <div><span>Description / Note</span><strong>{detailTx.subtitle}</strong></div>
            </div>
            <div className="salary-modal-actions">
              <button type="button" className="button button-primary" onClick={() => setDetailTx(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {editingTx && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal-card" onSubmit={saveEdit} role="dialog" aria-modal="true" aria-labelledby="tx-edit-title">
            <button type="button" className="icon-button modal-close" onClick={() => setEditingTx(null)} aria-label="Close"><X size={18} /></button>
            <div className="modal-icon"><Pencil size={19} /></div>
            <h2 id="tx-edit-title">
              Edit {editingTx.kind === 'expense' ? 'expense' : editingTx.kind === 'savings' ? 'savings transfer' : 'additional income'}
            </h2>
            <label className="field-label" htmlFor="edit-tx-date">Date</label>
            <input id="edit-tx-date" className="text-input" type="date" max={localDateString()} value={editingTx.date} onChange={(e) => setEditingTx({ ...editingTx, date: e.target.value })} required />
            {editingTx.kind === 'expense' && (
              <>
                <label className="field-label" htmlFor="edit-tx-cat" style={{ marginTop: 10 }}>Category</label>
                <select id="edit-tx-cat" className="text-input select-input" value={editingTx.category} onChange={(e) => setEditingTx({ ...editingTx, category: e.target.value })}>
                  {allCategoryNames.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                </select>
              </>
            )}
            {editingTx.kind === 'savings' && (
              <>
                <label className="field-label" htmlFor="edit-tx-type" style={{ marginTop: 10 }}>Transfer Type</label>
                <select id="edit-tx-type" className="text-input select-input" value={editingTx.type} onChange={(e) => setEditingTx({ ...editingTx, type: e.target.value })}>
                  <option value="deposit">Savings deposit</option>
                  <option value="withdraw">Savings withdrawal</option>
                </select>
              </>
            )}
            <label className="field-label" htmlFor="edit-tx-method" style={{ marginTop: 10 }}>Payment Method</label>
            <select id="edit-tx-method" className="text-input select-input" value={editingTx.paymentMethod} onChange={(e) => setEditingTx({ ...editingTx, paymentMethod: e.target.value })}>
              {!editingTx.paymentMethod && editingTx.kind === 'expense' && <option value="">Unclassified (unchanged)</option>}
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
            </select>
            <label className="field-label" htmlFor="edit-tx-amt" style={{ marginTop: 10 }}>Amount <span>({settings.currency})</span></label>
            <div className="currency-input">
              <span>{currencySymbol(settings.currency)}</span>
              <input id="edit-tx-amt" type="number" min="0.01" max="1000000000" step="0.01" value={editingTx.amount} onChange={(e) => setEditingTx({ ...editingTx, amount: e.target.value })} required />
            </div>
            {editingTx.kind === 'expense' && (
              <>
                <label className="field-label" htmlFor="edit-tx-desc" style={{ marginTop: 10 }}>Description</label>
                <input id="edit-tx-desc" className="text-input" maxLength="240" value={editingTx.description} onChange={(e) => setEditingTx({ ...editingTx, description: e.target.value })} />
              </>
            )}
            {editingTx.kind === 'savings' && (
              <>
                <label className="field-label" htmlFor="edit-tx-note" style={{ marginTop: 10 }}>Note</label>
                <input id="edit-tx-note" className="text-input" maxLength="200" value={editingTx.note} onChange={(e) => setEditingTx({ ...editingTx, note: e.target.value })} />
              </>
            )}
            <div className="salary-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setEditingTx(null)} disabled={busy}>Cancel</button>
              <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
            </div>
          </form>
        </div>
      )}

      {limitConfirm && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="tx-limit-confirm-title">
            <div className="modal-icon warning"><ArrowUpRight size={20} /></div>
            <h2 id="tx-limit-confirm-title">Monthly limit exceeded for {limitConfirm.category}</h2>
            <p>
              This change would bring spending to {formatMoney(limitConfirm.totalSpending, settings.currency)} of
              {' '}{formatMoney(limitConfirm.monthlyLimit, settings.currency)}, exceeding the limit by
              {' '}{formatMoney(limitConfirm.exceededAmount, settings.currency)}.
            </p>
            <div className="salary-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setLimitConfirm(null)} disabled={busy}>Cancel (keep unchanged)</button>
              <button type="button" className="button button-primary" onClick={() => persistEdit(true)} disabled={busy}>
                {busy ? 'Saving…' : 'Confirm & Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTx && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card compact-modal" role="dialog" aria-modal="true" aria-labelledby="tx-del-title">
            <div className="modal-icon danger"><Trash2 size={20} /></div>
            <h2 id="tx-del-title">Delete {deleteTx.label.toLowerCase()}?</h2>
            <p>
              Delete "{deleteTx.title}" ({formatMoney(deleteTx.amount, settings.currency)}) from {displayDate(deleteTx.date)}?
              {deleteTx.kind === 'savings' ? ' The related goal balance and UPI/Cash balance will be recalculated.' : ' Balances will recalculate automatically.'}
            </p>
            <div className="salary-modal-actions">
              <button className="button button-secondary" onClick={() => setDeleteTx(null)} disabled={busy}>Cancel</button>
              <button className="button button-danger" onClick={confirmDelete} disabled={busy}>{busy ? 'Deleting…' : 'Delete Transaction'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
