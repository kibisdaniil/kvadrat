import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, type Listing } from '../api';
import { Empty, Spinner } from '../components/ui';
import { address, label, num, priceText, roomsTitle } from '../format';
import { useCompare, useDocTitle, useMeta } from '../hooks';

export default function Compare() {
  useDocTitle('Сравнение');
  const { ids, toggle, clear } = useCompare(); const meta = useMeta();
  const q = useQuery({ queryKey: ['compare', ids.join(',')], queryFn: () => api.get<{ items: Listing[] }>(`/api/me/compare?ids=${ids.join(',')}`), enabled: ids.length > 0 });
  const items = q.data?.items ?? [];
  if (!ids.length) return <div className="wrap"><Empty title="Нечего сравнивать"><p>Нажмите значок весов на карточках объявлений — добавьте до 4 вариантов.</p><Link className="btn primary" to="/search">К поиску</Link></Empty></div>;
  if (q.isLoading) return <Spinner />;
  // подсветка лучшего значения в строке
  const best = (get: (l: Listing) => number | null, dir: 'min' | 'max') => {
    const vals = items.map(get); const valid = vals.filter((v): v is number => v != null);
    if (valid.length < 2) return vals.map(() => false);
    const t = dir === 'min' ? Math.min(...valid) : Math.max(...valid);
    return vals.map((v) => v === t && valid.filter((x) => x === t).length < valid.length);
  };
  const rows: { name: string; text: (l: Listing) => string; best?: boolean[] }[] = [
    { name: 'Цена', text: priceText, best: best((l) => l.price_usd, 'min') },
    { name: 'Цена за м²', text: (l) => (l.price_m2 ? `${num(l.price_m2)} $` : '—'), best: best((l) => l.price_m2, 'min') },
    { name: 'Адрес', text: (l) => address(l) },
    { name: 'Комнат', text: (l) => (l.rooms ? String(l.rooms) : '—') },
    { name: 'Площадь общая', text: (l) => (l.area_total ? `${num(l.area_total)} м²` : '—'), best: best((l) => l.area_total, 'max') },
    { name: 'Жилая / кухня', text: (l) => `${l.area_living ? num(l.area_living) : '—'} / ${l.area_kitchen ? num(l.area_kitchen) : '—'} м²` },
    { name: 'Этаж', text: (l) => (l.floor ? `${l.floor}/${l.floors_total ?? '—'}` : '—') },
    { name: 'Год постройки', text: (l) => (l.year_built ? String(l.year_built) : '—'), best: best((l) => l.year_built, 'max') },
    { name: 'Материал', text: (l) => label(meta, 'wall_material', l.wall_material) || '—' },
    { name: 'Ремонт', text: (l) => label(meta, 'repair', l.repair) || '—' },
    { name: 'Балкон', text: (l) => (l.balcony ? 'Да' : 'Нет') }, { name: 'Лифт', text: (l) => (l.elevator ? 'Да' : 'Нет') }, { name: 'Парковка', text: (l) => (l.parking ? 'Да' : 'Нет') },
  ];
  return (
    <div className="wrap">
      <div className="row page-title"><h1 className="grow" style={{ margin: 0 }}>Сравнение</h1><button className="btn" onClick={clear}>Очистить</button></div>
      <div className="cmp-wrap"><table className="cmp-table">
        <thead><tr><th />{items.map((l) => (
          <td key={l.id}><Link to={`/listing/${l.id}`}>{l.photos[0] && <img className="cmp-img cimg" src={l.photos[0].thumb} alt="" />}<div style={{ padding: '10px 14px 0', fontWeight: 650 }}>{roomsTitle(l)}</div></Link>
            <div style={{ padding: '4px 14px 12px' }}><button className="btn sm" onClick={() => toggle(l.id)}>Убрать</button></div></td>))}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th>{items.map((l, i) => <td key={l.id} className={r.best?.[i] ? 'best' : ''}>{r.text(l)}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="muted small">Зелёным выделено лучшее значение в строке.</p>
    </div>
  );
}
