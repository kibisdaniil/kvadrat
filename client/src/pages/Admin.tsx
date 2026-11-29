import { useState } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Empty, Field, Spinner } from '../components/ui';
import { dateRu, label, priceText, roomsTitle } from '../format';
import { useDocTitle, useMeta, useToast } from '../hooks';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const useInvalidate = () => { const qc = useQueryClient(); return () => qc.invalidateQueries({ queryKey: ['admin'] }); };

function Stats() {
  const q = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api.get<Row>('/api/admin/stats') });
  if (!q.data) return <Spinner />;
  const s = q.data; const max = Math.max(1, ...s.daily.map((d: Row) => d.views));
  return (<>
    <div className="stat-grid">
      {[['Пользователей', s.users], ['Активных объявлений', s.listings_active], ['На модерации', s.moderation], ['Открытых жалоб', s.complaints_open], ['Просмотров за 7 дней', s.views_7d], ['Выручка за 30 дней', `${s.revenue_30d} BYN`]].map(([l, v]) => <div className="stat" key={l as string}><b>{v}</b><span>{l}</span></div>)}
    </div>
    <div className="panel"><h3>Просмотры по дням</h3><div className="chart" role="img" aria-label="График просмотров за 14 дней">{s.daily.map((d: Row) => <div key={d.d} style={{ height: `${(d.views / max) * 100}%` }} title={`${d.d}: ${d.views} просмотров, ${d.contacts} контактов`} />)}</div>
      <div className="row muted small" style={{ justifyContent: 'space-between', marginTop: 6 }}><span>{s.daily[0]?.d}</span><span>{s.daily.at(-1)?.d}</span></div></div>
  </>);
}

function Users() {
  const [s, setS] = useState(''); const toast = useToast(); const inv = useInvalidate();
  const q = useQuery({ queryKey: ['admin', 'users', s], queryFn: () => api.get<{ items: Row[] }>(`/api/admin/users?q=${encodeURIComponent(s)}`) });
  const act = useMutation({ mutationFn: (f: () => Promise<unknown>) => f(), onSuccess: () => { inv(); toast('Готово'); }, onError: (e: Error) => toast(e.message, 'err') });
  const block = (u: Row) => { const days = prompt('На сколько дней заблокировать? (0 — навсегда)', '0'); if (days == null) return; const reason = prompt('Причина') || undefined; act.mutate(() => api.post(`/api/admin/users/${u.id}/block`, { days: Number(days) || 0, reason })); };
  return (<>
    <input className="input" style={{ maxWidth: 420, marginBottom: 14 }} placeholder="Поиск по e-mail, телефону, имени или ID" value={s} onChange={(e) => setS(e.target.value)} aria-label="Поиск пользователей" />
    <div className="table-wrap"><table className="t"><thead><tr><th>ID</th><th>Пользователь</th><th>Тип</th><th>Объявл.</th><th>Статус</th><th /></tr></thead><tbody>
      {q.data?.items.map((u) => <tr key={u.id}><td>{u.id}</td><td><b>{u.name}</b><div className="muted small">{u.email} {u.phone}</div></td>
        <td>{u.account_type}{u.unp && <div className="muted small">УНП {u.unp}</div>}{u.account_type !== 'individual' && <span className={`badge ${u.verified ? 'green' : 'amber'}`}>{u.verified ? 'проверен' : 'не проверен'}</span>}</td>
        <td>{u.listings}</td><td>{u.status === 'blocked' ? <span className="badge red" title={u.block_reason}>заблокирован{u.blocked_until ? ` до ${dateRu(u.blocked_until)}` : ''}</span> : <span className="badge green">активен</span>}{u.role === 'admin' && <span className="badge blue">admin</span>}</td>
        <td className="right"><div className="row gap-s" style={{ justifyContent: 'flex-end' }}>
          {u.account_type !== 'individual' && <button className="btn sm" onClick={() => act.mutate(() => api.post(`/api/admin/users/${u.id}/verify`, { verified: !u.verified }))}>{u.verified ? 'Снять проверку' : 'Проверить'}</button>}
          {u.role !== 'admin' && (u.status === 'blocked' ? <button className="btn sm" onClick={() => act.mutate(() => api.post(`/api/admin/users/${u.id}/unblock`))}>Разблокировать</button> : <button className="btn sm danger" onClick={() => block(u)}>Заблокировать</button>)}</div></td></tr>)}
    </tbody></table></div></>);
}

