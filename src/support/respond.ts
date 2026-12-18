import type { Order, Remedy } from '../types.js';
import type { Citation, Decision } from './types.js';
import type { LLM } from '../llm/types.js';
import { ISSUE_LABEL } from './slots.js';
import { runGuards } from './guards.js';
import { fmtDate } from '../util/time.js';
import { list } from '../util/text.js';

export const REMEDY_LABEL: Record<Remedy, string> = {
  refund: 'a refund', replacement: 'a free replacement', exchange: 'a size exchange', gift_card: 'a Refund Gift Card (store credit)',
  cancel: 'cancellation', cancel_with_fee: 'cancellation with a charge', shipping_fee_refund: 'a shipping-fee refund',
  charge_reversal: 'a reversal of the duplicate charge', investigation: 'a courier trace', authenticity_review: 'a Kerb Verify authenticity review',
  price_match: 'a price match', address_update: 'an address change',
};
const SHORT = (r: Remedy) => REMEDY_LABEL[r].replace(/^an? (free )?/, '');

const cite = (c: Citation) => `[${c.ruleId}] ${c.title} (${c.docTitle}, effective ${fmtDate(c.effective)})`;

/** The remedies the customer chooses between. A courier trace is something we do, not something they pick. */
export const choices = (d: Decision): Remedy[] => (d.allowed.length > 1 ? d.allowed.filter((r) => r !== 'investigation') : d.allowed);

/** Deterministic message for one decision. Used directly with no LLM, and whenever the LLM text fails a guard. */
export function renderDecision(d: Decision): string {
  const lines: string[] = [`**${d.item?.title ?? 'Your order'}: ${ISSUE_LABEL[d.type]}**`];
  const applied = d.citations.filter((c) => c.role === 'applied' && c.decisive);

  if (d.status === 'info') {
    lines.push(d.info ?? '');
    if (d.facts?.length) lines.push(...d.facts.map((f) => `• ${f}`));
    return lines.join('\n');
  }
  if (d.status === 'escalate') {
    lines.push(`I can't safely decide this one myself: ${d.escalationReason}. I'm passing it to a human specialist rather than guess.`);
    const conflict = d.citations.filter((c) => c.role === 'conflict');
    if (conflict.length) lines.push('Policies involved:\n' + conflict.map((c) => `• ${cite(c)}`).join('\n'));
    return lines.join('\n');
  }
  if (d.status === 'recommend') {
    const opts = choices(d);
    if (opts.length > 1) lines.push(`You're eligible for ${list(opts.map((r) => REMEDY_LABEL[r]))}. Which would you prefer?`);
    else lines.push(`${d.wanted && opts[0] === d.wanted ? 'Good news: ' : ''}I can offer ${REMEDY_LABEL[opts[0]]}.`);
    if (d.wanted && !d.allowed.includes(d.wanted) && d.denied.includes(d.wanted)) {
      lines.push(`You asked for ${REMEDY_LABEL[d.wanted]}, but for this case our policy allows ${list(opts.map(SHORT))} only ${applied.map((c) => `[${c.ruleId}]`).join(' ')}.`);
    }
  } else {
    lines.push(`I'm sorry, but this isn't eligible for ${list(d.denied.map((r) => REMEDY_LABEL[r]))} under our policy.`);
  }
  if (d.facts?.length) lines.push(...d.facts.map((f) => `• ${f}`));
  if (applied.length) lines.push('Why:\n' + applied.map((c) => `• ${cite(c)}`).join('\n'));
  for (const c of d.citations.filter((x) => x.role === 'superseded' && x.note)) lines.push(`Policy note: ${c.note}`);
  for (const n of d.notes) lines.push(`Good to know: ${n}.`);
  if (d.status === 'recommend' && d.requires.length) lines.push('Next steps:\n' + d.requires.map((r) => `• ${r}`).join('\n'));
  if (d.followUp) lines.push(d.followUp);
  return lines.join('\n');
}

export function outro(decisions: Decision[]): string {
  if (decisions.some((d) => d.status === 'recommend')) return '\n\nReply **accept** to go ahead, or say **human** if you would like a person to review this.';
  if (decisions.some((d) => d.status === 'deny')) return '\n\nIf you think this is wrong, say **human** and I will pass it to a specialist.';
  return '';
}

