const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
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
const ExpenseCategory = require('../models/ExpenseCategory');
const SavingsGoal = require('../models/SavingsGoal');
const Setting = require('../models/Setting');
const SuperAdminSetting = require('../models/SuperAdminSetting');
const AdminActivity = require('../models/AdminActivity');
const AdminSetupLock = require('../models/AdminSetupLock');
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
const recoveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many recovery attempts. Please try again later.' },
});

const dummyRecoveryHashPromise = bcrypt.hash('unrecoverable-dummy-value', 12);
const strongPassword = (value) => value.length >= 12
  && /[a-z]/.test(value)
  && /[A-Z]/.test(value)
  && /\d/.test(value)
  && /[^A-Za-z0-9]/.test(value);

async function recordActivity({ adminId = null, adminEmail = '', action, targetUserId = null, result, details = '' }) {
  await AdminActivity.create({ adminId, adminEmail, action, targetUserId, result, details });
}

const emailSchema = z.object({
  body: z.object({
    username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/).optional(),
    email: z.email().max(254).optional(),
    password: z.string().min(1).max(72),
  }).refine((value) => Boolean(value.username || value.email), { message: 'Admin username is required.' }),
  query: z.object({}),
  params: z.object({}),
});

router.post('/auth/login', adminLoginLimiter, validate(emailSchema), asyncRoute(async (req, res) => {
  const { username, email, password } = req.validated.body;
  const identifier = (username || email || '').trim().toLowerCase();
  const admin = await User.findOne({
    role: 'SUPER_ADMIN',
    $or: [{ username: identifier }, { email: identifier }],
  }).select('+passwordHash +adminSessionVersion');

  if (!admin || admin.role !== 'SUPER_ADMIN' || !(await bcrypt.compare(password, admin.passwordHash))) {
    await recordActivity({
      adminEmail: admin?.email || '',
      action: 'ADMIN_LOGIN_FAILED',
      result: 'FAILED',
      details: 'Invalid Super Admin credentials',
    }).catch(() => {});
    return res.status(401).json({ message: 'The admin username or password is incorrect.' });
  }
  if (admin.isBlocked) {
    await recordActivity({ adminId: admin._id, adminEmail: admin.email, action: 'ADMIN_LOGIN_FAILED', result: 'DENIED', details: 'Admin account blocked' });
    return res.status(403).json({ message: 'This admin account is blocked.' });
  }

  const secret = process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET;
  const sessionVersion = admin.adminSessionVersion || 0;
  const token = jwt.sign(
    { sub: admin._id.toString(), type: 'SUPER_ADMIN', adminSessionVersion: sessionVersion },
    secret,
    { expiresIn: '8h' },
  );
  res.cookie(ADMIN_COOKIE, token, { ...adminCookieOptions(), maxAge: 8 * 60 * 60 * 1000 });
  await recordActivity({ adminId: admin._id, adminEmail: admin.email, action: 'ADMIN_LOGIN_SUCCESS', result: 'SUCCESS' });
  return res.json({
    admin: { id: admin._id, email: admin.email, username: admin.username, role: admin.role },
    token,
  });
}));

router.get('/setup/status', asyncRoute(async (_req, res) => {
  const admin = await User.exists({ role: 'SUPER_ADMIN' });
  res.json({ setupRequired: !admin });
}));

