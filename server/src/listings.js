import { q } from './db.js';
import { getRates, toUsd } from './rates.js';
import { z, numParam, boolFlag, normalizePhone } from './util.js';
import { CITY_BY_NAME } from './geo.js';

const nowSql = "datetime('now')";
export const isPromoted = (l) => !!(l.promoted_until && l.promoted_until > new Date().toISOString().replace('T', ' ').slice(0, 19));

// ───────── валидация формы объявления ─────────
const optInt = (min, max) => z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().min(min).max(max).nullable());
const optNum = (min, max) => z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().min(min).max(max).nullable());
const optEnum = (vals) => z.preprocess((v) => (v === '' || v == null ? null : v), z.enum(vals).nullable());
const bool01 = z.preprocess((v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0), z.number());

export const listingSchema = z.object({
  deal_type: z.enum(['sale', 'rent', 'daily']),
  property_type: z.enum(['flat', 'room', 'house', 'garage', 'commercial']),
  market: z.enum(['secondary', 'new']).default('secondary'),
  title: z.string().trim().min(5, 'Слишком короткий заголовок').max(120),
  description: z.string().trim().max(5000).default(''),
  price: z.coerce.number().positive('Укажите цену').max(1e9),
  currency: z.enum(['USD', 'BYN', 'EUR']).default('USD'),
  region: z.string().trim().max(60).nullish(),
  city: z.string().trim().min(2, 'Укажите населённый пункт').max(60),
  district: z.string().trim().max(60).nullish().transform((v) => v || null),
  street: z.string().trim().max(100).nullish().transform((v) => v || null),
  house: z.string().trim().max(20).nullish().transform((v) => v || null),
  lat: optNum(-90, 90), lng: optNum(-180, 180),
  rooms: optInt(1, 20), area_total: optNum(1, 100000), area_living: optNum(1, 100000), area_kitchen: optNum(1, 1000),
  land_area: optNum(0.1, 100000),
  floor: optInt(-1, 100), floors_total: optInt(1, 100), year_built: optInt(1700, 2100),
  wall_material: optEnum(['panel', 'brick', 'monolith', 'block', 'wood', 'other']),
  repair: optEnum(['none', 'cosmetic', 'euro', 'design']),
  bathroom: optEnum(['separate', 'combined', 'multiple']),
  balcony: bool01.default(0), elevator: bool01.default(0), parking: bool01.default(0),
  furniture: bool01.default(0), pets_allowed: bool01.default(0), negotiable: bool01.default(0),
  contact_phone: z.string().nullish().transform((v) => (v ? normalizePhone(v) : null)),
}).superRefine((d, ctx) => {
  const need = (cond, path, message) => { if (!cond) ctx.addIssue({ code: 'custom', path: [path], message }); };
  const residential = ['flat', 'room'].includes(d.property_type);
  need(d.area_total != null, 'area_total', 'Укажите площадь');
  if (d.property_type === 'flat') need(d.rooms != null, 'rooms', 'Укажите число комнат');
  if (residential && d.floor != null && d.floors_total != null) need(d.floor <= d.floors_total, 'floor', 'Этаж больше этажности дома');
  if (d.area_living != null && d.area_total != null) need(d.area_living <= d.area_total, 'area_living', 'Жилая площадь больше общей');
});

const COLS = ['deal_type', 'property_type', 'market', 'title', 'description', 'price', 'currency', 'region', 'city', 'district', 'street', 'house', 'lat', 'lng',
  'rooms', 'area_total', 'area_living', 'area_kitchen', 'land_area', 'floor', 'floors_total', 'year_built', 'wall_material', 'repair', 'bathroom',
  'balcony', 'elevator', 'parking', 'furniture', 'pets_allowed', 'negotiable', 'contact_phone'];

export function writeListing(id, userId, data) {
  const d = { ...data };
  if (!d.region && CITY_BY_NAME[d.city]) d.region = CITY_BY_NAME[d.city].region;
  d.price_usd = toUsd(d.price, d.currency);
  const cols = [...COLS, 'price_usd'];
  if (id) {
    q.run(`UPDATE listings SET ${cols.map((c) => `${c}=?`).join(',')}, updated_at=${nowSql} WHERE id=?`, ...cols.map((c) => d[c] ?? null), id);
    return id;
  }
  const r = q.run(`INSERT INTO listings(user_id, ${cols.join(',')}) VALUES(?, ${cols.map(() => '?').join(',')})`, userId, ...cols.map((c) => d[c] ?? null));
  return Number(r.lastInsertRowid);
}

