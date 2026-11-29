import { Router } from 'express';
import { q, tx, getSetting, setSetting } from '../db.js';
import { requireAdmin } from '../auth.js';
import { serialize } from '../listings.js';
import { parse, wrap, notFound, bad, z, intParam, addDays } from '../util.js';
import { getParams, saveParams, DEFAULT_PARAMS, recommend, invalidateModel } from '../recommender.js';

const r = Router();
r.use(requireAdmin);
const audit = (req, action, details) => q.run('INSERT INTO audit_log(admin_id,action,details) VALUES(?,?,?)', req.user.id, action, JSON.stringify(details ?? {}));

r.get('/stats', wrap((_req, res) => {
  const one = (sql) => q.get(sql).n;
  res.json({
    users: one('SELECT COUNT(*) n FROM users'),
    listings_active: one("SELECT COUNT(*) n FROM listings WHERE status='active'"),
    moderation: one("SELECT COUNT(*) n FROM listings WHERE status='moderation'"),
    complaints_open: one("SELECT COUNT(*) n FROM complaints WHERE status='open'"),
    views_7d: one("SELECT COUNT(*) n FROM events WHERE type='view' AND created_at > datetime('now','-7 days')"),
    revenue_30d: q.get("SELECT COALESCE(SUM(amount_byn),0) n FROM payments WHERE status='paid' AND paid_at > datetime('now','-30 days')").n,
    daily: q.all(`SELECT date(created_at) d, SUM(type='view') views, SUM(type IN ('favorite','phone','message')) contacts
                    FROM events WHERE created_at > datetime('now','-14 days') GROUP BY d ORDER BY d`),
  });
}));

// ── пользователи ──
r.get('/users', wrap((req, res) => {
  const s = String(req.query.q || '').trim();
  const rows = s
    ? q.all(`SELECT id,email,name,phone,account_type,company_name,unp,verified,role,status,blocked_until,block_reason,created_at,
              (SELECT COUNT(*) FROM listings l WHERE l.user_id=users.id) listings
              FROM users WHERE email LIKE ? OR phone LIKE ? OR CAST(id AS TEXT)=? OR name LIKE ? ORDER BY id DESC LIMIT 100`, `%${s}%`, `%${s.replace(/\D/g, '') || '@@'}%`, s, `%${s}%`)
    : q.all(`SELECT id,email,name,phone,account_type,company_name,unp,verified,role,status,blocked_until,block_reason,created_at,
              (SELECT COUNT(*) FROM listings l WHERE l.user_id=users.id) listings FROM users ORDER BY id DESC LIMIT 100`);
  res.json({ items: rows });
}));
r.post('/users/:id/block', wrap((req, res) => {
  const id = intParam(req.params.id);
  const d = parse(z.object({ days: z.number().int().min(0).max(3650).default(0), reason: z.string().trim().max(300).optional() }), req.body);
  const u = q.get('SELECT * FROM users WHERE id=?', id);
  if (!u) throw notFound();
  if (u.role === 'admin') throw bad('Нельзя заблокировать администратора');
  q.run("UPDATE users SET status='blocked', blocked_until=?, block_reason=? WHERE id=?", d.days ? addDays(d.days) : null, d.reason ?? null, id);
  q.run("UPDATE listings SET status='archived', moderation_note='Аккаунт заблокирован' WHERE user_id=? AND status IN ('active','moderation')", id);
  audit(req, 'block_user', { id, ...d });
  res.json({ ok: true });
}));
r.post('/users/:id/unblock', wrap((req, res) => {
  q.run("UPDATE users SET status='active', blocked_until=NULL, block_reason=NULL WHERE id=?", intParam(req.params.id));
  audit(req, 'unblock_user', { id: req.params.id });
  res.json({ ok: true });
}));
r.post('/users/:id/verify', wrap((req, res) => {
  const { verified } = parse(z.object({ verified: z.boolean() }), req.body);
  q.run('UPDATE users SET verified=? WHERE id=?', verified ? 1 : 0, intParam(req.params.id));
  audit(req, 'verify_user', { id: req.params.id, verified });
  res.json({ ok: true });
}));

// ── модерация ──
r.get('/moderation', wrap((_req, res) => {
  const rows = q.all("SELECT * FROM listings WHERE status='moderation' ORDER BY updated_at");
  res.json({ items: serialize(rows, { detail: true }) });
}));
r.post('/listings/:id/moderate', wrap((req, res) => {
  const d = parse(z.object({ action: z.enum(['approve', 'reject', 'archive']), note: z.string().trim().max(500).optional() }), req.body);
  const id = intParam(req.params.id);
  if (!q.get('SELECT 1 FROM listings WHERE id=?', id)) throw notFound();
  if (d.action === 'approve') q.run("UPDATE listings SET status='active', moderation_note=NULL, published_at=COALESCE(published_at, datetime('now')), expires_at=? WHERE id=?", addDays(60), id);
  else if (d.action === 'reject') q.run("UPDATE listings SET status='rejected', moderation_note=? WHERE id=?", d.note || 'Не прошло модерацию', id);
  else q.run("UPDATE listings SET status='archived', moderation_note=?, promo_weight=0 WHERE id=?", d.note || 'Снято администрацией', id);
  audit(req, 'moderate_listing', { id, ...d });
  res.json({ ok: true });
}));

