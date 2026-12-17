import type { Order, OrderItem } from '../types.js';
import type { Issue } from '../support/types.js';
import type { Catalogue } from '../shop/catalogue.js';
import type { Facts } from './engine.js';
import { elapsed } from '../shop/tracking.js';
import { workingDaysBetween } from '../util/time.js';

export const SALE_CAMPAIGN = 'year-end-2026';

/** Turn an order, one line of it and the customer's answers into the facts the rules are written against. All timing is computed here, in code. */
export function buildFacts(order: Order, item: OrderItem | undefined, issue: Issue, now: Date, cat: Catalogue): Facts {
  const scope = item ? [item] : order.items;
  return {
    delivered: !!order.deliveredAt,
    dispatched: !!order.shippedAt,
    cancelled: !!order.cancelledAt,
    sellerConfirmed: !!order.sellerConfirmedAt,
    ...elapsed(order, now),
    workingDaysSinceVerification: workingDaysBetween(order.verifiedAt, now),
    nowOrXpress: order.items.some((i) => i.delivery !== 'standard'),
    surpriseBox: scope.some((i) => i.surpriseBox),
    personalized: scope.some((i) => i.personalized),
    finalSale: scope.some((i) => i.finalSale),
    saleOrder: order.campaign === SALE_CAMPAIGN,
    cod: order.paymentMethod === 'cod',
    sizeExchangeEligible: item ? item.sizeExchange && !item.personalized && !item.finalSale && !item.surpriseBox : undefined,
    hasOtherSize: item ? cat.hasOtherSize(item.productId, item.size, issue.wantedSize) : undefined,
    unworn: issue.unworn,
    tagAttached: issue.tagAttached,
    duplicateCharge: order.charges > 1,
  };
}
