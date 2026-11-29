import { useState } from 'react';
import { Link, NavLink, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Listing, type User } from '../api';
import { CardSkeletons, ListingCard } from '../components/ListingCard';
import { Empty, Field, Icon, Modal, Spinner } from '../components/ui';
import { ago, dateRu, priceText, roomsTitle, address, label } from '../format';
import { useAuth, useDocTitle, useMeta, useToast } from '../hooks';

const STATUS: Record<string, [string, string]> = { draft: ['Черновик', ''], moderation: ['На модерации', 'amber'], active: ['Активно', 'green'], sold: ['Продано / сдано', 'blue'], archived: ['Снято', ''], rejected: ['Отклонено', 'red'] };

function PromoteModal({ l, onClose }: { l: Listing; onClose: () => void }) {
  const nav = useNavigate(); const toast = useToast();
  const t = useQuery({ queryKey: ['tariffs'], queryFn: () => api.get<{ items: { id: number; name: string; description: string; days: number; price_byn: number; boost: number }[] }>('/api/payments/tariffs') });
  const [sel, setSel] = useState<number | null>(null);
  const m = useMutation({
    mutationFn: () => api.post<{ checkout_url: string }>('/api/payments', { listing_id: l.id, tariff_id: sel }),
    onSuccess: (r) => nav(r.checkout_url), onError: (e: Error) => toast(e.message, 'err'),
  });
  return (
    <Modal title="Продвижение объявления" onClose={onClose}>
      <p className="muted">{roomsTitle(l)}, {l.city}. Продвигаемое объявление выше в списке и чаще попадает в рекомендации (с пометкой «Реклама»).</p>
      {t.isLoading ? <Spinner /> : <div className="tariffs">{t.data?.items.map((x) => (
        <button key={x.id} className="tariff" aria-pressed={sel === x.id} onClick={() => setSel(x.id)}>
          <span><b>{x.name}</b> · {x.days} дн.<br /><span className="muted small">{x.description}</span></span><b>{x.price_byn} BYN</b>
        </button>))}</div>}
      <button className="btn primary lg block" style={{ marginTop: 16 }} disabled={!sel || m.isPending} onClick={() => m.mutate()}>Перейти к оплате</button>
    </Modal>
  );
}

