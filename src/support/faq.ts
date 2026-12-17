import type { Product, RetrievedChunk } from '../types.js';
import type { ChatResponse, CaseState, Extraction, ProductCard } from './types.js';
import type { AgentDeps, Trace } from './deps.js';
import { addTrace, bodyOf } from './deps.js';
import { checkCitations, checkFigures } from './guards.js';
import { emiEstimate, P } from '../policy/params.js';
import { inr } from '../util/time.js';
import { list, tokenize } from '../util/text.js';

const FAQ_MIN_SCORE = 0.3;
const FAQ_MIN_COVERAGE = 0.35; // at least a quarter of the (rarity-weighted) question must appear in the best chunk
const CACHE_THRESHOLD = 0.93;
const POLICY_ID = /^[A-Z]+\d+[a-z]?$/;

export interface FaqResult { reply: string; suggestions: string[]; cached: boolean; abstained: boolean; products?: ProductCard[] }

const FAQ_SYSTEM = `You are Kerb's support assistant, a sneaker store in India. Answer the customer's question using ONLY the excerpts below. Be concise (max 120 words), friendly, plain text with light **bold**.
- Cite a policy excerpt with its ID in square brackets exactly as shown, for example [R5]. Never cite an ID that is not in the excerpts.
- Never invent prices, times, fees or rules. If the excerpts do not answer the question, say you do not have that information and offer to connect them with a person.
- If the excerpts are marked CONFLICT, say plainly that two policies disagree, quote what each says with its ID, do not choose between them, and offer to open a case so a person can confirm.`;

const label = (c: RetrievedChunk['chunk']) => (POLICY_ID.test(c.id) ? `[${c.id}]` : `(${c.docTitle})`);

/** Plain answer straight from the retrieved text. Used offline and whenever the model's answer fails a check. */
function extractive(got: RetrievedChunk[]): string {
  const top = got[0];
  const conflicting = got.filter((g) => g.chunk.conflictsWith?.length && g.chunk.topic === top.chunk.topic);
  if (top.chunk.conflictsWith?.length && conflicting.length > 1) {
    return `Our documents disagree on this, so I won't guess:\n${conflicting.map((g) => `• ${label(g.chunk)} (${g.chunk.docTitle}): ${bodyOf(g.chunk)}`).join('\n')}\nBoth took effect on ${top.chunk.effective}, so I can't tell which one governs. Say **human** and I'll open a case so a person can confirm.`;
  }
  const picks = got.filter((g) => g === top || (g.chunk.kind !== 'product' && g.rerank >= top.rerank * 0.9 && ((g.chunk.topic && g.chunk.topic === top.chunk.topic) || g.chunk.docId === top.chunk.docId))).slice(0, 2);
  return (picks.length ? picks : [top]).map((g) => `${bodyOf(g.chunk)} ${label(g.chunk)}`).join('\n\n');
}

