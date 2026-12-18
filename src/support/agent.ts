import type { Order, Remedy, Ticket } from '../types.js';
import type { CaseState, ChatResponse, Decision, Extraction } from './types.js';
import type { AgentDeps, Trace } from './deps.js';
import { extractRules, extractWithLLM, focusQuestion, looksLikeQuestion, mergeExtractions } from './extract.js';
import { applyExtraction, ISSUE_LABEL, MAX_ASKS, missingSlots, questionFor } from './slots.js';
import { decideIssue } from './decide.js';
import { choices, composeReply, REMEDY_LABEL } from './respond.js';
import { executeRemedy } from './actions.js';
import { answerAboutProduct, answerFaq, answerProducts } from './faq.js';
import { verifyProof } from '../shop/orders.js';
import { statusLabel, trackingSummary } from '../shop/tracking.js';
import { checkPincode } from '../shop/serviceability.js';
import { P } from '../policy/params.js';
import { ago } from '../util/time.js';
import { list } from '../util/text.js';

/** What a stuck question was about, in words a customer can read in the hand-over message. */
const STUCK_WHY: Record<string, string> = { item: 'which pair you mean', size: 'which size you want', reason: 'what went wrong', unworn: 'whether the pair is unworn', tag: 'whether the tags are on', order: 'which order this is', proof: 'the order details', address: 'the new address' };
import { customerReply, MAX_TEXT, statusOf } from './tickets.js';

type Out = Pick<ChatResponse, 'reply' | 'route' | 'suggestions' | 'products'>;
const MAX_VERIFY = 3;
const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;

export const newState = (id: string): CaseState => ({
  sessionId: id, verified: false, verifyAttempts: 0, issues: [], asked: {}, pending: [], decided: {}, stage: 'collecting', requests: [], turns: 0, history: [], context: {}, updatedAt: Date.now(),
});

const namedRemedy = (t: string): Remedy | undefined =>
  /\brefund|money back\b/i.test(t) ? 'refund' : /\breplac/i.test(t) ? 'replacement' : /\bexchange|swap\b/i.test(t) ? 'exchange' : /gift ?card|store credit/i.test(t) ? 'gift_card' : undefined;

/** A line a person can scan in a queue: what went wrong and on which order. */
function ticketSubject(state: CaseState, order: Order | undefined, reason: string): string {
  const what = [...new Set(state.issues.filter((i) => i.type !== 'unclear').map((i) => ISSUE_LABEL[i.type]))].join(', ');
  const base = what || reason;
  return `${base.charAt(0).toUpperCase()}${base.slice(1)}${order ? ` · ${order.id}` : ''}`;
}

export class SupportAgent {
  constructor(private d: AgentDeps) {}

  private now() { return this.d.now?.() ?? new Date(); }

  async handle(sessionId: string | undefined, raw: string, ctx?: { productId?: string; user?: { id: string; name: string } }): Promise<ChatResponse> {
    const t0 = Date.now();
    const text = raw.trim().slice(0, 1500);
    const sid = sessionId && SESSION_ID.test(sessionId) ? sessionId : undefined;
    let state = sid ? await this.d.store.getSession(sid) : null;
    // A conversation belongs to one account (or to none). Signing in or out starts a fresh one, so nothing carries across people.
    const switched = !!state && state.userId !== ctx?.user?.id;
    if (switched) state = null;
    state ??= newState(sid && !switched ? sid : crypto.randomUUID());
    state.userId = ctx?.user?.id;
    state.userName = ctx?.user?.name;
    state.turns++;
    state.updatedAt = Date.now();
    if (ctx?.productId && this.d.catalogue.get(ctx.productId)) state.context.productId = ctx.productId;
    state.history.push({ role: 'user', text });
    const trace: Trace = { llm: { extract: false, answer: false }, missing: [], stage: state.stage, facts: {}, retrieved: [], decisions: [], guards: [] };

    const res = await this.route(state, text, trace);

    state.history.push({ role: 'bot', text: res.reply });
    state.history = state.history.slice(-16);
    const order = state.verified && state.orderId ? await this.d.store.getOrder(state.orderId) : null;
    trace.stage = state.stage;
    trace.ticketId = state.ticketId;
    trace.missing = missingSlots(state, order ?? undefined, this.d.catalogue).map((s) => s.key);
    trace.facts = this.factsView(state, order);
    trace.ms = Date.now() - t0;
    await this.d.store.putSession(state);
    return { sessionId: state.sessionId, ...res, trace };
  }

