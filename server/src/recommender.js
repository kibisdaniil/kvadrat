/**
 * Гибридная рекомендательная система (content-based + item-item CF + популярность/свежесть/качество + реклама).
 *
 * Источник сигналов — таблица events (просмотр, избранное, показ телефона, сообщение, сравнение).
 * Работает и для гостей (anon_id), и для вошедших пользователей, и для «Похожих объявлений» (seedListingId).
 *
 *  score = w.content·Content + w.cf·CF + w.popularity·Pop + w.freshness·Fresh + w.quality·Quality + w.promo·Promo
 *  затем × штраф за уже просмотренное и MMR-диверсификация, чтобы подборка не состояла из клонов.
 *
 * Все веса хранятся в settings('recommender') и правятся в админ-панели без деплоя.
 */
import { q, getSetting, setSetting } from './db.js';

export const DEFAULT_PARAMS = {
  weights: { content: 0.52, cf: 0.14, popularity: 0.1, freshness: 0.1, quality: 0.05, promo: 0.06 },
  eventWeights: { view: 1, compare: 2, favorite: 4, phone: 5, message: 5 },
  halfLifeDays: 14,       // период полураспада интереса
  windowDays: 90,         // окно истории (как в требованиях — 90 дней)
  seenPenalty: 0.35,      // множитель для уже просмотренных
  diversity: 0.25,        // λ в MMR (0 — без диверсификации)
  seedItems: 15,          // сколько последних интересных объектов используется как «затравка» для CF
};

export const getParams = () => {
  const saved = getSetting('recommender', {});
  return {
    ...DEFAULT_PARAMS, ...saved,
    weights: { ...DEFAULT_PARAMS.weights, ...(saved.weights || {}) },
    eventWeights: { ...DEFAULT_PARAMS.eventWeights, ...(saved.eventWeights || {}) },
  };
};
export const saveParams = (p) => { setSetting('recommender', p); invalidateModel(); };

const DAY = 86400000;
const parseTs = (s) => new Date(s.replace(' ', 'T') + 'Z').getTime();
const roomsBucket = (r) => (r == null ? null : Math.min(r, 4));

// ───────────────────────── CF-модель (item-item косинус по «акторам») ─────────────────────────
let modelCache = null;
export const invalidateModel = () => { modelCache = null; };

/** events: [{actor, listing_id, w}] → индексы actor→items и item→actors */
export function buildModel(events) {
  const actorItems = new Map();
  for (const e of events) {
    let m = actorItems.get(e.actor);
    if (!m) actorItems.set(e.actor, (m = new Map()));
    m.set(e.listing_id, (m.get(e.listing_id) || 0) + e.w);
  }
  // сглаживание: log1p, и штраф «супер-активным» акторам (они связывают всё со всем)
  const itemActors = new Map();
  const itemNorm = new Map();
  for (const [actor, items] of actorItems) {
    const damp = 1 / Math.log(2 + items.size);
    for (const [li, w0] of items) {
      const w = Math.log1p(w0) * damp;
      items.set(li, w);
      let m = itemActors.get(li);
      if (!m) itemActors.set(li, (m = new Map()));
      m.set(actor, w);
      itemNorm.set(li, (itemNorm.get(li) || 0) + w * w);
    }
  }
  return { actorItems, itemActors, itemNorm };
}

function loadModel(params) {
  if (modelCache && Date.now() - modelCache.at < 5 * 60 * 1000) return modelCache.model;
  const rows = q.all(
    `SELECT COALESCE('u'||user_id, 'a'||anon_id) AS actor, listing_id, type, created_at
       FROM events WHERE created_at >= datetime('now', ?)`, `-${params.windowDays} days`);
  const now = Date.now();
  const events = rows.map((r) => ({
    actor: r.actor, listing_id: r.listing_id,
    w: (params.eventWeights[r.type] ?? 1) * Math.pow(0.5, (now - parseTs(r.created_at)) / DAY / params.halfLifeDays),
  }));
  const model = buildModel(events);
  modelCache = { at: Date.now(), model };
  return model;
}

/** Оценка CF для кандидатов от «затравочных» объектов seeds=[{id,w}] */
export function cfScores(model, seeds, selfActor) {
  const out = new Map();
  for (const { id, w } of seeds) {
    const actors = model.itemActors.get(id);
    if (!actors) continue;
    const ni = Math.sqrt(model.itemNorm.get(id) || 1);
    const acc = new Map();
    for (const [actor, wa] of actors) {
      if (actor === selfActor) continue;
      for (const [j, wj] of model.actorItems.get(actor)) {
        if (j === id) continue;
        acc.set(j, (acc.get(j) || 0) + wa * wj);
      }
    }
    for (const [j, dot] of acc) {
      const sim = dot / (ni * Math.sqrt(model.itemNorm.get(j) || 1));
      out.set(j, (out.get(j) || 0) + w * sim);
    }
  }
  return out;
}

