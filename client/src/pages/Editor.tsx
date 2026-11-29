import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Listing, type Photo } from '../api';
import { PointPicker } from '../components/MapView';
import { Field, Icon, Spinner } from '../components/ui';
import { useAuth, useDocTitle, useMeta, useToast } from '../hooks';

type Form = Record<string, string | boolean>;
const EMPTY: Form = { deal_type: 'sale', property_type: 'flat', market: 'secondary', title: '', description: '', price: '', currency: 'USD', city: '', district: '', street: '', house: '', lat: '', lng: '',
  rooms: '', area_total: '', area_living: '', area_kitchen: '', land_area: '', floor: '', floors_total: '', year_built: '', wall_material: '', repair: '', bathroom: '', balcony: false, elevator: false, parking: false, furniture: false, pets_allowed: false, negotiable: false, contact_phone: '' };

function autoTitle(f: Form) {
  const t = f.property_type;
  if (t === 'flat') return f.rooms && f.area_total ? `${f.rooms}-комнатная квартира, ${f.area_total} м²` : '';
  const n: Record<string, string> = { room: 'Комната', house: 'Дом', garage: 'Гараж', commercial: 'Офис' };
  return f.area_total ? `${n[t as string]}, ${f.area_total} м²` : '';
}

function Photos({ id, photos, ensure, reload }: { id: number | null; photos: Photo[]; ensure: () => Promise<number | null>; reload: () => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(0); const [over, setOver] = useState(false); const input = useRef<HTMLInputElement>(null);
  const upload = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return toast('Выберите изображения (JPG, PNG, WebP)', 'err');
    const lid = id ?? (await ensure()); if (!lid) return;
    if (photos.length + imgs.length > 25) return toast('Не более 25 фото', 'err');
    setBusy((b) => b + imgs.length);
    // грузим по 3 файла параллельно; сжатие в WebP идёт на сервере, интерфейс не блокируется
    for (let i = 0; i < imgs.length; i += 3) {
      const fd = new FormData(); imgs.slice(i, i + 3).forEach((f) => fd.append('photos', f));
      try { await api.post(`/api/listings/${lid}/photos`, fd); } catch (e) { toast((e as Error).message, 'err'); }
      setBusy((b) => b - imgs.slice(i, i + 3).length); reload();
    }
  };
  const move = async (i: number, d: number) => {
    const ids = photos.map((p) => p.id); const j = i + d; if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]]; await api.put(`/api/listings/${id}/photos/order`, { ids }); reload();
  };
  const rm = async (pid: number) => { await api.del(`/api/listings/${id}/photos/${pid}`); reload(); };
  return (
    <div className="stack">
      <div className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}>
        <p style={{ marginBottom: 8 }}>Перетащите фото сюда (до 25 шт.)</p>
        <button type="button" className="btn" onClick={() => input.current?.click()}>Выбрать файлы</button>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <p className="small" style={{ margin: '8px 0 0' }}>Первое фото — главное. Фото сжимаются автоматически.</p>
      </div>
      {(photos.length > 0 || busy > 0) && (
        <div className="uploader">
          {photos.map((p, i) => (
            <div className="up-tile" key={p.id}><img src={p.thumb} alt={`Фото ${i + 1}`} />
              <button className="rm" onClick={() => rm(p.id)} aria-label="Удалить фото">×</button>
              {i === 0 && <span className="badge green first">Главное</span>}
              <div className="mv"><button onClick={() => move(i, -1)} aria-label="Левее" disabled={i === 0}>←</button><button onClick={() => move(i, 1)} aria-label="Правее" disabled={i === photos.length - 1}>→</button></div></div>
          ))}
          {Array.from({ length: busy }, (_, i) => <div className="up-tile" key={`b${i}`}><div className="prog"><div className="spinner" style={{ margin: 0 }} /></div></div>)}
        </div>
      )}
    </div>
  );
}

