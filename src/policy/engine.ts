import type { Cond, PolicyRule, Remedy } from '../types.js';
import { SCOPE_FACTS, SCOPE_LABEL } from './facts.js';
import { list, unique } from '../util/text.js';

export type Facts = Record<string, boolean | number | undefined>;

export function matchCond(actual: boolean | number | undefined, c: Cond): boolean {
  if (actual === undefined) return false; // an unknown fact never satisfies a condition
  if (typeof c === 'object') {
    const n = Number(actual);
    return (c.lt === undefined || n < c.lt) && (c.lte === undefined || n <= c.lte) && (c.gt === undefined || n > c.gt) && (c.gte === undefined || n >= c.gte);
  }
  return actual === c;
}

const allMatch = (when: Record<string, Cond>, facts: Facts) => Object.entries(when).every(([k, c]) => matchCond(facts[k], c));

export function ruleApplies(rule: PolicyRule, issueType: string, facts: Facts): boolean {
  if (!rule.issue.includes('*') && !rule.issue.includes(issueType)) return false;
  if (!allMatch(rule.when, facts)) return false;
  return rule.whenAny.length === 0 || rule.whenAny.some((w) => allMatch(w, facts));
}

/** The scope facts a rule needs to be true: custom pairs, final sale, a sale order, a Surprise Box, Now/Xpress, COD. More = more specific. */
export function scopeKeys(r: PolicyRule): string[] {
  const keys = new Set<string>();
  for (const [k, c] of Object.entries(r.when)) if ((SCOPE_FACTS as readonly string[]).includes(k) && c === true) keys.add(k);
  if (r.whenAny.length) for (const k of SCOPE_FACTS) if (r.whenAny.every((w) => w[k] === true)) keys.add(k);
  return [...keys];
}

export interface Superseded {
  rule: PolicyRule;
  by: PolicyRule;
  reason: 'explicit' | 'narrower-scope' | 'newer';
  material: boolean; // would the customer have got a different answer from the replaced rule?
}

export interface Dispute {
  a: PolicyRule;
  b: PolicyRule;
  remedies: Remedy[]; // what the two rules disagree about
  reason: string;
}

export interface Resolution {
  applicable: PolicyRule[];
  live: PolicyRule[];
  superseded: Superseded[];
  allowed: Remedy[];
  denied: Remedy[];
  held: Remedy[]; // remedies two rules disagree about and nothing in the data can settle
  disputes: Dispute[];
  requires: string[];
  notes: string[];
  /** none: no rule decides this. decided: clear answer. partial: clear answer plus a held remedy. unresolved: nothing is clear, a human must decide. */
  status: 'none' | 'decided' | 'partial' | 'unresolved';
}

const clashing = (a: PolicyRule, b: PolicyRule): Remedy[] =>
  unique([...a.allow.filter((x) => b.deny.includes(x)), ...b.allow.filter((x) => a.deny.includes(x))]);

/**
 * Decide which of the applicable rules govern. Precedence:
 *  1. a rule that explicitly `supersedes` another replaces it
 *  2. when two rules disagree: the narrower rule (more scope facts: custom, final sale, Surprise Box...) beats the general
 *     one, unless the general one is NEWER than the specific one, which makes the intent ambiguous
 *  3. at equal scope the newer effective date wins
 *  4. equal scope and equal date: nothing in the data can settle it. Only the disputed remedies are held back for a human;
 *     everything the rules agree on is still answered.
 */
export function resolve(rules: PolicyRule[], issueType: string, facts: Facts, now: Date): Resolution {
  const today = now.toISOString().slice(0, 10);
  const seen = new Set<string>();
  const applicable = rules.filter((r) => !seen.has(r.id) && seen.add(r.id) && r.effective <= today && ruleApplies(r, issueType, facts));
  let live = [...applicable];
  const superseded: Superseded[] = [];
  const disputes: Dispute[] = [];

  const drop = (loser: PolicyRule, by: PolicyRule, reason: Superseded['reason']) => {
    superseded.push({ rule: loser, by, reason, material: false });
    live = live.filter((x) => x !== loser);
  };

  for (let again = true; again;) {
    again = false;
    for (const r of live) {
      const old = live.find((x) => r.supersedes.includes(x.id));
      if (old) { drop(old, r, 'explicit'); again = true; break; }
    }
  }

  const handled = new Set<string>();
  for (let guard = 0; guard < 30; guard++) {
    let pair: [PolicyRule, PolicyRule, Remedy[]] | undefined;
    for (let i = 0; i < live.length && !pair; i++) {
      for (let j = i + 1; j < live.length && !pair; j++) {
        const rem = clashing(live[i], live[j]);
        if (rem.length && !handled.has(`${live[i].id}|${live[j].id}`)) pair = [live[i], live[j], rem];
      }
    }
    if (!pair) break;
    const [a, b, remedies] = pair;
    const sa = scopeKeys(a).length, sb = scopeKeys(b).length;
    if (sa !== sb) {
      const winner = sa > sb ? a : b, loser = winner === a ? b : a;
      if (loser.effective > winner.effective) {
        handled.add(`${a.id}|${b.id}`);
        disputes.push({ a, b, remedies, reason: `${loser.id} is newer than ${winner.id} but less specific, so it is unclear which of them governs` });
      } else drop(loser, winner, 'narrower-scope');
    } else if (a.effective !== b.effective) {
      const winner = a.effective > b.effective ? a : b;
      drop(winner === a ? b : a, winner, 'newer');
    } else {
      handled.add(`${a.id}|${b.id}`);
      disputes.push({ a, b, remedies, reason: `${a.id} and ${b.id} give opposite answers for the same kind of order and took effect on the same date` });
    }
  }

  const held = unique(disputes.flatMap((d) => d.remedies));
  const allowedAll = unique(live.flatMap((r) => r.allow));
  const allowed = allowedAll.filter((r) => !held.includes(r));
  const denied = unique(live.flatMap((r) => r.deny)).filter((r) => !allowedAll.includes(r) && !held.includes(r));
  // Next steps that exist only to claim a held remedy are not shown until a human settles it.
  const requires = unique(live.filter((r) => !(r.allow.length && r.allow.every((x) => held.includes(x)))).flatMap((r) => r.requires));
  const notes = unique(live.flatMap((r) => r.notes));
  // A replaced rule is only worth mentioning if it would have given the customer a different answer than the rule that replaced it.
  for (const s of superseded) s.material = clashing(s.rule, s.by).length > 0;
  const status: Resolution['status'] = held.length ? (allowed.length || denied.length ? 'partial' : 'unresolved') : allowed.length || denied.length ? 'decided' : 'none';
  return { applicable, live, superseded, allowed, denied, held, disputes, requires, notes, status };
}

export const scopeWords = (r: PolicyRule): string => list(scopeKeys(r).map((k) => SCOPE_LABEL[k] ?? k), 'and');