// ───────────────────────── профиль пользователя (content-based) ─────────────────────────
const CAT_FIELDS = [
  ['deal_type', 3.0], ['property_type', 3.0], ['city', 2.5], ['district', 1.0],
  ['rooms', 1.5], ['wall_material', 0.5], ['repair', 0.5], ['market', 0.5],
];

function wstats(pairs, minSd) {
  let sw = 0, m = 0;
  for (const [x, w] of pairs) { sw += w; m += x * w; }
  if (!sw) return null;
  m /= sw;
  let v = 0;
  for (const [x, w] of pairs) v += w * (x - m) ** 2;
  return { mean: m, sd: Math.max(Math.sqrt(v / sw), minSd), n: sw };
}

/** items: [{listing, w}] */
export function buildProfile(items) {
  if (!items.length) return null;
  const cat = {};
  for (const [f] of CAT_FIELDS) cat[f] = new Map();
  const priceByDeal = {};
  const areaPairs = [];
  const bool = { elevator: [0, 0], balcony: [0, 0], parking: [0, 0] };
  let total = 0;
  for (const { l, w } of items) {
    total += w;
    for (const [f] of CAT_FIELDS) {
      const v = f === 'rooms' ? roomsBucket(l.rooms) : l[f];
      if (v != null) cat[f].set(v, (cat[f].get(v) || 0) + w);
    }
    (priceByDeal[l.deal_type] ||= []).push([Math.log(Math.max(l.price_usd, 1)), w]);
    if (l.area_total) areaPairs.push([l.area_total, w]);
    for (const k of Object.keys(bool)) { bool[k][0] += l[k] ? w : 0; bool[k][1] += w; }
  }
  const price = {};
  for (const [d, pairs] of Object.entries(priceByDeal)) price[d] = wstats(pairs, 0.3);
  return {
    total, cat, price,
    area: wstats(areaPairs, 12),
    bool: Object.fromEntries(Object.entries(bool).map(([k, [a, b]]) => [k, b ? a / b : 0])),
  };
}

const gauss = (x, { mean, sd }) => Math.exp(-0.5 * ((x - mean) / sd) ** 2);

/** Возвращает {score 0..1, parts:{field:contribution}} */
export function contentScore(profile, l) {
  let num = 0, den = 0;
  const parts = {};
  for (const [f, w] of CAT_FIELDS) {
    const dist = profile.cat[f];
    if (!dist.size) continue;
    const v = f === 'rooms' ? roomsBucket(l.rooms) : l[f];
    if (v == null) { den += w * 0.5; continue; }
    const max = Math.max(...dist.values());
    let sim = (dist.get(v) || 0) / max;
    if (f === 'rooms' && sim < 1) {            // соседние комнатности — частичное совпадение
      const near = Math.max(dist.get(v - 1) || 0, dist.get(v + 1) || 0) / max;
      sim = Math.max(sim, near * 0.5);
    }
    num += w * sim; den += w; parts[f] = sim;
  }
  const ps = profile.price[l.deal_type];
  if (ps) { const s = gauss(Math.log(Math.max(l.price_usd, 1)), ps); num += 3 * s; den += 3; parts.price = s; }
  else { den += 3; }                              // другая сделка/нет данных — цена не подтверждает интерес
  if (profile.area && l.area_total) { const s = gauss(l.area_total, profile.area); num += 1.5 * s; den += 1.5; parts.area = s; }
  for (const k of ['elevator', 'balcony', 'parking']) {
    const p = profile.bool[k];
    if (p > 0.6) { num += 0.3 * (l[k] ? 1 : 0); den += 0.3; }
  }
  // «Жёсткие» признаки: другая сделка/тип/город почти всегда означает нерелевантность, поэтому
  // они не просто усредняются, а мультипликативно гасят оценку.
  const gate = (0.15 + 0.85 * (parts.deal_type ?? 1)) * (0.4 + 0.6 * (parts.property_type ?? 1)) * (0.5 + 0.5 * (parts.city ?? 1));
  return { score: den ? (num / den) * gate : 0, parts };
}

/** Похожесть двух объявлений (для диверсификации) */
export function itemSim(a, b) {
  let s = 0;
  if (a.property_type === b.property_type) s += 0.2;
  if (a.city === b.city) s += 0.2;
  if (a.district && a.district === b.district) s += 0.15;
  if (roomsBucket(a.rooms) === roomsBucket(b.rooms)) s += 0.15;
  s += 0.3 * Math.exp(-Math.abs(Math.log(a.price_usd / b.price_usd)) * 4);
  return s;
}

