const crypto = require('node:crypto');
const express = require('express');
const { z } = require('zod');
const AdditionalIncome = require('../models/AdditionalIncome');
const Expense = require('../models/Expense');
const ExpenseCategory = require('../models/ExpenseCategory');
const Salary = require('../models/Salary');
const SavingsGoal = require('../models/SavingsGoal');
const SavingsTransaction = require('../models/SavingsTransaction');
const Setting = require('../models/Setting');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { normalizeCategoryName } = require('../utils/categoryLimits');
const { withFinancialTransaction } = require('../utils/financialTransactions');
const { restoreSavingsLedger } = require('../utils/restoreSavingsLedger');

const router = express.Router();
router.use(requireAuth);

function publicSettings(setting) {
  return {
    currency: setting.currency || 'INR',
    appearance: setting.appearance || 'Light',
    notifications: setting.notifications ?? true,
    limitWarnings: setting.limitWarnings ?? true,
    savingsGoalAlerts: setting.savingsGoalAlerts ?? true,
  };
}

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const setting = await Setting.findOneAndUpdate(
      { userId: req.userId },
      {
        $setOnInsert: {
          notifications: true,
          limitWarnings: true,
          savingsGoalAlerts: true,
          currency: 'INR',
          appearance: 'Light',
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return res.json({ settings: publicSettings(setting) });
  }),
);