function MyListings() {
  const qc = useQueryClient(); const toast = useToast(); const [sp, setSp] = useSearchParams(); const meta = useMeta();
  const q = useQuery({ queryKey: ['mine'], queryFn: () => api.get<{ items: Listing[] }>('/api/me/listings') });
  const [promo, setPromo] = useState<number | null>(sp.get('promote') ? Number(sp.get('promote')) : null);
  const act = useMutation({
    mutationFn: ({ id, action }: { id: number; action: string }) => action === 'delete' ? api.del(`/api/listings/${id}`) : action === 'submit' ? api.post(`/api/listings/${id}/submit`) : action === 'renew' ? api.post(`/api/listings/${id}/renew`) : api.post(`/api/listings/${id}/status`, { status: action }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['mine'] }); qc.invalidateQueries({ queryKey: ['listings'] }); toast('Готово'); }, onError: (e: Error) => toast(e.message, 'err'),
  });
  if (q.isLoading) return <Spinner />;
  const items = q.data?.items ?? [];
  const promoL = items.find((x) => x.id === promo);
  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}><span className="muted grow">{items.length} шт.</span><Link to="/new" className="btn primary"><Icon name="plus" size={16} />Подать объявление</Link></div>
      {!items.length ? <Empty title="У вас пока нет объявлений"><p>Опубликуйте первое — это займёт несколько минут.</p><Link to="/new" className="btn primary">Подать объявление</Link></Empty> : (
        <div className="list">{items.map((l) => {
          const [sl, sc] = STATUS[l.status] ?? [l.status, ''];
          return (
            <div className="my-item" key={l.id}>
              {l.photos[0] ? <img src={l.photos[0].thumb} alt="" /> : <div className="skeleton" style={{ width: 150, aspectRatio: '4/3' }} />}
              <div>
                <div className="row wrap-r gap-s"><span className={`badge ${sc}`}>{sl}</span>{l.promoted && <span className="badge amber">Продвигается до {dateRu(l.promoted_until)}</span>}</div>
                <Link to={`/listing/${l.id}`} style={{ fontWeight: 650, display: 'block', marginTop: 4 }}>{roomsTitle(l)}{l.area_total ? `, ${l.area_total} м²` : ''}</Link>
                <div className="muted small">{address(l, false)} · <b style={{ color: 'var(--ink)' }}>{priceText(l)}</b></div>
                {l.moderation_note && <div className="small" style={{ color: 'var(--red)' }}>{l.moderation_note}</div>}
                {l.status === 'active' && l.stats && <div className="stats-row"><span><Icon name="eye" size={14} /> {l.stats.views}</span><span><Icon name="heart" size={14} /> {l.stats.favorites}</span><span><Icon name="phone" size={14} /> {l.stats.contacts}</span>{l.expires_at && <span>до {dateRu(l.expires_at)}</span>}</div>}
              </div>
              <div className="acts row wrap-r gap-s" style={{ justifyContent: 'flex-end' }}>
                <Link className="btn sm" to={`/edit/${l.id}`}><Icon name="edit" size={14} />Изменить</Link>
                {l.status === 'active' && <><button className="btn sm primary" onClick={() => setPromo(l.id)}><Icon name="up" size={14} />Продвинуть</button>
                  <button className="btn sm" onClick={() => act.mutate({ id: l.id, action: 'renew' })}>Продлить</button>
                  <button className="btn sm" onClick={() => act.mutate({ id: l.id, action: 'sold' })}>{l.deal_type === 'sale' ? 'Продано' : 'Сдано'}</button>
                  <button className="btn sm" onClick={() => act.mutate({ id: l.id, action: 'archived' })}>Снять</button></>}
                {['draft', 'rejected'].includes(l.status) && <button className="btn sm primary" onClick={() => act.mutate({ id: l.id, action: 'submit' })}>Опубликовать</button>}
                {['archived', 'sold'].includes(l.status) && <button className="btn sm primary" onClick={() => act.mutate({ id: l.id, action: 'active' })}>Вернуть</button>}
                {l.status !== 'active' && <button className="btn sm danger" onClick={() => confirm('Удалить объявление безвозвратно?') && act.mutate({ id: l.id, action: 'delete' })} aria-label="Удалить"><Icon name="trash" size={14} /></button>}
              </div>
            </div>);
        })}</div>
      )}
      {promoL && <PromoteModal l={promoL} onClose={() => { setPromo(null); sp.delete('promote'); setSp(sp, { replace: true }); }} />}
      <span className="sr">{meta ? '' : ''}</span>
    </>
  );
}

function Favorites() {
  const q = useQuery({ queryKey: ['favorites'], queryFn: () => api.get<{ items: Listing[] }>('/api/me/favorites') });
  if (q.isLoading) return <CardSkeletons n={4} />;
  if (!q.data?.items.length) return <Empty title="В избранном пусто"><p>Нажмите на сердечко у объявления, чтобы вернуться к нему позже (до 100 штук).</p><Link className="btn primary" to="/search">Искать</Link></Empty>;
  return <div className="grid">{q.data.items.map((l) => <ListingCard key={l.id} l={l} />)}</div>;
}