  // ---- routing ---------------------------------------------------------------
  private async route(state: CaseState, text: string, trace: Trace): Promise<Out> {
    const rules = extractRules(text, { pending: state.pending, catalogue: this.d.catalogue, productId: state.context.productId });

    // Speculative prefetch: the embedding and the LLM extraction do not depend on each other, so they run together.
    const wantsEmbedding = ['policy', 'product', 'other'].includes(rules.intent);
    const wantsLLM = this.d.llm.available && text.length >= 20 && (rules.intent === 'case' || (rules.intent === 'other' && /\b(my|order|ordered|received|arrived|delivered)\b/i.test(text)));
    const [qv, viaLlm] = await Promise.all([wantsEmbedding ? this.d.retriever.embedQuery(focusQuestion(text)) : Promise.resolve(undefined), wantsLLM ? extractWithLLM(this.d.llm, text, state.pending) : Promise.resolve(null)]);
    let ex: Extraction = rules;
    if (viaLlm) { ex = mergeExtractions(rules, viaLlm, text); trace.llm.extract = true; trace.llm.model = this.d.llm.name; }
    trace.extraction = ex;

    if (rules.wantsHuman) return this.escalate(state, 'the customer asked to speak to a person', trace);
    // Angry, with no order and no problem we could act on: a person is the right answer, and saying so beats guessing at policies.
    if (rules.frustrated && !ex.orderId && !ex.issues.some((i) => i.type !== 'unclear') && !state.pending.length) return this.escalate(state, 'the customer sounds very frustrated', trace);
    if (ex.wantsHuman) return this.escalate(state, 'the customer seems to want a person to take over', trace);

    const addr = state.pending.find((k) => k.startsWith('address:'));
    if (addr) { const r = await this.addressFlow(state, addr, text, trace); if (r) return r; }

    const open = state.issues.some((i) => !state.decided[i.id]);
    if (ex.greeting && !open && !state.pending.length) {
      return { route: 'smalltalk', reply: `Hi${state.userName ? ` ${state.userName.split(' ')[0]}` : ''}, I'm Kerb's assistant. I can track ${state.userId ? 'your orders' : 'an order'}, sort out returns, exchanges, cancellations and refunds, check delivery to your pin code, and help you find a pair. What do you need?`, suggestions: [state.userId ? 'Where is my latest order?' : 'Where is my order?', 'I want to exchange a size', 'Show me running shoes under ₹10,000', 'Does Kerb Now reach 411001?'] };
    }
    if (ex.thanks && state.turns > 1 && !open) return { route: 'smalltalk', reply: "You're welcome! Anything else I can help with?", suggestions: [] };

    const refundQ = !ex.orderId && this.asksAboutRefund(state, text);
    if (state.stage === 'recommended') {
      const done = await this.confirm(state, ex, text, trace);
      if (done) {
        // "accept, but when will I get my refund?": do the one thing, then answer the other instead of ignoring it.
        const more = !ex.orderId && this.asksAboutRefund(state, text) ? await this.refundFollowUp(state, trace) : null;
        return more ? { ...done, reply: `${done.reply.replace(/\s*Anything else I can help with\?$/, '')}\n\n${more}` } : done;
      }
    }
    // "Where will I receive my refund / in which account?" is a question about the Refund Policy, not a status check on an order, so it is
    // answered from F1 whether or not a refund exists yet (the status answer "I don't see a refund" is the wrong reply to it).
    if (!refundQ && !ex.orderId && this.asksWhereRefundGoes(text)) {
      const more = await this.refundFollowUp(state, trace, /\b(when|how (long|many days|soon))\b/i.test(text));
      if (more) return { route: 'case', reply: more, suggestions: ['Talk to a human'] };
    }
    if (refundQ) {
      const more = await this.refundFollowUp(state, trace);
      if (more) return { route: 'case', reply: more, suggestions: ['Talk to a human'] };
    }
    // A bare "accept" or "no" when nothing is waiting for an answer is not a question about reseller policy.
    const bareReply = (ex.accepts || ex.declines || ex.answer) && !ex.isQuestion && !ex.orderId && text.trim().split(/\s+/).length <= 3 && !state.pending.length && !open && state.stage !== 'recommended' && ex.intent !== 'case';
    if (bareReply && state.turns > 1) return { route: 'smalltalk', reply: state.requests.length || state.ticketId ? 'Noted. Is there anything else I can help with?' : "There's nothing waiting for your yes or no right now. What would you like help with?", suggestions: [] };
    if (state.stage === 'escalated' && state.ticketId && !ex.orderId && (ex.intent === 'case' || (ex.intent === 'other' && text.trim().length < 40 && !ex.isQuestion))) {
      return { route: 'escalation', reply: `Your case **${state.ticketId}** is with our support team. A specialist replies within ${P.escalationReplyBusinessDays} business day, and the summary is already attached, so you will not need to repeat anything.`, suggestions: [] };
    }

    const collecting = state.stage === 'collecting' && state.pending.length > 0;
    const generalQuestion = looksLikeQuestion(text) && ['policy', 'product', 'pincode'].includes(ex.intent) && !ex.orderId && !ex.proof;
    if (collecting && !generalQuestion && ex.intent !== 'status') return state.flow === 'status' ? this.statusFlow(state, ex, trace) : this.caseFlow(state, ex, text, trace);

    switch (ex.intent) {
      case 'pincode': {
        const r = checkPincode(text, this.d.serviceability);
        return { route: 'pincode', reply: r.summary, suggestions: r.valid ? ['Show me a pair that ships tomorrow', 'What is Kerb Xpress?'] : [] };
      }
      case 'status': return this.statusFlow(state, ex, trace);
      case 'case': return this.caseFlow(state, ex, text, trace);
      case 'product': {
        const p = state.context.productId ? this.d.catalogue.get(state.context.productId) : undefined;
        const about = p && /\b(this|these|it)\b/i.test(text) ? answerAboutProduct(this.d, p, text) : null;
        if (about) return { route: 'product', reply: about.reply, suggestions: about.suggestions, products: about.products };
        if (/\b(flat[- ]?feet|flat[- ]?foot|arch support|high arch|plantar|orthotic|bunions?|knee pain|back pain|heel pain)\b/i.test(text)) {
          const roomy = this.d.catalogue.products.filter((p) => /wide|roomy/i.test(p.fit)).slice(0, 3);
          return { route: 'product', reply: `I don't have arch-support or medical-fit information for our pairs, and I won't guess about something that affects your feet. What I do know is the fit of each pair${roomy.length ? `. These have a wider or roomier fit:\n${roomy.map((p) => `• **${p.title}**: ${p.fit}`).join('\n')}` : '.'}\nFor a medical need, check with a doctor or podiatrist before choosing a pair.`, suggestions: ['Show me running shoes under ₹15,000', 'Which size should I pick?'] };
        }
        const other = text.match(/\b(nike|adidas|air jordan|jordans?|puma|new balance|asics|reebok|converse|vans|yeezy|skechers|crocs|fila|under armou?r)\b/i)?.[1];
        if (other && !this.d.catalogue.brands().some((b) => text.toLowerCase().includes(b.toLowerCase()))) {
          return { route: 'product', reply: `We don't stock ${other.replace(/^./, (c) => c.toUpperCase())} at Kerb. Our pairs come from ${list(this.d.catalogue.brands(), 'and')}. Tell me what you need (running, basketball, skate, everyday), a budget and your UK size, and I'll find the closest fit.`, suggestions: ['Show me running shoes under ₹15,000', 'Show me basketball shoes'] };
        }
        const r = await answerProducts(this.d, state, ex, text, qv, trace);
        state.context.lastProducts = r.productIds;
        return { route: 'product', reply: r.reply, suggestions: r.suggestions, products: r.products };
      }
      default: {
        const p = state.context.productId ? this.d.catalogue.get(state.context.productId) : undefined;
        const about = p && /\b(this|these|it)\b/i.test(text) ? answerAboutProduct(this.d, p, text) : null;
        if (about) return { route: 'product', reply: about.reply, suggestions: about.suggestions, products: about.products };
        const focus = focusQuestion(text);
        const r = await answerFaq(this.d, focus, qv ?? (await this.d.retriever.embedQuery(focus)), trace);
        const reminder = state.stage === 'collecting' && state.pending.length ? await this.reminder(state) : '';
        return { route: 'faq', reply: r.reply + reminder, suggestions: r.suggestions };
      }
    }
  }

