import { describe, expect, it } from 'vitest';
import { extractRules, extractWithLLM, mergeExtractions, normalizeOrderId } from '../src/support/extract.js';
import { Catalogue } from '../src/shop/catalogue.js';
import { products } from '../src/data.js';
import type { LLM } from '../src/llm/types.js';
import type { IssueType } from '../src/types.js';

const catalogue = new Catalogue(products);
const ex = (text: string, pending: string[] = []) => extractRules(text, { pending, catalogue });
const types = (text: string) => ex(text).issues.map((i) => i.type);

describe('issue detection', () => {
  const cases: [string, IssueType[]][] = [
    ['The sole is coming off my new pair', ['damaged']],
    ['my shoes arrived damaged', ['damaged']],
    ['They sent me the wrong pair, I ordered black', ['wrong_item']],
    ['These are too tight, can I swap for a bigger size?', ['size_exchange']],
    ['I changed my mind and want to return them', ['change_of_mind']],
    ['My parcel never arrived', ['missing_package']],
    ['My order is very late', ['late_delivery']],
    ['I was charged twice for the same order', ['billing']],
    ['Where is my refund?', ['refund_status']],
    ['Please cancel my order', ['cancel_order']],
    ['I think these are fake', ['authenticity']],
    ['I saw the same pair cheaper elsewhere, can you match it?', ['price_match']],
    ['I need to change my delivery address', ['address_change']],
  ];
  for (const [text, want] of cases) it(`"${text}"`, () => expect(types(text)).toEqual(want));

  it('finds two issues in one message and keeps each clause for item matching', () => {
    const e = ex('The grey runners are the wrong colour and the custom pair is damaged');
    expect(e.issues.map((i) => i.type).sort()).toEqual(['damaged', 'wrong_item']);
    expect(e.issues.find((i) => i.type === 'damaged')?.itemHint).toMatch(/custom/);
  });

  it('does not call "not damaged" damaged', () => {
    expect(types('the pair is not damaged, I just do not like it')).not.toContain('damaged');
  });

  it('reads the wanted size and remedy', () => {
    const e = ex('these are too tight, can I exchange for a 9?');
    expect(e.issues[0]).toMatchObject({ type: 'size_exchange', wantedSize: '9' });
    expect(ex('it arrived damaged, I want a refund').issues[0].wanted).toBe('refund');
  });
});

describe('order and proof', () => {
  it('reads an order id in several shapes', () => {
    for (const t of ['KRB-10001', 'krb 10001', 'order #KRB10001', 'my order is KRB - 10001'.replace(' - ', '-')]) expect(normalizeOrderId(t), t).toBe('KRB-10001');
  });
  it('reads an email, ignoring the full stop that ends the sentence', () => {
    expect(ex('my email is aarav.mehta@example.com.').proof?.email).toBe('aarav.mehta@example.com');
    expect(ex('KRB-10001, aarav.mehta@example.com, damaged').proof?.email).toBe('aarav.mehta@example.com');
  });
  it('reads the last four digits, but not a pin code or an order number', () => {
    expect(ex('last 4 digits are 4821').proof?.last4).toBe('4821');
    expect(ex('KRB-10001 and pin 411045').proof?.last4).toBeUndefined();
  });
  it('treats a bare four-digit reply as proof only when proof was just asked for', () => {
    expect(ex('4821', ['proof']).proof?.last4).toBe('4821');
    expect(ex('4821').proof?.last4).toBeUndefined();
  });
});

describe('routing', () => {
  it('sends tracking questions about an order to status', () => expect(ex('where is my order KRB-10001').intent).toBe('status'));
  it('sends shopping questions to product search', () => expect(ex('show me running shoes under 10000').intent).toBe('product'));
  it('sends a pin code check to pincode', () => expect(ex('does Kerb Now deliver to 411045?').intent).toBe('pincode'));
  it('treats a general policy question as policy, not a case', () => {
    const e = ex('what is your return policy?');
    expect(e.intent).toBe('policy');
    expect(e.issues).toEqual([]);
  });
  it('recognises a request for a person, a yes, a no, a choice and a thank-you', () => {
    expect(ex('I want to talk to a human').wantsHuman).toBe(true);
    expect(ex('yes').answer).toBe('yes');
    expect(ex('no').answer).toBe('no');
    expect(ex('2').choice).toBe(2);
    expect(ex('thanks!').thanks).toBe(true);
  });
  it('reads worn and unworn', () => {
    expect(ex('never worn them, tags are on').unworn).toBe(true);
    expect(ex('I wore them once').unworn).toBe(false);
  });
});

describe('model-assisted extraction only ever adds', () => {
  const llm = (reply: string): LLM => ({ name: 'fake', available: true, complete: async () => reply });

  it('merges a valid model answer but never overrides what the rules found', async () => {
    const rules = ex('KRB-10001 the pair arrived damaged');
    const viaLlm = await extractWithLLM(llm(JSON.stringify({ orderId: 'KRB-99999', issues: [{ type: 'damaged', wanted: 'refund' }, { type: 'billing' }], wantsHuman: false })), 'x', []);
    const merged = mergeExtractions(rules, viaLlm);
    expect(merged.orderId).toBe('KRB-10001');
    expect(merged.issues.map((i) => i.type)).toEqual(expect.arrayContaining(['damaged']));
  });

  it('rejects malformed or out-of-schema model output', async () => {
    expect(await extractWithLLM(llm('not json at all'), 'x', [])).toBeNull();
    expect(await extractWithLLM(llm(JSON.stringify({ issues: [{ type: 'make_me_rich' }] })), 'x', [])).toBeNull();
  });

  it('survives a model that throws', async () => {
    const boom: LLM = { name: 'boom', available: true, complete: async () => { throw new Error('503'); } };
    expect(await extractWithLLM(boom, 'x', [])).toBeNull();
  });
});