export async function answerFaq(deps: AgentDeps, text: string, qv: number[] | undefined, trace: Trace, productId?: string): Promise<FaqResult> {
  const { version } = await deps.store.chunkStats();
  const hit = productId ? null : await deps.store.cacheGet(text, qv, CACHE_THRESHOLD, version);
  if (hit) {
    trace.cache = 'hit';
    return { ...(hit.answer as Omit<FaqResult, 'cached'>), cached: true };
  }
  trace.cache = 'miss';
  if (!tokenize(text).some((t) => /[a-z]{3,}/.test(t))) {
    return { reply: 'Could you tell me a bit more? I can help with orders, returns and exchanges, shipping, payments, sizing, care, or finding a pair.', suggestions: ['Where is my order?', 'What is your exchange policy?', 'Show me running shoes'], cached: false, abstained: true };
  }
  const got = (await deps.retriever.retrieve(text, { k: 6, queryVector: qv })).filter((g) => !g.chunk.supersededBy);
  addTrace(trace, got);
  const top = got[0];
  if (!top || top.rerank < FAQ_MIN_SCORE || top.coverage < FAQ_MIN_COVERAGE) {
    return { reply: "I don't have reliable information on that, and I'd rather not guess. I can help with orders, returns and exchanges, shipping, payments, sizing, care and finding a pair. Or say **human** and I'll bring in a person.", suggestions: ['Show me running shoes under ₹10,000', 'What is your exchange policy?', 'Talk to a human'], cached: false, abstained: true };
  }
  const context = got.slice(0, 4);
  const conflict = context.some((g) => g.chunk.conflictsWith?.length);
  let reply = '';
  if (deps.llm.available) {
    const ctx = context.map((g) => `${label(g.chunk)}${g.chunk.conflictsWith?.length ? ' CONFLICT' : ''} ${bodyOf(g.chunk)}`).join('\n');
    try {
      const out = (await deps.llm.complete({ tier: 'small', system: FAQ_SYSTEM, user: `Excerpts:\n${ctx}\n\nQuestion: ${text}`, maxTokens: 320 })).trim();
      const ids = new Set(context.map((g) => g.chunk.id));
      const checks = [checkCitations(out, ids), checkFigures(out, ctx + ' ' + text)];
      const cited = new Set([...out.matchAll(/\[([A-Z]+\d+[a-z]?)\]/g)].map((m) => m[1]));
      const bothCited = !conflict || context.filter((g) => g.chunk.conflictsWith?.length && POLICY_ID.test(g.chunk.id)).every((g) => cited.has(g.chunk.id));
      const bad = checks.find((c) => !c.ok);
      if (out && !bad && bothCited) { reply = out; trace.llm.answer = true; trace.llm.model = deps.llm.name; trace.guards.push('FAQ answer: citations and figures checked against the retrieved excerpts'); }
      else { trace.llm.fallback = `guard rejected the model's answer (${bad?.problem ?? 'did not cite both conflicting policies'})`; trace.guards.push(`rejected: ${bad?.problem ?? 'conflict not disclosed'}`); }
    } catch (e) {
      trace.llm.fallback = `LLM error: ${(e as Error).message.slice(0, 80)}`;
    }
  }
  if (!reply) reply = extractive(context);
  const result: FaqResult = {
    reply, cached: false, abstained: false,
    suggestions: conflict ? ['Talk to a human'] : ['I want to return an item', 'Where is my order?', 'Which size should I pick?'],
  };
  if (!conflict) await deps.store.cachePut(text, qv, { reply: result.reply, suggestions: result.suggestions, abstained: false }, version);
  return result;
}

// ---- products ------------------------------------------------------------

const line = (deps: AgentDeps, p: Product, size?: string) => {
  const emi = emiEstimate(p.price);
  const sizes = deps.catalogue.inStockSizes(p);
  const stock = size ? ((p.sizes[size] ?? 0) > 0 ? `UK ${size} in stock (${p.sizes[size]} left)` : `UK ${size} is out of stock`) : sizes.length ? (sizes[0] === 'One size' ? 'In stock' : `In stock: UK ${sizes.join(', ')}`) : 'Sold out';
  return `• **${p.title}**: ${inr(p.price)}${p.mrp > p.price ? ` (MRP ${inr(p.mrp)})` : ''}${emi ? `, about ${inr(emi)}/month on EMI` : ''}. ${stock}. ${p.fit}.${p.delivery === 'now' ? ' Kerb Now eligible.' : p.delivery === 'xpress' ? ' Kerb Xpress.' : ''}`;
};

