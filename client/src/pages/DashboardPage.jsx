import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  CircleDollarSign,
  Gauge,
  PiggyBank,
  Smartphone,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, displayDate, formatMoney } from '../services/api';

const CHART_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a78bfa', '#f43f5e', '#14b8a6', '#fb923c', '#64748b'];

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

  if (!data && !error) return <div className="loading-card">Gathering your financial overview…</div>;

  const limitItems = (data?.categoryLimits || []).filter((c) => c.monthlyLimit > 0).slice(0, 5);
  const goals = data?.goalSavings?.goals || [];
  const recentTxs = data?.recentTransactions || [];

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="page-kicker">Real-time fintech overview</p>
          <h2>Good to see you, {data?.username || user.username} <span className="wave">✦</span></h2>
          <p className="muted-copy">
            Live balances, spending limits, and goal progress for your {user.salaryPeriod.toLowerCase()} cycle.
          </p>
        </div>
        <div className="period-pill">
          <CalendarDays size={16} />
          <span>{data ? `${displayDate(data.startDate)} – ${displayDate(data.endDate)}` : user.salaryPeriod}</span>
        </div>
      </section>

      {error && (
        <div className="inline-alert" role="alert">
          {error}
          <button className="button button-secondary button-small" onClick={load}>Try again</button>
        </div>
      )}

      {data && (
        <>
          <section className="summary-grid-fintech" aria-label="Financial summary">
            <article className="summary-card">
              <div className="summary-top">
                <div className="summary-icon"><Wallet size={18} /></div>
                <span className="summary-label">{user.salaryPeriod} Salary</span>
              </div>
              <strong className="summary-value">{formatMoney(data.salary, settings.currency)}</strong>
              <div className="summary-breakdown">
                <span>UPI: {formatMoney(data.salaryBreakdown.upi, settings.currency)}</span>
                <span>Cash: {formatMoney(data.salaryBreakdown.cash, settings.currency)}</span>
              </div>
            </article>

            <article className="summary-card">
              <div className="summary-top">
                <div className="summary-icon info"><TrendingUp size={18} /></div>
                <span className="summary-label">Total Income</span>
              </div>
              <strong className="summary-value">{formatMoney(data.incomeBreakdown.total, settings.currency)}</strong>
              <div className="summary-breakdown">
                <span>Extra UPI: {formatMoney(data.additionalIncomeBreakdown.upi, settings.currency)}</span>
                <span>Extra Cash: {formatMoney(data.additionalIncomeBreakdown.cash, settings.currency)}</span>
              </div>
            </article>

            <article className="summary-card">
              <div className="summary-top">
                <div className="summary-icon danger"><ArrowUpRight size={18} /></div>
                <span className="summary-label">Total Expenses</span>
              </div>
              <strong className="summary-value">{formatMoney(data.totalExpenses, settings.currency)}</strong>
              <div className="summary-breakdown">
                <span>UPI: {formatMoney(data.expenseBreakdown.upi, settings.currency)}</span>
                <span>Cash: {formatMoney(data.expenseBreakdown.cash, settings.currency)}</span>
              </div>
            </article>

            <article className="summary-card">
              <div className="summary-top">
                <div className="summary-icon info"><Smartphone size={18} /></div>
                <span className="summary-label">UPI Balance</span>
              </div>
              <strong className="summary-value">{formatMoney(data.savingsBreakdown.upi, settings.currency)}</strong>
              <div className="summary-breakdown">
                <span>Available for UPI spend &amp; savings</span>
              </div>
            </article>

            <article className="summary-card">
              <div className="summary-top">
                <div className="summary-icon warning"><Banknote size={18} /></div>
                <span className="summary-label">Cash Balance</span>
              </div>
              <strong className="summary-value">{formatMoney(data.savingsBreakdown.cash, settings.currency)}</strong>
              <div className="summary-breakdown">
                <span>Available for Cash spend &amp; savings</span>
              </div>
            </article>

            <article className="summary-card">
              <div className="summary-top">
                <div className="summary-icon"><PiggyBank size={18} /></div>
                <span className="summary-label">Total Savings</span>
              </div>
              <strong className="summary-value">{formatMoney(data.goalSavings?.totalSaved || 0, settings.currency)}</strong>
              <div className="summary-breakdown">
                <span>{data.goalSavings?.goalCount || 0} active goals</span>
                <span>Target: {formatMoney(data.goalSavings?.totalTarget || 0, settings.currency)}</span>
              </div>
            </article>

            <article className={`summary-card summary-card-highlight ${data.balance < 0 ? 'negative-summary' : ''}`}>
              <div className="summary-top">
                <div className="summary-icon"><CircleDollarSign size={18} /></div>
                <span className="summary-label">Available Balance</span>
              </div>
              <strong className="summary-value">{formatMoney(data.balance, settings.currency)}</strong>
              <div className="summary-breakdown">
                <span>{data.savingsPercentage.toFixed(1)}% of income remaining</span>
                {data.savingsBreakdown.unallocated !== 0 && (
                  <span>Unallocated: {formatMoney(data.savingsBreakdown.unallocated, settings.currency)}</span>
                )}
              </div>
            </article>
          </section>

          <section className="dashboard-grid">
            <article className="surface-card">
              <div className="card-heading">
                <div>
                  <span className="section-overline">6-MONTH CASHFLOW</span>
                  <h3>Monthly Income vs Expenses</h3>
                </div>
                <Link className="text-link" to="/reports">Full analytics →</Link>
              </div>
              <div className="chart-area trend-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.monthlyIncomeVsExpense || []} margin={{ top: 10, right: 8, left: -10, bottom: 0 }}>
                    <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="4 4" vertical={false} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                      tickFormatter={(value) => value === 0 ? '0' : `${currencySymbol(settings.currency)}${new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`}
                    />
                    <Tooltip formatter={(value, name) => [formatMoney(value, settings.currency), name]} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar name="Income" dataKey="income" fill="#10b981" radius={[5, 5, 0, 0]} maxBarSize={24} />
                    <Bar name="Expenses" dataKey="expenses" fill="#f43f5e" radius={[5, 5, 0, 0]} maxBarSize={24} />
                    <Bar name="Goal Savings" dataKey="savings" fill="#38bdf8" radius={[5, 5, 0, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </article>

            <article className="surface-card">
              <div className="card-heading">
                <div>
                  <span className="section-overline">SPENDING BREAKDOWN</span>
                  <h3>Expenses by Category</h3>
                </div>
                <Link className="text-link" to="/expenses">Add expense →</Link>
              </div>
              {data.expensesByCategory.length ? (
                <>
                  <div className="chart-area donut-chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.expensesByCategory}
                          dataKey="amount"
                          nameKey="category"
                          innerRadius="58%"
                          outerRadius="84%"
                          paddingAngle={3}
                          stroke="none"
                        >
                          {data.expensesByCategory.map((row, index) => (
                            <Cell key={row.category} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value) => formatMoney(value, settings.currency)} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="donut-center">
                      <strong>{data.expensesByCategory.length}</strong>
                      <span>categories</span>
                    </div>
                  </div>
                  <div className="category-legend">
                    {data.expensesByCategory.slice(0, 6).map((row, index) => (
                      <div key={row.category}>
                        <i style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
                        <span>{row.category}</span>
                        <strong>{formatMoney(row.amount, settings.currency)}</strong>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="empty-state">
                  <div className="empty-soft-icon"><ArrowUpRight size={20} /></div>
                  <strong>No spending recorded yet</strong>
                  <span>Expenses you log in this period will populate your category chart.</span>
                </div>
              )}
            </article>
          </section>

          <section className="dashboard-two-col">
            <article className="surface-card">
              <div className="card-heading">
                <div>
                  <span className="section-overline">MONTHLY BUDGET GUARD</span>
                  <h3>Expense Limit Progress</h3>
                </div>
                <Link className="text-link" to="/limits">Manage limits →</Link>
              </div>
              {limitItems.length ? (
                <div className="progress-list">
                  {limitItems.map((cat) => {
                    const fillClass = cat.status === 'exceeded' ? 'danger' : (cat.status === 'warning' || cat.status === 'reached') ? 'warning' : '';
                    return (
                      <div key={cat._id} className="progress-item">
                        <div className="progress-item-head">
                          <strong>{cat.name}</strong>
                          <span>
                            {formatMoney(cat.spent, settings.currency)} / {formatMoney(cat.monthlyLimit, settings.currency)}
                            {' '}({Math.round(cat.percentage)}%)
                          </span>
                        </div>
                        <div className="progress-track">
                          <div className={`progress-fill ${fillClass}`} style={{ width: `${Math.min(100, cat.percentage)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-soft-icon"><Gauge size={20} /></div>
                  <strong>No category limits set</strong>
                  <span>Configure monthly spending limits to receive 80% &amp; 100% alerts.</span>
                </div>
              )}
            </article>

            <article className="surface-card">
              <div className="card-heading">
                <div>
                  <span className="section-overline">WEALTH BUILDING</span>
                  <h3>Savings Goal Progress</h3>
                </div>
                <Link className="text-link" to="/savings">Open savings →</Link>
              </div>
              {goals.length ? (
                <div className="progress-list">
                  {goals.map((goal) => (
                    <div key={goal._id} className="progress-item">
                      <div className="progress-item-head">
                        <strong>{goal.name}</strong>
                        <span>
                          {formatMoney(goal.savedAmount, settings.currency)} / {formatMoney(goal.targetAmount, settings.currency)}
                          {' '}({goal.percentage.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${Math.min(100, goal.percentage)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-soft-icon"><PiggyBank size={20} /></div>
                  <strong>No savings goals yet</strong>
                  <span>Create a goal and allocate funds from UPI or Cash balances.</span>
                </div>
              )}
            </article>
          </section>

          <section className="surface-card">
            <div className="card-heading">
              <div>
                <span className="section-overline">LATEST ACTIVITY</span>
                <h3>Recent Transactions</h3>
              </div>
              <Link className="text-link" to="/transactions">View all history →</Link>
            </div>
            {recentTxs.length ? (
              <div className="transaction-list">
                {recentTxs.map((tx) => {
                  const isIncome = tx.kind === 'income';
                  const isWithdraw = tx.kind === 'savings_withdraw';
                  const isDeposit = tx.kind === 'savings_deposit';
                  const sign = (isIncome || isWithdraw) ? '+' : '-';
                  return (
                    <div key={`${tx.kind}-${tx._id}`} className="transaction-row">
                      <div className="transaction-category-icon">
                        {isIncome ? <ArrowDownLeft size={16} /> : isDeposit || isWithdraw ? <PiggyBank size={16} /> : tx.title.slice(0, 1)}
                      </div>
                      <div className="transaction-description">
                        <strong>{tx.title}</strong>
                        <span>{tx.subtitle} · {displayDate(tx.date)} · {tx.paymentMethod}</span>
                      </div>
                      <div className={`transaction-amount ${isIncome ? 'positive' : isDeposit ? '' : 'negative'}`}>
                        {sign}{formatMoney(tx.amount, settings.currency)}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state">
                <div className="empty-soft-icon"><ArrowDownLeft size={20} /></div>
                <strong>No transactions recorded yet</strong>
                <span>Add expenses, income, or savings transfers to see recent activity here.</span>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
