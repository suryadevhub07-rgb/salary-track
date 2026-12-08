const express = require('express');
const { z } = require('zod');
const AdditionalIncome = require('../models/AdditionalIncome');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { withFinancialTransaction } = require('../utils/financialTransactions');

const router = express.Router();
router.use(requireAuth);

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid income date.');
const timezoneOffsetSchema = z.coerce.number().int().min(-840).max(840).optional();
const incomeFields = {
  date: dateSchema,
  timezoneOffsetMinutes: timezoneOffsetSchema,
  amount: z.coerce.number().finite().positive().max(1_000_000_000),
  paymentMethod: z.enum(['Cash', 'UPI']),
};
const createSchema = z.object({
  body: z.object({
    ...incomeFields,
    requestId: z.string().uuid(),
  }),
  query: z.object({}),
  params: z.object({}),
});
const updateSchema = z.object({
  body: z.object({
    date: dateSchema.optional(),
    timezoneOffsetMinutes: timezoneOffsetSchema,
    amount: z.coerce.number().finite().positive().max(1_000_000_000).optional(),
    paymentMethod: z.enum(['Cash', 'UPI']).optional(),
  }).refine((value) => Object.keys(value).some((key) => key !== 'timezoneOffsetMinutes'), 'Provide at least one field to update.'),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid additional income transaction.') }),
});
const idSchema = z.object({
  body: z.object({}),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid additional income transaction.') }),
});

function parseDate(date, timezoneOffsetMinutes = 0, rejectFuture = true) {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw Object.assign(new Error('Enter a valid income date.'), { status: 400 });
  }
  const localToday = new Date(Date.now() - timezoneOffsetMinutes * 60_000).toISOString().slice(0, 10);
  if (rejectFuture && date > localToday) {
    throw Object.assign(new Error('Income date cannot be in the future.'), { status: 400 });
  }
  return parsed;
}

const listSchema = z.object({
  body: z.object({}),
  query: z.object({
    start: dateSchema.optional(),
    end: dateSchema.optional(),
    paymentMethod: z.enum(['Cash', 'UPI']).optional(),
  }).refine((query) => !query.start || !query.end || query.start <= query.end, 'The start date must be before the end date.'),
  params: z.object({}),
});

router.get(
  '/',
  validate(listSchema),
  asyncRoute(async (req, res) => {
    const { start, end, paymentMethod } = req.validated.query;
    const filter = { userId: req.userId };
    if (start || end) {
      filter.date = {};
      if (start) filter.date.$gte = parseDate(start, 0, false);
      if (end) filter.date.$lte = parseDate(end, 0, false);
    }
    if (paymentMethod) filter.paymentMethod = paymentMethod;
    const incomes = await AdditionalIncome.find(filter)
      .sort({ date: -1, createdAt: -1 })
      .lean();
    return res.json({ incomes });
  }),
);

router.post(
  '/',
  validate(createSchema),
  asyncRoute(async (req, res) => {
    const { timezoneOffsetMinutes = 0, ...input } = req.validated.body;
    const date = parseDate(input.date, timezoneOffsetMinutes);
    const filter = { userId: req.userId, requestId: input.requestId };
    const result = await withFinancialTransaction(req.userId, async (session) => {
      const existing = await AdditionalIncome.findOne(filter).session(session);
      if (existing) {
        const requestMatches = existing.date.getTime() === date.getTime()
          && existing.amount === input.amount
          && existing.paymentMethod === input.paymentMethod;
        if (!requestMatches) {
          throw Object.assign(new Error('This request ID has already been used for different income.'), { status: 409 });
        }
        return { status: 200, body: { income: existing, created: false } };
      }

      const income = new AdditionalIncome({
        ...input,
        date,
        userId: req.userId,
      });
      await income.save({ session });
      return { status: 201, body: { income, created: true } };
    });
    return res.status(result.status).json(result.body);
  }),
);

router.patch(
  '/:id',
  validate(updateSchema),
  asyncRoute(async (req, res) => {
    const updates = { ...req.validated.body };
    const timezoneOffsetMinutes = updates.timezoneOffsetMinutes || 0;
    delete updates.timezoneOffsetMinutes;
    if (updates.date) updates.date = parseDate(updates.date, timezoneOffsetMinutes);
    const income = await withFinancialTransaction(req.userId, async (session) => {
      const updated = await AdditionalIncome.findOneAndUpdate(
        { _id: req.validated.params.id, userId: req.userId },
        { $set: updates },
        { new: true, runValidators: true, session },
      );
      if (!updated) {
        throw Object.assign(new Error('Additional income transaction not found.'), { status: 404 });
      }
      return updated;
    });
    return res.json({ income });
  }),
);

router.delete(
  '/:id',
  validate(idSchema),
  asyncRoute(async (req, res) => {
    await withFinancialTransaction(req.userId, async (session) => {
      const deleted = await AdditionalIncome.findOneAndDelete({
        _id: req.validated.params.id,
        userId: req.userId,
      }, { session });
      if (!deleted) {
        throw Object.assign(new Error('Additional income transaction not found.'), { status: 404 });
      }
    });
    return res.json({ message: 'Additional income transaction deleted.' });
  }),
);

module.exports = router;
