import type { Order, OrderEvent, OrderItem, OrderStatus, Product } from '../types.js';
import type { Catalogue } from './catalogue.js';
import { codAdvance, P } from '../policy/params.js';
import { addHours } from '../util/time.js';

export const lastFour = (phone: string) => phone.replace(/\D/g, '').slice(-4);

/** The customer proves they own an order with the email on it or the last 4 digits of its phone number. */
export function verifyProof(order: Order, proof: { email?: string; last4?: string }): boolean {
  if (proof.email && proof.email.trim().toLowerCase() === order.customer.email.toLowerCase()) return true;
  if (proof.last4 && proof.last4.trim() === lastFour(order.customer.phone)) return true;
  return false;
}

export function lineItem(p: Product, size?: string): OrderItem {
  return {
    productId: p.id, title: p.title, size, price: p.price, personalized: !!p.personalized, finalSale: !!p.finalSale,
    surpriseBox: !!p.surpriseBox, delivery: p.delivery, sizeExchange: p.sizeExchange,
  };
}

interface SeedSpec {
  id: string; name: string; email: string; phone: string; pincode: string;
  items: { productId: string; size?: string }[];
  payment?: Order['paymentMethod']; charges?: number; campaign?: string;
  /** hours before "now" */
  placed: number; verified?: number; sellerConfirmed?: number; revealed?: number; shipped?: number; delivered?: number;
  status: OrderStatus; courier?: string; refund?: Partial<Order['refund']> & { hoursAgo: number };
  note: string; // what this order is for, shown in the demo panel
}

const D = 24;

