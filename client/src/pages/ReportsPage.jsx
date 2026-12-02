import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartNoAxesColumn, ChevronLeft, ChevronRight, PieChart as PieIcon } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { api, currencySymbol, displayDate, formatMoney } from '../services/api';

const COLORS = ['#7c65dc', '#9c87ec', '#b9aaf5', '#6bb5c7', '#efad7e', '#e37e9e', '#8ca8dc', '#b6c1cc'];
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

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div><p className="page-kicker">Patterns, not pressure</p><h2>Your spending story</h2><p className="muted-copy">Your spending insights and real expenses, shown for the selected period.</p></div>
        <div className="report-filters" aria-label="Report period">
          <label><span className="sr-only">Year</span><select className="text-input select-input" value={year} onChange={(event) => setYear(Number(event.target.value))}>{years.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <label><span className="sr-only">Month</span><select className="text-input select-input" value={month} onChange={(event) => setMonth(Number(event.target.value))}><option value={0}>All months</option>{MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</select></label>
          <label className="report-date-picker"><span className="sr-only">Choose month and year</span><input aria-label="Choose month and year" className="text-input" type="month" min="2000-01" max={`${currentYear}-${String(currentMonth).padStart(2, '0')}`} value={month ? `${year}-${String(month).padStart(2, '0')}` : ''} onChange={(event) => selectMonthDate(event.target.value)} disabled={!month} /></label>
          <div className="period-navigation"><button className="icon-button" aria-label="Previous reporting period" onClick={() => movePeriod(-1)}><ChevronLeft size={17} /></button><button className="icon-button" aria-label="Next reporting period" onClick={() => movePeriod(1)} disabled={isFuturePeriod}><ChevronRight size={17} /></button></div>
        </div>
      </section>
      {yearsError && <div className="inline-alert" role="alert">{yearsError}</div>}
      {error && <div className="inline-alert" role="alert">{error}<button className="button button-secondary button-small" onClick={() => setReload((value) => value + 1)}>Retry</button></div>}
      {loading && !report ? <div className="loading-card">Preparing your report…</div> : report && (
        <>
          <section className="report-total-card"><div className="report-total-icon"><ChartNoAxesColumn size={21} /></div><div><span className="section-overline">TOTAL SPENDING · {periodLabel}</span><strong>{formatMoney(report.total, settings.currency)}</strong></div><span className="report-count">{report.count} {report.count === 1 ? 'transaction' : 'transactions'}</span></section>
          <section className="report-financial-grid" aria-label="UPI and Cash financial summary">
            <article className="surface-card report-financial-card"><span className="section-overline">EXPENSES</span><h3>Payment breakdown</h3><div className="report-breakdown-list"><span>UPI Expenses<strong>{formatMoney(report.expensesBreakdown.upi, settings.currency)}</strong></span><span>Cash Expenses<strong>{formatMoney(report.expensesBreakdown.cash, settings.currency)}</strong></span>{report.expensesBreakdown.unclassified > 0 && <span>Unclassified<strong>{formatMoney(report.expensesBreakdown.unclassified, settings.currency)}</strong></span>}<span className="report-breakdown-total">Combined Total<strong>{formatMoney(report.expensesBreakdown.total, settings.currency)}</strong></span></div></article>
            <article className="surface-card report-financial-card"><span className="section-overline">SALARY + ADDITIONAL INCOME</span><h3>Income breakdown</h3><div className="report-breakdown-list"><span>UPI Salary<strong>{formatMoney(report.salary.upi, settings.currency)}</strong></span><span>Additional UPI income<strong>{formatMoney(report.additionalIncome.upi, settings.currency)}</strong></span><span>Cash Salary<strong>{formatMoney(report.salary.cash, settings.currency)}</strong></span><span>Additional Cash income<strong>{formatMoney(report.additionalIncome.cash, settings.currency)}</strong></span>{report.salary.unallocated > 0 && <span>Legacy unallocated<strong>{formatMoney(report.salary.unallocated, settings.currency)}</strong></span>}<span className="report-breakdown-total">Total Income<strong>{formatMoney(report.income.total, settings.currency)}</strong></span></div></article>
            <article className="surface-card report-financial-card"><span className="section-overline">SAVINGS</span><h3>Payment breakdown</h3><div className="report-breakdown-list"><span>UPI Savings<strong>{formatMoney(report.savings.upi, settings.currency)}</strong></span><span>Cash Savings<strong>{formatMoney(report.savings.cash, settings.currency)}</strong></span>{report.savings.unallocated !== 0 && <span>Legacy/unclassified adjustment<strong>{formatMoney(report.savings.unallocated, settings.currency)}</strong></span>}<span className="report-breakdown-total">Combined Total<strong>{formatMoney(report.savings.total, settings.currency)}</strong></span></div></article>
          </section>
          {report.count ? <section className="report-grid">
            <article className="surface-card report-chart-card"><div className="card-heading"><div><span className="section-overline">SPENDING MIX</span><h3>By category</h3></div><PieIcon size={18} className="muted-icon" /></div><div className="chart-area report-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={report.byCategory} dataKey="amount" nameKey="category" innerRadius="58%" outerRadius="82%" paddingAngle={3} stroke="none">{report.byCategory.map((row, index) => <Cell key={row.category} fill={COLORS[index % COLORS.length]} />)}</Pie><Tooltip formatter={(value) => formatMoney(value, settings.currency)} /></PieChart></ResponsiveContainer><div className="donut-center"><strong>{report.byCategory.length}</strong><span>categories</span></div></div><div className="category-legend">{report.byCategory.map((row, index) => <div key={row.category}><i style={{ backgroundColor: COLORS[index % COLORS.length] }} /><span>{row.category}</span><strong>{formatMoney(row.amount, settings.currency)}</strong></div>)}</div></article>
            <article className="surface-card report-chart-card daily-chart-card"><div className="card-heading"><div><span className="section-overline">{month ? 'DAILY ACTIVITY' : 'MONTHLY ACTIVITY'}</span><h3>{month ? 'Spending over time' : 'Spending across the year'}</h3></div></div><div className="chart-area report-bar"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartRows} margin={{ top: 12, right: 6, left: -12, bottom: 0 }}><CartesianGrid stroke="#eeedf4" strokeDasharray="4 5" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#9b9aad', fontSize: 11 }} /><YAxis axisLine={false} tickLine={false} tick={{ fill: '#9b9aad', fontSize: 11 }} tickFormatter={(value) => value === 0 ? '0' : `${currencySymbol(settings.currency)}${new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}`} /><Tooltip labelFormatter={(label) => month ? `${label} ${MONTHS[month - 1]}` : `${label} ${year}`} formatter={(value, name) => [formatMoney(value, settings.currency), name]} contentStyle={{ borderRadius: 12, border: '1px solid #eeedf4' }} /><Bar name="UPI" dataKey="upi" stackId="spending" fill="#8975df" radius={[0, 0, 0, 0]} maxBarSize={26} /><Bar name="Cash" dataKey="cash" stackId="spending" fill="#6bb5c7" maxBarSize={26} /><Bar name="Unclassified" dataKey="unclassified" stackId="spending" fill="#b6c1cc" radius={[5, 5, 0, 0]} maxBarSize={26} /></BarChart></ResponsiveContainer></div></article>
          </section> : <div className="empty-state report-empty"><div className="empty-soft-icon"><PieIcon size={22} /></div><strong>A fresh period, a clean slate</strong><span>No transactions found for {periodLabel}. Expenses you add will appear here.</span></div>}
          {report.count > 0 && <section className="surface-card recent-card"><div className="card-heading"><div><span className="section-overline">TRANSACTION HISTORY</span><h3>All transactions · {periodLabel}</h3></div></div><div className="table-scroll"><table className="data-table"><thead><tr><th>Expense</th><th>Date</th><th>Payment mode</th><th className="amount-cell">Amount</th></tr></thead><tbody>{report.expenses.slice().reverse().map((expense) => <tr key={expense._id}><td><div className="table-category"><span className="table-category-icon">{expense.category.slice(0, 1)}</span><span><strong>{expense.category}</strong><small>{expense.description || 'Personal expense'}</small></span></div></td><td>{displayDate(expense.date)}</td><td><span className="payment-tag">{expense.paymentMethod || 'Unclassified'}</span></td><td className="amount-cell">{formatMoney(expense.amount, settings.currency)}</td></tr>)}</tbody></table></div></section>}
        </>
      )}
    </div>
  );
}