router.post('/setup/initialize', adminLoginLimiter, validate(z.object({
  body: z.object({
    username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/),
    password: z.string().min(12).max(72),
    confirmPassword: z.string().min(12).max(72),
    recoveryNumber: z.string().trim().regex(/^\d{12,64}$/),
    confirmRecoveryNumber: z.string().trim().regex(/^\d{12,64}$/),
  }),
  query: z.object({}),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const { username, password, confirmPassword, recoveryNumber, confirmRecoveryNumber } = req.validated.body;
  if (password !== confirmPassword) return res.status(400).json({ message: 'Passwords do not match.' });
  if (!strongPassword(password)) {
    return res.status(400).json({ message: 'Password must include 12 characters with uppercase, lowercase, number and symbol.' });
  }
  if (recoveryNumber !== confirmRecoveryNumber) return res.status(400).json({ message: 'Recovery numbers do not match.' });

  if (await User.exists({ role: 'SUPER_ADMIN' })) {
    await recordActivity({ action: 'ADMIN_SETUP_REJECTED', result: 'DENIED', details: 'A Super Admin account already exists' }).catch(() => {});
    return res.status(409).json({ message: 'Super Admin setup has already been completed.' });
  }

  const owner = crypto.randomBytes(16).toString('hex');
  let lock;
  try {
    lock = await AdminSetupLock.create({ _id: 'salary-track-super-admin-setup', owner });
  } catch (error) {
    if (error.code === 11000) {
      await recordActivity({ action: 'ADMIN_SETUP_REJECTED', result: 'DENIED', details: 'Concurrent setup attempt' }).catch(() => {});
      return res.status(409).json({ message: 'Super Admin setup is already in progress.' });
    }
    throw error;
  }

  try {
    const existingUsername = await User.findOne({ username: username.toLowerCase() }).select('_id');
    if (existingUsername) return res.status(409).json({ message: 'That username is already in use.' });

    const passwordHash = await bcrypt.hash(password, 12);
    const recoveryNumberHash = await bcrypt.hash(recoveryNumber, 12);
    const email = `${username.toLowerCase()}@super-admin.local`;

    const admin = await User.create({
      username: username.toLowerCase(),
      email,
      passwordHash,
      recoveryNumberHash,
      role: 'SUPER_ADMIN',
      isBlocked: false,
      adminSessionVersion: 0,
    });
    await recordActivity({
      adminId: admin._id,
      adminEmail: admin.email,
      action: 'ADMIN_SETUP_CREATED',
      result: 'SUCCESS',
      details: 'First Super Admin account created',
    });
    await AdminSetupLock.deleteOne({ _id: lock._id, owner });
    return res.status(201).json({
      message: 'Super Admin account created successfully.',
      setupRequired: false,
    });
  } catch (error) {
    await AdminSetupLock.deleteOne({ _id: lock._id, owner });
    if (error.code === 11000) return res.status(409).json({ message: 'That username is already in use.' });
    throw error;
  }
}));