  // ---- identity ----------------------------------------------------------------
  /**
   * Opens an order only when it is the customer's. A signed-in customer owns the orders on their account, so no proof is
   * asked for them; a guest proves a demo order with its email or the last 4 digits of its phone. An order that belongs to
   * an account never opens for anyone else, whatever proof they offer. A wrong guess never reveals whether an order exists.
   */
  private async identify(state: CaseState, ex: Extraction): Promise<{ order?: Order; justOpened: boolean; failed: boolean; locked: boolean }> {
    if (ex.orderId && ex.orderId !== state.orderId) { state.orderId = ex.orderId; state.verified = false; }
    let failed = false, justOpened = false;
    // Signed in and no order named: use their only order. With several, the question lists them.
    if (!state.orderId && state.userId) {
      const mine = await this.d.store.listOrdersForUser(state.userId, 20);
      if (mine.length === 1) { state.orderId = mine[0].id; state.verified = false; }
    }
    if (!state.verified && state.orderId && state.verifyAttempts < MAX_VERIFY) {
      const o = await this.d.store.getOrder(state.orderId);
      const owned = !!o?.userId;
      const ok = !!o && (owned ? o.userId === state.userId : !!ex.proof && verifyProof(o, ex.proof!));
      if (ok) { state.verified = true; state.verifyAttempts = 0; justOpened = true; }
      else if (ex.proof || (owned && state.userId)) { state.verifyAttempts++; failed = true; }
    }
    const locked = !state.verified && state.verifyAttempts >= MAX_VERIFY;
    const order = state.verified && state.orderId ? (await this.d.store.getOrder(state.orderId)) ?? undefined : undefined;
    return { order, justOpened, failed, locked };
  }

