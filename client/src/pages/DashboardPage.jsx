import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, CircleDollarSign, Wallet } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { api, displayDate, formatMoney } from '../services/api';

export default function DashboardPage() {
  const { user, settings } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.get(`/dashboard?period=${encodeURIComponent(user.salaryPeriod)}`)
      .then((result) => {
        setData(result);
        setError('');
      })
      .catch((requestError) => setError(requestError.message));
  }, [user.salaryPeriod]);

  useEffect(() => {
    load();
    window.addEventListener('finance-data-changed', load);
    return () => window.removeEventListener('finance-data-changed', load);
  }, [load]);

  if (!data && !error) return <div className="loading-card">Gathering your finances…</div>;

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div><p className="page-kicker">A fresh look at your finances</p><h2>Good to see you, {data?.username || user.username} <span className="wave">✦</span></h2><p className="muted-copy">Here’s how your money is doing this {user.salaryPeriod.toLowerCase()} period.</p></div>
        <div className="period-pill"><CalendarDays size={16} /><span>{data ? `${displayDate(data.startDate)} – ${displayDate(data.endDate)}` : user.salaryPeriod}</span></div>
      </section>
      {error && <div className="inline-alert" role="alert">{error}<button className="button button-secondary button-small" onClick={load}>Try again</button></div>}
      {data && (
        <section className="summary-grid" aria-label="Financial summary">
          <article className="summary-card salary-summary"><div className="summary-top"><div className="summary-icon"><Wallet size={19} /></div><span className="summary-label">{user.salaryPeriod} Salary</span></div><strong className="summary-value">{formatMoney(data.salary, settings.currency)}</strong><div className="summary-breakdown"><span>UPI: {formatMoney(data.salaryBreakdown.upi, settings.currency)}</span><span>Cash: {formatMoney(data.salaryBreakdown.cash, settings.currency)}</span>{data.salaryBreakdown.unallocated > 0 && <span>Legacy unallocated: {formatMoney(data.salaryBreakdown.unallocated, settings.currency)}</span>}</div></article>
          <article className="summary-card expense-summary"><div className="summary-top"><div className="summary-icon"><ArrowUpRight size={19} /></div><span className="summary-label">Total Expenses</span></div><strong className="summary-value">{formatMoney(data.totalExpenses, settings.currency)}</strong><div className="summary-breakdown"><span>UPI: {formatMoney(data.expenseBreakdown.upi, settings.currency)}</span><span>Cash: {formatMoney(data.expenseBreakdown.cash, settings.currency)}</span>{data.expenseBreakdown.unclassified > 0 && <span>Unclassified: {formatMoney(data.expenseBreakdown.unclassified, settings.currency)}</span>}</div></article>
          <article className={`summary-card saving-summary ${data.balance < 0 ? 'negative-summary' : ''}`}><div className="summary-top"><div className="summary-icon"><CircleDollarSign size={19} /></div><span className="summary-label">Total Savings</span></div><strong className="summary-value">{formatMoney(data.balance, settings.currency)}</strong><div className="summary-breakdown"><span>UPI: {formatMoney(data.savingsBreakdown.upi, settings.currency)}</span><span>Cash: {formatMoney(data.savingsBreakdown.cash, settings.currency)}</span>{data.savingsBreakdown.unallocated !== 0 && <span>Legacy/unclassified adjustment: {formatMoney(data.savingsBreakdown.unallocated, settings.currency)}</span>}<span>{data.savingsPercentage.toFixed(1)}% of income available</span></div></article>
        </section>
      )}
    </div>
  );
}
