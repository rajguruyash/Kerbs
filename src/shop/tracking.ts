import type { Order } from '../types.js';
import { P } from '../policy/params.js';
import { addHours, addWorkingDays, ago, daysBetween, fmtDate, fmtDay, fmtDateTime, hoursBetween } from '../util/time.js';

export interface TrackingSummary {
  headline: string;
  lines: string[];
  eta?: { from: string; to: string };
}

const STATUS_LABEL: Record<Order['status'], string> = {
  placed: 'Placed', verifying: 'Being verified', dispatched: 'Dispatched', in_transit: 'In transit', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled',
};
export const statusLabel = (s: Order['status']) => STATUS_LABEL[s];

/** Everything here is computed from the order record and the policy constants, never written by a model. */
export function trackingSummary(o: Order, now: Date): TrackingSummary {
  const lines: string[] = [];
  const first = o.items[0];
  const fast = o.items.some((i) => i.delivery === 'now' || i.delivery === 'xpress');
  lines.push(`Placed ${fmtDateTime(o.placedAt)}.`);

  if (o.status === 'cancelled') return { headline: `Order ${o.id} was cancelled${o.cancelledAt ? ` on ${fmtDate(o.cancelledAt)}` : ''}.`, lines };

  if (o.status === 'delivered' && o.deliveredAt) {
    lines.push(`Delivered ${fmtDateTime(o.deliveredAt)} (${ago(o.deliveredAt, now)}).`);
    return { headline: `Order ${o.id} was delivered on ${fmtDate(o.deliveredAt)}.`, lines };
  }

  if (o.shippedAt) {
    lines.push(`Dispatched ${fmtDate(o.shippedAt)} with ${o.courier ?? 'the courier'}${o.awb ? `, tracking number ${o.awb}` : ''}.`);
    const from = addHours(o.shippedAt, P.transitDays[0] * 24), to = addHours(o.shippedAt, P.transitDays[1] * 24);
    const days = daysBetween(o.shippedAt, now) ?? 0;
    if (o.status === 'out_for_delivery') {
      lines.push(`The courier makes ${2} delivery attempts, so keep your phone nearby for the OTP.`);
      return { headline: `Order ${o.id} is out for delivery today.`, lines };
    }
    if (days >= P.traceDays) lines.push(`It has been ${Math.floor(days)} days since dispatch, which is longer than the usual ${P.transitDays[0]} to ${P.transitDays[1]} days.`);
    else lines.push(`Courier transit usually takes ${P.transitDays[0]} to ${P.transitDays[1]} days after dispatch, so expect it between ${fmtDay(from)} and ${fmtDay(to)}.`);
    return { headline: `Order ${o.id} is ${STATUS_LABEL[o.status].toLowerCase()}.`, lines, eta: { from: from.toISOString(), to: to.toISOString() } };
  }

  // not dispatched yet
  if (fast && o.items.every((i) => i.delivery === 'now')) {
    lines.push('Kerb Now pairs are delivered by 8 pm the next day in serviceable pin codes.');
    return { headline: `Order ${o.id} is ${STATUS_LABEL[o.status].toLowerCase()}.`, lines };
  }
  const base = o.verifiedAt ?? o.placedAt;
  const from = addWorkingDays(base, P.dispatchWorkingDays[0]), to = addWorkingDays(base, P.dispatchWorkingDays[1]), peak = addWorkingDays(base, P.dispatchPeakWorkingDays);
  lines.push(o.verifiedAt ? `Verified ${fmtDate(o.verifiedAt)}.` : 'Verification has not finished yet, so the dispatch dates below count from the order date.');
  lines.push(`Dispatch is expected between ${fmtDay(from)} and ${fmtDay(to)} (${P.dispatchWorkingDays[0]} to ${P.dispatchWorkingDays[1]} working days), or by ${fmtDay(peak)} in a peak period.`);
  if (first?.personalized) lines.push(`Kerb Custom pairs are made to order and ship ${P.customLeadWorkingDays[0]} to ${P.customLeadWorkingDays[1]} working days after you order.`);
  return { headline: `Order ${o.id} is ${STATUS_LABEL[o.status].toLowerCase()} and has not been dispatched yet.`, lines, eta: { from: from.toISOString(), to: to.toISOString() } };
}

/** Elapsed-time facts that policy rules are written against, computed once from the order record. */
export function elapsed(o: Order, now: Date) {
  return {
    hoursSincePlaced: hoursBetween(o.placedAt, now),
    hoursSinceDelivery: hoursBetween(o.deliveredAt, now),
    daysSinceDelivery: daysBetween(o.deliveredAt, now),
    daysSinceShipped: daysBetween(o.shippedAt, now),
    minutesSinceReveal: o.revealedAt ? (hoursBetween(o.revealedAt, now) ?? 0) * 60 : undefined,
  };
}