  private async askIdentity(state: CaseState, failed: boolean, locked: boolean, flow: 'case' | 'status'): Promise<Out> {
    state.flow = flow;
    if (locked) {
      state.pending = [];
      return { route: 'verify', reply: "For your security I can't open this order from here: those details didn't match 3 times. Please write to help@kerb.example from the email address on the order, or say **human** and a person will pick this up.", suggestions: ['Talk to a human'] };
    }
    if (state.userId && !(state.orderId && !failed)) {
      // Signed in: show their orders instead of asking for an email.
      const mine = await this.d.store.listOrdersForUser(state.userId, 20);
      state.asked.order = (state.asked.order ?? 0) + 1;
      state.pending = ['order'];
      if (!mine.length) return { route: 'verify', reply: `${failed ? "That order isn't on your account. " : ''}There are no orders on your account yet. If this is about a demo order, send its order ID (like **KRB-10001**) and the email or last 4 digits of the phone on it.`, suggestions: [] };
      const lines = mine.slice(0, 8).map((o) => `• **${o.id}**: ${list(o.items.map((i) => i.title), 'and')} (${statusLabel(o.status).toLowerCase()})`);
      return { route: 'verify', reply: `${failed ? "That order isn't on your account. " : ''}Which order is this about?\n${lines.join('\n')}`, suggestions: mine.slice(0, 5).map((o) => o.id) };
    }
    const kind = state.orderId ? 'proof' : 'order';
    const q = questionFor({ key: kind, kind }, state, undefined, this.d.catalogue, failed);
    state.asked[kind] = (state.asked[kind] ?? 0) + 1;
    state.pending = [kind];
    return { route: 'verify', reply: q.text, suggestions: [] };
  }

  // ---- order status --------------------------------------------------------------
  private async statusFlow(state: CaseState, ex: Extraction, trace: Trace): Promise<Out> {
    const id = await this.identify(state, ex);
    if (!id.order) return await this.askIdentity(state, id.failed, id.locked, 'status');
    state.pending = [];
    state.flow = undefined;
    const t = trackingSummary(id.order, this.now());
    await this.d.store.getChunks(['S1', 'S2']).then((cs) => trace.guards.push(`status computed from the order record and policy constants (${cs.map((c) => c.id).join(', ')})`));
    const pairs = id.order.items.map((i) => `${i.title}${i.size && i.size !== 'One size' ? ` (UK ${i.size})` : ''}`);
    return { route: 'status', reply: `${id.justOpened ? 'Thanks, that matches. ' : ''}**${t.headline}**\n• ${list(pairs, 'and')}\n${t.lines.map((l) => `• ${l}`).join('\n')}\n\nTimelines come from [S1] and [S2].`, suggestions: ['I have a problem with this order', 'Change my delivery address'] };
  }