function Complaints() {
  const meta = useMeta(); const toast = useToast(); const inv = useInvalidate(); const [st, setSt] = useState('open');
  const q = useQuery({ queryKey: ['admin', 'complaints', st], queryFn: () => api.get<{ items: Row[] }>(`/api/admin/complaints?status=${st}`) });
  const m = useMutation({ mutationFn: ({ id, outcome }: { id: number; outcome: string }) => api.post(`/api/admin/complaints/${id}/resolve`, { outcome }), onSuccess: () => { inv(); toast('Жалоба обработана'); }, onError: (e: Error) => toast(e.message, 'err') });
  return (<>
    <div className="seg" style={{ marginBottom: 14 }}>{[['open', 'Открытые'], ['all', 'Все']].map(([k, l]) => <button key={k} aria-pressed={st === k} onClick={() => setSt(k)}>{l}</button>)}</div>
    {!q.data?.items.length ? <Empty title="Жалоб нет" /> : <div className="list">{q.data.items.map((c) => (
      <div className="panel" key={c.id}><div className="row wrap-r"><span className="badge red">{label(meta, 'complaint_reason', c.reason)}</span><span className={`badge ${c.status === 'open' ? 'amber' : ''}`}>{c.status}</span><span className="muted small">{dateRu(c.created_at)} · от {c.reporter_email}</span></div>
        {c.listing_id && <p style={{ margin: '8px 0 0' }}><Link to={`/listing/${c.listing_id}`} style={{ fontWeight: 650 }}>{c.listing_title}</Link> <span className="muted small">({c.listing_status})</span></p>}
        {c.text && <p className="muted" style={{ margin: '4px 0 0' }}>«{c.text}»</p>}
        {c.status === 'open' && <div className="row wrap-r" style={{ marginTop: 12 }}>
          <button className="btn sm" onClick={() => m.mutate({ id: c.id, outcome: 'dismiss' })}>Отклонить</button>
          {c.listing_id && <button className="btn sm" onClick={() => m.mutate({ id: c.id, outcome: 'archive_listing' })}>Снять объявление</button>}
          <button className="btn sm danger" onClick={() => confirm('Заблокировать автора и снять все его объявления?') && m.mutate({ id: c.id, outcome: 'block_owner' })}>Заблокировать автора</button></div>}
      </div>))}</div>}
  </>);
}

function Moderation() {
  const toast = useToast(); const inv = useInvalidate();
  const q = useQuery({ queryKey: ['admin', 'mod'], queryFn: () => api.get<{ items: Row[] }>('/api/admin/moderation') });
  const st = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api.get<{ premoderation: boolean }>('/api/admin/settings') });
  const m = useMutation({ mutationFn: ({ id, action, note }: { id: number; action: string; note?: string }) => api.post(`/api/admin/listings/${id}/moderate`, { action, note }), onSuccess: () => { inv(); toast('Готово'); } });
  const pre = useMutation({ mutationFn: (v: boolean) => api.put('/api/admin/settings', { premoderation: v }), onSuccess: () => { inv(); toast('Настройка сохранена'); } });
  return (<>
    <label className="check" style={{ marginBottom: 16 }}><input type="checkbox" checked={!!st.data?.premoderation} onChange={(e) => pre.mutate(e.target.checked)} />Премодерация: новые и изменённые объявления публикуются только после проверки</label>
    {!q.data?.items.length ? <Empty title="Очередь пуста" /> : <div className="list">{q.data.items.map((l) => (
      <div className="my-item" key={l.id}>{l.photos[0] && <img src={l.photos[0].thumb} alt="" />}
        <div><Link to={`/listing/${l.id}`} style={{ fontWeight: 650 }}>{roomsTitle(l as never)}, {l.city}</Link><div className="muted small">{priceText(l as never)} · {l.seller?.name}</div><div className="muted small" style={{ maxWidth: 520 }}>{l.description?.slice(0, 160)}</div>{l.moderation_note && <div className="small" style={{ color: 'var(--red)' }}>{l.moderation_note}</div>}</div>
        <div className="acts row gap-s"><button className="btn sm primary" onClick={() => m.mutate({ id: l.id, action: 'approve' })}>Одобрить</button><button className="btn sm danger" onClick={() => { const note = prompt('Причина отказа'); if (note != null) m.mutate({ id: l.id, action: 'reject', note }); }}>Отклонить</button></div></div>))}</div>}
  </>);
}

