import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Empty, Spinner } from '../components/ui';
import { priceText } from '../format';
import { useAuth, useDocTitle, useToast } from '../hooks';

interface Conv { id: number; listing: { id: number; title: string; price: number; currency: 'USD' | 'BYN' | 'EUR'; status: string; city: string; thumb: string | null }; with: { id: number; name: string; avatar: string | null; verified: boolean }; last: { body: string; created_at: string; sender_id: number } | null; unread: number }
interface Msg { id: number; sender_id: number; body: string; created_at: string }
const hm = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dm = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });

function Thread({ id }: { id: number }) {
  const { user } = useAuth(); const qc = useQueryClient(); const toast = useToast(); const nav = useNavigate();
  const [text, setText] = useState(''); const end = useRef<HTMLDivElement>(null);
  const q = useQuery({ queryKey: ['msgs', id], queryFn: () => api.get<{ conversation: Conv; items: Msg[] }>(`/api/conversations/${id}/messages`), refetchInterval: 10_000 });
  const send = useMutation({
    mutationFn: () => api.post(`/api/conversations/${id}/messages`, { body: text }),
    onSuccess: () => { setText(''); qc.invalidateQueries({ queryKey: ['msgs', id] }); qc.invalidateQueries({ queryKey: ['convs'] }); },
    onError: (e: Error) => toast(e.message, 'err'),
  });
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); qc.invalidateQueries({ queryKey: ['counters'] }); }, [q.data?.items.length, qc]);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <Empty title="Диалог недоступен" />;
  const c = q.data!.conversation;
  let lastDay = '';
  return (
    <div className="chat-main">
      <div className="chat-head">
        <button className="btn ghost sm show-sm" onClick={() => nav('/messages')} aria-label="К списку">‹</button>
        <div className="grow" style={{ minWidth: 0 }}><b>{c.with.name}</b>{c.with.verified && ' ✓'}
          <div className="small muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><Link to={`/listing/${c.listing.id}`} style={{ textDecoration: 'underline' }}>{c.listing.title}</Link> · {priceText({ ...c.listing, deal_type: 'sale' })}</div></div>
      </div>
      <div className="msgs" aria-live="polite">
        {q.data!.items.map((m) => {
          const d = dm(m.created_at); const showDay = d !== lastDay; lastDay = d;
          return <div key={m.id} style={{ display: 'contents' }}>{showDay && <div className="muted small" style={{ textAlign: 'center' }}>{d}</div>}
            <div className={`msg ${m.sender_id === user!.id ? 'me' : ''}`}>{m.body}<time>{hm(m.created_at)}</time></div></div>;
        })}
        <div ref={end} />
      </div>
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }}>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Напишите сообщение…" maxLength={2000} aria-label="Сообщение" />
        <button className="btn primary" disabled={!text.trim() || send.isPending}>Отправить</button>
      </form>
    </div>
  );
}

export default function Messages() {
  useDocTitle('Сообщения');
  const { id } = useParams(); const sel = id ? Number(id) : null;
  const q = useQuery({ queryKey: ['convs'], queryFn: () => api.get<{ items: Conv[] }>('/api/conversations'), refetchInterval: 15_000 });
  return (
    <div className="wrap">
      <div className={`chat ${sel ? 'has-sel' : ''}`}>
        <div className="conv-list">
          {q.isLoading ? <Spinner /> : !q.data?.items.length ? <Empty title="Сообщений пока нет"><p>Откройте объявление и нажмите «Написать сообщение».</p></Empty> :
            q.data.items.map((c) => (
              <Link key={c.id} to={`/messages/${c.id}`} className={`conv ${c.id === sel ? 'on' : ''}`} style={{ color: 'inherit' }}>
                {c.listing.thumb ? <img src={c.listing.thumb} alt="" /> : <span className="skeleton" style={{ width: 56, height: 44 }} />}
                <div className="grow" style={{ minWidth: 0 }}><div className="row"><span className="t grow">{c.with.name}</span>{c.last && <span className="muted small">{dm(c.last.created_at)}</span>}</div>
                  <div className="l">{c.listing.title}</div><div className="l" style={{ color: c.unread ? 'var(--ink)' : undefined, fontWeight: c.unread ? 650 : 400 }}>{c.last?.body}</div></div>
                {c.unread > 0 && <span className="badge green" style={{ alignSelf: 'center' }}>{c.unread}</span>}
              </Link>))}
        </div>
        {sel ? <Thread id={sel} key={sel} /> : <div className="chat-main hide-sm" style={{ placeItems: 'center', display: 'grid' }}><span className="muted">Выберите диалог</span></div>}
      </div>
    </div>
  );
}