// ───────────────────────── основная функция ─────────────────────────
function loadInteractions(identity, params) {
  const rows = q.all(
    `SELECT e.listing_id, e.type, e.created_at FROM events e
      WHERE ((? IS NOT NULL AND e.user_id = ?) OR (e.user_id IS NULL AND ? IS NOT NULL AND e.anon_id = ?))
        AND e.created_at >= datetime('now', ?)`,
    identity.userId ?? null, identity.userId ?? null, identity.anonId ?? null, identity.anonId ?? null,
    `-${params.windowDays} days`);
  const now = Date.now();
  const byL = new Map();
  for (const r of rows) {
    const w = (params.eventWeights[r.type] ?? 1) * Math.pow(0.5, (now - parseTs(r.created_at)) / DAY / params.halfLifeDays);
    byL.set(r.listing_id, (byL.get(r.listing_id) || 0) + w);
  }
  return byL;
}

const REASON_DEAL = { sale: 'продажу', rent: 'долгосрочную аренду', daily: 'посуточную аренду' };
const PROP_LABEL = { flat: 'квартиры', room: 'комнаты', house: 'дома', garage: 'гаражи', commercial: 'офисы' };

function topKey(map) { let b = null, bw = -1; for (const [k, v] of map) if (v > bw) { b = k; bw = v; } return b; }

function makeReason(profile, parts, comp, l, hinted) {
  if (comp.promo > 0.5 && comp.content < 0.4 && comp.cf < 0.1) return { text: 'Рекламное размещение', kind: 'promo' };
  if (profile && parts.property_type != null && parts.city != null && comp.content >= 0.55) {
    const pt = topKey(profile.cat.property_type), city = topKey(profile.cat.city);
    if (l.property_type === pt && l.city === city) return { text: `Вы смотрели ${PROP_LABEL[pt] || 'похожее'} · ${city}`, kind: 'content' };
  }
  if (comp.cf > 0.35) return { text: 'Это смотрят пользователи с похожими интересами', kind: 'cf' };
  if (profile && parts.price != null && parts.price > 0.8 && comp.content >= 0.5) return { text: 'Подходит по вашему бюджету', kind: 'content' };
  if (hinted) return { text: `По вашему последнему поиску`, kind: 'hint' };
  if (comp.content >= 0.5) return { text: 'Похоже на то, что вы смотрели', kind: 'content' };
  if (comp.fresh > 0.8) return { text: 'Новое объявление', kind: 'fresh' };
  return { text: 'Популярно сейчас', kind: 'popular' };
}

/**
 * @param {object} o
 * @param {number|null} o.userId  @param {string|null} o.anonId
 * @param {number|null} o.seedListingId  — режим «Похожие объявления»
 * @param {object} o.hint — {deal_type, property_type, city} из последнего поиска (холодный старт)
 * @param {number} o.limit
 * @param {object} o.override — для тестов/оффлайн-оценки: {weights, interactions: Map, model, now}
 */