export function renderAll(decisions: Decision[]): string {
  const intro = decisions.length > 1 ? `I looked at your ${decisions.length} issues one by one, using the policy that applies to each.\n\n` : '';
  return intro + decisions.map(renderDecision).join('\n\n') + outro(decisions);
}

const SYSTEM = `You are Kerb's support assistant, a sneaker store. Write a warm, concise reply (max 170 words, plain text, light **bold**, "•" bullets).
You receive JSON "decisions" that a policy engine already made. You must NOT change them.
Hard rules:
- Use ONLY facts in the JSON. Never invent policies, amounts, dates, durations, fees or remedies.
- Cite policies with their IDs in square brackets exactly as given, for example [D1]. Never cite an ID that is not in the JSON.
- Remedies in "denied" or "held" must not be offered, promised or hinted at; say clearly they are not available (or are being confirmed by a person) and cite why.
- If "supersession_notes" exist, explain in one sentence which policy took precedence and why.
- If "follow_up" exists, say it plainly. If status is "escalate", say a person will review and why; promise no outcome.
- Include the "next_steps" and the "facts" lines (fees, amounts, dates) exactly as written.
- Do not write a closing question about accepting; the system adds that.
- If the customer reports a problem, open with one short, sincere line acknowledging it. Never say "Welcome", never say "we hope you are loving" or similar, and never add a sign-off such as "Warm regards". Use the field names in plain words (say "next steps", never next_steps).`;

export interface ComposeCtx { order?: Order; userText: string }
export interface Composed { text: string; used: boolean; fallback?: string; guards: string[] }

export async function composeReply(llm: LLM, decisions: Decision[], ctx: ComposeCtx): Promise<Composed> {
  const template = renderAll(decisions);
  if (!llm.available) return { text: template, used: false, guards: ['no LLM configured: deterministic template used'] };
  const payload = {
    customer_first_name: ctx.order?.customer.name.split(' ')[0],
    order_id: ctx.order?.id,
    decisions: decisions.map((d) => ({
      item: d.item?.title, issue: ISSUE_LABEL[d.type], status: d.status,
      allowed: d.allowed.map((r) => REMEDY_LABEL[r]), denied: d.denied.map((r) => REMEDY_LABEL[r]), held: (d.held ?? []).map((r) => REMEDY_LABEL[r]),
      customer_asked_for: d.wanted ? REMEDY_LABEL[d.wanted] : null, facts: d.facts ?? [], next_steps: d.requires, notes: d.notes,
      supersession_notes: d.citations.filter((c) => c.role === 'superseded' && c.note).map((c) => c.note), follow_up: d.followUp ?? null,
      escalation_reason: d.escalationReason ?? null, info: d.info ?? null,
      policies: d.citations.filter((c) => c.role !== 'superseded').map((c) => ({ id: c.ruleId, title: c.title, document: c.docTitle, effective: fmtDate(c.effective), excerpt: c.text })),
    })),
  };
  const grounding = JSON.stringify(payload) + ' ' + ctx.userText + ' ' + decisions.flatMap((d) => d.citations.map((c) => `${c.text} ${c.note ?? ''}`)).join(' ');
  const ids = new Set(decisions.flatMap((d) => d.citations.map((c) => c.ruleId)));
  try {
    const text = (await llm.complete({ tier: 'large', system: SYSTEM, user: JSON.stringify(payload), maxTokens: 500 })).trim();
    const g = runGuards(text, decisions, grounding, ids);
    if (!g.ok) return { text: template, used: false, fallback: `guard rejected the model's reply (${g.problems[0]})`, guards: g.problems.map((p) => `rejected: ${p}`) };
    return { text: text + outro(decisions), used: true, guards: ['citations, figures, ids and remedy promises checked'] };
  } catch (e) {
    return { text: template, used: false, fallback: `LLM error: ${(e as Error).message.slice(0, 80)}`, guards: ['LLM unavailable: deterministic template used'] };
  }
}
