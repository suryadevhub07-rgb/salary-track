const bcrypt = require('bcryptjs');
const express = require('express');
const { z } = require('zod');
const User = require('../models/User');
const Salary = require('../models/Salary');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { PERIODS, getPeriodBounds } = require('../utils/periods');
const { getSalaryAmounts } = require('../utils/salaryAmounts');
const { withFinancialTransaction } = require('../utils/financialTransactions');

const router = express.Router();
router.use(requireAuth);
const MAX_AVATAR_BYTES = 200 * 1024;
const avatarSchema = z.string().max(300_000).refine((value) => {
  if (!value) return true;
  if (/^https?:\/\/.+/i.test(value)) return true;
  const match = value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  return Boolean(match && Math.floor((match[2].length * 3) / 4) <= MAX_AVATAR_BYTES);
}, 'Choose a JPEG, PNG, or WebP image smaller than 200 KB.');

function publicUser(user) {
  const salary = getSalaryAmounts(user, true);
  return {
    id: user._id,
    username: user.username,
    email: user.email,
    salaryAmount: salary.total,
    upiSalaryAmount: salary.upi,
    cashSalaryAmount: salary.cash,
    unallocatedSalaryAmount: salary.unallocated,
    salaryPeriod: user.salaryPeriod,
    avatar: user.avatar || '',
  };
}

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    return res.json({ user: publicUser(user) });
  }),
);

router.patch(
  '/',
  validate(z.object({
    body: z.object({
      username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/).optional(),
      salaryAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
      upiSalaryAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
      cashSalaryAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
      unallocatedSalaryAmount: z.coerce.number().finite().min(0).max(1_000_000_000).optional(),
      salaryPeriod: z.enum(PERIODS).optional(),
      avatar: avatarSchema.optional(),
    }).refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update.'),
    query: z.object({}),
    params: z.object({}),
  })),
  asyncRoute(async (req, res) => {
    try {
      const updates = { ...req.validated.body };
      if (updates.username) updates.username = updates.username.toLowerCase();
      const user = await withFinancialTransaction(req.userId, async (session) => {
        if (updates.username) {
          const duplicate = await User.findOne({
            _id: { $ne: req.userId },
            username: updates.username,
          }).session(session);
          if (duplicate) throw Object.assign(new Error('That username is already in use.'), { status: 409 });
        }

        const currentUser = await User.findById(req.userId).session(session);
        if (!currentUser) throw Object.assign(new Error('User not found.'), { status: 404 });
        const salaryWasUpdated = updates.salaryAmount !== undefined
          || updates.upiSalaryAmount !== undefined
          || updates.cashSalaryAmount !== undefined
          || updates.unallocatedSalaryAmount !== undefined;
        const userUpdates = { ...updates };
        if (salaryWasUpdated) {
          const current = getSalaryAmounts(currentUser, true);
          const upi = updates.upiSalaryAmount ?? (updates.salaryAmount !== undefined ? 0 : current.upi);
          const cash = updates.cashSalaryAmount ?? (updates.salaryAmount !== undefined ? 0 : current.cash);
          const unallocated = updates.salaryAmount !== undefined
            ? updates.salaryAmount
            : updates.unallocatedSalaryAmount ?? current.unallocated;
          userUpdates.upiSalaryAmount = upi;
          userUpdates.cashSalaryAmount = cash;
          userUpdates.unallocatedSalaryAmount = unallocated;
          userUpdates.salaryAmount = upi + cash + unallocated;
        }
        const updatedUser = await User.findByIdAndUpdate(req.userId, { $set: userUpdates }, {
          new: true,
          runValidators: true,
          session,
        });
        if (!updatedUser) throw Object.assign(new Error('User not found.'), { status: 404 });
        if (salaryWasUpdated || updates.salaryPeriod !== undefined) {
          const bounds = getPeriodBounds(updatedUser.salaryPeriod);
          const salary = getSalaryAmounts(updatedUser, true);
          await Salary.updateOne(
            { userId: req.userId, periodType: updatedUser.salaryPeriod, startDate: bounds.startDate },
            {
              $set: {
                amount: salary.total,
                upiAmount: salary.upi,
                cashAmount: salary.cash,
                unallocatedAmount: salary.unallocated,
              },
            },
            { session },
          );
        }
        return updatedUser;
      });
      return res.json({ user: publicUser(user) });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ message: 'That username is already in use.' });
      throw error;
    }
  }),
);

router.patch(
  '/password',
  validate(z.object({
    body: z.object({
      currentPassword: z.string().min(1).max(72),
      newPassword: z.string().min(8).max(72),
    }),
    query: z.object({}),
    params: z.object({}),
  })),
  asyncRoute(async (req, res) => {
    const { currentPassword, newPassword } = req.validated.body;
    const user = await User.findById(req.userId).select('+passwordHash');
    if (!user) return res.status(404).json({ message: 'User not found.' });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(400).json({ message: 'Your current password is incorrect.' });
    }
    user.passwordHash = await bcrypt.hash(newPassword, 12);
    await user.save();
    return res.json({ message: 'Password updated successfully.' });
  }),
);

module.exports = router;
