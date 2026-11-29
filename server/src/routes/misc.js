import { Router } from 'express';
import { q } from '../db.js';
import { CITIES, ENUMS, REGIONS } from '../geo.js';
import { getRates } from '../rates.js';
import { wrap } from '../util.js';
import { config } from '../config.js';

const r = Router();

r.get('/meta', wrap((_req, res) => {
  const counts = Object.fromEntries(q.all("SELECT city, COUNT(*) n FROM listings WHERE status='active' GROUP BY city").map((x) => [x.city, x.n]));
  const byDeal = q.all("SELECT deal_type, property_type, COUNT(*) n FROM listings WHERE status='active' GROUP BY 1,2");
  res.json({
    cities: CITIES.map((c) => ({ name: c.name, region: c.region, lat: c.lat, lng: c.lng, districts: c.districts, count: counts[c.name] || 0 })),
    regions: REGIONS, enums: ENUMS, rates: getRates(), counts: byDeal,
  });
}));

// Геокодер (OpenStreetMap Nominatim): бесплатный, без ключа, ≤1 запрос/сек, нужен User-Agent.
// Для продакшена с нагрузкой — свой инстанс Nominatim или платный провайдер (MapTiler, LocationIQ, Geoapify и т.п.).
const geoCache = new Map();
let lastCall = 0;
r.get('/geocode', wrap(async (req, res) => {
  const text = String(req.query.q || '').trim().slice(0, 200);
  if (text.length < 3) return res.json({ items: [] });
  const key = text.toLowerCase();
  if (geoCache.has(key)) return res.json({ items: geoCache.get(key) });
  const wait = lastCall + 1100 - Date.now();
  if (wait > 0) await new Promise((r2) => setTimeout(r2, wait));
  lastCall = Date.now();
  try {
    const url = `${config.nominatimUrl}/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=by&accept-language=ru&q=${encodeURIComponent(text)}`;
    const resp = await fetch(url, { headers: { 'User-Agent': `Kvadrat/1.0 ${config.contactEmail}`.trim() }, signal: AbortSignal.timeout(6000) });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    const items = data.map((x) => ({ label: x.display_name, lat: Number(x.lat), lng: Number(x.lon), city: x.address?.city || x.address?.town || x.address?.village || null, street: x.address?.road || null, house: x.address?.house_number || null, district: x.address?.city_district || x.address?.suburb || null }));
    geoCache.set(key, items);
    if (geoCache.size > 500) geoCache.delete(geoCache.keys().next().value);
    res.json({ items });
  } catch (e) {
    res.json({ items: [], unavailable: true });
  }
}));

export default r;
