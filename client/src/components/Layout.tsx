import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth, useCompare } from '../hooks';
import { Icon } from './ui';

function UserMenu() {
  const { user, logout } = useAuth(); const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null); const nav = useNavigate();
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, []);
  if (!user) return <Link to="/login" className="btn sm"><Icon name="user" size={16} />Войти</Link>;
  return (
    <div className="menu" ref={ref}>
      <button className="hdr-link" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" style={{ border: 0, background: 'none' }}>
        {user.avatar ? <img className="avatar" src={user.avatar} alt="" /> : <span className="avatar">{user.name[0]}</span>}
        <span className="hide-sm">{user.name.split(' ')[0]}</span>
      </button>
      {open && (
        <div className="menu-pop" role="menu" onClick={() => setOpen(false)}>
          <div style={{ padding: '8px 12px' }}><b>{user.name}</b><div className="muted small">{user.email}</div></div><hr />
          <Link to="/cabinet" role="menuitem">Мои объявления</Link>
          <Link to="/cabinet/favorites" role="menuitem">Избранное</Link>
          <Link to="/cabinet/history" role="menuitem">История просмотров</Link>
          <Link to="/cabinet/profile" role="menuitem">Настройки профиля</Link>
          {user.role === 'admin' && <><hr /><Link to="/admin" role="menuitem">Панель администратора</Link></>}
          <hr /><button role="menuitem" onClick={async () => { await logout(); nav('/'); }}>Выйти</button>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const { user } = useAuth(); const cmp = useCompare(); const qc = useQueryClient();
  const counters = useQuery({ queryKey: ['counters', user?.id], queryFn: () => api.get<{ favorites: number; unread: number }>('/api/me/counters'), enabled: !!user, refetchInterval: 60_000 });
  // Живые уведомления о новых сообщениях (Server-Sent Events)
  useEffect(() => {
    if (!user) return;
    const es = new EventSource('/api/conversations/stream');
    es.addEventListener('message', () => { qc.invalidateQueries({ queryKey: ['counters'] }); qc.invalidateQueries({ queryKey: ['convs'] }); qc.invalidateQueries({ queryKey: ['msgs'] }); });
    return () => es.close();
  }, [user, qc]);
  const c = counters.data;
  return (
    <header className="header">
      <div className="wrap">
        <Link to="/" className="logo" aria-label="Квадрат — на главную"><i />Квадрат</Link>
        <nav className="nav" aria-label="Разделы">
          <Link to="/search?deal=sale">Купить</Link>
          <Link to="/search?deal=rent">Снять</Link>
          <Link to="/search?deal=daily">Посуточно</Link>
          <Link to="/search?view=map">На карте</Link>
        </nav>
        <div className="hdr-actions">
          {cmp.ids.length > 0 && <Link to="/compare" className="hdr-link" title="Сравнение"><Icon name="scale" /><span className="dot" style={{ background: 'var(--brand)' }}>{cmp.ids.length}</span></Link>}
          <Link to="/cabinet/favorites" className="hdr-link" title="Избранное" aria-label="Избранное"><Icon name="heart" />{!!c?.favorites && <span className="dot">{c.favorites}</span>}</Link>
          <Link to="/messages" className="hdr-link" title="Сообщения" aria-label="Сообщения"><Icon name="chat" />{!!c?.unread && <span className="dot">{c.unread}</span>}</Link>
          <Link to="/new" className="btn primary sm hide-sm"><Icon name="plus" size={16} />Подать объявление</Link>
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="cols">
          <div><div className="logo" style={{ marginBottom: 8, color: 'var(--ink)' }}><i />Квадрат</div>Объявления о недвижимости в Беларуси. Подборки подстраиваются под ваши просмотры.</div>
          <div><h4>Покупателям</h4><Link to="/search?deal=sale">Купить</Link><Link to="/search?deal=rent">Снять</Link><Link to="/search?deal=daily">Посуточно</Link></div>
          <div><h4>Продавцам</h4><Link to="/new">Подать объявление</Link><Link to="/cabinet">Мои объявления</Link></div>
          <div><h4>Аккаунт</h4><Link to="/login">Вход</Link><Link to="/register">Регистрация</Link></div>
        </div>
        <p className="small" style={{ marginTop: 22, marginBottom: 0 }}>© {new Date().getFullYear()} Квадрат. Учебный проект. Курсы валют — НБ РБ, карты — © участники OpenStreetMap.</p>
      </div>
    </footer>
  );
}

export function CompareBar() {
  const { ids, clear } = useCompare(); const loc = useLocation();
  if (!ids.length || loc.pathname === '/compare') return null;
  return (
    <div className="cmp-bar" role="region" aria-label="Сравнение">
      <span>Сравнение: <b>{ids.length}</b></span>
      <Link to="/compare" className="btn primary sm">{ids.length > 1 ? 'Сравнить' : 'Открыть'}</Link>
      <button className="btn ghost sm" style={{ color: 'inherit' }} onClick={clear} aria-label="Очистить сравнение"><Icon name="x" size={16} /></button>
    </div>
  );
}

export default function Layout() {
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (<><Header /><main><Outlet /></main><Footer /><CompareBar /></>);
}
