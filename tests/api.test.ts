import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig, type EnvVars } from '../src/config.js';
import { NOW, makeApp } from './helpers.js';
import type { MemoryApp } from '../src/node/bootstrap.js';

let mem: MemoryApp;
const build = (env: EnvVars = {}) => createApp({
  runtime: async () => ({ agent: mem.agent, deps: mem.deps, mode: mem.mode, warnings: mem.warnings }),
  config: () => readConfig(env),
  now: () => NOW,
});
type App = ReturnType<typeof build>;
const accounts = new WeakMap<App, string>();
/** Creates (once per app) the test buyer's account through the real signup route and returns its login cookie. */
export async function cookieFor(app: App): Promise<string> {
  let c = accounts.get(app);
  if (!c) {
    const r = await app.request('/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...buyer, password: 'correct horse battery' }) });
    c = (r.headers.get('set-cookie') ?? '').split(';')[0];
    accounts.set(app, c);
  }
  return c;
}
// Checkout needs a signed-in customer, so the helper signs the test buyer in for it unless a test passes its own cookie.
const post = async (app: App, path: string, body: unknown, headers: Record<string, string> = {}) => {
  const h: Record<string, string> = { 'content-type': 'application/json', ...headers };
  if (path === '/api/checkout' && !('cookie' in h)) h.cookie = await cookieFor(app);
  return app.request(path, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) });
};

beforeEach(async () => { mem = await makeApp(); });

export const buyer = { name: 'Test Buyer', email: 'test.buyer@example.com', phone: '+91 98765 43210' };
const cart = (productId: string, size?: string, qty = 1) => ({ items: [{ productId, size, qty }], customer: buyer, pincode: '560001', payment: 'upi' as const });

describe('health and plumbing', () => {
  it('reports what is running', async () => {
    const r = await build().request('/api/health');
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, store: 'memory', chunks: 142, denseSearch: true });
  });

  it('reports 503 with the reason when the runtime cannot start', async () => {
    const app = createApp({ runtime: async () => { throw new Error('Supabase is not configured'); }, config: () => readConfig({}) });
    const r = await app.request('/api/health');
    expect(r.status).toBe(503);
    expect((await r.json() as any).error).toMatch(/not configured/);
  });

  it('never caches an API answer, and unknown API paths are a JSON 404', async () => {
    const r = await build().request('/api/products');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    const nf = await build().request('/api/nope');
    expect(nf.status).toBe(404);
    expect(await nf.json()).toEqual({ error: 'not_found' });
  });
});

describe('/api/chat', () => {
  it('answers, and keeps the conversation going with the session id', async () => {
    const app = build();
    const a = await (await post(app, '/api/chat', { message: 'The pair arrived damaged. KRB-10001 aarav.mehta@example.com' })).json() as any;
    expect(a.reply).toMatch(/72-hour window/);
    const b = await (await post(app, '/api/chat', { sessionId: a.sessionId, message: 'replacement' })).json() as any;
    expect(b.sessionId).toBe(a.sessionId);
    expect(b.reply).toMatch(/registered/);
  });

  it('rejects an empty, oversized or malformed body', async () => {
    const app = build();
    expect((await post(app, '/api/chat', { message: '   ' })).status).toBe(400);
    expect((await post(app, '/api/chat', { message: 'x'.repeat(1501) })).status).toBe(400);
    expect((await post(app, '/api/chat', 'not json')).status).toBe(400);
    expect((await post(app, '/api/chat', { message: 'hi', sessionId: '../etc/passwd' })).status).toBe(400);
  });

  it('rate-limits one client without affecting another', async () => {
    const app = build({ CHAT_RATE_PER_MINUTE: '3' });
    const send = (ip: string) => post(app, '/api/chat', { message: 'hello' }, { 'cf-connecting-ip': ip });
    expect([(await send('1.1.1.1')).status, (await send('1.1.1.1')).status, (await send('1.1.1.1')).status]).toEqual([200, 200, 200]);
    const blocked = await send('1.1.1.1');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect((await send('2.2.2.2')).status).toBe(200);
  });

  it('turns an internal failure into a calm 503 with no stack trace', async () => {
    const app = createApp({ runtime: async () => ({ agent: { handle: async () => { throw new Error('db exploded at /secret/path'); } } as never, deps: mem.deps, mode: mem.mode, warnings: [] }), config: () => readConfig({}) });
    const r = await post(app, '/api/chat', { message: 'hi' });
    expect(r.status).toBe(503);
    const text = await r.text();
    expect(text).not.toContain('exploded');
    expect(text).not.toContain('/secret/path');
  });

  it('says so when the knowledge base is empty, instead of answering from nothing', async () => {
    const app = createApp({ runtime: async () => ({ agent: mem.agent, deps: mem.deps, mode: { ...mem.mode, chunks: 0 }, warnings: [] }), config: () => readConfig({}) });
    const r = await post(app, '/api/chat', { message: 'how long does a refund take' });
    expect(r.status).toBe(503);
    expect(((await r.json()) as any).error).toBe('not_ready');
  });
});

