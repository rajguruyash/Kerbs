import { z } from 'zod';
import type { Order, OrderItem } from '../types.js';
import type { Catalogue } from './catalogue.js';
import { lineItem, buildEvents } from './orders.js';
import { normalizePincode, type ServiceabilityData } from './serviceability.js';
import { codAdvance, P } from '../policy/params.js';
import { SALE_CAMPAIGN } from '../policy/buildFacts.js';
import { inr } from '../util/time.js';

export const CheckoutInput = z.object({
  items: z.array(z.object({ productId: z.string().max(80), size: z.string().max(12).optional(), qty: z.number().int().min(1).max(3).default(1) })).min(1).max(6),
  customer: z.object({
    name: z.string().trim().min(2).max(60),
    email: z.string().trim().email().max(120),
    phone: z.string().trim().regex(/^\+?[\d\s-]{10,16}$/, 'Enter a 10-digit mobile number'),
  }),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit pin code'),
  payment: z.enum(['upi', 'card', 'netbanking', 'emi', 'cod']),
  coupon: z.string().trim().max(20).optional(),
});
export type CheckoutInput = z.infer<typeof CheckoutInput>;

export type CheckoutResult = { ok: true; order: Order } | { ok: false; error: string };

const WELCOME = { code: 'KERB500', off: 500, minSubtotal: 5000 };
const fail = (error: string): CheckoutResult => ({ ok: false, error });

/** The Year-End Sale runs for orders placed from 1 to 31 December 2026 (IST). */
export function inSale(now: Date): boolean {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  return ist.getUTCFullYear() === 2026 && ist.getUTCMonth() === 11;
}

/** Turns a cart into an order, applying the rules a customer can hit at checkout. `allocateId` is only called once everything is valid. */
export async function buildOrder(input: CheckoutInput, allocateId: () => Promise<string>, d: { catalogue: Catalogue; serviceability: ServiceabilityData; now: Date }): Promise<CheckoutResult> {
  const items: OrderItem[] = [];
  for (const line of input.items) {
    const p = d.catalogue.get(line.productId);
    if (!p) return fail('One of the pairs in your bag is no longer in the catalogue.');
    const sizes = Object.keys(p.sizes);
    const size = line.size ?? (sizes.length === 1 ? sizes[0] : undefined);
    if (!size) return fail(`Pick a size for ${p.title}.`);
    if (!(size in p.sizes)) return fail(`${p.title} does not come in ${size === 'One size' ? 'that size' : `UK ${size}`}.`);
    if ((p.sizes[size] ?? 0) < line.qty) return fail(`${p.title} is not available in ${size === 'One size' ? 'that quantity' : `UK ${size}`} right now.`);
    for (let n = 0; n < line.qty; n++) items.push(lineItem(p, size));
  }

  const pin = normalizePincode(input.pincode);
  if (!pin) return fail('Enter a valid 6-digit pin code.');
  // A "Now" pair only travels as a Kerb Now order where Kerb Now is actually available.
  const nowHere = d.serviceability.now.some((c) => c.prefixes.some((p) => pin.startsWith(p)));
  for (const i of items) if (i.delivery === 'now' && !nowHere) i.delivery = 'standard';

  const subtotal = items.reduce((a, i) => a + i.price, 0);
  let coupon: Order['coupon'];
  if (input.coupon) {
    const code = input.coupon.toUpperCase();
    if (code !== WELCOME.code) return fail('That coupon code is not valid.');
    if (items.some((i) => i.surpriseBox || i.finalSale)) return fail('Coupons do not apply to Surprise Boxes or Final Sale pairs.');
    if (subtotal < WELCOME.minSubtotal) return fail(`${WELCOME.code} needs an order of ${inr(WELCOME.minSubtotal)} or more.`);
    coupon = { code, discount: WELCOME.off };
    // The coupon is shared across the items in proportion to their prices, so a part-refund gets its fair share (G2).
    let left = WELCOME.off;
    items.forEach((i, n) => {
      const share = n === items.length - 1 ? left : Math.floor((WELCOME.off * i.price) / subtotal);
      i.price -= share;
      left -= share;
    });
  }
  const total = items.reduce((a, i) => a + i.price, 0);

  if (input.payment === 'emi' && total < P.emiMinPrice) return fail(`EMI is available on orders of ${inr(P.emiMinPrice)} and above.`);
  if (input.payment === 'cod' && d.serviceability.codBlockedPrefixes.some((p) => pin.startsWith(p))) return fail('Cash on delivery is not available at this pin code. Please pay online.');

  const placedAt = d.now.toISOString();
  const order: Order = {
    id: await allocateId(),
    customer: { name: input.customer.name, email: input.customer.email, phone: input.customer.phone },
    items, total, paymentMethod: input.payment, codAdvance: input.payment === 'cod' ? codAdvance(total) : undefined,
    charges: 1, status: 'placed', pincode: pin, placedAt, campaign: inSale(d.now) ? SALE_CAMPAIGN : undefined, coupon, events: [],
    // A Surprise Box is revealed as soon as it is paid for, which starts its 5-minute window (Z1).
    revealedAt: items.some((i) => i.surpriseBox) ? placedAt : undefined,
  };
  order.events = buildEvents(order);
  return { ok: true, order };
}
