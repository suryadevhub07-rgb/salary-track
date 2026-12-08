const express = require('express');
const { z } = require('zod');
const Expense = require('../models/Expense');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { evaluateCategoryLimit } = require('../utils/categoryLimits');
const { withFinancialTransaction } = require('../utils/financialTransactions');

const router = express.Router();
router.use(requireAuth);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid expense date.');
const timezoneOffsetSchema = z.coerce.number().int().min(-840).max(840).optional();
const categorySchema = z.string().trim().min(1, 'Select or enter a category.').max(80);
const expenseFields = {
  date: dateSchema,
  timezoneOffsetMinutes: timezoneOffsetSchema,
  requestId: z.string().uuid().optional(),
  category: categorySchema,
  amount: z.coerce.number().finite().positive().max(1_000_000_000),
  paymentMethod: z.enum(['Cash', 'UPI']),
  description: z.string().trim().max(240).optional().default(''),
};
const createSchema = z.object({
  body: z.object({
    ...expenseFields,
    allowLimitExceeded: z.boolean().optional(),
  }),
  query: z.object({}),
  params: z.object({}),
});
const checkLimitSchema = z.object({
  body: z.object({
    date: dateSchema,
    timezoneOffsetMinutes: timezoneOffsetSchema,
    category: categorySchema,
    amount: z.coerce.number().finite().positive().max(1_000_000_000),
    excludeExpenseId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  }),
  query: z.object({}),
  params: z.object({}),
});
const updateSchema = z.object({
  body: z.object({
    date: dateSchema.optional(),
    timezoneOffsetMinutes: timezoneOffsetSchema,
    category: categorySchema.optional(),
    amount: z.coerce.number().finite().positive().max(1_000_000_000).optional(),
    paymentMethod: z.enum(['Cash', 'UPI']).optional(),
    description: z.string().trim().max(240).optional(),
    allowLimitExceeded: z.boolean().optional(),
  }).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.'),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid expense.') }),
});
const listSchema = z.object({
  body: z.object({}),
  query: z.object({
    start: dateSchema.optional(),
    end: dateSchema.optional(),
    category: z.string().trim().max(80).optional(),
    paymentMethod: z.enum(['Cash', 'UPI']).optional(),
    search: z.string().trim().max(120).optional(),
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

function matchesExpenseRequest(existing, input, date) {
  return existing.date.getTime() === date.getTime()
    && existing.category === input.category
    && existing.amount === input.amount
    && existing.paymentMethod === input.paymentMethod
    && existing.description === (input.description || '');
}

router.get(
  '/',
  validate(listSchema),
  asyncRoute(async (req, res) => {
    const { start, end, category, paymentMethod, search } = req.validated.query;
    const filter = { userId: req.userId };
    if (start || end) {
      filter.date = {};
      if (start) filter.date.$gte = parseDate(start, 0, false);
      if (end) filter.date.$lte = parseDate(end, 0, false);
    }
    if (category) {
      filter.category = new RegExp(`^${category.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    }
    if (paymentMethod) {
      filter.paymentMethod = paymentMethod;
    }
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ category: regex }, { description: regex }, { paymentMethod: regex }];
    }
    const expenses = await Expense.find(filter).sort({ date: -1, createdAt: -1 }).lean();
    return res.json({ expenses });
  }),
);

router.post(
  '/check-limit',
  validate(checkLimitSchema),
  asyncRoute(async (req, res) => {
    const { date, timezoneOffsetMinutes = 0, category, amount, excludeExpenseId } = req.validated.body;
    const parsedDate = parseDate(date, timezoneOffsetMinutes);
    const limitStatus = await evaluateCategoryLimit(req.userId, category, amount, parsedDate, excludeExpenseId);
    return res.json({ limitStatus });
  }),
);

router.post(
  '/',
  validate(createSchema),
  asyncRoute(async (req, res) => {
    const {
      timezoneOffsetMinutes = 0,
      allowLimitExceeded,
      requestId,
      ...input
    } = req.validated.body;
    const parsedDate = parseDate(input.date, timezoneOffsetMinutes);
    const result = await withFinancialTransaction(req.userId, async (session) => {
      if (requestId) {
        const existing = await Expense.findOne({ userId: req.userId, requestId }).session(session);
        if (existing) {
          if (!matchesExpenseRequest(existing, input, parsedDate)) {
            throw Object.assign(new Error('This request ID has already been used for a different expense.'), { status: 409 });
          }
          const limitStatus = await evaluateCategoryLimit(
            req.userId,
            existing.category,
            0,
            existing.date,
            null,
            session,
          );
          return { status: 200, body: { expense: existing, created: false, limitStatus } };
        }
      }

      const limitStatus = await evaluateCategoryLimit(
        req.userId,
        input.category,
        input.amount,
        parsedDate,
        null,
        session,
      );
      if (limitStatus.status === 'exceeded' && !allowLimitExceeded) {
        throw Object.assign(
          new Error('This expense exceeds the monthly category limit. Confirm to save it.'),
          {
            status: 409,
            response: { limitStatus, requiresConfirmation: true },
          },
        );
      }
      const expense = new Expense({
        ...input,
        ...(requestId ? { requestId } : {}),
        date: parsedDate,
        userId: req.userId,
      });
      await expense.save({ session });
      return { status: 201, body: { expense, created: true, limitStatus } };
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
    const allowLimitExceeded = updates.allowLimitExceeded;
    delete updates.timezoneOffsetMinutes;
    delete updates.allowLimitExceeded;
    if (updates.date) updates.date = parseDate(updates.date, timezoneOffsetMinutes);
    const result = await withFinancialTransaction(req.userId, async (session) => {
      const existing = await Expense.findOne({
        _id: req.validated.params.id,
        userId: req.userId,
      }).session(session).lean();
      if (!existing) throw Object.assign(new Error('Expense not found.'), { status: 404 });

      const category = updates.category || existing.category;
      const expenseDate = updates.date || existing.date;
      const amount = updates.amount === undefined ? existing.amount : updates.amount;
      const limitStatus = await evaluateCategoryLimit(
        req.userId,
        category,
        amount,
        expenseDate,
        existing._id,
        session,
      );
      if (limitStatus.status === 'exceeded' && !allowLimitExceeded) {
        throw Object.assign(
          new Error('This expense exceeds the monthly category limit. Confirm to save it.'),
          {
            status: 409,
            response: { limitStatus, requiresConfirmation: true },
          },
        );
      }

      const expense = await Expense.findOneAndUpdate(
        { _id: req.validated.params.id, userId: req.userId },
        { $set: updates },
        { new: true, runValidators: true, session },
      );
      if (!expense) throw Object.assign(new Error('Expense not found.'), { status: 404 });
      return { expense, limitStatus };
    });
    return res.json(result);
  }),
);

router.delete(
  '/:id',
  validate(idSchema),
  asyncRoute(async (req, res) => {
    await withFinancialTransaction(req.userId, async (session) => {
      const deleted = await Expense.findOneAndDelete({
        _id: req.validated.params.id,
        userId: req.userId,
      }, { session });
      if (!deleted) throw Object.assign(new Error('Expense not found.'), { status: 404 });
      return deleted;
    });
    return res.json({ message: 'Expense deleted.' });
  }),
);

module.exports = router;
