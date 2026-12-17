import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Context } from 'hono';
import { z } from 'zod';
import type { Config } from './config.js';
import type { Runtime } from './runtime.js';
import type { Order, Product, User } from './types.js';
import { products, serviceability } from './data.js';
import { Catalogue, ANGLES } from './shop/catalogue.js';
import { checkPincode } from './shop/serviceability.js';
import { CheckoutInput, buildOrder } from './shop/checkout.js';
import { demoOrderGuide, fulfil, verifyProof } from './shop/orders.js';
import { StoreError } from './store/supabase.js';
import { checkPassword, hashPassword } from './auth/password.js';
import { readToken, signToken } from './auth/token.js';
import { refreshDemoOrders } from './shop/demo.js';
import { statusLabel, trackingSummary } from './shop/tracking.js';
import { RateLimiter } from './util/rateLimit.js';
import { registerDeskRoutes } from './deskRoutes.js';

export interface AppOptions {
  /** Builds (or returns the cached) agent for this request's environment. */
  runtime: (env: unknown) => Promise<Runtime>;
  config: (env: unknown) => Config;
  now?: () => Date;
}

const catalogue = new Catalogue(products);

const ChatBody = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
  message: z.string().trim().min(1).max(1500),
  productId: z.string().max(80).optional(),
});

const QuoteInput = CheckoutInput.omit({ customer: true });
const PlaceInput = CheckoutInput.omit({ customer: true });

const COOKIE = 'kerb_session';
// Compared against when the email is unknown, so "no such account" takes as long as "wrong password".
const DUMMY_PW = { hash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iter: 100_000 };
const SESSION_DAYS = 30;
const Signup = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(60),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(120),
  phone: z.string().trim().regex(/^\+?[\d\s-]{10,16}$/, 'Enter a 10-digit mobile number'),
  password: z.string().min(8, 'Use at least 8 characters').max(100),
});
const Login = z.object({ email: z.string().trim().toLowerCase().email().max(120), password: z.string().min(1).max(100) });

export const userView = (u: User) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, staff: u.role === 'agent' });

const Lookup = z.object({
  id: z.string().regex(/^[A-Za-z]{2,4}-\d{3,6}$/),
  email: z.string().email().max(120).optional(),
  last4: z.string().regex(/^\d{4}$/).optional(),
}).refine((v) => v.email || v.last4, 'email or last4 required');

/** What the storefront needs about a pair. Prices and stock come from the same catalogue the assistant reads. */
export function productView(p: Product) {
  return {
    id: p.id, title: p.title, brand: p.brand, model: p.model, colorway: p.colorway, category: p.category,
    price: p.price, mrp: p.mrp, emi: catalogue.emi(p), material: p.material, fit: p.fit, tags: p.tags, description: p.description,
    sizes: p.sizes, delivery: p.delivery, personalized: !!p.personalized, finalSale: !!p.finalSale, surpriseBox: !!p.surpriseBox,
    sizeExchange: p.sizeExchange, release: p.release, backdrop: p.art.backdrop, swatch: [p.art.upper, p.art.overlay, p.art.accent],
    // Real photographs win; otherwise the generated drawings, one per angle.
    images: p.images?.length ? p.images : ANGLES.map((angle) => ({ angle, src: `/art/${p.id}/${angle}.svg` })),
  };
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const clientKey = (c: Context) => c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 240);

