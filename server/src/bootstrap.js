import { q } from './db.js';
import { refreshRates } from './rates.js';
import { sweep } from './listings.js';

export function ensureTariffs() {
  if (q.get('SELECT COUNT(*) n FROM tariffs').n) return;
  const t = [
    ['up7', 'Поднятие', 'Объявление поднимется выше в выдаче на 7 дней', 7, 9, 1],
    ['top14', 'Топ', 'Приоритет в списке и в рекомендациях на 14 дней', 14, 24, 2],
    ['vip30', 'VIP', 'Максимальный приоритет и яркая отметка на 30 дней', 30, 59, 3],
  ];
  for (const x of t) q.run('INSERT INTO tariffs(code,name,description,days,price_byn,boost) VALUES(?,?,?,?,?,?)', ...x);
}

export function startBackground() {
  ensureTariffs();
  refreshRates();
  sweep();
  setInterval(() => refreshRates(), 6 * 3600_000).unref();
  setInterval(() => sweep(), 3600_000).unref();
}
