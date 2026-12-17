import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { hashPassword } from '../src/auth/password.js';
import { NOW, makeApp } from './helpers.js';
import type { MemoryApp } from '../src/node/bootstrap.js';
import { extractRules } from '../src/support/extract.js';
import { Catalogue } from '../src/shop/catalogue.js';
import { products } from '../src/data.js';

const accepts = (t: string) => extractRules(t, { pending: [], catalogue: new Catalogue(products) }).accepts;

let mem: MemoryApp;
const build = () => createApp({ runtime: async () => ({ agent: mem.agent, deps: mem.deps, mode: mem.mode, warnings: mem.warnings }), config: () => readConfig({ SESSION_SECRET: 'test-secret' }), now: () => NOW });
type App = ReturnType<typeof build>;
const call = (app: App, path: string, body?: unknown, cookie?: string, method = body === undefined ? 'GET' : 'POST') =>
  app.request(path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0];

const ada = { name: 'Ada Lovelace', email: 'ada@example.com', phone: '+91 98111 22233', password: 'analytical engine' };
const bob = { name: 'Bob Marley', email: 'bob@example.com', phone: '+91 98222 33344', password: 'one love one heart' };
const cart = { items: [{ productId: 'halden-suede-terrace-tan', size: '8', qty: 1 }], pincode: '560001', payment: 'upi' };

async function signup(app: App, who: typeof ada) { return cookieOf(await call(app, '/api/auth/signup', who)); }
/** A support agent is made out-of-band (the add-agent script), never by signing up. */
async function agentCookie(app: App) {
  await mem.deps.store.createUser({ id: crypto.randomUUID(), email: 'agent@kerb.example', name: 'Priya Sharma', phone: '0000000000', createdAt: NOW.toISOString(), pw: await hashPassword('agent password 1', 1000), role: 'agent' });
  // hashPassword with 1000 rounds differs from the 100000 the login uses, so sign in through the real endpoint with a real hash.
  const u = (await mem.deps.store.getUserByEmail('agent@kerb.example'))!;
  u.pw = await hashPassword('agent password 1');
  await mem.deps.store.updateUser(u);
  return cookieOf(await call(app, '/api/auth/login', { email: 'agent@kerb.example', password: 'agent password 1' }));
}
async function order(app: App, cookie: string) { return ((await (await call(app, '/api/checkout', cart, cookie)).json()) as any).order.id as string; }

beforeEach(async () => { mem = await makeApp(); });

describe('tickets a customer raises', () => {
  it('needs a sign-in', async () => {
    const app = build();
    expect((await call(app, '/api/me/tickets')).status).toBe(401);
    expect((await call(app, '/api/me/tickets', { topic: 'Payment', message: 'hello there' })).status).toBe(401);
  });

  it('opens a ticket straight to the team, tied to the customer\'s own order, and lists it', async () => {
    const app = build(); const c = await signup(app, ada); const id = await order(app, c);
    const r = await call(app, '/api/me/tickets', { topic: 'Damaged or wrong pair', message: 'The left shoe has a torn lining.', orderId: id }, c);
    expect(r.status).toBe(201);
    const t = ((await r.json()) as any).ticket;
    expect(t).toMatchObject({ id: 'ESC-0001', status: 'open', orderId: id, source: 'form', subject: 'Damaged or wrong pair' });
    expect(t.messages).toHaveLength(1);
    const list = (await (await call(app, '/api/me/tickets', undefined, c)).json()) as any;
    expect(list.tickets.map((x: any) => x.id)).toEqual(['ESC-0001']);
    expect(list.unread).toBe(0);
  });

  it('refuses an order that is not on the account, and invalid text', async () => {
    const app = build(); const a = await signup(app, ada); const b = await signup(app, bob);
    const bobsOrder = await order(app, b);
    expect((await call(app, '/api/me/tickets', { topic: 'Payment', message: 'my order', orderId: bobsOrder }, a)).status).toBe(422);
    expect((await call(app, '/api/me/tickets', { topic: 'Payment', message: 'x' }, a)).status).toBe(422);
    expect((await call(app, '/api/me/tickets', { topic: 'Not a topic', message: 'hello there' }, a)).status).toBe(422);
  });

  it('limits how many tickets one person opens in an hour', async () => {
    const app = build(); const c = await signup(app, ada);
    for (let i = 0; i < 5; i++) expect((await call(app, '/api/me/tickets', { topic: 'Account', message: `question number ${i}` }, c)).status).toBe(201);
    expect((await call(app, '/api/me/tickets', { topic: 'Account', message: 'one more question' }, c)).status).toBe(429);
  });

  it('keeps one customer\'s tickets from another, even when the id is right', async () => {
    const app = build(); const a = await signup(app, ada); const b = await signup(app, bob);
    await call(app, '/api/me/tickets', { topic: 'Payment', message: 'charged twice on my card' }, a);
    expect((await call(app, '/api/me/tickets/ESC-0001', undefined, b)).status).toBe(404);
    expect((await call(app, '/api/me/tickets/ESC-0001/reply', { text: 'hello there' }, b)).status).toBe(404);
    expect((((await (await call(app, '/api/me/tickets', undefined, b)).json()) as any).tickets)).toHaveLength(0);
    expect((await call(app, '/api/me/tickets/..%2Fsecret', undefined, a)).status).toBe(404);
  });
});