function Tariffs() {
  const toast = useToast(); const inv = useInvalidate();
  const q = useQuery({ queryKey: ['admin', 'tariffs'], queryFn: () => api.get<{ items: Row[] }>('/api/admin/tariffs') });
  const [edit, setEdit] = useState<Row | null>(null);
  const save = useMutation({ mutationFn: (t: Row) => (t.id ? api.put(`/api/admin/tariffs/${t.id}`, t) : api.post('/api/admin/tariffs', t)), onSuccess: () => { inv(); setEdit(null); toast('Тариф сохранён'); }, onError: (e: Error) => toast(e.message, 'err') });
  const n = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setEdit({ ...edit!, [k]: e.target.type === 'number' ? Number(e.target.value) : e.target.value });
  return (<>
    <div className="row" style={{ marginBottom: 14 }}><span className="muted grow">Изменения применяются сразу, без участия разработчиков.</span><button className="btn primary" onClick={() => setEdit({ code: '', name: '', description: '', days: 7, price_byn: 10, boost: 1, active: true })}>Новый тариф</button></div>
    <div className="table-wrap"><table className="t"><thead><tr><th>Код</th><th>Название</th><th>Дней</th><th>Цена</th><th>Сила подъёма</th><th>Активен</th><th /></tr></thead><tbody>
      {q.data?.items.map((t) => <tr key={t.id}><td>{t.code}</td><td><b>{t.name}</b><div className="muted small">{t.description}</div></td><td>{t.days}</td><td>{t.price_byn} BYN</td><td>{t.boost}</td><td>{t.active ? 'да' : 'нет'}</td><td className="right"><button className="btn sm" onClick={() => setEdit({ ...t, active: !!t.active })}>Изменить</button></td></tr>)}</tbody></table></div>
    {edit && <div className="panel stack" style={{ marginTop: 16, maxWidth: 560 }}><h3>{edit.id ? 'Редактирование тарифа' : 'Новый тариф'}</h3>
      <div className="two"><Field label="Код (латиница)"><input className="input" value={edit.code} onChange={n('code')} /></Field><Field label="Название"><input className="input" value={edit.name} onChange={n('name')} /></Field></div>
      <Field label="Описание"><input className="input" value={edit.description ?? ''} onChange={n('description')} /></Field>
      <div className="three"><Field label="Дней"><input className="input" type="number" min={1} value={edit.days} onChange={n('days')} /></Field><Field label="Цена, BYN"><input className="input" type="number" min={0} step="0.5" value={edit.price_byn} onChange={n('price_byn')} /></Field><Field label="Подъём (0–3)"><input className="input" type="number" min={0} max={3} step="0.5" value={edit.boost} onChange={n('boost')} /></Field></div>
      <label className="check"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />Доступен для покупки</label>
      <div className="row"><button className="btn primary" onClick={() => save.mutate(edit)}>Сохранить</button><button className="btn" onClick={() => setEdit(null)}>Отмена</button></div></div>}
  </>);
}

