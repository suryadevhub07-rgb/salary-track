const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const Expense = require('../models/Expense');
const AdditionalIncome = require('../models/AdditionalIncome');
const Salary = require('../models/Salary');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { getSalaryAmounts } = require('../utils/salaryAmounts');
const { calculateBalances } = require('../utils/balances');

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

router.get(
  '/years',
  asyncRoute(async (req, res) => {
    const yearsWithExpenses = await Expense.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(req.userId) } },
      { $project: { year: { $year: { date: '$date', timezone: 'UTC' } } } },
      { $group: { _id: '$year' } },
      { $sort: { _id: -1 } },
    ]);
    const yearsWithSalaries = await Salary.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(req.userId) } },
      { $project: { year: { $year: { date: '$startDate', timezone: 'UTC' } } } },
      { $group: { _id: '$year' } },
      { $sort: { _id: -1 } },
    ]);
    const yearsWithAdditionalIncome = await AdditionalIncome.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(req.userId) } },
      { $project: { year: { $year: { date: '$date', timezone: 'UTC' } } } },
      { $group: { _id: '$year' } },
      { $sort: { _id: -1 } },
    ]);
    const currentYear = new Date().getUTCFullYear();
    const availableYears = [...yearsWithExpenses, ...yearsWithSalaries, ...yearsWithAdditionalIncome].map(({ _id }) => _id);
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
    const expenses = await Expense.find({
      userId: req.userId,
      date: { $gte: start, $lt: end },
    }).sort({ date: 1, createdAt: 1 }).lean();
    const salaries = await Salary.find({
      userId: req.userId,
      startDate: { $gte: new Date(Date.UTC(year, 0, 1)), $lt: new Date(Date.UTC(year + 1, 0, 1)) },
    }).sort({ startDate: 1 }).lean();
    const additionalIncomes = await AdditionalIncome.find({
      userId: req.userId,
      date: { $gte: start, $lt: end },
    }).select('date amount paymentMethod').lean();
    const salaryAmounts = getReportSalary(salaries, year, month);
    const additionalIncomeAmounts = additionalIncomes.reduce((totals, income) => {
      totals[income.paymentMethod === 'UPI' ? 'upi' : 'cash'] += income.amount;
      return totals;
    }, { upi: 0, cash: 0 });
    const additionalIncomeTotal = additionalIncomeAmounts.upi + additionalIncomeAmounts.cash;
    const additionalIncome = { ...additionalIncomeAmounts, total: additionalIncomeTotal };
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
    const { income, savings } = calculateBalances(salaryAmounts, expenseAmounts, additionalIncomeAmounts);
    const totalSalary = salaryAmounts.upi + salaryAmounts.cash + salaryAmounts.unallocated;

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
    });
  }),
);

module.exports = router;
