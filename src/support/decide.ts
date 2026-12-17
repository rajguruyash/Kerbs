import type { Chunk, IssueType, Order, OrderItem, Remedy } from '../types.js';
import type { CaseState, Citation, Decision, Issue } from './types.js';
import type { AgentDeps, Trace } from './deps.js';
import { bodyOf, r2 } from './deps.js';
import { resolve, scopeWords, type Facts, type Resolution } from '../policy/engine.js';
import { buildFacts } from '../policy/buildFacts.js';
import { cancelDeduction, exchangeFee, P, surpriseCancelCharge } from '../policy/params.js';
import { trackingSummary } from '../shop/tracking.js';
import { addHours, addWorkingDays, fmtDate, fmtDateTime, fmtDay, inr } from '../util/time.js';
import { list } from '../util/text.js';
import { REMEDY_LABEL } from './respond.js';

const NEEDS_DELIVERY: IssueType[] = ['damaged', 'wrong_item', 'size_exchange', 'change_of_mind', 'authenticity'];

/** Policy for an issue is found by filtering on the issue type, not by similarity: a decision has to see EVERY rule that could apply, including a newer one that supersedes the obvious one. */
async function loadRules(deps: AgentDeps, type: IssueType, trace: Trace): Promise<Chunk[]> {
  const chunks = await deps.store.rulesForIssue(type);
  for (const c of chunks) {
    if (!trace.retrieved.some((r) => r.id === c.id)) {
      trace.retrieved.push({ id: c.id, doc: c.docTitle, score: 1, coverage: 1, vector: 0, lexical: 0, why: [`rule for issue=${type}`], stale: !!c.supersededBy, conflict: !!c.conflictsWith?.length });
    }
  }
  return chunks;
}

const describeRule = (r: { allow: Remedy[]; deny: Remedy[] }) =>
  r.allow.length ? `offered ${list(r.allow.map((x) => REMEDY_LABEL[x]))}` : `did not allow ${list(r.deny.map((x) => REMEDY_LABEL[x]))}`;

function windowFacts(type: IssueType, order: Order, saleOrder: boolean, now: Date): string[] {
  if (!order.deliveredAt) return [];
  const hours = type === 'damaged' ? P.damageHours : type === 'wrong_item' ? P.wrongItemHours : undefined;
  const days = type === 'size_exchange' ? (saleOrder ? P.saleExchangeDays : P.sizeExchangeDays) : type === 'authenticity' ? P.buyerPromiseDays : undefined;
  if (!hours && !days) return [];
  const closes = addHours(order.deliveredAt, hours ?? days! * 24);
  return [`Delivered ${fmtDateTime(order.deliveredAt)}. The ${hours ? `${hours}-hour` : `${days}-day`} window ${closes.getTime() < now.getTime() ? 'closed' : 'closes'} ${fmtDateTime(closes)}.`];
}

export interface DecideResult { decision: Decision; followUp?: { reason: string } }

