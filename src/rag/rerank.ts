import type { RetrievedChunk } from '../types.js';
import type { ChunkHit } from '../store/types.js';
import { tokenize } from '../util/text.js';
import { serviceability } from '../data.js';

const DURATION_Q = /\bhow (long|soon|many (days|weeks|hours|minutes))\b|\bhow much time\b|\bwhen (will|do|does|can)\b|\bby when\b|\bdeadline\b|\bwindow\b/i;
const DURATION_T = /\b\d+\s*(to\s*\d+\s*)?(working\s+|business\s+|calendar\s+)?(days?|weeks?|hours?|minutes?)\b/i;
const PRICE_Q = /\bhow much\b|\bprice\b|\bcost\b|\bfee\b|\bcharge\b|\bworth\b/i;
const SHOP_Q = /\b(show me|find me|recommend|looking for|do you (have|sell|stock)(?! (?:a |an |any )?(?:cash|cod|emi|policy|offer|coupon|free|gift|return|exchange|refund|warranty|kerb now|xpress|international|same|next))|which|best|cheap|under|below|budget|suggest|compare)\b/i;
const HOWTO_Q = /\bhow (do|can|should|to)\b|\b(wash|clean|care|policy|return|refund|exchange|cancel|warranty|track)\b/i;
const SIZE_Q = /\b(which size|what size|size chart|sizing|fit|fits|fitting|true to size|runs (small|large|big)|half a? ?size|between sizes|measure)\b/i;

/** Cities customers name when asking about delivery. */
const CITIES = new Set(('pune mumbai delhi noida gurgaon gurugram bengaluru bangalore hyderabad chennai kolkata ahmedabad jaipur lucknow surat nagpur indore bhopal kochi chandigarh goa patna thane nashik ' + serviceability.now.map((c) => c.city.toLowerCase()).join(' ')).split(/\s+/).flatMap((c) => tokenize(c)));

export interface RerankOpts { issue?: string }

/**
 * Re-rank the fused list with features the first stage cannot see:
 *   - IDF-weighted query coverage (rare words count more than common ones; computed over the candidates)
 *   - question intent: "how long" wants a duration, "how much" wants a price, shopping wants products
 *   - freshness: a chunk a newer document has replaced is pushed down, never silently dropped
 */
export function rerank(query: string, hits: ChunkHit[], opts: RerankOpts = {}): RetrievedChunk[] {
  if (!hits.length) return [];
  const docTerms0 = hits.map((h) => new Set(tokenize(`${h.chunk.docTitle} ${h.chunk.title} ${h.chunk.text}`)));
  // "shipping to pune": a place name after to/in/at/from that no candidate mentions says nothing about which policy answers (pin codes are the pin-code checker's job), so it is not held against the answer.
  const places = new Set([...query.toLowerCase().matchAll(/\b(?:to|in|at|from|near)\s+([a-z]{3,})\b/g)].flatMap((m) => tokenize(m[1])).filter((t) => CITIES.has(t) || !docTerms0.some((s) => s.has(t))));
  const qTerms = [...new Set(tokenize(query))].filter((t) => !places.has(t));
  const docTerms = hits.map((h) => new Set(tokenize(`${h.chunk.docTitle} ${h.chunk.title} ${h.chunk.text}`)));
  const N = hits.length;
  // A word that none of the candidates contain (a city, small talk like "forget it") says little about whether a section answers the question, so it counts for less than a rare word that does appear.
  const idf = (t: string) => { const df = docTerms.filter((s) => s.has(t)).length; return df === 0 ? 0.6 * Math.log(1 + (N + 0.5) / 0.5) : Math.log(1 + (N - df + 0.5) / (df + 0.5)); };
  const weights = new Map(qTerms.map((t) => [t, idf(t)]));
  const maxF = Math.max(...hits.map((h) => h.fused), 1e-9);

  const out: RetrievedChunk[] = hits.map((h, i) => {
    const c = h.chunk;
    const why: string[] = [];
    let tot = 0, got = 0;
    for (const t of qTerms) { const w = weights.get(t)!; tot += w; if (docTerms[i].has(t)) got += w; }
    const coverage = tot ? got / tot : 0;
    const titleTerms = new Set(tokenize(`${c.title} ${c.docTitle}`));
    let tTot = 0, tGot = 0;
    for (const t of qTerms) { const w = weights.get(t)!; tTot += w; if (titleTerms.has(t)) tGot += w; }
    let score = 0.4 * (h.fused / maxF) + 0.4 * coverage + 0.2 * (tTot ? tGot / tTot : 0);
    if (c.id.endsWith('#intro')) score -= 0.2; // document intros are navigation text, not answers

    if (DURATION_Q.test(query) && DURATION_T.test(c.text)) { score += 0.25; why.push('duration'); }
    if (PRICE_Q.test(query) && /₹|\bpercent\b|%/.test(c.text)) { score += 0.12; why.push('price'); }
    if (SIZE_Q.test(query) && (c.id.startsWith('sizing#') || c.topic === 'size_chart' || c.topic === 'fit_by_brand')) { score += 0.2; why.push('sizing'); }
    if (c.kind === 'product') {
      if (SHOP_Q.test(query)) { score += 0.1; why.push('shopping'); }
      else if (HOWTO_Q.test(query)) score -= 0.15;
    }
    if (opts.issue && c.rule) {
      if (c.rule.issue.includes(opts.issue)) { score += 0.35; why.push(`issue=${opts.issue}`); }
      else if (!c.rule.issue.includes('*')) score -= 0.3;
    }
    if (c.supersededBy) { score -= 0.35; why.push(`superseded by ${c.supersededBy}`); }
    if (c.conflictsWith?.length) why.push(`conflicts with ${c.conflictsWith.join(', ')}`);
    score += (Date.parse(c.effective) / 1e13) * 0.02; // newer wins ties
    return { chunk: c, vectorScore: h.dense ?? 0, lexScore: h.lex ?? 0, fused: h.fused / maxF, coverage, rerank: score, why };
  });
  return out.sort((a, b) => b.rerank - a.rerank);
}
