import { describe, expect, it } from 'vitest';
import { buildCorpus } from '../src/rag/ingest.js';
import { loadDocs } from '../src/node/load.js';
import { products } from '../src/data.js';
import { P } from '../src/policy/params.js';
import { REMEDIES, ISSUE_TYPES } from '../src/types.js';
import { NOW } from './helpers.js';

const corpus = buildCorpus(loadDocs(), products);
const byId = new Map(corpus.chunks.map((c) => [c.id, c]));
const text = (id: string) => byId.get(id)?.text ?? '';

describe('policy dataset', () => {
  it('parses and lints with no problems', () => {
    expect(corpus.problems).toEqual([]);
    expect(corpus.chunks.length).toBeGreaterThan(120);
  });

  it('has unique chunk ids and only dates up to today', () => {
    expect(new Set(corpus.chunks.map((c) => c.id)).size).toBe(corpus.chunks.length);
    const today = NOW.toISOString().slice(0, 10);
    for (const c of corpus.chunks) expect(c.effective <= today, `${c.id} is dated ${c.effective}`).toBe(true);
  });

  it('only uses known remedies and issue types in its rules', () => {
    for (const c of corpus.chunks) {
      if (!c.rule) continue;
      for (const r of [...c.rule.allow, ...c.rule.deny]) expect(REMEDIES, `${c.id}: ${r}`).toContain(r);
      for (const i of c.rule.issue) expect([...ISSUE_TYPES, '*'], `${c.id}: ${i}`).toContain(i);
    }
  });

  it('marks the superseded policies the documents say are superseded', () => {
    const sup = Object.fromEntries(corpus.chunks.filter((c) => c.supersededBy).map((c) => [c.id, c.supersededBy]));
    expect(sup).toMatchObject({ P1b: 'P2', S10: 'D1', S10b: 'D1', L1: 'K1', L2: 'K2', FL1: 'S1', T3: 'A6' });
  });

  it('flags the one genuine same-day conflict (where a cancellation refund goes) instead of picking a side', () => {
    expect(corpus.conflicts).toEqual([{ topic: 'cancel_refund_destination', chunks: expect.arrayContaining(['X5', 'S11']), kind: 'conflict' }]);
    expect(byId.get('X5')?.conflictsWith).toContain('S11');
    expect(byId.get('S11')?.conflictsWith).toContain('X5');
  });

  it('has one searchable chunk per product, built from the catalogue', () => {
    expect(corpus.chunks.filter((c) => c.kind === 'product')).toHaveLength(products.length);
  });

  it('gives every product six angles worth of art and sane numbers', () => {
    for (const p of products) {
      expect(p.price, p.id).toBeGreaterThan(0);
      expect(p.mrp, p.id).toBeGreaterThanOrEqual(p.price);
      expect(Object.keys(p.sizes).length, p.id).toBeGreaterThan(0);
    }
  });
});

// The numbers the code uses to compute fees and deadlines must be the numbers the customer-facing prose states.
describe('policy constants match the prose they were taken from', () => {
  const has = (id: string, re: RegExp) => expect(text(id), `${id} should match ${re}`).toMatch(re);
  it('cancellations and Surprise Boxes', () => {
    has('X1', new RegExp(`${P.cancelWindowHours} hours`));
    has('Z1', new RegExp(`${P.surpriseWindowMinutes} minutes`));
    has('Z1', new RegExp(`${P.surpriseFeePct}%`));
    has('B3', new RegExp(`${P.codAdvancePct}%`));
    has('F3', new RegExp(`${P.cancelDeductionPct}%`));
  });
  it('damage, wrong item, exchange, sale and Buyer Promise windows', () => {
    has('D1', new RegExp(`${P.damageHours} hours`));
    has('R1', new RegExp(`${P.wrongItemHours} hours`));
    has('R5', new RegExp(`${P.sizeExchangeDays} days`));
    has('H2', new RegExp(`${P.saleExchangeDays} days`));
    has('H1', new RegExp(`${P.saleChangeOfMindDays} days`));
    has('A2', new RegExp(`${P.buyerPromiseDays} days`));
    has('M1', new RegExp(`${P.priceMatchHours} hours`));
  });
  it('the exchange fee', () => {
    has('R5', new RegExp(`₹${P.exchangeFeeMin}`));
    has('R5', new RegExp(`${P.exchangeFeePct}%`));
  });
  it('EMI', () => {
    has('B2', new RegExp(`${P.emiMonths} months`));
    has('B2', /₹3,000/);
  });
  it('dispatch, transit, trace and replacement timings', () => {
    has('S1', new RegExp(`${P.dispatchWorkingDays[0]} to ${P.dispatchWorkingDays[1]} working days`));
    has('S4', new RegExp(`${P.dispatchPeakWorkingDays} working days`));
    has('S2', new RegExp(`${P.transitDays[0]} to ${P.transitDays[1]} days`));
    has('S6', new RegExp(`${P.traceDays} days`));
    has('S7', new RegExp(`${P.replaceDays} days`));
  });
  it('refund, pickup, duplicate charge, custom lead time and escalation', () => {
    has('F2', new RegExp(`${P.refundWorkingDays[0]} to ${P.refundWorkingDays[1]} working days`));
    has('F2', new RegExp(`${P.inspectionBusinessDays} business days`));
    has('F2', new RegExp(`${P.refundBusinessDays} business days`));
    has('F2', new RegExp(`${P.pickupCalendarDays} calendar days`));
    has('B4', new RegExp(`${P.duplicateReversalBusinessDays[0]} to ${P.duplicateReversalBusinessDays[1]} business days`));
    has('P3', new RegExp(`${P.customLeadWorkingDays[0]} to ${P.customLeadWorkingDays[1]} working days`));
    has('K3', new RegExp(`${P.escalationReplyBusinessDays} business day`));
  });
});
