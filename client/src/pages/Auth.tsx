import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError, type User } from '../api';
import { Field } from '../components/ui';
import { useAuth, useDocTitle } from '../hooks';

function useAuthForm(path: string) {
  const { setUser } = useAuth(); const nav = useNavigate(); const loc = useLocation();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [fields, setFields] = useState<Record<string, string>>({});
  const submit = async (body: object) => {
    setBusy(true); setErr(''); setFields({});
    try {
      const r = await api.post<{ user: User }>(path, body);
      setUser(r.user);
      nav((loc.state as { from?: string } | null)?.from || '/', { replace: true });
    } catch (e) { const a = e as ApiError; setErr(a.message); setFields(a.fields || {}); } finally { setBusy(false); }
  };
  return { busy, err, fields, submit };
}

export function Login() {
  useDocTitle('Вход');
  const f = useAuthForm('/api/auth/login'); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  return (
    <div className="wrap"><form className="panel auth-box stack" onSubmit={(e) => { e.preventDefault(); f.submit({ email, password }); }}>
      <h1 style={{ fontSize: '1.6rem' }}>Вход</h1>
      <Field label="E-mail"><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Пароль"><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      {f.err && <div className="ferr" role="alert">{f.err}</div>}
      <button className="btn primary lg block" disabled={f.busy}>Войти</button>
      <p className="muted small" style={{ margin: 0 }}>Нет аккаунта? <Link to="/register" state={useLocation().state} style={{ color: 'var(--brand)', fontWeight: 600 }}>Зарегистрироваться</Link></p>
      <p className="muted small" style={{ margin: 0 }}>Демо: demo@kvadrat.by / demo12345</p>
    </form></div>
  );
}

export function Register() {
  useDocTitle('Регистрация');
  const f = useAuthForm('/api/auth/register');
  const [v, setV] = useState({ account_type: 'individual', name: '', email: '', phone: '', password: '', company_name: '', unp: '' });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  const org = v.account_type !== 'individual';
  return (
    <div className="wrap"><form className="panel auth-box stack" onSubmit={(e) => { e.preventDefault(); f.submit({ ...v, company_name: org ? v.company_name : undefined, unp: org ? v.unp : undefined, phone: v.phone || undefined }); }}>
      <h1 style={{ fontSize: '1.6rem' }}>Регистрация</h1>
      <div className="seg" role="group" aria-label="Тип аккаунта">
        {([['individual', 'Частное лицо'], ['agent', 'Агент'], ['company', 'Компания']] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={v.account_type === k} onClick={() => setV({ ...v, account_type: k })}>{l}</button>)}
      </div>
      <Field label="Имя" error={f.fields.name}><input className="input" required value={v.name} onChange={set('name')} autoComplete="name" /></Field>
      <Field label="E-mail" error={f.fields.email}><input className="input" type="email" required value={v.email} onChange={set('email')} autoComplete="email" /></Field>
      <Field label="Телефон" error={f.fields.phone} hint="Формат +375 29 123-45-67"><input className="input" type="tel" value={v.phone} onChange={set('phone')} autoComplete="tel" /></Field>
      {org && <>
        <Field label={v.account_type === 'agent' ? 'ИП / организация' : 'Название организации'} error={f.fields.company_name}><input className="input" required value={v.company_name} onChange={set('company_name')} /></Field>
        <Field label="УНП" error={f.fields.unp} hint="9 цифр. Значок «Проверен» появится после проверки администратором."><input className="input" required inputMode="numeric" maxLength={9} value={v.unp} onChange={set('unp')} /></Field>
      </>}
      <Field label="Пароль" error={f.fields.password} hint="Не короче 8 символов"><input className="input" type="password" required minLength={8} value={v.password} onChange={set('password')} autoComplete="new-password" /></Field>
      {f.err && <div className="ferr" role="alert">{f.err}</div>}
      <button className="btn primary lg block" disabled={f.busy}>Создать аккаунт</button>
      <p className="muted small" style={{ margin: 0 }}>Уже есть аккаунт? <Link to="/login" style={{ color: 'var(--brand)', fontWeight: 600 }}>Войти</Link></p>
    </form></div>
  );
}