export async function answerProducts(deps: AgentDeps, state: CaseState, ex: Extraction, text: string, qv: number[] | undefined, trace: Trace): Promise<FaqResult & { productIds: string[] }> {
  const q = ex.product ?? deps.catalogue.parseQuery(text, { productId: state.context.productId });
  const constrained = !!(q.brand || q.category || q.colour || q.maxPrice !== undefined || q.minPrice !== undefined || q.size || q.delivery || q.productId);
  let found = deps.catalogue.search(q, 4);
  let nearby: Product[] = [];
  if (!constrained) {
    // Nothing structured to filter on ("something for the monsoon"): fall back to semantic search over the product chunks.
    const got = await deps.retriever.retrieve(text, { k: 6, kinds: ['product'], queryVector: qv });
    addTrace(trace, got);
    found = got.flatMap((g) => (g.chunk.productId ? [deps.catalogue.get(g.chunk.productId)!] : [])).filter((p) => deps.catalogue.matches(p, q)).slice(0, 4);
  } else if (found.length < 3 && q.maxPrice !== undefined) {
    nearby = deps.catalogue.search({ ...q, maxPrice: Math.round(q.maxPrice * 1.35) }, 6).filter((p) => !found.some((f) => f.id === p.id)).slice(0, 2);
  }
  const wants = [q.brand, q.colour, q.category, q.maxPrice !== undefined ? `under ${inr(q.maxPrice)}` : '', q.size ? `UK ${q.size}` : '', q.delivery === 'now' ? 'Kerb Now' : q.delivery === 'xpress' ? 'Kerb Xpress' : ''].filter(Boolean) as string[];
  const ids = (ps: Product[]) => ps.map((p) => p.id);
  if (!found.length) {
    const relaxed = deps.catalogue.search({ ...q, maxPrice: undefined, minPrice: undefined, size: undefined, delivery: undefined }, 3);
    return {
      reply: relaxed.length
        ? `I couldn't find a pair that matches everything (${list(wants, 'and')}). The closest options are a little outside that:\n${relaxed.map((p) => line(deps, p, q.size)).join('\n')}`
        : "I couldn't find a matching pair. Tell me the kind of shoe (running, basketball, skate, trail, everyday), a budget and your UK size, and I'll narrow it down.",
      suggestions: ['Show me running shoes under ₹15,000', 'What is Kerb Now?'], cached: false, abstained: !relaxed.length, products: relaxed.map((p) => deps.catalogue.card(p, q.size)), productIds: ids(relaxed),
    };
  }
  const intro = `${found.length === 1 ? 'One pair matches' : `${found.length} pairs match`}${wants.length ? ` ${list(wants, 'and')}` : ''}:`;
  const extra = nearby.length ? `\n\nA little above your budget:\n${nearby.map((p) => line(deps, p, q.size)).join('\n')}` : '';
  const all = [...found, ...nearby];
  return {
    reply: `${intro}\n${found.map((p) => line(deps, p, q.size)).join('\n')}${extra}\n\nSizes and prices come live from our catalogue. Tell me your usual size and I'll say how each one fits.`,
    suggestions: ['Check Kerb Now for my pin code', 'Which size should I pick?'], cached: false, abstained: false,
    products: all.map((p) => deps.catalogue.card(p, q.size)), productIds: ids(all),
  };
}

/** "Does this run small?", "can I exchange this?" asked from a product page: answered from the catalogue record itself. */
export function answerAboutProduct(deps: AgentDeps, p: Product, text: string): FaqResult | null {
  const t = text.toLowerCase();
  const out: string[] = [];
  if (/\b(size|fit|fits|true to size|small|large|tight|narrow|wide)\b/.test(t)) out.push(`**Fit:** ${p.fit}. Sizes live now: ${deps.catalogue.inStockSizes(p).map((s) => (s === 'One size' ? s : `UK ${s}`)).join(', ') || 'none'}. Not sure between two sizes? Go up if you have wide feet, and see the sizing guide.`);
  if (/\b(price|cost|emi|how much|worth)\b/.test(t)) {
    const emi = emiEstimate(p.price);
    out.push(`**Price:** ${inr(p.price)}${p.mrp > p.price ? ` against an MRP of ${inr(p.mrp)}` : ''}${emi ? `. EMI starts around ${inr(emi)}/month on a ${P.emiMonths}-month estimate [B2]` : ''}.`);
  }
  if (/\b(exchange|return|refund|swap|change)\b/.test(t)) {
    out.push(p.personalized ? '**Exchange and returns:** this is a Kerb Custom pair, made for you, so there are no returns or size exchanges for change of mind [P1].'
      : p.finalSale ? '**Exchange and returns:** this is a final-sale pair, so no returns or size exchanges for change of mind [C1].'
      : p.surpriseBox ? '**Exchange and returns:** Surprise Boxes cannot be returned or exchanged for change of mind [Z3].'
      : p.sizeExchange ? `**Exchange:** a size exchange is available within ${P.sizeExchangeDays} days of delivery if the pair is unworn, with a fee of the higher of ₹${P.exchangeFeeMin} or ${P.exchangeFeePct}% of the price [R5]. Change-of-mind returns are not accepted [R3].`
      : '**Exchange:** this pair has no size exchange (limited drop) [R6]. Change-of-mind returns are not accepted [R3].');
  }
  if (/\b(material|made of|leather|suede|mesh|knit|canvas|wash|clean|care)\b/.test(t)) out.push(`**Material:** ${p.material}. Check the care guide before washing; no machine washing.`);
  if (/\b(deliver|delivery|ship|when|arrive|tomorrow)\b/.test(t)) out.push(`**Delivery:** ${deps.catalogue.deliveryLabel(p.delivery)}. Tell me your pin code and I'll check exactly what applies.`);
  if (!out.length) return null;
  return { reply: `About **${p.title}**:\n${out.map((o) => `• ${o}`).join('\n')}`, suggestions: ['Check my pin code', 'Show similar pairs'], cached: false, abstained: false, products: [deps.catalogue.card(p)] };
}

export type { ChatResponse };
