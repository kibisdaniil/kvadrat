import { Router } from 'express';
import multer from 'multer';
import { q, tx, reindexListing, getSetting } from '../db.js';
import { requireUser } from '../auth.js';
import { search, serialize, listingSchema, writeListing, isPromoted } from '../listings.js';
import { recommend, hasSignals } from '../recommender.js';
import { parse, wrap, notFound, forbidden, bad, z, addDays, intParam } from '../util.js';
import { processPhoto, removeFiles } from '../images.js';

const r = Router();
const MAX_PHOTOS = 25;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 10 } });

const logEvent = (req, listingId, type) =>
  q.run('INSERT INTO events(user_id, anon_id, listing_id, type) VALUES(?,?,?,?)', req.user?.id ?? null, req.user ? null : req.anonId, listingId, type);

const ownListing = (req) => {
  const l = q.get('SELECT * FROM listings WHERE id=?', intParam(req.params.id));
  if (!l) throw notFound('Объявление не найдено');
  if (l.user_id !== req.user.id && req.user.role !== 'admin') throw forbidden();
  return l;
};

// ── Поиск ──
r.get('/', wrap((req, res) => res.json(search(req.query, req.user?.id))));

// ── Рекомендации (главная / кабинет) ──
r.get('/recommendations/feed', wrap((req, res) => {
  const hint = {
    deal_type: req.query.deal || undefined, property_type: req.query.type || undefined,
    city: req.query.city || undefined, rooms: req.query.rooms ? Number(req.query.rooms) : undefined,
  };
  const limit = Math.min(24, intParam(req.query.limit, 12));
  const t0 = performance.now();
  const recs = recommend({ userId: req.user?.id ?? null, anonId: req.anonId, hint, limit });
  const items = serialize(recs.map((x) => x.row), { viewerId: req.user?.id });
  const out = items.map((it, i) => ({ ...it, reason: recs[i].reason }));
  const personalized = hasSignals({ userId: req.user?.id ?? null, anonId: req.anonId });
  res.json({ items: out, personalized, ms: Math.round(performance.now() - t0) });
}));

// ── Карточка ──
r.get('/:id', wrap((req, res) => {
  const id = intParam(req.params.id);
  const l = q.get('SELECT * FROM listings WHERE id=?', id);
  if (!l) throw notFound('Объявление не найдено');
  const isOwner = req.user && (req.user.id === l.user_id || req.user.role === 'admin');
  if (l.status !== 'active' && !isOwner) throw notFound('Объявление недоступно');
  if (l.status === 'active' && !(req.user && req.user.id === l.user_id)) {
    // не засчитываем повторный просмотр одним и тем же посетителем чаще раза в 30 минут
    const dup = q.get(`SELECT 1 FROM events WHERE listing_id=? AND type='view' AND created_at > datetime('now','-30 minutes') AND ((? IS NOT NULL AND user_id=?) OR (user_id IS NULL AND anon_id=?))`,
      id, req.user?.id ?? null, req.user?.id ?? null, req.anonId);
    if (!dup) { logEvent(req, id, 'view'); q.run('UPDATE listings SET views_count=views_count+1 WHERE id=?', id); }
  }
  const [item] = serialize([l], { viewerId: req.user?.id, detail: true });
  if (isOwner) item.contact_phone = l.contact_phone;
  res.json({ item });
}));

r.get('/:id/similar', wrap((req, res) => {
  const id = intParam(req.params.id);
  const recs = recommend({ seedListingId: id, userId: req.user?.id ?? null, anonId: req.anonId, limit: 8 });
  res.json({ items: serialize(recs.map((x) => x.row), { viewerId: req.user?.id }) });
}));

r.post('/:id/phone', requireUser, wrap((req, res) => {
  const id = intParam(req.params.id);
  const l = q.get("SELECT l.contact_phone, u.phone FROM listings l JOIN users u ON u.id=l.user_id WHERE l.id=? AND l.status='active'", id);
  if (!l) throw notFound();
  logEvent(req, id, 'phone');
  res.json({ phone: l.contact_phone || l.phone || null });
}));

// ── Создание / редактирование ──
r.post('/', requireUser, wrap((req, res) => {
  const d = parse(listingSchema, req.body);
  const id = writeListing(null, req.user.id, d);
  reindexListing(id);
  res.status(201).json({ id });
}));

r.put('/:id', requireUser, wrap((req, res) => {
  const l = ownListing(req);
  const d = parse(listingSchema, req.body);
  writeListing(l.id, l.user_id, d);
  // существенная правка активного объявления при включённой премодерации → снова на проверку
  if (l.status === 'active' && getSetting('premoderation', false) && req.user.role !== 'admin') q.run("UPDATE listings SET status='moderation' WHERE id=?", l.id);
  reindexListing(l.id);
  res.json({ ok: true });
}));

