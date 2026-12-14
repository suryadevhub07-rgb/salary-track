const bcrypt = require('bcryptjs');
const express = require('express');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const User = require('../models/User');
const { cookieOptions, requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');
const { getSalaryAmounts } = require('../utils/salaryAmounts');

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Please try again in 15 minutes.' },
});

const registerSchema = z.object({
  body: z.object({
    username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/, 'Use 3–24 letters, numbers, or underscores for your username.'),
    email: z.email().max(254),
    password: z.string().min(8).max(72),
  }),
  query: z.object({}),
  params: z.object({}),
});
const loginSchema = z.object({
  body: z.object({
    username: z.string().trim().min(1).max(254),
    password: z.string().min(1).max(72),
  }),
  query: z.object({}),
  params: z.object({}),
});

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

/**
 * Signs a JWT for the given userId (7-day expiry).
 *
 * Returns the token string so it can be:
 *   - Set as an httpOnly cookie  → used by web browsers and Electron.
 *   - Returned in the JSON body  → used by Capacitor mobile clients that
 *     store it in secure device storage and send it as a Bearer header.
 *
 * Both consumers share the same token format and secret.
 */
function createSessionToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), userSessionVersion: user.userSessionVersion || 0 },
    process.env.JWT_SECRET,
    { expiresIn: '7d' },
  );
}

function setSessionCookie(res, user) {
  const token = createSessionToken(user);
  res.cookie('finance_token', token, { ...cookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });
  return token;
}

router.post(
  '/register',
  validate(registerSchema),
  asyncRoute(async (req, res) => {
    const { email, password } = req.validated.body;
    const username = req.validated.body.username.toLowerCase();
    const existing = await User.findOne({
      $or: [{ username }, { email: email.toLowerCase() }],
    }).select('_id username email');
    if (existing) {
      const field = existing.username.toLowerCase() === username.toLowerCase() ? 'username' : 'email';
      return res.status(409).json({ message: `An account with that ${field} already exists.` });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    try {
      const user = await User.create({ username, email, passwordHash });
      return res.status(201).json({ message: 'Account created. You can now log in.' });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ message: 'That username or email is already in use.' });
      }
      throw error;
    }
  }),
);

router.post(
  '/login',
  loginLimiter,
  validate(loginSchema),
  asyncRoute(async (req, res) => {
    const { username, password } = req.validated.body;
    const identifier = username.toLowerCase();
    const user = await User.findOne({
      $or: [{ username: identifier }, { email: identifier }],
    }).select('+passwordHash +userSessionVersion');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: 'The username or password is incorrect.' });
    }
    if (user.isBlocked) {
      return res.status(403).json({ message: 'Your account is temporarily unavailable. Please contact support.' });
    }
    if (user.role === 'SUPER_ADMIN') {
      return res.status(403).json({ message: 'Super Admin accounts must use the administration application.' });
    }

    await User.updateOne({ _id: user._id }, { $set: { lastActiveAt: new Date() } });
    const token = setSessionCookie(res, user);
    // token is included in the body so Capacitor mobile clients can store it
    // in secure device storage and send it as an Authorization: Bearer header.
    // Web browsers and Electron use the httpOnly cookie set above and can
    // ignore this field entirely.
    return res.json({ user: publicUser(user), token });
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) return res.status(401).json({ message: 'Your account is no longer available. Please log in again.' });
    if (user.isBlocked) return res.status(403).json({ message: 'This account has been blocked. Contact support.' });
    return res.json({ user: publicUser(user) });
  }),
);

router.post('/logout', (req, res) => {
  res.clearCookie('finance_token', cookieOptions());
  res.json({ message: 'You have been logged out.' });
});

module.exports = router;