export default function Editor() {
  const { id: idParam } = useParams(); const nav = useNavigate(); const toast = useToast(); const qc = useQueryClient(); const meta = useMeta(); const { user } = useAuth();
  const [id, setId] = useState<number | null>(idParam ? Number(idParam) : null);
  const [f, setF] = useState<Form>({ ...EMPTY, contact_phone: user?.phone ?? '' });
  const [errs, setErrs] = useState<Record<string, string>>({}); const [saving, setSaving] = useState(false); const [titleTouched, setTouched] = useState(!!idParam);
  const [status, setStatus] = useState('draft'); const [geoMsg, setGeoMsg] = useState('');
  useDocTitle(idParam ? 'Редактирование объявления' : 'Новое объявление');

  const q = useQuery({ queryKey: ['edit', id], queryFn: () => api.get<{ item: Listing }>(`/api/listings/${id}`), enabled: id != null, staleTime: 0 });
  const loaded = useRef(false);
  useEffect(() => {
    const it = q.data?.item; if (!it || loaded.current) return; loaded.current = true;
    const nf: Form = { ...EMPTY };
    for (const k of Object.keys(EMPTY)) { const v = (it as unknown as Record<string, unknown>)[k]; if (v != null) nf[k] = typeof v === 'boolean' ? v : String(v); }
    setF(nf); setStatus(it.status);
  }, [q.data]);

  const set = (k: string, v: string | boolean) => setF((p) => {
    const n = { ...p, [k]: v };
    if (!titleTouched && ['rooms', 'area_total', 'property_type', 'land_area'].includes(k)) n.title = autoTitle(n);
    return n;
  });
  const t = f.property_type as string; const residential = ['flat', 'room'].includes(t); const houseLike = t === 'house';
  const city = meta?.cities.find((c) => c.name === f.city);
  const center: [number, number] = city ? [city.lat, city.lng] : [53.7, 27.9];

  const toBody = () => {
    const b: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(f)) b[k] = typeof v === 'string' ? (v === '' ? null : v) : v;
    b.title = f.title; b.description = f.description; b.price = f.price; b.city = f.city;
    return b;
  };
  const save = async (): Promise<number | null> => {
    setSaving(true); setErrs({});
    try {
      if (id) { await api.put(`/api/listings/${id}`, toBody()); qc.invalidateQueries({ queryKey: ['mine'] }); return id; }
      const r = await api.post<{ id: number }>('/api/listings', toBody()); setId(r.id); loaded.current = true;
      history.replaceState(null, '', `/edit/${r.id}`); return r.id;
    } catch (e) {
      const a = e as ApiError; setErrs(a.fields ? Object.fromEntries(Object.entries(a.fields).map(([k, v]) => [k, v.replace(/^[^:]*: ?/, '')])) : {});
      toast(a.message, 'err'); window.scrollTo({ top: 0, behavior: 'smooth' }); return null;
    } finally { setSaving(false); }
  };
  const draft = async () => { const r = await save(); if (r) toast('Черновик сохранён'); };
  const publish = async () => {
    const lid = await save(); if (!lid) return;
    try {
      const r = await api.post<{ status: string }>(`/api/listings/${lid}/submit`);
      qc.invalidateQueries(); toast(r.status === 'moderation' ? 'Отправлено на модерацию' : 'Объявление опубликовано'); nav(r.status === 'active' ? `/listing/${lid}` : '/cabinet');
    } catch (e) { toast((e as Error).message, 'err'); }
  };
  const geocode = async () => {
    const text = [f.street, f.house, f.city, 'Беларусь'].filter(Boolean).join(', ');
    setGeoMsg('Ищем адрес…');
    try {
      const r = await api.get<{ items: { lat: number; lng: number; label: string }[]; unavailable?: boolean }>(`/api/geocode?q=${encodeURIComponent(text)}`);
      if (r.items[0]) { set('lat', String(r.items[0].lat)); set('lng', String(r.items[0].lng)); setGeoMsg('Точка найдена — при необходимости поправьте кликом по карте'); }
      else setGeoMsg(r.unavailable ? 'Сервис поиска адресов недоступен — отметьте точку на карте вручную' : 'Адрес не найден — отметьте точку на карте вручную');
    } catch { setGeoMsg('Не удалось найти адрес — отметьте точку на карте вручную'); }
  };
  if (id && q.isLoading) return <Spinner />;
  const E = meta?.enums; const e = (k: string) => errs[k];
  const T = ({ k, label, ph, num, hint }: { k: string; label: string; ph?: string; num?: boolean; hint?: string }) => (
    <Field label={label} error={e(k)} hint={hint}><input className={`input ${e(k) ? 'err' : ''}`} inputMode={num ? 'decimal' : undefined} placeholder={ph} value={f[k] as string} onChange={(ev) => set(k, num ? ev.target.value.replace(/[^\d.]/g, '') : ev.target.value)} /></Field>
  );
  const C = ({ k, label }: { k: string; label: string }) => <label className="check"><input type="checkbox" checked={!!f[k]} onChange={(ev) => set(k, ev.target.checked)} />{label}</label>;
  const S = ({ k, label, opts }: { k: string; label: string; opts: Record<string, string> | undefined }) => (
    <Field label={label} error={e(k)}><select className="input" value={f[k] as string} onChange={(ev) => set(k, ev.target.value)}><option value="">Не указано</option>{opts && Object.entries(opts).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></Field>
  );

  return (
    <div className="wrap" style={{ maxWidth: 900 }}>
      <h1 className="page-title">{idParam ? 'Редактирование объявления' : 'Новое объявление'}</h1>
      {status === 'active' && <div className="panel" style={{ marginBottom: 14, background: 'var(--brand-soft)' }}>Объявление опубликовано. Изменения вступают в силу сразу после сохранения.</div>}
      <div className="stack">
        <section className="panel stack"><h3>Что вы размещаете</h3>
          <div className="seg" role="group" aria-label="Тип сделки">{(['sale', 'rent', 'daily'] as const).map((d) => <button type="button" key={d} aria-pressed={f.deal_type === d} onClick={() => { set('deal_type', d); if (d !== 'sale') set('currency', 'BYN'); else set('currency', 'USD'); }}>{{ sale: 'Продажа', rent: 'Аренда', daily: 'Посуточно' }[d]}</button>)}</div>
          <div className="two"><Field label="Тип недвижимости"><select className="input" value={t} onChange={(ev) => set('property_type', ev.target.value)}>{E && Object.entries(E.property_type).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            {t === 'flat' && f.deal_type === 'sale' && S({ k: "market", label: "Рынок", opts: E?.market })}</div>
        </section>

        <section className="panel stack"><h3>Адрес</h3>
          <div className="two"><Field label="Населённый пункт" error={e('city')}><input className={`input ${e('city') ? 'err' : ''}`} list="cities" value={f.city as string} onChange={(ev) => set('city', ev.target.value)} placeholder="Начните вводить…" /><datalist id="cities">{meta?.cities.map((c) => <option key={c.name} value={c.name} />)}</datalist></Field>
            {city?.districts.length ? S({ k: "district", label: "Район", opts: Object.fromEntries(city.districts.map((d) => [d, d])) }) : T({ k: "district", label: "Район" })}</div>
          <div className="two">{T({ k: "street", label: "Улица", ph: "ул. Советская" })}{T({ k: "house", label: "Дом" })}</div>
          <div className="row wrap-r"><button type="button" className="btn sm" onClick={geocode} disabled={!f.city}><Icon name="map" size={16} />Найти на карте</button><span className="muted small">{geoMsg}</span></div>
          <div className="map-box static" style={{ height: 280 }}><PointPicker lat={f.lat ? Number(f.lat) : null} lng={f.lng ? Number(f.lng) : null} center={center} onPick={(la, ln) => { set('lat', String(la)); set('lng', String(ln)); }} /></div>
        </section>

        <section className="panel stack"><h3>Характеристики</h3>
          <div className="three">
            {T({ k: "area_total", label: "Общая площадь, м²", num: true })}
            {residential && T({ k: "area_living", label: "Жилая, м²", num: true })}{residential && t === 'flat' && T({ k: "area_kitchen", label: "Кухня, м²", num: true })}
            {houseLike && T({ k: "land_area", label: "Участок, соток", num: true })}
            {(t === 'flat' || houseLike) && T({ k: "rooms", label: "Комнат", num: true })}
            {(residential || t === 'commercial') && T({ k: "floor", label: "Этаж", num: true })}{(residential || t === 'commercial' || houseLike) && T({ k: "floors_total", label: houseLike ? 'Этажность' : 'Этажей в доме', num: true })}
            {T({ k: "year_built", label: "Год постройки", num: true })}
          </div>
          {t !== 'garage' && <div className="three">{S({ k: "wall_material", label: "Материал стен", opts: E?.wall_material })}{S({ k: "repair", label: "Ремонт", opts: E?.repair })}{residential && S({ k: "bathroom", label: "Санузел", opts: E?.bathroom })}</div>}
          <div className="row wrap-r gap-l">{residential && <>{C({ k: "balcony", label: "Балкон / лоджия" })}{C({ k: "elevator", label: "Лифт" })}</>}{C({ k: "parking", label: "Парковка" })}
            {f.deal_type !== 'sale' && <>{C({ k: "furniture", label: "С мебелью" })}{C({ k: "pets_allowed", label: "Можно с животными" })}</>}</div>
        </section>

        <section className="panel stack"><h3>Цена и описание</h3>
          <div className="two">{T({ k: "price", label: f.deal_type === 'sale' ? 'Цена' : f.deal_type === 'rent' ? 'Цена в месяц' : 'Цена за сутки', num: true })}
            <Field label="Валюта"><select className="input" value={f.currency as string} onChange={(ev) => set('currency', ev.target.value)}><option>USD</option><option>BYN</option><option>EUR</option></select></Field></div>
          {C({ k: "negotiable", label: "Возможен торг" })}
          <Field label="Заголовок" error={e('title')}><input className={`input ${e('title') ? 'err' : ''}`} value={f.title as string} maxLength={120} onChange={(ev) => { setTouched(true); set('title', ev.target.value); }} /></Field>
          <Field label="Описание" error={e('description')} hint="Состояние, планировка, инфраструктура, условия сделки. Не указывайте телефон — для связи есть кнопки."><textarea className="input" style={{ minHeight: 160 }} maxLength={5000} value={f.description as string} onChange={(ev) => set('description', ev.target.value)} /></Field>
        </section>

        <section className="panel stack"><h3>Фотографии</h3>
          <Photos id={id} photos={q.data?.item.photos ?? []} ensure={save} reload={() => qc.invalidateQueries({ queryKey: ['edit', id] })} />
        </section>

        <section className="panel stack"><h3>Контакты</h3>
          {T({ k: "contact_phone", label: "Телефон для связи", ph: "+375 29 123-45-67", hint: "Показывается только после нажатия «Показать телефон». Если пусто — используется телефон профиля." })}
        </section>

        <div className="row wrap-r" style={{ position: 'sticky', bottom: 0, padding: '12px 0', background: 'var(--bg)' }}>
          <button className="btn primary lg" disabled={saving} onClick={publish}>{status === 'active' ? 'Сохранить изменения' : 'Опубликовать'}</button>
          {status !== 'active' && <button className="btn lg" disabled={saving} onClick={draft}>Сохранить черновик</button>}
          <button className="btn ghost lg" onClick={() => nav(-1)}>Отмена</button>
        </div>
      </div>
    </div>
  );
}