function History() {
  const qc = useQueryClient(); const toast = useToast();
  const q = useQuery({ queryKey: ['history'], queryFn: () => api.get<{ items: (Listing & { viewed_at: string })[] }>('/api/me/history') });
  const clear = useMutation({ mutationFn: () => api.del('/api/me/history'), onSuccess: () => { qc.invalidateQueries(); toast('История очищена — рекомендации начнутся заново'); } });
  if (q.isLoading) return <CardSkeletons n={4} />;
  if (!q.data?.items.length) return <Empty title="История пуста"><p>Здесь появятся объявления, которые вы открывали за последние 90 дней.</p></Empty>;
  return (<>
    <div className="row" style={{ marginBottom: 14 }}><span className="muted grow">Хранится 90 дней. Рекомендации строятся по этой истории.</span><button className="btn sm danger" onClick={() => confirm('Очистить всю историю просмотров?') && clear.mutate()}>Очистить</button></div>
    <div className="grid">{q.data.items.map((l) => <div key={l.id}><ListingCard l={l} /><div className="muted small" style={{ padding: '4px 4px 0' }}>Просмотрено {ago(l.viewed_at)}</div></div>)}</div>
  </>);
}

function Searches() {
  const qc = useQueryClient(); const meta = useMeta();
  const q = useQuery({ queryKey: ['searches'], queryFn: () => api.get<{ items: { id: number; name: string; query: Record<string, string>; created_at: string }[] }>('/api/me/searches') });
  const del = useMutation({ mutationFn: (id: number) => api.del(`/api/me/searches/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['searches'] }) });
  if (q.isLoading) return <Spinner />;
  if (!q.data?.items.length) return <Empty title="Нет сохранённых поисков"><p>Настройте фильтры в каталоге и нажмите «Сохранить поиск».</p></Empty>;
  return <div className="list">{q.data.items.map((s) => (
    <div className="panel row" key={s.id}><div className="grow"><Link to={`/search?${new URLSearchParams(s.query).toString()}`} style={{ fontWeight: 650 }}>{s.name}</Link>
      <div className="muted small">{label(meta, 'property_type', s.query.type)} · {({ sale: 'продажа', rent: 'аренда', daily: 'посуточно' } as Record<string, string>)[s.query.deal]} · {dateRu(s.created_at)}</div></div>
      <Link className="btn sm" to={`/search?${new URLSearchParams(s.query).toString()}`}>Открыть</Link><button className="btn sm danger" onClick={() => del.mutate(s.id)}>Удалить</button></div>))}</div>;
}

function Payments() {
  const q = useQuery({ queryKey: ['payments'], queryFn: () => api.get<{ items: { id: number; tariff_name: string; listing_title: string; amount_byn: number; status: string; created_at: string }[] }>('/api/me/payments') });
  if (q.isLoading) return <Spinner />;
  if (!q.data?.items.length) return <Empty title="Платежей пока нет" />;
  return <div className="table-wrap"><table className="t"><thead><tr><th>Дата</th><th>Услуга</th><th>Объявление</th><th>Сумма</th><th>Статус</th></tr></thead><tbody>
    {q.data.items.map((p) => <tr key={p.id}><td>{dateRu(p.created_at)}</td><td>{p.tariff_name}</td><td>{p.listing_title}</td><td>{p.amount_byn} BYN</td><td><span className={`badge ${p.status === 'paid' ? 'green' : p.status === 'failed' ? 'red' : 'amber'}`}>{{ paid: 'Оплачено', failed: 'Ошибка', pending: 'Ожидает' }[p.status]}</span></td></tr>)}</tbody></table></div>;
}

function Profile() {
  const { user, setUser } = useAuth(); const toast = useToast(); const meta = useMeta();
  const [v, setV] = useState({ name: user!.name, phone: user!.phone ?? '', email: user!.email, company_name: user!.company_name ?? '', unp: user!.unp ?? '', current_password: '' });
  const [avatar, setAvatar] = useState<File | null>(null); const [err, setErr] = useState<Record<string, string>>({});
  const [pw, setPw] = useState({ current_password: '', new_password: '' });
  const save = useMutation({
    mutationFn: () => { const fd = new FormData(); for (const [k, val] of Object.entries(v)) if (val !== '' || k === 'phone') fd.append(k, val); if (avatar) fd.append('avatar', avatar); return api.patch<{ user: User }>('/api/auth/me', fd); },
    onSuccess: (r) => { setUser(r.user); setErr({}); toast('Профиль сохранён'); },
    onError: (e: Error & { fields?: Record<string, string> }) => { setErr(e.fields || {}); toast(e.message, 'err'); },
  });
  const chPw = useMutation({ mutationFn: () => api.post('/api/auth/password', pw), onSuccess: () => { toast('Пароль изменён'); setPw({ current_password: '', new_password: '' }); }, onError: (e: Error) => toast(e.message, 'err') });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  const org = user!.account_type !== 'individual';
  return (
    <div className="two" style={{ alignItems: 'start' }}>
      <div className="panel stack">
        <h3>Личные данные</h3>
        <div className="row">{user!.avatar ? <img className="avatar" style={{ width: 64, height: 64 }} src={user!.avatar} alt="" /> : <span className="avatar" style={{ width: 64, height: 64, fontSize: '1.4rem' }}>{user!.name[0]}</span>}
          <label className="btn sm">Сменить аватар<input type="file" accept="image/*" hidden onChange={(e) => setAvatar(e.target.files?.[0] ?? null)} /></label>{avatar && <span className="small muted">{avatar.name}</span>}</div>
        <Field label="Имя" error={err.name}><input className="input" value={v.name} onChange={set('name')} /></Field>
        <Field label="Телефон" error={err.phone}><input className="input" value={v.phone} onChange={set('phone')} placeholder="+375 29 123-45-67" /></Field>
        <Field label="E-mail" error={err.email}><input className="input" type="email" value={v.email} onChange={set('email')} /></Field>
        {v.email !== user!.email && <Field label="Текущий пароль (для смены e-mail)"><input className="input" type="password" value={v.current_password} onChange={set('current_password')} /></Field>}
        {org && <><Field label="Организация"><input className="input" value={v.company_name} onChange={set('company_name')} /></Field>
          <Field label="УНП" error={err.unp} hint="При изменении УНП значок «Проверен» снимается до повторной проверки."><input className="input" value={v.unp} onChange={set('unp')} maxLength={9} /></Field></>}
        <div className="muted small">Тип аккаунта: {label(meta, 'account_type', user!.account_type)}{org && (user!.verified ? ' · проверен ✓' : ' · ожидает проверки администратором')}</div>
        <button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>Сохранить</button>
      </div>
      <div className="panel stack"><h3>Смена пароля</h3>
        <Field label="Текущий пароль"><input className="input" type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} autoComplete="current-password" /></Field>
        <Field label="Новый пароль" hint="Не короче 8 символов"><input className="input" type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} autoComplete="new-password" /></Field>
        <button className="btn" disabled={chPw.isPending || pw.new_password.length < 8} onClick={() => chPw.mutate()}>Изменить пароль</button></div>
    </div>
  );
}

export default function Cabinet() {
  useDocTitle('Личный кабинет');
  const tabs: [string, string][] = [['', 'Мои объявления'], ['favorites', 'Избранное'], ['history', 'История просмотров'], ['searches', 'Сохранённые поиски'], ['payments', 'Платежи'], ['profile', 'Профиль']];
  return (
    <div className="wrap">
      <h1 className="page-title">Личный кабинет</h1>
      <nav className="tabs" aria-label="Разделы кабинета">{tabs.map(([to, l]) => <NavLink key={to} end={to === ''} to={to ? `/cabinet/${to}` : '/cabinet'} className={({ isActive }) => (isActive ? 'on' : '')}>{l}</NavLink>)}</nav>
      <Routes><Route index element={<MyListings />} /><Route path="favorites" element={<Favorites />} /><Route path="history" element={<History />} /><Route path="searches" element={<Searches />} /><Route path="payments" element={<Payments />} /><Route path="profile" element={<Profile />} /></Routes>
    </div>
  );
}
