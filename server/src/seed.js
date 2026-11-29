/**
 * Демо-данные: пользователи, ~120 объявлений по Беларуси (SEED_COUNT), фото из server/seed-photos/ либо заглушки,
 * поведение 90 синтетических посетителей (для коллаборативной фильтрации) и демо-аккаунты.
 * Запуск: npm run seed   (ВНИМАНИЕ: очищает БД)
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import crypto from 'node:crypto';
import { config, ROOT, UPLOAD_DIR } from './config.js';

for (const ext of ['', '-wal', '-shm']) fs.rmSync(config.dbFile + ext, { force: true });
for (const f of fs.readdirSync(UPLOAD_DIR)) fs.rmSync(path.join(UPLOAD_DIR, f), { force: true });

const { q, tx, reindexListing, setSetting } = await import('./db.js');
const { CITIES, CITY_BY_NAME } = await import('./geo.js');
const { ensureTariffs } = await import('./bootstrap.js');
const { toUsd, getRates } = await import('./rates.js');
const { invalidateModel } = await import('./recommender.js');

// ── детерминированный ГПСЧ ──
let seedState = 20260101;
const rnd = () => { seedState |= 0; seedState = (seedState + 0x6d2b79f5) | 0; let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => Math.floor(rnd() * (b - a + 1)) + a;
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const wpick = (items, wf) => { const tot = items.reduce((s, x) => s + wf(x), 0); let r = rnd() * tot; for (const x of items) { r -= wf(x); if (r <= 0) return x; } return items.at(-1); };
const chance = (p) => rnd() < p;
const sql = (d) => d.toISOString().replace('T', ' ').slice(0, 19);
const ago = (days) => sql(new Date(Date.now() - days * 86400000));

// ── 1. «Фото»: процедурные интерьеры/фасады ──
const PAL = [['#f3e9dc', '#d9c3a5', '#8c6f4e'], ['#e6eef2', '#b9cfd9', '#5b7f91'], ['#efe6ef', '#cdb7cf', '#7d5a82'], ['#e8efe3', '#bfd3b3', '#5f8450'], ['#f6e8e0', '#e2b9a1', '#a45c3a'], ['#e9ecef', '#c6ccd2', '#5f6b76']];
function svgFor(kind, i) {
  const [bg, mid, dark] = PAL[i % PAL.length];
  const sh = (x, y, w, h, c, r = 6, o = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" opacity="${o}"/>`;
  let body = '';
  if (kind === 'living') body = sh(0, 270, 800, 130, mid, 0) + sh(90, 190, 300, 110, dark, 22) + sh(110, 150, 260, 60, dark, 18, .85) + sh(470, 70, 220, 170, '#fff', 4, .9) + sh(482, 82, 90, 146, '#cfe6f5', 2) + sh(584, 82, 94, 146, '#cfe6f5', 2) + sh(470, 250, 220, 10, dark, 4, .3) + sh(520, 300, 120, 40, mid, 20, .9);
  if (kind === 'bedroom') body = sh(0, 280, 800, 120, mid, 0) + sh(180, 190, 360, 120, '#fff', 14, .95) + sh(180, 170, 360, 50, dark, 12, .9) + sh(150, 220, 40, 90, dark, 6, .7) + sh(560, 90, 140, 190, '#cfe6f5', 4) + sh(60, 120, 80, 150, dark, 4, .4);
  if (kind === 'kitchen') body = sh(0, 290, 800, 110, mid, 0) + sh(40, 120, 720, 40, dark, 4, .55) + sh(40, 170, 720, 120, dark, 6, .9) + sh(40, 165, 720, 14, '#fff', 3, .8) + sh(300, 60, 200, 50, '#fff', 4, .8) + sh(600, 190, 90, 90, mid, 8);
  if (kind === 'house') body = `<rect x="0" y="300" width="800" height="100" fill="#8fb27a"/>` + sh(200, 170, 400, 150, bg === '#f3e9dc' ? '#f6efe4' : '#fff', 4) + `<polygon points="170,180 400,70 630,180" fill="${dark}"/>` + sh(370, 230, 70, 90, dark, 4) + sh(240, 210, 80, 60, '#cfe6f5', 3) + sh(480, 210, 80, 60, '#cfe6f5', 3) + `<circle cx="90" cy="260" r="46" fill="#5d8a4d"/><rect x="85" y="290" width="10" height="40" fill="#6b4f33"/>`;
  if (kind === 'block') body = `<rect x="0" y="330" width="800" height="70" fill="#9aa5ad"/>` + sh(250, 40, 300, 300, mid, 0) + Array.from({ length: 5 }, (_, r) => Array.from({ length: 4 }, (_, c) => sh(270 + c * 70, 60 + r * 56, 46, 36, '#dff0fb', 3)).join('')).join('') + sh(380, 290, 40, 50, dark, 3) + sh(120, 120, 90, 220, bg, 0, .8) + sh(590, 160, 110, 180, bg, 0, .8);
  if (kind === 'garage') body = `<rect x="0" y="320" width="800" height="80" fill="#8c949b"/>` + sh(160, 120, 480, 210, mid, 4) + sh(210, 180, 380, 150, dark, 4, .85) + Array.from({ length: 6 }, (_, k) => sh(210, 190 + k * 22, 380, 4, '#fff', 1, .5)).join('') + `<polygon points="140,125 400,70 660,125" fill="${dark}"/>`;
  if (kind === 'office') body = sh(0, 300, 800, 100, mid, 0) + sh(120, 190, 240, 14, dark, 4) + sh(140, 205, 10, 95, dark, 2) + sh(330, 205, 10, 95, dark, 2) + sh(180, 140, 100, 50, '#2c3e50', 4, .85) + sh(460, 190, 240, 14, dark, 4) + sh(480, 205, 10, 95, dark, 2) + sh(670, 205, 10, 95, dark, 2) + sh(520, 140, 100, 50, '#2c3e50', 4, .85) + sh(60, 40, 680, 90, '#dff0fb', 4, .6);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${mid}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><rect y="500" width="800" height="100" fill="${mid}"/><g transform="translate(0 100)">${body}</g></svg>`;
}
// Фото берутся из server/seed-photos/<категория>/ (jpg, png, webp). Если папка категории пуста,
// для неё рисуются простые заглушки — так проект работает «из коробки».
const PHOTO_DIR = process.env.SEED_PHOTOS_DIR || path.join(ROOT, 'seed-photos');
const CATEGORIES = { flat: ['living', 'bedroom', 'kitchen', 'block'], house: ['house'], garage: ['garage'], commercial: ['office', 'block'] };
const TYPE_CATS = { flat: ['flat'], room: ['flat'], house: ['house', 'flat'], garage: ['garage'], commercial: ['commercial'] };
const photoPool = {}; // категория -> [{file, thumb}]
let usedStock = 0, usedPlaceholders = 0;
console.log(`Папка с фото: ${PHOTO_DIR}${fs.existsSync(PHOTO_DIR) ? '' : '  (НЕ НАЙДЕНА)'}`);
for (const [cat, kinds] of Object.entries(CATEGORIES)) {
  photoPool[cat] = [];
  const dir = path.join(PHOTO_DIR, cat);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(jpe?g|jfif|png|webp|avif|gif|tiff?)$/i.test(f)).sort() : [];
  for (const f of files) {
    try {
      const src = path.join(dir, f);
      // имя файла включает хеш содержимого: браузер не покажет старую картинку из кеша после замены фото
      const h = crypto.createHash('sha1').update(fs.readFileSync(src)).digest('hex').slice(0, 10);
      const file = `seed_${cat}_${h}.webp`, thumb = `seed_${cat}_${h}_t.webp`;
      const img = sharp(src, { failOn: 'error' }).rotate();
      await img.clone().resize({ width: 1600, height: 1200, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(UPLOAD_DIR, file));
      await img.clone().resize(520, 390, { fit: 'cover' }).webp({ quality: 70 }).toFile(path.join(UPLOAD_DIR, thumb));
      photoPool[cat].push({ file, thumb }); usedStock++;
    } catch (e) { console.warn(`  пропущен файл ${cat}/${f}: ${e.message}`); }
  }
  if (photoPool[cat].length) console.log(`  ${cat}: ${photoPool[cat].length} фото`);
  else {
    console.log(`  ${cat}: фото не найдены (${files.length ? 'ни один файл не прочитался' : 'папка пуста или её нет'}) — рисуются заглушки`);
    for (const kind of kinds) for (let i = 0; i < 4; i++) {
      const file = `seed_${kind}_${i}.webp`, thumb = `seed_${kind}_${i}_t.webp`;
      const buf = Buffer.from(svgFor(kind, i + kind.length));
      await sharp(buf).resize(1200, 900, { fit: 'cover' }).webp({ quality: 74 }).toFile(path.join(UPLOAD_DIR, file));
      await sharp(buf).resize(520, 390, { fit: 'cover' }).webp({ quality: 68 }).toFile(path.join(UPLOAD_DIR, thumb));
      photoPool[cat].push({ file, thumb }); usedPlaceholders++;
    }
  }
}
console.log(`Фото: ${usedStock} из seed-photos/, ${usedPlaceholders} заглушек`);

// ── 2. Пользователи ──
ensureTariffs();
const hash = bcrypt.hashSync('demo12345', 10);
const mkUser = (email, name, o = {}) => Number(q.run(
  'INSERT INTO users(email,password_hash,name,phone,account_type,company_name,unp,verified,role,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
  email, o.hash || hash, name, o.phone || null, o.type || 'individual', o.company || null, o.unp || null, o.verified ? 1 : 0, o.role || 'user', o.at || ago(ri(30, 400))).lastInsertRowid);

const adminId = mkUser('admin@kvadrat.by', 'Администратор', { role: 'admin', hash: bcrypt.hashSync('admin12345', 10), phone: '+375291000000', verified: true });
const demoId = mkUser('demo@kvadrat.by', 'Данила Демо', { phone: '+375291234567' });
const agentId = mkUser('agent@kvadrat.by', 'Анна Ковалёва', { type: 'agent', phone: '+375296543210', company: 'ИП Ковалёва А.С.', unp: '591234567', verified: true });
const companies = [
  mkUser('office@domservice.by', 'Дом-Сервис', { type: 'company', phone: '+375172001122', company: 'Дом-Сервис', unp: '190123456', verified: true }),
  mkUser('sales@grodnostroy.by', 'Гродностроймонтаж', { type: 'company', phone: '+375152445566', company: 'Гродностроймонтаж', unp: '500123456', verified: true }),
  mkUser('info@gomelrealty.by', 'Гомель-Недвижимость', { type: 'company', phone: '+375232778899', company: 'Гомель-Недвижимость', unp: '400123456', verified: false }),
];
const firstNames = ['Александр', 'Сергей', 'Андрей', 'Дмитрий', 'Елена', 'Ольга', 'Татьяна', 'Наталья', 'Игорь', 'Мария', 'Виктор', 'Ирина', 'Павел', 'Юлия', 'Николай', 'Светлана'];
const sellers = [demoId, agentId, ...companies];
for (let i = 0; i < 28; i++) sellers.push(mkUser(`seller${i}@example.by`, `${pick(firstNames)} ${String.fromCharCode(1040 + ri(0, 25))}.`, { phone: `+37529${ri(1000000, 9999999)}` }));
const visitors = [];
for (let i = 0; i < 60; i++) visitors.push(mkUser(`visitor${i}@example.by`, `Посетитель ${i}`, { hash, at: ago(ri(5, 200)) }));

// ── 3. Объявления ──
const STREETS = {
  Минск: ['пр-т Независимости', 'ул. Притыцкого', 'ул. Немига', 'ул. Петра Мстиславца', 'ул. Сурганова', 'пр-т Победителей', 'ул. Тимирязева', 'ул. Мясникова', 'ул. Одинцова', 'ул. Лобанка', 'ул. Рафиева', 'пр-т Дзержинского', 'ул. Янки Брыля', 'ул. Берута', 'ул. Нововиленская', 'ул. Кальварийская', 'ул. Ложинская', 'ул. Игоря Лученка'],
  default: ['ул. Советская', 'ул. Ленина', 'ул. Космонавтов', 'ул. Победы', 'ул. Гагарина', 'ул. Мира', 'ул. Пушкина', 'ул. Советских Пограничников', 'ул. Комсомольская', 'ул. Молодёжная', 'ул. Карла Маркса', 'ул. Островского', 'ул. Горького', 'ул. Захарова'],
};
const PSQM = { Минск: [1650, 2500], Брест: [950, 1350], Гродно: [1000, 1400], Гомель: [800, 1100], Витебск: [750, 1000], Могилёв: [800, 1050], Боровляны: [1300, 1700], Ждановичи: [1100, 1500], default: [520, 850] };
const RENT_BYN = { Минск: [1.0, 1.0], default: [0.5, 0.6] };
const DESC = {
  open: ['Предлагается к продаже', 'Продаётся', 'Эксклюзивное предложение:', 'Хороший вариант для жизни и инвестиций:'],
  flat: ['уютная квартира в тихом районе', 'светлая квартира с удобной планировкой', 'квартира в кирпичном доме с хорошей инфраструктурой', 'просторная квартира после ремонта'],
  more: ['Рядом школа, детский сад и магазины, остановка общественного транспорта в 5 минутах пешком.', 'Двор закрытый, есть детская площадка и парковка. Тихие соседи.', 'Окна выходят во двор, в квартире тепло и светло. Счётчики установлены.', 'Чистая продажа, документы готовы, возможен торг при быстрой сделке.', 'Меблирована, остаётся техника по договорённости. Свободна, можно смотреть в любое время.', 'Рядом парк и зона отдыха, развитая транспортная доступность.'],
  house: ['Добротный дом, коммуникации подведены: газ, электричество, водоснабжение.', 'Участок правильной формы, ухоженный, есть баня и хозяйственные постройки.', 'Дом утеплён, окна ПВХ, отопление газовое. Асфальтированный подъезд.'],
};
const TITLE = {
  flat: (l) => `${l.rooms}-комнатная квартира, ${l.area_total} м²`, room: (l) => `Комната, ${l.area_total} м²`,
  house: (l) => `Дом, ${l.area_total} м² на участке ${l.land_area} сот.`,
  garage: (l) => `Гараж, ${l.area_total} м²`, commercial: (l) => `Офис, ${l.area_total} м²`,
};

const listingIds = [];
const L = []; // для генерации поведения
function makeListing(over = {}) {
  const city = over.city || wpick(CITIES, (c) => c.pop).name;
  const c = CITY_BY_NAME[city];
  const deal_type = over.deal_type || wpick([['sale', 62], ['rent', 30], ['daily', 8]], (x) => x[1])[0];
  let property_type = over.property_type || wpick([['flat', 62], ['room', 5], ['house', 12], ['garage', 3], ['commercial', 6]], (x) => x[1])[0];
  if (deal_type === 'daily' && !['flat', 'house', 'room'].includes(property_type)) property_type = 'flat';
  const psqm = PSQM[city] || PSQM.default;
  const d = { deal_type, property_type, market: 'secondary', city, region: c.region, currency: 'USD' };
  d.district = c.districts.length ? pick(c.districts) : null;
  d.street = pick(STREETS[city] || STREETS.default); d.house = String(ri(1, 140));
  const rad = city === 'Минск' ? 0.075 : 0.04;
  d.lat = +(c.lat + (rnd() - 0.5) * rad * 1.1).toFixed(5); d.lng = +(c.lng + (rnd() - 0.5) * rad * 1.8).toFixed(5);
  if (['flat', 'room'].includes(property_type)) {
    d.rooms = property_type === 'room' ? 1 : wpick([[1, 28], [2, 38], [3, 26], [4, 8]], (x) => x[1])[0];
    d.area_total = property_type === 'room' ? ri(12, 24) : Math.round([0, 32, 50, 68, 90][d.rooms] + (rnd() - 0.5) * 14);
    d.area_living = Math.round(d.area_total * (0.55 + rnd() * 0.12)); d.area_kitchen = property_type === 'room' ? null : ri(6, 14);
    d.floors_total = pick([5, 5, 9, 9, 9, 10, 12, 16]); d.floor = ri(1, d.floors_total);
    d.wall_material = pick(['panel', 'panel', 'brick', 'brick', 'monolith', 'block']); d.year_built = d.wall_material === 'panel' ? ri(1965, 2005) : ri(1955, 2023);
    d.elevator = d.floors_total >= 9 ? 1 : 0; d.balcony = chance(0.7) ? 1 : 0; d.parking = chance(0.35) ? 1 : 0;
    d.bathroom = pick(['separate', 'combined', 'combined']); d.repair = pick(['none', 'cosmetic', 'cosmetic', 'euro', 'euro', 'design']);
    if (deal_type === 'sale' && chance(0.18)) { d.market = 'new'; d.year_built = ri(2022, 2026); d.wall_material = pick(['monolith', 'brick']); d.repair = pick(['none', 'none', 'euro']); }
    const rf = { none: 0.9, cosmetic: 1, euro: 1.1, design: 1.2 }[d.repair];
    const base = d.area_total * (psqm[0] + rnd() * (psqm[1] - psqm[0])) * rf * (d.market === 'new' ? 1.12 : 1) * (property_type === 'room' ? 0.8 : 1);
    if (deal_type === 'sale') { d.price = Math.round(base / 500) * 500; }
    else if (deal_type === 'rent') { const k = (RENT_BYN[city] || RENT_BYN.default); const byn = ({ 1: 850, 2: 1250, 3: 1700, 4: 2300 }[d.rooms] || 800) * (city === 'Минск' ? 1 : 0.5 + k[1] * 0.1) * (0.85 + rnd() * 0.35) * (property_type === 'room' ? 0.5 : 1) * rf; d.price = Math.round(byn / 50) * 50; d.currency = 'BYN'; }
    else { d.price = Math.round((70 + d.rooms * 25) * (city === 'Минск' ? 1 : 0.7) * (0.85 + rnd() * 0.4)); d.currency = 'BYN'; }
    d.furniture = deal_type === 'sale' ? (chance(0.3) ? 1 : 0) : 1; d.pets_allowed = chance(0.3) ? 1 : 0;
  } else if (property_type === 'house') {
    d.area_total = property_type === 'house' ? ri(60, 240) : ri(25, 90); d.area_living = Math.round(d.area_total * 0.7); d.rooms = property_type === 'house' ? ri(2, 6) : ri(1, 3);
    d.land_area = property_type === 'house' ? ri(5, 25) : ri(4, 12); d.floors_total = pick([1, 1, 2, 2, 3]); d.wall_material = pick(['brick', 'block', 'wood', 'wood']); d.year_built = ri(1960, 2024);
    d.repair = pick(['none', 'cosmetic', 'euro']); d.parking = 1; d.bathroom = pick(['separate', 'combined']);
    const nearMinsk = ['Минск', 'Боровляны', 'Ждановичи', 'Дзержинск'].includes(city);
    d.price = deal_type === 'sale' ? Math.round((d.area_total * (property_type === 'house' ? 420 : 200) + d.land_area * 1200) * (nearMinsk ? 1.6 : 0.9) * (0.8 + rnd() * 0.4) / 500) * 500
      : deal_type === 'rent' ? Math.round(d.area_total * 9 * (nearMinsk ? 1.4 : 1) / 50) * 50 : Math.round(d.area_total * 1.6 + 120);
    if (deal_type !== 'sale') d.currency = 'BYN';
  } else if (property_type === 'garage') {
    d.area_total = ri(16, 30); d.price = deal_type === 'sale' ? Math.round((4000 + rnd() * 9000) / 250) * 250 : ri(60, 160); if (deal_type !== 'sale') d.currency = 'BYN';
  } else {
    d.area_total = ri(25, 400); d.floor = ri(1, 5); d.floors_total = ri(3, 12); d.repair = pick(['cosmetic', 'euro']);
    d.price = deal_type === 'sale' ? Math.round(d.area_total * (city === 'Минск' ? 1400 : 700) * (0.8 + rnd() * 0.5) / 1000) * 1000 : Math.round(d.area_total * (city === 'Минск' ? 22 : 12) / 50) * 50; if (deal_type !== 'sale') d.currency = 'BYN';
  }
  d.title = TITLE[property_type](d);
  const parts = [pick(DESC.open), pick(DESC.flat) + '.', pick(DESC.more), pick(DESC.more)];
  if (property_type === 'house') parts.splice(1, 1, pick(DESC.house));
  if (property_type === 'commercial') { parts.length = 0; parts.push((deal_type === 'rent' ? 'Сдаётся' : 'Продаётся') + ' офис в деловой части города.', 'Открытая планировка, хорошее освещение, возможна перепланировка под арендатора.', pick(['Рядом остановка транспорта и парковка для сотрудников и клиентов.', 'Есть охрана, интернет и отдельный вход.'])); }
  if (property_type === 'garage') { parts.length = 0; parts.push('Капитальный гараж в охраняемом кооперативе.', 'Сухой, есть электричество и смотровая яма.', pick(['Удобный подъезд круглый год.', 'Документы в порядке, возможна быстрая сделка.'])); }
  if (property_type === 'room') { parts.length = 0; parts.push('Комната в коммунальной квартире, соседи спокойные.', 'Рядом транспорт и магазины, чистый подъезд.', pick(DESC.more)); }
  d.description = `${parts.join(' ')} ${d.market === 'new' ? 'Новостройка, возможна рассрочка от застройщика.' : ''}`.trim();
  d.negotiable = chance(0.4) ? 1 : 0;
  Object.assign(d, over);
  d.price_usd = toUsd(d.price, d.currency);
  return d;
}
const COLS = ['deal_type', 'property_type', 'market', 'title', 'description', 'price', 'currency', 'price_usd', 'region', 'city', 'district', 'street', 'house', 'lat', 'lng', 'rooms', 'area_total', 'area_living', 'area_kitchen', 'land_area', 'floor', 'floors_total', 'year_built', 'wall_material', 'repair', 'bathroom', 'balcony', 'elevator', 'parking', 'furniture', 'pets_allowed', 'negotiable'];
const BOOLS = new Set(['balcony', 'elevator', 'parking', 'furniture', 'pets_allowed', 'negotiable']);
function insertListing(d, userId, status = 'active') {
  const age = Math.pow(rnd(), 1.6) * 55;
  const pub = ago(age);
  const promoted = status === 'active' && chance(0.09);
  const id = Number(q.run(`INSERT INTO listings(user_id,status,${COLS.join(',')},published_at,expires_at,promoted_until,promo_weight,created_at,updated_at) VALUES(?,?,${COLS.map(() => '?').join(',')},?,?,?,?,?,?)`,
    userId, status, ...COLS.map((c) => d[c] ?? (BOOLS.has(c) ? 0 : null)), status === 'active' ? pub : null, status === 'active' ? sql(new Date(Date.now() + (60 - age) * 86400000)) : null,
    promoted ? sql(new Date(Date.now() + ri(2, 20) * 86400000)) : null, promoted ? pick([1, 2, 3]) : 0, pub, pub).lastInsertRowid);
  const candidates = TYPE_CATS[d.property_type].flatMap((c) => photoPool[c]);
  const firstCat = photoPool[TYPE_CATS[d.property_type][0]];
  const chosen = [pick(firstCat)];
  for (let tries = 0, n = ri(3, 6); chosen.length < n && tries < 30; tries++) { const p = pick(candidates); if (!chosen.includes(p)) chosen.push(p); }
  chosen.forEach((p, i) => q.run('INSERT INTO listing_photos(listing_id,file,thumb,position) VALUES(?,?,?,?)', id, p.file, p.thumb, i));
  q.run('UPDATE users SET phone=COALESCE(phone, ?) WHERE id=?', `+37529${ri(1000000, 9999999)}`, userId);
  reindexListing(id);
  return id;
}

console.log('Создание объявлений…');
tx(() => {
  const LISTINGS = Number(process.env.SEED_COUNT || 120);
  for (let i = 0; i < LISTINGS; i++) {
    const d = makeListing();
    const userId = chance(0.4) ? pick([agentId, ...companies]) : pick(sellers);
    const id = insertListing(d, userId);
    listingIds.push(id); L.push({ id, ...d });
  }
  // демо-аккаунт: свои объявления разных статусов
  const d1 = makeListing({ city: 'Гродно', deal_type: 'sale', property_type: 'flat', rooms: 2, area_total: 54, area_living: 32, area_kitchen: 9, floors_total: 9, floor: 5, price: 62000, currency: 'USD', title: '2-комнатная квартира, 54 м²', wall_material: 'brick', repair: 'euro', elevator: 1, balcony: 1, district: 'Ленинский', street: 'ул. Советская', house: '24' });
  d1.price_usd = toUsd(d1.price, d1.currency); const id1 = insertListing(d1, demoId); listingIds.push(id1); L.push({ id: id1, ...d1 });
  insertListing(makeListing({ city: 'Гродно', deal_type: 'rent', property_type: 'flat', rooms: 1 }), demoId, 'draft');
  // очередь модерации для админ-панели
  for (let i = 0; i < 3; i++) insertListing(makeListing(), pick(sellers.slice(5)), 'moderation');
});
q.run("UPDATE listings SET moderation_note=NULL WHERE status='moderation'");

// ── 4. Поведение посетителей (персоны) ──
console.log('Генерация поведения посетителей…');
const PERSONAS = [
  { deal: 'sale', type: 'flat', city: 'Минск', rooms: [2, 3], usd: [60000, 110000] },
  { deal: 'sale', type: 'flat', city: 'Минск', rooms: [1], usd: [40000, 65000] },
  { deal: 'sale', type: 'flat', city: 'Гродно', rooms: [2, 3], usd: [45000, 85000] },
  { deal: 'sale', type: 'flat', city: 'Брест', rooms: [1, 2], usd: [35000, 60000] },
  { deal: 'sale', type: 'flat', city: 'Гомель', rooms: [2, 3], usd: [30000, 55000] },
  { deal: 'rent', type: 'flat', city: 'Минск', rooms: [1, 2], usd: [250, 600] },
  { deal: 'rent', type: 'flat', city: 'Гродно', rooms: [1, 2], usd: [150, 330] },
  { deal: 'sale', type: 'house', city: 'Минск', rooms: [3, 4, 5], usd: [90000, 250000] },
  { deal: 'sale', type: 'house', city: 'Витебск', rooms: [3, 4], usd: [30000, 80000] },
  { deal: 'daily', type: 'flat', city: 'Минск', rooms: [1, 2], usd: [20, 60] },
  { deal: 'sale', type: 'commercial', city: 'Минск', rooms: [], usd: [60000, 400000] },
];
const fit = (l, p) => {
  let s = 0.02;
  if (l.deal_type === p.deal) s += 1; else return 0.005;
  if (l.property_type === p.type) s += 2;
  if (l.city === p.city) s += 3;
  if (p.rooms.length && p.rooms.includes(l.rooms)) s += 1.5;
  if (l.price_usd >= p.usd[0] * 0.9 && l.price_usd <= p.usd[1] * 1.1) s += 3;
  return s;
};
const addEvent = (uid, lid, type, daysAgo) => q.run('INSERT INTO events(user_id,listing_id,type,created_at) VALUES(?,?,?,?)', uid, lid, type, ago(daysAgo));
tx(() => {
  const actors = [...visitors.map((id, i) => ({ id, persona: PERSONAS[i % PERSONAS.length], n: ri(12, 40) })), { id: demoId, persona: PERSONAS[2], n: 14 }];
  for (const a of actors) {
    const seen = new Set();
    for (let k = 0; k < a.n; k++) {
      const l = chance(0.12) ? pick(L) : wpick(L, (x) => fit(x, a.persona) ** 2);
      if (seen.has(l.id) && chance(0.7)) continue; seen.add(l.id);
      const day = Math.pow(rnd(), 1.4) * 60;
      addEvent(a.id, l.id, 'view', day);
      if (chance(0.2)) { try { q.run('INSERT INTO favorites(user_id,listing_id,created_at) VALUES(?,?,?)', a.id, l.id, ago(day)); addEvent(a.id, l.id, 'favorite', day); } catch {} }
      if (chance(0.07)) addEvent(a.id, l.id, 'phone', day);
    }
  }
  // «фоновая» популярность
  for (let i = 0; i < 500; i++) addEvent(null, pick(L).id, 'view', rnd() * 30);
  q.run("UPDATE events SET anon_id = 'seed' || id WHERE user_id IS NULL");
  q.run("UPDATE listings SET views_count = (SELECT COUNT(*) FROM events e WHERE e.listing_id=listings.id AND e.type='view') + ABS(RANDOM() % 40)");
});

// ── 5. Чаты, жалобы, настройки ──
const demoListing = q.get("SELECT id FROM listings WHERE user_id=? AND status='active' LIMIT 1", demoId).id;
const conv = Number(q.run('INSERT INTO conversations(listing_id,buyer_id,seller_id) VALUES(?,?,?)', demoListing, visitors[2], demoId).lastInsertRowid);
const msgs = [[visitors[2], 'Здравствуйте! Квартира ещё актуальна?', 3], [demoId, 'Добрый день! Да, актуальна. Можно посмотреть на выходных.', 3], [visitors[2], 'Отлично, в субботу в 12:00 удобно?', 2]];
for (const [s, b, d] of msgs) q.run('INSERT INTO messages(conversation_id,sender_id,body,created_at,read_at) VALUES(?,?,?,?,?)', conv, s, b, ago(d), s === visitors[2] && d === 2 ? null : ago(d));
const other = q.get("SELECT id,user_id FROM listings WHERE status='active' AND user_id=? LIMIT 1", agentId);
if (other) { const c2 = Number(q.run('INSERT INTO conversations(listing_id,buyer_id,seller_id) VALUES(?,?,?)', other.id, demoId, agentId).lastInsertRowid); q.run('INSERT INTO messages(conversation_id,sender_id,body,created_at,read_at) VALUES(?,?,?,?,?)', c2, demoId, 'Здравствуйте, подскажите, возможен ли торг?', ago(1), ago(1)); q.run('INSERT INTO messages(conversation_id,sender_id,body,created_at) VALUES(?,?,?,?)', c2, agentId, 'Здравствуйте! Небольшой торг возможен при просмотре.', ago(0.5)); }
const sample = q.all("SELECT id FROM listings WHERE status='active' ORDER BY RANDOM() LIMIT 3");
q.run("INSERT INTO complaints(reporter_id,listing_id,reason,text) VALUES(?,?,?,?)", visitors[0], sample[0].id, 'foreign_photos', 'Фото похожи на другое объявление');
q.run("INSERT INTO complaints(reporter_id,listing_id,reason,text) VALUES(?,?,?,?)", visitors[1], sample[1].id, 'outdated', 'Дозвонился — квартира продана');
setSetting('premoderation', false);
setSetting('rates', { rates: getRates() });
invalidateModel();

const n = (t) => q.get(`SELECT COUNT(*) n FROM ${t}`).n;
console.log(`Готово: пользователей ${n('users')}, объявлений ${n('listings')}, событий ${n('events')}.`);
console.log('\nДемо-аккаунты (пароль у demo/agent: demo12345):\n  demo@kvadrat.by   — обычный пользователь (с историей просмотров)\n  agent@kvadrat.by  — агент\n  admin@kvadrat.by  — администратор (пароль admin12345)');
