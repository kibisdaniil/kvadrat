import { Router } from 'express';
import { q } from '../db.js';
import { requireUser } from '../auth.js';
import { serialize } from '../listings.js';
import { parse, wrap, notFound, bad, z, intParam } from '../util.js';
import { invalidateModel } from '../recommender.js';

const r = Router();

// ── Избранное (максимум 100) ──
r.get('/favorites', requireUser, wrap((req, res) => {
  const rows = q.all(`SELECT l.* FROM favorites f JOIN listings l ON l.id=f.listing_id WHERE f.user_id=? AND l.status IN ('active','sold','archived') ORDER BY f.created_at DESC`, req.user.id);
  res.json({ items: serialize(rows, { viewerId: req.user.id }) });
}));
r.get('/favorites/ids', requireUser, wrap((req, res) =>
  res.json({ ids: q.all('SELECT listing_id id FROM favorites WHERE user_id=?', req.user.id).map((x) => x.id) })));

r.put('/favorites/:id', requireUser, wrap((req, res) => {
  const id = intParam(req.params.id);
  const l = q.get("SELECT id FROM listings WHERE id=? AND status='active'", id);
  if (!l) throw notFound('Объявление недоступно');
  const cnt = q.get('SELECT COUNT(*) n FROM favorites WHERE user_id=?', req.user.id).n;
  const has = q.get('SELECT 1 FROM favorites WHERE user_id=? AND listing_id=?', req.user.id, id);
  if (!has) {
    if (cnt >= 100) throw bad('В избранном может быть не более 100 объявлений');
    q.run('INSERT INTO favorites(user_id, listing_id) VALUES(?,?)', req.user.id, id);
    q.run("INSERT INTO events(user_id, listing_id, type) VALUES(?,?, 'favorite')", req.user.id, id);
  }
  res.json({ favorite: true });
}));
r.delete('/favorites/:id', requireUser, wrap((req, res) => {
  q.run('DELETE FROM favorites WHERE user_id=? AND listing_id=?', req.user.id, intParam(req.params.id));
  res.json({ favorite: false });
}));

// ── История просмотров (90 дней, последний просмотр каждого объявления) ──
r.get('/history', requireUser, wrap((req, res) => {
  const rows = q.all(`
    SELECT l.*, h.last_at FROM (
      SELECT listing_id, MAX(created_at) last_at FROM events
       WHERE user_id=? AND type='view' AND created_at >= datetime('now','-90 days') GROUP BY listing_id
    ) h JOIN listings l ON l.id=h.listing_id WHERE l.status IN ('active','sold','archived') ORDER BY h.last_at DESC LIMIT 200`, req.user.id);
  const items = serialize(rows, { viewerId: req.user.id });
  const at = new Map(rows.map((x) => [x.id, x.last_at]));
  res.json({ items: items.map((i) => ({ ...i, viewed_at: at.get(i.id) })) });
}));
r.delete('/history', requireUser, wrap((req, res) => {
  q.run("DELETE FROM events WHERE user_id=? AND type='view'", req.user.id);
  invalidateModel();
  res.json({ ok: true });
}));
r.delete('/history/:id', requireUser, wrap((req, res) => {
  q.run("DELETE FROM events WHERE user_id=? AND type='view' AND listing_id=?", req.user.id, intParam(req.params.id));
  res.json({ ok: true });
}));

// ── Мои объявления ──
r.get('/listings', requireUser, wrap((req, res) => {
  const rows = q.all(`SELECT * FROM listings WHERE user_id=? AND NOT (status IN ('archived','sold') AND updated_at < datetime('now','-90 days')) ORDER BY
      CASE status WHEN 'active' THEN 0 WHEN 'moderation' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, updated_at DESC`, req.user.id);
  const items = serialize(rows, { viewerId: req.user.id, detail: true });
  const stat = q.all(`SELECT listing_id id,
      SUM(type='favorite') fav, SUM(type IN ('phone','message')) contacts
    FROM events WHERE listing_id IN (SELECT id FROM listings WHERE user_id=?) GROUP BY listing_id`, req.user.id);
  const sm = new Map(stat.map((s) => [s.id, s]));
  res.json({ items: items.map((i) => ({ ...i, stats: { views: i.views_count, favorites: sm.get(i.id)?.fav || 0, contacts: sm.get(i.id)?.contacts || 0 } })) });
}));

