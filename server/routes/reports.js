const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const AdditionalIncome = require('../models/AdditionalIncome');
const Expense = require('../models/Expense');
const Salary = require('../models/Salary');
const SavingsGoal = require('../models/SavingsGoal');
const SavingsTransaction = require('../models/SavingsTransaction');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { calculateBalances } = require('../utils/balances');
const { getMonthlyCategorySummary } = require('../utils/categoryLimits');
const { getSalaryAmounts } = require('../utils/salaryAmounts');

const router = express.Router();
router.use(requireAuth);

const reportSchema = z.object({
  body: z.object({}),
  query: z.object({
    month: z.coerce.number().int().min(0).max(12),
    year: z.coerce.number().int().min(2000).max(2100),
  }),
  params: z.object({}),
});

function addSalaryAmounts(target, salary, multiplier = 1) {
  const amounts = getSalaryAmounts(salary);
  target.upi += amounts.upi * multiplier;
  target.cash += amounts.cash * multiplier;
  target.unallocated += amounts.unallocated * multiplier;
}

function getReportSalary(salaries, year, month) {
  const result = { upi: 0, cash: 0, unallocated: 0 };
  if (month) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const monthly = salaries.filter((salary) => salary.periodType === 'Monthly'
      && salary.startDate.toISOString().slice(0, 7) === key);
    const weekly = salaries.filter((salary) => salary.periodType === 'Weekly'
      && salary.startDate.toISOString().slice(0, 7) === key);
    const yearly = salaries.filter((salary) => salary.periodType === 'Yearly'
      && salary.startDate.getUTCFullYear() === year);
    const selected = monthly.length ? monthly : weekly;
    if (selected.length) selected.forEach((salary) => addSalaryAmounts(result, salary));
    else if (!monthly.length && !weekly.length) yearly.forEach((salary) => addSalaryAmounts(result, salary, 1 / 12));
    return result;
  }

  let hasDetailedSalary = false;
  for (let monthNumber = 1; monthNumber <= 12; monthNumber += 1) {
    const key = `${year}-${String(monthNumber).padStart(2, '0')}`;
    const monthly = salaries.filter((salary) => salary.periodType === 'Monthly'
      && salary.startDate.toISOString().slice(0, 7) === key);
    const weekly = salaries.filter((salary) => salary.periodType === 'Weekly'
      && salary.startDate.toISOString().slice(0, 7) === key);
    const selected = monthly.length ? monthly : weekly;
    hasDetailedSalary ||= selected.length > 0;
    selected.forEach((salary) => addSalaryAmounts(result, salary));
  }
  if (!hasDetailedSalary) {
    salaries
      .filter((salary) => salary.periodType === 'Yearly'
        && salary.startDate.getUTCFullYear() === year)
      .forEach((salary) => addSalaryAmounts(result, salary));
  }
  return result;
}

async function getComparisonPeriodTotals(userId, year, month) {
  const prevYear = month ? (month === 1 ? year - 1 : year) : year - 1;
  const prevMonth = month ? (month === 1 ? 12 : month - 1) : 0;
  if (prevYear < 2000) return null;

  const start = new Date(Date.UTC(prevYear, prevMonth ? prevMonth - 1 : 0, 1));
  const end = new Date(Date.UTC(prevYear, prevMonth || 12, 1));
  const [expenses, salaries, additionalIncomes] = await Promise.all([
    Expense.find({ userId, date: { $gte: start, $lt: end } }).select('amount').lean(),
    Salary.find({
      userId,
      startDate: { $gte: new Date(Date.UTC(prevYear, 0, 1)), $lt: new Date(Date.UTC(prevYear + 1, 0, 1)) },
    }).lean(),
    AdditionalIncome.find({ userId, date: { $gte: start, $lt: end } }).select('amount').lean(),
  ]);

  const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);
  const salaryTotals = getReportSalary(salaries, prevYear, prevMonth);
  const totalSalary = salaryTotals.upi + salaryTotals.cash + salaryTotals.unallocated;
  const totalAdditional = additionalIncomes.reduce((sum, i) => sum + i.amount, 0);
  const totalIncome = totalSalary + totalAdditional;
  const label = prevMonth
    ? new Date(Date.UTC(prevYear, prevMonth - 1, 1)).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    : `${prevYear} (full year)`;

  return {
    year: prevYear,
    month: prevMonth,
    label,
    totalExpenses,
    totalIncome,
    netBalance: totalIncome - totalExpenses,
  };
}

