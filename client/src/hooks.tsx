import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Meta, type User } from './api';

// ── Пользователь ──
interface AuthCtx { user: User | null; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void>; setUser: (u: User | null) => void }
const Auth = createContext<AuthCtx>(null!);
export const useAuth = () => useContext(Auth);
export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['me'], queryFn: () => api.get<{ user: User | null }>('/api/auth/me'), staleTime: 60_000 });
  const value = useMemo<AuthCtx>(() => ({
    user: q.data?.user ?? null, loading: q.isLoading,
    refresh: async () => { await qc.invalidateQueries(); },
    logout: async () => { await api.post('/api/auth/logout'); qc.setQueryData(['me'], { user: null }); await qc.invalidateQueries(); },
    setUser: (u) => { qc.setQueryData(['me'], { user: u }); qc.invalidateQueries({ predicate: (x) => x.queryKey[0] !== 'me' }); },
  }), [q.data, q.isLoading, qc]);
  return <Auth.Provider value={value}>{children}</Auth.Provider>;
}

export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: () => api.get<Meta>('/api/meta'), staleTime: 5 * 60_000 }).data;

// ── Уведомления ──
interface Toast { id: number; text: string; kind: 'ok' | 'err' }
const ToastCtx = createContext<(text: string, kind?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, text, kind }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}</div>
    </ToastCtx.Provider>
  );
}

// ── Сравнение (до 4 объявлений, хранится локально) ──
const CMP_KEY = 'kv_compare';
const readIds = (): number[] => { try { return JSON.parse(localStorage.getItem(CMP_KEY) || '[]'); } catch { return []; } };
export function useCompare() {
  const [ids, setIds] = useState<number[]>(readIds);
  useEffect(() => {
    const on = () => setIds(readIds());
    window.addEventListener('kv-compare', on); window.addEventListener('storage', on);
    return () => { window.removeEventListener('kv-compare', on); window.removeEventListener('storage', on); };
  }, []);
  const toast = useToast();
  const toggle = useCallback((id: number) => {
    const cur = readIds();
    let next: number[];
    if (cur.includes(id)) next = cur.filter((x) => x !== id);
    else { if (cur.length >= 4) { toast('В сравнении может быть не более 4 объявлений', 'err'); return; } next = [...cur, id]; }
    try { localStorage.setItem(CMP_KEY, JSON.stringify(next)); } catch { /* приватный режим */ }
    setIds(next); window.dispatchEvent(new Event('kv-compare'));
  }, [toast]);
  const clear = useCallback(() => { try { localStorage.removeItem(CMP_KEY); } catch {} setIds([]); window.dispatchEvent(new Event('kv-compare')); }, []);
  return { ids, toggle, clear };
}

// ── Последний поиск (подсказка для рекомендаций у новых посетителей) ──
export const saveHint = (h: Record<string, string | undefined>) => { try { localStorage.setItem('kv_hint', JSON.stringify(h)); } catch {} };
export const readHint = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem('kv_hint') || '{}'); } catch { return {}; } };

export function useDocTitle(t?: string) {
  useEffect(() => { document.title = t ? `${t} — Квадрат` : 'Квадрат — недвижимость Беларуси'; }, [t]);
}
