import { useParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Spinner } from '../components/ui';
import { useDocTitle } from '../hooks';

type Pay = { id: number; status: 'pending' | 'paid' | 'failed'; amount_byn: number; tariff_name: string; days: number; listing_title: string; listing_id: number };

/** Тестовая платёжная страница (mock-провайдер). Реальный шлюз (bePaid/WebPay/ЕРИП) подключается в server/src/routes/payments.js */
export default function PayPage() {
  useDocTitle('Оплата'); const { id } = useParams(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['payment', id], queryFn: () => api.get<{ payment: Pay }>(`/api/payments/${id}`) });
  const m = useMutation({ mutationFn: (success: boolean) => api.post(`/api/payments/${id}/mock-confirm`, { success }), onSuccess: () => { qc.invalidateQueries(); } });
  if (q.isLoading) return <Spinner />;
  const p = q.data?.payment; if (!p) return <div className="wrap"><div className="empty">Платёж не найден</div></div>;
  return (
    <div className="wrap"><div className="panel auth-box stack">
      <span className="badge amber">Тестовый режим — деньги не списываются</span>
      <h1 style={{ fontSize: '1.5rem' }}>Оплата услуги</h1>
      <div><b>{p.tariff_name}</b> · {p.days} дн.<div className="muted">{p.listing_title}</div></div>
      <div className="big-price">{p.amount_byn} BYN</div>
      {p.status === 'pending' && <><button className="btn primary lg block" disabled={m.isPending} onClick={() => m.mutate(true)}>Оплатить (имитация)</button>
        <button className="btn block" disabled={m.isPending} onClick={() => m.mutate(false)}>Имитировать отказ банка</button></>}
      {p.status === 'paid' && <><div className="badge green" style={{ alignSelf: 'start' }}>Оплачено — объявление продвигается</div><Link className="btn primary block" to={`/listing/${p.listing_id}`}>К объявлению</Link></>}
      {p.status === 'failed' && <><div className="badge red" style={{ alignSelf: 'start' }}>Платёж не прошёл</div><Link className="btn block" to="/cabinet">Вернуться в кабинет</Link></>}
    </div></div>
  );
}