export function recommend(o = {}) {
  const params = { ...getParams(), ...(o.override?.params || {}) };
  if (o.override?.weights) params.weights = { ...params.weights, ...o.override.weights };
  const limit = o.limit || 12;
  const W = params.weights;
  const identity = { userId: o.userId ?? null, anonId: o.anonId ?? null };
  const selfActor = identity.userId ? 'u' + identity.userId : identity.anonId ? 'a' + identity.anonId : null;

  // 1) взаимодействия → затравка и профиль
  let interactions;
  let seedListing = null;
  if (o.seedListingId) {
    seedListing = q.get('SELECT * FROM listings WHERE id=?', o.seedListingId);
    interactions = new Map([[o.seedListingId, 1]]);
  } else {
    interactions = o.override?.interactions || loadInteractions(identity, params);
  }
  const ids = [...interactions.keys()];
  const seenRows = ids.length ? q.all(`SELECT * FROM listings WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
  const seenMap = new Map(seenRows.map((r) => [r.id, r]));
  const profItems = ids.filter((i) => seenMap.has(i)).map((i) => ({ l: seenMap.get(i), w: Math.log1p(interactions.get(i)) }));
  let profile = buildProfile(profItems);
  let hinted = false;
  if (!profile && o.hint && (o.hint.deal_type || o.hint.city || o.hint.property_type)) {
    // холодный старт: «виртуальный» объект из последнего поиска
    const h = o.hint;
    const fake = { deal_type: h.deal_type || 'sale', property_type: h.property_type || 'flat', city: h.city || null, district: null, rooms: h.rooms ?? null, wall_material: null, repair: null, market: null, price_usd: h.price_usd || (h.deal_type === 'rent' ? 300 : 60000), area_total: null, elevator: 0, balcony: 0, parking: 0 };
    profile = buildProfile([{ l: fake, w: 1 }]);
    if (profile) { profile.price = {}; hinted = true; }
  }
  const seeds = ids.map((i) => ({ id: i, w: Math.log1p(interactions.get(i)) }))
    .sort((a, b) => b.w - a.w).slice(0, params.seedItems);

  // 2) кандидаты
  const where = ["l.status='active'"];
  const args = [];
  if (seedListing) {
    where.push('l.id != ?', 'l.deal_type = ?', 'l.property_type = ?');
    args.push(seedListing.id, seedListing.deal_type, seedListing.property_type);
  }
  if (identity.userId) { where.push('l.user_id != ?'); args.push(identity.userId); }
  const cands = q.all(
    `SELECT l.*, (SELECT COUNT(*) FROM listing_photos p WHERE p.listing_id=l.id) AS photos_n,
            (SELECT COUNT(*) FROM events e WHERE e.listing_id=l.id AND e.created_at >= datetime('now','-14 days')
               AND e.type='view') AS v14,
            (SELECT COUNT(*) FROM events e WHERE e.listing_id=l.id AND e.created_at >= datetime('now','-14 days')
               AND e.type IN ('favorite','phone','message')) AS c14
       FROM listings l WHERE ${where.join(' AND ')} ORDER BY l.published_at DESC LIMIT 4000`, ...args);
  if (!cands.length) return [];

  // 3) CF
  const model = o.override?.model || loadModel(params);
  const cf = cfScores(model, seeds, selfActor);
  let cfMax = 0; for (const v of cf.values()) cfMax = Math.max(cfMax, v);

  // 4) популярность
  let popMax = 0;
  const pops = cands.map((c) => { const p = Math.log1p(c.v14 + 3 * c.c14); popMax = Math.max(popMax, p); return p; });

  const now = o.override?.now ?? Date.now();
  const scored = cands.map((l, i) => {
    const { score: content, parts } = profile ? contentScore(profile, l) : { score: 0, parts: {} };
    const cfv = cfMax ? (cf.get(l.id) || 0) / cfMax : 0;
    const pop = popMax ? pops[i] / popMax : 0;
    const ageDays = (now - parseTs(l.published_at || l.created_at)) / DAY;
    const fresh = Math.pow(0.5, ageDays / 21);
    const quality = Math.min(1, l.photos_n / 8) * 0.6 + Math.min(1, (l.description || '').length / 600) * 0.4;
    const promoActive = l.promoted_until && parseTs(l.promoted_until) > now;
    const promo = promoActive ? Math.min(1, l.promo_weight / 3) : 0;
    let score = W.content * content + W.cf * cfv + W.popularity * pop + W.freshness * fresh + W.quality * quality + W.promo * promo;
    // не имея вообще сигналов о вкусе, не даём одной «рекламе» вытеснить всё
    const seen = interactions.has(l.id);
    if (seen && !seedListing) score *= params.seenPenalty;
    const comp = { content, cf: cfv, pop, fresh, quality, promo };
    return { l, score, comp, parts, seen };
  });

  // 5) MMR-диверсификация
  scored.sort((a, b) => b.score - a.score);
  const pool = scored.slice(0, Math.max(limit * 8, 60));
  const picked = [];
  const lam = params.diversity;
  while (picked.length < limit && pool.length) {
    let bi = 0, bv = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      let maxSim = 0;
      for (const p of picked) maxSim = Math.max(maxSim, itemSim(pool[i].l, p.l));
      const v = pool[i].score - lam * maxSim * (pool[0].score || 1);
      if (v > bv) { bv = v; bi = i; }
    }
    picked.push(pool.splice(bi, 1)[0]);
  }
  return picked.map((p) => ({
    id: p.l.id,
    score: Number(p.score.toFixed(4)),
    reason: makeReason(profile, p.parts, p.comp, p.l, hinted),
    components: Object.fromEntries(Object.entries(p.comp).map(([k, v]) => [k, Number(v.toFixed(3))])),
    row: p.l,
  }));
}

export const hasSignals = (identity) => {
  const r = q.get(
    `SELECT COUNT(*) n FROM events WHERE (? IS NOT NULL AND user_id=?) OR (user_id IS NULL AND ? IS NOT NULL AND anon_id=?)`,
    identity.userId ?? null, identity.userId ?? null, identity.anonId ?? null, identity.anonId ?? null);
  return r.n > 0;
};
