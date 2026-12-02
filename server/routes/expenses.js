const express = require('express');
const { z } = require('zod');
const Expense = require('../models/Expense');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');

const router = express.Router();
router.use(requireAuth);
const categories = require('../models/Expense').categories;
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid expense date.');
const timezoneOffsetSchema = z.coerce.number().int().min(-840).max(840).optional();
const expenseFields = {
  date: dateSchema,
  timezoneOffsetMinutes: timezoneOffsetSchema,
  category: z.enum(categories),
  amount: z.coerce.number().finite().positive().max(1_000_000_000),
  paymentMethod: z.enum(['Cash', 'UPI']),
  description: z.string().trim().max(240).optional().default(''),
};
const createSchema = z.object({
  body: z.object(expenseFields),
  query: z.object({}),
  params: z.object({}),
});
const updateSchema = z.object({
  body: z.object({
    date: dateSchema.optional(),
    timezoneOffsetMinutes: timezoneOffsetSchema,
    category: z.enum(categories).optional(),
    amount: z.coerce.number().finite().positive().max(1_000_000_000).optional(),
    paymentMethod: z.enum(['Cash', 'UPI']).optional(),
    description: z.string().trim().max(240).optional(),
  }).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.'),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid expense.') }),
});
const listSchema = z.object({
  body: z.object({}),
  query: z.object({
    start: dateSchema.optional(),
    end: dateSchema.optional(),
  }).refine((query) => !query.start || !query.end || query.start <= query.end, 'The start date must be before the end date.'),
  params: z.object({}),
});
const idSchema = z.object({
  body: z.object({}),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid expense.') }),
});

function parseDate(date, timezoneOffsetMinutes = 0, rejectFuture = true) {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw Object.assign(new Error('Enter a valid expense date.'), { status: 400 });
  }
  const localToday = new Date(Date.now() - timezoneOffsetMinutes * 60_000).toISOString().slice(0, 10);
  if (rejectFuture && date > localToday) {
    throw Object.assign(new Error('Expense date cannot be in the future.'), { status: 400 });
  }
  return parsed;
}

router.get(
  '/',
  validate(listSchema),
  asyncRoute(async (req, res) => {
    const { start, end } = req.validated.query;
    const filter = { userId: req.userId };
    if (start || end) {
      filter.date = {};
      if (start) filter.date.$gte = parseDate(start, 0, false);
      if (end) filter.date.$lte = parseDate(end, 0, false);
    }
    const expenses = await Expense.find(filter).sort({ date: -1, createdAt: -1 }).limit(500).lean();
    return res.json({ expenses });
  }),
);

router.post(
  '/',
  validate(createSchema),
  asyncRoute(async (req, res) => {
    const { timezoneOffsetMinutes = 0, ...input } = req.validated.body;
    const expense = await Expense.create({
      ...input,
      date: parseDate(input.date, timezoneOffsetMinutes),
      userId: req.userId,
    });
    return res.status(201).json({ expense });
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
    const expense = await Expense.findOneAndUpdate(
      { _id: req.validated.params.id, userId: req.userId },
      { $set: updates },
      { new: true, runValidators: true },
    );
    if (!expense) return res.status(404).json({ message: 'Expense not found.' });
    return res.json({ expense });
  }),
);

router.delete(
  '/:id',
  validate(idSchema),
  asyncRoute(async (req, res) => {
    const expense = await Expense.findOneAndDelete({
      _id: req.validated.params.id,
      userId: req.userId,
    });
    if (!expense) return res.status(404).json({ message: 'Expense not found.' });
    return res.json({ message: 'Expense deleted.' });
  }),
);

module.exports = router;
