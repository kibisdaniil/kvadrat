import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { q } from '../db.js';
import { issueToken, clearToken, requireUser, publicUser, isBlocked } from '../auth.js';
import { z, parse, wrap, bad, HttpError, normalizePhone } from '../util.js';
import { processAvatar, removeFiles } from '../images.js';

const r = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: Number(process.env.AUTH_RATE_LIMIT || 30), standardHeaders: true, legacyHeaders: false, message: { error: 'Слишком много попыток, попробуйте позже' } });

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Некорректный e-mail'),
  password: z.string().min(8, 'Пароль не короче 8 символов').max(100),
  name: z.string().trim().min(2, 'Укажите имя').max(80),
  phone: z.string().optional().nullable(),
  account_type: z.enum(['individual', 'agent', 'company']).default('individual'),
  company_name: z.string().trim().max(120).optional().nullable(),
  unp: z.string().trim().regex(/^\d{9}$/, 'УНП — 9 цифр').optional().nullable().or(z.literal('')),
}).superRefine((d, ctx) => {
  if (d.account_type !== 'individual') {
    if (!d.company_name) ctx.addIssue({ code: 'custom', path: ['company_name'], message: 'Укажите название организации/ИП' });
    if (!d.unp) ctx.addIssue({ code: 'custom', path: ['unp'], message: 'Укажите УНП (9 цифр)' });
  }
});

// Анонимные события (до входа) привязываем к пользователю — рекомендации «не теряются»
const adoptAnon = (userId, anonId) => anonId && q.run('UPDATE events SET user_id=? WHERE anon_id=? AND user_id IS NULL', userId, anonId);

r.post('/register', authLimiter, wrap(async (req, res) => {
  const d = parse(registerSchema, req.body);
  if (q.get('SELECT 1 FROM users WHERE email=?', d.email)) throw new HttpError(409, 'Этот e-mail уже зарегистрирован');
  const phone = d.phone ? normalizePhone(d.phone) : null;
  if (d.phone && !phone) throw bad('phone: Номер в формате +375 29 123-45-67');
  const hash = await bcrypt.hash(d.password, 11);
  const info = q.run(
    'INSERT INTO users(email,password_hash,name,phone,account_type,company_name,unp) VALUES(?,?,?,?,?,?,?)',
    d.email, hash, d.name, phone, d.account_type, d.account_type === 'individual' ? null : d.company_name, d.account_type === 'individual' ? null : d.unp);
  const user = q.get('SELECT * FROM users WHERE id=?', Number(info.lastInsertRowid));
  adoptAnon(user.id, req.anonId);
  issueToken(res, user);
  res.status(201).json({ user: publicUser(user) });
}));

r.post('/login', authLimiter, wrap(async (req, res) => {
  const d = parse(z.object({ email: z.string().trim().toLowerCase(), password: z.string() }), req.body);
  const u = q.get('SELECT * FROM users WHERE email=?', d.email);
  const ok = u && (await bcrypt.compare(d.password, u.password_hash));
  if (!ok) throw new HttpError(401, 'Неверный e-mail или пароль');
  if (isBlocked(u)) throw new HttpError(403, `Аккаунт заблокирован${u.block_reason ? ': ' + u.block_reason : ''}${u.blocked_until ? ' до ' + u.blocked_until.slice(0, 10) : ''}`);
  adoptAnon(u.id, req.anonId);
  issueToken(res, u);
  res.json({ user: publicUser(u) });
}));

r.post('/logout', (_req, res) => { clearToken(res); res.json({ ok: true }); });

r.get('/me', (req, res) => res.json({ user: publicUser(req.user) }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

r.patch('/me', requireUser, upload.single('avatar'), wrap(async (req, res) => {
  const d = parse(z.object({
    name: z.string().trim().min(2).max(80).optional(),
    phone: z.string().optional().nullable(),
    email: z.string().trim().toLowerCase().email().optional(),
    company_name: z.string().trim().max(120).optional().nullable(),
    unp: z.string().trim().regex(/^\d{9}$/, 'УНП — 9 цифр').optional().nullable().or(z.literal('')),
    current_password: z.string().optional(),
  }), req.body);
  const u = req.user;
  if (d.email && d.email !== u.email) {
    if (!d.current_password || !(await bcrypt.compare(d.current_password, u.password_hash))) throw bad('Для смены e-mail введите текущий пароль');
    if (q.get('SELECT 1 FROM users WHERE email=? AND id!=?', d.email, u.id)) throw new HttpError(409, 'Этот e-mail уже занят');
  }
  let phone = u.phone;
  if (d.phone !== undefined) { phone = d.phone ? normalizePhone(d.phone) : null; if (d.phone && !phone) throw bad('phone: Номер в формате +375 29 123-45-67'); }
  let avatar = u.avatar;
  if (req.file) { avatar = await processAvatar(req.file.buffer); await removeFiles(u.avatar); }
  const unpChanged = d.unp !== undefined && (d.unp || null) !== u.unp;
  q.run('UPDATE users SET name=?, phone=?, email=?, avatar=?, company_name=?, unp=?, verified=? WHERE id=?',
    d.name ?? u.name, phone, d.email ?? u.email, avatar,
    d.company_name !== undefined ? d.company_name : u.company_name, d.unp !== undefined ? (d.unp || null) : u.unp,
    unpChanged ? 0 : u.verified, u.id);
  res.json({ user: publicUser(q.get('SELECT * FROM users WHERE id=?', u.id)) });
}));

r.post('/password', requireUser, authLimiter, wrap(async (req, res) => {
  const d = parse(z.object({ current_password: z.string(), new_password: z.string().min(8).max(100) }), req.body);
  if (!(await bcrypt.compare(d.current_password, req.user.password_hash))) throw bad('Текущий пароль неверен');
  q.run('UPDATE users SET password_hash=?, token_version=token_version+1 WHERE id=?', await bcrypt.hash(d.new_password, 11), req.user.id);
  issueToken(res, q.get('SELECT * FROM users WHERE id=?', req.user.id)); // эта сессия остаётся, остальные завершаются
  res.json({ ok: true });
}));

export default r;
