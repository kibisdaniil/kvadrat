import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, type Listing } from '../api';
import { address, ago, altPrice, priceText, roomsTitle, specs } from '../format';
import { useAuth, useCompare, useToast } from '../hooks';
import { Icon } from './ui';

export function useFavorite() {
  const { user } = useAuth(); const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast();
  return async (l: Listing) => {
    if (!user) { nav('/login', { state: { from: location.pathname + location.search } }); return; }
    try {
      if (l.favorite) await api.del(`/api/me/favorites/${l.id}`); else await api.put(`/api/me/favorites/${l.id}`);
      toast(l.favorite ? 'Удалено из избранного' : 'Добавлено в избранное');
      qc.invalidateQueries({ predicate: (x) => ['listings', 'feed', 'favorites', 'counters', 'similar', 'listing', 'history'].includes(String(x.queryKey[0])) });
    } catch (e) { toast((e as Error).message, 'err'); }
  };
}

export function ListingCard({ l, layout = 'grid', onHover, selected }: { l: Listing; layout?: 'grid' | 'row'; onHover?: (id: number | null) => void; selected?: boolean }) {
  const [idx, setIdx] = useState(0);
  const toggleFav = useFavorite();
  const cmp = useCompare();
  const photos = l.photos;
  const n = photos.length;
  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (n < 2) return;
    const r = e.currentTarget.getBoundingClientRect();
    setIdx(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))));
  };
  const inCmp = cmp.ids.includes(l.id);
  const sp = specs(l);
  return (
    <article className={`card ${layout === 'row' ? 'row-card' : ''} ${l.promoted ? 'hl' : ''}`} onMouseEnter={() => onHover?.(l.id)} onMouseLeave={() => onHover?.(null)} style={selected ? { borderColor: 'var(--red)' } : undefined}>
      <div className="ph" onMouseMove={onMove} onMouseLeave={() => setIdx(0)}>
        {n ? <img src={photos[idx].thumb} alt="" loading="lazy" width={520} height={390} /> : <div className="skeleton" style={{ height: '100%' }} />}
        <div className="tl">{l.promoted && <span className="tag promo">Реклама</span>}{l.market === 'new' && <span className="tag new">Новостройка</span>}</div>
        <div className="tr">
          <button className={`icon-btn cmp ${inCmp ? 'on' : ''}`} onClick={() => cmp.toggle(l.id)} aria-pressed={inCmp} aria-label={inCmp ? 'Убрать из сравнения' : 'Добавить к сравнению'} title="Сравнить"><Icon name="scale" size={18} /></button>
          <button className={`icon-btn ${l.favorite ? 'on' : ''}`} onClick={() => toggleFav(l)} aria-pressed={l.favorite} aria-label={l.favorite ? 'Убрать из избранного' : 'В избранное'}><Icon name="heart" size={18} /></button>
        </div>
        {n > 1 && <div className="dots">{photos.slice(0, 5).map((_, i) => <i key={i} className={i === idx ? 'on' : ''} />)}</div>}
      </div>
      <div className="body">
        <div className="price">{priceText(l)}<small>{altPrice(l)}</small></div>
        <Link to={`/listing/${l.id}`} className="title stretch">{roomsTitle(l)}{sp.length ? ` · ${sp.join(' · ')}` : ''}</Link>
        <div className="addr">{address(l)}</div>
        {l.price_m2 && l.deal_type === 'sale' && <div className="addr">{l.price_m2.toLocaleString('ru-RU')} $/м²</div>}
        {layout === 'row' && (l as Listing).description && <div className="desc">{l.description}</div>}
        {l.reason && <div className={`why ${l.reason.kind === 'promo' ? 'promo' : ''}`}><Icon name="sparkle" size={14} />{l.reason.text}</div>}
        <div className="meta">{l.seller && `${l.seller.account_type === 'individual' ? 'Собственник' : l.seller.name}`}{l.seller?.verified && ' ✓'} · {ago(l.published_at || l.created_at)}</div>
      </div>
    </article>
  );
}

export const CardSkeletons = ({ n = 8 }: { n?: number }) => (
  <div className="grid">{Array.from({ length: n }, (_, i) => <div key={i} className="skeleton" style={{ height: 330 }} />)}</div>
);