router.post('/auth/recovery/verify', recoveryLimiter, validate(z.object({
  body: z.object({ recoveryNumber: z.string().trim().regex(/^\d{12,64}$/) }),
  query: z.object({}),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const recoveryNumber = req.validated.body.recoveryNumber;
  const admin = await User.findOne({ role: 'SUPER_ADMIN' })
    .select('+recoveryNumberHash +recoveryFailedAttempts +recoveryLockedUntil +recoveryResetChallengeHash +recoveryResetChallengeExpires');

  if (admin?.recoveryLockedUntil && admin.recoveryLockedUntil > new Date()) {
    await recordActivity({ adminId: admin._id, adminEmail: admin.email, action: 'ADMIN_RECOVERY_LOCKOUT', result: 'DENIED', details: 'Recovery attempts temporarily locked' }).catch(() => {});
    return res.status(429).json({ message: 'Recovery is temporarily unavailable. Please try again later.' });
  }

  const hash = admin?.recoveryNumberHash || await dummyRecoveryHashPromise;
  const matched = await bcrypt.compare(recoveryNumber, hash);
  if (!matched || !admin) {
    if (admin) {
      const failedAttempts = (admin.recoveryFailedAttempts || 0) + 1;
      const update = { recoveryFailedAttempts: failedAttempts };
      if (failedAttempts >= 5) {
        update.recoveryLockedUntil = new Date(Date.now() + 15 * 60 * 1000);
        await recordActivity({ adminId: admin._id, adminEmail: admin.email, action: 'ADMIN_RECOVERY_LOCKOUT', result: 'DENIED', details: 'Recovery failed-attempt lockout started' }).catch(() => {});
      } else {
        await recordActivity({ adminId: admin._id, adminEmail: admin.email, action: 'ADMIN_RECOVERY_FAILED', result: 'FAILED', details: 'Invalid recovery number' }).catch(() => {});
      }
      await User.updateOne({ _id: admin._id }, { $set: update });
    }
    return res.status(401).json({ message: 'The recovery details could not be verified.' });
  }

  const challenge = crypto.randomBytes(32).toString('hex');
  const challengeHash = crypto.createHash('sha256').update(challenge).digest('hex');
  await User.updateOne({ _id: admin._id }, {
    $set: {
      recoveryFailedAttempts: 0,
      recoveryLockedUntil: null,
      recoveryResetChallengeHash: challengeHash,
      recoveryResetChallengeExpires: new Date(Date.now() + 10 * 60 * 1000),
    },
  });
  await recordActivity({ adminId: admin._id, adminEmail: admin.email, action: 'ADMIN_RECOVERY_VERIFIED', result: 'SUCCESS' }).catch(() => {});
  return res.json({ challenge, expiresInSeconds: 600 });
}));

router.post('/auth/recovery/reset', recoveryLimiter, validate(z.object({
  body: z.object({
    challenge: z.string().length(64).regex(/^[a-f0-9]+$/),
    username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/),
    password: z.string().min(12).max(72),
    confirmPassword: z.string().min(12).max(72),
  }),
  query: z.object({}),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const { challenge, username, password, confirmPassword } = req.validated.body;
  if (password !== confirmPassword) return res.status(400).json({ message: 'Passwords do not match.' });
  if (!strongPassword(password)) {
    return res.status(400).json({ message: 'Password must include 12 characters with uppercase, lowercase, number and symbol.' });
  }

  const challengeHash = crypto.createHash('sha256').update(challenge).digest('hex');
  const admin = await User.findOne({
    role: 'SUPER_ADMIN',
    recoveryResetChallengeHash: challengeHash,
    recoveryResetChallengeExpires: { $gt: new Date() },
  }).select('+recoveryResetChallengeHash +recoveryResetChallengeExpires');

  if (!admin) return res.status(401).json({ message: 'The recovery session is invalid or has expired.' });

  const existing = await User.findOne({ username: username.toLowerCase(), _id: { $ne: admin._id } }).select('_id');
  if (existing) return res.status(409).json({ message: 'That username is already in use.' });

  const passwordHash = await bcrypt.hash(password, 12);
  await User.updateOne({ _id: admin._id }, {
    $set: {
      username: username.toLowerCase(),
      email: `${username.toLowerCase()}@super-admin.local`,
      passwordHash,
      recoveryResetChallengeHash: null,
      recoveryResetChallengeExpires: null,
      recoveryFailedAttempts: 0,
      recoveryLockedUntil: null,
    },
    $inc: { adminSessionVersion: 1 },
  });
  await recordActivity({ adminId: admin._id, adminEmail: admin.email, action: 'ADMIN_RECOVERY_RESET', result: 'SUCCESS', details: 'Admin username and password recovered' });
  return res.json({ message: 'Admin credentials have been reset successfully.' });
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
  const adminSetting = await SuperAdminSetting.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global', inactivityDays: 30 } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  const inactiveBefore = new Date(now.getTime() - (adminSetting.inactivityDays || 30) * 86400000);
  const [totalUsers, activeUsers, inactiveUsers, blockedUsers, unknownUsers, newThisMonth, expenses, incomes, savings, salaries, recentUsers, recentActivity] = await Promise.all([
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' } }),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, isBlocked: { $ne: true }, lastActiveAt: { $gte: inactiveBefore } }),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, isBlocked: { $ne: true }, lastActiveAt: { $lt: inactiveBefore } }),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, isBlocked: true }),
    User.countDocuments({ role: { $ne: 'SUPER_ADMIN' }, lastActiveAt: null }),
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
      inactiveUsers,
      blockedUsers,
      unknownUsers,
      inactivityDays: adminSetting.inactivityDays || 30,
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
    status: z.enum(['all', 'active', 'inactive', 'blocked', 'unknown']).optional(),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const { search = '', status = 'all', page = 1, limit = 20 } = req.validated.query;
  const adminSetting = await SuperAdminSetting.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global', inactivityDays: 30 } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  const inactivityDays = adminSetting.inactivityDays || 30;
  const inactiveBefore = new Date(Date.now() - inactivityDays * 24 * 60 * 60 * 1000);
  const filter = { role: { $ne: 'SUPER_ADMIN' } };
  if (search) {
    filter.$or = [
      { username: { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } },
      { _id: mongoose.isValidObjectId(search) ? new mongoose.Types.ObjectId(search) : null },
    ];
  }
  if (status === 'blocked') filter.isBlocked = true;
  if (status === 'active') {
    filter.isBlocked = { $ne: true };
    filter.lastActiveAt = { $gte: inactiveBefore };
  }
  if (status === 'inactive') {
    filter.isBlocked = { $ne: true };
    filter.lastActiveAt = { $lt: inactiveBefore };
  }
  if (status === 'unknown') filter.lastActiveAt = null;

  const [allUsers, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 })
      .select('_id username email isBlocked blockReason blockedAt lastActiveAt createdAt updatedAt').lean(),
    User.countDocuments(filter),
  ]);
  const users = allUsers.slice((page - 1) * limit, page * limit).map((user) => {
    if (!user.lastActiveAt) {
      return { ...user, activityStatus: 'unknown', daysInactive: null };
    }
    const ageMs = Date.now() - new Date(user.lastActiveAt).getTime();
    const daysInactive = Math.max(0, Math.floor(ageMs / 86400000));
    return {
      ...user,
      activityStatus: user.isBlocked ? 'blocked' : (new Date(user.lastActiveAt) >= inactiveBefore ? 'active' : 'inactive'),
      daysInactive,
    };
  });
  res.json({ users, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

router.get('/users/:id', validate(z.object({
  body: z.object({}),
  query: z.object({}),
  params: z.object({ id: z.string().length(24) }),
})), asyncRoute(async (req, res) => {
  const user = await User.findOne({ _id: req.validated.params.id, role: { $ne: 'SUPER_ADMIN' } })
    .select('_id username email isBlocked blockReason blockedAt lastActiveAt createdAt updatedAt salaryPeriod');
  if (!user) return res.status(404).json({ message: 'User not found.' });
  res.json({ user });
}));

async function setUserBlocked(req, res, blocked) {
  const id = req.params.id;
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user identifier.' });
  const user = await User.findOne({ _id: id, role: { $ne: 'SUPER_ADMIN' } }).select('_id email username');
  if (!user) return res.status(404).json({ message: 'User not found.' });
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  await User.updateOne(
    { _id: id },
    {
      $set: blocked
        ? { isBlocked: true, blockReason: reason, blockedAt: new Date() }
        : { isBlocked: false, blockReason: '', blockedAt: null },
      ...(blocked ? { $inc: { userSessionVersion: 1 } } : {}),
    },
  );
  await recordActivity({
    adminId: req.adminId,
    adminEmail: req.admin.email,
    action: blocked ? 'USER_BLOCKED' : 'USER_UNBLOCKED',
    targetUserId: user._id,
    result: 'SUCCESS',
  });
  res.json({ message: blocked ? 'User has been blocked.' : 'User has been unblocked.' });
}

router.patch('/users/:id/block', validate(z.object({
  body: z.object({ reason: z.string().trim().max(500).optional().default('') }),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) }),
})), asyncRoute((req, res) => setUserBlocked(req, res, true)));
router.patch('/users/:id/unblock', validate(z.object({
  body: z.object({ reason: z.string().trim().max(500).optional().default('') }),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) }),
})), asyncRoute((req, res) => setUserBlocked(req, res, false)));

