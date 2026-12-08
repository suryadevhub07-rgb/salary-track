const crypto = require('node:crypto');
const express = require('express');
const { z } = require('zod');
const SavingsGoal = require('../models/SavingsGoal');
const SavingsTransaction = require('../models/SavingsTransaction');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { getPeriodFinancialState } = require('../utils/periodBalances');
const { withFinancialTransaction } = require('../utils/financialTransactions');

const router = express.Router();
router.use(requireAuth);

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid savings date.');
const timezoneOffsetSchema = z.coerce.number().int().min(-840).max(840).optional();

const createGoalSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Enter a goal name.').max(80),
    targetAmount: z.coerce.number().finite().positive().max(1_000_000_000),
    note: z.string().trim().max(200).optional().default(''),
  }),
  query: z.object({}),
  params: z.object({}),
});

const updateGoalSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Enter a goal name.').max(80).optional(),
    targetAmount: z.coerce.number().finite().positive().max(1_000_000_000).optional(),
    note: z.string().trim().max(200).optional(),
  }).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.'),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid savings goal.') }),
});

const idSchema = z.object({
  body: z.object({}),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid savings goal.') }),
});

const transactionSchema = z.object({
  body: z.object({
    type: z.enum(['deposit', 'withdraw']),
    amount: z.coerce.number().finite().positive().max(1_000_000_000),
    paymentMethod: z.enum(['UPI', 'Cash']),
    date: dateSchema.optional(),
    timezoneOffsetMinutes: timezoneOffsetSchema,
    note: z.string().trim().max(200).optional().default(''),
    requestId: z.string().uuid().optional(),
  }),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid savings goal.') }),
});

const updateTransactionSchema = z.object({
  body: z.object({
    type: z.enum(['deposit', 'withdraw']).optional(),
    amount: z.coerce.number().finite().positive().max(1_000_000_000).optional(),
    paymentMethod: z.enum(['UPI', 'Cash']).optional(),
    date: dateSchema.optional(),
    timezoneOffsetMinutes: timezoneOffsetSchema,
    note: z.string().trim().max(200).optional(),
  }).refine((value) => Object.keys(value).some((key) => key !== 'timezoneOffsetMinutes'), 'Provide at least one field to update.'),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid savings transaction.') }),
});

const transactionIdSchema = z.object({
  body: z.object({}),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid savings transaction.') }),
});

