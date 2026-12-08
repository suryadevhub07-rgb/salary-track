function calculateBalances(
  salaryAmounts,
  expenseAmounts,
  additionalIncomeAmounts = { upi: 0, cash: 0 },
  savingsTransferAmounts = { upi: 0, cash: 0 },
) {
  const income = {
    upi: salaryAmounts.upi + additionalIncomeAmounts.upi,
    cash: salaryAmounts.cash + additionalIncomeAmounts.cash,
    unallocated: salaryAmounts.unallocated,
  };
  income.total = income.upi + income.cash + income.unallocated;

  const savings = {
    upi: income.upi - expenseAmounts.upi - (savingsTransferAmounts.upi || 0),
    cash: income.cash - expenseAmounts.cash - (savingsTransferAmounts.cash || 0),
    unallocated: income.unallocated - expenseAmounts.unclassified,
  };
  savings.total = savings.upi + savings.cash + savings.unallocated;
  return { income, savings, available: savings };
}

module.exports = { calculateBalances };