router.patch(
  '/',
  validate(z.object({
    body: z.object({
      notifications: z.boolean().optional(),
      limitWarnings: z.boolean().optional(),
      savingsGoalAlerts: z.boolean().optional(),
      currency: z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD', 'JPY']).optional(),
      appearance: z.enum(['Light', 'Dark', 'System']).optional(),
    }).refine((body) => Object.keys(body).length > 0, 'Provide at least one setting to update.'),
    query: z.object({}),
    params: z.object({}),
  })),
  asyncRoute(async (req, res) => {
    const setting = await Setting.findOneAndUpdate(
      { userId: req.userId },
      { $set: req.validated.body },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return res.json({ settings: publicSettings(setting) });
  }),
);

router.get(
  '/export',
  asyncRoute(async (req, res) => {
    const [setting, categories, expenses, additionalIncomes, salaries, savingsGoals, savingsTransactions] = await Promise.all([
      Setting.findOne({ userId: req.userId }).lean(),
      ExpenseCategory.find({ userId: req.userId }).select('-_id -userId -__v').lean(),
      Expense.find({ userId: req.userId }).select('-_id -userId -__v').lean(),
      AdditionalIncome.find({ userId: req.userId }).select('-_id -userId -__v').lean(),
      Salary.find({ userId: req.userId }).select('-_id -userId -__v').lean(),
      SavingsGoal.find({ userId: req.userId }).select('-userId -__v').lean(),
      SavingsTransaction.find({ userId: req.userId }).select('-_id -userId -__v').lean(),
    ]);

    return res.json({
      backup: {
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: setting ? publicSettings(setting) : { currency: 'INR', appearance: 'Light', notifications: true, limitWarnings: true, savingsGoalAlerts: true },
        categories,
        expenses,
        additionalIncomes,
        salaries,
        savingsGoals,
        savingsTransactions,
      },
    });
  }),
);

const importSchema = z.object({
  body: z.object({
    backup: z.object({
      version: z.number().int().optional(),
      settings: z.object({
        currency: z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD', 'JPY']).optional(),
        appearance: z.enum(['Light', 'Dark', 'System']).optional(),
        notifications: z.boolean().optional(),
        limitWarnings: z.boolean().optional(),
        savingsGoalAlerts: z.boolean().optional(),
      }).optional(),
      categories: z.array(z.object({
        name: z.string().trim().min(1).max(60),
        monthlyLimit: z.coerce.number().finite().min(0).max(1_000_000_000).optional().default(0),
        isDefault: z.boolean().optional().default(false),
      })).optional().default([]),
      expenses: z.array(z.object({
        date: z.string().or(z.date()),
        category: z.string().trim().min(1).max(80),
        amount: z.coerce.number().finite().positive().max(1_000_000_000),
        paymentMethod: z.enum(['Cash', 'UPI']),
        description: z.string().trim().max(240).optional().default(''),
      })).max(2000).optional().default([]),
      additionalIncomes: z.array(z.object({
        date: z.string().or(z.date()),
        amount: z.coerce.number().finite().positive().max(1_000_000_000),
        paymentMethod: z.enum(['Cash', 'UPI']),
        requestId: z.string().uuid().optional(),
      })).max(2000).optional().default([]),
      salaries: z.array(z.object({
        periodType: z.enum(['Weekly', 'Monthly', 'Yearly']),
        amount: z.coerce.number().finite().min(0).max(1_000_000_000),
        upiAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
        cashAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
        unallocatedAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
        startDate: z.string().or(z.date()),
        endDate: z.string().or(z.date()),
      })).max(2000).optional().default([]),
      savingsGoals: z.array(z.object({
        _id: z.string().regex(/^[a-f\d]{24}$/i).optional(),
        name: z.string().trim().min(1).max(80),
        targetAmount: z.coerce.number().finite().positive().max(1_000_000_000),
        savedAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional().default(0),
        note: z.string().trim().max(200).optional().default(''),
        completedAt: z.string().or(z.date()).nullable().optional(),
      })).max(2000).optional().default([]),
      savingsTransactions: z.array(z.object({
        goalId: z.string().regex(/^[a-f\d]{24}$/i),
        goalName: z.string().trim().min(1).max(80),
        type: z.enum(['deposit', 'withdraw']),
        amount: z.coerce.number().finite().positive().max(1_000_000_000),
        paymentMethod: z.enum(['Cash', 'UPI']),
        date: z.string().or(z.date()),
        note: z.string().trim().max(200).optional().default(''),
        requestId: z.string().uuid().optional(),
      })).max(5000).optional().default([]),
    }),
  }),
  query: z.object({}),
  params: z.object({}),
});

router.post(
  '/import',
  validate(importSchema),
  asyncRoute(async (req, res) => {
    const { backup } = req.validated.body;
    const restored = await withFinancialTransaction(req.userId, async (session) => {
      let restoredCategories = 0;
      let restoredExpenses = 0;
      let restoredAdditionalIncomes = 0;
      let restoredSalaries = 0;

      if (backup.settings) {
        await Setting.findOneAndUpdate(
          { userId: req.userId },
          { $set: backup.settings },
          { upsert: true, runValidators: true, setDefaultsOnInsert: true, session },
        );
      }

      for (const cat of backup.categories) {
        const normalizedName = normalizeCategoryName(cat.name);
        const result = await ExpenseCategory.updateOne(
          { userId: req.userId, normalizedName },
          {
            $setOnInsert: {
              userId: req.userId,
              name: cat.name.trim(),
              normalizedName,
              monthlyLimit: Number(cat.monthlyLimit || 0),
              isDefault: Boolean(cat.isDefault),
            },
          },
          { upsert: true, session },
        );
        if (result.upsertedCount) restoredCategories += 1;
      }

      for (const exp of backup.expenses) {
        const parsedDate = new Date(exp.date);
        if (Number.isNaN(parsedDate.getTime())) continue;
        const existing = await Expense.findOne({
          userId: req.userId,
          date: parsedDate,
          category: exp.category,
          amount: exp.amount,
          paymentMethod: exp.paymentMethod,
          description: exp.description || '',
        }).session(session).lean();
        if (!existing) {
          const expense = new Expense({
            userId: req.userId,
            date: parsedDate,
            category: exp.category,
            amount: exp.amount,
            paymentMethod: exp.paymentMethod,
            description: exp.description || '',
          });
          await expense.save({ session });
          restoredExpenses += 1;
        }
      }

      for (const salary of backup.salaries) {
        const startDate = new Date(salary.startDate);
        const endDate = new Date(salary.endDate);
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) continue;
        const result = await Salary.updateOne(
          { userId: req.userId, periodType: salary.periodType, startDate },
          {
            $setOnInsert: {
              userId: req.userId,
              periodType: salary.periodType,
              amount: salary.amount,
              upiAmount: salary.upiAmount,
              cashAmount: salary.cashAmount,
              unallocatedAmount: salary.unallocatedAmount,
              startDate,
              endDate,
            },
          },
          { upsert: true, session },
        );
        if (result.upsertedCount) restoredSalaries += 1;
      }

      for (const income of backup.additionalIncomes) {
        const date = new Date(income.date);
        if (Number.isNaN(date.getTime())) continue;
        const requestId = income.requestId || crypto.randomUUID();
        const existing = await AdditionalIncome.findOne({
          userId: req.userId,
          $or: [
            { requestId },
            { date, amount: income.amount, paymentMethod: income.paymentMethod },
          ],
        }).session(session).lean();
        if (!existing) {
          const additionalIncome = new AdditionalIncome({
            userId: req.userId,
            date,
            amount: income.amount,
            paymentMethod: income.paymentMethod,
            requestId,
          });
          await additionalIncome.save({ session });
          restoredAdditionalIncomes += 1;
        }
      }

      const {
        restoredSavingsGoals,
        restoredSavingsTransactions,
      } = await restoreSavingsLedger(req.userId, backup, session);

      return {
        restoredCategories,
        restoredExpenses,
        restoredAdditionalIncomes,
        restoredSalaries,
        restoredSavingsGoals,
        restoredSavingsTransactions,
      };
    });

    return res.json({
      message: `Backup restored safely (${restored.restoredCategories} categories, ${restored.restoredExpenses} expenses, ${restored.restoredAdditionalIncomes} income records, ${restored.restoredSalaries} salaries, ${restored.restoredSavingsGoals} savings goals, and ${restored.restoredSavingsTransactions} savings transactions added; existing records preserved).`,
      ...restored,
    });
  }),
);

module.exports = router;
