import type { Context, Hono } from 'hono';
import { z } from 'zod';
import type { Runtime } from './runtime.js';
import type { Ticket, TicketStatus, User } from './types.js';
import { RateLimiter } from './util/rateLimit.js';
import { MAX_TEXT, TOPICS, createFormTicket, customerReply, customerView, listView, staffReply, staffView, statusOf } from './support/tickets.js';

export interface DeskDeps {
  currentUser: (c: Context, rt?: Runtime) => Promise<User | null>;
  runtime: (c: Context) => Promise<Runtime>;
  now: () => Date;
}

const TICKET_ID = /^ESC-\d{4,7}$/;
const Text = z.string().trim().min(2, 'Write a few words').max(MAX_TEXT, `Keep it under ${MAX_TEXT} characters`);
const NewTicket = z.object({ topic: z.enum(TOPICS), message: Text, orderId: z.string().regex(/^[A-Za-z]{2,4}-\d{3,6}$/).optional() });
const Reply = z.object({ text: Text });
const StaffReply = z.object({ text: Text, resolve: z.boolean().optional() });
const StaffStatus = z.object({ status: z.enum(['open', 'resolved']) });

const STATUSES: TicketStatus[] = ['open', 'answered', 'resolved'];

/** Tickets for customers, the support desk for staff, and "continue my last chat". */
export function registerDeskRoutes(app: Hono, d: DeskDeps) {
  const createLimiter = new RateLimiter(5, 3_600_000);
  const replyLimiter = new RateLimiter(30);

  /** Resolves the runtime and the signed-in user; answers 401/503 itself when it cannot. */
  const who = async (c: Context, role: 'customer' | 'agent'): Promise<{ rt: Runtime; user: User } | Response> => {
    let rt: Runtime;
    try { rt = await d.runtime(c); } catch { return c.json({ error: 'not_configured', message: 'This is not available right now.' }, 503); }
    const user = await d.currentUser(c, rt);
    if (!user) return c.json({ error: 'unauthorized', message: 'Sign in first.' }, 401);
    if (role === 'agent' && user.role !== 'agent') return c.json({ error: 'forbidden', message: 'This area is for Kerb support staff.' }, 403);
    return { rt, user };
  };
  const bad = (c: Context, e: z.ZodError) => c.json({ error: 'validation', message: e.issues[0]?.message ?? 'Check what you wrote.', field: String(e.issues[0]?.path[0] ?? '') }, 422);

  // ---- customer ------------------------------------------------------------------------------------------------
  app.get('/api/me/tickets', async (c) => {
    const r = await who(c, 'customer'); if (r instanceof Response) return r;
    const tickets = await r.rt.deps.store.listTicketsForUser(r.user.id, 100);
    return c.json({ tickets: tickets.map(listView), topics: TOPICS, unread: tickets.filter((t) => statusOf(t) === 'answered').length });
  });

  app.get('/api/me/tickets/:id', async (c) => {
    const r = await who(c, 'customer'); if (r instanceof Response) return r;
    const t = await ownTicket(r, c.req.param('id'));
    return t ? c.json({ ticket: customerView(t) }) : c.json({ error: 'not_found', message: 'No such ticket on your account.' }, 404);
  });

  app.post('/api/me/tickets', async (c) => {
    const r = await who(c, 'customer'); if (r instanceof Response) return r;
    if (!createLimiter.allow(r.user.id)) return c.json({ error: 'rate_limited', message: 'You have opened several tickets in the last hour. Please add to an existing one, or wait a little.' }, 429);
    const body = NewTicket.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return bad(c, body.error);
    let order;
    if (body.data.orderId) {
      order = await r.rt.deps.store.getOrder(body.data.orderId.toUpperCase());
      if (!order || order.userId !== r.user.id) return c.json({ error: 'validation', message: 'That order is not on your account.', field: 'orderId' }, 422);
    }
    const t = await createFormTicket(r.rt.deps.store, r.user, order ?? undefined, body.data.topic, body.data.message, d.now().toISOString());
    return c.json({ ticket: customerView(t) }, 201);
  });

  app.post('/api/me/tickets/:id/reply', async (c) => {
    const r = await who(c, 'customer'); if (r instanceof Response) return r;
    if (!replyLimiter.allow(r.user.id)) return c.json({ error: 'rate_limited', message: 'Slow down a little.' }, 429);
    const body = Reply.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return bad(c, body.error);
    const t = await ownTicket(r, c.req.param('id'));
    if (!t) return c.json({ error: 'not_found', message: 'No such ticket on your account.' }, 404);
    const next = customerReply(t, body.data.text, d.now().toISOString());
    await r.rt.deps.store.putTicket(next);
    return c.json({ ticket: customerView(next) });
  });

  /** The last conversation with the assistant, so it can be picked up on any device after a refresh or a sign-in. */
  app.get('/api/me/chat', async (c) => {
    const r = await who(c, 'customer'); if (r instanceof Response) return r;
    const sid = await r.rt.deps.store.kvGet<string>(`lastchat:${r.user.id}`).catch(() => null);
    const state = sid ? await r.rt.deps.store.getSession(sid).catch(() => null) : null;
    if (!state || state.userId !== r.user.id) return c.json({ chat: null });
    return c.json({ chat: { sessionId: state.sessionId, ticketId: state.ticketId ?? null, messages: state.history.map((m) => ({ role: m.role, text: m.text })) } });
  });

  async function ownTicket(r: { rt: Runtime; user: User }, id: string): Promise<Ticket | null> {
    if (!TICKET_ID.test(id)) return null;
    const t = await r.rt.deps.store.getTicket(id);
    return t && t.userId === r.user.id ? t : null; // a ticket raised while signed out has no owner, so nobody can open it here
  }

  // ---- staff -----------------------------------------------------------------------------------------------------
  app.get('/api/staff/tickets', async (c) => {
    const r = await who(c, 'agent'); if (r instanceof Response) return r;
    const all = await r.rt.deps.store.listTickets(300);
    const counts = { open: 0, answered: 0, resolved: 0 };
    for (const t of all) counts[statusOf(t)]++;
    const want = c.req.query('status');
    const list = STATUSES.includes(want as TicketStatus) ? all.filter((t) => statusOf(t) === want) : all;
    // The longest-waiting open ticket first, because that is who needs a person next.
    if (want === 'open') list.sort((a, b) => (a.updatedAt ?? a.createdAt).localeCompare(b.updatedAt ?? b.createdAt));
    return c.json({ tickets: list.map(listView), counts });
  });

  app.get('/api/staff/tickets/:id', async (c) => {
    const r = await who(c, 'agent'); if (r instanceof Response) return r;
    const id = c.req.param('id');
    const t = TICKET_ID.test(id) ? await r.rt.deps.store.getTicket(id) : null;
    if (!t) return c.json({ error: 'not_found', message: 'No such ticket.' }, 404);
    const order = t.orderId ? await r.rt.deps.store.getOrder(t.orderId) : null;
    return c.json({
      ticket: staffView(t),
      order: order ? { id: order.id, status: order.status, total: order.total, placedAt: order.placedAt, paymentMethod: order.paymentMethod, items: order.items.map((i) => ({ title: i.title, size: i.size, price: i.price })), pincode: order.pincode, refund: order.refund ?? null, events: order.events.slice(-6) } : null,
    });
  });

  app.post('/api/staff/tickets/:id/reply', async (c) => {
    const r = await who(c, 'agent'); if (r instanceof Response) return r;
    const body = StaffReply.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return bad(c, body.error);
    const id = c.req.param('id');
    const t = TICKET_ID.test(id) ? await r.rt.deps.store.getTicket(id) : null;
    if (!t) return c.json({ error: 'not_found', message: 'No such ticket.' }, 404);
    const next = staffReply(t, r.user, body.data.text, d.now().toISOString(), body.data.resolve);
    await r.rt.deps.store.putTicket(next);
    return c.json({ ticket: staffView(next) });
  });

  app.post('/api/staff/tickets/:id/status', async (c) => {
    const r = await who(c, 'agent'); if (r instanceof Response) return r;
    const body = StaffStatus.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return bad(c, body.error);
    const id = c.req.param('id');
    const t = TICKET_ID.test(id) ? await r.rt.deps.store.getTicket(id) : null;
    if (!t) return c.json({ error: 'not_found', message: 'No such ticket.' }, 404);
    const next = structuredClone(t);
    next.status = body.data.status;
    next.updatedAt = d.now().toISOString();
    await r.rt.deps.store.putTicket(next);
    return c.json({ ticket: staffView(next) });
  });
}
