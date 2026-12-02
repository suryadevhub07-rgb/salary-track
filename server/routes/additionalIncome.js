const express = require('express');
const { z } = require('zod');
const AdditionalIncome = require('../models/AdditionalIncome');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');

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

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const incomes = await AdditionalIncome.find({ userId: req.userId })
      .sort({ date: -1, createdAt: -1 })
      .limit(500)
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
    const existing = await AdditionalIncome.findOne(filter);
    if (existing) return res.json({ income: existing, created: false });

    try {
      const income = await AdditionalIncome.create({
        ...input,
        date,
        userId: req.userId,
      });
      return res.status(201).json({ income, created: true });
    } catch (error) {
      if (error.code === 11000) {
        const income = await AdditionalIncome.findOne(filter);
        if (income) return res.json({ income, created: false });
      }
      throw error;
    }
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
    const income = await AdditionalIncome.findOneAndUpdate(
      { _id: req.validated.params.id, userId: req.userId },
      { $set: updates },
      { new: true, runValidators: true },
    );
    if (!income) return res.status(404).json({ message: 'Additional income transaction not found.' });
    return res.json({ income });
  }),
);

router.delete(
  '/:id',
  validate(idSchema),
  asyncRoute(async (req, res) => {
    const income = await AdditionalIncome.findOneAndDelete({
      _id: req.validated.params.id,
      userId: req.userId,
    });
    if (!income) return res.status(404).json({ message: 'Additional income transaction not found.' });
    return res.json({ message: 'Additional income transaction deleted.' });
  }),
);

module.exports = router;
