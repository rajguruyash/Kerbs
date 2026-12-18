import type { IssueType, Order } from '../types.js';
import type { CaseState, Extraction, Issue, Slot } from './types.js';
import type { Catalogue } from '../shop/catalogue.js';
import { tokenize } from '../util/text.js';
import { SALE_CAMPAIGN } from '../policy/buildFacts.js';

export const MAX_ASKS = 2; // a question asked twice without an answer goes to a person
export const NEEDS_ITEM: (IssueType | 'unclear')[] = ['damaged', 'wrong_item', 'size_exchange', 'change_of_mind', 'authenticity'];

export const REASON_OPTIONS: { type: IssueType; label: string }[] = [
  { type: 'damaged', label: 'It arrived damaged or defective' },
  { type: 'wrong_item', label: "It's not the pair I ordered" },
  { type: 'size_exchange', label: "The size doesn't fit" },
  { type: 'change_of_mind', label: 'I changed my mind' },
  { type: 'late_delivery', label: "It hasn't arrived or is late" },
];

export const ISSUE_LABEL: Record<IssueType | 'unclear', string> = {
  damaged: 'damaged or defective pair', wrong_item: 'wrong pair received', size_exchange: 'size exchange', change_of_mind: 'change of mind',
  late_delivery: 'delivery delay', missing_package: 'parcel not received', billing: 'billing', refund_status: 'refund status', cancel_order: 'cancellation',
  authenticity: 'authenticity check', price_match: 'price match', address_change: 'address change', missing_accessory: 'missing box or accessory', unclear: 'issue',
};

const newId = (state: CaseState, n: number) => `t${state.turns}.${n}`;

/** "custm" is "custom": same word with one slip (a missing, extra or changed letter), for words long enough that a slip is not a different word. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const ra = a.slice(i), rb = b.slice(i);
  return ra.slice(1) === rb.slice(1) || ra.slice(1) === rb || ra === rb.slice(1);
}

function itemMatch(order: Order | undefined, hint: string | undefined): number | undefined {
  if (!order || !hint) return undefined;
  const ht = tokenize(hint);
  const scores = order.items.map((it) => tokenize(it.title).filter((t) => ht.some((h) => near(h, t))).length);
  const best = Math.max(...scores);
  if (best === 0 || scores.filter((s) => s === best).length > 1) return undefined;
  return scores.indexOf(best);
}

/** Work out which order line an issue is about: by name, or automatically when there is only one kind of pair. */
const ALL_ITEMS = /\b(both|all|each|every|everything|all of them|the (two|three) (of them|pairs))\b/i;

export function resolveItems(state: CaseState, order: Order | undefined) {
  if (!order) return;
  // "I changed my mind about both pairs" is one issue per pair, each judged on its own terms.
  if (order.items.length > 1) {
    const fanned: Issue[] = [];
    for (const i of state.issues) {
      if (i.itemIndex === undefined && NEEDS_ITEM.includes(i.type) && !state.decided[i.id] && i.itemHint && ALL_ITEMS.test(i.itemHint)) {
        order.items.forEach((_, n) => fanned.push({ ...i, id: `${i.id}.${n + 1}`, itemIndex: n }));
      } else fanned.push(i);
    }
    state.issues = fanned;
  }
  for (const i of state.issues) {
    if (i.itemIndex !== undefined || !NEEDS_ITEM.includes(i.type)) continue;
    const byName = itemMatch(order, i.itemHint);
    if (byName !== undefined) i.itemIndex = byName;
    else if (new Set(order.items.map((x) => x.productId)).size === 1) i.itemIndex = 0;
  }
  // Two pairs, two problems, and one of them is clearly about one pair: the other problem is about the other pair.
  const open = state.issues.filter((i) => i.itemIndex === undefined && NEEDS_ITEM.includes(i.type) && !state.decided[i.id]);
  if (open.length === 1 && /\b(pair|shoes?|sneakers?|runners?|trainers?|the other|other one|second|another)\b/i.test(open[0].itemHint ?? '')) {
    const used = new Set(state.issues.filter((i) => i !== open[0] && i.itemIndex !== undefined).map((i) => i.itemIndex));
    const left = order.items.map((_, n) => n).filter((n) => !used.has(n));
    if (used.size && left.length === 1) open[0].itemIndex = left[0];
  }
}