// ── Сравнение ──
r.get('/compare', wrap((req, res) => {
  const ids = String(req.query.ids || '').split(',').map(Number).filter(Number.isFinite).slice(0, 4);
  if (!ids.length) return res.json({ items: [] });
  const rows = q.all(`SELECT * FROM listings WHERE id IN (${ids.map(() => '?').join(',')}) AND status='active'`, ...ids);
  const order = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => order.get(a.id) - order.get(b.id));
  if (req.user) for (const row of rows) q.run("INSERT INTO events(user_id, listing_id, type) SELECT ?,?, 'compare' WHERE NOT EXISTS (SELECT 1 FROM events WHERE user_id=? AND listing_id=? AND type='compare' AND created_at > datetime('now','-1 day'))", req.user.id, row.id, req.user.id, row.id);
  res.json({ items: serialize(rows, { viewerId: req.user?.id, detail: true }) });
}));

// ── Сохранённые поиски ──
r.get('/searches', requireUser, wrap((req, res) =>
  res.json({ items: q.all('SELECT * FROM saved_searches WHERE user_id=? ORDER BY id DESC', req.user.id).map((s) => ({ ...s, query: JSON.parse(s.query) })) })));
r.post('/searches', requireUser, wrap((req, res) => {
  const d = parse(z.object({ name: z.string().trim().min(1).max(80), query: z.record(z.string(), z.any()) }), req.body);
  if (q.get('SELECT COUNT(*) n FROM saved_searches WHERE user_id=?', req.user.id).n >= 30) throw bad('Не более 30 сохранённых поисков');
  const info = q.run('INSERT INTO saved_searches(user_id,name,query) VALUES(?,?,?)', req.user.id, d.name, JSON.stringify(d.query));
  res.status(201).json({ id: Number(info.lastInsertRowid) });
}));
r.delete('/searches/:id', requireUser, wrap((req, res) => {
  q.run('DELETE FROM saved_searches WHERE id=? AND user_id=?', intParam(req.params.id), req.user.id);
  res.json({ ok: true });
}));

// ── Жалобы ──
r.post('/complaints', requireUser, wrap((req, res) => {
  const d = parse(z.object({
    listing_id: z.number().int().optional(), target_user_id: z.number().int().optional(),
    reason: z.enum(['fraud', 'wrong_info', 'foreign_photos', 'outdated', 'spam', 'abuse']),
    text: z.string().trim().max(1000).optional(),
  }).refine((x) => x.listing_id || x.target_user_id, 'Не указан объект жалобы'), req.body);
  if (d.listing_id && q.get('SELECT 1 FROM complaints WHERE reporter_id=? AND listing_id=? AND status=\'open\'', req.user.id, d.listing_id)) throw bad('Вы уже отправили жалобу на это объявление');
  q.run('INSERT INTO complaints(reporter_id,listing_id,target_user_id,reason,text) VALUES(?,?,?,?,?)', req.user.id, d.listing_id ?? null, d.target_user_id ?? null, d.reason, d.text ?? null);
  // три открытых жалобы от разных людей — объявление автоматически уходит на проверку
  if (d.listing_id) {
    const n = q.get("SELECT COUNT(DISTINCT reporter_id) n FROM complaints WHERE listing_id=? AND status='open'", d.listing_id).n;
    if (n >= 3) q.run("UPDATE listings SET status='moderation', moderation_note='Несколько жалоб — проверка' WHERE id=? AND status='active'", d.listing_id);
  }
  res.status(201).json({ ok: true });
}));

// ── Счётчики для шапки ──
r.get('/counters', requireUser, wrap((req, res) => {
  const fav = q.get('SELECT COUNT(*) n FROM favorites WHERE user_id=?', req.user.id).n;
  const unread = q.get(`SELECT COUNT(*) n FROM messages m JOIN conversations c ON c.id=m.conversation_id
      WHERE m.read_at IS NULL AND m.sender_id != ? AND (c.buyer_id=? OR c.seller_id=?)`, req.user.id, req.user.id, req.user.id).n;
  res.json({ favorites: fav, unread });
}));

// ── Платежи пользователя ──
r.get('/payments', requireUser, wrap((req, res) =>
  res.json({ items: q.all(`SELECT p.*, t.name tariff_name, l.title listing_title FROM payments p JOIN tariffs t ON t.id=p.tariff_id JOIN listings l ON l.id=p.listing_id WHERE p.user_id=? ORDER BY p.id DESC LIMIT 50`, req.user.id) })));

export default r;
