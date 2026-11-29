import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs, type SearchResult } from '../api';
import { FILTER_KEYS, FilterPanel, type Patch } from '../components/FilterPanel';
import { CardSkeletons, ListingCard } from '../components/ListingCard';
import { ListingsMap } from '../components/MapView';
import { Empty, Icon, Pager } from '../components/ui';
import { plural, label } from '../format';
import { saveHint, useAuth, useDocTitle, useMeta, useToast } from '../hooks';

const SORTS: [string, string][] = [['relevance', 'По релевантности'], ['new', 'Сначала новые'], ['price_asc', 'Сначала дешёвые'], ['price_desc', 'Сначала дорогие'], ['price_m2_asc', 'Дешевле за м²'], ['area_desc', 'По площади']];

export default function Search() {
  const [sp, setSp] = useSearchParams();
  const meta = useMeta(); const { user } = useAuth(); const toast = useToast(); const qc = useQueryClient();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [bbox, setBbox] = useState<string | null>(null);
  const view = sp.get('view') === 'map' ? 'map' : 'list';
  useDocTitle('Поиск недвижимости');
  useEffect(() => { if (view !== 'map') setBbox(null); }, [view]);

  const p = useMemo(() => { const n = new URLSearchParams(sp); if (!n.get('deal')) n.set('deal', 'sale'); return n; }, [sp]);
  const set = useCallback((patch: Patch) => {
    const n = new URLSearchParams(sp);
    if (!n.get('deal')) n.set('deal', 'sale');
    for (const [k, v] of Object.entries(patch)) { if (v == null || v === '') n.delete(k); else n.set(k, v); }
    if (!('page' in patch)) n.delete('page');
    setSp(n, { replace: true });
  }, [sp, setSp]);
  const reset = () => setSp(new URLSearchParams({ deal: p.get('deal') || 'sale', ...(view === 'map' ? { view: 'map' } : {}) }), { replace: true });

  const params = useMemo(() => {
    const o: Record<string, string> = {};
    for (const k of [...FILTER_KEYS, 'sort', 'page']) if (p.get(k)) o[k] = p.get(k)!;
    if (view === 'map') { o.limit = '100'; o.sort = o.sort || 'relevance'; if (bbox) o.bbox = bbox; } else o.limit = '20';
    return o;
  }, [p, view, bbox]);

  const q = useQuery({ queryKey: ['listings', params], queryFn: () => api.get<SearchResult>(`/api/listings?${qs(params)}`), placeholderData: (x) => x });
  useEffect(() => { saveHint({ deal: p.get('deal') || undefined, type: p.get('type') || undefined, city: p.get('city') || undefined, rooms: p.get('rooms')?.split(',')[0] }); }, [p]);

  const save = useMutation({
    mutationFn: (name: string) => api.post('/api/me/searches', { name, query: Object.fromEntries([...p.entries()].filter(([k]) => FILTER_KEYS.includes(k) || k === 'sort')) }),
    onSuccess: () => { toast('Поиск сохранён в личном кабинете'); qc.invalidateQueries({ queryKey: ['searches'] }); },
    onError: (e: Error) => toast(e.message, 'err'),
  });
  const onSave = () => {
    if (!user) return toast('Войдите, чтобы сохранять поиски', 'err');
    const name = [label(meta, 'property_type', p.get('type')) || 'Недвижимость', p.get('city')].filter(Boolean).join(', ');
    save.mutate(name);
  };

  // «чипы» активных фильтров
  const chips: [string, string][] = [];
  const D = meta?.enums;
  for (const k of FILTER_KEYS) {
    const v = p.get(k); if (!v || k === 'deal') continue;
    let t = v;
    if (k === 'type') t = D?.property_type[v] ?? v; else if (k === 'city' || k === 'district') t = k === 'district' ? `${v} р-н` : v; else if (k === 'rooms') t = `${v.replace('5', '5+')} комн.`;
    else if (k === 'price_min') t = `от $${v}`; else if (k === 'price_max') t = `до $${v}`;
    else if (k === 'area_min') t = `от ${v} м²`; else if (k === 'area_max') t = `до ${v} м²`;
    else if (['wall', 'repair'].includes(k)) t = v.split(',').map((x) => D?.[k === 'wall' ? 'wall_material' : 'repair']?.[x] ?? x).join(', ');
    else if (k === 'market') t = v.split(',').map((x) => D?.market[x]).join(', ');
    else if (v === '1') t = ({ balcony: 'Балкон', elevator: 'Лифт', parking: 'Парковка', furniture: 'С мебелью', pets_allowed: 'С животными', not_first: 'Не первый этаж', not_last: 'Не последний этаж', with_photo: 'С фото', owner: 'От собственников' } as Record<string, string>)[k] ?? k;
    else if (k === 'q') t = `«${v}»`; else t = `${k.replace(/_/g, ' ')}: ${v}`;
    chips.push([k, t]);
  }
  const data = q.data;
  const title = ({ sale: 'Продажа', rent: 'Аренда', daily: 'Посуточная аренда' } as Record<string, string>)[p.get('deal')!] + (p.get('city') ? ` — ${p.get('city')}` : ' недвижимости в Беларуси');

  return (
    <div className="wrap">
      <div className={`catalog`} style={view === 'map' ? { gridTemplateColumns: '300px 1fr' } : undefined}>
        <FilterPanel p={p} set={set} reset={reset} total={data?.total} open={filtersOpen} onClose={filtersOpen ? () => setFiltersOpen(false) : undefined} />
        <section aria-live="polite">
          <h1 style={{ fontSize: '1.5rem', marginBottom: 4 }}>{title}</h1>
          <div className="toolbar">
            <span className="muted">{data ? <>{data.total.toLocaleString('ru-RU')} {plural(data.total, 'объявление', 'объявления', 'объявлений')}</> : 'Загрузка…'}</span>
            <div className="row wrap-r">
              <button className="btn sm show-sm" onClick={() => setFiltersOpen(true)}><Icon name="filter" size={16} />Фильтры</button>
              <select className="input" style={{ width: 'auto', minHeight: 36 }} value={p.get('sort') || 'relevance'} onChange={(e) => set({ sort: e.target.value })} aria-label="Сортировка">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <div className="seg" role="group" aria-label="Вид">
                <button aria-pressed={view === 'list'} onClick={() => set({ view: null, page: null })}><Icon name="list" size={16} /> Список</button>
                <button aria-pressed={view === 'map'} onClick={() => set({ view: 'map' })}><Icon name="map" size={16} /> Карта</button>
              </div>
              <button className="btn sm" onClick={onSave}>Сохранить поиск</button>
            </div>
          </div>
          {chips.length > 0 && <div className="chips">{chips.map(([k, t]) => <span className="chip" key={k}>{t}<button aria-label={`Убрать: ${t}`} onClick={() => set({ [k]: null })}>×</button></span>)}</div>}

          {q.isLoading ? <CardSkeletons n={6} /> : !data?.items.length ? (
            <Empty title="Ничего не найдено"><p>Попробуйте расширить бюджет или убрать часть фильтров.</p><button className="btn primary" onClick={reset}>Сбросить фильтры</button></Empty>
          ) : view === 'map' ? (
            <div className="map-split">
              <div className="list map-list">
                {data.items.map((l) => <ListingCard key={l.id} l={l} layout="grid" onHover={setHover} selected={hover === l.id} />)}
              </div>
              <div className="map-box"><ListingsMap items={data.items} hoverId={hover} onSelect={(id) => { setHover(id); document.querySelector(`[href="/listing/${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }} onBounds={(b) => setBbox((old) => (old === b ? old : b))} fit={!bbox} /></div>
            </div>
          ) : (
            <>
              <div className="list">{data.items.map((l) => <ListingCard key={l.id} l={l} layout="row" />)}</div>
              <Pager page={data.page} pages={data.pages} onChange={(pg) => { set({ page: String(pg) }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