export function createApp(opts: AppOptions) {
  const app = new Hono();
  const now = () => opts.now?.() ?? new Date();
  let chatLimiter: RateLimiter | undefined, quoteLimiter: RateLimiter | undefined, checkoutLimiter: RateLimiter | undefined, lookupLimiter: RateLimiter | undefined, resetLimiter: RateLimiter | undefined, authLimiter: RateLimiter | undefined;

  app.use('/api/*', async (c, next) => {
    await next();
    c.header('cache-control', 'no-store');
    c.header('x-content-type-options', 'nosniff');
  });

  app.onError((err, c) => {
    console.error('unhandled', short(err));
    return c.json({ error: 'internal', message: 'Something went wrong on our side.' }, 500);
  });

  // Browsers always send Origin on a cross-site POST. A request from another site is refused before it can use the login cookie.
  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('origin');
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* malformed */ }
      if (host !== (c.req.header('host') ?? new URL(c.req.url).host)) return c.json({ error: 'forbidden', message: 'Cross-site request refused.' }, 403);
    }
    await next();
  });

  /** The signed-in account for this request, or null. Never throws: a broken cookie just means "signed out". */
  const currentUser = async (c: Context, rt?: Runtime): Promise<User | null> => {
    const tok = getCookie(c, COOKIE);
    if (!tok) return null;
    const p = await readToken(tok, opts.config(c.env).sessionSecret, now().getTime());
    if (!p) return null;
    try { return await (rt ?? (await opts.runtime(c.env))).deps.store.getUser(p.uid); } catch { return null; }
  };
  const startSession = async (c: Context, u: User) => {
    const exp = now().getTime() + SESSION_DAYS * 86_400_000;
    setCookie(c, COOKIE, await signToken({ uid: u.id, exp }, opts.config(c.env).sessionSecret), {
      httpOnly: true, sameSite: 'Lax', path: '/', maxAge: SESSION_DAYS * 86_400, secure: new URL(c.req.url).protocol === 'https:',
    });
  };

  // ---- health: what is configured and whether the knowledge base is usable -------------------------------
  app.get('/api/health', async (c) => {
    try {
      const rt = await opts.runtime(c.env);
      return c.json({ ok: rt.mode.chunks > 0, ...rt.mode, warnings: rt.warnings, time: now().toISOString() }, rt.mode.chunks > 0 ? 200 : 503);
    } catch (e) {
      return c.json({ ok: false, error: short(e) }, 503);
    }
  });

  // ---- the assistant -----------------------------------------------------------------------------------------
  app.post('/api/chat', async (c) => {
    const cfg = opts.config(c.env);
    chatLimiter ??= new RateLimiter(cfg.chatRate);
    if (!chatLimiter.allow(clientKey(c))) return c.json({ error: 'rate_limited', message: 'You are sending messages very quickly. Please wait a few seconds and try again.' }, 429, { 'retry-after': '10' });
    const body = ChatBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'bad_request', message: 'Send a JSON body with a "message".' }, 400);
    let rt: Runtime;
    try { rt = await opts.runtime(c.env); } catch (e) {
      console.error('runtime unavailable', short(e));
      return c.json({ error: 'not_configured', message: 'The assistant is not available right now. Please write to help@kerb.example.' }, 503);
    }
    if (!rt.mode.chunks) return c.json({ error: 'not_ready', message: 'The assistant is being set up and has no policies loaded yet.' }, 503);
    try {
      const user = await currentUser(c, rt);
      const res = await rt.agent.handle(body.data.sessionId, body.data.message, { productId: body.data.productId, user: user ? { id: user.id, name: user.name } : undefined });
      // Remember which conversation is the customer's latest, so it can be picked up again after a refresh, on another device, or after signing back in.
      if (user && res.sessionId !== body.data.sessionId) await rt.deps.store.kvPut(`lastchat:${user.id}`, res.sessionId).catch(() => undefined);
      return c.json(res);
    } catch (e) {
      console.error('chat failed', short(e));
      return c.json({ error: 'unavailable', message: 'I could not complete that just now. Please try again, or write to help@kerb.example.' }, 503);
    }
  });

  // ---- catalogue (bundled data: works even if the database is down) -------------------------------------------
  app.get('/api/products', (c) => c.json({ products: products.map(productView) }));
  app.get('/api/products/:id', (c) => {
    const p = catalogue.get(c.req.param('id'));
    return p ? c.json({ product: productView(p) }) : c.json({ error: 'not_found' }, 404);
  });
  app.get('/api/pincode/:pin', (c) => c.json(checkPincode(c.req.param('pin'), serviceability)));

  // ---- accounts: email + password ----------------------------------------------------------------------------
  const authGate = (c: Context) => {
    authLimiter ??= new RateLimiter(10);
    return authLimiter.allow(clientKey(c)) ? null : c.json({ error: 'rate_limited', message: 'Too many attempts. Please wait a minute and try again.' }, 429, { 'retry-after': '30' });
  };

  app.post('/api/auth/signup', async (c) => {
    const limited = authGate(c); if (limited) return limited;
    const body = Signup.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid', message: body.error.issues[0]?.message ?? 'Please check the form.', field: body.error.issues[0]?.path.join('.') }, 422);
    let rt: Runtime;
    try { rt = await opts.runtime(c.env); } catch { return c.json({ error: 'not_configured', message: 'Accounts are not available right now.' }, 503); }
    const user: User = { id: crypto.randomUUID(), email: body.data.email, name: body.data.name, phone: body.data.phone, createdAt: now().toISOString(), pw: await hashPassword(body.data.password) };
    let created: boolean;
    try { created = await rt.deps.store.createUser(user); }
    catch (e) { if (e instanceof StoreError) { console.error('signup failed', short(e)); return c.json({ error: 'unavailable', message: 'Accounts are not available right now. Please try again in a few minutes.' }, 503); } throw e; }
    if (!created) return c.json({ error: 'exists', message: 'An account with this email already exists. Sign in instead.', field: 'email' }, 409);
    await startSession(c, user);
    return c.json({ user: userView(user) }, 201);
  });

  app.post('/api/auth/login', async (c) => {
    const limited = authGate(c); if (limited) return limited;
    const body = Login.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid', message: 'Enter your email and password.' }, 422);
    let rt: Runtime;
    try { rt = await opts.runtime(c.env); } catch { return c.json({ error: 'not_configured', message: 'Accounts are not available right now.' }, 503); }
    let user: User | null;
    try { user = await rt.deps.store.getUserByEmail(body.data.email); }
    catch (e) { if (e instanceof StoreError) { console.error('login lookup failed', short(e)); return c.json({ error: 'unavailable', message: 'Accounts are not available right now. Please try again in a few minutes.' }, 503); } throw e; }
    // An unknown email costs the same time as a wrong password, and gets the same words.
    const ok = user ? await checkPassword(body.data.password, user.pw) : (await checkPassword(body.data.password, DUMMY_PW), false);
    if (!user || !ok) return c.json({ error: 'bad_login', message: 'That email and password do not match.' }, 401);
    await startSession(c, user);
    return c.json({ user: userView(user) });
  });

  app.post('/api/auth/logout', (c) => { deleteCookie(c, COOKIE, { path: '/' }); return c.json({ ok: true }); });

  app.get('/api/me', async (c) => {
    const u = await currentUser(c);
    return c.json({ user: u ? userView(u) : null });
  });

  const orderView = (o: Order) => ({
    id: o.id, status: statusLabel(o.status), items: o.items.map((i) => ({ title: i.title, size: i.size, price: i.price, productId: i.productId })), total: o.total,
    placedAt: o.placedAt, deliveredAt: o.deliveredAt, courier: o.courier, awb: o.awb, events: o.events, tracking: trackingSummary(o, now()),
  });
  app.get('/api/me/orders', async (c) => {
    let rt: Runtime;
    try { rt = await opts.runtime(c.env); } catch { return c.json({ error: 'not_configured' }, 503); }
    const u = await currentUser(c, rt);
    if (!u) return c.json({ error: 'login_required', message: 'Please sign in to see your orders.' }, 401);
    return c.json({ orders: (await rt.deps.store.listOrdersForUser(u.id, 30)).map(orderView) });
  });

  // ---- checkout (signed-in customers only: the order is saved against the account) ------------------------------
  app.post('/api/checkout', async (c) => {
    const cfg = opts.config(c.env);
    checkoutLimiter ??= new RateLimiter(cfg.checkoutRate);
    if (!checkoutLimiter.allow(clientKey(c))) return c.json({ error: 'rate_limited', message: 'Too many orders from this connection. Please wait a minute.' }, 429, { 'retry-after': '30' });
    const body = PlaceInput.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid', message: body.error.issues[0]?.message ?? 'Please check the form.', field: body.error.issues[0]?.path.join('.') }, 422);
    let rt: Runtime;
    try { rt = await opts.runtime(c.env); } catch { return c.json({ error: 'not_configured', message: 'Checkout is not available right now.' }, 503); }
    const user = await currentUser(c, rt);
    if (!user) return c.json({ error: 'login_required', message: 'Please sign in to place an order.' }, 401);
    const result = await buildOrder({ ...body.data, customer: { name: user.name, email: user.email, phone: user.phone } }, () => rt.deps.store.nextId('KRB'), { catalogue, serviceability, now: now() });
    if (!result.ok) return c.json({ error: 'rejected', message: result.error }, 422);
    const o = fulfil({ ...result.order, userId: user.id }, now());
    await rt.deps.store.putOrder(o);
    return c.json({
      order: { id: o.id, total: o.total, items: o.items.map((i) => ({ title: i.title, size: i.size, price: i.price })), paymentMethod: o.paymentMethod, codAdvance: o.codAdvance, coupon: o.coupon, campaign: o.campaign, placedAt: o.placedAt, status: statusLabel(o.status), deliveredAt: o.deliveredAt },
      note: 'This is a demo store: no payment was taken, and delivery is fast-forwarded, so the order already shows as delivered. It is saved to your account, and the assistant can see it when you are signed in.',
    }, 201);
  });

  // ---- checkout quote: the real rules applied to a cart, so the bag shows exactly what checkout will charge ------
  app.post('/api/checkout/quote', async (c) => {
    quoteLimiter ??= new RateLimiter(60);
    if (!quoteLimiter.allow(clientKey(c))) return c.json({ error: 'rate_limited', message: 'Please wait a few seconds.' }, 429, { 'retry-after': '10' });
    const body = QuoteInput.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'invalid', message: body.error.issues[0]?.message ?? 'Please check the form.', field: body.error.issues[0]?.path.join('.') }, 422);
    const placeholder = { name: 'Quote', email: 'quote@example.com', phone: '0000000000' };
    const result = await buildOrder({ ...body.data, customer: placeholder }, async () => 'KRB-QUOTE', { catalogue, serviceability, now: now() });
    if (!result.ok) return c.json({ error: 'rejected', message: result.error }, 422);
    const o = result.order;
    return c.json({ quote: {
      subtotal: o.total + (o.coupon?.discount ?? 0), discount: o.coupon?.discount ?? 0, total: o.total, coupon: o.coupon?.code, codAdvance: o.codAdvance, campaign: o.campaign,
      items: o.items.map((i) => ({ title: i.title, size: i.size, price: i.price, delivery: i.delivery })),
    } });
  });

  // ---- order lookup (needs the order ID plus the email or the last 4 digits of the phone) -----------------------
  app.post('/api/orders/lookup', async (c) => {
    lookupLimiter ??= new RateLimiter(8);
    if (!lookupLimiter.allow(clientKey(c))) return c.json({ error: 'rate_limited' }, 429, { 'retry-after': '30' });
    const body = Lookup.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'bad_request', message: 'Enter your order ID and the email or last 4 digits of the phone on the order.' }, 400);
    let rt: Runtime;
    try { rt = await opts.runtime(c.env); } catch { return c.json({ error: 'not_configured' }, 503); }
    const order = await rt.deps.store.getOrder(body.data.id);
    // An order that belongs to an account opens only for that account. Orders without one (the demo orders) open with email or phone proof.
    const me = order?.userId ? await currentUser(c, rt) : null;
    const allowed = order ? (order.userId ? me?.id === order.userId : verifyProof(order, { email: body.data.email, last4: body.data.last4 })) : false;
    if (!order || !allowed) return c.json({ error: 'not_found', message: 'Those details do not match an order. Check the ID and the email or phone digits.' }, 404);
    const t = trackingSummary(order, now());
    return c.json({
      order: { id: order.id, status: statusLabel(order.status), items: order.items.map((i) => ({ title: i.title, size: i.size, price: i.price })), total: order.total, placedAt: order.placedAt, courier: order.courier, awb: order.awb, events: order.events },
      tracking: t,
    });
  });

  // ---- demo orders: fictional orders in different situations, re-anchored to "now" ---------------------------
  app.get('/api/demo/orders', async (c) => {
    let rt: Runtime;
    try { rt = await opts.runtime(c.env); } catch { return c.json({ orders: demoOrderGuide(), reseeded: false, available: false }); }
    const r = await refreshDemoOrders(rt.deps.store, rt.deps.catalogue, now()).catch(() => ({ reseeded: false, seededAt: '' }));
    return c.json({ orders: demoOrderGuide(), ...r, available: true });
  });
  app.post('/api/demo/reset', async (c) => {
    resetLimiter ??= new RateLimiter(4);
    if (!resetLimiter.allow(clientKey(c))) return c.json({ error: 'rate_limited' }, 429);
    let rt: Runtime;
    try { rt = await opts.runtime(c.env); } catch { return c.json({ error: 'not_configured' }, 503); }
    return c.json(await refreshDemoOrders(rt.deps.store, rt.deps.catalogue, now(), true));
  });

  // ---- support desk: what the assistant created. Disabled unless ADMIN_TOKEN is set ------------------------------
  const admin = async (c: Context): Promise<Runtime | Response> => {
    const token = opts.config(c.env).adminToken;
    if (!token) return c.json({ error: 'not_found' }, 404);
    const got = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!got || !safeEqual(got, token)) return c.json({ error: 'unauthorized' }, 401);
    try { return await opts.runtime(c.env); } catch { return c.json({ error: 'not_configured' }, 503); }
  };
  app.get('/api/admin/tickets', async (c) => { const rt = await admin(c); return rt instanceof Response ? rt : c.json({ tickets: await rt.deps.store.listTickets(100) }); });
  app.get('/api/admin/requests', async (c) => { const rt = await admin(c); return rt instanceof Response ? rt : c.json({ requests: await rt.deps.store.listRequests(100) }); });
  app.get('/api/admin/orders', async (c) => { const rt = await admin(c); return rt instanceof Response ? rt : c.json({ orders: await rt.deps.store.listOrders(100) }); });

  registerDeskRoutes(app, { currentUser: (c, rt) => currentUser(c, rt), runtime: (c) => opts.runtime(c.env), now });

  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));
  return app;
}
