import { describe, it, expect } from 'vitest';
import { makeApp, converse, last } from './helpers.js';
import { cleanQuery } from '../src/util/text.js';

// Real customers write "u", "ur", "lol", drop letters, skip the order words and change their minds. These replay messages
// from the scenario run (npm run scenarios) with no model at all, so the rules alone have to hold.
describe('messy wording', () => {
  it('cleans slang, filler and one-letter typos before searching', () => {
    expect(cleanQuery('whats ur return policy lol')).toBe('what is your return policy');
    expect(cleanQuery('how long does shiping take to pune 411045')).toBe('how long does shipping take to pune');
    expect(cleanQuery('wat is ur exhange policy')).toBe('what is your exchange policy');
  });

  it('answers casual policy questions instead of abstaining', async () => {
    const app = await makeApp();
    const cod = last(await converse(app, ['do u have cash on delivery']));
    expect(cod.route).toBe('faq');
    expect(cod.reply).toMatch(/cash on delivery/i);
    const ship = last(await converse(app, ['how long does shiping take']));
    expect(ship.reply).not.toMatch(/reliable information/);
    const ret = last(await converse(app, ['whats ur return policy lol']));
    expect(ret.reply).not.toMatch(/reliable information/);
  });

  it('"do you have cash on delivery" is a policy question, not a shopping search', async () => {
    const r = last(await converse(await makeApp(), ['do you have cash on delivery']));
    expect(r.route).toBe('faq');
  });

  it('understands short, order-first messages', async () => {
    const app = await makeApp();
    expect(last(await converse(app, ['cancel krb-10008 sara.khan@example.com'])).reply).toMatch(/\[X3\]/);
    expect(last(await converse(app, ['pls cancl my order KRB-10007 arjun.verma@example.com'])).reply).toMatch(/\[X1\]/);
    expect(last(await converse(app, ['i got charged 2 times for KRB-10012!! karan.malhotra@example.com'])).reply).toMatch(/duplicate|\[B4\]/i);
    expect(last(await converse(app, ['KRB-10013 anjali.desai@example.com never shipped its been over 3 weeks'])).reply).toMatch(/\[S4\]/);
    expect(last(await converse(app, ['can i change to size 10, KRB-10016 dev.patel@example.com'])).reply).toMatch(/\[R6\]/);
  });

  it('an order ID with something unrecognised asks what went wrong, not a policy question', async () => {
    const r = last(await converse(await makeApp(), ['hi this is about KRB-10001 aarav.mehta@example.com please check']));
    expect(r.route).toBe('case');
    expect(r.reply).toMatch(/What best describes the problem/);
  });

  it('a bare "accept" or "no" with nothing waiting does not become a policy answer', async () => {
    const app = await makeApp();
    const r = await converse(app, ['hello', 'accept']);
    expect(r[1].route).toBe('smalltalk');
    expect(r[1].reply).toMatch(/nothing waiting/i);
    const after = await converse(app, ['KRB-10001 aarav.mehta@example.com it arrived damaged', 'refund', 'accept']);
    expect(after[2].route).toBe('smalltalk');
  });

  it('two pairs, two problems, one typo: each problem lands on the right pair', async () => {
    const app = await makeApp();
    const r = await converse(app, ['The grey runners r the wrong colour AND custm pair is damaged, order KRB-10003 rohan.kulkarni@example.com']);
    expect(r[0].reply).not.toMatch(/Which pair/);
    expect(r[0].reply).toMatch(/\[R1\]/);
    expect(r[0].reply).toMatch(/\[P2\]/);
  });

  it('"both" after an offer for two pairs accepts both', async () => {
    const app = await makeApp();
    const r = await converse(app, ['order KRB-10003 rohan.kulkarni@example.com the grey runners are the wrong colour and the custom pair is damaged', 'both']);
    expect(r[1].reply).not.toMatch(/reliable information|Hello! It looks like/);
  });

  it('a question asked while a size is awaited is answered, then the size is still asked', async () => {
    const app = await makeApp();
    const r = await converse(app, ['KRB-10001 aarav.mehta@example.com i want to exchange my size', 'ok forget it, whats the exchange window']);
    expect(r[1].reply).toMatch(/30 days|window/i);
  });

  it('asking again where the refund is answers again', async () => {
    const app = await makeApp();
    const r = await converse(app, ['wheres my refund krb 10018 kavya.menon@example.com', 'when will my refund come']);
    expect(r[1].reply).not.toMatch(/already looked at everything/);
    expect(r[1].reply).toMatch(/\[F2\]/);
  });

  it('a brand Kerb does not carry is said plainly', async () => {
    const r = last(await converse(await makeApp(), ['do you sell nike air jordan 1 chicago']));
    expect(r.reply).toMatch(/don't stock/i);
  });

  it('after a hand-over, a short "hello?? anyone" gets the case status, not the FAQ', async () => {
    const app = await makeApp();
    const r = await converse(app, ['KRB-10001 aarav.mehta@example.com arrived damaged', 'let me talk to a real person', 'hello?? anyone']);
    expect(r[2].route).toBe('escalation');
    expect(r[2].reply).toMatch(/ESC-\d+/);
  });

  it('the hand-over message talks to the customer, not about "the customer"', async () => {
    const r = await converse(await makeApp(), ['KRB-10001 aarav.mehta@example.com arrived damaged', 'let me talk to a real person']);
    expect(last(r).reply).not.toMatch(/the customer/);
  });

  it('"no i dont want that" turns down the offer; it is not a change-of-mind claim', async () => {
    const r = await converse(await makeApp(), ['received damaged shoes KRB-10001 aarav.mehta@example.com', 'no i dont want that']);
    expect(r[1].reply).toMatch(/nothing has been registered/);
    expect(r[1].reply).not.toMatch(/\[R3\]/);
  });

  it('a refund request about a parcel still in transit is a delivery problem, not a menu of reasons', async () => {
    const r = await converse(await makeApp(), ['wheres my parcel its been 2 weeks!!! KRB-10006 meera.iyer@example.com', 'i want it replaced or refunded']);
    expect(r[1].reply).not.toMatch(/What best describes/);
  });

  it('says it has no arch-support information instead of recommending pairs for flat feet', async () => {
    const r = last(await converse(await makeApp(), ['which one is good for flat feet']));
    expect(r.reply).toMatch(/don't have arch-support/);
  });

  it('an angry customer with no concrete problem is handed over honestly: it does not claim they asked for a person', async () => {
    const r = last(await converse(await makeApp(), ['u idiots this is useless']));
    expect(r.route).toBe('escalation');
    expect(r.reply).toMatch(/sorry this has been so frustrating/);
    expect(r.reply).not.toMatch(/you asked to speak to a person/);
  });

  it('a customer who does ask for a person is told so in those words', async () => {
    const r = last(await converse(await makeApp(), ['i want to talk to a human']));
    expect(r.reply).toMatch(/you asked to speak to a person/);
  });

  it('a city name does not stop the shipping-time question from finding the shipping policy', async () => {
    const r = last(await converse(await makeApp(), ['how long does shiping take to pune']));
    expect(r.route).toBe('faq');
    expect(r.reply).not.toMatch(/reliable information/);
  });

  it('"where will I receive my refund" and "in which account" are answered from the Refund Policy (F1), not with a refund-status reply, even before any refund exists', async () => {
    const r = await converse(await makeApp(), ['KRB-10001 aarav.mehta@example.com where is my order', 'Can you tell where i will receive my refund', 'Okay and in which source i will receive the refund', 'No i meant where i will receive the payment in which bank account']);
    for (const x of r.slice(1)) {
      expect(x.reply).toMatch(/\[F1\]/);
      expect(x.reply).not.toMatch(/don't see a refund/);
    }
    expect(r[1].reply).not.toMatch(/\[F2\]/); // asked only where, so no timeline is added
  });

  it('"where is my refund" is still a status check, and "when and where" gets both policies', async () => {
    const r = await converse(await makeApp(), ['KRB-10001 aarav.mehta@example.com where is my order', 'where is my refund', 'when and where will i get my refund']);
    expect(r[1].reply).toMatch(/don't see a refund/);
    expect(r[2].reply).toMatch(/\[F1\].*\[F2\]/s);
  });
});