export async function decideIssue(deps: AgentDeps, state: CaseState, order: Order, issue: Issue, trace: Trace): Promise<DecideResult> {
  const now = deps.now?.() ?? new Date();
  const type = issue.type as IssueType;
  const item: OrderItem | undefined = issue.itemIndex !== undefined ? order.items[issue.itemIndex] : order.items.length === 1 ? order.items[0] : undefined;
  const base: Decision = { issueId: issue.id, type, item, status: 'info', allowed: [], denied: [], held: [], requires: [], citations: [], notes: [], wanted: issue.wanted, facts: [] };
  const done = (d: Decision, followUp?: { reason: string }): DecideResult => ({ decision: d, followUp });
  const facts = buildFacts(order, item, issue, now, deps.catalogue);
  const tracking = trackingSummary(order, now);
  const cite = async (ids: string[]): Promise<Citation[]> =>
    (await deps.store.getChunks(ids)).map((c) => ({ ruleId: c.id, title: c.title, docTitle: c.docTitle, effective: c.effective, text: bodyOf(c), role: 'applied' as const, decisive: false }));

  // ---- questions answered from the order record, no policy decision needed ----
  if (order.cancelledAt && type !== 'refund_status' && type !== 'billing') {
    return done({ ...base, info: `Order ${order.id} was already cancelled on ${fmtDate(order.cancelledAt)}, so there is nothing further to ${type === 'cancel_order' ? 'cancel' : 'claim'} on it. If a refund is missing, ask me about the refund.` });
  }
  if (type === 'refund_status') {
    const r = order.refund;
    const citations = await cite(['F2']);
    if (!r) return done({ ...base, citations, info: `I don't see a refund on order ${order.id} yet. A refund starts once a return, cancellation or claim is approved. After approval: pickup within ${P.pickupCalendarDays} calendar days, inspection within ${P.inspectionBusinessDays} business days, and the refund within ${P.refundBusinessDays} business days, so ${P.refundWorkingDays[0]} to ${P.refundWorkingDays[1]} working days end to end [F2].` });
    const line = r.status === 'processed' ? `Your refund of ${inr(r.amount)} was issued on ${fmtDate(r.processedAt ?? now)}. Your bank may take a few extra days to show the credit [F2].`
      : r.status === 'inspection_passed' ? `The pair passed inspection on ${fmtDate(r.inspectedAt ?? r.requestedAt)}. The refund of ${inr(r.amount)} is issued within ${P.refundBusinessDays} business days of that, which is by ${fmtDay(addWorkingDays(r.inspectedAt ?? r.requestedAt, P.refundBusinessDays))} [F2].`
      : r.status === 'inspection_pending' ? `We have the pair and are inspecting it. Inspection takes up to ${P.inspectionBusinessDays} business days, then the refund is issued within ${P.refundBusinessDays} business days [F2].`
      : `Your refund request was logged on ${fmtDate(r.requestedAt)}. Pickup is arranged within ${P.pickupCalendarDays} calendar days, and the whole journey takes ${P.refundWorkingDays[0]} to ${P.refundWorkingDays[1]} working days [F2].`;
    return done({ ...base, citations, info: line, facts: [`Refund amount: ${inr(r.amount)} to ${r.method === 'original' ? 'the original payment method' : r.method === 'gift_card' ? 'a Kerb Gift Card' : r.method === 'neft' ? 'your bank account (NEFT)' : 'a destination a person is confirming'}.`] });
  }
  if (NEEDS_DELIVERY.includes(type) && !facts.delivered) {
    if (type === 'change_of_mind') return decideIssue(deps, state, order, { ...issue, type: 'cancel_order' }, trace).then((r) => ({ ...r, decision: { ...r.decision, type: 'cancel_order', facts: [`Your order has not been delivered yet, so I checked cancellation instead of a return.`, ...(r.decision.facts ?? [])] } }));
    return done({ ...base, info: `Order ${order.id} hasn't been delivered yet (${tracking.headline.replace(`Order ${order.id} is `, 'it is ')}). I can only look into this once it arrives. If the courier shows it as delivered and you don't have it, tell me and I'll check that instead.`, facts: tracking.lines });
  }
  if (type === 'missing_package' && !facts.dispatched) {
    return done({ ...base, info: `Order ${order.id} has not been dispatched yet, so nothing is lost: ${tracking.headline.replace(`Order ${order.id} is `, 'it is ')}`, facts: tracking.lines });
  }

  // ---- policy decision ----
  const ruleChunks = await loadRules(deps, type, trace);
  const byRule = new Map(ruleChunks.filter((c) => c.rule).map((c) => [c.id, c]));
  const res: Resolution = resolve(ruleChunks.flatMap((c) => (c.rule ? [c.rule] : [])), type, facts as Facts, now);
  (trace.rulesChecked ??= []).push({ issue: type, fetched: ruleChunks.length, applicable: res.applicable.map((r) => r.id), live: res.live.map((r) => r.id), held: res.held });

  const cited = (id: string, role: Citation['role'], note?: string): Citation => {
    const c = byRule.get(id)!;
    const r = c.rule!;
    return { ruleId: id, title: c.title, docTitle: c.docTitle, effective: c.effective, text: bodyOf(c), role, note, decisive: r.allow.length + r.deny.length > 0 };
  };

  if (res.status === 'unresolved') {
    const d = res.disputes[0];
    return done({ ...base, status: 'escalate', held: res.held, escalationReason: d.reason, citations: [cited(d.a.id, 'conflict'), cited(d.b.id, 'conflict')] }, { reason: d.reason });
  }
  if (res.status === 'none') {
    // The rules say nothing: for delivery questions the order record answers, otherwise a person decides. Never a guess.
    if (['late_delivery', 'missing_package', 'address_change'].includes(type)) {
      const wd = facts.workingDaysSinceVerification as number | undefined;
      const within = !facts.dispatched && wd !== undefined && wd <= P.dispatchPeakWorkingDays;
      return done({ ...base, citations: await cite(['S1']), info: `${tracking.headline}${within ? ` That is still inside the normal dispatch window (${P.dispatchWorkingDays[0]} to ${P.dispatchWorkingDays[1]} working days after verification, up to ${P.dispatchPeakWorkingDays} in peak periods) [S1].` : ''}`, facts: tracking.lines });
    }
    return done({ ...base, status: 'escalate', escalationReason: 'none of the policies I retrieved covers this situation, and I will not guess' }, { reason: 'no policy covers this situation' });
  }

  const supersededNote = (s: Resolution['superseded'][number]): string => {
    if (s.reason === 'explicit') return `${s.rule.id} (${s.rule.docTitle}) ${describeRule(s.rule)}, but ${s.by.id} (${s.by.docTitle}, effective ${fmtDate(s.by.effective)}) replaced it.`;
    if (s.reason === 'narrower-scope') return `${s.rule.id} is the general rule, but ${s.by.id} is specific to ${scopeWords(s.by)} and takes precedence.`;
    return `${s.rule.id} and ${s.by.id} cover the same case; ${s.by.id} is newer (effective ${fmtDate(s.by.effective)}), so it governs.`;
  };
  // A rule whose only remedy is the disputed one is shown as part of the dispute, not as a reason for the answer.
  const onlyDisputed = (r: { allow: Remedy[] }) => r.allow.length > 0 && r.allow.every((x) => res.held.includes(x));
  const citations: Citation[] = [
    ...res.live.filter((r) => r.allow.length || r.deny.length || r.requires.length).map((r) => cited(r.id, onlyDisputed(r) ? 'conflict' : 'applied')),
    ...res.superseded.filter((s) => s.material).map((s) => cited(s.rule.id, 'superseded', supersededNote(s))),
  ];
  for (const x of res.disputes) for (const r of [x.a, x.b]) if (!citations.some((c) => c.ruleId === r.id)) citations.push(cited(r.id, 'conflict'));

  const lines: string[] = [...windowFacts(type, order, order.campaign === 'year-end-2026', now)];
  if (res.allowed.includes('exchange') && item) lines.push(`Exchange fee: ${inr(exchangeFee(item.price))} (the higher of ${inr(P.exchangeFeeMin)} or ${P.exchangeFeePct}% of ${inr(item.price)}), payable before we process the swap.`);
  if (res.allowed.includes('cancel')) {
    if (order.paymentMethod === 'cod') lines.push(`Cash on delivery: the ${P.codAdvancePct}% online advance (${inr(order.codAdvance ?? 0)}) is not refunded.`);
    else { const ded = cancelDeduction(order.total); lines.push(`Refund after the ${P.cancelDeductionPct}% banking deduction: ${inr(r2(order.total - ded))} (${inr(order.total)} minus ${inr(ded)}).`); }
  }
  if (res.allowed.includes('cancel_with_fee')) {
    const paid = order.items.filter((i) => i.surpriseBox).reduce((a, i) => a + i.price, 0) || order.total;
    const fee = surpriseCancelCharge(paid);
    lines.push(`Cancellation charge: ${inr(fee)} (${P.surpriseFeePct}% of the ${inr(paid)} you paid). The remaining ${inr(r2(paid - fee))} comes back as a Refund Gift Card.`);
  }
  if (res.allowed.includes('cancel') || res.allowed.includes('cancel_with_fee')) {
    // Two policies in force on the same day disagree about where a cancellation refund goes. Say so; never pick one.
    const topic = (await deps.store.chunksByTopic('cancel_refund_destination')).filter((c) => c.conflictsWith?.length);
    if (topic.length) {
      for (const c of topic) citations.push({ ruleId: c.id, title: c.title, docTitle: c.docTitle, effective: c.effective, text: bodyOf(c), role: 'conflict', decisive: false });
      if (res.allowed.includes('cancel')) {
        const reason = `where a cancellation refund goes: ${topic.map((c) => c.id).join(' and ')} disagree`;
        const d: Decision = { ...base, status: 'recommend', allowed: res.allowed, denied: res.denied, held: res.held, requires: res.requires, notes: res.notes, citations, facts: lines };
        d.followUp = `One part is unsettled, where the refund goes: ${topic.map((c) => `[${c.id}] (${c.docTitle}) says "${bodyOf(c)}"`).join(' while ')} Both took effect on the same day, so I can't tell which one is right. I've opened case {TICKET} so a person confirms the destination; the cancellation itself is not affected.`;
        return done(d, { reason });
      }
    }
  }

  const d: Decision = {
    ...base, status: res.allowed.length ? 'recommend' : 'deny', allowed: res.allowed, denied: res.denied, held: res.held, requires: res.requires, notes: res.notes, citations, facts: lines,
  };
  if (res.status === 'partial') {
    const x = res.disputes[0];
    const held = list(res.held.map((r) => REMEDY_LABEL[r]));
    d.followUp = `One part is unsettled: ${held}. [${x.a.id}] (${x.a.docTitle}) and [${x.b.id}] (${x.b.docTitle}) give opposite answers for this kind of order and took effect on the same date, so I can't tell which one governs. I've opened case {TICKET} so a person confirms it; everything above still stands.`;
    return done(d, { reason: x.reason });
  }
  return done(d);
}
