import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Listing } from '../api';
import { ListingCard, useFavorite } from '../components/ListingCard';
import { ListingsMap } from '../components/MapView';
import { Field, Icon, Modal, Spinner } from '../components/ui';
import { address, ago, altPrice, dateRu, label, num, priceText, roomsTitle } from '../format';
import { useAuth, useCompare, useDocTitle, useMeta, useToast } from '../hooks';

function Gallery({ l }: { l: Listing }) {
  const [i, setI] = useState(0); const [full, setFull] = useState(false);
  const ph = l.photos;
  if (!ph.length) return <div className="gallery"><div className="main skeleton" /></div>;
  const go = (d: number) => setI((i + d + ph.length) % ph.length);
  return (
    <div className="gallery">
      <div className="main" onClick={() => setFull(true)}>
        <img src={ph[i].url} alt={`Фото ${i + 1} из ${ph.length}`} />
        {ph.length > 1 && <>
          <button className="nav-b prev" aria-label="Предыдущее фото" onClick={(e) => { e.stopPropagation(); go(-1); }}>‹</button>
          <button className="nav-b next" aria-label="Следующее фото" onClick={(e) => { e.stopPropagation(); go(1); }}>›</button>
        </>}
        <span className="count">{i + 1} / {ph.length}</span>
      </div>
      {ph.length > 1 && <div className="thumbs">{ph.map((p, k) => <button key={p.id} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Фото ${k + 1}`}><img src={p.thumb} alt="" loading="lazy" /></button>)}</div>}
      {full && (
        <div className="lightbox" onClick={() => setFull(false)} role="dialog" aria-label="Просмотр фото" tabIndex={-1}
          onKeyDown={(e) => { if (e.key === 'Escape') setFull(false); if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); }} ref={(n) => n?.focus()}>
          <button className="icon-btn x" aria-label="Закрыть"><Icon name="x" /></button>
          {ph.length > 1 && <button className="nav-b prev gallery-nav" style={{ position: 'absolute', left: 14, top: '50%', width: 44, height: 44, borderRadius: '50%', border: 0 }} onClick={(e) => { e.stopPropagation(); go(-1); }} aria-label="Назад">‹</button>}
          <img src={ph[i].url} alt="" onClick={(e) => e.stopPropagation()} />
          {ph.length > 1 && <button style={{ position: 'absolute', right: 14, top: '50%', width: 44, height: 44, borderRadius: '50%', border: 0 }} onClick={(e) => { e.stopPropagation(); go(1); }} aria-label="Вперёд">›</button>}
        </div>
      )}
    </div>
  );
}

function Mortgage({ price }: { price: number }) {
  const [down, setDown] = useState(30); const [years, setYears] = useState(20); const [rate, setRate] = useState(9);
  const loan = price * (1 - down / 100); const r = rate / 100 / 12; const n = years * 12;
  const pay = r ? (loan * r) / (1 - Math.pow(1 + r, -n)) : loan / n;
  return (
    <div className="panel calc">
      <h3 style={{ margin: 0 }}>Кредитный калькулятор</h3>
      <div className="three">
        <Field label={`Взнос, ${down}%`}><input type="range" min={0} max={90} step={5} value={down} onChange={(e) => setDown(+e.target.value)} style={{ accentColor: 'var(--brand)' }} /></Field>
        <Field label={`Срок, ${years} лет`}><input type="range" min={1} max={30} value={years} onChange={(e) => setYears(+e.target.value)} style={{ accentColor: 'var(--brand)' }} /></Field>
        <Field label={`Ставка, ${rate}%`}><input type="range" min={1} max={25} step={0.5} value={rate} onChange={(e) => setRate(+e.target.value)} style={{ accentColor: 'var(--brand)' }} /></Field>
      </div>
      <div><span className="muted small">Ежемесячный платёж (аннуитет, ориентировочно)</span><div className="res">≈ {num(Math.round(pay))} $</div></div>
    </div>
  );
}

export default function ListingPage() {
  const { id } = useParams(); const meta = useMeta(); const { user } = useAuth(); const nav = useNavigate(); const toast = useToast(); const qc = useQueryClient();
  const toggleFav = useFavorite(); const cmp = useCompare();
  const [phone, setPhone] = useState<string | null>(null); const [msgOpen, setMsgOpen] = useState(false); const [repOpen, setRepOpen] = useState(false);
  const q = useQuery({ queryKey: ['listing', id], queryFn: () => api.get<{ item: Listing }>(`/api/listings/${id}`) });
  const sim = useQuery({ queryKey: ['similar', id], queryFn: () => api.get<{ items: Listing[] }>(`/api/listings/${id}/similar`), enabled: !!q.data });
  const l = q.data?.item;
  useDocTitle(l ? `${roomsTitle(l)}, ${l.city}` : undefined);
  const login = () => nav('/login', { state: { from: `/listing/${id}` } });

  if (q.isLoading) return <Spinner />;
  if (q.error || !l) return <div className="wrap"><div className="empty"><h3>Объявление недоступно</h3><p>Возможно, оно снято с публикации.</p><Link className="btn primary" to="/search">Вернуться к поиску</Link></div></div>;

  const own = user?.id === l.user_id;
  const D = (g: string, k: string | null) => label(meta, g, k);
  const showPhone = async () => {
    if (!user) return login();
    try { setPhone((await api.post<{ phone: string | null }>(`/api/listings/${l.id}/phone`)).phone || 'не указан'); } catch (e) { toast((e as Error).message, 'err'); }
  };
  const rows: [string, string | null][] = [
    ['Тип', D('property_type', l.property_type)], ['Рынок', l.property_type === 'flat' ? D('market', l.market) : null],
    ['Комнат', l.rooms ? String(l.rooms) : null], ['Общая площадь', l.area_total ? `${num(l.area_total)} м²` : null], ['Жилая площадь', l.area_living ? `${num(l.area_living)} м²` : null],
    ['Площадь кухни', l.area_kitchen ? `${num(l.area_kitchen)} м²` : null], ['Участок', l.land_area ? `${num(l.land_area)} сот.` : null],
    ['Этаж', l.floor ? `${l.floor}${l.floors_total ? ` из ${l.floors_total}` : ''}` : l.floors_total ? `${l.floors_total} эт. в доме` : null],
    ['Год постройки', l.year_built ? String(l.year_built) : null], ['Материал стен', D('wall_material', l.wall_material)], ['Ремонт', D('repair', l.repair)],
    ['Санузел', D('bathroom', l.bathroom ?? null)], ['Балкон / лоджия', l.balcony ? 'Есть' : null], ['Лифт', l.elevator ? 'Есть' : null], ['Парковка', l.parking ? 'Есть' : null],
    ['Мебель', l.furniture ? 'Есть' : null], ['С животными', l.pets_allowed ? 'Можно' : null], ['Торг', l.negotiable ? 'Возможен' : null],
  ];
  return (
    <div className="wrap">
      <nav className="crumbs" aria-label="Навигация">
        <Link to="/">Главная</Link>/<Link to={`/search?deal=${l.deal_type}`}>{{ sale: 'Продажа', rent: 'Аренда', daily: 'Посуточно' }[l.deal_type]}</Link>/
        <Link to={`/search?deal=${l.deal_type}&city=${encodeURIComponent(l.city)}`}>{l.city}</Link>
      </nav>
      {l.status !== 'active' && <div className="panel" style={{ marginBottom: 14, background: 'var(--amber-soft)' }}>Объявление не опубликовано (статус: {l.status}). {l.moderation_note}</div>}
      <div className="detail">
        <div className="stack">
          <Gallery l={l} />
          <div>
            <div className="row wrap-r" style={{ marginBottom: 6 }}>
              {l.promoted && <span className="badge amber">Реклама</span>}{l.market === 'new' && <span className="badge green">Новостройка</span>}
              <span className="muted small">Опубликовано {ago(l.published_at)} · {l.views_count} просмотров</span>
            </div>
            <h1 style={{ marginBottom: 4 }}>{roomsTitle(l)}{l.area_total ? `, ${num(l.area_total)} м²` : ''}</h1>
            <div className="muted">{address(l)}</div>
            <div className="params-top">
              {l.rooms && <div><b>{l.rooms}</b><span>комн.</span></div>}
              {l.area_total && <div><b>{num(l.area_total)} м²</b><span>общая</span></div>}
              {l.area_kitchen && <div><b>{num(l.area_kitchen)} м²</b><span>кухня</span></div>}
              {l.floor && <div><b>{l.floor}/{l.floors_total ?? '—'}</b><span>этаж</span></div>}
              {l.land_area && <div><b>{num(l.land_area)}</b><span>соток</span></div>}
            </div>
          </div>
          <div className="panel"><h3>Характеристики</h3><dl className="kv">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>
          {l.description && <div className="panel"><h3>Описание</h3><div className="desc-text">{l.description}</div></div>}
          {l.lat != null && <div className="panel"><h3>Расположение</h3><div className="map-box static"><ListingsMap items={[l]} /></div><p className="muted small" style={{ margin: '8px 0 0' }}>{address(l)}</p></div>}
          {l.deal_type === 'sale' && l.currency === 'USD' && <Mortgage price={l.price} />}
        </div>

        <aside className="sticky-side">
          <div className="panel">
            <div className="big-price">{priceText(l)}</div>
            <div className="muted">{altPrice(l)}{l.price_m2 && l.deal_type === 'sale' ? ` · ${l.price_m2.toLocaleString('ru-RU')} $/м²` : ''}</div>
            <div style={{ display: 'grid', gap: 8, margin: '16px 0' }}>
              {own ? (
                <><Link className="btn primary lg" to={`/edit/${l.id}`}><Icon name="edit" size={18} />Редактировать</Link>
                  {l.status === 'active' && <Link className="btn lg" to={`/cabinet?promote=${l.id}`}><Icon name="up" size={18} />Продвинуть</Link>}</>
              ) : (
                <>
                  <button className="btn primary lg" onClick={showPhone}><Icon name="phone" size={18} />{phone ?? 'Показать телефон'}</button>
                  <button className="btn lg" onClick={() => (user ? setMsgOpen(true) : login())}><Icon name="chat" size={18} />Написать сообщение</button>
                </>
              )}
            </div>
            <div className="row wrap-r">
              <button className="btn sm" onClick={() => toggleFav(l)} aria-pressed={l.favorite}><Icon name="heart" size={16} />{l.favorite ? 'В избранном' : 'В избранное'}</button>
              <button className="btn sm" onClick={() => cmp.toggle(l.id)} aria-pressed={cmp.ids.includes(l.id)}><Icon name="scale" size={16} />{cmp.ids.includes(l.id) ? 'В сравнении' : 'Сравнить'}</button>
              {!own && <button className="btn sm ghost" onClick={() => (user ? setRepOpen(true) : login())}><Icon name="flag" size={16} />Пожаловаться</button>}
            </div>
          </div>
          {l.seller && (
            <div className="panel seller">
              {l.seller.avatar ? <img className="avatar" style={{ width: 48, height: 48 }} src={l.seller.avatar} alt="" /> : <span className="avatar">{l.seller.name[0]}</span>}
              <div className="grow"><b>{l.seller.name}</b>{l.seller.verified && <span className="badge green" style={{ marginLeft: 6 }}><Icon name="shield" size={12} />Проверен</span>}
                <div className="muted small">{D('account_type', l.seller.account_type)} · на сайте с {dateRu(l.seller.member_since)}</div>
                <Link className="small" to={`/search?seller=${l.seller.id}`}>Все объявления продавца</Link></div>
            </div>
          )}
          <p className="muted small" style={{ margin: 0 }}>Не переводите предоплату до просмотра и проверки документов. Общайтесь в чате — так безопаснее.</p>
        </aside>
      </div>

      {!!sim.data?.items.length && (
        <section className="section"><div className="section-head"><h2>Похожие объявления</h2></div><div className="grid">{sim.data.items.slice(0, 4).map((x) => <ListingCard key={x.id} l={x} />)}</div></section>
      )}
      {msgOpen && <MessageModal l={l} onClose={() => setMsgOpen(false)} />}
      {repOpen && <ReportModal l={l} onClose={() => setRepOpen(false)} onDone={() => qc.invalidateQueries({ queryKey: ['listing', id] })} />}
    </div>
  );
}

function MessageModal({ l, onClose }: { l: Listing; onClose: () => void }) {
  const [text, setText] = useState('Здравствуйте! Объявление ещё актуально?'); const nav = useNavigate(); const toast = useToast();
  const m = useMutation({ mutationFn: () => api.post<{ conversation_id: number }>('/api/conversations', { listing_id: l.id, body: text }), onSuccess: (r) => nav(`/messages/${r.conversation_id}`), onError: (e: Error) => toast(e.message, 'err') });
  return (
    <Modal title="Сообщение продавцу" onClose={onClose}>
      <div className="stack"><textarea className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label="Текст сообщения" />
        <button className="btn primary block" disabled={!text.trim() || m.isPending} onClick={() => m.mutate()}>Отправить</button></div>
    </Modal>
  );
}

function ReportModal({ l, onClose, onDone }: { l: Listing; onClose: () => void; onDone: () => void }) {
  const meta = useMeta(); const toast = useToast();
  const [reason, setReason] = useState('fraud'); const [text, setText] = useState('');
  const m = useMutation({ mutationFn: () => api.post('/api/me/complaints', { listing_id: l.id, reason, text: text || undefined }), onSuccess: () => { toast('Жалоба отправлена, спасибо'); onDone(); onClose(); }, onError: (e: Error) => toast(e.message, 'err') });
  return (
    <Modal title="Пожаловаться на объявление" onClose={onClose}>
      <div className="stack">
        <Field label="Причина"><select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>{meta && Object.entries(meta.enums.complaint_reason).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Комментарий (необязательно)"><textarea className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} /></Field>
        <button className="btn primary block" disabled={m.isPending} onClick={() => m.mutate()}>Отправить жалобу</button>
      </div>
    </Modal>
  );
}
