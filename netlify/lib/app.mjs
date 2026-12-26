import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

const store = n => getStore({ name: n, consistency: 'strong' });
const json = (data, status = 200, headers) => Response.json(data, { status, headers });
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const secret = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET manquant (32 caractères minimum)');
  return s;
};

function session(name, secure) {
  const v = `${name}.${Date.now() + 7 * 864e5}`;
  return `sid=${v}.${hmac(secret(), v)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secure ? '; Secure' : ''}`;
}
function current(req) {
  const m = /(?:^|; )sid=([\w-]+)\.(\d+)\.([a-f0-9]{64})/.exec(req.headers.get('cookie') || '');
  return m && +m[2] > Date.now() && same(m[3], hmac(secret(), `${m[1]}.${m[2]}`)) ? m[1] : null;
}

async function webhook(raw, header) {
  const key = process.env.STRIPE_WEBHOOK_SECRET;
  const parts = header.split(',').map(p => p.split('='));
  const t = parts.find(p => p[0] === 't')?.[1];
  if (!key || !t || Math.abs(Date.now() / 1000 - t) > 300) return json({}, 400);
  const good = hmac(key, `${t}.${raw}`);
  if (!parts.some(([k, v]) => k === 'v1' && same(v, good))) return json({}, 400);
  const { type, data: { object: o } } = JSON.parse(raw);
  const name = o.metadata?.name;
  if (name && type === 'checkout.session.completed') await store('pro').set(name, '1');
  if (name && type.startsWith('customer.subscription.'))
    await store('pro').set(name, ['active', 'trialing'].includes(o.status) ? '1' : '0');
  return json({});
}

export async function handle(req) {
  try {
    const url = new URL(req.url);
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/top') {
      const s = store('scores');
      const { blobs } = await s.list();
      const all = await Promise.all(blobs.map(async b => ({ name: b.key, best: Number(await s.get(b.key)) })));
      return json(all.sort((a, b) => a.best - b.best).slice(0, 10));
    }
    if (route === 'GET /api/me') {
      const name = current(req);
      return json(name ? { name, pro: (await store('pro').get(name)) === '1' } : {});
    }
    if (route === 'POST /api/stripe') return webhook(await req.text(), req.headers.get('stripe-signature') || '');

    // Les autres écritures exigent du JSON (protection CSRF)
    if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json')) return json({}, 404);
    const b = await req.json();

    if (url.pathname === '/api/register' || url.pathname === '/api/login') {
      const { name, password } = b;
      if (typeof name !== 'string' || !/^[\w-]{3,16}$/.test(name) || typeof password !== 'string' || password.length < 8 || password.length > 100)
        return json({ error: 'Pseudo : 3 à 16 caractères. Mot de passe : 8 minimum.' }, 400);
      const id = name.toLowerCase(), users = store('users');
      if (url.pathname === '/api/register') {
        const salt = crypto.randomBytes(16).toString('hex');
        const { modified } = await users.setJSON(id, { salt, hash: hash(password, salt) }, { onlyIfNew: true });
        if (!modified) return json({ error: 'Pseudo déjà pris.' }, 409);
      } else {
        const u = await users.get(id, { type: 'json' });
        if (!u || !same(u.hash, hash(password, u.salt))) return json({ error: 'Identifiants incorrects.' }, 401);
      }
      return json({ ok: true }, 200, { 'Set-Cookie': session(id, url.protocol === 'https:') });
    }

    const name = current(req);
    if (!name) return json({ error: 'Connectez-vous.' }, 401);
    if (url.pathname === '/api/score') {
      const time = Number(b.time);
      if (!(time > 30 && time < 600)) return json({ error: 'Temps invalide.' }, 400);
      const s = store('scores'), best = await s.get(name);
      if (best === null || time < Number(best)) await s.set(name, String(time));
      return json({});
    }
    if (url.pathname === '/api/checkout') {
      const { STRIPE_SECRET_KEY, STRIPE_PRICE_ID } = process.env;
      if (!STRIPE_SECRET_KEY || !STRIPE_PRICE_ID) return json({ error: 'Paiement pas encore configuré.' }, 503);
      if ((await store('pro').get(name)) === '1') return json({ error: 'Vous êtes déjà Pro.' }, 409);
      const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` },
        body: new URLSearchParams({
          mode: 'subscription', 'line_items[0][price]': STRIPE_PRICE_ID, 'line_items[0][quantity]': '1',
          'metadata[name]': name, 'subscription_data[metadata][name]': name,
          success_url: url.origin, cancel_url: url.origin
        })
      });
      const s = await r.json();
      return r.ok ? json({ url: s.url }) : json({ error: 'Erreur Stripe.' }, 502);
    }
    return json({}, 404);
  } catch (e) {
    console.error(e.message);
    return json({ error: 'Erreur serveur ou requête invalide.' }, 500);
  }
}
