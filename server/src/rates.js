// Курсы НБ РБ (https://api.nbrb.by) — бесплатное API без ключа.
// Если сеть недоступна, используются последние известные/резервные значения.
import { getSetting, setSetting } from './db.js';

const FALLBACK = { USD: 3.0, EUR: 3.5, BYN: 1 }; // BYN за 1 единицу валюты
let cache = null;

export function getRates() {
  if (cache) return cache.rates;
  return getSetting('rates', { rates: FALLBACK }).rates ?? FALLBACK;
}

export async function refreshRates() {
  try {
    const ctl = AbortSignal.timeout(5000);
    const r = await fetch('https://api.nbrb.by/exrates/rates?periodicity=0', { signal: ctl });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = await r.json();
    const rates = { BYN: 1 };
    for (const x of list) if (x.Cur_Abbreviation === 'USD' || x.Cur_Abbreviation === 'EUR') rates[x.Cur_Abbreviation] = x.Cur_OfficialRate / x.Cur_Scale;
    if (rates.USD && rates.EUR) {
      cache = { rates, at: Date.now() };
      setSetting('rates', { rates, at: new Date().toISOString() });
    }
  } catch (e) {
    console.warn('[rates] НБ РБ недоступен, используем сохранённые курсы:', e.message);
  }
  return getRates();
}

export const toUsd = (price, currency) => {
  const r = getRates();
  return Math.round((price * (r[currency] ?? 1)) / (r.USD || 3));
};