// ───────── сериализация ─────────
const photosFor = (ids) => {
  if (!ids.length) return new Map();
  const rows = q.all(`SELECT * FROM listing_photos WHERE listing_id IN (${ids.map(() => '?').join(',')}) ORDER BY position, id`, ...ids);
  const m = new Map();
  for (const r of rows) { if (!m.has(r.listing_id)) m.set(r.listing_id, []); m.get(r.listing_id).push(r); }
  return m;
};
const sellersFor = (ids) => {
  if (!ids.length) return new Map();
  const rows = q.all(`SELECT id,name,account_type,company_name,verified,avatar,created_at FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  return new Map(rows.map((r) => [r.id, r]));
};
const ph = (f) => `/uploads/${f}`;

export function serialize(rows, { viewerId = null, detail = false, extra = {} } = {}) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const photos = photosFor(ids);
  const sellers = sellersFor([...new Set(rows.map((r) => r.user_id))]);
  const favs = new Set(viewerId ? q.all(`SELECT listing_id FROM favorites WHERE user_id=? AND listing_id IN (${ids.map(() => '?').join(',')})`, viewerId, ...ids).map((r) => r.listing_id) : []);
  const rates = getRates();
  return rows.map((l) => {
    const ps = photos.get(l.id) || [];
    const s = sellers.get(l.user_id);
    const out = {
      id: l.id, status: l.status, deal_type: l.deal_type, property_type: l.property_type, market: l.market,
      title: l.title, price: l.price, currency: l.currency, price_usd: l.price_usd,
      price_byn: Math.round(l.price * (rates[l.currency] ?? 1)),
      price_m2: l.area_total ? Math.round(l.price_usd / l.area_total) : null,
      region: l.region, city: l.city, district: l.district, street: l.street, house: l.house, lat: l.lat, lng: l.lng,
      rooms: l.rooms, area_total: l.area_total, area_living: l.area_living, area_kitchen: l.area_kitchen, land_area: l.land_area,
      floor: l.floor, floors_total: l.floors_total, year_built: l.year_built, wall_material: l.wall_material, repair: l.repair,
      balcony: !!l.balcony, elevator: !!l.elevator, parking: !!l.parking,
      photos: (detail ? ps : ps.slice(0, 5)).map((p) => ({ id: p.id, url: ph(p.file), thumb: ph(p.thumb) })),
      photo_count: ps.length,
      promoted: isPromoted(l), published_at: l.published_at, created_at: l.created_at, updated_at: l.updated_at,
      favorite: favs.has(l.id), views_count: l.views_count,
      seller: s && { id: s.id, name: s.account_type === 'individual' ? s.name : (s.company_name || s.name), account_type: s.account_type, verified: !!s.verified, avatar: s.avatar ? ph(s.avatar) : null, member_since: s.created_at },
      ...(extra[l.id] || {}),
    };
    if (detail) Object.assign(out, {
      description: l.description, bathroom: l.bathroom, furniture: !!l.furniture, pets_allowed: !!l.pets_allowed, negotiable: !!l.negotiable,
      has_phone: !!(l.contact_phone), moderation_note: l.moderation_note, expires_at: l.expires_at, promoted_until: l.promoted_until,
      user_id: l.user_id,
    });
    return out;
  });
}

// ───────── поиск ─────────
const list = (v) => (v == null || v === '' ? [] : String(v).split(',').map((s) => s.trim()).filter(Boolean));
const SORTS = {
  relevance: `(CASE WHEN l.promoted_until > ${nowSql} THEN l.promo_weight ELSE 0 END) DESC, l.published_at DESC`,
  new: 'l.published_at DESC',
  price_asc: 'l.price_usd ASC', price_desc: 'l.price_usd DESC',
  area_desc: 'l.area_total DESC', price_m2_asc: '(l.price_usd / NULLIF(l.area_total,0)) ASC',
};

export function buildSearch(qs) {
  const w = ["l.status='active'"];
  const a = [];
  const add = (sql, ...vals) => { w.push(sql); a.push(...vals); };
  const inList = (col, vals) => add(`${col} IN (${vals.map(() => '?').join(',')})`, ...vals);

  const deal = list(qs.deal); if (deal.length) inList('l.deal_type', deal);
  const type = list(qs.type); if (type.length) inList('l.property_type', type);
  const market = list(qs.market); if (market.length) inList('l.market', market);
  const city = list(qs.city); if (city.length) inList('l.city', city);
  const region = list(qs.region); if (region.length) inList('l.region', region);
  const district = list(qs.district); if (district.length) inList('l.district', district);
  const wall = list(qs.wall); if (wall.length) inList('l.wall_material', wall);
  const repair = list(qs.repair); if (repair.length) inList('l.repair', repair);
  const rooms = list(qs.rooms).map(Number).filter(Number.isFinite);
  if (rooms.length) {
    const exact = rooms.filter((r) => r < 5), plus = rooms.includes(5);
    const parts = [];
    if (exact.length) { parts.push(`l.rooms IN (${exact.map(() => '?').join(',')})`); a.push(...exact); }
    if (plus) parts.push('l.rooms >= 5');
    if (parts.length) w.push(`(${parts.join(' OR ')})`);
  }
  const rng = (col, min, max) => {
    const lo = numParam(min), hi = numParam(max);
    if (lo != null) add(`${col} >= ?`, lo);
    if (hi != null) add(`${col} <= ?`, hi);
  };
  rng('l.price_usd', qs.price_min, qs.price_max);
  rng('l.area_total', qs.area_min, qs.area_max);
  rng('l.area_kitchen', qs.kitchen_min, null);
  rng('l.floor', qs.floor_min, qs.floor_max);
  rng('l.floors_total', qs.floors_min, qs.floors_max);
  rng('l.year_built', qs.year_min, qs.year_max);
  rng('l.land_area', qs.land_min, qs.land_max);
  if (boolFlag(qs.not_first)) add('(l.floor IS NULL OR l.floor > 1)');
  if (boolFlag(qs.not_last)) add('(l.floor IS NULL OR l.floors_total IS NULL OR l.floor < l.floors_total)');
  for (const f of ['balcony', 'elevator', 'parking', 'furniture', 'pets_allowed']) if (boolFlag(qs[f])) add(`l.${f}=1`);
  if (boolFlag(qs.with_photo)) add('EXISTS (SELECT 1 FROM listing_photos p WHERE p.listing_id=l.id)');
  if (boolFlag(qs.owner)) add("EXISTS (SELECT 1 FROM users u WHERE u.id=l.user_id AND u.account_type='individual')");
  if (qs.seller) add('l.user_id=?', Number(qs.seller));
  if (qs.bbox) {
    const [s, wst, n, e] = String(qs.bbox).split(',').map(Number);
    if ([s, wst, n, e].every(Number.isFinite)) add('l.lat BETWEEN ? AND ? AND l.lng BETWEEN ? AND ?', s, n, wst, e);
  }
  if (qs.q && String(qs.q).trim()) {
    const terms = String(qs.q).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((t) => t.length > 1).slice(0, 8);
    if (terms.length) add('l.id IN (SELECT rowid FROM listings_fts WHERE listings_fts MATCH ?)', terms.map((t) => `"${t}"*`).join(' AND '));
  }
  return { where: w.join(' AND '), args: a };
}

export function search(qs, viewerId) {
  const { where, args } = buildSearch(qs);
  const page = Math.max(1, Number.parseInt(qs.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(qs.limit, 10) || 20));
  const sort = SORTS[qs.sort] || SORTS.relevance;
  const total = q.get(`SELECT COUNT(*) n FROM listings l WHERE ${where}`, ...args).n;
  const rows = q.all(`SELECT l.* FROM listings l WHERE ${where} ORDER BY ${sort}, l.id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { total, page, pages: Math.max(1, Math.ceil(total / limit)), items: serialize(rows, { viewerId }) };
}

// Плановая «уборка»: срок публикации, окончание продвижения, скрытие давно снятых
export function sweep() {
  q.run(`UPDATE listings SET status='archived', moderation_note='Срок публикации истёк' WHERE status='active' AND expires_at IS NOT NULL AND expires_at < ${nowSql}`);
  q.run(`UPDATE listings SET promo_weight=0 WHERE promo_weight>0 AND (promoted_until IS NULL OR promoted_until < ${nowSql})`);
  q.run(`DELETE FROM events WHERE created_at < datetime('now','-180 days')`);
}