router.get(
  '/years',
  asyncRoute(async (req, res) => {
    const ownerId = new mongoose.Types.ObjectId(req.userId);
    const [yearsWithExpenses, yearsWithSalaries, yearsWithAdditionalIncome, yearsWithSavings] = await Promise.all([
      Expense.aggregate([
        { $match: { userId: ownerId } },
        { $project: { year: { $year: { date: '$date', timezone: 'UTC' } } } },
        { $group: { _id: '$year' } },
      ]),
      Salary.aggregate([
        { $match: { userId: ownerId } },
        { $project: { year: { $year: { date: '$startDate', timezone: 'UTC' } } } },
        { $group: { _id: '$year' } },
      ]),
      AdditionalIncome.aggregate([
        { $match: { userId: ownerId } },
        { $project: { year: { $year: { date: '$date', timezone: 'UTC' } } } },
        { $group: { _id: '$year' } },
      ]),
      SavingsTransaction.aggregate([
        { $match: { userId: ownerId } },
        { $project: { year: { $year: { date: '$date', timezone: 'UTC' } } } },
        { $group: { _id: '$year' } },
      ]),
    ]);

    const currentYear = new Date().getUTCFullYear();
    const availableYears = [
      ...yearsWithExpenses,
      ...yearsWithSalaries,
      ...yearsWithAdditionalIncome,
      ...yearsWithSavings,
    ].map(({ _id }) => _id);
    const earliestYear = Math.max(2000, Math.min(currentYear, ...availableYears));
    const years = Array.from({ length: currentYear - earliestYear + 1 }, (_, index) => currentYear - index);
    return res.json({ years });
  }),
);

