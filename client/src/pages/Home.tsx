import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs, type Listing, type SearchResult } from '../api';
import { CardSkeletons, ListingCard } from '../components/ListingCard';
import { Icon } from '../components/ui';
import { readHint, useAuth, useDocTitle, useMeta } from '../hooks';
import { plural } from '../format';

export default function Home() {
  useDocTitle();
  const meta = useMeta(); const nav = useNavigate(); const { user } = useAuth();
  const [deal, setDeal] = useState<'sale' | 'rent' | 'daily'>('sale');
  const [type, setType] = useState(''); const [city, setCity] = useState(''); const [rooms, setRooms] = useState(''); const [max, setMax] = useState('');
  const hint = readHint();
  const feed = useQuery({
    queryKey: ['feed', user?.id ?? 0, hint.deal, hint.city, hint.type],
    queryFn: () => api.get<{ items: Listing[]; personalized: boolean; ms: number }>(`/api/listings/recommendations/feed?${qs({ limit: 8, deal: hint.deal, city: hint.city, type: hint.type, rooms: hint.rooms })}`),
  });
  const fresh = useQuery({ queryKey: ['listings', 'fresh'], queryFn: () => api.get<SearchResult>('/api/listings?sort=new&limit=8') });
  const total = meta?.cities.reduce((s, c) => s + c.count, 0);
  const go = (e: React.FormEvent) => { e.preventDefault(); nav(`/search?${qs({ deal, type, city, rooms, price_max: max })}`); };

  return (
    <>
      <section className="hero">
        <div className="wrap">
          <h1>Найдите свой квадрат в Беларуси</h1>
          <p className="lead">{total ? `${total.toLocaleString('ru-RU')} ${plural(total, 'объявление', 'объявления', 'объявлений')}` : 'Объявления'} о продаже и аренде от собственников и агентств. Чем больше смотрите — тем точнее подборка.</p>
          <form className="searchbox" onSubmit={go}>
            <div className="seg" role="group" aria-label="Тип сделки">
              {([['sale', 'Купить'], ['rent', 'Снять'], ['daily', 'Посуточно']] as const).map(([v, l]) => <button type="button" key={v} aria-pressed={deal === v} onClick={() => setDeal(v)}>{l}</button>)}
            </div>
            <div className="sb-grid">
              <label className="field"><span>Тип</span>
                <select className="input" value={type} onChange={(e) => setType(e.target.value)}><option value="">Любая недвижимость</option>{meta && Object.entries(meta.enums.property_type).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="field"><span>Город</span>
                <select className="input" value={city} onChange={(e) => setCity(e.target.value)}><option value="">Вся Беларусь</option>{meta?.cities.map((c) => <option key={c.name}>{c.name}</option>)}</select></label>
              <label className="field"><span>Комнат</span>
                <select className="input" value={rooms} onChange={(e) => setRooms(e.target.value)}><option value="">Любое</option>{['1', '2', '3', '4', '5'].map((r) => <option key={r} value={r}>{r === '5' ? '5 и больше' : r}</option>)}</select></label>
              <label className="field"><span>Цена до, $</span>
                <input className="input" inputMode="numeric" placeholder="Любая" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))} /></label>
              <button className="btn primary lg" type="submit"><Icon name="search" size={18} />Найти</button>
            </div>
          </form>
        </div>
      </section>

      <div className="wrap">
        <section className="section" aria-labelledby="rec-h">
          <div className="section-head">
            <div><h2 id="rec-h">{feed.data?.personalized ? 'Рекомендуем вам' : 'Сейчас в тренде'}</h2>
              <span className="muted small">{feed.data?.personalized ? 'Подобрано по вашим просмотрам и избранному' : 'Смотрите объявления — и здесь появятся подборки именно для вас'}</span></div>
            {feed.data && <span className="muted small hide-sm">расчёт за {feed.data.ms} мс</span>}
          </div>
          {feed.isLoading ? <CardSkeletons n={4} /> : <div className="grid">{feed.data?.items.slice(0, 8).map((l) => <ListingCard key={l.id} l={l} />)}</div>}
        </section>

        <section className="section" aria-labelledby="city-h">
          <div className="section-head"><h2 id="city-h">Города</h2></div>
          <div className="city-grid">
            {meta?.cities.filter((c) => c.count > 0).sort((a, b) => b.count - a.count).slice(0, 12).map((c) => (
              <Link key={c.name} to={`/search?deal=sale&city=${encodeURIComponent(c.name)}`} className="city-tile">{c.name}<small>{c.count}</small></Link>
            ))}
          </div>
          <div className="quick">
            <Link to="/search?deal=sale&type=flat&market=new">Новостройки</Link>
            <Link to="/search?deal=sale&type=house">Дома</Link>
            <Link to="/search?deal=rent&type=flat&rooms=1">Аренда 1-комнатных</Link>
            <Link to="/search?deal=sale&type=commercial">Офисы</Link>
            <Link to="/search?view=map">Искать на карте</Link>
          </div>
        </section>

        <section className="section" aria-labelledby="new-h">
          <div className="section-head"><h2 id="new-h">Новые объявления</h2><Link to="/search?sort=new" className="muted">Все свежие →</Link></div>
          {fresh.isLoading ? <CardSkeletons n={4} /> : <div className="grid">{fresh.data?.items.map((l) => <ListingCard key={l.id} l={l} />)}</div>}
        </section>

        <section className="section panel" style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <div><h3 style={{ marginBottom: 4 }}>Продаёте или сдаёте?</h3><span className="muted">Разместите объявление за несколько минут: сжатие фото и черновик сохраняются автоматически.</span></div>
          <Link to="/new" className="btn primary lg">Подать объявление</Link>
        </section>
      </div>
    </>
  );
}
