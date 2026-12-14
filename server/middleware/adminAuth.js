const jwt = require('jsonwebtoken');
const User = require('../models/User');
const AdminActivity = require('../models/AdminActivity');

const ADMIN_COOKIE = 'salary_track_admin_token';

function adminCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/admin',
  };
}

function extractAdminToken(req) {
  const authorization = req.headers.authorization;
  if (authorization?.startsWith('Bearer ')) {
    return authorization.slice(7).trim();
  }
  return req.cookies?.[ADMIN_COOKIE] || null;
}

async function recordUnauthorized(req, details) {
  await AdminActivity.create({
    adminEmail: '',
    action: 'UNAUTHORIZED_ACCESS',
    result: 'DENIED',
    details,
  }).catch(() => {});
}

async function requireSuperAdmin(req, res, next) {
  const token = extractAdminToken(req);
  if (!token) {
    void recordUnauthorized(req, 'Missing admin token');
    return res.status(401).json({ message: 'Admin authentication is required.' });
  }

  try {
    const secret = process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET;
    const payload = jwt.verify(token, secret);
    if (payload.type !== 'SUPER_ADMIN') {
      void recordUnauthorized(req, 'Invalid admin token type');
      return res.status(403).json({ message: 'Super Admin access is required.' });
    }
    const admin = await User.findById(payload.sub).select('+passwordHash +adminSessionVersion');
    if (!admin || admin.role !== 'SUPER_ADMIN' || admin.isBlocked) {
      res.clearCookie(ADMIN_COOKIE, adminCookieOptions());
      void recordUnauthorized(req, 'Admin account unavailable or blocked');
      return res.status(401).json({ message: 'Your admin session is no longer valid.' });
    }
    if (payload.adminSessionVersion !== undefined
      && payload.adminSessionVersion !== (admin.adminSessionVersion || 0)) {
      res.clearCookie(ADMIN_COOKIE, adminCookieOptions());
      void recordUnauthorized(req, 'Admin session revoked');
      return res.status(401).json({ message: 'Your admin session has been revoked.' });
    }
    req.admin = admin;
    req.adminId = admin._id;
    if (req.method === 'DELETE' && req.path.startsWith('/users/')) {
      console.log('Super Admin DELETE authorization: SUCCESS');
    }
    next();
  } catch {
    res.clearCookie(ADMIN_COOKIE, adminCookieOptions());
    void recordUnauthorized(req, 'Invalid or expired admin token');
    return res.status(401).json({ message: 'Your admin session has expired.' });
  }
}

module.exports = { requireSuperAdmin, adminCookieOptions, ADMIN_COOKIE };
