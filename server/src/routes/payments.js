import { Router } from 'express';
import crypto from 'node:crypto';
import { q, tx } from '../db.js';
import { requireUser } from '../auth.js';
import { parse, wrap, notFound, forbidden, bad, z, intParam, addDays } from '../util.js';

/**
 * Платёжный провайдер — заменяемый адаптер.
 * Сейчас: «mock» (тестовая страница оплаты). Для реальных платежей в РБ реализуйте тот же интерфейс
 * для bePaid / WebPay / ЕРИП: createCheckout() → URL платёжной страницы, а подтверждение
 * принимайте на вебхуке (подпись проверять!) и вызывайте markPaid().
 */
const providers = {
  mock: {
    createCheckout: (payment) => ({ url: `/pay/${payment.id}`, external_id: 'mock_' + crypto.randomBytes(6).toString('hex') }),
  },
};
const PROVIDER = process.env.PAYMENT_PROVIDER || 'mock';

/** Идемпотентная активация услуги: повторный вызов не продлевает продвижение дважды */
export function markPaid(paymentId) {
  return tx(() => {
    const p = q.get('SELECT * FROM payments WHERE id=?', paymentId);
    if (!p || p.status === 'paid') return p;
    const t = q.get('SELECT * FROM tariffs WHERE id=?', p.tariff_id);
    const l = q.get('SELECT * FROM listings WHERE id=?', p.listing_id);
    const base = l.promoted_until && l.promoted_until > addDays(0) ? new Date(l.promoted_until.replace(' ', 'T') + 'Z') : new Date();
    q.run('UPDATE payments SET status=\'paid\', paid_at=datetime(\'now\') WHERE id=?', p.id);
    q.run('UPDATE listings SET promoted_until=?, promo_weight=MAX(promo_weight, ?) WHERE id=?', addDays(t.days, base), t.boost, l.id);
    return q.get('SELECT * FROM payments WHERE id=?', p.id);
  });
}

const r = Router();

r.get('/tariffs', wrap((_req, res) => res.json({ items: q.all('SELECT id,code,name,description,days,price_byn,boost FROM tariffs WHERE active=1 ORDER BY price_byn') })));

r.post('/', requireUser, wrap((req, res) => {
  const d = parse(z.object({ listing_id: z.number().int(), tariff_id: z.number().int() }), req.body);
  const l = q.get('SELECT * FROM listings WHERE id=?', d.listing_id);
  if (!l) throw notFound();
  if (l.user_id !== req.user.id) throw forbidden();
  if (l.status !== 'active') throw bad('Продвигать можно только активное объявление');
  const t = q.get('SELECT * FROM tariffs WHERE id=? AND active=1', d.tariff_id);
  if (!t) throw notFound('Тариф не найден');
  const key = req.get('Idempotency-Key') || null;
  if (key) { const ex = q.get('SELECT * FROM payments WHERE idempotency_key=? AND user_id=?', key, req.user.id); if (ex) return res.json({ payment: ex, checkout_url: `/pay/${ex.id}` }); }
  const info = q.run('INSERT INTO payments(user_id,listing_id,tariff_id,amount_byn,provider,idempotency_key) VALUES(?,?,?,?,?,?)', req.user.id, l.id, t.id, t.price_byn, PROVIDER, key);
  const p = q.get('SELECT * FROM payments WHERE id=?', Number(info.lastInsertRowid));
  const co = providers[PROVIDER].createCheckout(p);
  q.run('UPDATE payments SET external_id=? WHERE id=?', co.external_id, p.id);
  res.status(201).json({ payment: { ...p, external_id: co.external_id }, checkout_url: co.url });
}));

r.get('/:id', requireUser, wrap((req, res) => {
  const p = q.get(`SELECT p.*, t.name tariff_name, t.days, l.title listing_title FROM payments p JOIN tariffs t ON t.id=p.tariff_id JOIN listings l ON l.id=p.listing_id WHERE p.id=? AND p.user_id=?`, intParam(req.params.id), req.user.id);
  if (!p) throw notFound();
  res.json({ payment: p });
}));

// Эмуляция ответа платёжного шлюза (только для mock-провайдера)
r.post('/:id/mock-confirm', requireUser, wrap((req, res) => {
  if (PROVIDER !== 'mock') throw forbidden();
  const p = q.get('SELECT * FROM payments WHERE id=? AND user_id=?', intParam(req.params.id), req.user.id);
  if (!p) throw notFound();
  const { success } = parse(z.object({ success: z.boolean() }), req.body);
  if (p.status === 'pending') {
    if (success) markPaid(p.id); else q.run("UPDATE payments SET status='failed' WHERE id=?", p.id);
  }
  res.json({ payment: q.get('SELECT * FROM payments WHERE id=?', p.id) });
}));

export default r;
