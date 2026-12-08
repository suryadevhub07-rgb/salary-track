const express = require('express');
const { z } = require('zod');
const ExpenseCategory = require('../models/ExpenseCategory');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const {
  getMonthlyCategorySummary,
  normalizeCategoryName,
} = require('../utils/categoryLimits');

const router = express.Router();
router.use(requireAuth);

const now = () => new Date();

const listSchema = z.object({
  body: z.object({}),
  query: z.object({
    month: z.coerce.number().int().min(1).max(12).optional(),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
  }),
  params: z.object({}),
});

const createSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Enter a category name.').max(60),
    monthlyLimit: z.coerce.number().finite().min(0).max(1_000_000_000).optional().default(0),
  }),
  query: z.object({}),
  params: z.object({}),
});

const updateSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Enter a category name.').max(60).optional(),
    monthlyLimit: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
  }).refine((value) => Object.keys(value).length > 0, 'Provide a category name or monthly limit to update.'),
  query: z.object({}),
  params: z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid category.'),
  }),
});

const idSchema = z.object({
  body: z.object({}),
  query: z.object({}),
  params: z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid category.'),
  }),
});

router.get(
  '/',
  validate(listSchema),
  asyncRoute(async (req, res) => {
    const current = now();
    const year = req.validated.query.year || current.getUTCFullYear();
    const month = req.validated.query.month || (current.getUTCMonth() + 1);
    const summary = await getMonthlyCategorySummary(req.userId, year, month);
    return res.json(summary);
  }),
);

router.post(
  '/',
  validate(createSchema),
  asyncRoute(async (req, res) => {
    const name = req.validated.body.name.trim();
    const normalizedName = normalizeCategoryName(name);
    const monthlyLimit = Number(req.validated.body.monthlyLimit || 0);

    const existing = await ExpenseCategory.findOne({ userId: req.userId, normalizedName });
    if (existing) {
      return res.status(409).json({ message: `Category "${existing.name}" already exists.` });
    }

    try {
      const category = await ExpenseCategory.create({
        userId: req.userId,
        name,
        normalizedName,
        monthlyLimit,
        isDefault: false,
      });
      return res.status(201).json({ category });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ message: `Category "${name}" already exists.` });
      }
      throw error;
    }
  }),
);

router.patch(
  '/:id',
  validate(updateSchema),
  asyncRoute(async (req, res) => {
    const updates = {};
    if (req.validated.body.name !== undefined) {
      updates.name = req.validated.body.name.trim();
      updates.normalizedName = normalizeCategoryName(updates.name);
      const duplicate = await ExpenseCategory.findOne({
        userId: req.userId,
        normalizedName: updates.normalizedName,
        _id: { $ne: req.validated.params.id },
      });
      if (duplicate) {
        return res.status(409).json({ message: `Category "${duplicate.name}" already exists.` });
      }
    }
    if (req.validated.body.monthlyLimit !== undefined) {
      updates.monthlyLimit = Number(req.validated.body.monthlyLimit);
    }

    const category = await ExpenseCategory.findOneAndUpdate(
      { _id: req.validated.params.id, userId: req.userId },
      { $set: updates },
      { new: true, runValidators: true },
    );
    if (!category) return res.status(404).json({ message: 'Category not found.' });
    return res.json({ category });
  }),
);

router.delete(
  '/:id',
  validate(idSchema),
  asyncRoute(async (req, res) => {
    const category = await ExpenseCategory.findOneAndDelete({
      _id: req.validated.params.id,
      userId: req.userId,
    });
    if (!category) return res.status(404).json({ message: 'Category not found.' });
    return res.json({ message: 'Category deleted.' });
  }),
);

module.exports = router;
