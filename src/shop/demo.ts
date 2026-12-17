import type { Store } from '../store/types.js';
import type { Catalogue } from './catalogue.js';
import { seedOrders } from './orders.js';

const KEY = 'demo-orders-seeded-at';
/** Demo orders are written relative to "now" ("delivered 26 hours ago"), so they are re-anchored when they get old. */
export const DEMO_MAX_AGE_MINUTES = 30;

/**
 * Re-creates the 19 demo orders relative to the current time. Only these fixed order IDs are ever written, so real
 * checkouts are untouched. Without `force`, it does nothing while the previous seeding is still recent.
 */
export async function refreshDemoOrders(store: Store, catalogue: Catalogue, now: Date, force = false): Promise<{ reseeded: boolean; seededAt: string }> {
  const prev = await store.kvGet<{ at: string }>(KEY);
  if (!force && prev && (now.getTime() - Date.parse(prev.at)) / 60_000 < DEMO_MAX_AGE_MINUTES) return { reseeded: false, seededAt: prev.at };
  const orders = seedOrders(catalogue, now);
  if (store.putOrders) await store.putOrders(orders);
  else for (const o of orders) await store.putOrder(o);
  await store.kvPut(KEY, { at: now.toISOString() });
  return { reseeded: true, seededAt: now.toISOString() };
}
