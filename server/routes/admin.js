const bcrypt = require('bcryptjs');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const User = require('../models/User');
const Expense = require('../models/Expense');
const AdditionalIncome = require('../models/AdditionalIncome');
const Salary = require('../models/Salary');
const SavingsTransaction = require('../models/SavingsTransaction');
const AdminActivity = require('../models/AdminActivity');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { requireSuperAdmin, adminCookieOptions, ADMIN_COOKIE } = require('../middleware/adminAuth');

const router = express.Router();
const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Please try again in 15 minutes.' },
});

async function recordActivity({ adminId = null, adminEmail = '', action, targetUserId = null, result, details = '' }) {
  await AdminActivity.create({ adminId, adminEmail, action, targetUserId, result, details });
}

const emailSchema = z.object({
  body: z.object({ email: z.email().max(254), password: z.string().min(1).max(72) }),
  query: z.object({}),
  params: z.object({}),
});

router.post('/auth/login', adminLoginLimiter, validate(emailSchema), asyncRoute(async (req, res) => {
  const { email, password } = req.validated.body;
  const normalizedEmail = email.toLowerCase();
  const admin = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!admin || admin.role !== 'SUPER_ADMIN' || !(await bcrypt.compare(password, admin.passwordHash))) {
    await recordActivity({
      adminEmail: normalizedEmail,
      action: 'ADMIN_LOGIN_FAILED',
      result: 'FAILED',
      details: 'Invalid Super Admin credentials',
    }).catch(() => {});
    return res.status(401).json({ message: 'The admin email or password is incorrect.' });
  }
  if (admin.isBlocked) {
    await recordActivity({ adminId: admin._id, adminEmail: normalizedEmail, action: 'ADMIN_LOGIN_FAILED', result: 'DENIED', details: 'Admin account blocked' });
    return res.status(403).json({ message: 'This admin account is blocked.' });
  }

  const secret = process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET;
  const token = jwt.sign({ sub: admin._id.toString(), type: 'SUPER_ADMIN' }, secret, { expiresIn: '8h' });
  res.cookie(ADMIN_COOKIE, token, { ...adminCookieOptions(), maxAge: 8 * 60 * 60 * 1000 });
  await recordActivity({ adminId: admin._id, adminEmail: normalizedEmail, action: 'ADMIN_LOGIN_SUCCESS', result: 'SUCCESS' });
  return res.json({
    admin: { id: admin._id, email: admin.email, username: admin.username, role: admin.role },
    token,
  });
}));

router.post('/auth/logout', requireSuperAdmin, asyncRoute(async (req, res) => {
  await recordActivity({ adminId: req.adminId, adminEmail: req.admin.email, action: 'ADMIN_LOGOUT', result: 'SUCCESS' });
  res.clearCookie(ADMIN_COOKIE, adminCookieOptions());
  res.json({ message: 'You have been logged out.' });
}));

router.get('/auth/me', requireSuperAdmin, asyncRoute(async (req, res) => {
  res.json({ admin: { id: req.admin._id, email: req.admin.email, username: req.admin.username, role: req.admin.role } });
}));

router.use(requireSuperAdmin);

router.get('/dashboard', asyncRoute(async (req, res) => {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [totalUsers, activeUsers, blockedUsers, newThisMonth, expenses, incomes, savings, salaries, recentUsers, recentActivity] = await Promise.all([
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' } }),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, isBlocked: { $ne: true } }),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, isBlocked: true }),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, createdAt: { $gte: monthStart } }),
    Expense.countDocuments(),
    AdditionalIncome.countDocuments(),
    SavingsTransaction.countDocuments(),
    Salary.countDocuments(),
    User.find({ role: { $ne: 'SUPER_ADMIN' } }).sort({ createdAt: -1 }).limit(8).select('_id username email isBlocked createdAt').lean(),
    AdminActivity.find().sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  const registrationBuckets = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const label = start.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    registrationBuckets.push({ start, end, label });
  }
  const counts = await Promise.all(registrationBuckets.map((month) =>
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, createdAt: { $gte: month.start, $lt: month.end } }),
  ));

  res.json({
    stats: {
      totalUsers,
      activeUsers,
      blockedUsers,
      newThisMonth,
      transactionCount: expenses + incomes + savings + salaries,
      monthlyRegistrations: counts.reduce((sum, count) => sum + count, 0),
    },
    userGrowth: registrationBuckets.map((month, index) => ({ month: month.label, users: counts[index] })),
    recentUsers: recentUsers.map((user) => ({
      id: user._id,
      username: user.username,
      email: user.email,
      isBlocked: Boolean(user.isBlocked),
      createdAt: user.createdAt,
    })),
    recentActivity,
  });
}));