const permanentDeleteSchema = z.object({
  body: z.object({
    adminPassword: z.string().min(1).max(72),
    confirmation: z.literal('DELETE USER'),
  }),
  query: z.object({}),
  params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) }),
});

async function permanentlyDeleteUser(req, res) {
  console.log(`Admin permanent-delete route received: method=${req.method}`);
  const { adminPassword, confirmation } = req.validated.body;
  if (confirmation !== 'DELETE USER') return res.status(400).json({ message: 'Deletion confirmation phrase did not match.' });

  const admin = await User.findById(req.adminId).select('+passwordHash');
  if (!admin || !(await bcrypt.compare(adminPassword, admin.passwordHash))) {
    return res.status(401).json({ message: 'Super Admin password could not be verified.' });
  }

  const userId = req.validated.params.id;
  const user = await User.findOne({ _id: userId, role: { $ne: 'SUPER_ADMIN' } }).select('_id username email');
  if (!user) return res.status(404).json({ message: 'User not found.' });

  const session = await mongoose.startSession();
  let deletionSummary;
  try {
    await session.withTransaction(async () => {
      const deletionResults = await Promise.all([
        Expense.deleteMany({ userId }, { session }),
        AdditionalIncome.deleteMany({ userId }, { session }),
        Salary.deleteMany({ userId }, { session }),
        SavingsGoal.deleteMany({ userId }, { session }),
        SavingsTransaction.deleteMany({ userId }, { session }),
        Setting.deleteMany({ userId }, { session }),
        ExpenseCategory.deleteMany({ userId }, { session }),
        User.deleteOne({ _id: userId, role: { $ne: 'SUPER_ADMIN' } }, { session }),
      ]);

      const userDeletion = deletionResults[7];
      if (!userDeletion?.deletedCount) {
        throw Object.assign(new Error('The selected user account could not be deleted.'), { status: 409 });
      }

      await AdminActivity.create([{
        adminId: req.adminId,
        adminEmail: req.admin.email,
        action: 'USER_PERMANENT_DELETED',
        targetUserId: user._id,
        result: 'SUCCESS',
        details: `Permanently deleted user ${user.username}`,
      }], { session });

      deletionSummary = {
        expensesDeleted: deletionResults[0].deletedCount,
        additionalIncomeDeleted: deletionResults[1].deletedCount,
        salariesDeleted: deletionResults[2].deletedCount,
        savingsGoalsDeleted: deletionResults[3].deletedCount,
        savingsTransactionsDeleted: deletionResults[4].deletedCount,
        settingsDeleted: deletionResults[5].deletedCount,
        expenseCategoriesDeleted: deletionResults[6].deletedCount,
        userDeleted: userDeletion.deletedCount,
      };
    });
  } finally {
    await session.endSession();
  }

  console.log(`Admin permanent-delete transaction result: ${JSON.stringify(deletionSummary)}`);
  return res.json({
    message: 'The user account and associated financial data were permanently deleted.',
    deletionSummary,
  });
}

router.delete('/users/:id', validate(permanentDeleteSchema), asyncRoute(permanentlyDeleteUser));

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
  const adminSetting = await SuperAdminSetting.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global', inactivityDays: 30 } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  res.json({
    admin: { id: req.admin._id, email: req.admin.email, username: req.admin.username, role: req.admin.role },
    application: { version: process.env.npm_package_version || '1.0.0', name: 'Salary Track Super Admin' },
    inactivityDays: adminSetting.inactivityDays || 30,
  });
}));

router.patch('/settings/activity-inactivity', validate(z.object({
  body: z.object({ inactivityDays: z.coerce.number().int().min(1).max(3650) }),
  query: z.object({}),
  params: z.object({}),
})), asyncRoute(async (req, res) => {
  const inactivityDays = req.validated.body.inactivityDays;
  await SuperAdminSetting.findOneAndUpdate(
    { key: 'global' },
    { $set: { inactivityDays } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await recordActivity({
    adminId: req.adminId,
    adminEmail: req.admin.email,
    action: 'SYSTEM_SETTINGS_CHANGED',
    result: 'SUCCESS',
    details: `Inactive threshold changed to ${inactivityDays} days`,
  });
  res.json({ inactivityDays });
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