r.post('/:id/submit', requireUser, wrap((req, res) => {
  const l = ownListing(req);
  if (!['draft', 'rejected', 'archived', 'sold'].includes(l.status)) throw bad('Объявление уже опубликовано');
  const n = q.get('SELECT COUNT(*) n FROM listing_photos WHERE listing_id=?', l.id).n;
  if (n < 1) throw bad('Добавьте хотя бы одно фото');
  if (!l.contact_phone && !req.user.phone) throw bad('Укажите телефон в объявлении или в профиле');
  const limitActive = req.user.account_type === 'individual' ? 10 : 500;
  if (q.get("SELECT COUNT(*) n FROM listings WHERE user_id=? AND status IN ('active','moderation')", l.user_id).n >= limitActive)
    throw bad(`Лимит активных объявлений: ${limitActive}`);
  const pre = getSetting('premoderation', false) && req.user.role !== 'admin';
  if (pre) q.run("UPDATE listings SET status='moderation', moderation_note=NULL WHERE id=?", l.id);
  else q.run("UPDATE listings SET status='active', moderation_note=NULL, published_at=datetime('now'), expires_at=? WHERE id=?", addDays(60), l.id);
  res.json({ status: pre ? 'moderation' : 'active' });
}));

r.post('/:id/status', requireUser, wrap((req, res) => {
  const l = ownListing(req);
  const { status } = parse(z.object({ status: z.enum(['archived', 'sold', 'active']) }), req.body);
  if (status === 'active') {
    if (!['archived', 'sold'].includes(l.status)) throw bad('Недопустимый переход статуса');
    const pre = getSetting('premoderation', false) && req.user.role !== 'admin';
    q.run('UPDATE listings SET status=?, published_at=datetime(\'now\'), expires_at=? WHERE id=?', pre ? 'moderation' : 'active', addDays(60), l.id);
  } else {
    if (!['active', 'moderation', 'draft'].includes(l.status)) throw bad('Недопустимый переход статуса');
    q.run('UPDATE listings SET status=?, promo_weight=0, promoted_until=NULL WHERE id=?', status, l.id);
  }
  res.json({ ok: true });
}));

r.post('/:id/renew', requireUser, wrap((req, res) => {
  const l = ownListing(req);
  if (l.status !== 'active') throw bad('Продлить можно только активное объявление');
  q.run("UPDATE listings SET expires_at=?, published_at=datetime('now') WHERE id=?", addDays(60), l.id);
  res.json({ ok: true });
}));

r.delete('/:id', requireUser, wrap(async (req, res) => {
  const l = ownListing(req);
  const photos = q.all('SELECT file, thumb FROM listing_photos WHERE listing_id=?', l.id);
  q.run('DELETE FROM listings WHERE id=?', l.id);
  q.run('DELETE FROM listings_fts WHERE rowid=?', l.id);
  await removeFiles(...photos.flatMap((p) => [p.file, p.thumb]));
  res.json({ ok: true });
}));

// ── Фото ──
r.post('/:id/photos', requireUser, upload.array('photos', 10), wrap(async (req, res) => {
  const l = ownListing(req);
  const have = q.get('SELECT COUNT(*) n, COALESCE(MAX(position),-1) m FROM listing_photos WHERE listing_id=?', l.id);
  if (!req.files?.length) throw bad('Файлы не получены');
  if (have.n + req.files.length > MAX_PHOTOS) throw bad(`Не более ${MAX_PHOTOS} фото`);
  const saved = [];
  // сжатие выполняется параллельно и вне основного потока (libvips-пул sharp)
  const results = await Promise.allSettled(req.files.map((f) => processPhoto(f.buffer)));
  let pos = have.m + 1;
  const errors = [];
  for (const [i, rs] of results.entries()) {
    if (rs.status === 'fulfilled') {
      const info = q.run('INSERT INTO listing_photos(listing_id,file,thumb,position) VALUES(?,?,?,?)', l.id, rs.value.file, rs.value.thumb, pos++);
      saved.push({ id: Number(info.lastInsertRowid), url: `/uploads/${rs.value.file}`, thumb: `/uploads/${rs.value.thumb}` });
    } else errors.push(req.files[i].originalname);
  }
  res.status(errors.length && !saved.length ? 400 : 201).json({ photos: saved, failed: errors });
}));

r.put('/:id/photos/order', requireUser, wrap((req, res) => {
  const l = ownListing(req);
  const { ids } = parse(z.object({ ids: z.array(z.number().int()).max(MAX_PHOTOS) }), req.body);
  tx(() => ids.forEach((pid, i) => q.run('UPDATE listing_photos SET position=? WHERE id=? AND listing_id=?', i, pid, l.id)));
  res.json({ ok: true });
}));

r.delete('/:id/photos/:photoId', requireUser, wrap(async (req, res) => {
  const l = ownListing(req);
  const p = q.get('SELECT * FROM listing_photos WHERE id=? AND listing_id=?', intParam(req.params.photoId), l.id);
  if (!p) throw notFound();
  q.run('DELETE FROM listing_photos WHERE id=?', p.id);
  await removeFiles(p.file, p.thumb);
  res.json({ ok: true });
}));

export default r;
