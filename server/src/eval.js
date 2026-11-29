/**
 * Оффлайн-оценка рекомендательной системы (leave-last-out) на данных из БД.
 * Для каждого пользователя скрываем 2 последних уникальных просмотренных объявления
 * и проверяем, попадают ли они в top-K рекомендаций, построенных по остальной истории.
 *   npm run eval -w server
 */
import { q } from './db.js';
import { recommend, buildModel, getParams } from './recommender.js';

const K = Number(process.env.K || 10);
const params = getParams();
const parse = (s) => new Date(s.replace(' ', 'T') + 'Z').getTime();
const DAY = 86400000;

const rows = q.all(`SELECT user_id, listing_id, type, created_at FROM events WHERE user_id IS NOT NULL ORDER BY created_at`);
const byUser = new Map();
for (const r of rows) { if (!byUser.has(r.user_id)) byUser.set(r.user_id, []); byUser.get(r.user_id).push(r); }

const active = new Set(q.all("SELECT id FROM listings WHERE status='active'").map((x) => x.id));
const heldOut = new Map();
for (const [u, evs] of byUser) {
  const views = []; const seen = new Set();
  for (const e of [...evs].reverse()) if (e.type === 'view' && active.has(e.listing_id) && !seen.has(e.listing_id)) { seen.add(e.listing_id); views.push(e.listing_id); }
  if (views.length >= 8) heldOut.set(u, new Set(views.slice(0, 2)));
}
const w = (e, now) => (params.eventWeights[e.type] ?? 1) * Math.pow(0.5, (now - parse(e.created_at)) / DAY / params.halfLifeDays);
const now = Date.now();
const trainEvents = [];
for (const [u, evs] of byUser) for (const e of evs) if (!heldOut.get(u)?.has(e.listing_id)) trainEvents.push({ actor: 'u' + u, listing_id: e.listing_id, w: w(e, now) });
const model = buildModel(trainEvents);

const VARIANTS = {
  'Популярность':          { content: 0, cf: 0, popularity: 1, freshness: 0, quality: 0, promo: 0 },
  'Только контентная':     { content: 1, cf: 0, popularity: 0, freshness: 0, quality: 0, promo: 0 },
  'Только коллаборативная':{ content: 0, cf: 1, popularity: 0, freshness: 0, quality: 0, promo: 0 },
  'Гибрид (по умолчанию)': params.weights,
};
console.log(`Пользователей в оценке: ${heldOut.size}, K=${K}, объявлений: ${active.size}`);
const out = {};
for (const [name, weights] of Object.entries(VARIANTS)) {
  let hits = 0, total = 0, dcg = 0, users = 0, anyHit = 0;
  for (const [u, hold] of heldOut) {
    const inter = new Map();
    for (const e of byUser.get(u)) if (!hold.has(e.listing_id)) inter.set(e.listing_id, (inter.get(e.listing_id) || 0) + w(e, now));
    const recs = recommend({ userId: u, limit: K, override: { weights, interactions: inter, model, params: { diversity: name.startsWith('Гибрид') ? params.diversity : 0 } } });
    const rank = new Map(recs.map((r, i) => [r.id, i]));
    let any = false;
    for (const h of hold) { total++; if (rank.has(h)) { hits++; any = true; dcg += 1 / Math.log2(rank.get(h) + 2); } }
    users++; if (any) anyHit++;
  }
  out[name] = { [`Recall@${K}`]: +(hits / total).toFixed(3), [`NDCG@${K}`]: +(dcg / (users * (1 + 1 / Math.log2(3)))).toFixed(3), [`HitRate@${K}`]: +(anyHit / users).toFixed(3) };
}
console.table(out);