router.get('/users', validate(z.object({
  body: z.object({}),
  query: z.object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(['all', 'active', 'blocked']).optional(),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const { search = '', status = 'all', page = 1, limit = 20 } = req.validated.query;
  const filter = { role: { $ne: 'SUPER_ADMIN' } };
  if (search) {
    filter.$or = [
      { username: { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } },
    ];
  }
  if (status === 'active') filter.isBlocked = { $ne: true };
  if (status === 'blocked') filter.isBlocked = true;

  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .select('_id username email isBlocked createdAt updatedAt').lean(),
    User.countDocuments(filter),
  ]);
  res.json({ users, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

router.get('/users/:id', validate(z.object({
  body: z.object({}),
  query: z.object({}),
  params: z.object({ id: z.string().length(24) }),
})), asyncRoute(async (req, res) => {
  const user = await User.findOne({ _id: req.validated.params.id, role: { $ne: 'SUPER_ADMIN' } })
    .select('_id username email isBlocked createdAt updatedAt salaryPeriod');
  if (!user) return res.status(404).json({ message: 'User not found.' });
  res.json({ user });
}));

async function setUserBlocked(req, res, blocked) {
  const id = req.params.id;
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user identifier.' });
  const user = await User.findOne({ _id: id, role: { $ne: 'SUPER_ADMIN' } }).select('_id email');
  if (!user) return res.status(404).json({ message: 'User not found.' });
  await User.updateOne({ _id: id }, { $set: { isBlocked: blocked } });
  await recordActivity({
    adminId: req.adminId,
    adminEmail: req.admin.email,
    action: blocked ? 'USER_BLOCKED' : 'USER_UNBLOCKED',
    targetUserId: user._id,
    result: 'SUCCESS',
  });
  res.json({ message: blocked ? 'User has been blocked.' : 'User has been unblocked.' });
}

router.patch('/users/:id/block', asyncRoute((req, res) => setUserBlocked(req, res, true)));
router.patch('/users/:id/unblock', asyncRoute((req, res) => setUserBlocked(req, res, false)));

router.get('/analytics', asyncRoute(async (req, res) => {
  const now = new Date();
  const months = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    months.push({ start, end, month: start.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }) });
  }
  const [registrations, transactionCounts, activeUsers, blockedUsers] = await Promise.all([
    Promise.all(months.map((month) => User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, createdAt: { $gte: month.start, $lt: month.end } }))),
    Promise.all(months.map(async (month) => {
      const [expenses, incomes, savings] = await Promise.all([
        Expense.countDocuments({ createdAt: { $gte: month.start, $lt: month.end } }),
        AdditionalIncome.countDocuments({ createdAt: { $gte: month.start, $lt: month.end } }),
        SavingsTransaction.countDocuments({ createdAt: { $gte: month.start, $lt: month.end } }),
      ]);
      return expenses + incomes + savings;
    })),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, isBlocked: { $ne: true } }),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, isBlocked: true }),
  ]);
  res.json({
    registrations: months.map((month, index) => ({ month: month.month, users: registrations[index] })),
    transactions: months.map((month, index) => ({ month: month.month, count: transactionCounts[index] })),
    accountStatus: { active: activeUsers, blocked: blockedUsers },
  });
}));

router.get('/monitoring', asyncRoute(async (req, res) => {
  res.json({
    apiHealth: 'healthy',
    mongodbStatus: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    serverUptimeSeconds: Math.round(process.uptime()),
    applicationVersion: process.env.npm_package_version || '1.0.0',
    apiErrorCount: global.__salaryTrackApiErrorCount || 0,
    lastHealthCheck: new Date(),
    availability: mongoose.connection.readyState === 1 ? 'available' : 'degraded',
  });
}));

router.get('/activity-logs', validate(z.object({
  body: z.object({}),
  query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const page = req.validated.query.page || 1;
  const limit = req.validated.query.limit || 30;
  const [logs, total] = await Promise.all([
    AdminActivity.find().sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AdminActivity.countDocuments(),
  ]);
  res.json({ logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

router.get('/settings', asyncRoute(async (req, res) => {
  res.json({
    admin: { id: req.admin._id, email: req.admin.email, username: req.admin.username, role: req.admin.role },
    application: { version: process.env.npm_package_version || '1.0.0', name: 'Salary Track Super Admin' },
  });
}));

router.patch('/settings/profile', validate(z.object({
  body: z.object({ username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/) }),
  query: z.object({}),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const username = req.validated.body.username.toLowerCase();
  const existing = await User.findOne({ username, _id: { $ne: req.adminId } }).select('_id');
  if (existing) return res.status(409).json({ message: 'That username is already in use.' });
  await User.updateOne({ _id: req.adminId }, { $set: { username } });
  await recordActivity({ adminId: req.adminId, adminEmail: req.admin.email, action: 'ADMIN_PROFILE_UPDATED', result: 'SUCCESS' });
  res.json({ admin: { id: req.adminId, email: req.admin.email, username, role: 'SUPER_ADMIN' } });
}));

router.patch('/settings/password', validate(z.object({
  body: z.object({ currentPassword: z.string().min(1).max(72), newPassword: z.string().min(12).max(72) }),
  query: z.object({}),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const { currentPassword, newPassword } = req.validated.body;
  const admin = await User.findById(req.adminId).select('+passwordHash');
  if (!admin || !(await bcrypt.compare(currentPassword, admin.passwordHash))) {
    return res.status(400).json({ message: 'The current password is incorrect.' });
  }
  admin.passwordHash = await bcrypt.hash(newPassword, 12);
  await admin.save();
  await recordActivity({ adminId: req.adminId, adminEmail: req.admin.email, action: 'ADMIN_PASSWORD_CHANGED', result: 'SUCCESS' });
  res.json({ message: 'Password changed successfully.' });
}));

module.exports = router;
