import type { Order, Remedy, SupportRequest } from '../types.js';
import type { CaseState, Decision } from './types.js';
import type { AgentDeps } from './deps.js';
import { r2 } from './deps.js';
import { cancelDeduction, exchangeFee, surpriseCancelCharge } from '../policy/params.js';
import { REMEDY_LABEL } from './respond.js';
import { inr } from '../util/time.js';

export const ID_PREFIX: Record<Remedy, string> = {
  refund: 'REF', replacement: 'RPL', exchange: 'EXC', gift_card: 'GFT', cancel: 'CNL', cancel_with_fee: 'CNL', shipping_fee_refund: 'SHP',
  charge_reversal: 'CHG', investigation: 'TRC', authenticity_review: 'AUT', price_match: 'PMT', address_update: 'ADR',
};

export interface Executed { request: SupportRequest; order: Order; line: string }

/**
 * Carry out one remedy the customer has confirmed. Only deterministic code writes to the order: the model never does.
 * Cancellations really change the order; everything else registers a request with the next steps attached.
 */
export async function executeRemedy(deps: AgentDeps, state: CaseState, order: Order, d: Decision, pick: Remedy, extra?: { pincode?: string; address?: string }): Promise<Executed> {
  const now = (deps.now?.() ?? new Date()).toISOString();
  const id = await deps.store.nextId(ID_PREFIX[pick]);
  const o: Order = structuredClone(order);
  let fee: number | undefined;
  const lines: string[] = [];

  if (pick === 'exchange' && d.item) {
    fee = exchangeFee(d.item.price);
    lines.push(`Exchange fee ${inr(fee)} is payable before the swap.`);
  }
  if (pick === 'cancel' || pick === 'cancel_with_fee') {
    o.status = 'cancelled';
    o.cancelledAt = now;
    if (pick === 'cancel_with_fee') {
      const paid = order.items.filter((i) => i.surpriseBox).reduce((a, i) => a + i.price, 0) || order.total;
      fee = surpriseCancelCharge(paid);
      o.refund = { status: 'requested', amount: r2(paid - fee), method: 'gift_card', requestedAt: now };
      lines.push(`${inr(r2(paid - fee))} will come back as a Refund Gift Card after the ${inr(fee)} charge.`);
    } else if (order.paymentMethod !== 'cod') {
      const amount = r2(order.total - cancelDeduction(order.total));
      o.refund = { status: 'requested', amount, method: 'undecided', requestedAt: now };
      lines.push(`Refund of ${inr(amount)} after the banking deduction. A person confirms whether it goes to your original payment method or a Kerb Gift Card.`);
    }
  }
  if (pick === 'address_update' && extra?.pincode) o.pincode = extra.pincode;

  const request: SupportRequest = {
    id, kind: pick, orderId: order.id, itemTitle: d.item?.title, createdAt: now, sessionId: state.sessionId,
    summary: `${REMEDY_LABEL[pick]} for ${d.item?.title ?? order.id} (${d.type.replace('_', ' ')}), policies: ${d.citations.filter((c) => c.role === 'applied').map((c) => c.ruleId).join(', ')}${extra?.address ? `. New address: ${extra.address}` : ''}`,
    next: d.requires, fee,
  };
  o.events = [...o.events, { at: now, label: `${REMEDY_LABEL[pick]} registered (${id})` }];
  await deps.store.putOrder(o);
  await deps.store.putRequest(request);
  const next = d.requires.length ? ` Next: ${d.requires.join('; ')}.` : '';
  return { request, order: o, line: `**${id}**: ${REMEDY_LABEL[pick]} for ${d.item?.title ?? `order ${order.id}`}. ${lines.join(' ')}${next}`.replace(/\s+/g, ' ').trim() };
}