// Every pair below is fictional. Times are hours before "now", so the demo scenarios stay correct whenever the data is reseeded.
const SPECS: SeedSpec[] = [
  { id: 'KRB-10001', name: 'Aarav Mehta', email: 'aarav.mehta@example.com', phone: '+91 98765 04821', pincode: '411045', items: [{ productId: 'halden-court-low-coal-gum', size: '9' }], placed: 20 * D, verified: 19 * D, sellerConfirmed: 19 * D, shipped: 8 * D, delivered: 26, status: 'delivered', courier: 'BlueDart', note: 'Delivered 26 hours ago. Try: "the pair arrived damaged" or "the sole is coming off".' },
  { id: 'KRB-10002', name: 'Diya Nair', email: 'diya.nair@example.com', phone: '+91 98200 11376', pincode: '400053', items: [{ productId: 'juno-monogram-court-custom', size: '8' }], placed: 30 * D, verified: 28 * D, sellerConfirmed: 28 * D, shipped: 9 * D, delivered: 30, status: 'delivered', courier: 'Delhivery', note: 'Custom pair delivered 30 hours ago. Try: "my custom pair arrived damaged, I want a refund" (newer policy: replacement only).' },
  { id: 'KRB-10003', name: 'Rohan Kulkarni', email: 'rohan.kulkarni@example.com', phone: '+91 99220 70519', pincode: '411004', items: [{ productId: 'voltra-aero-knit-grey', size: '9' }, { productId: 'ember-name-edition-custom', size: '9' }], placed: 32 * D, verified: 30 * D, sellerConfirmed: 30 * D, shipped: 10 * D, delivered: 40, status: 'delivered', courier: 'Ekart', note: 'Two items delivered 40 hours ago, one of them custom. Try a multi-issue message: "the grey runners are the wrong colour and the custom pair is damaged".' },
  { id: 'KRB-10004', name: 'Isha Kapoor', email: 'isha.kapoor@example.com', phone: '+91 98110 34007', pincode: '110017', items: [{ productId: 'halden-suede-terrace-tan', size: '7' }], placed: 24 * D, verified: 22 * D, sellerConfirmed: 22 * D, shipped: 15 * D, delivered: 12 * D, status: 'delivered', courier: 'Delhivery', note: 'Delivered 12 days ago. Try: "these are too tight, can I exchange for a 8?" or "I changed my mind".' },
  { id: 'KRB-10005', name: 'Kabir Shah', email: 'kabir.shah@example.com', phone: '+91 97390 66218', pincode: '560034', items: [{ productId: 'fathom-terra-90-cream-orange', size: '9' }, { productId: 'halden-court-low-pine-white', size: '8' }], campaign: 'year-end-2026', placed: 22 * D, verified: 20 * D, sellerConfirmed: 20 * D, shipped: 10 * D, delivered: 6 * D, status: 'delivered', courier: 'BlueDart', note: 'Year-End Sale order with a final-sale pair, delivered 6 days ago. Try: "I changed my mind about both pairs, they are unworn".' },
  { id: 'KRB-10006', name: 'Meera Iyer', email: 'meera.iyer@example.com', phone: '+91 98450 20934', pincode: '600028', items: [{ productId: 'gantry-hoop-1-red-black', size: '9' }], placed: 30 * D, verified: 28 * D, sellerConfirmed: 28 * D, shipped: 16 * D, status: 'in_transit', courier: 'Delhivery', note: 'Dispatched 16 days ago and still not delivered. Try: "my parcel never arrived".' },
  { id: 'KRB-10007', name: 'Arjun Verma', email: 'arjun.verma@example.com', phone: '+91 98930 41152', pincode: '452001', items: [{ productId: 'juno-minimal-court-sage', size: '8' }], placed: 1, status: 'placed', note: 'Placed 1 hour ago, not dispatched. Try: "cancel my order" (cancellable) or "change my delivery address".' },
  { id: 'KRB-10008', name: 'Sara Khan', email: 'sara.khan@example.com', phone: '+91 98790 75583', pincode: '380015', items: [{ productId: 'halden-court-low-coal-gum', size: '8' }], placed: 5, sellerConfirmed: 2, status: 'verifying', note: 'Placed 5 hours ago and already confirmed by the seller. Try: "cancel my order" (window closed).' },
  { id: 'KRB-10009', name: 'Vikram Rao', email: 'vikram.rao@example.com', phone: '+91 99000 18846', pincode: '411045', items: [{ productId: 'voltra-pulse-4-volt', size: '10' }], placed: 0.7, status: 'placed', note: 'A Kerb Now order placed 40 minutes ago. Try: "cancel my order" (Now orders cannot be cancelled).' },
  { id: 'KRB-10010', name: 'Neha Joshi', email: 'neha.joshi@example.com', phone: '+91 98220 90365', pincode: '400076', items: [{ productId: 'kerb-surprise-box-silver', size: '8' }], placed: 0.05, revealed: 0.005, status: 'placed', note: 'Surprise Box revealed seconds after the demo orders were reset, so the 5-minute window is open. Click "Reset demo orders" first if you are testing this one. Try: "I want to cancel my order" (5-minute rule, 15% charge).' },
  { id: 'KRB-10011', name: 'Tanya Bose', email: 'tanya.bose@example.com', phone: '+91 98310 27790', pincode: '700019', items: [{ productId: 'ember-skate-vulc-navy-gum', size: '7' }], payment: 'cod', placed: 2, status: 'placed', note: 'Partial cash-on-delivery order placed 2 hours ago. Try: "cancel my order" (the advance is not refunded).' },
  { id: 'KRB-10012', name: 'Karan Malhotra', email: 'karan.malhotra@example.com', phone: '+91 98100 56627', pincode: '110024', items: [{ productId: 'voltra-drift-gt-blue', size: '10' }], charges: 2, placed: 2 * D, verified: 1 * D, status: 'verifying', note: 'Charged twice. Try: "I was charged twice for my order".' },
  { id: 'KRB-10013', name: 'Anjali Desai', email: 'anjali.desai@example.com', phone: '+91 98250 83411', pincode: '395007', items: [{ productId: 'fathom-terra-90-grey-teal', size: '7' }], placed: 40 * D, verified: 24 * D, sellerConfirmed: 24 * D, status: 'verifying', note: 'Verified 24 days ago and still not dispatched. Try: "my order is very late".' },
  { id: 'KRB-10014', name: 'Rahul Sinha', email: 'rahul.sinha@example.com', phone: '+91 98760 31948', pincode: '141001', items: [{ productId: 'gantry-hoop-mid-cream-navy', size: '9' }], placed: 18 * D, verified: 16 * D, sellerConfirmed: 16 * D, shipped: 9 * D, delivered: 5 * D, status: 'delivered', courier: 'BlueDart', note: 'Delivered 5 days ago. Try: "I think this pair is fake".' },
  { id: 'KRB-10015', name: 'Pooja Reddy', email: 'pooja.reddy@example.com', phone: '+91 99890 45012', pincode: '500034', items: [{ productId: 'voltra-aero-knit-grey', size: '7' }], placed: 2, status: 'placed', note: 'Placed 2 hours ago. Try: "I found this cheaper elsewhere, can you match the price?"' },
  { id: 'KRB-10016', name: 'Dev Patel', email: 'dev.patel@example.com', phone: '+91 98980 62287', pincode: '380054', items: [{ productId: 'gantry-hoop-1-royal', size: '9' }], placed: 14 * D, verified: 12 * D, sellerConfirmed: 12 * D, shipped: 7 * D, delivered: 4 * D, status: 'delivered', courier: 'Ekart', note: 'Limited drop delivered 4 days ago. Try: "can I exchange for a size 10?" (no size exchange on this pair).' },
  { id: 'KRB-10017', name: 'Ishaan Gupta', email: 'ishaan.gupta@example.com', phone: '+91 98730 19654', pincode: '110092', items: [{ productId: 'halden-court-low-pine-white', size: '10' }], placed: 3 * D, verified: 3 * D - 4, sellerConfirmed: 3 * D - 4, shipped: 2 * D, status: 'out_for_delivery', courier: 'Ecom Express', note: 'Out for delivery today. Try: "where is my order?" or "change my address" (too late).' },
  { id: 'KRB-10018', name: 'Kavya Menon', email: 'kavya.menon@example.com', phone: '+91 98470 77135', pincode: '682016', items: [{ productId: 'fathom-ridge-trail-brown', size: '8' }], placed: 24 * D, verified: 22 * D, sellerConfirmed: 22 * D, shipped: 14 * D, delivered: 9 * D, status: 'delivered', courier: 'Delhivery', refund: { status: 'inspection_passed', amount: 12499, method: 'original', hoursAgo: 4 * D }, note: 'A refund is in progress. Try: "where is my refund?"' },
  { id: 'KRB-10019', name: 'Ananya Rao', email: 'ananya.rao@example.com', phone: '+91 99720 40583', pincode: '560068', items: [{ productId: 'halden-suede-terrace-tan', size: '8' }], placed: 12 * D, verified: 10 * D, sellerConfirmed: 10 * D, shipped: 4 * D, status: 'in_transit', courier: 'Delhivery', note: 'Dispatched 4 days ago, in transit. Try: "my order is late" (courier delays are not refundable).' },
];

