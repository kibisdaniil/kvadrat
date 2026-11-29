import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { config } from './config.js';
import { q } from './db.js';
import { HttpError } from './util.js';

const cookieOpts = (maxAgeMs) => ({
  httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: maxAgeMs, path: '/',
});

export function issueToken(res, user) {
  const token = jwt.sign({ uid: user.id, tv: user.token_version ?? 0 }, config.jwtSecret, { expiresIn: '30d' });
  res.cookie(config.cookieName, token, cookieOpts(30 * 86400000));
}
export const clearToken = (res) => res.clearCookie(config.cookieName, { path: '/' });

export const isBlocked = (u) =>
  u.status === 'blocked' && (!u.blocked_until || new Date(u.blocked_until.replace(' ', 'T') + 'Z') > new Date());

/** Подтягивает пользователя из куки и анонимный id для гостевых рекомендаций */
export function attachIdentity(req, res, next) {
  let anon = req.cookies?.kv_anon;
  if (!anon || !/^[a-f0-9]{24}$/.test(anon)) {
    anon = crypto.randomBytes(12).toString('hex');
    res.cookie('kv_anon', anon, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 180 * 86400000, path: '/' });
  }
  req.anonId = anon;
  req.user = null;
  const t = req.cookies?.[config.cookieName];
  if (t) {
    try {
      const { uid, tv } = jwt.verify(t, config.jwtSecret);
      const u = q.get('SELECT * FROM users WHERE id=?', uid);
      // token_version меняется при смене/сбросе пароля — все прежние сессии перестают действовать
      if (u && !isBlocked(u) && (tv ?? 0) === u.token_version) req.user = u;
    } catch { /* просроченный токен — гость */ }
  }
  next();
}

export const requireUser = (req, _res, next) =>
  req.user ? next() : next(new HttpError(401, 'Требуется вход в аккаунт'));
export const requireAdmin = (req, _res, next) =>
  !req.user ? next(new HttpError(401, 'Требуется вход')) : req.user.role === 'admin' ? next() : next(new HttpError(403, 'Только для администрации'));

export const publicUser = (u) => u && ({
  id: u.id, email: u.email, name: u.name, phone: u.phone, account_type: u.account_type,
  company_name: u.company_name, unp: u.unp, verified: !!u.verified, avatar: u.avatar ? `/uploads/${u.avatar}` : null,
  role: u.role, created_at: u.created_at,
});
