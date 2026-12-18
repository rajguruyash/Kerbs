import type { Decision } from './types.js';

export interface GuardResult { ok: boolean; problem?: string }

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40 };
const ID = /\b[A-Z]{2,4}-\d{3,5}\b/g;

/** Every figure in a piece of text: amounts, durations, percentages, ranges. IDs, citations and list markers are not figures. */
export function figures(text: string): Set<number> {
  const t = text
    .replace(ID, ' ')
    .replace(/\[[A-Z]+\d+[a-z]?(?:\.\d+)?\]/g, ' ')
    .replace(/^\s*\d+[.)]\s+/gm, ' ')
    .replace(/\b\d{6}\b/g, ' '); // pin codes
  const out = new Set<number>();
  for (const m of t.matchAll(/\d[\d,]*(?:\.\d+)?/g)) out.add(Number(m[0].replace(/,/g, '')));
  for (const m of t.toLowerCase().matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty)\b(?=\s+(?:to\s+\w+\s+)?(?:hours?|days?|weeks?|minutes?|percent|%|working|business|calendar))/g)) out.add(WORDS[m[1]]);
  return out;
}

/** The model may not introduce a number that is not in the facts it was given. */
export function checkFigures(reply: string, grounding: string): GuardResult {
  const allowed = figures(grounding);
  for (const n of figures(reply)) if (!allowed.has(n)) return { ok: false, problem: `reply states ${n}, which is not in the facts it was given` };
  return { ok: true };
}

export function checkCitations(reply: string, allowedIds: Set<string>): GuardResult {
  const bad = [...reply.matchAll(/\[([A-Z]+\d+[a-z]?(?:\.\d+)?)\]/g)].map((m) => m[1]).find((c) => !allowedIds.has(c));
  return bad ? { ok: false, problem: `cited ${bad}, which is not in the retrieved context` } : { ok: true };
}

export function checkIds(reply: string, grounding: string): GuardResult {
  for (const id of reply.match(ID) ?? []) if (!grounding.includes(id)) return { ok: false, problem: `mentioned ${id}, which is not in the facts it was given` };
  return { ok: true };
}

const WORD: Record<string, RegExp> = {
  refund: /refund/i, replacement: /replac/i, exchange: /exchang|swap/i, gift_card: /gift card|store credit/i,
  cancel: /cancel/i, price_match: /price[- ]?match/i, authenticity_review: /authenticity review|verify review/i,
};
const HEDGE = /\b(not|no|n't|cannot|can't|isn't|aren't|unable|only|instead|longer|ineligible|unfortunately|sorry|if you|rather|unless|without|except|doesn't|don't|won't|held|confirm)\b/i;

/** A reply must not offer a remedy that the policy engine denied or put on hold. */
export function checkPromises(reply: string, decisions: Decision[]): GuardResult {
  const sentences = reply.split(/(?<=[.!?\n])/);
  for (const d of decisions) {
    if (d.status === 'escalate') continue;
    const blocked = [...d.denied, ...(d.held ?? [])];
    for (const r of blocked) {
      const re = WORD[r];
      if (!re) continue;
      if (d.allowed.includes(r)) continue;
      const promise = sentences.find((s) => re.test(s) && !HEDGE.test(s));
      if (promise) return { ok: false, problem: `reply seems to offer ${r.replace('_', ' ')}, which the policy does not allow here` };
    }
  }
  return { ok: true };
}

/** Each decision's decisive policy must be cited at least once, so the customer can see why. */
export function checkCited(reply: string, decisions: Decision[]): GuardResult {
  const cited = new Set([...reply.matchAll(/\[([A-Z]+\d+[a-z]?)\]/g)].map((m) => m[1]));
  for (const d of decisions) {
    if (d.status === 'escalate' || d.status === 'info') continue;
    const must = d.citations.filter((c) => c.role === 'applied' && c.decisive).map((c) => c.ruleId);
    if (must.length && !must.some((id) => cited.has(id))) return { ok: false, problem: 'reply cites none of the policies that decided this' };
  }
  return { ok: true };
}

/** Internal field names ("next_steps") must never reach the customer. */
export function checkNoKeys(reply: string): GuardResult {
  const k = reply.match(/\b(next_steps|customer_asked_for|supersession_notes|follow_up|escalation_reason|order_id|customer_first_name)\b/);
  return k ? { ok: false, problem: `reply leaks the internal field name ${k[0]}` } : { ok: true };
}

/** When two policies conflict and the engine could not choose, the reply must not claim that one of them won. */
export function checkConflictClaims(reply: string, decisions: Decision[]): GuardResult {
  const unsettled = decisions.some((d) => d.citations.some((c) => c.role === 'conflict'));
  if (unsettled && /\b(takes?|took|has|have|given) precedence|\bprevails?\b|\bsupersede[sd]?\b|\boverrides?\b|\boverrode\b/i.test(reply)) return { ok: false, problem: 'reply says one of two conflicting policies won, but the engine left it open' };
  return { ok: true };
}

export function runGuards(reply: string, decisions: Decision[], grounding: string, allowedCitations: Set<string>): { ok: boolean; problems: string[] } {
  const results = [checkNoKeys(reply), checkConflictClaims(reply, decisions), checkCitations(reply, allowedCitations), checkFigures(reply, grounding), checkIds(reply, grounding), checkPromises(reply, decisions), checkCited(reply, decisions)];
  const problems = results.filter((r) => !r.ok).map((r) => r.problem!);
  return { ok: problems.length === 0, problems };
}
