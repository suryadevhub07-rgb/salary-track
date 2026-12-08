const assert = require('node:assert/strict');
const test = require('node:test');
const { calculateBalances } = require('./balances');
const { computeLimitMetrics } = require('./categoryLimits');

const salaryAmounts = { upi: 8894, cash: 5500, unallocated: 0 };
const expenseAmounts = { upi: 401, cash: 200, unclassified: 0 };

test('additional UPI and Cash income is counted once without rededucting existing expenses', () => {
  const { savings } = calculateBalances(
    salaryAmounts,
    expenseAmounts,
    { upi: 1000, cash: 500 },
  );

  assert.equal(savings.upi, 9493);
  assert.equal(savings.cash, 5800);
  assert.equal(savings.total, 15293);
});

test('UPI and Cash additional income remain independent', () => {
  const upiOnly = calculateBalances(salaryAmounts, expenseAmounts, { upi: 1000, cash: 0 });
  const cashOnly = calculateBalances(salaryAmounts, expenseAmounts, { upi: 0, cash: 500 });

  assert.equal(upiOnly.savings.upi, 9493);
  assert.equal(upiOnly.savings.cash, 5300);
  assert.equal(cashOnly.savings.upi, 8493);
  assert.equal(cashOnly.savings.cash, 5800);
});

test('new expenses reduce only the matching payment-method balance', () => {
  const withNewExpenses = calculateBalances(
    salaryAmounts,
    { upi: 501, cash: 300, unclassified: 0 },
    { upi: 1000, cash: 500 },
  );

  assert.equal(withNewExpenses.savings.upi, 9393);
  assert.equal(withNewExpenses.savings.cash, 5700);
});

test('updating or removing additional income recalculates from source amounts', () => {
  const updated = calculateBalances(salaryAmounts, expenseAmounts, { upi: 2000, cash: 500 });
  const removed = calculateBalances(salaryAmounts, expenseAmounts, { upi: 0, cash: 500 });

  assert.equal(updated.savings.upi, 10493);
  assert.equal(removed.savings.upi, 8493);
  assert.equal(removed.savings.cash, 5800);
});

test('expense limit metrics include the new amount before deciding whether confirmation is required', () => {
  const metrics = computeLimitMetrics(900, 200, 1000);

  assert.equal(metrics.totalSpending, 1100);
  assert.equal(metrics.monthlyLimit, 1000);
  assert.equal(metrics.exceededAmount, 100);
  assert.equal(metrics.status, 'exceeded');
});

test('expense limit metrics distinguish the 80% warning from the exact limit', () => {
  assert.equal(computeLimitMetrics(600, 200, 1000).status, 'warning');
  assert.equal(computeLimitMetrics(900, 100, 1000).status, 'reached');
});

test('savings deposits reduce available balances while withdrawals return funds without changing expenses', () => {
  const result = calculateBalances(
    { upi: 5000, cash: 1000, unallocated: 0 },
    { upi: 0, cash: 0, unclassified: 0 },
    { upi: 0, cash: 0 },
    { upi: 500, cash: -200 },
  );

  assert.equal(result.savings.upi, 4500);
  assert.equal(result.savings.cash, 1200);
  assert.equal(result.savings.total, 5700);
});