describe('the assistant hands over to a person', () => {
  it('creates a ticket owned by the signed-in customer, carrying the whole conversation, and does not open a second one', async () => {
    const app = build(); const c = await signup(app, ada); const id = await order(app, c);
    const say = async (message: string, sessionId?: string) => (await (await call(app, '/api/chat', { message, sessionId }, c)).json()) as any;
    const a = await say(`my pair from ${id} arrived damaged`);
    const b = await say('I want to talk to a human', a.sessionId);
    expect(b.route).toBe('escalation');
    expect(b.reply).toContain('Your tickets');
    const t = (await mem.deps.store.listTicketsForUser((await (await call(app, '/api/me', undefined, c)).json() as any).user.id))[0];
    expect(t).toMatchObject({ id: 'ESC-0001', source: 'assistant', status: 'open', orderId: id });
    expect(t.messages!.some((m) => m.from === 'customer' && /damaged/.test(m.text))).toBe(true);
    expect(t.messages!.some((m) => m.from === 'assistant')).toBe(true);
    const c2 = await say('please get a person, I need a human now', a.sessionId);
    expect(c2.reply).toMatch(/already with our team as case \*\*ESC-0001\*\*/);
    expect(await mem.deps.store.listTickets()).toHaveLength(1);
  });

  it('a signed-out customer still gets a ticket, but nobody can open it on the site', async () => {
    const app = build();
    const r = (await (await call(app, '/api/chat', { message: 'cancel my order KRB-10008 sara.khan@example.com' })).json()) as any;
    await call(app, '/api/chat', { message: 'I want to talk to a human', sessionId: r.sessionId });
    const [t] = await mem.deps.store.listTickets();
    expect(t.userId).toBeUndefined();
    const c = await signup(app, ada);
    expect((await call(app, `/api/me/tickets/${t.id}`, undefined, c)).status).toBe(404);
  });
});

