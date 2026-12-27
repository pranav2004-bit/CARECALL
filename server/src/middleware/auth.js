import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { forbidden, unauthorized } from './errors.js';

export const SESSION_COOKIE = 'cc_session';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: `${config.jwtTtlHours}h`,
  });
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    // 'none' lets the cookie travel when the web app is hosted on a different origin
    // than the API (e.g. Vercel + Render); it requires Secure, which production has.
    sameSite: config.isProduction ? 'none' : 'lax',
    secure: config.isProduction,
    maxAge: config.jwtTtlHours * 3600 * 1000,
    path: '/',
  };
}

/** Reads the token from the session cookie (web) or a Bearer header (mobile app). */
export function tokenFromRequest(req) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return req.cookies?.[SESSION_COOKIE] || null;
}

export async function userFromToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    return await db.one(
      'SELECT id, role, name, email, phone, city, address, lat, lng FROM users WHERE id = $1 AND deleted_at IS NULL',
      [payload.sub],
    );
  } catch {
    return null;
  }
}

export async function requireAuth(req, res, next) {
  const user = await userFromToken(tokenFromRequest(req));
  if (!user) return next(unauthorized());
  req.user = user;
  next();
}

export const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
    next();
  };