function parseDate(dateStr, timezoneOffsetMinutes = 0) {
  const effective = dateStr || new Date(Date.now() - timezoneOffsetMinutes * 60_000).toISOString().slice(0, 10);
  const parsed = new Date(`${effective}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== effective) {
    throw Object.assign(new Error('Enter a valid date.'), { status: 400 });
  }
  const localToday = new Date(Date.now() - timezoneOffsetMinutes * 60_000).toISOString().slice(0, 10);
  if (effective > localToday) {
    throw Object.assign(new Error('Savings date cannot be in the future.'), { status: 400 });
  }
  return parsed;
}

function signedSavingsAmount(type, amount) {
  return type === 'deposit' ? amount : -amount;
}

async function setGoalSavedAmount(userId, goal, savedAmount, session) {
  const completedAt = savedAmount >= goal.targetAmount
    ? (goal.completedAt || new Date())
    : null;
  const updatedGoal = await SavingsGoal.findOneAndUpdate(
    { _id: goal._id, userId, savedAmount: goal.savedAmount },
    { $set: { savedAmount, completedAt } },
    { new: true, runValidators: true, session },
  );
  if (!updatedGoal) {
    throw Object.assign(new Error('This savings goal changed. Refresh and try again.'), { status: 409 });
  }
  return updatedGoal;
}

function formatGoal(goal) {
  const target = Number(goal.targetAmount || 0);
  const saved = Number(goal.savedAmount || 0);
  const remaining = Math.max(0, target - saved);
  const percentage = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
  return {
    ...goal,
    remainingAmount: remaining,
    percentage,
    completed: saved >= target,
  };
}

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const [state, transactions] = await Promise.all([
      getPeriodFinancialState(req.userId),
      SavingsTransaction.find({ userId: req.userId }).sort({ date: -1, createdAt: -1 }).lean(),
    ]);
    if (!state) return res.status(404).json({ message: 'User not found.' });

    const goals = state.goals.map(formatGoal);
    const totalSaved = state.totalGoalSaved;
    const totalTarget = state.totalGoalTarget;
    const remaining = Math.max(0, totalTarget - totalSaved);
    const percentage = totalTarget > 0 ? Math.min(100, (totalSaved / totalTarget) * 100) : 0;

    return res.json({
      goals,
      transactions,
      summary: {
        totalSaved,
        totalTarget,
        remaining,
        percentage,
        goalCount: goals.length,
        completedCount: goals.filter((goal) => goal.completed).length,
      },
      availableBalances: state.available,
    });
  }),
);

router.post(
  '/goals',
  validate(createGoalSchema),
  asyncRoute(async (req, res) => {
    const goal = await withFinancialTransaction(req.userId, async (session) => {
      const newGoal = new SavingsGoal({
        userId: req.userId,
        name: req.validated.body.name.trim(),
        targetAmount: Number(req.validated.body.targetAmount),
        savedAmount: 0,
        note: req.validated.body.note || '',
        completedAt: null,
      });
      await newGoal.save({ session });
      return formatGoal(newGoal.toObject());
    });
    return res.status(201).json({ goal });
  }),
);

router.patch(
  '/goals/:id',
  validate(updateGoalSchema),
  asyncRoute(async (req, res) => {
    const goal = await withFinancialTransaction(req.userId, async (session) => {
      const existing = await SavingsGoal.findOne({
        _id: req.validated.params.id,
        userId: req.userId,
      }).session(session);
      if (!existing) throw Object.assign(new Error('Savings goal not found.'), { status: 404 });

      const updates = { ...req.validated.body };
      const nextTarget = updates.targetAmount !== undefined ? Number(updates.targetAmount) : existing.targetAmount;
      const isComplete = existing.savedAmount >= nextTarget;
      updates.completedAt = isComplete ? (existing.completedAt || new Date()) : null;

      const updatedGoal = await SavingsGoal.findOneAndUpdate(
        { _id: req.validated.params.id, userId: req.userId },
        { $set: updates },
        { new: true, runValidators: true, session },
      ).lean();
      if (!updatedGoal) throw Object.assign(new Error('Savings goal not found.'), { status: 404 });

      return formatGoal(updatedGoal);
    });

    return res.json({ goal });
  }),
);

router.delete(
  '/goals/:id',
  validate(idSchema),
  asyncRoute(async (req, res) => {
    const deletedGoal = await withFinancialTransaction(req.userId, async (session) => {
      const goal = await SavingsGoal.findOne({
        _id: req.validated.params.id,
        userId: req.userId,
      }).session(session);
      if (!goal) throw Object.assign(new Error('Savings goal not found.'), { status: 404 });

      const transactions = await SavingsTransaction.find({ userId: req.userId, goalId: goal._id })
        .session(session)
        .lean();
      for (const transaction of transactions) {
        const reversal = new SavingsTransaction({
          userId: req.userId,
          goalId: goal._id,
          goalName: transaction.goalName,
          type: transaction.type === 'deposit' ? 'withdraw' : 'deposit',
          amount: transaction.amount,
          paymentMethod: transaction.paymentMethod,
          date: new Date(),
          note: `Goal deleted; reversal of ${transaction.type}${transaction.note ? `: ${transaction.note}` : ''}`.slice(0, 200),
          requestId: crypto.randomUUID(),
        });
        await reversal.save({ session });
      }

      const removedGoal = await SavingsGoal.findOneAndDelete({
        _id: goal._id,
        userId: req.userId,
        savedAmount: goal.savedAmount,
      }, { session });
      if (!removedGoal) {
        throw Object.assign(new Error('This savings goal changed. Refresh and try again.'), { status: 409 });
      }
      return { savedAmount: goal.savedAmount };
    });

    return res.json({
      message: deletedGoal.savedAmount > 0
        ? 'Savings goal deleted and saved funds returned to your available balance.'
        : 'Savings goal deleted.',
    });
  }),
);

router.post(
  '/goals/:id/transactions',
  validate(transactionSchema),
  asyncRoute(async (req, res) => {
    const {
      type,
      amount: rawAmount,
      paymentMethod,
      date: rawDate,
      timezoneOffsetMinutes = 0,
      note = '',
    } = req.validated.body;
    const amount = Number(rawAmount);
    const requestId = req.validated.body.requestId || crypto.randomUUID();
    const date = parseDate(rawDate, timezoneOffsetMinutes);

    const result = await withFinancialTransaction(req.userId, async (session) => {
      const existingTx = await SavingsTransaction.findOne({ userId: req.userId, requestId })
        .session(session)
        .lean();
      if (existingTx) {
        const requestMatches = existingTx.goalId.toString() === req.validated.params.id
          && existingTx.type === type
          && existingTx.amount === amount
          && existingTx.paymentMethod === paymentMethod
          && existingTx.date.getTime() === date.getTime()
          && existingTx.note === note;
        if (!requestMatches) {
          throw Object.assign(
            new Error('This request ID has already been used for a different savings transaction.'),
            { status: 409 },
          );
        }
        const existingGoal = await SavingsGoal.findOne({
          _id: existingTx.goalId,
          userId: req.userId,
        }).session(session).lean();
        const state = await getPeriodFinancialState(req.userId, undefined, undefined, null, session);
        return {
          status: 200,
          body: {
            goal: existingGoal ? formatGoal(existingGoal) : null,
            transaction: existingTx,
            created: false,
            justCompleted: false,
            availableBalances: state?.available,
          },
        };
      }

      const goal = await SavingsGoal.findOne({
        _id: req.validated.params.id,
        userId: req.userId,
      }).session(session);
      if (!goal) throw Object.assign(new Error('Savings goal not found.'), { status: 404 });

      if (type === 'deposit') {
        const state = await getPeriodFinancialState(req.userId, undefined, date, null, session);
        if (!state) throw Object.assign(new Error('User not found.'), { status: 404 });
        const methodKey = paymentMethod === 'UPI' ? 'upi' : 'cash';
        const available = Number(state.available[methodKey] || 0);
        if (amount > available + 1e-9) {
          throw Object.assign(
            new Error(`Insufficient ${paymentMethod} balance. Available ${paymentMethod} balance is ${available.toFixed(2)}.`),
            { status: 400 },
          );
        }
      } else if (amount > goal.savedAmount + 1e-9) {
        throw Object.assign(
          new Error(`Cannot withdraw more than the saved amount (${goal.savedAmount.toFixed(2)}) in "${goal.name}".`),
          { status: 400 },
        );
      }

      const wasCompleted = goal.savedAmount >= goal.targetAmount;
      const updatedGoal = await SavingsGoal.findOneAndUpdate(
        {
          _id: goal._id,
          userId: req.userId,
          ...(type === 'withdraw' ? { savedAmount: { $gte: amount } } : {}),
        },
        { $inc: { savedAmount: signedSavingsAmount(type, amount) } },
        { new: true, session },
      );
      if (!updatedGoal) {
        throw Object.assign(new Error('Insufficient saved balance in this goal for withdrawal.'), { status: 400 });
      }

      const isCompletedNow = updatedGoal.savedAmount >= updatedGoal.targetAmount;
      if (isCompletedNow && !updatedGoal.completedAt) {
        updatedGoal.completedAt = new Date();
        await updatedGoal.save({ session });
      } else if (!isCompletedNow && updatedGoal.completedAt) {
        updatedGoal.completedAt = null;
        await updatedGoal.save({ session });
      }

      const transaction = new SavingsTransaction({
        userId: req.userId,
        goalId: updatedGoal._id,
        goalName: updatedGoal.name,
        type,
        amount,
        paymentMethod,
        date,
        note,
        requestId,
      });
      await transaction.save({ session });

      const nextState = await getPeriodFinancialState(req.userId, undefined, undefined, null, session);
      return {
        status: 201,
        body: {
          goal: formatGoal(updatedGoal.toObject()),
          transaction: transaction.toObject(),
          created: true,
          justCompleted: !wasCompleted && isCompletedNow,
          availableBalances: nextState?.available,
        },
      };
    });
    return res.status(result.status).json(result.body);
  }),
);

router.patch(
  '/transactions/:id',
  validate(updateTransactionSchema),
  asyncRoute(async (req, res) => {
    const result = await withFinancialTransaction(req.userId, async (session) => {
      const transaction = await SavingsTransaction.findOne({
        _id: req.validated.params.id,
        userId: req.userId,
      }).session(session);
      if (!transaction) throw Object.assign(new Error('Savings transaction not found.'), { status: 404 });
      const goal = await SavingsGoal.findOne({
        _id: transaction.goalId,
        userId: req.userId,
      }).session(session);
      if (!goal) {
        throw Object.assign(new Error('The savings goal for this transaction no longer exists.'), { status: 404 });
      }

      const updates = { ...req.validated.body };
      const timezoneOffsetMinutes = updates.timezoneOffsetMinutes || 0;
      delete updates.timezoneOffsetMinutes;
      if (updates.date) updates.date = parseDate(updates.date, timezoneOffsetMinutes);

      const next = {
        type: updates.type || transaction.type,
        amount: updates.amount === undefined ? transaction.amount : Number(updates.amount),
        paymentMethod: updates.paymentMethod || transaction.paymentMethod,
        date: updates.date || transaction.date,
        note: updates.note === undefined ? transaction.note : updates.note,
      };
      const unchanged = next.type === transaction.type
        && next.amount === transaction.amount
        && next.paymentMethod === transaction.paymentMethod
        && next.date.getTime() === transaction.date.getTime()
        && next.note === transaction.note;
      if (unchanged) {
        const state = await getPeriodFinancialState(req.userId, undefined, undefined, null, session);
        return {
          transaction: transaction.toObject(),
          goal: formatGoal(goal.toObject()),
          availableBalances: state?.available,
        };
      }

      if (next.type === 'deposit') {
        const state = await getPeriodFinancialState(
          req.userId,
          undefined,
          next.date,
          transaction._id,
          session,
        );
        if (!state) throw Object.assign(new Error('User not found.'), { status: 404 });
        const available = Number(state.available[next.paymentMethod === 'UPI' ? 'upi' : 'cash'] || 0);
        if (next.amount > available + 1e-9) {
          throw Object.assign(
            new Error(`Insufficient ${next.paymentMethod} balance. Available ${next.paymentMethod} balance is ${available.toFixed(2)}.`),
            { status: 400 },
          );
        }
      }

      const nextSavedAmount = goal.savedAmount
        - signedSavingsAmount(transaction.type, transaction.amount)
        + signedSavingsAmount(next.type, next.amount);
      if (nextSavedAmount < -1e-9) {
        throw Object.assign(
          new Error(`This change would make the saved amount in "${goal.name}" negative.`),
          { status: 400 },
        );
      }

      const updatedGoal = await setGoalSavedAmount(req.userId, goal, Math.max(0, nextSavedAmount), session);
      const updatedTransaction = await SavingsTransaction.findOneAndUpdate(
        {
          _id: transaction._id,
          userId: req.userId,
          type: transaction.type,
          amount: transaction.amount,
          date: transaction.date,
        },
        {
          $set: {
            ...updates,
            type: next.type,
            amount: next.amount,
            paymentMethod: next.paymentMethod,
            date: next.date,
            note: next.note,
            goalName: updatedGoal.name,
          },
        },
        { new: true, runValidators: true, session },
      );
      if (!updatedTransaction) {
        throw Object.assign(new Error('Savings transaction not found.'), { status: 404 });
      }
      const state = await getPeriodFinancialState(req.userId, undefined, undefined, null, session);
      return {
        transaction: updatedTransaction,
        goal: formatGoal(updatedGoal.toObject()),
        availableBalances: state?.available,
      };
    });
    return res.json(result);
  }),
);

router.delete(
  '/transactions/:id',
  validate(transactionIdSchema),
  asyncRoute(async (req, res) => {
    await withFinancialTransaction(req.userId, async (session) => {
      const transaction = await SavingsTransaction.findOne({
        _id: req.validated.params.id,
        userId: req.userId,
      }).session(session);
      if (!transaction) throw Object.assign(new Error('Savings transaction not found.'), { status: 404 });

      const goal = await SavingsGoal.findOne({
        _id: transaction.goalId,
        userId: req.userId,
      }).session(session);
      if (goal) {
        const nextSavedAmount = goal.savedAmount - signedSavingsAmount(transaction.type, transaction.amount);
        if (nextSavedAmount < -1e-9) {
          throw Object.assign(
            new Error(`Cannot delete this transaction because it would make "${goal.name}" negative.`),
            { status: 400 },
          );
        }
        await setGoalSavedAmount(req.userId, goal, Math.max(0, nextSavedAmount), session);
      }

      const deleted = await SavingsTransaction.findOneAndDelete({
        _id: transaction._id,
        userId: req.userId,
        type: transaction.type,
        amount: transaction.amount,
        date: transaction.date,
      }, { session });
      if (!deleted) {
        throw Object.assign(new Error('This savings transaction changed. Refresh and try again.'), { status: 409 });
      }
    });
    return res.json({ message: 'Savings transaction deleted and balances recalculated.' });
  }),
);

module.exports = router;