/** Fold one extraction into the case state. Anything the customer already told us is kept and never asked again. */
export function applyExtraction(state: CaseState, ex: Extraction, order: Order | undefined, text: string) {
  let n = 0;
  // A single complaint whose wording named no pair ("I don't like both pairs") is judged by the whole message.
  const mentions = ex.issues.map((m) => ({ ...m, itemHint: m.itemHint ?? (ex.issues.length === 1 ? text : undefined) }));
  for (const m of mentions) {
    if (m.type === 'unclear') {
      if (!state.issues.length) state.issues.push({ id: newId(state, n++), type: 'unclear', itemHint: m.itemHint, wanted: m.wanted });
      else if (m.wanted) for (const i of state.issues) if (!state.decided[i.id]) i.wanted = i.wanted ?? m.wanted;
      continue;
    }
    const dup = state.issues.find((i) => i.type === m.type && (!m.itemHint || !i.itemHint || itemMatch(order, i.itemHint) === itemMatch(order, m.itemHint) || i.itemHint === m.itemHint));
    if (dup) {
      // Asking again where a refund is gets the status again: it is information, not a decision that was already made.
      if (m.type === 'refund_status' && state.decided[dup.id]) delete state.decided[dup.id];
      dup.wanted = m.wanted ?? dup.wanted; dup.unworn = m.unworn ?? dup.unworn; dup.tagAttached = m.tagAttached ?? dup.tagAttached; dup.wantedSize = m.wantedSize ?? dup.wantedSize;
      continue;
    }
    const unclear = state.issues.find((i) => i.type === 'unclear');
    if (unclear) { Object.assign(unclear, { type: m.type, itemHint: m.itemHint ?? unclear.itemHint, wanted: m.wanted ?? unclear.wanted, wantedSize: m.wantedSize, unworn: m.unworn, tagAttached: m.tagAttached }); continue; }
    state.issues.push({ id: newId(state, n++), type: m.type, itemHint: m.itemHint, unworn: m.unworn, tagAttached: m.tagAttached, wantedSize: m.wantedSize, wanted: m.wanted });
  }
  // "I want it replaced or refunded" about a pair that has not arrived can only be about the delivery.
  const vague = state.issues.find((i) => i.type === 'unclear' && !state.decided[i.id]);
  if (vague && order && !order.deliveredAt && ['placed', 'verifying', 'in_transit', 'out_for_delivery'].includes(order.status) && (vague.wanted || ex.issues.some((m) => m.type === 'unclear' && m.wanted))) {
    vague.type = order.shippedAt ? 'missing_package' : 'late_delivery';
  }
  resolveItems(state, order);

  // Answers to the question we asked last turn.
  for (const key of state.pending) {
    const [kind, issueId] = key.split(':');
    const issue = state.issues.find((i) => i.id === issueId);
    if (!issue) continue;
    if (kind === 'reason' && issue.type === 'unclear' && ex.choice && ex.choice <= REASON_OPTIONS.length) issue.type = REASON_OPTIONS[ex.choice - 1].type;
    if (kind === 'item' && order && issue.itemIndex === undefined) {
      if (ex.choice && ex.choice <= order.items.length) issue.itemIndex = ex.choice - 1;
      else if (order.items.length > 1 && ALL_ITEMS.test(text)) issue.itemHint = text; // "both": resolveItems below makes one issue per pair
      else { const m = itemMatch(order, text); if (m !== undefined) issue.itemIndex = m; }
    }
    if (kind === 'unworn' && issue.unworn === undefined) issue.unworn = ex.unworn ?? (ex.answer ? ex.answer === 'yes' : undefined);
    if (kind === 'tag' && issue.tagAttached === undefined) issue.tagAttached = ex.tagAttached ?? (ex.answer ? ex.answer === 'yes' : undefined);
    if (kind === 'size' && issue.wantedSize === undefined && ex.size) issue.wantedSize = ex.size;
  }
  // Facts volunteered without being asked apply to every open issue they could concern.
  for (const i of state.issues) {
    if (state.decided[i.id]) continue;
    if (ex.unworn !== undefined && i.unworn === undefined && ['change_of_mind', 'size_exchange', 'authenticity'].includes(i.type)) i.unworn = ex.unworn;
    if (ex.tagAttached !== undefined && i.tagAttached === undefined && i.type === 'authenticity') i.tagAttached = ex.tagAttached;
    if (ex.size && i.type === 'size_exchange' && i.wantedSize === undefined) i.wantedSize = ex.size;
  }
  resolveItems(state, order);
}

export function missingSlots(state: CaseState, order: Order | undefined, cat: Catalogue): Slot[] {
  const slots: Slot[] = [];
  if (!state.verified || !order) slots.push({ key: state.orderId && order ? 'proof' : 'order', kind: state.orderId && order ? 'proof' : 'order' });
  else {
    for (const i of state.issues.filter((x) => !state.decided[x.id])) {
      if (i.type === 'unclear') { slots.push({ key: `reason:${i.id}`, kind: 'reason', issueId: i.id }); continue; }
      if (NEEDS_ITEM.includes(i.type) && i.itemIndex === undefined) { slots.push({ key: `item:${i.id}`, kind: 'item', issueId: i.id }); continue; }
      const item = i.itemIndex !== undefined ? order.items[i.itemIndex] : undefined;
      if (i.type === 'size_exchange' && item && item.sizeExchange && !item.personalized && !item.finalSale && !item.surpriseBox) {
        const p = cat.get(item.productId);
        if (i.wantedSize === undefined && p && cat.inStockSizes(p).filter((s) => s !== item.size).length) slots.push({ key: `size:${i.id}`, kind: 'size', issueId: i.id });
        else if (i.unworn === undefined) slots.push({ key: `unworn:${i.id}`, kind: 'unworn', issueId: i.id });
      }
      if (i.type === 'change_of_mind' && i.unworn === undefined && order.campaign === SALE_CAMPAIGN && order.deliveredAt && !item?.surpriseBox) slots.push({ key: `unworn:${i.id}`, kind: 'unworn', issueId: i.id });
      if (i.type === 'authenticity') {
        if (i.unworn === undefined) slots.push({ key: `unworn:${i.id}`, kind: 'unworn', issueId: i.id });
        else if (i.unworn === true && i.tagAttached === undefined) slots.push({ key: `tag:${i.id}`, kind: 'tag', issueId: i.id });
      }
    }
  }
  const rank: Record<Slot['kind'], number> = { order: 0, proof: 0, reason: 1, item: 2, size: 3, unworn: 4, tag: 5, address: 6 };
  return slots.sort((a, b) => rank[a.kind] - rank[b.kind]);
}

