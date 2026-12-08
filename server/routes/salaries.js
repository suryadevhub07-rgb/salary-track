const express = require('express');
const { z } = require('zod');
const Salary = require('../models/Salary');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { PERIODS, getPeriodBounds } = require('../utils/periods');
const { getSalaryAmounts } = require('../utils/salaryAmounts');
const { withFinancialTransaction } = require('../utils/financialTransactions');

const router = express.Router();
router.use(requireAuth);

const currentSchema = z.object({
  body: z.object({}),
  query: z.object({ period: z.enum(PERIODS).optional() }),
  params: z.object({}),
});
const createSchema = z.object({
  body: z.object({
    periodType: z.enum(PERIODS),
    amount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
    upiAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
    cashAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
  }).refine(
    (body) => body.amount !== undefined || (body.upiAmount !== undefined && body.cashAmount !== undefined),
    'Enter both UPI and Cash salary amounts.',
  ),
  query: z.object({}),
  params: z.object({}),
});

async function updateUserSalary(userId, salary, periodType, session) {
  const amounts = getSalaryAmounts(salary);
  await User.updateOne(
    { _id: userId },
    {
      $set: {
        salaryAmount: amounts.total,
        upiSalaryAmount: amounts.upi,
        cashSalaryAmount: amounts.cash,
        unallocatedSalaryAmount: amounts.unallocated,
        salaryPeriod: periodType,
      },
    },
    { session },
  );
}

router.get(
  '/current',
  validate(currentSchema),
  asyncRoute(async (req, res) => {
    const user = await User.findById(req.userId).select('salaryAmount upiSalaryAmount cashSalaryAmount unallocatedSalaryAmount salaryPeriod');
    if (!user) return res.status(404).json({ message: 'User not found.' });
    const periodType = req.validated.query.period || user.salaryPeriod;
    const bounds = getPeriodBounds(periodType);
    const salary = await Salary.findOne({
      userId: req.userId,
      periodType,
      startDate: bounds.startDate,
    }).lean();
    const previousSalary = await Salary.findOne({ userId: req.userId })
      .sort({ startDate: -1 })
      .lean();
    const previousBreakdown = previousSalary
      ? getSalaryAmounts(previousSalary)
      : getSalaryAmounts(user, true);
    return res.json({
      salary,
      periodType,
      ...bounds,
      previousAmount: previousBreakdown.total,
      previousUpiAmount: previousBreakdown.upi,
      previousCashAmount: previousBreakdown.cash,
      previousUnallocatedAmount: previousBreakdown.unallocated,
      hasPreviousSalary: Boolean(previousSalary),
      needsConfirmation: !salary,
    });
  }),
);

router.post(
  '/',
  validate(createSchema),
  asyncRoute(async (req, res) => {
    const { periodType, amount, upiAmount, cashAmount } = req.validated.body;
    const salaryAmounts = upiAmount !== undefined && cashAmount !== undefined
      ? { upiAmount, cashAmount, unallocatedAmount: 0, amount: upiAmount + cashAmount }
      : { upiAmount: 0, cashAmount: 0, unallocatedAmount: amount, amount };
    const bounds = getPeriodBounds(periodType);
    const filter = { userId: req.userId, periodType, startDate: bounds.startDate };
    const result = await withFinancialTransaction(req.userId, async (session) => {
      const existing = await Salary.findOne(filter).session(session);
      if (existing) {
        await updateUserSalary(req.userId, existing, periodType, session);
        return { status: 200, body: { salary: existing, created: false } };
      }

      const salary = new Salary({ ...filter, ...bounds, ...salaryAmounts });
      await salary.save({ session });
      await updateUserSalary(req.userId, salary, periodType, session);
      return { status: 201, body: { salary, created: true } };
    });
    return res.status(result.status).json(result.body);
  }),
);

module.exports = router;