// ── жалобы ──
r.get('/complaints', wrap((req, res) => {
  const st = req.query.status === 'all' ? null : (req.query.status || 'open');
  const rows = q.all(`SELECT c.*, ru.email reporter_email, l.title listing_title, l.status listing_status, l.user_id listing_owner,
        tu.name target_name FROM complaints c
        JOIN users ru ON ru.id=c.reporter_id LEFT JOIN listings l ON l.id=c.listing_id LEFT JOIN users tu ON tu.id=c.target_user_id
        ${st ? 'WHERE c.status=?' : ''} ORDER BY c.id DESC LIMIT 200`, ...(st ? [st] : []));
  res.json({ items: rows });
}));
r.post('/complaints/:id/resolve', wrap((req, res) => {
  const d = parse(z.object({ outcome: z.enum(['dismiss', 'archive_listing', 'block_owner']), note: z.string().trim().max(300).optional() }), req.body);
  const c = q.get('SELECT * FROM complaints WHERE id=?', intParam(req.params.id));
  if (!c) throw notFound();
  tx(() => {
    if (d.outcome === 'archive_listing' && c.listing_id) q.run("UPDATE listings SET status='archived', moderation_note='Нарушение правил', promo_weight=0 WHERE id=?", c.listing_id);
    if (d.outcome === 'block_owner') {
      const uid = c.target_user_id || q.get('SELECT user_id FROM listings WHERE id=?', c.listing_id)?.user_id;
      if (uid && q.get('SELECT role FROM users WHERE id=?', uid)?.role !== 'admin') {
        q.run("UPDATE users SET status='blocked', block_reason=? WHERE id=?", d.note || 'Нарушение правил', uid);
        q.run("UPDATE listings SET status='archived', moderation_note='Аккаунт заблокирован' WHERE user_id=? AND status IN ('active','moderation')", uid);
      }
    }
    q.run('UPDATE complaints SET status=?, resolution=? WHERE id=?', d.outcome === 'dismiss' ? 'dismissed' : 'resolved', d.note || d.outcome, c.id);
  });
  audit(req, 'resolve_complaint', { id: c.id, ...d });
  res.json({ ok: true });
}));

// ── тарифы ──
const tariffSchema = z.object({
  code: z.string().trim().regex(/^[a-z0-9_-]{2,30}$/), name: z.string().trim().min(2).max(60), description: z.string().trim().max(300).optional().nullable(),
  days: z.number().int().min(1).max(365), price_byn: z.number().min(0).max(100000), boost: z.number().min(0).max(3), active: z.boolean().default(true),
});
r.get('/tariffs', wrap((_req, res) => res.json({ items: q.all('SELECT * FROM tariffs ORDER BY price_byn') })));
r.post('/tariffs', wrap((req, res) => {
  const d = parse(tariffSchema, req.body);
  q.run('INSERT INTO tariffs(code,name,description,days,price_byn,boost,active) VALUES(?,?,?,?,?,?,?)', d.code, d.name, d.description ?? null, d.days, d.price_byn, d.boost, d.active ? 1 : 0);
  audit(req, 'tariff_create', d); res.status(201).json({ ok: true });
}));
r.put('/tariffs/:id', wrap((req, res) => {
  const d = parse(tariffSchema, req.body);
  q.run('UPDATE tariffs SET code=?,name=?,description=?,days=?,price_byn=?,boost=?,active=? WHERE id=?', d.code, d.name, d.description ?? null, d.days, d.price_byn, d.boost, d.active ? 1 : 0, intParam(req.params.id));
  audit(req, 'tariff_update', { id: req.params.id, ...d }); res.json({ ok: true });
}));

// ── рекомендательная система ──
r.get('/recommender', wrap((_req, res) => res.json({ params: getParams(), defaults: DEFAULT_PARAMS })));
const num = (a, b) => z.number().min(a).max(b);
r.put('/recommender', wrap((req, res) => {
  const d = parse(z.object({
    weights: z.object({ content: num(0, 1), cf: num(0, 1), popularity: num(0, 1), freshness: num(0, 1), quality: num(0, 1), promo: num(0, 1) }),
    eventWeights: z.object({ view: num(0, 20), compare: num(0, 20), favorite: num(0, 20), phone: num(0, 20), message: num(0, 20) }),
    halfLifeDays: num(1, 90), windowDays: num(7, 180), seenPenalty: num(0, 1), diversity: num(0, 1), seedItems: z.number().int().min(1).max(50),
  }), req.body);
  saveParams(d); audit(req, 'recommender_update', d);
  res.json({ params: getParams() });
}));
// Предпросмотр: что увидит пользователь с данным id при текущих (или переданных) настройках
r.post('/recommender/preview', wrap((req, res) => {
  const { user_id, weights, limit } = parse(z.object({ user_id: z.number().int().nullable().optional(), weights: z.record(z.string(), z.number()).optional(), limit: z.number().int().max(30).optional() }), req.body);
  invalidateModel();
  const recs = recommend({ userId: user_id ?? null, limit: limit || 10, override: weights ? { weights } : undefined });
  res.json({ items: recs.map((x) => ({ id: x.id, title: x.row.title, city: x.row.city, price_usd: x.row.price_usd, score: x.score, reason: x.reason.text, components: x.components })) });
}));

// ── общие настройки ──
r.get('/settings', wrap((_req, res) => res.json({ premoderation: getSetting('premoderation', false) })));
r.put('/settings', wrap((req, res) => {
  const d = parse(z.object({ premoderation: z.boolean() }), req.body);
  setSetting('premoderation', d.premoderation); audit(req, 'settings', d);
  res.json({ ok: true });
}));
r.get('/audit', wrap((_req, res) => res.json({ items: q.all('SELECT a.*, u.email FROM audit_log a LEFT JOIN users u ON u.id=a.admin_id ORDER BY a.id DESC LIMIT 100') })));

export default r;
