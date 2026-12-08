const express = require('express');
const { z } = require('zod');
const AdditionalIncome = require('../models/AdditionalIncome');
const Expense = require('../models/Expense');
const Salary = require('../models/Salary');
const SavingsTransaction = require('../models/SavingsTransaction');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { getMonthlyCategorySummary } = require('../utils/categoryLimits');
const { getPeriodFinancialState } = require('../utils/periodBalances');
const { PERIODS } = require('../utils/periods');
const { getSalaryAmounts } = require('../utils/salaryAmounts');

const router = express.Router();
router.use(requireAuth);

async function buildSixMonthComparison(userId, fallbackSalary) {
  const now = new Date();
  const months = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    months.push({
      offset,
      start,
      end,
      key: start.toISOString().slice(0, 7),
      label: start.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
    });
  }

  const rangeStart = months[0].start;
  const rangeEnd = months[months.length - 1].end;

  const [expenses, incomes, salaries, savingsTxs] = await Promise.all([
    Expense.find({ userId, date: { $gte: rangeStart, $lt: rangeEnd } }).select('date amount').lean(),
    AdditionalIncome.find({ userId, date: { $gte: rangeStart, $lt: rangeEnd } }).select('date amount').lean(),
    Salary.find({ userId, periodType: 'Monthly', startDate: { $gte: rangeStart, $lt: rangeEnd } }).lean(),
    SavingsTransaction.find({ userId, date: { $gte: rangeStart, $lt: rangeEnd } }).select('date type amount').lean(),
  ]);

  const salaryMap = new Map();
  for (const sal of salaries) {
    salaryMap.set(sal.startDate.toISOString().slice(0, 7), getSalaryAmounts(sal).total);
  }

  return months.map((m) => {
    const monthExpenses = expenses
      .filter((e) => e.date >= m.start && e.date < m.end)
      .reduce((sum, e) => sum + e.amount, 0);
    const monthAdditional = incomes
      .filter((i) => i.date >= m.start && i.date < m.end)
      .reduce((sum, i) => sum + i.amount, 0);
    const monthSalary = salaryMap.has(m.key) ? salaryMap.get(m.key) : (m.offset === 0 ? fallbackSalary : 0);
    const monthGoalSaved = savingsTxs
      .filter((t) => t.date >= m.start && t.date < m.end)
      .reduce((sum, t) => sum + (t.type === 'deposit' ? t.amount : -t.amount), 0);
    const monthIncome = monthSalary + monthAdditional;
    return {
      month: m.key,
      label: m.label,
      income: monthIncome,
      expenses: monthExpenses,
      savings: monthGoalSaved,
    };
  });
}

router.get(
  '/',
  validate(z.object({
    body: z.object({}),
    query: z.object({ period: z.enum(PERIODS).optional() }),
    params: z.object({}),
  })),
  asyncRoute(async (req, res) => {
    const state = await getPeriodFinancialState(req.userId, req.validated.query.period);
    if (!state) return res.status(404).json({ message: 'User not found.' });

    const {
      user,
      periodType,
      bounds,
      salaryAmounts,
      expenseAmounts,
      additionalIncomeAmounts,
      income,
      available,
      expenses,
      goals,
      totalGoalSaved,
      totalGoalTarget,
      periodNetSaved,
    } = state;

    const totalExpenses = expenseAmounts.upi + expenseAmounts.cash + expenseAmounts.unclassified;
    const additionalIncomeTotal = additionalIncomeAmounts.upi + additionalIncomeAmounts.cash;
    const additionalIncomeBreakdown = { ...additionalIncomeAmounts, total: additionalIncomeTotal };
    const balance = available.total;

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

    const now = new Date();
    const [recentExpenses, recentIncomes, recentSavingsTxs, categorySummary, monthlyIncomeVsExpense] = await Promise.all([
      Expense.find({ userId: req.userId }).sort({ date: -1, createdAt: -1 }).limit(6).lean(),
      AdditionalIncome.find({ userId: req.userId }).sort({ date: -1, createdAt: -1 }).limit(4).lean(),
      SavingsTransaction.find({ userId: req.userId }).sort({ date: -1, createdAt: -1 }).limit(4).lean(),
      getMonthlyCategorySummary(req.userId, now.getUTCFullYear(), now.getUTCMonth() + 1),
      buildSixMonthComparison(req.userId, salaryAmounts.total),
    ]);

    const recentTransactions = [
      ...recentExpenses.map((item) => ({
        _id: item._id,
        kind: 'expense',
        title: item.category,
        subtitle: item.description || 'Expense',
        amount: item.amount,
        paymentMethod: item.paymentMethod || 'Unclassified',
        date: item.date,
        createdAt: item.createdAt,
      })),
      ...recentIncomes.map((item) => ({
        _id: item._id,
        kind: 'income',
        title: 'Additional Income',
        subtitle: `${item.paymentMethod} deposit`,
        amount: item.amount,
        paymentMethod: item.paymentMethod,
        date: item.date,
        createdAt: item.createdAt,
      })),
      ...recentSavingsTxs.map((item) => ({
        _id: item._id,
        kind: item.type === 'deposit' ? 'savings_deposit' : 'savings_withdraw',
        title: item.goalName,
        subtitle: item.type === 'deposit' ? 'Saved to goal' : 'Withdrawn from goal',
        amount: item.amount,
        paymentMethod: item.paymentMethod,
        date: item.date,
        createdAt: item.createdAt,
      })),
    ]
      .sort((a, b) => new Date(b.date) - new Date(a.date) || new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 8);

    const formattedGoals = goals.map((goal) => ({
      ...goal,
      remainingAmount: Math.max(0, goal.targetAmount - goal.savedAmount),
      percentage: goal.targetAmount > 0 ? Math.min(100, (goal.savedAmount / goal.targetAmount) * 100) : 0,
      completed: goal.savedAmount >= goal.targetAmount,
    }));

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
      savingsBreakdown: { ...available, total: balance },
      savingsPercentage: income.total > 0 ? (balance / income.total) * 100 : 0,
      expensesByCategory: Object.entries(byCategory).map(([category, amount]) => ({ category, amount })),
      trend,
      recentExpenses: recentExpenses.slice(0, 5),
      recentTransactions,
      goalSavings: {
        totalSaved: totalGoalSaved,
        totalTarget: totalGoalTarget,
        remaining: Math.max(0, totalGoalTarget - totalGoalSaved),
        percentage: totalGoalTarget > 0 ? Math.min(100, (totalGoalSaved / totalGoalTarget) * 100) : 0,
        goalCount: formattedGoals.length,
        periodNetSaved,
        goals: formattedGoals.slice(0, 4),
      },
      categoryLimits: categorySummary.categories.filter((c) => c.monthlyLimit > 0 || c.spent > 0),
      monthlyIncomeVsExpense,
    });
  }),
);

module.exports = router;