describe('catalogue and pin codes', () => {
  it('serves every product with six angles, EMI and the stock the assistant reads', async () => {
    const { products } = await (await build().request('/api/products')).json() as any;
    expect(products).toHaveLength(23);
    const p = products.find((x: any) => x.id === 'halden-court-low-pine-white');
    expect(p.images.map((i: any) => i.angle)).toEqual(['lateral', 'medial', 'top', 'heel', 'toe', 'sole']);
    expect(p.emi).toBe(833);
    expect(p.sizes['9']).toBeGreaterThan(0);
  });
  it('404s an unknown product', async () => expect((await build().request('/api/products/nope')).status).toBe(404));
  it('checks a pin code', async () => {
    expect(await (await build().request('/api/pincode/411045')).json()).toMatchObject({ valid: true, nowAvailable: true, city: 'Pune' });
    expect(await (await build().request('/api/pincode/abc')).json()).toMatchObject({ valid: false });
  });
});

describe('/api/checkout', () => {
  it('creates a real order that the assistant can then see and act on', async () => {
    const app = build();
    const r = await post(app, '/api/checkout', cart('halden-suede-terrace-tan', '8'));
    expect(r.status).toBe(201);
    const { order } = await r.json() as any;
    expect(order.id).toBe('KRB-10100');
    expect(order.campaign).toBe('year-end-2026'); // placed inside the Year-End Sale
    // The order is saved against the account, so only that account can open it: an email typed by a stranger is not enough.
    const stranger = await (await post(app, '/api/chat', { message: `cancel my order ${order.id}, email test.buyer@example.com` })).json() as any;
    expect(stranger.reply).toMatch(/don't match/);
    const chat = await (await post(app, '/api/chat', { message: `cancel my order ${order.id}` }, { cookie: await cookieFor(app) })).json() as any;
    expect(chat.reply).toMatch(/delivered/i);
    expect(chat.trace.facts).toMatchObject({ signedIn: true, orderId: order.id, verified: true, orderStatus: 'delivered' });
  });

  it('hands out increasing order ids', async () => {
    const app = build();
    const a = (await (await post(app, '/api/checkout', cart('halden-suede-terrace-tan', '8'))).json() as any).order.id;
    const b = (await (await post(app, '/api/checkout', cart('halden-suede-terrace-tan', '9'))).json() as any).order.id;
    expect([a, b]).toEqual(['KRB-10100', 'KRB-10101']);
  });

  it('validates the form', async () => {
    const app = build();
    expect((await post(app, '/api/checkout', { ...cart('halden-suede-terrace-tan', '8'), pincode: '12' })).status).toBe(422);
    expect((await post(app, '/api/checkout', { items: [], customer: buyer, pincode: '560001', payment: 'upi' })).status).toBe(422);
    const bad = await post(app, '/api/checkout', cart('halden-suede-terrace-tan', '15'));
    expect(bad.status).toBe(422);
    expect(((await bad.json()) as any).message).toMatch(/does not come in UK 15/);
    expect((await post(app, '/api/checkout', cart('no-such-pair', '8'))).status).toBe(422);
  });

  it('applies the welcome coupon only where the policy says it applies', async () => {
    const app = build();
    const ok = (await (await post(app, '/api/checkout', { ...cart('halden-suede-terrace-tan', '8'), coupon: 'kerb500' })).json() as any).order;
    expect(ok.total).toBe(8499);
    expect(ok.coupon).toEqual({ code: 'KERB500', discount: 500 });
    const cheap = await post(app, '/api/checkout', { ...cart('kerb-care-kit', 'One size'), coupon: 'KERB500' });
    expect(((await cheap.json()) as any).message).toMatch(/₹5,000 or more/);
    const box = await post(app, '/api/checkout', { ...cart('kerb-surprise-box-silver', '8'), coupon: 'KERB500' });
    expect(((await box.json()) as any).message).toMatch(/Surprise Boxes or Final Sale/);
    const fake = await post(app, '/api/checkout', { ...cart('halden-suede-terrace-tan', '8'), coupon: 'FREE' });
    expect(((await fake.json()) as any).message).toMatch(/not valid/);
  });

  it('enforces EMI and COD rules', async () => {
    const app = build();
    const emi = await post(app, '/api/checkout', { ...cart('kerb-care-kit', 'One size'), payment: 'emi' });
    expect(((await emi.json()) as any).message).toMatch(/₹3,000/);
    const cod = await post(app, '/api/checkout', { ...cart('halden-suede-terrace-tan', '8'), payment: 'cod', pincode: '194101' });
    expect(((await cod.json()) as any).message).toMatch(/not available at this pin code/);
    const okCod = (await (await post(app, '/api/checkout', { ...cart('halden-suede-terrace-tan', '8'), payment: 'cod' })).json() as any).order;
    expect(okCod.codAdvance).toBe(1349.85);
  });

  it('starts a Surprise Box window at checkout, and a Kerb Now pair only travels Now where Now exists', async () => {
    const app = build();
    await post(app, '/api/checkout', cart('kerb-surprise-box-silver', '8'));
    const box = await mem.store.getOrder('KRB-10100');
    expect(box?.revealedAt).toBe(box?.placedAt);
    await post(app, '/api/checkout', { ...cart('halden-court-low-pine-white', '9'), pincode: '560001' }); // Bengaluru: Now exists
    await post(app, '/api/checkout', { ...cart('halden-court-low-pine-white', '9'), pincode: '600001' }); // Chennai: it does not
    expect((await mem.store.getOrder('KRB-10101'))?.items[0].delivery).toBe('now');
    expect((await mem.store.getOrder('KRB-10102'))?.items[0].delivery).toBe('standard');
  });

  it('shares a coupon across items in proportion, to the paisa', async () => {
    const app = build();
    const body = { items: [{ productId: 'halden-suede-terrace-tan', size: '8', qty: 1 }, { productId: 'voltra-aero-knit-grey', size: '8', qty: 1 }], customer: buyer, pincode: '560001', payment: 'upi', coupon: 'KERB500' };
    const { order } = await (await post(app, '/api/checkout', body)).json() as any;
    expect(order.items.reduce((a: number, i: any) => a + i.price, 0)).toBe(order.total);
    expect(order.total).toBe(8999 + 9999 - 500);
  });

  it('rate-limits order creation', async () => {
    const app = build({ CHECKOUT_RATE_PER_MINUTE: '2' });
    const go = () => post(app, '/api/checkout', cart('halden-suede-terrace-tan', '8'), { 'cf-connecting-ip': '9.9.9.9' });
    expect([(await go()).status, (await go()).status, (await go()).status]).toEqual([201, 201, 429]);
  });
});

describe('/api/orders/lookup', () => {
  it('needs the order id and proof, and says the same thing for a wrong order and a wrong proof', async () => {
    const app = build();
    const wrongProof = await post(app, '/api/orders/lookup', { id: 'KRB-10001', email: 'x@example.com' });
    const noOrder = await post(app, '/api/orders/lookup', { id: 'KRB-99999', email: 'x@example.com' });
    expect(wrongProof.status).toBe(404);
    expect(await wrongProof.json()).toEqual(await noOrder.json());
    const ok = await (await post(app, '/api/orders/lookup', { id: 'krb-10001', last4: '4821' })).json() as any;
    expect(ok.order.status).toBe('Delivered');
    expect(JSON.stringify(ok)).not.toContain('aarav.mehta'); // no email or phone ever comes back
  });
  it('slows down guessing', async () => {
    const app = build();
    let last = 0;
    for (let i = 0; i < 10; i++) last = (await post(app, '/api/orders/lookup', { id: 'KRB-10001', last4: String(1000 + i) }, { 'cf-connecting-ip': '5.5.5.5' })).status;
    expect(last).toBe(429);
  });
});

describe('demo orders', () => {
  it('lists the scenarios with the proof to use, and re-anchors them to now', async () => {
    const r = await (await build().request('/api/demo/orders')).json() as any;
    expect(r.orders).toHaveLength(19);
    expect(r.orders[0]).toMatchObject({ id: 'KRB-10001', email: 'aarav.mehta@example.com', phoneLast4: '4821' });
  });
  it('puts an order back the way it started when reset', async () => {
    const app = build();
    const chat = async (m: string, sid?: string) => (await (await post(app, '/api/chat', { message: m, sessionId: sid })).json() as any);
    const a = await chat('cancel my order KRB-10007 arjun.verma@example.com');
    await chat('accept', a.sessionId);
    expect((await mem.store.getOrder('KRB-10007'))?.status).toBe('cancelled');
    expect((await post(app, '/api/demo/reset', {})).status).toBe(200);
    expect((await mem.store.getOrder('KRB-10007'))?.status).toBe('placed');
  });
  it('never touches a real checkout order', async () => {
    const app = build();
    await post(app, '/api/checkout', cart('halden-suede-terrace-tan', '8'));
    await post(app, '/api/demo/reset', {});
    expect((await mem.store.getOrder('KRB-10100'))?.customer.email).toBe('test.buyer@example.com');
  });
});

describe('support desk', () => {
  it('does not exist unless an admin token is configured', async () => {
    expect((await build().request('/api/admin/tickets')).status).toBe(404);
  });
  it('needs the token, and compares it safely', async () => {
    const app = build({ ADMIN_TOKEN: 'secret-token' });
    expect((await app.request('/api/admin/tickets')).status).toBe(401);
    expect((await app.request('/api/admin/tickets', { headers: { authorization: 'Bearer wrong-token!' } })).status).toBe(401);
    const ok = await app.request('/api/admin/tickets', { headers: { authorization: 'Bearer secret-token' } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ tickets: [] });
  });
});