describe('the support desk', () => {
  it('is closed to signed-out visitors and to ordinary customers, who cannot make themselves staff', async () => {
    const app = build(); const c = await signup(app, ada);
    expect((await call(app, '/api/staff/tickets')).status).toBe(401);
    expect((await call(app, '/api/staff/tickets', undefined, c)).status).toBe(403);
    expect((await call(app, '/api/staff/tickets/ESC-0001/reply', { text: 'hello there' }, c)).status).toBe(403);
    const me = (await (await call(app, '/api/me', undefined, c)).json()) as any;
    expect(me.user.staff).toBe(false);
    // sign-up ignores a "role" field
    const sneaky = await call(app, '/api/auth/signup', { ...bob, role: 'agent' });
    expect(((await sneaky.json()) as any).user.staff).toBe(false);
  });

  it('shows an agent the queue, the thread and the order, and lets them answer and resolve', async () => {
    const app = build(); const c = await signup(app, ada); const id = await order(app, c); const s = await agentCookie(app);
    await call(app, '/api/me/tickets', { topic: 'Damaged or wrong pair', message: 'The left shoe has a torn lining.', orderId: id }, c);

    const me = (await (await call(app, '/api/me', undefined, s)).json()) as any;
    expect(me.user.staff).toBe(true);
    const q = (await (await call(app, '/api/staff/tickets?status=open', undefined, s)).json()) as any;
    expect(q.counts).toEqual({ open: 1, answered: 0, resolved: 0 });
    expect(q.tickets[0]).toMatchObject({ id: 'ESC-0001', customer: 'Ada Lovelace' });

    const d = (await (await call(app, '/api/staff/tickets/ESC-0001', undefined, s)).json()) as any;
    expect(d.order.id).toBe(id);
    expect(d.ticket.email).toBe('ada@example.com');

    const reply = await call(app, '/api/staff/tickets/ESC-0001/reply', { text: 'Sorry about that. Please send two photos of the lining.' }, s);
    expect(reply.status).toBe(200);
    const t1 = ((await reply.json()) as any).ticket;
    expect(t1.status).toBe('answered');
    expect(t1.messages.at(-1)).toMatchObject({ from: 'staff', name: 'Priya' });

    // the customer sees the reply, flagged as new
    const list = (await (await call(app, '/api/me/tickets', undefined, c)).json()) as any;
    expect(list.unread).toBe(1);
    const mine = (await (await call(app, '/api/me/tickets/ESC-0001', undefined, c)).json()) as any;
    expect(mine.ticket.messages.map((m: any) => m.from)).toEqual(['customer', 'staff']);
    expect(mine.ticket).not.toHaveProperty('summary');

    // the customer writes back: it returns to the team's open queue
    const back = ((await (await call(app, '/api/me/tickets/ESC-0001/reply', { text: 'Photos attached in my email.' }, c)).json()) as any).ticket;
    expect(back.status).toBe('open');

    // the agent answers and closes it; a later customer reply reopens it
    const done = ((await (await call(app, '/api/staff/tickets/ESC-0001/reply', { text: 'Replacement approved.', resolve: true }, s)).json()) as any).ticket;
    expect(done.status).toBe('resolved');
    const re = ((await (await call(app, '/api/me/tickets/ESC-0001/reply', { text: 'It has not arrived yet.' }, c)).json()) as any).ticket;
    expect(re.status).toBe('open');
    const closed = ((await (await call(app, '/api/staff/tickets/ESC-0001/status', { status: 'resolved' }, s)).json()) as any).ticket;
    expect(closed.status).toBe('resolved');
  });

  it('shows the agent what the assistant gathered on a handed-over ticket', async () => {
    const app = build(); const c = await signup(app, ada); const id = await order(app, c); const s = await agentCookie(app);
    const a = (await (await call(app, '/api/chat', { message: `my pair from ${id} arrived damaged` }, c)).json()) as any;
    await call(app, '/api/chat', { message: 'speak to a human please', sessionId: a.sessionId }, c);
    const d = (await (await call(app, '/api/staff/tickets/ESC-0001', undefined, s)).json()) as any;
    expect(d.ticket.reason).toMatch(/speak to a person/);
    expect(d.ticket.summary.join('\n')).toContain(id);
    expect(d.ticket.signedIn).toBe(true);
  });

  it('answers 404 for an unknown or malformed ticket id', async () => {
    const app = build(); const s = await agentCookie(app);
    expect((await call(app, '/api/staff/tickets/ESC-9999', undefined, s)).status).toBe(404);
    expect((await call(app, '/api/staff/tickets/x', undefined, s)).status).toBe(404);
    expect((await call(app, '/api/staff/tickets/ESC-9999/reply', { text: 'hello there' }, s)).status).toBe(404);
  });
});

describe('picking up the last chat', () => {
  it('returns the signed-in customer\'s latest conversation, and only theirs', async () => {
    const app = build(); const a = await signup(app, ada); const b = await signup(app, bob);
    expect(((await (await call(app, '/api/me/chat', undefined, a)).json()) as any).chat).toBeNull();
    const r = (await (await call(app, '/api/chat', { message: 'which sneakers are under 9000?' }, a)).json()) as any;
    const resume = ((await (await call(app, '/api/me/chat', undefined, a)).json()) as any).chat;
    expect(resume.sessionId).toBe(r.sessionId);
    expect(resume.messages[0]).toEqual({ role: 'user', text: 'which sneakers are under 9000?' });
    expect(((await (await call(app, '/api/me/chat', undefined, b)).json()) as any).chat).toBeNull();
    expect((await call(app, '/api/me/chat')).status).toBe(401);
  });
});

describe('saying yes in different words', () => {
  it.each(['I want to accept', 'i would like to accept the refund', "let's go ahead", 'I accept', 'take the replacement'])('%s counts as accepting', (t) => {
    expect(accepts(t)).toBe(true);
  });
  it.each(["I don't accept that", 'I do not want to accept it', 'no'])('%s does not', (t) => {
    expect(accepts(t)).toBeFalsy();
  });
});
