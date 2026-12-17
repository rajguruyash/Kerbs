import { describe, expect, it } from 'vitest';
import { resolve, type Facts } from '../src/policy/engine.js';
import { buildCorpus } from '../src/rag/ingest.js';
import { loadDocs } from '../src/node/load.js';
import { products } from '../src/data.js';
import type { PolicyRule } from '../src/types.js';
import { NOW } from './helpers.js';

const rules = buildCorpus(loadDocs(), products).chunks.flatMap((c) => (c.rule ? [c.rule] : []));
const forIssue = (issue: string) => rules.filter((r) => r.issue.includes(issue) || r.issue.includes('*'));
const run = (issue: string, facts: Facts, now = NOW) => resolve(forIssue(issue), issue, facts, now);
const ids = (rs: PolicyRule[]) => rs.map((r) => r.id).sort();

const damaged = (extra: Facts = {}): Facts => ({ delivered: true, hoursSinceDelivery: 26, personalized: false, finalSale: false, ...extra });

describe('damaged on arrival', () => {
  it('an ordinary pair inside 72 hours gets a replacement or a refund', () => {
    const r = run('damaged', damaged());
    expect(r.status).toBe('decided');
    expect(r.allowed).toEqual(expect.arrayContaining(['replacement', 'refund']));
    expect(ids(r.live)).toContain('D1');
  });

  it('the old 48-hour cut-off in the shipping policy is replaced by the newer 72-hour rule, and that matters at 60 hours', () => {
    const r = run('damaged', damaged({ hoursSinceDelivery: 60 }));
    expect(r.allowed).toContain('refund');
    const s = r.superseded.find((x) => x.rule.id === 'S10b');
    expect(s?.by.id).toBe('D1');
    expect(s?.reason).toBe('explicit');
    expect(s?.material).toBe(true); // S10b would have said no
  });

  it('inside 48 hours the old and new rules agree, so the replaced one is not worth mentioning', () => {
    const r = run('damaged', damaged({ hoursSinceDelivery: 20 }));
    const s = r.superseded.find((x) => x.rule.id === 'S10');
    expect(s?.material).toBe(false);
  });

  it('a custom pair is replaced, never refunded: the newer custom-pair update beats the general rule and the older custom rule', () => {
    const r = run('damaged', damaged({ personalized: true }));
    expect(r.allowed).toEqual(['replacement']);
    expect(r.denied).toContain('refund');
    expect(ids(r.live)).toContain('P2');
    expect(r.superseded.map((s) => s.rule.id)).toEqual(expect.arrayContaining(['P1b']));
    expect(r.held).toEqual([]);
    expect(r.status).toBe('decided');
  });

  it('is denied after 72 hours, and the boundary is inclusive', () => {
    expect(run('damaged', damaged({ hoursSinceDelivery: 72 })).allowed).toContain('refund');
    const late = run('damaged', damaged({ hoursSinceDelivery: 72.5 }));
    expect(late.allowed).toEqual([]);
    expect(late.denied).toEqual(expect.arrayContaining(['refund', 'replacement']));
  });

  it('never treats an unknown fact as true', () => {
    const r = run('damaged', { delivered: true });
    expect(r.allowed).toEqual([]);
  });
});

describe('change of mind', () => {
  const sale = (extra: Facts = {}): Facts => ({ delivered: true, daysSinceDelivery: 6, saleOrder: true, unworn: true, finalSale: false, ...extra });

  it('is refused for a normal order', () => {
    const r = run('change_of_mind', { delivered: true, daysSinceDelivery: 3, saleOrder: false, unworn: true });
    expect(r.allowed).toEqual([]);
    expect(r.denied).toEqual(expect.arrayContaining(['refund']));
  });

  it('a Year-End Sale order gets store credit, not a refund', () => {
    const r = run('change_of_mind', sale());
    expect(r.allowed).toEqual(['gift_card']);
    expect(r.denied).toContain('refund');
  });

  it('two same-date policies that disagree (sale terms vs final sale) are held for a person, not guessed', () => {
    const r = run('change_of_mind', sale({ finalSale: true }));
    expect(r.held).toContain('gift_card');
    expect(r.allowed).not.toContain('gift_card');
    expect(r.denied).not.toContain('gift_card');
    expect(r.disputes.map((d) => [d.a.id, d.b.id].sort())).toEqual([['C1', 'H1']]);
    expect(['partial', 'unresolved']).toContain(r.status);
  });

  it('a worn pair is not eligible for store credit', () => {
    const r = run('change_of_mind', sale({ unworn: false }));
    expect(r.allowed).toEqual([]);
  });
});

describe('cancellations', () => {
  const placed = (extra: Facts = {}): Facts => ({ cancelled: false, dispatched: false, hoursSincePlaced: 1, sellerConfirmed: false, nowOrXpress: false, surpriseBox: false, cod: false, ...extra });

  it('within 3 hours and not confirmed: allowed', () => {
    expect(run('cancel_order', placed()).allowed).toContain('cancel');
  });
  it('after 3 hours: denied', () => {
    const r = run('cancel_order', placed({ hoursSincePlaced: 5 }));
    expect(r.allowed).toEqual([]);
    expect(r.denied).toContain('cancel');
  });
  it('once the seller has confirmed: denied', () => {
    expect(run('cancel_order', placed({ sellerConfirmed: true })).allowed).toEqual([]);
  });
  it('Kerb Now and Xpress: denied even inside the window', () => {
    const r = run('cancel_order', placed({ nowOrXpress: true }));
    expect(r.allowed).toEqual([]);
    expect(r.denied).toContain('cancel');
  });
  it('a Surprise Box inside 5 minutes: cancel with a charge, not a free cancel (the specific rule beats the general one)', () => {
    const r = run('cancel_order', placed({ surpriseBox: true, minutesSinceReveal: 3, hoursSincePlaced: 0.1 }));
    expect(r.allowed).toEqual(['cancel_with_fee']);
    expect(r.denied).toContain('cancel');
    expect(r.superseded.map((s) => s.rule.id)).toContain('X1');
  });
  it('a Surprise Box after 5 minutes: nothing', () => {
    const r = run('cancel_order', placed({ surpriseBox: true, minutesSinceReveal: 9, hoursSincePlaced: 0.2 }));
    expect(r.allowed).toEqual([]);
  });
  it('a COD order carries the advance note', () => {
    expect(run('cancel_order', placed({ cod: true })).notes.join(' ')).toMatch(/advance/i);
  });
});

describe('rules that are not yet in force', () => {
  it('are ignored: today is before the effective date', () => {
    const r = resolve(forIssue('damaged'), 'damaged', damaged({ personalized: true }), new Date('2026-12-01T00:00:00Z'));
    expect(ids(r.live)).not.toContain('P2'); // P2 takes effect on 5 Dec 2026
    expect(r.allowed).toEqual(expect.arrayContaining(['replacement', 'refund']));
  });
});
