const Expense = require('../models/Expense');
const ExpenseCategory = require('../models/ExpenseCategory');

function normalizeCategoryName(name = '') {
  return String(name).trim().toLowerCase();
}

function getMonthBounds(year, month) {
  const start = new Date(Date.UTC(year, month - 1, 1));
  const endExclusive = new Date(Date.UTC(year, month, 1));
  return { start, endExclusive };
}

async function ensureDefaultCategories(userId) {
  const count = await ExpenseCategory.countDocuments({ userId });
  if (count > 0) return;

  const docs = Expense.defaultCategories.map((name) => ({
    userId,
    name,
    normalizedName: normalizeCategoryName(name),
    monthlyLimit: 0,
    isDefault: true,
  }));

  try {
    await ExpenseCategory.insertMany(docs, { ordered: false });
  } catch (error) {
    if (error.code !== 11000 && !error.writeErrors) throw error;
  }
}

function computeLimitMetrics(existingSpent, newSpending, monthlyLimit) {
  const totalSpending = existingSpent + newSpending;
  const limit = Number(monthlyLimit || 0);
  const hasLimit = limit > 0;
  const percentage = hasLimit ? (totalSpending / limit) * 100 : 0;
  const remaining = hasLimit ? Math.max(0, limit - totalSpending) : 0;
  const exceededAmount = hasLimit ? Math.max(0, totalSpending - limit) : 0;

  let status = 'no_limit';
  if (hasLimit) {
    if (totalSpending > limit) status = 'exceeded';
    else if (totalSpending === limit) status = 'reached';
    else if (percentage >= 80) status = 'warning';
    else status = 'ok';
  }

  return {
    hasLimit,
    existingSpent,
    newSpending,
    totalSpending,
    monthlyLimit: limit,
    remaining,
    exceededAmount,
    percentage,
    status,
  };
}

async function evaluateCategoryLimit(
  userId,
  categoryName,
  newAmount,
  expenseDate,
  excludeExpenseId = null,
  session = null,
) {
  const normalized = normalizeCategoryName(categoryName);
  const year = expenseDate.getUTCFullYear();
  const month = expenseDate.getUTCMonth() + 1;
  const { start, endExclusive } = getMonthBounds(year, month);

  const expenseFilter = {
    userId,
    date: { $gte: start, $lt: endExclusive },
  };
  if (excludeExpenseId) {
    expenseFilter._id = { $ne: excludeExpenseId };
  }

  const categoryQuery = ExpenseCategory.findOne({ userId, normalizedName: normalized }).lean();
  const expenseQuery = Expense.find(expenseFilter).select('category amount').lean();
  if (session) {
    categoryQuery.session(session);
    expenseQuery.session(session);
  }
  const [categoryDoc, monthExpenses] = await Promise.all([categoryQuery, expenseQuery]);

  const existingSpent = monthExpenses.reduce((sum, item) => (
    normalizeCategoryName(item.category) === normalized ? sum + Number(item.amount || 0) : sum
  ), 0);

  return {
    category: categoryDoc?.name || String(categoryName).trim(),
    year,
    month,
    ...computeLimitMetrics(existingSpent, Number(newAmount || 0), categoryDoc?.monthlyLimit || 0),
  };
}

async function getMonthlyCategorySummary(userId, year, month) {
  await ensureDefaultCategories(userId);
  const { start, endExclusive } = getMonthBounds(year, month);

  const [categoryDocs, monthExpenses] = await Promise.all([
    ExpenseCategory.find({ userId }).sort({ isDefault: -1, name: 1 }).lean(),
    Expense.find({ userId, date: { $gte: start, $lt: endExclusive } })
      .select('category amount paymentMethod')
      .lean(),
  ]);

  const spentMap = new Map();
  const displayNameMap = new Map();
  for (const expense of monthExpenses) {
    const key = normalizeCategoryName(expense.category);
    if (!displayNameMap.has(key)) displayNameMap.set(key, expense.category);
    const current = spentMap.get(key) || { total: 0, upi: 0, cash: 0, count: 0 };
    current.total += Number(expense.amount || 0);
    if (expense.paymentMethod === 'UPI') current.upi += Number(expense.amount || 0);
    else if (expense.paymentMethod === 'Cash') current.cash += Number(expense.amount || 0);
    current.count += 1;
    spentMap.set(key, current);
  }

  const configuredKeys = new Set();
  const categories = categoryDocs.map((doc) => {
    configuredKeys.add(doc.normalizedName);
    const spentStats = spentMap.get(doc.normalizedName) || { total: 0, upi: 0, cash: 0, count: 0 };
    const metrics = computeLimitMetrics(spentStats.total, 0, doc.monthlyLimit);
    return {
      _id: doc._id,
      name: doc.name,
      monthlyLimit: doc.monthlyLimit,
      isDefault: doc.isDefault,
      spent: spentStats.total,
      upiSpent: spentStats.upi,
      cashSpent: spentStats.cash,
      count: spentStats.count,
      remaining: metrics.remaining,
      exceededAmount: metrics.exceededAmount,
      percentage: metrics.percentage,
      status: metrics.status,
    };
  });

  const extraSpentCategories = [];
  for (const [key, spentStats] of spentMap.entries()) {
    if (!configuredKeys.has(key)) {
      extraSpentCategories.push({
        name: displayNameMap.get(key) || key,
        spent: spentStats.total,
        upiSpent: spentStats.upi,
        cashSpent: spentStats.cash,
        count: spentStats.count,
      });
    }
  }

  return {
    year,
    month,
    categories,
    extraSpentCategories,
    presets: Expense.categories,
  };
}

module.exports = {
  normalizeCategoryName,
  getMonthBounds,
  ensureDefaultCategories,
  computeLimitMetrics,
  evaluateCategoryLimit,
  getMonthlyCategorySummary,
};