router.get(
  '/',
  validate(reportSchema),
  asyncRoute(async (req, res) => {
    const { month, year } = req.validated.query;
    const start = new Date(Date.UTC(year, month ? month - 1 : 0, 1));
    const end = new Date(Date.UTC(year, month || 12, 1));
    const limitTargetMonth = month || (new Date().getUTCMonth() + 1);

    const [
      expenses,
      salaries,
      additionalIncomes,
      savingsTxs,
      goals,
      limitSummary,
      previousPeriod,
    ] = await Promise.all([
      Expense.find({ userId: req.userId, date: { $gte: start, $lt: end } }).sort({ date: 1, createdAt: 1 }).lean(),
      Salary.find({
        userId: req.userId,
        startDate: { $gte: new Date(Date.UTC(year, 0, 1)), $lt: new Date(Date.UTC(year + 1, 0, 1)) },
      }).sort({ startDate: 1 }).lean(),
      AdditionalIncome.find({ userId: req.userId, date: { $gte: start, $lt: end } }).select('date amount paymentMethod').lean(),
      SavingsTransaction.find({ userId: req.userId, date: { $gte: start, $lt: end } }).sort({ date: -1, createdAt: -1 }).lean(),
      SavingsGoal.find({ userId: req.userId }).lean(),
      getMonthlyCategorySummary(req.userId, year, limitTargetMonth),
      getComparisonPeriodTotals(req.userId, year, month),
    ]);

    const salaryAmounts = getReportSalary(salaries, year, month);
    const additionalIncomeAmounts = additionalIncomes.reduce((totals, income) => {
      totals[income.paymentMethod === 'UPI' ? 'upi' : 'cash'] += income.amount;
      return totals;
    }, { upi: 0, cash: 0 });
    const additionalIncomeTotal = additionalIncomeAmounts.upi + additionalIncomeAmounts.cash;
    const additionalIncome = { ...additionalIncomeAmounts, total: additionalIncomeTotal };

    const savingsTransferAmounts = savingsTxs.reduce((totals, tx) => {
      const key = tx.paymentMethod === 'UPI' ? 'upi' : 'cash';
      totals[key] += tx.type === 'deposit' ? tx.amount : -tx.amount;
      return totals;
    }, { upi: 0, cash: 0 });

    const categories = {};
    const days = {};
    const months = {};
    const expenseAmounts = { upi: 0, cash: 0, unclassified: 0 };

    for (const expense of expenses) {
      const day = expense.date.toISOString().slice(0, 10);
      categories[expense.category] = (categories[expense.category] || 0) + expense.amount;
      const monthKey = day.slice(0, 7);
      const methodKey = expense.paymentMethod === 'UPI'
        ? 'upi'
        : expense.paymentMethod === 'Cash'
          ? 'cash'
          : 'unclassified';
      expenseAmounts[methodKey] += expense.amount;
      for (const bucket of [days, months]) {
        const key = bucket === days ? day : monthKey;
        bucket[key] ||= { amount: 0, upi: 0, cash: 0, unclassified: 0 };
        bucket[key].amount += expense.amount;
        bucket[key][methodKey] += expense.amount;
      }
    }

    const total = expenseAmounts.upi + expenseAmounts.cash + expenseAmounts.unclassified;
    const { income, savings } = calculateBalances(
      salaryAmounts,
      expenseAmounts,
      additionalIncomeAmounts,
      savingsTransferAmounts,
    );
    const totalSalary = salaryAmounts.upi + salaryAmounts.cash + salaryAmounts.unallocated;

    const deposited = savingsTxs.filter((tx) => tx.type === 'deposit').reduce((sum, tx) => sum + tx.amount, 0);
    const withdrawn = savingsTxs.filter((tx) => tx.type === 'withdraw').reduce((sum, tx) => sum + tx.amount, 0);
    const totalSavedAllGoals = goals.reduce((sum, g) => sum + Number(g.savedAmount || 0), 0);
    const totalTargetAllGoals = goals.reduce((sum, g) => sum + Number(g.targetAmount || 0), 0);

    const monthlyComparison = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const mKey = `${year}-${String(m).padStart(2, '0')}`;
      const mSalary = getReportSalary(salaries, year, m);
      const mSalaryTotal = mSalary.upi + mSalary.cash + mSalary.unallocated;
      const mAdd = additionalIncomes
        .filter((item) => item.date.toISOString().slice(0, 7) === mKey)
        .reduce((sum, item) => sum + item.amount, 0);
      const mExpenses = months[mKey]?.amount || 0;
      const mGoalSaved = savingsTxs
        .filter((item) => item.date.toISOString().slice(0, 7) === mKey)
        .reduce((sum, item) => sum + (item.type === 'deposit' ? item.amount : -item.amount), 0);
      return {
        month: mKey,
        label: new Date(Date.UTC(2000, idx, 1)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
        income: mSalaryTotal + mAdd,
        expenses: mExpenses,
        goalSavings: mGoalSaved,
      };
    });

    const expenseDeltaPercent = previousPeriod && previousPeriod.totalExpenses > 0
      ? ((total - previousPeriod.totalExpenses) / previousPeriod.totalExpenses) * 100
      : null;
    const incomeDeltaPercent = previousPeriod && previousPeriod.totalIncome > 0
      ? ((income.total - previousPeriod.totalIncome) / previousPeriod.totalIncome) * 100
      : null;

    return res.json({
      total,
      upiExpenses: expenseAmounts.upi,
      cashExpenses: expenseAmounts.cash,
      unclassifiedExpenses: expenseAmounts.unclassified,
      expensesBreakdown: { ...expenseAmounts, total },
      salary: { ...salaryAmounts, total: totalSalary },
      additionalIncome,
      income,
      savings: { ...savings, total: savings.upi + savings.cash + savings.unallocated },
      count: expenses.length,
      byCategory: Object.entries(categories).map(([category, amount]) => ({ category, amount })),
      byDay: Object.entries(days).map(([date, amounts]) => ({ date, ...amounts })),
      byMonth: Object.entries(months).map(([monthKey, amounts]) => ({ month: monthKey, ...amounts })),
      expenses,
      savingsGoalsSummary: {
        deposited,
        withdrawn,
        netSaved: deposited - withdrawn,
        totalSavedAllGoals,
        totalTargetAllGoals,
        transactions: savingsTxs,
      },
      limitReport: {
        year,
        month: limitTargetMonth,
        categories: limitSummary.categories,
      },
      previousPeriod: previousPeriod
        ? { ...previousPeriod, expenseDeltaPercent, incomeDeltaPercent }
        : null,
      monthlyComparison,
    });
  }),
);

module.exports = router;