const WL: Record<string, string> = { content: 'Совпадение с вкусом (контент)', cf: 'Похожие пользователи (CF)', popularity: 'Популярность', freshness: 'Свежесть', quality: 'Качество объявления', promo: 'Платное продвижение' };
const EL: Record<string, string> = { view: 'Просмотр', compare: 'Сравнение', favorite: 'В избранное', phone: 'Показ телефона', message: 'Сообщение' };
function Recommender() {
  const toast = useToast(); const inv = useInvalidate();
  const q = useQuery({ queryKey: ['admin', 'rec'], queryFn: () => api.get<{ params: Row; defaults: Row }>('/api/admin/recommender') });
  const [p, setP] = useState<Row | null>(null); const [uid, setUid] = useState('2'); const [prev, setPrev] = useState<Row[] | null>(null);
  const cur = p ?? q.data?.params;
  const save = useMutation({ mutationFn: () => api.put('/api/admin/recommender', cur), onSuccess: () => { inv(); toast('Настройки алгоритма сохранены'); }, onError: (e: Error) => toast(e.message, 'err') });
  const preview = useMutation({ mutationFn: () => api.post<{ items: Row[] }>('/api/admin/recommender/preview', { user_id: Number(uid) || null, weights: cur!.weights, limit: 8 }), onSuccess: (r) => setPrev(r.items) });
  if (!cur) return <Spinner />;
  const sl = (group: 'weights' | 'eventWeights', k: string, min: number, max: number, step: number) => (
    <div className="slider" key={k}><span>{(group === 'weights' ? WL : EL)[k]}</span><input type="range" min={min} max={max} step={step} value={cur[group][k]} onChange={(e) => setP({ ...cur, [group]: { ...cur[group], [k]: Number(e.target.value) } })} /><b>{cur[group][k]}</b></div>);
  const sum = Object.values(cur.weights as Record<string, number>).reduce((a, b) => a + b, 0);
  return (
    <div className="two" style={{ alignItems: 'start' }}>
      <div className="stack">
        <div className="panel stack"><h3>Веса компонентов</h3><p className="muted small" style={{ margin: 0 }}>Итоговая оценка объявления = сумма компонент × веса (сумма весов сейчас {sum.toFixed(2)}; нормировать не нужно).</p>
          {Object.keys(WL).map((k) => sl('weights', k, 0, 1, 0.01))}</div>
        <div className="panel stack"><h3>Вес событий</h3>{Object.keys(EL).map((k) => sl('eventWeights', k, 0, 10, 0.5))}</div>
        <div className="panel stack"><h3>Параметры</h3>
          {([['halfLifeDays', 'Полураспад интереса, дней', 1, 60, 1], ['windowDays', 'Окно истории, дней', 7, 180, 1], ['seenPenalty', 'Множитель для уже виденного', 0, 1, 0.05], ['diversity', 'Разнообразие подборки (MMR λ)', 0, 1, 0.05], ['seedItems', 'Опорных объектов для CF', 1, 50, 1]] as const).map(([k, l, a, b, s]) => (
            <div className="slider" key={k}><span>{l}</span><input type="range" min={a} max={b} step={s} value={cur[k]} onChange={(e) => setP({ ...cur, [k]: Number(e.target.value) })} /><b>{cur[k]}</b></div>))}</div>
        <div className="row"><button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>Сохранить</button><button className="btn" onClick={() => setP(q.data!.defaults)}>Значения по умолчанию</button></div>
      </div>
      <div className="panel stack"><h3>Предпросмотр</h3><p className="muted small" style={{ margin: 0 }}>Что получит пользователь с указанным ID при текущих (ещё не сохранённых) весах. Демо-пользователь — ID 2.</p>
        <div className="row"><input className="input" style={{ width: 110 }} value={uid} onChange={(e) => setUid(e.target.value.replace(/\D/g, ''))} aria-label="ID пользователя" /><button className="btn" onClick={() => preview.mutate()} disabled={preview.isPending}>Показать</button></div>
        {prev && <div className="table-wrap"><table className="t"><thead><tr><th>Объявление</th><th>Балл</th><th>Причина</th></tr></thead><tbody>{prev.map((r) => <tr key={r.id}><td><Link to={`/listing/${r.id}`}>{r.title}</Link><div className="muted small">{r.city} · ${r.price_usd}</div></td><td><b>{r.score}</b><div className="muted small">c{r.components.content} f{r.components.cf} p{r.components.pop}</div></td><td className="small">{r.reason}</td></tr>)}</tbody></table></div>}
      </div>
    </div>
  );
}

export default function Admin() {
  useDocTitle('Администрирование');
  const tabs: [string, string][] = [['', 'Обзор'], ['moderation', 'Модерация'], ['complaints', 'Жалобы'], ['users', 'Пользователи'], ['tariffs', 'Тарифы'], ['recommender', 'Рекомендации']];
  return (
    <div className="wrap"><h1 className="page-title">Панель администратора</h1>
      <nav className="tabs">{tabs.map(([to, l]) => <NavLink key={to} end={to === ''} to={to ? `/admin/${to}` : '/admin'} className={({ isActive }) => (isActive ? 'on' : '')}>{l}</NavLink>)}</nav>
      <Routes><Route index element={<Stats />} /><Route path="moderation" element={<Moderation />} /><Route path="complaints" element={<Complaints />} /><Route path="users" element={<Users />} /><Route path="tariffs" element={<Tariffs />} /><Route path="recommender" element={<Recommender />} /></Routes>
    </div>
  );
}
