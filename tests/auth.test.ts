import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { checkPassword, hashPassword } from '../src/auth/password.js';
import { readToken, signToken } from '../src/auth/token.js';
import { NOW, makeApp } from './helpers.js';
import type { MemoryApp } from '../src/node/bootstrap.js';

let mem: MemoryApp;
const build = () => createApp({ runtime: async () => ({ agent: mem.agent, deps: mem.deps, mode: mem.mode, warnings: mem.warnings }), config: () => readConfig({ SESSION_SECRET: 'test-secret' }), now: () => NOW });
type App = ReturnType<typeof build>;
const json = (app: App, path: string, body?: unknown, cookie?: string, method = 'POST') =>
  app.request(path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0];

const ada = { name: 'Ada Lovelace', email: 'Ada@Example.com', phone: '+91 98111 22233', password: 'analytical engine' };
const bob = { name: 'Bob Marley', email: 'bob@example.com', phone: '+91 98222 33344', password: 'one love one heart' };
const cart = (productId = 'halden-suede-terrace-tan', size = '8') => ({ items: [{ productId, size, qty: 1 }], pincode: '560001', payment: 'upi' });

beforeEach(async () => { mem = await makeApp(); });

describe('passwords and tokens', () => {
  it('stores a salted hash, and only the right password matches', async () => {
    const a = await hashPassword('hunter2hunter2', 1000), b = await hashPassword('hunter2hunter2', 1000);
    expect(a.hash).not.toContain('hunter2');
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(await checkPassword('hunter2hunter2', a)).toBe(true);
    expect(await checkPassword('hunter3hunter3', a)).toBe(false);
  });
  it('rejects a forged, tampered, expired or foreign token', async () => {
    const good = await signToken({ uid: 'u1', exp: NOW.getTime() + 1000 }, 's');
    expect(await readToken(good, 's', NOW.getTime())).toEqual({ uid: 'u1', exp: NOW.getTime() + 1000 });
    expect(await readToken(good, 'other-secret', NOW.getTime())).toBeNull();
    expect(await readToken(good, 's', NOW.getTime() + 2000)).toBeNull();
    const [body, sig] = good.split('.');
    const forged = Buffer.from(JSON.stringify({ uid: 'admin', exp: NOW.getTime() + 1000 })).toString('base64url');
    expect(await readToken(`${forged}.${sig}`, 's', NOW.getTime())).toBeNull();
    expect(await readToken(`${body}.`, 's', NOW.getTime())).toBeNull();
    expect(await readToken('garbage', 's', NOW.getTime())).toBeNull();
    expect(await readToken(undefined, 's', NOW.getTime())).toBeNull();
  });
});

describe('sign up, sign in, sign out', () => {
  it('creates an account, signs the customer in, and never returns the password hash', async () => {
    const app = build();
    const r = await json(app, '/api/auth/signup', ada);
    expect(r.status).toBe(201);
    const body = await r.json() as any;
    expect(body.user).toEqual({ id: expect.any(String), name: 'Ada Lovelace', email: 'ada@example.com', phone: '+91 98111 22233', staff: false });
    expect(JSON.stringify(body)).not.toMatch(/hash|salt|analytical/);
    const set = r.headers.get('set-cookie')!;
    expect(set).toMatch(/kerb_session=/);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    const me = await (await json(app, '/api/me', undefined, cookieOf(r), 'GET')).json() as any;
    expect(me.user.email).toBe('ada@example.com');
    expect(((await mem.store.getUserByEmail('ada@example.com')) as any).pw.hash).toBeTruthy();
  });
  it('validates the form and refuses a second account with the same email (any letter case)', async () => {
    const app = build();
    expect((await json(app, '/api/auth/signup', { ...ada, password: 'short' })).status).toBe(422);
    expect((await json(app, '/api/auth/signup', { ...ada, email: 'nope' })).status).toBe(422);
    expect((await json(app, '/api/auth/signup', { ...ada, phone: '12' })).status).toBe(422);
    expect((await json(app, '/api/auth/signup', ada)).status).toBe(201);
    const dup = await json(app, '/api/auth/signup', { ...ada, email: 'ADA@example.com' });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as any).message).toMatch(/already exists/);
  });
  it('signs in with the right password only, and says the same thing for a wrong password and an unknown email', async () => {
    const app = build();
    await json(app, '/api/auth/signup', ada);
    const ok = await json(app, '/api/auth/login', { email: 'ADA@example.com', password: ada.password });
    expect(ok.status).toBe(200);
    expect(cookieOf(ok)).toMatch(/^kerb_session=/);
    const wrong = await json(app, '/api/auth/login', { email: ada.email, password: 'wrong password!' });
    const unknown = await json(app, '/api/auth/login', { email: 'nobody@example.com', password: 'wrong password!' });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(wrong.headers.get('set-cookie')).toBeNull();
  });
  it('signs out, and a tampered cookie means signed out', async () => {
    const app = build();
    const c = cookieOf(await json(app, '/api/auth/signup', ada));
    const out = await json(app, '/api/auth/logout', {}, c);
    expect(out.headers.get('set-cookie')).toMatch(/kerb_session=;/);
    expect(((await (await json(app, '/api/me', undefined, `${c}x`, 'GET')).json()) as any).user).toBeNull();
    expect(((await (await json(app, '/api/me', undefined, undefined, 'GET')).json()) as any).user).toBeNull();
  });
  it('throttles repeated login attempts', async () => {
    const app = build();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await json(app, '/api/auth/login', { email: 'x@example.com', password: 'nope nope nope' })).status);
    expect(codes.at(-1)).toBe(429);
  });
  it('refuses a cross-site POST before the login cookie can be used', async () => {
    const app = build();
    const c = cookieOf(await json(app, '/api/auth/signup', ada));
    const r = await app.request('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json', cookie: c, origin: 'https://evil.example', host: 'kerb.example' }, body: JSON.stringify(cart()) });
    expect(r.status).toBe(403);
    const same = await app.request('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json', cookie: c, origin: 'https://kerb.example', host: 'kerb.example' }, body: JSON.stringify(cart()) });
    expect(same.status).toBe(201);
  });
});

