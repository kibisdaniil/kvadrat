import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

export const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  account_type TEXT NOT NULL DEFAULT 'individual' CHECK (account_type IN ('individual','agent','company')),
  company_name TEXT,
  unp TEXT,                       -- УНП юрлица/ИП (9 цифр)
  verified INTEGER NOT NULL DEFAULT 0,
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  blocked_until TEXT,
  block_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','moderation','active','sold','archived','rejected')),
  deal_type TEXT NOT NULL CHECK (deal_type IN ('sale','rent','daily')),
  property_type TEXT NOT NULL CHECK (property_type IN ('flat','room','house','garage','commercial')),
  market TEXT NOT NULL DEFAULT 'secondary' CHECK (market IN ('secondary','new')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD','BYN','EUR')),
  price_usd REAL NOT NULL,        -- нормализованная цена для сортировки/рекомендаций
  region TEXT, city TEXT NOT NULL, district TEXT, street TEXT, house TEXT,
  lat REAL, lng REAL,
  rooms INTEGER,
  area_total REAL, area_living REAL, area_kitchen REAL, land_area REAL,
  floor INTEGER, floors_total INTEGER,
  year_built INTEGER,
  wall_material TEXT,             -- panel|brick|monolith|block|wood|other
  repair TEXT,                    -- none|cosmetic|euro|design
  bathroom TEXT,                  -- separate|combined|multiple
  balcony INTEGER NOT NULL DEFAULT 0,
  elevator INTEGER NOT NULL DEFAULT 0,
  parking INTEGER NOT NULL DEFAULT 0,
  furniture INTEGER NOT NULL DEFAULT 0,
  pets_allowed INTEGER NOT NULL DEFAULT 0,
  negotiable INTEGER NOT NULL DEFAULT 0,
  contact_phone TEXT,
  promoted_until TEXT,
  promo_weight REAL NOT NULL DEFAULT 0,
  views_count INTEGER NOT NULL DEFAULT 0,
  moderation_note TEXT,
  published_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_listings_search ON listings(status, deal_type, property_type, city);
CREATE INDEX IF NOT EXISTS idx_listings_user ON listings(user_id);
CREATE INDEX IF NOT EXISTS idx_listings_price ON listings(price_usd);
CREATE INDEX IF NOT EXISTS idx_listings_pub ON listings(published_at);

CREATE VIRTUAL TABLE IF NOT EXISTS listings_fts USING fts5(
  title, description, address, tokenize='unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS listing_photos (
  id INTEGER PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  file TEXT NOT NULL, thumb TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_photos_listing ON listing_photos(listing_id, position);

CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, listing_id)
);

-- Единый журнал поведения: источник данных для рекомендаций и истории просмотров.
-- Гости идентифицируются анонимным id (cookie), после входа события привязываются к пользователю.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  anon_id TEXT,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('view','favorite','phone','message','compare')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_user ON events(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_anon ON events(anon_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_listing ON events(listing_id, type, created_at);

CREATE TABLE IF NOT EXISTS saved_searches (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  query TEXT NOT NULL,            -- JSON с фильтрами
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER REFERENCES listings(id) ON DELETE CASCADE,
  target_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('fraud','wrong_info','foreign_photos','outdated','spam','abuse')),
  text TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  resolution TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (listing_id, buyer_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);

CREATE TABLE IF NOT EXISTS tariffs (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  days INTEGER NOT NULL,
  price_byn REAL NOT NULL,
  boost REAL NOT NULL DEFAULT 1,  -- сила поднятия в выдаче (0..3)
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  tariff_id INTEGER NOT NULL REFERENCES tariffs(id),
  amount_byn REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed')),
  provider TEXT NOT NULL DEFAULT 'mock',
  idempotency_key TEXT UNIQUE,
  external_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, admin_id INTEGER, action TEXT NOT NULL, details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// ---- миграция: версия токена (смена пароля завершает чужие сессии) ----
{
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('token_version')) db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0');
}

// Участки и дачи как типы объявлений убраны: старые такие объявления снимаем с публикации
db.exec("UPDATE listings SET status='archived', moderation_note='Этот тип недвижимости больше не поддерживается' WHERE property_type IN ('land','cottage') AND status IN ('active','moderation')");

// ---- вспомогательные функции -------------------------------------------------
export const q = {
  get: (sql, ...p) => db.prepare(sql).get(...p),
  all: (sql, ...p) => db.prepare(sql).all(...p),
  run: (sql, ...p) => db.prepare(sql).run(...p),
};
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
export const getSetting = (key, def) => {
  const r = q.get('SELECT value FROM settings WHERE key=?', key);
  return r ? JSON.parse(r.value) : def;
};
export const setSetting = (key, value) =>
  q.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));

// FTS5: обычная таблица (хранит копию текста), обновляем при сохранении объявления
export function reindexListing(id) {
  q.run('DELETE FROM listings_fts WHERE rowid=?', id);
  const l = q.get('SELECT * FROM listings WHERE id=?', id);
  if (!l) return;
  const address = [l.region, l.city, l.district, l.street, l.house].filter(Boolean).join(' ');
  q.run('INSERT INTO listings_fts(rowid, title, description, address) VALUES(?,?,?,?)', id, l.title, l.description, address);
}