export function itemTitle(order: Order | undefined, issue: Issue): string {
  const it = issue.itemIndex !== undefined ? order?.items[issue.itemIndex] : undefined;
  return it ? it.title : order && order.items.length === 1 ? order.items[0].title : 'the pair';
}

export interface Question { slot: Slot; text: string; suggestions: string[] }

/** Phrase a slot as a question. Asking again uses different wording so it never feels like a loop. */
export function questionFor(slot: Slot, state: CaseState, order: Order | undefined, cat: Catalogue, failedProof = false): Question {
  const asked = state.asked[slot.key] ?? 0;
  const issue = state.issues.find((i) => i.id === slot.issueId);
  switch (slot.kind) {
    case 'order':
      if (failedProof) return { slot, text: `Those details don't match an order I can open (try ${3 - state.verifyAttempts} more). Please send the order ID (it looks like **KRB-10234**) and the email address or last 4 digits of the phone number on the order. If you ordered while signed in, sign in first and I will find it.`, suggestions: [] };
      return { slot, text: asked > 0 ? 'I still need two things to open your order: the order ID (like **KRB-10234**) and the email or last 4 digits of the phone number on it.' : 'Happy to sort this out. What is your order ID (it looks like **KRB-10234**), and the email address or last 4 digits of the phone number on the order? I ask so I only open orders that are yours.', suggestions: [] };
    case 'proof':
      if (failedProof) return { slot, text: `Those details don't match order **${state.orderId}** (${3 - state.verifyAttempts} tries left). Please send the email address or the last 4 digits of the phone number used on the order.`, suggestions: [] };
      return { slot, text: `Thanks. To keep order **${state.orderId}** private, please send the email address or the last 4 digits of the phone number on it.`, suggestions: [] };
    case 'reason':
      return { slot, text: `${asked > 0 ? 'Just so I pick the right policy, please reply with a number' : 'What best describes the problem'}${order && order.items.length === 1 ? ` with ${order.items[0].title}` : ''}?\n${REASON_OPTIONS.map((o, n) => `${n + 1}. ${o.label}`).join('\n')}\n\nOr describe it in your own words.`, suggestions: REASON_OPTIONS.map((_, n) => String(n + 1)) };
    case 'item': {
      const list = order!.items.map((it, n) => `${n + 1}. ${it.title}${it.size ? ` (UK ${it.size})` : ''}`).join('\n');
      const several = state.issues.filter((i) => i.type !== 'unclear' && i.type !== 'missing_accessory').length > 1;
      return { slot, text: `Which pair in order ${order!.id} ${several && issue ? `is the “${ISSUE_LABEL[issue.type]}” complaint about` : 'is this about'}?\n${list}`, suggestions: order!.items.map((_, n) => String(n + 1)) };
    }
    case 'size': {
      const it = issue?.itemIndex !== undefined ? order!.items[issue.itemIndex] : undefined;
      const p = it ? cat.get(it.productId) : undefined;
      const live = p ? cat.inStockSizes(p).filter((s) => s !== it!.size) : [];
      return { slot, text: `Which UK size would you like instead of UK ${it?.size ?? '?'}? Sizes live right now for ${it?.title ?? 'this pair'}: ${live.map((s) => `UK ${s}`).join(', ')}.`, suggestions: live.map((s) => `UK ${s}`) };
    }
    case 'unworn': {
      const t = itemTitle(order, issue!);
      const q = issue?.type === 'authenticity'
        ? `Is **${t}** still unworn?`
        : `Is **${t}** unworn, with the tags, box and invoice all still there? (Trying them on indoors on a clean surface is fine, as long as there is no wear.)`;
      return { slot, text: asked > 0 ? `One more check before I look at the policy: ${q.replace(/^Is /, 'is ').replace(/^/, '')}` : q, suggestions: ['Yes, unworn', "No, I've worn them"] };
    }
    case 'tag':
      return { slot, text: `Is the Kerb tag still attached to **${itemTitle(order, issue!)}**?`, suggestions: ['Yes, tag attached', 'No, it was removed'] };
    case 'address':
      return { slot, text: 'What is the new delivery address? Please include the 6-digit pin code.', suggestions: [] };
  }
}
