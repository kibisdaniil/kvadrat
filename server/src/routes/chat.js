import { Router } from 'express';
import { q } from '../db.js';
import { requireUser } from '../auth.js';
import { parse, wrap, notFound, forbidden, bad, z, intParam } from '../util.js';

const r = Router();

// ── SSE: доставка новых сообщений в реальном времени ──
const streams = new Map(); // userId -> Set<res>
export function pushTo(userId, event, data) {
  for (const res of streams.get(userId) || []) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

r.get('/stream', requireUser, (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  const set = streams.get(req.user.id) || new Set();
  set.add(res); streams.set(req.user.id, set);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); set.delete(res); if (!set.size) streams.delete(req.user.id); });
});

const convRow = (c, me) => {
  const other = q.get('SELECT id,name,account_type,company_name,avatar,verified FROM users WHERE id=?', c.buyer_id === me ? c.seller_id : c.buyer_id);
  const l = q.get('SELECT id,title,price,currency,status,city FROM listings WHERE id=?', c.listing_id);
  const photo = q.get('SELECT thumb FROM listing_photos WHERE listing_id=? ORDER BY position LIMIT 1', c.listing_id);
  const last = q.get('SELECT body, created_at, sender_id FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 1', c.id);
  const unread = q.get('SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND sender_id!=? AND read_at IS NULL', c.id, me).n;
  return {
    id: c.id, listing: l && { ...l, thumb: photo ? `/uploads/${photo.thumb}` : null },
    with: other && { id: other.id, name: other.account_type === 'individual' ? other.name : (other.company_name || other.name), avatar: other.avatar ? `/uploads/${other.avatar}` : null, verified: !!other.verified },
    last, unread,
  };
};
const mine = (req) => {
  const c = q.get('SELECT * FROM conversations WHERE id=?', intParam(req.params.id));
  if (!c) throw notFound('Диалог не найден');
  if (c.buyer_id !== req.user.id && c.seller_id !== req.user.id) throw forbidden();
  return c;
};

r.get('/', requireUser, wrap((req, res) => {
  const rows = q.all(`SELECT c.* FROM conversations c WHERE c.buyer_id=? OR c.seller_id=?
    ORDER BY COALESCE((SELECT MAX(id) FROM messages m WHERE m.conversation_id=c.id),0) DESC`, req.user.id, req.user.id);
  res.json({ items: rows.map((c) => convRow(c, req.user.id)) });
}));

// Начать диалог по объявлению (или продолжить существующий)
r.post('/', requireUser, wrap((req, res) => {
  const d = parse(z.object({ listing_id: z.number().int(), body: z.string().trim().min(1).max(2000) }), req.body);
  const l = q.get("SELECT id,user_id FROM listings WHERE id=? AND status='active'", d.listing_id);
  if (!l) throw notFound('Объявление недоступно');
  if (l.user_id === req.user.id) throw bad('Нельзя писать самому себе');
  let c = q.get('SELECT * FROM conversations WHERE listing_id=? AND buyer_id=?', l.id, req.user.id);
  if (!c) {
    const info = q.run('INSERT INTO conversations(listing_id,buyer_id,seller_id) VALUES(?,?,?)', l.id, req.user.id, l.user_id);
    c = q.get('SELECT * FROM conversations WHERE id=?', Number(info.lastInsertRowid));
    q.run("INSERT INTO events(user_id, listing_id, type) VALUES(?,?, 'message')", req.user.id, l.id);
  }
  const m = q.run('INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)', c.id, req.user.id, d.body);
  pushTo(l.user_id, 'message', { conversation_id: c.id, id: Number(m.lastInsertRowid) });
  res.status(201).json({ conversation_id: c.id });
}));

r.get('/:id/messages', requireUser, wrap((req, res) => {
  const c = mine(req);
  const after = intParam(req.query.after, 0);
  q.run('UPDATE messages SET read_at=datetime(\'now\') WHERE conversation_id=? AND sender_id!=? AND read_at IS NULL', c.id, req.user.id);
  const items = q.all('SELECT id, sender_id, body, created_at, read_at FROM messages WHERE conversation_id=? AND id>? ORDER BY id LIMIT 500', c.id, after);
  res.json({ conversation: convRow(c, req.user.id), items });
}));

r.post('/:id/messages', requireUser, wrap((req, res) => {
  const c = mine(req);
  const { body } = parse(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
  const recent = q.get("SELECT COUNT(*) n FROM messages WHERE sender_id=? AND created_at > datetime('now','-1 minute')", req.user.id).n;
  if (recent >= 20) throw bad('Слишком часто. Подождите минуту.');
  const m = q.run('INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)', c.id, req.user.id, body);
  const to = c.buyer_id === req.user.id ? c.seller_id : c.buyer_id;
  pushTo(to, 'message', { conversation_id: c.id, id: Number(m.lastInsertRowid) });
  res.status(201).json({ id: Number(m.lastInsertRowid) });
}));

export default r;
