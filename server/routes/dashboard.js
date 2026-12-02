const express = require('express');
const { z } = require('zod');
const Expense = require('../models/Expense');
const AdditionalIncome = require('../models/AdditionalIncome');
const Salary = require('../models/Salary');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { PERIODS, getPeriodBounds } = require('../utils/periods');
const { getSalaryAmounts } = require('../utils/salaryAmounts');
const { calculateBalances } = require('../utils/balances');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  validate(z.object({
    body: z.object({}),
    query: z.object({ period: z.enum(PERIODS).optional() }),
    params: z.object({}),
  })),
  asyncRoute(async (req, res) => {
    const user = await User.findById(req.userId).select('salaryAmount upiSalaryAmount cashSalaryAmount unallocatedSalaryAmount salaryPeriod username');
    if (!user) return res.status(404).json({ message: 'User not found.' });
    const periodType = req.validated.query.period || user.salaryPeriod;
    const bounds = getPeriodBounds(periodType);
    const endExclusive = new Date(bounds.endDate);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    const salary = await Salary.findOne({
      userId: req.userId,
      periodType,
      startDate: bounds.startDate,
    }).lean();
    const expenses = await Expense.find({
      userId: req.userId,
      date: { $gte: bounds.startDate, $lt: endExclusive },
    }).select('date amount category paymentMethod').lean();
    const additionalIncomes = await AdditionalIncome.find({
      userId: req.userId,
      date: { $gte: bounds.startDate, $lt: endExclusive },
    }).select('amount paymentMethod').lean();
    const totalExpenses = expenses.reduce((sum, expense) => sum + expense.amount, 0);
    const salaryAmounts = getSalaryAmounts(salary || user, !salary);
    const expenseAmounts = expenses.reduce((totals, expense) => {
      if (expense.paymentMethod === 'UPI') totals.upi += expense.amount;
      else if (expense.paymentMethod === 'Cash') totals.cash += expense.amount;
      else totals.unclassified += expense.amount;
      return totals;
    }, { upi: 0, cash: 0, unclassified: 0 });
    const additionalIncomeAmounts = additionalIncomes.reduce((totals, income) => {
      totals[income.paymentMethod === 'UPI' ? 'upi' : 'cash'] += income.amount;
      return totals;
    }, { upi: 0, cash: 0 });
    const additionalIncomeTotal = additionalIncomeAmounts.upi + additionalIncomeAmounts.cash;
    const additionalIncomeBreakdown = { ...additionalIncomeAmounts, total: additionalIncomeTotal };
    const { income, savings } = calculateBalances(salaryAmounts, expenseAmounts, additionalIncomeAmounts);
    const balance = savings.total;
    const byCategory = {};
    for (const expense of expenses) {
      byCategory[expense.category] = (byCategory[expense.category] || 0) + expense.amount;
    }
    const trend = [];
    if (periodType === 'Yearly') {
      const monthlyExpenses = Array(12).fill(0);
      for (const expense of expenses) monthlyExpenses[expense.date.getUTCMonth()] += expense.amount;
      for (let month = 0; month < 12; month += 1) {
        const monthStart = new Date(Date.UTC(bounds.startDate.getUTCFullYear(), month, 1));
        trend.push({
          label: monthStart.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
          amount: monthlyExpenses[month],
        });
      }
    } else {
      const dailyExpenses = new Map();
      for (const expense of expenses) {
        const dateKey = expense.date.toISOString().slice(0, 10);
        dailyExpenses.set(dateKey, (dailyExpenses.get(dateKey) || 0) + expense.amount);
      }
      const current = new Date(bounds.startDate);
      while (current <= bounds.endDate) {
        const dateKey = current.toISOString().slice(0, 10);
        trend.push({
          label: current.toLocaleString('en-US', { day: 'numeric', month: periodType === 'Weekly' ? 'short' : undefined, timeZone: 'UTC' }),
          amount: dailyExpenses.get(dateKey) || 0,
        });
        current.setUTCDate(current.getUTCDate() + 1);
      }
    }

    return res.json({
      username: user.username,
      periodType,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      salary: salaryAmounts.total,
      salaryBreakdown: salaryAmounts,
      additionalIncomeBreakdown,
      incomeBreakdown: income,
      totalExpenses,
      expenseBreakdown: { ...expenseAmounts, total: totalExpenses },
      balance,
      savingsBreakdown: { ...savings, total: balance },
      savingsPercentage: income.total > 0 ? (balance / income.total) * 100 : 0,
      expensesByCategory: Object.entries(byCategory).map(([category, amount]) => ({ category, amount })),
      trend,
      recentExpenses: await Expense.find({ userId: req.userId })
        .sort({ date: -1, createdAt: -1 })
        .limit(5)
        .lean(),
    });
  }),
);

module.exports = router;