export interface DemoOrder { id: string; customer: string; email: string; phoneLast4: string; items: string[]; note: string }

export function demoOrderGuide(): DemoOrder[] {
  return SPECS.map((s) => ({ id: s.id, customer: s.name, email: s.email, phoneLast4: lastFour(s.phone), items: s.items.map((i) => i.productId), note: s.note }));
}

export function seedOrders(catalogue: Catalogue, now: Date): Order[] {
  const at = (h: number | undefined) => (h === undefined ? undefined : addHours(now, -h).toISOString());
  return SPECS.map((s) => {
    const items = s.items.map((i) => lineItem(catalogue.get(i.productId)!, i.size));
    const total = items.reduce((a, i) => a + i.price, 0);
    const payment = s.payment ?? 'upi';
    const order: Order = {
      id: s.id, customer: { name: s.name, email: s.email, phone: s.phone }, items, total, paymentMethod: payment,
      codAdvance: payment === 'cod' ? codAdvance(total) : undefined, charges: s.charges ?? 1, status: s.status, pincode: s.pincode,
      placedAt: at(s.placed)!, verifiedAt: at(s.verified), sellerConfirmedAt: at(s.sellerConfirmed), revealedAt: at(s.revealed),
      shippedAt: at(s.shipped), deliveredAt: at(s.delivered), courier: s.courier, awb: s.shipped !== undefined ? `AWB${s.id.slice(-5)}${s.pincode.slice(0, 3)}` : undefined,
      campaign: s.campaign, events: [],
    };
    if (s.refund) {
      order.refund = { status: s.refund.status ?? 'requested', amount: s.refund.amount ?? total, method: s.refund.method ?? 'original', requestedAt: at(s.refund.hoursAgo)!, inspectedAt: s.refund.status === 'inspection_passed' ? at(s.refund.hoursAgo - 30) : undefined };
    }
    order.events = buildEvents(order);
    return order;
  });
}

export function buildEvents(o: Order): OrderEvent[] {
  const ev: OrderEvent[] = [{ at: o.placedAt, label: 'Order placed' }];
  if (o.verifiedAt) ev.push({ at: o.verifiedAt, label: 'Verification complete' });
  if (o.sellerConfirmedAt) ev.push({ at: o.sellerConfirmedAt, label: 'Seller confirmed the order' });
  if (o.revealedAt) ev.push({ at: o.revealedAt, label: 'Surprise Box contents revealed' });
  if (o.shippedAt) ev.push({ at: o.shippedAt, label: `Dispatched with ${o.courier ?? 'courier'}${o.awb ? ` (AWB ${o.awb})` : ''}` });
  if (o.deliveredAt) ev.push({ at: o.deliveredAt, label: 'Delivered' });
  if (o.cancelledAt) ev.push({ at: o.cancelledAt, label: 'Order cancelled' });
  return ev.sort((a, b) => a.at.localeCompare(b.at));
}

const COURIERS = ['BlueDart', 'Delhivery', 'Ekart', 'Ecom Express'];

/**
 * Demo-store shortcut: a new order is fast-forwarded to "delivered", so a customer can order and then try a return, an
 * exchange or a damage complaint straight away. The order keeps its real timeline (placed, verified, confirmed,
 * dispatched, delivered), compressed into the last 45 minutes, and the assistant reads it like any other order.
 */
export function fulfil(o: Order, now: Date): Order {
  const at = (minutesAgo: number) => addHours(now, -minutesAgo / 60).toISOString();
  const n = Number(o.id.replace(/\D/g, '')) || 0;
  o.placedAt = at(45);
  o.verifiedAt = at(40);
  o.sellerConfirmedAt = at(40);
  if (o.items.some((i) => i.surpriseBox)) o.revealedAt = o.placedAt;
  o.shippedAt = at(25);
  o.deliveredAt = at(3);
  o.courier = COURIERS[n % COURIERS.length];
  o.awb = `AWB${String(n).slice(-5).padStart(5, '0')}${o.pincode.slice(0, 3)}`;
  o.status = 'delivered';
  o.events = buildEvents(o);
  return o;
}

/** Rule of thumb used by the checkout: the pair reaches the courier after verification, so a new order starts as "placed". */
export function newOrderStatus(): OrderStatus { return 'placed'; }
export const DISPATCH_PEAK = P.dispatchPeakWorkingDays;
