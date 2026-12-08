import { useEffect, useMemo, useState } from 'react';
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
import { ChartNoAxesColumn, ChevronLeft, ChevronRight, Gauge, PieChart as PieIcon, PiggyBank } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, displayDate, formatMoney } from '../services/api';

const COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a78bfa', '#f43f5e', '#14b8a6', '#fb923c', '#64748b'];
const currentDate = new Date();
const currentYear = currentDate.getUTCFullYear();
const currentMonth = currentDate.getUTCMonth() + 1;
const MONTHS = Array.from({ length: 12 }, (_, index) => new Date(2000, index, 1).toLocaleString('en-IN', { month: 'long' }));

export default function ReportsPage() {
  const { settings } = useAuth();
  const [month, setMonth] = useState(currentMonth);
  const [year, setYear] = useState(currentYear);
  const [years, setYears] = useState([currentYear]);
  const [yearsError, setYearsError] = useState('');
  const [reload, setReload] = useState(0);
  const [requestState, setRequestState] = useState({ key: '', report: null, error: '' });
  const requestKey = `${month}-${year}-${reload}`;
  const periodLabel = month ? new Date(year, month - 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' }) : `${year} (full year)`;

  useEffect(() => {
    let active = true;
    api.get('/reports/years')
      .then(({ years: availableYears }) => {
        if (active) {
          setYears(availableYears);
          setYearsError('');
        }
      })
      .catch((error) => {
        if (active) setYearsError(`Available report years could not be loaded: ${error.message}`);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    api.get(`/reports?month=${month}&year=${year}`)
      .then((report) => {
        if (active) setRequestState({ key: requestKey, report, error: '' });
      })
      .catch((requestError) => {
        if (active) setRequestState({ key: requestKey, report: null, error: requestError.message });
      });
    return () => { active = false; };
  }, [month, year, reload, requestKey]);

  const report = requestState.key === requestKey ? requestState.report : null;
  const error = requestState.key === requestKey ? requestState.error : '';
  const loading = requestState.key !== requestKey;

  const chartRows = useMemo(() => {
    if (!report) return [];
    if (month) {
      const amounts = new Map(report.byDay.map((row) => [row.date, row]));
      return Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, index) => {
        const date = new Date(Date.UTC(year, month - 1, index + 1)).toISOString().slice(0, 10);
        return { date, label: index + 1, ...(amounts.get(date) || { amount: 0, upi: 0, cash: 0, unclassified: 0 }) };
      });
    }
    const amounts = new Map(report.byMonth.map((row) => [Number(row.month.slice(5, 7)), row]));
    return MONTHS.map((label, index) => ({
      label: label.slice(0, 3),
      ...(amounts.get(index + 1) || { amount: 0, upi: 0, cash: 0, unclassified: 0 }),
    }));
  }, [month, report, year]);

  const isFuturePeriod = year > currentYear || (year === currentYear && (!month || month >= currentMonth));

  const selectMonthDate = (value) => {
    if (!value) return;
    const [nextYear, nextMonth] = value.split('-').map(Number);
    setYear(nextYear);
    setMonth(nextMonth);
  };

  const movePeriod = (direction) => {
    if (!month) {
      setYear((value) => value + direction);
      return;
    }
    const date = new Date(year, month - 1 + direction, 1);
    setYear(date.getFullYear());
    setMonth(date.getMonth() + 1);
  };

  const configuredLimits = (report?.limitReport?.categories || []).filter((c) => c.monthlyLimit > 0 || c.spent > 0);

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="page-kicker">Deep financial analytics</p>
          <h2>Reports &amp; Analytics</h2>
          <p className="muted-copy">Monthly income, expense breakdowns, UPI vs Cash comparison, limits, savings, and prior period comparisons.</p>
        </div>
        <div className="report-filters" aria-label="Report period">
          <label><span className="sr-only">Year</span><select className="text-input select-input" value={year} onChange={(event) => setYear(Number(event.target.value))}>{years.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <label><span className="sr-only">Month</span><select className="text-input select-input" value={month} onChange={(event) => setMonth(Number(event.target.value))}><option value={0}>All months</option>{MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</select></label>
          <label className="report-date-picker"><span className="sr-only">Choose month and year</span><input aria-label="Choose month and year" className="text-input" type="month" min="2000-01" max={`${currentYear}-${String(currentMonth).padStart(2, '0')}`} value={month ? `${year}-${String(month).padStart(2, '0')}` : ''} onChange={(event) => selectMonthDate(event.target.value)} disabled={!month} /></label>
          <div className="period-navigation">
            <button className="icon-button" aria-label="Previous reporting period" onClick={() => movePeriod(-1)}><ChevronLeft size={17} /></button>
            <button className="icon-button" aria-label="Next reporting period" onClick={() => movePeriod(1)} disabled={isFuturePeriod}><ChevronRight size={17} /></button>
          </div>
        </div>
      </section>

      {yearsError && <div className="inline-alert" role="alert">{yearsError}</div>}
      {error && <div className="inline-alert" role="alert">{error}<button className="button button-secondary button-small" onClick={() => setReload((value) => value + 1)}>Retry</button></div>}

      {loading && !report ? <div className="loading-card">Preparing your analytics report…</div> : report && (
        <>
          <section className="report-total-card">
            <div className="report-total-icon"><ChartNoAxesColumn size={21} /></div>
            <div>
              <span className="section-overline">TOTAL SPENDING · {periodLabel}</span>
              <div><strong>{formatMoney(report.total, settings.currency)}</strong></div>
            </div>
            <span className="report-count">{report.count} {report.count === 1 ? 'expense' : 'expenses'}</span>
          </section>

          <section className="report-financial-grid" aria-label="Financial summary breakdown">
            <article className="surface-card report-financial-card">
              <span className="section-overline">EXPENSES (UPI VS CASH)</span>
              <h3>Spending breakdown</h3>
              <div className="report-breakdown-list">
                <span>UPI Expenses<strong>{formatMoney(report.expensesBreakdown.upi, settings.currency)}</strong></span>
                <span>Cash Expenses<strong>{formatMoney(report.expensesBreakdown.cash, settings.currency)}</strong></span>
                {report.expensesBreakdown.unclassified > 0 && <span>Unclassified<strong>{formatMoney(report.expensesBreakdown.unclassified, settings.currency)}</strong></span>}
                <span className="report-breakdown-total">Combined Expenses<strong>{formatMoney(report.expensesBreakdown.total, settings.currency)}</strong></span>
              </div>
            </article>

            <article className="surface-card report-financial-card">
              <span className="section-overline">MONTHLY INCOME</span>
              <h3>Salary &amp; extra inflows</h3>
              <div className="report-breakdown-list">
                <span>UPI Salary<strong>{formatMoney(report.salary.upi, settings.currency)}</strong></span>
                <span>Additional UPI<strong>{formatMoney(report.additionalIncome.upi, settings.currency)}</strong></span>
                <span>Cash Salary<strong>{formatMoney(report.salary.cash, settings.currency)}</strong></span>
                <span>Additional Cash<strong>{formatMoney(report.additionalIncome.cash, settings.currency)}</strong></span>
                <span className="report-breakdown-total">Total Income<strong>{formatMoney(report.income.total, settings.currency)}</strong></span>
              </div>
            </article>

            <article className="surface-card report-financial-card">
              <span className="section-overline">SAVINGS &amp; REMAINING</span>
              <h3>Goal transfers &amp; balances</h3>
              <div className="report-breakdown-list">
                <span>Deposited to Goals<strong>{formatMoney(report.savingsGoalsSummary?.deposited || 0, settings.currency)}</strong></span>
                <span>Withdrawn from Goals<strong>{formatMoney(report.savingsGoalsSummary?.withdrawn || 0, settings.currency)}</strong></span>
                <span>Available UPI Balance<strong>{formatMoney(report.savings.upi, settings.currency)}</strong></span>
                <span>Available Cash Balance<strong>{formatMoney(report.savings.cash, settings.currency)}</strong></span>
                <span className="report-breakdown-total">Total Goal Savings (All)<strong>{formatMoney(report.savingsGoalsSummary?.totalSavedAllGoals || 0, settings.currency)}</strong></span>
              </div>
            </article>

            {report.previousPeriod && (
              <article className="surface-card report-financial-card">
                <span className="section-overline">PERIOD COMPARISON</span>
                <h3>Vs {report.previousPeriod.label}</h3>
                <div className="report-breakdown-list">
                  <span>Prior Expenses<strong>{formatMoney(report.previousPeriod.totalExpenses, settings.currency)}</strong></span>
                  <span>
                    Expense Change
                    <strong>
                      {report.previousPeriod.expenseDeltaPercent === null
                        ? 'N/A'
                        : `${report.previousPeriod.expenseDeltaPercent >= 0 ? '+' : ''}${report.previousPeriod.expenseDeltaPercent.toFixed(1)}%`}
                    </strong>
                  </span>
                  <span>Prior Income<strong>{formatMoney(report.previousPeriod.totalIncome, settings.currency)}</strong></span>
                  <span>
                    Income Change
                    <strong>
                      {report.previousPeriod.incomeDeltaPercent === null
                        ? 'N/A'
                        : `${report.previousPeriod.incomeDeltaPercent >= 0 ? '+' : ''}${report.previousPeriod.incomeDeltaPercent.toFixed(1)}%`}
                    </strong>
                  </span>
                </div>
              </article>
            )}
          </section>

          {report.count ? (
            <section className="report-grid">
              <article className="surface-card">
                <div className="card-heading"><div><span className="section-overline">CATEGORY SPENDING</span><h3>By category</h3></div><PieIcon size={18} className="muted-icon" /></div>
                <div className="chart-area donut-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={report.byCategory} dataKey="amount" nameKey="category" innerRadius="58%" outerRadius="82%" paddingAngle={3} stroke="none">
                        {report.byCategory.map((row, index) => <Cell key={row.category} fill={COLORS[index % COLORS.length]} />)}
                      </Pie>
                      <Tooltip formatter={(value) => formatMoney(value, settings.currency)} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="donut-center"><strong>{report.byCategory.length}</strong><span>categories</span></div>
                </div>
                <div className="category-legend">
                  {report.byCategory.map((row, index) => (
                    <div key={row.category}>
                      <i style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                      <span>{row.category}</span>
                      <strong>{formatMoney(row.amount, settings.currency)}</strong>
                    </div>
                  ))}
                </div>
              </article>

              <article className="surface-card">
                <div className="card-heading"><div><span className="section-overline">{month ? 'DAILY UPI VS CASH' : 'MONTHLY UPI VS CASH'}</span><h3>{month ? 'Daily spending comparison' : 'Monthly spending across year'}</h3></div></div>
                <div className="chart-area report-bar">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartRows} margin={{ top: 12, right: 6, left: -12, bottom: 0 }}>
                      <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="4 5" vertical={false} />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} tickFormatter={(value) => value === 0 ? '0' : `${currencySymbol(settings.currency)}${new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`} />
                      <Tooltip labelFormatter={(label) => month ? `${label} ${MONTHS[month - 1]}` : `${label} ${year}`} formatter={(value, name) => [formatMoney(value, settings.currency), name]} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar name="UPI" dataKey="upi" stackId="spending" fill="#10b981" maxBarSize={24} />
                      <Bar name="Cash" dataKey="cash" stackId="spending" fill="#38bdf8" maxBarSize={24} />
                      <Bar name="Unclassified" dataKey="unclassified" stackId="spending" fill="#64748b" radius={[5, 5, 0, 0]} maxBarSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </article>
            </section>
          ) : (
            <div className="surface-card empty-state">
              <div className="empty-soft-icon"><PieIcon size={22} /></div>
              <strong>No expenses recorded in {periodLabel}</strong>
              <span>Expenses added in this period will populate your spending charts.</span>
            </div>
          )}

          {report.monthlyComparison && (
            <section className="surface-card">
              <div className="card-heading">
                <div><span className="section-overline">YEARLY SUMMARY · {year}</span><h3>Monthly Income vs Expenses vs Goal Savings</h3></div>
              </div>
              <div className="chart-area report-bar">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.monthlyComparison} margin={{ top: 12, right: 6, left: -10, bottom: 0 }}>
                    <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="4 5" vertical={false} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} tickFormatter={(value) => value === 0 ? '0' : `${currencySymbol(settings.currency)}${new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`} />
                    <Tooltip formatter={(value, name) => [formatMoney(value, settings.currency), name]} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar name="Income" dataKey="income" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={18} />
                    <Bar name="Expenses" dataKey="expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={18} />
                    <Bar name="Goal Savings" dataKey="goalSavings" fill="#38bdf8" radius={[4, 4, 0, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          <div className="dashboard-two-col">
            <section className="surface-card">
              <div className="card-heading">
                <div><span className="section-overline">MONTHLY BUDGET COMPLIANCE</span><h3>Expense Limit Report</h3></div>
                <Gauge size={18} className="muted-icon" />
              </div>
              {configuredLimits.length ? (
                <div className="progress-list">
                  {configuredLimits.map((cat) => {
                    const fillClass = cat.status === 'exceeded' ? 'danger' : (cat.status === 'warning' || cat.status === 'reached') ? 'warning' : '';
                    return (
                      <div key={cat._id} className="progress-item">
                        <div className="progress-item-head">
                          <strong>{cat.name}</strong>
                          <span>
                            {formatMoney(cat.spent, settings.currency)}
                            {cat.monthlyLimit > 0 ? ` / ${formatMoney(cat.monthlyLimit, settings.currency)} (${cat.percentage.toFixed(0)}%)` : ' (No limit)'}
                          </span>
                        </div>
                        {cat.monthlyLimit > 0 && (
                          <div className="progress-track">
                            <div className={`progress-fill ${fillClass}`} style={{ width: `${Math.min(100, cat.percentage)}%` }} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-state"><span>No category limit activity in this month.</span></div>
              )}
            </section>

            <section className="surface-card">
              <div className="card-heading">
                <div><span className="section-overline">SAVINGS TRANSFERS · {periodLabel}</span><h3>Savings Activity</h3></div>
                <PiggyBank size={18} className="muted-icon" />
              </div>
              {report.savingsGoalsSummary?.transactions?.length ? (
                <div className="transaction-list">
                  {report.savingsGoalsSummary.transactions.slice(0, 6).map((tx) => (
                    <div key={tx._id} className="transaction-row">
                      <div className="transaction-category-icon"><PiggyBank size={15} /></div>
                      <div className="transaction-description">
                        <strong>{tx.goalName}</strong>
                        <span>{tx.type === 'deposit' ? 'Deposit' : 'Withdraw'} · {displayDate(tx.date)} · {tx.paymentMethod}</span>
                      </div>
                      <div className={`transaction-amount ${tx.type === 'deposit' ? 'positive' : 'negative'}`}>
                        {tx.type === 'deposit' ? '+' : '-'}{formatMoney(tx.amount, settings.currency)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state"><span>No savings goal transfers recorded in {periodLabel}.</span></div>
              )}
            </section>
          </div>

          {report.count > 0 && (
            <section className="surface-card">
              <div className="card-heading"><div><span className="section-overline">EXPENSE LOG</span><h3>All expenses · {periodLabel}</h3></div></div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead><tr><th>Expense</th><th>Date</th><th>Payment mode</th><th className="amount-cell">Amount</th></tr></thead>
                  <tbody>
                    {report.expenses.slice().reverse().map((expense) => (
                      <tr key={expense._id}>
                        <td data-label="Expense"><div className="table-category"><span className="table-category-icon">{expense.category.slice(0, 1)}</span><span><strong>{expense.category}</strong><small>{expense.description || 'Personal expense'}</small></span></div></td>
                        <td data-label="Date">{displayDate(expense.date)}</td>
                        <td data-label="Payment mode"><span className="payment-tag">{expense.paymentMethod || 'Unclassified'}</span></td>
                        <td className="amount-cell" data-label="Amount">{formatMoney(expense.amount, settings.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
