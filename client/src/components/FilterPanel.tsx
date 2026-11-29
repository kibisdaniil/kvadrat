import { useEffect, useState } from 'react';
import { useMeta } from '../hooks';
import { Icon } from './ui';

type P = URLSearchParams;
export type Patch = Record<string, string | null | undefined>;
const csv = (p: P, k: string) => (p.get(k) ? p.get(k)!.split(',') : []);

function Num({ p, k, set, ph }: { p: P; k: string; set: (x: Patch) => void; ph: string }) {
  const [v, setV] = useState(p.get(k) ?? '');
  useEffect(() => setV(p.get(k) ?? ''), [p, k]);
  useEffect(() => {
    if (v === (p.get(k) ?? '')) return;
    const t = setTimeout(() => set({ [k]: v || null }), 500);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line
  return <input className="input" inputMode="decimal" placeholder={ph} value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ''))} aria-label={ph} />;
}

function Multi({ p, k, set, options }: { p: P; k: string; set: (x: Patch) => void; options: [string, string][] }) {
  const cur = csv(p, k);
  return (
    <div className="pills">
      {options.map(([v, l]) => (
        <button key={v} type="button" className="pill" aria-pressed={cur.includes(v)} onClick={() => { const n = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]; set({ [k]: n.join(',') || null }); }}>{l}</button>
      ))}
    </div>
  );
}

export function FilterPanel({ p, set, reset, onClose, total, open }: { p: P; set: (x: Patch) => void; reset: () => void; onClose?: () => void; total?: number; open?: boolean }) {
  const meta = useMeta();
  const type = p.get('type') || '';
  const city = p.get('city') || '';
  const cityInfo = meta?.cities.find((c) => c.name === city);
  const residential = !type || ['flat', 'room'].includes(type);
  const houseLike = type === 'house';
  const E = meta?.enums;
  const Chk = ({ k, label }: { k: string; label: string }) => (
    <label className="check"><input type="checkbox" checked={p.get(k) === '1'} onChange={(e) => set({ [k]: e.target.checked ? '1' : null })} />{label}</label>
  );
  return (
    <aside className={`filters panel ${open ? 'open' : ''}`} aria-label="Фильтры">
      <div className="row" style={{ marginBottom: 10 }}>
        <h3 className="grow" style={{ margin: 0 }}>Фильтры</h3>
        <button className="btn ghost sm" onClick={reset}>Сбросить</button>
        {onClose && <button className="btn ghost sm" onClick={onClose} aria-label="Закрыть"><Icon name="x" /></button>}
      </div>
      <div className="fgroup"><span className="label">Сделка</span>
        <div className="seg" role="group">{(['sale', 'rent', 'daily'] as const).map((d) => <button key={d} aria-pressed={(p.get('deal') || 'sale') === d} onClick={() => set({ deal: d })}>{{ sale: 'Купить', rent: 'Снять', daily: 'Посуточно' }[d]}</button>)}</div>
      </div>
      <div className="fgroup"><span className="label">Тип недвижимости</span>
        <select className="input" value={type} onChange={(e) => set({ type: e.target.value || null, rooms: null })} aria-label="Тип недвижимости">
          <option value="">Любой</option>{E && Object.entries(E.property_type).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="fgroup"><span className="label">Где</span>
        <div className="stack" style={{ display: 'grid', gap: 8 }}>
          <select className="input" value={city} onChange={(e) => set({ city: e.target.value || null, district: null })} aria-label="Город">
            <option value="">Вся Беларусь</option>{meta?.cities.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
          {!!cityInfo?.districts.length && (
            <select className="input" value={p.get('district') || ''} onChange={(e) => set({ district: e.target.value || null })} aria-label="Район">
              <option value="">Все районы</option>{cityInfo.districts.map((d) => <option key={d}>{d}</option>)}
            </select>
          )}
        </div>
      </div>
      {residential && (
        <div className="fgroup"><span className="label">Комнат</span>
          <Multi p={p} k="rooms" set={set} options={[['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5+']]} />
        </div>
      )}
      <div className="fgroup"><span className="label">Цена, $ (эквивалент)</span><div className="range"><Num p={p} k="price_min" set={set} ph="от" /><Num p={p} k="price_max" set={set} ph="до" /></div></div>
      {<div className="fgroup"><span className="label">Площадь общая, м²</span><div className="range"><Num p={p} k="area_min" set={set} ph="от" /><Num p={p} k="area_max" set={set} ph="до" /></div></div>}
      {houseLike && <div className="fgroup"><span className="label">Участок, соток</span><div className="range"><Num p={p} k="land_min" set={set} ph="от" /><Num p={p} k="land_max" set={set} ph="до" /></div></div>}
      {residential && (
        <>
          <div className="fgroup"><span className="label">Этаж</span><div className="range"><Num p={p} k="floor_min" set={set} ph="от" /><Num p={p} k="floor_max" set={set} ph="до" /></div>
            <div style={{ display: 'grid', gap: 6, marginTop: 8 }}><Chk k="not_first" label="Не первый" /><Chk k="not_last" label="Не последний" /></div></div>
          <div className="fgroup"><span className="label">Этажей в доме</span><div className="range"><Num p={p} k="floors_min" set={set} ph="от" /><Num p={p} k="floors_max" set={set} ph="до" /></div></div>
          <div className="fgroup"><span className="label">Год постройки</span><div className="range"><Num p={p} k="year_min" set={set} ph="от" /><Num p={p} k="year_max" set={set} ph="до" /></div></div>
        </>
      )}
      {type !== 'garage' && E && (
        <>
          <div className="fgroup"><span className="label">Материал стен</span><Multi p={p} k="wall" set={set} options={Object.entries(E.wall_material).slice(0, 5)} /></div>
          <div className="fgroup"><span className="label">Ремонт</span><Multi p={p} k="repair" set={set} options={Object.entries(E.repair)} /></div>
        </>
      )}
      {(!type || type === 'flat') && <div className="fgroup"><span className="label">Рынок</span><Multi p={p} k="market" set={set} options={[['secondary', 'Вторичка'], ['new', 'Новостройки']]} /></div>}
      <div className="fgroup"><span className="label">Дополнительно</span>
        <div style={{ display: 'grid', gap: 7 }}>
          {residential && <><Chk k="balcony" label="Балкон / лоджия" /><Chk k="elevator" label="Лифт" /></>}
          <Chk k="parking" label="Парковка" />
          {p.get('deal') && p.get('deal') !== 'sale' && <><Chk k="furniture" label="С мебелью" /><Chk k="pets_allowed" label="Можно с животными" /></>}
          <Chk k="with_photo" label="Только с фото" /><Chk k="owner" label="Только от собственников" />
        </div>
      </div>
      {onClose && <button className="btn primary block lg" onClick={onClose}>Показать{total != null ? ` ${total}` : ''}</button>}
    </aside>
  );
}

export const FILTER_KEYS = ['deal', 'type', 'city', 'district', 'rooms', 'price_min', 'price_max', 'area_min', 'area_max', 'land_min', 'land_max', 'floor_min', 'floor_max', 'floors_min', 'floors_max', 'year_min', 'year_max', 'wall', 'repair', 'market', 'balcony', 'elevator', 'parking', 'furniture', 'pets_allowed', 'not_first', 'not_last', 'with_photo', 'owner', 'q'];
