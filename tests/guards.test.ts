import { describe, expect, it } from 'vitest';
import { checkCited, checkCitations, checkFigures, checkIds, checkPromises, figures, runGuards } from '../src/support/guards.js';
import type { Decision } from '../src/support/types.js';

const decision = (over: Partial<Decision> = {}): Decision => ({ issueId: 'i1', issue: 'damaged', status: 'decided', allowed: ['replacement'], denied: ['refund'], held: [], requires: [], notes: [], citations: [{ ruleId: 'P2', docTitle: 'Custom', effective: '2026-12-05', role: 'applied', decisive: true, summary: '' }], ...over } as Decision);

describe('numeric grounding', () => {
  it('extracts amounts, durations, percentages and number words, but not ids, citations, list markers or pin codes', () => {
    const f = figures('Order KRB-10001 [P2] costs ₹1,349.85.\n1. Pick up within 3 calendar days, refund in seven to ten working days. Pin 411045.');
    expect([...f].sort((a, b) => a - b)).toEqual([3, 7, 10, 1349.85]);
  });

  it('passes a reply whose figures all come from the facts', () => {
    expect(checkFigures('The 72-hour window closes soon. You pay ₹900.', 'Window: 72 hours. Fee: ₹900').ok).toBe(true);
  });

  it('rejects an invented figure', () => {
    const r = checkFigures('You will get ₹5,000 back within 3 days.', 'Refund: ₹4,500. Window: 3 days');
    expect(r.ok).toBe(false);
    expect(r.problem).toMatch(/5000/);
  });
});

describe('citations and ids', () => {
  it('rejects a citation that was not retrieved', () => {
    expect(checkCitations('See [P2] and [Z9].', new Set(['P2'])).ok).toBe(false);
    expect(checkCitations('See [P2].', new Set(['P2'])).ok).toBe(true);
  });
  it('rejects an order or ticket id that is not in the facts', () => {
    expect(checkIds('Your case ESC-0042 is open.', 'ticket ESC-0001').ok).toBe(false);
    expect(checkIds('Your case ESC-0001 is open.', 'ticket ESC-0001').ok).toBe(true);
  });
});

describe('promises', () => {
  it('rejects a reply that offers a remedy the policy denied', () => {
    expect(checkPromises('Good news, I can refund you in full.', [decision()]).ok).toBe(false);
  });
  it('allows explaining that the remedy is not available', () => {
    expect(checkPromises("I can't offer a refund, only a replacement.", [decision()]).ok).toBe(true);
  });
  it('rejects offering a remedy that is on hold', () => {
    expect(checkPromises('I will issue your gift card now.', [decision({ allowed: [], denied: [], held: ['gift_card'] })]).ok).toBe(false);
  });
  it('does not police an escalation', () => {
    expect(checkPromises('A person will review the refund.', [decision({ status: 'escalate' })]).ok).toBe(true);
  });
});

describe('citation of the deciding policy', () => {
  it('requires the decisive policy to be cited', () => {
    expect(checkCited('We will replace it.', [decision()]).ok).toBe(false);
    expect(checkCited('We will replace it [P2].', [decision()]).ok).toBe(true);
  });
});

describe('runGuards', () => {
  it('collects every problem', () => {
    const r = runGuards('Refund of ₹9,999 [Z9].', [decision()], 'only replacement', new Set(['P2']));
    expect(r.ok).toBe(false);
    expect(r.problems.length).toBeGreaterThanOrEqual(2);
  });
});
