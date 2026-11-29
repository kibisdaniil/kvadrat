export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>, public code?: string) { super(message); }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'Ошибка запроса', data.fields, data.code);
  return data as T;
}
export const api = {
  get: <T,>(u: string) => request<T>('GET', u),
  post: <T,>(u: string, b?: unknown) => request<T>('POST', u, b ?? {}),
  put: <T,>(u: string, b?: unknown) => request<T>('PUT', u, b ?? {}),
  patch: <T,>(u: string, b?: unknown) => request<T>('PATCH', u, b ?? {}),
  del: <T,>(u: string) => request<T>('DELETE', u),
};

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, v === true ? '1' : String(v));
  return p.toString();
};

// ── типы ──
export interface Seller { id: number; name: string; account_type: 'individual' | 'agent' | 'company'; verified: boolean; avatar: string | null; member_since: string }
export interface Photo { id: number; url: string; thumb: string }
export interface Listing {
  id: number; status: string; deal_type: 'sale' | 'rent' | 'daily'; property_type: string; market: string; title: string;
  price: number; currency: 'USD' | 'BYN' | 'EUR'; price_usd: number; price_byn: number; price_m2: number | null;
  region: string | null; city: string; district: string | null; street: string | null; house: string | null; lat: number | null; lng: number | null;
  rooms: number | null; area_total: number | null; area_living: number | null; area_kitchen: number | null; land_area: number | null;
  floor: number | null; floors_total: number | null; year_built: number | null; wall_material: string | null; repair: string | null;
  balcony: boolean; elevator: boolean; parking: boolean; photos: Photo[]; photo_count: number; promoted: boolean;
  published_at: string | null; created_at: string; updated_at: string; favorite: boolean; views_count: number; seller?: Seller;
  reason?: { text: string; kind: string };
  // detail
  description?: string; bathroom?: string | null; furniture?: boolean; pets_allowed?: boolean; negotiable?: boolean; has_phone?: boolean;
  moderation_note?: string | null; expires_at?: string | null; promoted_until?: string | null; user_id?: number; contact_phone?: string | null;
  stats?: { views: number; favorites: number; contacts: number };
}
export interface User {
  id: number; email: string; name: string; phone: string | null; account_type: 'individual' | 'agent' | 'company';
  company_name: string | null; unp: string | null; verified: boolean; avatar: string | null; role: 'user' | 'admin'; created_at: string;
}
export interface City { name: string; region: string; lat: number; lng: number; districts: string[]; count: number }
export interface Meta { cities: City[]; regions: string[]; enums: Record<string, Record<string, string>>; rates: Record<string, number> }
export interface SearchResult { total: number; page: number; pages: number; items: Listing[] }