describe('orders belong to accounts and arrive delivered', () => {
  it('needs a login to check out', async () => {
    const r = await json(build(), '/api/checkout', cart());
    expect(r.status).toBe(401);
    expect(((await r.json()) as any).error).toBe('login_required');
  });
  it('saves the order against the account, already delivered, with a believable timeline', async () => {
    const app = build();
    const c = cookieOf(await json(app, '/api/auth/signup', ada));
    const r = await json(app, '/api/checkout', cart(), c);
    expect(r.status).toBe(201);
    const { order } = await r.json() as any;
    expect(order).toMatchObject({ id: 'KRB-10100', status: 'Delivered' });
    const saved = (await mem.store.getOrder('KRB-10100'))!;
    const me = (await mem.store.getUserByEmail('ada@example.com'))!;
    expect(saved).toMatchObject({ userId: me.id, status: 'delivered', customer: { name: 'Ada Lovelace', email: 'ada@example.com', phone: '+91 98111 22233' } });
    expect(saved.events.map((e) => e.label.split(' ')[0])).toEqual(['Order', 'Verification', 'Seller', 'Dispatched', 'Delivered']);
    const times = saved.events.map((e) => Date.parse(e.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times.at(-1)!).toBeLessThanOrEqual(NOW.getTime());
    expect(saved.courier && saved.awb).toBeTruthy();
    // The customer fields come from the account, not from the request body.
    const spoof = await json(app, '/api/checkout', { ...cart(), customer: { name: 'Mallory', email: 'mallory@example.com', phone: '9999999999' } }, c);
    expect((await mem.store.getOrder(((await spoof.json()) as any).order.id))!.customer.email).toBe('ada@example.com');
  });
  it('lists only the signed-in customer\'s orders, newest first', async () => {
    const app = build();
    const a = cookieOf(await json(app, '/api/auth/signup', ada));
    const b = cookieOf(await json(app, '/api/auth/signup', bob));
    await json(app, '/api/checkout', cart('halden-suede-terrace-tan', '8'), a);
    await json(app, '/api/checkout', cart('halden-court-low-coal-gum', '9'), b);
    const mine = await (await json(app, '/api/me/orders', undefined, a, 'GET')).json() as any;
    expect(mine.orders.map((o: any) => o.id)).toEqual(['KRB-10100']);
    expect(mine.orders[0].tracking.headline).toMatch(/delivered/);
    expect((await json(app, '/api/me/orders', undefined, undefined, 'GET')).status).toBe(401);
  });
  it('opens an account order by lookup only for its owner, and a guest order only with proof', async () => {
    const app = build();
    const a = cookieOf(await json(app, '/api/auth/signup', ada));
    const b = cookieOf(await json(app, '/api/auth/signup', bob));
    await json(app, '/api/checkout', cart(), a);
    const look = (cookie?: string, extra: object = {}) => json(app, '/api/orders/lookup', { id: 'KRB-10100', ...extra }, cookie);
    expect((await look(a, { email: 'ada@example.com' })).status).toBe(200);
    expect((await look(b, { email: 'ada@example.com' })).status).toBe(404); // right email, wrong account
    expect((await look(undefined, { email: 'ada@example.com' })).status).toBe(404);
    expect((await json(app, '/api/orders/lookup', { id: 'KRB-10001', email: 'aarav.mehta@example.com' })).status).toBe(200); // demo order: proof is enough
  });
});

describe('the assistant reads the signed-in customer\'s order', () => {
  const say = async (app: App, cookie: string | undefined, message: string, sessionId?: string) =>
    (await (await json(app, '/api/chat', { message, ...(sessionId ? { sessionId } : {}) }, cookie)).json()) as any;

  it('uses the only order on the account without being told its ID or asking for an email', async () => {
    const app = build();
    const c = cookieOf(await json(app, '/api/auth/signup', ada));
    await json(app, '/api/checkout', cart('halden-court-low-coal-gum', '9'), c);
    const a = await say(app, c, 'the pair arrived damaged', undefined);
    expect(a.trace.facts).toMatchObject({ signedIn: true, orderId: 'KRB-10100', verified: true, orderStatus: 'delivered' });
    expect(a.reply).not.toMatch(/email address|last 4/i);
    expect(a.reply).toMatch(/Halden Court Low/);
    const b = await say(app, c, 'replacement', a.sessionId);
    expect(b.reply).toMatch(/\[P1\]|\[P2\]|replacement/i);
  });
  it('asks which order when there are several, listing them, and then opens the one named', async () => {
    const app = build();
    const c = cookieOf(await json(app, '/api/auth/signup', ada));
    await json(app, '/api/checkout', cart('halden-court-low-coal-gum', '9'), c);
    await json(app, '/api/checkout', cart('voltra-pulse-4-volt', '9'), c);
    const a = await say(app, c, 'where is my order?');
    expect(a.route).toBe('verify');
    expect(a.reply).toMatch(/KRB-10100/);
    expect(a.reply).toMatch(/KRB-10101/);
    expect(a.suggestions).toEqual(expect.arrayContaining(['KRB-10100', 'KRB-10101']));
    const b = await say(app, c, 'KRB-10101', a.sessionId);
    expect(b.route).toBe('status');
    expect(b.reply).toMatch(/Voltra Pulse 4/);
    expect(b.reply).toMatch(/delivered/i);
  });
  it('will not open someone else\'s order, with or without their email, and says nothing that confirms it exists', async () => {
    const app = build();
    const a = cookieOf(await json(app, '/api/auth/signup', ada));
    const b = cookieOf(await json(app, '/api/auth/signup', bob));
    await json(app, '/api/checkout', cart(), a);
    const guess = await say(app, b, 'where is KRB-10100?');
    expect(guess.trace.facts.verified).toBe(false);
    expect(guess.reply).not.toMatch(/Terrace Tan|delivered on/);
    const withEmail = await say(app, undefined, 'where is KRB-10100? my email is ada@example.com');
    expect(withEmail.trace.facts.verified).toBe(false);
    expect(withEmail.reply).not.toMatch(/Terrace Tan|delivered on/);
  });
  it('starts a fresh conversation when the signed-in person changes', async () => {
    const app = build();
    const a = cookieOf(await json(app, '/api/auth/signup', ada));
    const b = cookieOf(await json(app, '/api/auth/signup', bob));
    await json(app, '/api/checkout', cart(), a);
    const first = await say(app, a, 'where is my order?');
    expect(first.trace.facts.verified).toBe(true);
    const second = await say(app, b, 'where is my order?', first.sessionId);
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(second.trace.facts.verified).toBe(false);
    expect(second.reply).not.toMatch(/Terrace Tan/);
  });
  it('still opens a demo order for a signed-in guest who gives the proof', async () => {
    const app = build();
    const c = cookieOf(await json(app, '/api/auth/signup', ada));
    const r = await say(app, c, 'where is KRB-10006? aarav.mehta@example.com');
    expect(r.trace.facts.verified).toBe(false);
    const ok = await say(app, c, 'where is KRB-10006? meera.iyer@example.com');
    expect(ok.trace.facts.verified).toBe(true);
    expect(ok.reply).toMatch(/in transit/i);
  });
});
