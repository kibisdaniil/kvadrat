import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-'));
process.env.DATA_DIR = tmp;
process.env.DB_FILE = path.join(tmp, 't.db');
process.env.AUTH_RATE_LIMIT = '1000';

const { createApp } = await import('../src/app.js');
const { ensureTariffs } = await import('../src/bootstrap.js');
const sharp = (await import('sharp')).default;
const { q } = await import('../src/db.js');
const bcrypt = (await import('bcryptjs')).default;

let server, base;
before(async () => {
  ensureTariffs();
  q.run("INSERT INTO users(email,password_hash,name,role) VALUES('admin@t.by',?, 'Admin','admin')", bcrypt.hashSync('adminpass1', 4));
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

// мини-клиент с cookie-jar
const client = () => {
  let cookies = {};
  const call = async (method, url, body, isForm) => {
    const headers = { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body && !isForm) headers['content-type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: isForm ? body : body ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); if (v) cookies[k] = v; else delete cookies[k]; }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  };
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), patch: (u, b) => call('PATCH', u, b), form: (u, f) => call('POST', u, f, true) };
};

const flat = (o = {}) => ({ deal_type: 'sale', property_type: 'flat', title: 'Уютная 2-комнатная квартира', description: 'Светлая квартира рядом с метро', price: 65000, currency: 'USD', city: 'Минск', district: 'Советский', street: 'ул. Тестовая', house: '1', rooms: 2, area_total: 55, area_living: 32, area_kitchen: 9, floor: 3, floors_total: 9, wall_material: 'brick', repair: 'euro', balcony: true, elevator: true, ...o });

async function publish(c, over) {
  const r = await c.post('/api/listings', flat(over));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.id;
  const png = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#88aacc' } }).png().toBuffer();
  const fd = new FormData(); fd.append('photos', new Blob([png], { type: 'image/png' }), 'a.png');
  const up = await c.form(`/api/listings/${id}/photos`, fd);
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const sub = await c.post(`/api/listings/${id}/submit`);
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  return id;
}

test('регистрация, валидация и вход', async () => {
  const c = client();
  assert.equal((await c.post('/api/auth/register', { email: 'bad', password: '12345678', name: 'Иван' })).status, 400);
  assert.equal((await c.post('/api/auth/register', { email: 'org@t.by', password: '12345678', name: 'Орг', account_type: 'company' })).status, 400, 'для юрлица нужны название и УНП');
  const ok = await c.post('/api/auth/register', { email: 'seller@t.by', password: 'password1', name: 'Продавец', phone: '8 029 111-22-33' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.phone, '+375291112233');
  assert.equal((await c.get('/api/auth/me')).body.user.email, 'seller@t.by');
  assert.equal((await client().post('/api/auth/login', { email: 'seller@t.by', password: 'wrong' })).status, 401);
  assert.equal((await client().post('/api/auth/register', { email: 'SELLER@t.by', password: 'password1', name: 'Дубль' })).status, 409);
});

test('жизненный цикл объявления, поиск и фильтры', async () => {
  const seller = client();
  await seller.post('/api/auth/register', { email: 's2@t.by', password: 'password1', name: 'Селлер', phone: '+375291000001' });
  assert.equal((await seller.post('/api/listings', flat({ floor: 12, floors_total: 9 }))).status, 400, 'этаж > этажности');
  const id = await publish(seller, {});
  const guest = client();
  const s = await guest.get('/api/listings?deal=sale&type=flat&city=Минск&rooms=2&price_min=60000&price_max=70000&elevator=1');
  assert.ok(s.body.items.some((x) => x.id === id));
  assert.equal((await guest.get('/api/listings?rooms=3')).body.items.some((x) => x.id === id), false);
  assert.ok((await guest.get('/api/listings?q=' + encodeURIComponent('метро'))).body.items.some((x) => x.id === id), 'полнотекстовый поиск');
  const card = await guest.get(`/api/listings/${id}`);
  assert.equal(card.body.item.price_usd, 65000);
  assert.equal(card.body.item.contact_phone, undefined, 'телефон не раскрывается гостю');
  assert.equal((await guest.post(`/api/listings/${id}/phone`)).status, 401);
  // снятие с публикации скрывает из поиска
  assert.equal((await seller.post(`/api/listings/${id}/status`, { status: 'sold' })).status, 200);
  assert.equal((await guest.get(`/api/listings/${id}`)).status, 404);
  assert.equal((await seller.get(`/api/listings/${id}`)).status, 200);
});

test('чужие объявления нельзя менять', async () => {
  const a = client(), b = client();
  await a.post('/api/auth/register', { email: 'a@t.by', password: 'password1', name: 'Алекс', phone: '+375291000002' });
  await b.post('/api/auth/register', { email: 'b@t.by', password: 'password1', name: 'Борис' });
  const id = await publish(a, {});
  assert.equal((await b.put(`/api/listings/${id}`, flat())).status, 403);
  assert.equal((await b.del(`/api/listings/${id}`)).status, 403);
});

test('избранное (лимит), история, рекомендации и похожие', async () => {
  const seller = client(); await seller.post('/api/auth/register', { email: 's3@t.by', password: 'password1', name: 'С3', phone: '+375291000003' });
  const ids = []; for (let i = 0; i < 4; i++) ids.push(await publish(seller, { title: `Квартира №${i} в центре`, price: 60000 + i * 3000 }));
  const buyer = client(); await buyer.post('/api/auth/register', { email: 'buyer@t.by', password: 'password1', name: 'Покупатель' });
  const feed0 = await buyer.get('/api/listings/recommendations/feed?limit=5');
  assert.equal(feed0.body.personalized, false);
  assert.ok(feed0.body.items.length > 0, 'холодный старт: популярное и свежее');
  await buyer.get(`/api/listings/${ids[0]}`); await buyer.put(`/api/me/favorites/${ids[0]}`);
  assert.equal((await buyer.get('/api/me/favorites')).body.items.length, 1);
  assert.equal((await buyer.get('/api/me/history')).body.items[0].id, ids[0]);
  const feed = await buyer.get('/api/listings/recommendations/feed?limit=5');
  assert.equal(feed.body.personalized, true);
  assert.ok(feed.body.items.find((i) => i.id === ids[1]), 'похожая квартира в рекомендациях');
  assert.ok(feed.body.items[0].reason.text);
  const sim = await buyer.get(`/api/listings/${ids[0]}/similar`);
  assert.ok(sim.body.items.length >= 3 && !sim.body.items.some((i) => i.id === ids[0]));
  // гость → после регистрации история переносится
  const g = client(); await g.get(`/api/listings/${ids[2]}`);
  await g.post('/api/auth/register', { email: 'g@t.by', password: 'password1', name: 'Гость' });
  assert.equal((await g.get('/api/me/history')).body.items[0].id, ids[2]);
});

test('чат между покупателем и продавцом', async () => {
  const s = client(), b = client();
  await s.post('/api/auth/register', { email: 'cs@t.by', password: 'password1', name: 'Прод', phone: '+375291000004' });
  await b.post('/api/auth/register', { email: 'cb@t.by', password: 'password1', name: 'Пок' });
  const id = await publish(s, {});
  assert.equal((await s.post('/api/conversations', { listing_id: id, body: 'сам себе' })).status, 400);
  const c = await b.post('/api/conversations', { listing_id: id, body: 'Здравствуйте!' });
  assert.equal(c.status, 201);
  assert.equal((await s.get('/api/me/counters')).body.unread, 1);
  const msgs = await s.get(`/api/conversations/${c.body.conversation_id}/messages`);
  assert.equal(msgs.body.items.length, 1);
  assert.equal((await s.get('/api/me/counters')).body.unread, 0);
  const stranger = client(); await stranger.post('/api/auth/register', { email: 'x@t.by', password: 'password1', name: 'Посторонний' });
  assert.equal((await stranger.get(`/api/conversations/${c.body.conversation_id}/messages`)).status, 403, 'переписка приватна');
});

test('продвижение: оплата идемпотентна и поднимает объявление', async () => {
  const s = client(); await s.post('/api/auth/register', { email: 'pay@t.by', password: 'password1', name: 'Пей', phone: '+375291000005' });
  const id = await publish(s, { title: 'Без продвижения-1' });
  const tariffs = (await s.get('/api/payments/tariffs')).body.items;
  const p = await s.post('/api/payments', { listing_id: id, tariff_id: tariffs[1].id });
  assert.equal(p.status, 201);
  const pid = p.body.payment.id;
  await s.post(`/api/payments/${pid}/mock-confirm`, { success: true });
  const until1 = (await s.get(`/api/listings/${id}`)).body.item.promoted_until;
  assert.ok(until1);
  await s.post(`/api/payments/${pid}/mock-confirm`, { success: true }); // повторный коллбэк
  assert.equal((await s.get(`/api/listings/${id}`)).body.item.promoted_until, until1, 'повтор не продлевает дважды');
  const top = (await client().get('/api/listings?sort=relevance&limit=3')).body.items;
  assert.ok(top.some((x) => x.id === id && x.promoted));
});

test('жалобы, блокировка и админ-панель', async () => {
  const s = client(), u = client(), admin = client();
  await s.post('/api/auth/register', { email: 'bad@t.by', password: 'password1', name: 'Нарушитель', phone: '+375291000006' });
  await u.post('/api/auth/register', { email: 'rep@t.by', password: 'password1', name: 'Жалобщик' });
  const id = await publish(s, {});
  assert.equal((await u.post('/api/me/complaints', { listing_id: id, reason: 'fraud', text: 'мошенник' })).status, 201);
  assert.equal((await u.post('/api/me/complaints', { listing_id: id, reason: 'fraud' })).status, 400, 'дубль жалобы');
  assert.equal((await u.get('/api/admin/stats')).status, 403);
  await admin.post('/api/auth/login', { email: 'admin@t.by', password: 'adminpass1' });
  const cs = (await admin.get('/api/admin/complaints')).body.items;
  assert.ok(cs.length >= 1);
  const badUser = q.get("SELECT id FROM users WHERE email='bad@t.by'").id;
  assert.equal((await admin.post(`/api/admin/users/${badUser}/block`, { days: 0, reason: 'мошенничество' })).status, 200);
  assert.equal((await client().get(`/api/listings/${id}`)).status, 404, 'объявления заблокированного скрыты');
  assert.equal((await client().post('/api/auth/login', { email: 'bad@t.by', password: 'password1' })).status, 403);
  // настройка алгоритма
  const cur = (await admin.get('/api/admin/recommender')).body.params;
  cur.weights.content = 0.9;
  assert.equal((await admin.put('/api/admin/recommender', cur)).status, 200);
  assert.equal((await admin.get('/api/admin/recommender')).body.params.weights.content, 0.9);
});

test('премодерация', async () => {
  const admin = client(); await admin.post('/api/auth/login', { email: 'admin@t.by', password: 'adminpass1' });
  await admin.put('/api/admin/settings', { premoderation: true });
  const s = client(); await s.post('/api/auth/register', { email: 'pm@t.by', password: 'password1', name: 'ПМ', phone: '+375291000007' });
  const id = await publish(s, {});
  assert.equal((await client().get(`/api/listings/${id}`)).status, 404);
  assert.equal((await admin.get('/api/admin/moderation')).body.items.some((x) => x.id === id), true);
  await admin.post(`/api/admin/listings/${id}/moderate`, { action: 'approve' });
  assert.equal((await client().get(`/api/listings/${id}`)).status, 200);
  await admin.put('/api/admin/settings', { premoderation: false });
});

test('смена пароля завершает чужие сессии, но не текущую', async () => {
  const a = client(), b = client();
  await a.post('/api/auth/register', { email: 'pw@t.by', password: 'password1', name: 'Пароль' });
  await b.post('/api/auth/login', { email: 'pw@t.by', password: 'password1' });
  assert.equal((await a.post('/api/auth/password', { current_password: 'password1', new_password: 'password2' })).status, 200);
  assert.equal((await a.get('/api/auth/me')).body.user.email, 'pw@t.by', 'текущая сессия жива');
  assert.equal((await b.get('/api/auth/me')).body.user, null, 'другая сессия завершена');
});
