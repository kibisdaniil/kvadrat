import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const bad = (m, extra) => new HttpError(400, m, extra);
export const notFound = (m = 'Не найдено') => new HttpError(404, m);
export const forbidden = (m = 'Недостаточно прав') => new HttpError(403, m);

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw bad(`${first.path.join('.') || 'Ошибка'}: ${first.message}`, { issues: r.error.issues });
  }
  return r.data;
}

export const intParam = (v, def = null) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
};
export const numParam = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
export const boolFlag = (v) => v === '1' || v === 'true' || v === true || v === 1;

// Нормализация белорусских номеров: +375 (XX) XXX-XX-XX
export function normalizePhone(raw) {
  if (!raw) return null;
  const d = String(raw).replace(/\D/g, '');
  let n = d;
  if (d.startsWith('375')) n = d;
  else if (d.startsWith('80') && d.length === 11) n = '375' + d.slice(2);
  else if (d.length === 9) n = '375' + d;
  else return null;
  if (n.length !== 12) return null;
  return `+${n}`;
}
export const maskPhone = (p) => (p ? p.replace(/(\+375\d{2})\d{3}(\d{2})(\d{2})/, '$1•••$2$3') : null);

export const nowIso = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
export const addDays = (days, from = new Date()) =>
  new Date(from.getTime() + days * 86400000).toISOString().replace('T', ' ').slice(0, 19);

export { z };
