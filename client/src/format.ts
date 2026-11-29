import type { Listing, Meta } from './api';

const nf = new Intl.NumberFormat('ru-RU');
export const num = (n: number | null | undefined) => (n == null ? '—' : nf.format(Math.round(n * 10) / 10));
const SYM = { USD: '$', BYN: 'BYN', EUR: '€' } as const;
export function priceText(l: Pick<Listing, 'price' | 'currency' | 'deal_type'>) {
  const s = l.currency === 'BYN' ? `${nf.format(l.price)} BYN` : `${nf.format(l.price)} ${SYM[l.currency]}`;
  return l.deal_type === 'rent' ? `${s}/мес` : l.deal_type === 'daily' ? `${s}/сут` : s;
}
export function altPrice(l: Listing) {
  if (l.currency === 'BYN') return `≈ ${nf.format(Math.round(l.price_usd))} $`;
  return `≈ ${nf.format(l.price_byn)} BYN`;
}
export function address(l: Pick<Listing, 'city' | 'district' | 'street' | 'house'>, withDistrict = true) {
  return [l.street && (l.house ? `${l.street}, ${l.house}` : l.street), withDistrict ? l.district && `${l.district} р-н` : null, l.city].filter(Boolean).join(', ');
}
export function roomsTitle(l: Listing) {
  if (l.property_type === 'flat') return `${l.rooms}-комн. квартира`;
  const m: Record<string, string> = { room: 'Комната', house: 'Дом', garage: 'Гараж', commercial: 'Офис' };
  return m[l.property_type] || l.property_type;
}
export function specs(l: Listing) {
  const a: string[] = [];
  if (l.property_type === 'land') { if (l.land_area) a.push(`${num(l.land_area)} сот.`); return a; }
  if (l.rooms && l.property_type !== 'flat') a.push(`${l.rooms} комн.`);
  if (l.area_total) a.push(`${num(l.area_total)} м²`);
  if (l.land_area) a.push(`уч. ${num(l.land_area)} сот.`);
  if (l.floor && l.floors_total) a.push(`${l.floor}/${l.floors_total} эт.`);
  return a;
}
export function ago(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso.replace(' ', 'T') + 'Z');
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} мин назад`;
  if (s < 86400) return `${Math.round(s / 3600)} ч назад`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} дн. назад`;
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}
export const dateRu = (iso?: string | null) => (iso ? new Date(iso.replace(' ', 'T') + 'Z').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
export const label = (meta: Meta | undefined, group: string, key: string | null | undefined) => (key ? meta?.enums[group]?.[key] ?? key : '');
export const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
};
export const DEAL_SLUG = { sale: 'Купить', rent: 'Снять', daily: 'Посуточно' } as const;