  // ---- complaints and requests -------------------------------------------------------
  private async caseFlow(state: CaseState, ex: Extraction, text: string, trace: Trace): Promise<Out> {
    // Repeating a complaint that was already decided must not reopen the case: an offer that is waiting for a yes stays waiting.
    const fresh = ex.issues.some((i) => i.type !== 'unclear' && !state.issues.some((s) => s.type === i.type));
    if (state.stage !== 'escalated' && ex.issues.some((i) => i.type !== 'unclear') && !(state.stage === 'recommended' && !fresh)) state.stage = 'collecting';
    const firstTurn = !state.issues.length;
    const id = await this.identify(state, ex);
    applyExtraction(state, ex, id.order, text);
    state.pending = [];
    if (!id.order) return await this.askIdentity(state, id.failed, id.locked, 'case');
    state.flow = undefined;

    // What the customer says about personalisation is a claim; the order record is the fact. When they disagree, say so and go by the record.
    const named = state.issues.filter((i) => i.itemIndex !== undefined).map((i) => id.order!.items[i.itemIndex!]).filter(Boolean);
    const pool = named.length ? named : id.order.items;
    const claimsStandard = /\b(not|isn'?t|no|non)[\s-]{0,3}(a\s+)?(custom|customi[sz]ed|personali[sz]ed)\b/i.test(text);
    const claimsCustom = !claimsStandard && /\b(personali[sz]ed|customi[sz]ed|custom|monogram\w*|initials)\b/i.test(text);
    const personalNote = claimsCustom && pool.length && pool.every((i) => !i.personalized)
      ? `Our order record shows ${list(pool.map((i) => i.title), 'and')} ${pool.length > 1 ? 'are standard pairs' : 'is a standard pair'}, not Kerb Custom, so I'm applying the standard rules. If you ordered a custom pair, tell me the order ID.`
      : claimsStandard && pool.some((i) => i.personalized)
        ? `Our order record shows ${list(pool.filter((i) => i.personalized).map((i) => i.title), 'and')} as Kerb Custom, so the custom-pair rules apply.` : '';
    const missing = missingSlots(state, id.order, this.d.catalogue);
    const lead = [personalNote, (firstTurn || id.justOpened) && state.issues.some((i) => ['damaged', 'wrong_item', 'missing_package', 'late_delivery'].includes(i.type)) ? "I'm sorry about that, let's get it sorted." : '',
      id.justOpened ? this.orderLine(id.order) : ''].filter(Boolean).join(' ');
    if (missing.length) {
      const stuck = missing.find((s) => (state.asked[s.key] ?? 0) >= MAX_ASKS);
      if (stuck) return this.escalate(state, `I couldn't work out ${STUCK_WHY[stuck.kind] ?? 'one detail'} after asking ${MAX_ASKS} times`, trace, id.order);
      const q = questionFor(missing[0], state, id.order, this.d.catalogue);
      state.asked[q.slot.key] = (state.asked[q.slot.key] ?? 0) + 1;
      state.pending = [q.slot.key];
      return { route: 'case', reply: (lead ? lead + '\n\n' : '') + q.text, suggestions: q.suggestions };
    }

    // everything needed is known: decide each open issue with the policy engine
    const results = [];
    for (const issue of state.issues.filter((i) => !state.decided[i.id])) {
      const r = await decideIssue(this.d, state, id.order, issue, trace);
      state.decided[issue.id] = r.decision;
      results.push(r);
    }
    const decisions = results.map((r) => r.decision);
    trace.decisions = decisions;
    if (!decisions.length) {
      // Everything the customer has said was already decided, so there is nothing new to work out. Saying so beats re-running the policy engine on nothing.
      const reg = state.requests.length ? ` (${state.requests.map((r) => r.id).join(', ')})` : '';
      return { route: 'case', reply: `I've already looked at everything you've told me about this order${reg}. ${state.stage === 'recommended' ? 'The offer above is still open: reply **accept** to go ahead. ' : ''}If something new has gone wrong, describe it and I'll check it against the policies, or say **human** and I'll pass this to a specialist.`, suggestions: ['Talk to a human'] };
    }
    const esc = decisions.filter((d) => d.status === 'escalate');
    const follow = results.filter((r) => r.followUp && r.decision.status !== 'escalate');
    let ticket: Ticket | undefined;
    if (esc.length || follow.length) {
      ticket = await this.createTicket(state, id.order, [...esc.map((d) => d.escalationReason), ...follow.map((f) => f.followUp!.reason)].join('; '), decisions);
      for (const d of decisions) if (d.followUp) d.followUp = d.followUp.replace('{TICKET}', ticket.id);
    }
    const composed = await composeReply(this.d.llm, decisions, { order: id.order, userText: text });
    trace.llm.answer = composed.used;
    if (composed.used) trace.llm.model = this.d.llm.name;
    if (composed.fallback) trace.llm.fallback = composed.fallback;
    trace.guards.push(...composed.guards);

    let reply = (lead ? lead + '\n\n' : '') + composed.text;
    if (esc.length && ticket) reply += `\n\nI've opened case **${ticket.id}** with our support team for ${esc.length > 1 ? 'those items' : 'this'}. A specialist replies within ${P.escalationReplyBusinessDays} business day and has the full summary.`;
    state.stage = decisions.some((d) => d.status === 'recommend') ? 'recommended' : esc.length === decisions.length ? 'escalated' : 'closed';

    const opts = decisions.filter((d) => d.status === 'recommend').map(choices);
    const suggestions = opts.some((o) => o.length > 1) ? [...new Set(opts.flat())].map((r) => REMEDY_LABEL[r].replace(/^an? (free )?/, '').replace(/^./, (c) => c.toUpperCase())) : opts.length ? ['Accept', 'Talk to a human'] : decisions.some((d) => d.status === 'deny') ? ['Talk to a human'] : [];
    return { route: 'case', reply, suggestions };
  }

  /** The customer answers a recommendation: accept, pick one remedy, decline, or push for something the policy does not allow. */
  private async confirm(state: CaseState, ex: Extraction, text: string, trace: Trace): Promise<Out | null> {
    const open = Object.values(state.decided).filter((d) => d.status === 'recommend' && !state.requests.some((r) => r.issueId === d.issueId));
    if (!open.length || !state.orderId) return null;
    const named = namedRemedy(text);
    const allOpts = open.flatMap(choices);
    const defend = (d: Decision) => {
      const why = d.citations.filter((c) => c.role === 'applied' && c.decisive).map((c) => `[${c.ruleId}]`).join(' ');
      const notes = d.citations.filter((c) => c.role === 'superseded' && c.note).map((c) => c.note!);
      const how = notes.length ? ` Here is how the policies fit together: ${notes.join(' ')}` : '';
      return { route: 'case' as const, reply: `I understand, but for ${d.item?.title ?? 'this order'} I can only offer what policy ${why} allows (${list(choices(d).map((r) => REMEDY_LABEL[r]))}), and I'm not able to override it.${how} If you'd like someone to review your case, say **human** and I'll pass it to a specialist, or say **accept** to go ahead with ${list(choices(d).map((r) => REMEDY_LABEL[r]), 'or')}.`, suggestions: ['Accept', 'Talk to a human'] };
    };
    // Arguing the point ("the general policy says damaged items get a refund") or repeating the complaint is not a new problem: the decision stands and the offer stays open.
    const sameIssue = ex.issues.length > 0 && ex.issues.every((i) => open.some((d) => d.type === i.type));
    const arguing = /\b(refund|money back)\b/i.test(text) && /\b(policy|policies|rule|says|general|entitled|supposed|allowed|unfair|why|should)\b/i.test(text);
    if (!ex.accepts && !ex.choice && !ex.orderId && !(named && allOpts.includes(named)) && (sameIssue || (arguing && !ex.issues.some((i) => i.type !== 'unclear')))) {
      const held = open.find((x) => x.denied.length || (x.held ?? []).length);
      if (held) return defend(held);
    }
    // A short "no, I don't want that" answers the offer. The wording ("don't want") also looks like a change of mind, which it is not.
    if (ex.declines && !named && !ex.accepts && !ex.orderId && text.trim().length < 40) {
      state.stage = 'closed';
      return { route: 'case', reply: "No problem, I've left everything as it is and nothing has been registered. If you'd rather have a person look at it, say **human**. Otherwise, is there anything else I can help with?", suggestions: ['Talk to a human'] };
    }
    // Demanding a remedy the policy denied ("just give me a refund") is pushback, even if a model filed it as a refund-status or change-of-mind issue.
    if (named && !allOpts.includes(named) && !ex.isQuestion && !ex.accepts && ex.issues.every((i) => ['refund_status', 'change_of_mind', 'unclear'].includes(i.type))) {
      const held = open.find((x) => x.denied.includes(named) || (x.held ?? []).includes(named));
      if (held) return defend(held);
    }
    // A named remedy from the offer ("I want my money back") is the answer even if a model labelled it a new issue.
    if (ex.intent === 'case' && ex.issues.some((i) => i.type !== 'unclear') && !ex.accepts && !(named && allOpts.includes(named))) return null; // a new problem, not an answer
    if (named && !allOpts.includes(named) && !ex.isQuestion) {
      return defend(open.find((x) => x.denied.includes(named) || (x.held ?? []).includes(named)) ?? open[0]);
    }
    if (ex.declines && !named && !ex.accepts) {
      state.stage = 'closed';
      return { route: 'case', reply: "No problem, I've left everything as it is and nothing has been registered. Is there anything else I can help with?", suggestions: [] };
    }
    const choice = ex.choice;
    // "both" / "all of them" after a reply that offered something for each pair means yes to all of it.
    const everything = open.length > 1 && /^\s*(both|all|all of them|both of them|everything|all of it)\b[\s.!]*$/i.test(text);
    if (everything) ex.accepts = true;
    if (!(ex.accepts || named || choice) || (ex.isQuestion && !ex.accepts)) return null;

    let cur = (await this.d.store.getOrder(state.orderId))!;
    const lines: string[] = [];
    for (const d of open) {
      const opts = choices(d);
      const pick: Remedy | undefined = named && opts.includes(named) ? named : d.wanted && opts.includes(d.wanted) && opts.length > 1 && !choice ? d.wanted : opts.length === 1 ? opts[0] : choice && opts[choice - 1] ? opts[choice - 1] : undefined;
      if (!pick) {
        return { route: 'case', reply: `Which would you like for **${d.item?.title ?? 'this order'}**: ${list(opts.map((r) => REMEDY_LABEL[r]), 'or')}?`, suggestions: opts.map((r) => REMEDY_LABEL[r].replace(/^an? (free )?/, '').replace(/^./, (c) => c.toUpperCase())) };
      }
      if (pick === 'address_update') {
        state.pending = [`address:${d.issueId}`];
        state.asked[`address:${d.issueId}`] = 1;
        return { route: 'case', reply: 'Happy to. What is the new delivery address? Please include the 6-digit pin code.', suggestions: [] };
      }
      const done = await executeRemedy(this.d, state, cur, d, pick);
      cur = done.order;
      state.requests.push({ issueId: d.issueId, id: done.request.id, kind: pick });
      lines.push(done.line);
      if (d.allowed.includes('investigation') && pick !== 'investigation') {
        const trace2 = await executeRemedy(this.d, state, cur, d, 'investigation');
        cur = trace2.order;
        state.requests.push({ issueId: d.issueId, id: trace2.request.id, kind: 'investigation' });
        lines.push(trace2.line);
      }
    }
    state.stage = 'closed';
    trace.guards.push('actions executed by code after explicit customer confirmation');
    return { route: 'case', reply: `Done. I've registered:\n${lines.map((l) => `• ${l}`).join('\n')}\n\nQuote the ID if you write to us about it. Anything else I can help with?`, suggestions: [] };
  }

  private async addressFlow(state: CaseState, key: string, text: string, trace: Trace): Promise<Out | null> {
    const pin = text.match(/\b([1-9]\d{5})\b/)?.[1];
    const d = state.decided[key.split(':')[1]];
    if (!d || !state.orderId) { state.pending = []; return null; }
    if (!pin) {
      if (state.asked[key] >= MAX_ASKS) { state.pending = []; return this.escalate(state, 'no usable new address after asking twice', trace); }
      state.asked[key] = (state.asked[key] ?? 0) + 1;
      return { route: 'case', reply: "I couldn't find a 6-digit pin code in that. Please send the full new address including the pin code.", suggestions: [] };
    }
    const order = (await this.d.store.getOrder(state.orderId))!;
    const done = await executeRemedy(this.d, state, order, d, 'address_update', { pincode: pin, address: text.slice(0, 240) });
    state.requests.push({ issueId: d.issueId, id: done.request.id, kind: 'address_update' });
    state.pending = [];
    state.stage = 'closed';
    return { route: 'case', reply: `Done. ${done.line} The order now ships to pin code ${pin}.`, suggestions: [] };
  }

  // ---- helpers ---------------------------------------------------------------------------
  private orderLine(o: Order): string {
    const when = o.status === 'delivered' && o.deliveredAt ? `delivered ${ago(o.deliveredAt, this.now())}` : `${statusLabel(o.status).toLowerCase()}, ordered ${ago(o.placedAt, this.now())}`;
    return `I found order **${o.id}** (${o.items.map((i) => i.title).join(', ')}, ${when}).`;
  }

  private async reminder(state: CaseState): Promise<string> {
    const key = state.pending[0];
    if (!key) return '';
    const order = state.orderId && state.verified ? (await this.d.store.getOrder(state.orderId)) ?? undefined : undefined;
    const slot = missingSlots(state, order, this.d.catalogue).find((s) => s.key === key);
    return slot ? `\n\nBack to your case: ${questionFor(slot, state, order, this.d.catalogue).text.split('\n')[0]}` : '';
  }

  private factsView(state: CaseState, order: Order | null): Record<string, unknown> {
    return {
      signedIn: !!state.userId, orderId: state.orderId ?? null, verified: state.verified, customer: order ? order.customer.name.split(' ')[0] : null, orderStatus: order?.status ?? null,
      issues: state.issues.map((i) => ({ id: i.id, type: i.type, item: i.itemIndex !== undefined && order ? order.items[i.itemIndex]?.title : null, unworn: i.unworn ?? null, tagAttached: i.tagAttached ?? null, wantedSize: i.wantedSize ?? null, wanted: i.wanted ?? null })),
      asked: state.asked, verifyAttempts: state.verifyAttempts, requests: state.requests.map((r) => r.id),
    };
  }

  /** A question about when or where a refund arrives, in a conversation where a refund has been agreed or registered. */
  private asksAboutRefund(state: CaseState, text: string): boolean {
    // Only once a refund is registered. Before that, a general question such as "how long does a refund take?" goes through the normal policy search.
    if (!state.requests.some((r) => r.kind === 'refund')) return false;
    const lastBot = [...state.history].reverse().find((m) => m.role === 'bot')?.text ?? '';
    const refundish = /\b(refund|money|credited?|gift ?card)\b/i.test(text) || (/refund/i.test(lastBot) && /\b(it|that)\b/i.test(text));
    return refundish && /\b(when|how (long|many days|soon)|where|which (account|method)|how (will|do|can) i (get|receive))\b/i.test(text);
  }

  /** "Where will I receive my refund", "in which account / source does the money come": about the destination, not the status. */
  private asksWhereRefundGoes(text: string): boolean {
    if (!/\b(refunds?|money|payment|amount|credited?)\b/i.test(text)) return false;
    return /\b(where|which|what|how)\b[^.?!]{0,50}\b(receive|get|got|credited?|go(es)?|sent|send|paid|pay|come|account|method|source|bank|card|upi|wallet|mode)\b/i.test(text)
      && !/^\s*(where('| i)?s|where is|status of)\s+(my|the)\s+refund\W*$/i.test(text);
  }

  /** Where a refund goes and how long it takes, read straight from the Refund Policy so the figures are the policy's own. */
  private async refundFollowUp(state: CaseState, trace: Trace, withTiming = true): Promise<string | null> {
    const got = await this.d.store.getChunks(['F1', 'F2']);
    const f1 = got.find((c) => c.id === 'F1'), f2 = got.find((c) => c.id === 'F2');
    if (!f1 || !f2 || f1.supersededBy || f2.supersededBy) return null;
    const order = state.orderId ? await this.d.store.getOrder(state.orderId) : null;
    const reg = state.requests.filter((r) => r.kind === 'refund').map((r) => r.id);
    const pay = order ? (order.paymentMethod === 'cod' ? 'This was a cash-on-delivery order, so the refund is paid by NEFT to the bank account you give us.' : `You paid by ${order.paymentMethod.toUpperCase()}, so that is where it goes back.`) : '';
    trace.guards.push('refund timing answered from policy F1 and F2');
    return [
      reg.length ? `Here is how your refund${reg.length > 1 ? 's' : ''} (${reg.join(', ')}) will reach you.` : 'Here is how an approved refund reaches you.',
      `• **Where it goes** [F1]: ${f1.text}${pay ? ` ${pay}` : ''}`,
      ...(withTiming ? [`• **How long** [F2]: ${f2.text}`] : []),
    ].join('\n');
  }

  private async createTicket(state: CaseState, order: Order | undefined, reason: string, decisions: Decision[]): Promise<Ticket> {
    const at = this.now().toISOString();
    // The same conversation never opens a second ticket: a later "talk to a person" adds to the one that is already with the team.
    const existing = state.ticketId ? await this.d.store.getTicket(state.ticketId) : null;
    if (existing) {
      const last = [...state.history].reverse().find((h) => h.role === 'user');
      const t = last && statusOf(existing) !== 'open' ? customerReply(existing, last.text, at) : existing;
      if (t !== existing) await this.d.store.putTicket(t);
      return t;
    }
    const id = await this.d.store.nextId('ESC');
    const summary = [
      `Reason: ${reason}`,
      order ? `Order: ${order.id} (${order.items.map((i) => i.title).join(', ')}, status ${order.status})` : 'Order: not verified',
      ...state.issues.map((i) => `Issue: ${ISSUE_LABEL[i.type]}${i.wanted ? `, customer wants ${i.wanted}` : ''}`),
      ...decisions.flatMap((d) => [`Decision (${ISSUE_LABEL[d.type]}): ${d.status}${d.allowed.length ? ', allowed ' + d.allowed.join('/') : ''}${d.held?.length ? ', held ' + d.held.join('/') : ''}`, ...d.citations.map((c) => `  [${c.ruleId}] ${c.docTitle} (effective ${c.effective}) as ${c.role}`)]),
      ...state.history.slice(-6).map((h) => `${h.role === 'user' ? 'Customer' : 'Assistant'}: ${h.text.slice(0, 200)}`),
    ];
    const t: Ticket = {
      id, sessionId: state.sessionId, orderId: order?.id, customer: order?.customer.name ?? state.userName, userId: state.userId, email: order?.customer.email,
      source: 'assistant', subject: ticketSubject(state, order, reason), reason, summary, createdAt: at, updatedAt: at, status: 'open', messages: [],
    };
    // The conversation so far goes in as the first messages, so the person who picks it up reads exactly what the customer saw.
    t.messages = state.history.slice(-16).map((h, i) => ({ id: `m${i + 1}`, from: h.role === 'user' ? 'customer' as const : 'assistant' as const, text: h.text.slice(0, MAX_TEXT), at }));
    await this.d.store.putTicket(t);
    state.ticketId = t.id;
    return t;
  }

  private async escalate(state: CaseState, reason: string, trace: Trace, order?: Order): Promise<Out> {
    const o = order ?? (state.verified && state.orderId ? (await this.d.store.getOrder(state.orderId)) ?? undefined : undefined);
    const had = !!state.ticketId;
    const t = await this.createTicket(state, o, reason, Object.values(state.decided));
    state.stage = 'escalated';
    state.pending = [];
    trace.decisions = Object.values(state.decided);
    const follow = state.userId ? ` You can read their reply and write back under **Your tickets** (the Tickets link at the top), and the conversation continues there.` : ' Sign in to follow it and read their reply on the Tickets page.';
    if (had) return { route: 'escalation', reply: `This conversation is already with our team as case **${t.id}**, so I haven't opened a second one. Your latest message is on it.${state.userId ? ' Read their reply and write back under **Your tickets** (the Tickets link at the top).' : ''}`, suggestions: [] };
    const frustrated = /frustrated|take over/.test(reason);
    const sorry = frustrated ? "I'm sorry this has been so frustrating. " : '';
    const why = frustrated ? '' : ` (${reason.replace(/^the customer asked to/, 'you asked to').replace(/^the customer /, '')})`;
    return {
      route: 'escalation',
      reply: `${sorry}I've passed this to our support team as case **${t.id}**${why}. A specialist will reply within ${P.escalationReplyBusinessDays} business day. I've attached ${o ? 'the order, ' : ''}your messages and the policies I checked, so you won't need to repeat yourself.${follow}`,
      suggestions: [],
    };
  }
}
