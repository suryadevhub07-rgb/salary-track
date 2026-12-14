const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Extracts a JWT from the request using two strategies (in priority order):
 *
 * 1. Authorization: Bearer <token>  — used by Capacitor mobile clients.
 *    Mobile WebViews cannot reliably send httpOnly cross-origin cookies, so
 *    the mobile client stores the JWT securely and attaches it as a header.
 *
 * 2. finance_token httpOnly cookie   — used by the web browser and the
 *    Electron desktop app. This path is completely unchanged.
 *
 * Both strategies produce req.userId from the same JWT_SECRET, so the same
 * token works with either delivery mechanism.
 */
function extractToken(req) {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookie = req.cookies?.finance_token;
  if (cookie) return { token: cookie, source: 'cookie' };
  return null;
}

async function requireAuth(req, res, next) {
  const extracted = extractToken(req);
  if (!extracted) {
    return res.status(401).json({ message: 'Please log in to continue.' });
  }

  try {
    const payload = jwt.verify(extracted.token, process.env.JWT_SECRET);
    const user = await User.findById(payload.sub).select('_id isBlocked role userSessionVersion lastActiveAt');
    if (!user) {
      if (extracted.source === 'cookie') res.clearCookie('finance_token', cookieOptions());
      return res.status(401).json({ message: 'Your account is no longer available. Please log in again.' });
    }
    if (user.isBlocked) {
      if (extracted.source === 'cookie') res.clearCookie('finance_token', cookieOptions());
      return res.status(403).json({ message: 'Your account is temporarily unavailable. Please contact support.' });
    }
    if (payload.userSessionVersion !== undefined
      && payload.userSessionVersion !== (user.userSessionVersion || 0)) {
      if (extracted.source === 'cookie') res.clearCookie('finance_token', cookieOptions());
      return res.status(401).json({ message: 'Your session has expired. Please log in again.' });
    }
    if (user.role === 'SUPER_ADMIN') {
      if (extracted.source === 'cookie') res.clearCookie('finance_token', cookieOptions());
      return res.status(403).json({ message: 'Super Admin accounts must use the administration application.' });
    }
    req.userId = payload.sub;
    req.authSource = extracted.source; // available to routes if needed
    const throttleMs = 5 * 60 * 1000;
    if (!user.lastActiveAt || Date.now() - new Date(user.lastActiveAt).getTime() >= throttleMs) {
      void User.updateOne(
        { _id: user._id, $or: [{ lastActiveAt: null }, { lastActiveAt: { $lt: new Date(Date.now() - throttleMs) } }] },
        { $set: { lastActiveAt: new Date() } },
      ).catch(() => {});
    }
    next();
  } catch {
    // Only clear the cookie when that is what was used; leave bearer tokens
    // to the client to discard.
    if (extracted.source === 'cookie') {
      res.clearCookie('finance_token', cookieOptions());
    }
    return res.status(401).json({ message: 'Your session has expired. Please log in again.' });
  }
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
  };
}

module.exports = { requireAuth, cookieOptions };
