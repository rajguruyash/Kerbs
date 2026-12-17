import type { Order, Ticket, TicketMessage, TicketStatus, User } from '../types.js';
import type { Store } from '../store/types.js';

export const TOPICS = ['Order or delivery', 'Return, refund or exchange', 'Damaged or wrong pair', 'Payment', 'Account', 'Something else'] as const;
export const MAX_TEXT = 2000;

export const statusOf = (t: Ticket): TicketStatus => t.status ?? 'open';
export const touched = (t: Ticket) => t.updatedAt ?? t.createdAt;

const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n;

/** A message with its own id. The id only has to be unique inside one ticket. */
export function message(t: Ticket, from: TicketMessage['from'], text: string, at: string, name?: string): TicketMessage {
  return { id: `m${(t.messages?.length ?? 0) + 1}`, from, name, text: text.trim().slice(0, MAX_TEXT), at };
}

/** The customer writes. A resolved ticket reopens, an answered one goes back to the team. */
export function customerReply(t: Ticket, text: string, at: string): Ticket {
  const n = structuredClone(t);
  n.messages = [...(n.messages ?? []), message(n, 'customer', text, at, n.customer ? firstName(n.customer) : undefined)];
  n.status = 'open';
  n.updatedAt = at;
  return n;
}

/** A support agent writes. `resolve` closes the ticket with the reply. */
export function staffReply(t: Ticket, agent: User, text: string, at: string, resolve = false): Ticket {
  const n = structuredClone(t);
  n.messages = [...(n.messages ?? []), message(n, 'staff', text, at, firstName(agent.name))];
  n.status = resolve ? 'resolved' : 'answered';
  n.lastStaff = firstName(agent.name);
  n.updatedAt = at;
  return n;
}

/** What a customer raises from the Tickets page. No assistant involved: it goes straight to a person. */
export async function createFormTicket(store: Store, user: User, order: Order | undefined, topic: string, text: string, at: string): Promise<Ticket> {
  const id = await store.nextId('ESC');
  const t: Ticket = {
    id, sessionId: '', orderId: order?.id, customer: user.name, userId: user.id, email: user.email, source: 'form', subject: topic,
    reason: `The customer opened a ticket: ${topic}`,
    summary: [`Topic: ${topic}`, order ? `Order: ${order.id} (${order.items.map((i) => i.title).join(', ')}, status ${order.status})` : 'Order: none chosen'],
    createdAt: at, updatedAt: at, status: 'open', messages: [],
  };
  t.messages = [message(t, 'customer', text, at, firstName(user.name))];
  await store.putTicket(t);
  return t;
}

/** The customer's view: the conversation, nothing about how the assistant decided. */
export function customerView(t: Ticket) {
  return {
    id: t.id, subject: t.subject ?? t.reason, status: statusOf(t), orderId: t.orderId ?? null, source: t.source ?? 'assistant',
    createdAt: t.createdAt, updatedAt: touched(t), lastStaff: t.lastStaff ?? null,
    messages: (t.messages ?? []).map((m) => ({ id: m.id, from: m.from, name: m.name ?? null, text: m.text, at: m.at })),
  };
}

export const listView = (t: Ticket) => {
  const last = [...(t.messages ?? [])].reverse().find((m) => m.from !== 'assistant');
  return {
    id: t.id, subject: t.subject ?? t.reason, status: statusOf(t), orderId: t.orderId ?? null, customer: t.customer ?? null, source: t.source ?? 'assistant',
    createdAt: t.createdAt, updatedAt: touched(t), last: last ? { from: last.from, text: last.text.slice(0, 140) } : null,
  };
};

/** The team's view adds what the assistant gathered, so nobody asks the customer twice. */
export const staffView = (t: Ticket) => ({ ...customerView(t), customer: t.customer ?? null, email: t.email ?? null, reason: t.reason, summary: t.summary, signedIn: !!t.userId });
