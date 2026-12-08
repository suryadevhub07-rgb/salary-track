const AdditionalIncome = require('../models/AdditionalIncome');
const Expense = require('../models/Expense');
const Salary = require('../models/Salary');
const SavingsGoal = require('../models/SavingsGoal');
const SavingsTransaction = require('../models/SavingsTransaction');
const User = require('../models/User');
const { calculateBalances } = require('./balances');
const { getPeriodBounds } = require('./periods');
const { getSalaryAmounts } = require('./salaryAmounts');

/**
 * Computes period income, expenses, goal savings transfers, and available
 * UPI/Cash balances for a user without modifying any persisted records.
 */
async function getPeriodFinancialState(
  userId,
  requestedPeriodType,
  referenceDate = new Date(),
  excludeSavingsTransactionId = null,
  session = null,
) {
  const userQuery = User.findById(userId).select(
    'salaryAmount upiSalaryAmount cashSalaryAmount unallocatedSalaryAmount salaryPeriod username',
  );
  if (session) userQuery.session(session);
  const user = await userQuery;
  if (!user) return null;

  const periodType = requestedPeriodType || user.salaryPeriod;
  const bounds = getPeriodBounds(periodType, referenceDate);
  const endExclusive = new Date(bounds.endDate);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

  const savingsTransactionFilter = {
    userId,
    date: { $gte: bounds.startDate, $lt: endExclusive },
  };
  if (excludeSavingsTransactionId) {
    savingsTransactionFilter._id = { $ne: excludeSavingsTransactionId };
  }

  const salaryQuery = Salary.findOne({ userId, periodType, startDate: bounds.startDate }).lean();
  const expensesQuery = Expense.find({
      userId,
      date: { $gte: bounds.startDate, $lt: endExclusive },
    }).select('date amount category paymentMethod description').lean();
  const additionalIncomesQuery = AdditionalIncome.find({
      userId,
      date: { $gte: bounds.startDate, $lt: endExclusive },
    }).select('date amount paymentMethod').lean();
  const savingsTransactionsQuery = SavingsTransaction.find(savingsTransactionFilter)
      .select('amount type paymentMethod date goalId goalName note')
      .lean();
  const goalsQuery = SavingsGoal.find({ userId }).sort({ createdAt: -1 }).lean();
  if (session) {
    salaryQuery.session(session);
    expensesQuery.session(session);
    additionalIncomesQuery.session(session);
    savingsTransactionsQuery.session(session);
    goalsQuery.session(session);
  }
  const [salary, expenses, additionalIncomes, savingsTransactions, goals] = await Promise.all([
    salaryQuery,
    expensesQuery,
    additionalIncomesQuery,
    savingsTransactionsQuery,
    goalsQuery,
  ]);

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

  const savingsTransferAmounts = savingsTransactions.reduce((totals, tx) => {
    const key = tx.paymentMethod === 'UPI' ? 'upi' : 'cash';
    totals[key] += tx.type === 'deposit' ? tx.amount : -tx.amount;
    return totals;
  }, { upi: 0, cash: 0 });

  const { income, savings: available } = calculateBalances(
    salaryAmounts,
    expenseAmounts,
    additionalIncomeAmounts,
    savingsTransferAmounts,
  );

  const totalGoalSaved = goals.reduce((sum, goal) => sum + Number(goal.savedAmount || 0), 0);
  const totalGoalTarget = goals.reduce((sum, goal) => sum + Number(goal.targetAmount || 0), 0);
  const periodDeposits = savingsTransactions
    .filter((tx) => tx.type === 'deposit')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const periodWithdrawals = savingsTransactions
    .filter((tx) => tx.type === 'withdraw')
    .reduce((sum, tx) => sum + tx.amount, 0);

  return {
    user,
    periodType,
    bounds,
    endExclusive,
    salaryAmounts,
    expenseAmounts,
    additionalIncomeAmounts,
    savingsTransferAmounts,
    income,
    available,
    expenses,
    additionalIncomes,
    savingsTransactions,
    goals,
    totalGoalSaved,
    totalGoalTarget,
    periodNetSaved: periodDeposits - periodWithdrawals,
  };
}

module.exports = { getPeriodFinancialState };
