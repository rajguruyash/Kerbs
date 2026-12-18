import { z } from 'zod';
import type { Remedy } from '../types.js';
import { ISSUE_TYPES } from '../types.js';
import type { Extraction, IssueMention } from './types.js';
import type { LLM } from '../llm/types.js';
import type { Catalogue } from '../shop/catalogue.js';
import { normalizePincode } from '../shop/serviceability.js';

type T = IssueMention['type'];

const SIZE_ERR_SELF = /\b(ordered|picked|chose|selected|bought|took|booked)\s+(?:the\s+|a\s+)?wrong size|(my|own)\s+(mistake|fault|error).{0,25}size|size.{0,25}(my|own)\s+(mistake|fault|error)/i;
const PATTERNS: [T, RegExp][] = [
  ['damaged', /\b(damag\w*|defect\w*|broken|broke|cracked?|torn|tear|ripped?|scuff\w*|stain\w*|crushed|ruined|peeling|unstitch\w*|loose stitch\w*|stitching (?:(?:is|has|was|are|started|starting|getting)\s+)*(?:come|coming|loose|undone|unravel\w*)|sole (?:(?:is|has|was|came|come|coming|getting|started|starting)\s+)*(?:off|apart|loose|separat\w*|peel\w*|detach\w*)|(?:fall\w*|fell|came|coming|come) apart|missing (?:lace|laces|insole|part))\b/i],
  ['wrong_item', /\bwrong (item|product|pair|shoes?|sneakers?|size|colou?r|model|one|box|version)|not what i (ordered|paid for|purchased)|different (pair|item|product|model|colou?r|size|shoes?) (than|from)|sent me (the )?wrong|(received|got|delivered|sent) (a |the )?(different|wrong)|someone else'?s order|ordered (a )?(?:size )?(?:uk ?)?\d+ (?:but|and) (?:got|received)/i],
  ['size_exchange', /\b(a |another |different|other|new) (uk )?size\b|\b(too|a bit|slightly|bit|really)\s+(small|tight|big|large|loose|narrow|wide|short|long)\b|\b(doesn'?t|does not|don'?t|do not|didn'?t|won'?t|isn'?t|aren'?t)\s+(fit|fitting|the right size|my size)|exchange (?:it |them |this |the pair )?(?:for|to|in|with)?\s*(?:a |the )?(?:size|uk|\d)|change (?:it |them |this |the pair )?(?:to|for) (?:a |the )?(?:size |uk )?\d{1,2}\b|swap (?:it |them |this |the pair )?(?:for|to)\b|size exchange|swap (?:the )?size|change (?:the |my )?size|need (?:a )?(?:bigger|smaller|larger|different|another) size|fits? (?:badly|poorly|small|big|tight)/i],
  ['missing_package', /\b(hasn'?t|has not|have not|haven'?t|never|still not|not yet|didn'?t|did not)\s+(arrived?|come|received?|delivered|got|showed)\b|never (arrived|received|came|showed|got)|(lost|missing)\s+(package|parcel|order|shipment)|not received|(shows?|says?|marked|showing)\s+(as\s+)?delivered.{0,40}(not|never|didn'?t|haven'?t)|delivered but.{0,25}(not|never|didn'?t|haven'?t)|where is my (parcel|package)/i],
  ['late_delivery', /(?<!too )\b(late|delayed|delay|overdue)\b|taking (too )?long|too long|still (not )?(shipped|dispatched|processing|verif\w*)|(not|never) (been )?(shipped|dispatched)|\b(over|more than|almost|nearly) \d+ (weeks?|months?)\b|no update|stuck/i],
  ['billing', /(charged|billed|debited|deducted) (me )?(twice|two times|2 times|2x|double|again|more than once)|double[- ]charg\w*|duplicate (charge|payment)|paid twice|two (charges|payments)|overcharg\w*/i],
  ['refund_status', /\b(where('| i)?s|status of|when (will|do|would) i (get|receive)|haven'?t (got|received)|not (received|got|credited)|still (waiting|pending)|any update on|how long)\b.{0,30}\b(refund|money back|credit)\b|\brefund\b.{0,25}(status|pending|delayed|not (yet )?(received|credited|come|processed)|still)|\bwhen (will|would|is|does)\s+(my|the)\s+(refund|money)|\b(paisa|paise) wapas/i],
  ['cancel_order', /\bcanc\w{0,2}l\w*\s+(my|the|this|that|an?)?\s*(order|pair|purchase)\b|\b(want|need|like|wish|going) to canc\w{0,2}l\w*\b|\bcancel it\b|\bcanc\w{0,2}l\w*\b.{0,40}\bKRB[-\s#]?\d{5}|\bKRB[-\s#]?\d{5}\b.{0,40}\bcanc\w{0,2}l\w*/i],
  ['authenticity', /\b(fake|counterfeit|replica|knock-?off|not (an )?(authentic|genuine|original|real)|is (it|this|my pair|the pair) (authentic|genuine|real|original|legit|fake)|authenticity|legit ?check)\b/i],
  ['price_match', /price[- ]?match|match (the |their )?price|(cheaper|lower price|for less)\b.{0,30}(elsewhere|another|other (site|store|website)|on [a-z]+\.(com|in))|found (it|this|the same)?.{0,20}(cheaper|for less|lower)/i],
  // A missing box, invoice or dust bag is not damage and no policy covers it, so it must be noticed (and handed to a person), not folded into another complaint.
  ['missing_accessory', /\b(box|invoice|dust ?bag|accessor\w*|extra laces?)\b[^.!?]{0,15}\b(missing|not (included|there|inside))\b|\b(missing|came without|arrived without|no)\s+(the\s+)?(original\s+)?(shoe\s+)?(box|invoice|dust ?bag|accessor\w*)\b/i],
  ['address_change', /\b(change|update|edit|correct|wrong|different|new)\b.{0,20}\b(delivery )?(address|pin ?code|pincode)\b|deliver (it )?to (a |another )?(different|new) (address|place)|ship (it )?to (a |another )?(different|new)/i],
  ['change_of_mind', /changed my mind|don'?t (like|love|want)|doesn'?t (suit|match|look)|not what i (expected|wanted|hoped)|no longer (want|need)|not for me|prefer another|ordered by mistake|want to return|return (it|this|them|the)|send (it |them )?back|don'?t need/i],
];

const VAGUE = /not (happy|satisfied|pleased|impressed)|unhappy|dissatisfied|disappointed|money back|refund|reimburs\w*/i;
const WANT_REFUND = /money back|refund|reimburs\w*|get my money|\b(paisa|paise) wapas/i;
const WANT_REPLACEMENT = /\b(replace\w*|new pair|reship)\b/i;
const WANT_EXCHANGE = /\b(exchange|swap)\b/i;
const UNWORN = /\b(unworn|never (been )?worn|not (been )?worn|haven'?t worn|hasn'?t been worn|brand new|tried (them|it) (on )?(indoors|only|once inside)|still (sealed|boxed)|with (all )?(the )?tags?)\b/i;
const WORN = /\b(i('ve| have)? worn|i wore|been wearing|wore (them|it)|worn (them|it|once|twice|outside|out)|used (them|it)|walked in|already worn)\b/i;
const TAG_ON = /\btags?\s+(is |are )?(still |both )?(attached|on|intact|there)|with (the )?(kerb )?tags?\b|didn'?t remove (the )?tag/i;
const TAG_OFF = /\bno tags?\b|removed (the )?tags?|tags?\s+(is |are )?(missing|removed|gone|cut|torn off|off)|cut (off )?(the )?tags?/i;
/** Anger with no concrete problem in it. A person should take over, and the hand-over should say so instead of claiming they asked for one. */
const ANGRY = /\b(idiots?|useless|trash|garbage|worst|scam|fraud|pathetic|ridiculous|stupid|fed up|sick of|disgusting|furious|rubbish|nonsense|waste of)\b/i;
const HUMAN = /\b(human|real person|representative|supervisor|manager|escalate|speak to (someone|a person)|talk to (someone|a person|an? (human|agent))|customer (service|care) (agent|executive)|live agent)\b/i;
const ACCEPT = /^\s*(yes|yeah|yep|yup|ok|okay|sure|accept|go ahead|proceed|please do|sounds good|do it|confirm|fine|that works|let'?s do (it|that))\b|\bi accept\b|(?<!\bnot\s)(?<!n't\s)\bi('?d| would| will|'?ll)? (want|like) to (accept|go ahead|proceed|do (it|that))\b|(?<!\bnot\s)(?<!n't\s)\b(accept|take) (it|that|this|the (refund|replacement|offer|exchange))\b|\blet'?s (go ahead|proceed)\b/i;
const DECLINE = /^\s*(no|nope|nah|not now|never ?mind|forget it|skip|don'?t)\b/i;
const GREETING = /^\s*(hi|hello|hey|hiya|namaste|yo|good (morning|afternoon|evening))\b[\s!.,]*(there|team|kerb|support)?[\s!.,]*$/i;
const THANKS = /^\s*(thanks|thank you|thx|cheers|great thanks|perfect|bye|that'?s all|nothing else)\b/i;
const QUESTION_START = /^\s*(how|what|whats|what's|when|where|wheres|where's|hows|why|which|who|do|does|can|could|is|are|will|would|should|any|tell me|i('d| would) like to know)\b/i;
const PERSONAL = /\b(my|mine|i (got|received|ordered|bought|have|had|paid|was|am|want|need|would like to|think|found|wore|haven'?t|didn'?t|can'?t)|i'm|i've|we (got|received|ordered))\b/i;
const FAILED_PAYMENT = /\b(debited|deducted|charged|money (was )?(cut|taken))\b.{0,50}\b(no order|order (not|wasn'?t|didn'?t|isn'?t)|failed|no confirmation|not (placed|confirmed)|didn'?t go through)|\b(payment|order) (failed|didn'?t go through|not (placed|confirmed))\b/i;
const STATUS_Q = /\b(where is|where'?s|track|status of|any update|when (will|is|does|would)\b.{0,30}\b(arrive|deliver|reach|come|get here|be here)|eta)\b/i;
const SHOP_Q = /\b(show me|find me|recommend|suggest|looking for|do you (have|sell|stock)(?! (?:a |an |any )?(?:cash|cod|emi|policy|offer|coupon|free|gift|return|exchange|refund|warranty|kerb now|xpress|international|same|next))|any (good |nice )?(sneakers?|shoes?|runners?|pairs?|trainers?)|which (pair|shoe|sneaker|one)|best|compare|cheapest|in stock|available in (size|uk)|gift)\b/i;
const PIN_Q = /\b(deliver|delivery|available|availability|serviceable|reach|ship|shipping|kerb now|xpress|cod|cash on delivery|pin ?code|pincode)\b/i;

/** A question, including one that starts with something else ("sorry, forget it, what is the exchange window"). */
export const looksLikeQuestion = (text: string) => /\?\s*$/.test(text.trim()) || QUESTION_START.test(text) || /\b(what'?s|what is|what are|how long|how many|how much|is there|are there)\b/i.test(text);

/**
 * "sorry typed wrong. forget it, whats the exchange window" is one question wrapped in small talk. Searching the policies with
 * the whole message makes the small talk count against the answer, so a multi-part message is searched by its last question.
 */
export function focusQuestion(text: string): string {
  const parts = text.split(/(?<=[.!?])\s+|,\s+(?=(?:what|whats|what's|how|when|where|which|can|could|do|does|is|are|will)\b)/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return text;
  const qs = parts.filter((p) => looksLikeQuestion(p) && /[a-z]{3,}/i.test(p));
  const last = qs[qs.length - 1];
  return last && last.split(/\s+/).length >= 3 ? last : text;
}

export function normalizeOrderId(text: string): string | undefined {
  const m = text.match(/\bKRB[-\s#]?(\d{5})\b/i) ?? text.match(/\border\s*(?:id|number|no\.?|#)?\s*[:#]?\s*(\d{5})\b/i) ?? text.match(/(?:^|\s)#(\d{5})\b/);
  return m ? `KRB-${m[1]}` : undefined;
}

function proofOf(text: string, pendingProof: boolean): { email?: string; last4?: string } | undefined {
  const email = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0]?.replace(/[.\-_]+$/, '');
  const stripped = text.replace(/\bKRB[-\s#]?\d{5}\b/gi, ' ').replace(/\b\d{6}\b/g, ' ');
  const l4 = stripped.match(/(?:last\s*(?:4|four)(?:\s*digits?)?|ending(?:\s*in|\s*with)?|phone|mobile|number|digits?)\D{0,25}(\d{4})(?!\d)/i)?.[1]
    ?? (pendingProof ? stripped.match(/^\D*(\d{4})\D*$/)?.[1] : undefined);
  return email || l4 ? { email, last4: l4 } : undefined;
}

const sizeIn = (t: string) => t.match(/\b(?:uk|size|sz)\s*(\d{1,2}(?:\.5)?)\b/i)?.[1];
/** "exchange for a 8", "swap to 9": a bare number after for/to/in is a size when it is a plausible UK size. */
const wantedSizeIn = (t: string) => {
  const n = sizeIn(t) ?? t.match(/\b(?:for|to|into|in)\s+(?:a\s+|an\s+)?(\d{1,2}(?:\.5)?)\b/i)?.[1];
  return n && Number(n) >= 4 && Number(n) <= 13 ? n : undefined;
};

export interface ExtractCtx { pending: string[]; catalogue: Catalogue; productId?: string }

/** Deterministic extraction. Always runs; the LLM only adds to it. */
export function extractRules(text: string, ctx: ExtractCtx): Extraction {
  const ex: Extraction = { intent: 'other', issues: [], isQuestion: false, source: 'rules' };
  ex.orderId = normalizeOrderId(text);
  ex.proof = proofOf(text, ctx.pending.includes('order') || ctx.pending.includes('proof'));
  ex.greeting = GREETING.test(text);
  ex.thanks = THANKS.test(text);
  ex.wantsHuman = HUMAN.test(text);
  ex.frustrated = ANGRY.test(text);
  ex.accepts = ACCEPT.test(text) && !/\b(do not|don'?t|won'?t|can'?t|cannot|never|not)\b[^.!?]*\b(accept|take|proceed|go ahead)\b/i.test(text);
  ex.declines = DECLINE.test(text);
  ex.isQuestion = /\?\s*$/.test(text.trim()) || QUESTION_START.test(text);
  ex.pincode = normalizePincode(text.replace(/\bKRB[-\s#]?\d{5}\b/gi, ' '));

  const clean = text.replace(/\bKRB[-\s#]?\d{5}\b/gi, ' ').replace(/[,;&]|\band\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const ch = clean.match(/^\s*(?:option\s*)?\(?([a-e1-9])\)?[\s.)]*$/i);
  if (ch) ex.choice = /\d/.test(ch[1]) ? Number(ch[1]) : ch[1].toLowerCase().charCodeAt(0) - 96;
  if (/^\s*(yes|yeah|yep|yup|yes please|correct|that'?s right|it is|they are|y)\b/i.test(clean) && clean.length < 50) ex.answer = 'yes';
  else if (/^\s*(no|nope|nah|not really|n)\b/i.test(clean) && clean.length < 50) ex.answer = 'no';

  if (UNWORN.test(text)) ex.unworn = true;
  else if (WORN.test(text)) ex.unworn = false;
  if (TAG_OFF.test(text)) ex.tagAttached = false;
  else if (TAG_ON.test(text)) ex.tagAttached = true;
  const bareSize = clean.match(/^(?:uk\s*)?(\d{1,2}(?:\.5)?)$/i)?.[1];
  ex.size = sizeIn(text) ?? (ctx.pending.some((p) => p.startsWith('size')) ? bareSize : undefined);

  if (FAILED_PAYMENT.test(text)) { ex.intent = 'policy'; ex.isQuestion = true; return ex; }

  const wish: Remedy | undefined = WANT_REFUND.test(text) ? 'refund' : WANT_REPLACEMENT.test(text) ? 'replacement' : WANT_EXCHANGE.test(text) ? 'exchange' : undefined;
  const flagged = (c: string) => PATTERNS.some(([, r]) => r.test(c));
  const clauses = text.split(/\b(?:and also|also|but|while|plus|as well as|additionally|another thing)\b|[.;!?\n]+/i).map((c) => c.trim()).filter(Boolean)
    .flatMap((c) => {
      const parts = c.split(/,?\s+\band\b\s+/i);
      // "changed my mind and want to return them" is one complaint said twice; only split when the halves are about different things
      const kinds = new Set(parts.filter(flagged).map((x) => PATTERNS.filter(([, r]) => r.test(x)).map(([t]) => t).join('|')));
      return parts.length > 1 && kinds.size > 1 ? parts : [c];
    });
  for (const c of clauses) {
    const types: T[] = [];
    for (const [type, re] of PATTERNS) {
      if (!re.test(c)) continue;
      if (type === 'damaged' && /\b(not|n'?t|no)\s+(been\s+)?(damag|defect|broken|torn)/i.test(c)) continue;
      if (type === 'wrong_item' && SIZE_ERR_SELF.test(c)) continue;
      types.push(type);
    }
    if (SIZE_ERR_SELF.test(c) && !types.includes('size_exchange')) types.push('size_exchange');
    // "arrived late" is a late delivery, "never arrived" is a missing package, and a missing package is not also "late"
    const final = types.includes('missing_package') ? types.filter((t) => t !== 'late_delivery') : types;
    // "I don't want it" alongside a more specific complaint is not a separate change of mind
    const specific = final.filter((t) => t !== 'change_of_mind');
    const use = specific.length ? specific : final;
    for (const type of use) {
      ex.issues.push({
        type, itemHint: c, wanted: WANT_REFUND.test(c) ? 'refund' : WANT_REPLACEMENT.test(c) ? 'replacement' : WANT_EXCHANGE.test(c) ? 'exchange' : wish,
        wantedSize: type === 'size_exchange' ? wantedSizeIn(c) : undefined,
      });
    }
  }
  if (!ex.issues.length && (VAGUE.test(text) || (wish && !ex.isQuestion))) ex.issues.push({ type: 'unclear', itemHint: text, wanted: wish });

  const personal = PERSONAL.test(text) || !!ex.orderId;
  const asks = ex.isQuestion || /\b(what'?s|what is|what are|how long|how many|how much|is there|are there)\b/i.test(text);
  if (STATUS_Q.test(text) && personal && !ex.issues.some((i) => i.type !== 'unclear')) ex.intent = 'status';
  // A general question asked while we wait for an answer ("forget it, what is the exchange window?") is a question, not the answer we asked for.
  else if (ex.issues.length && (personal || !asks || (ctx.pending.length && !(asks && !ex.orderId && !ex.proof && !ex.size && !ex.choice && !ex.answer)))) ex.intent = 'case';
  else if (ex.pincode && PIN_Q.test(text)) ex.intent = 'pincode';
  else {
    const q = ctx.catalogue.parseQuery(text, { productId: ctx.productId });
    const shopping = SHOP_Q.test(text) || ((q.brand || q.category || q.maxPrice !== undefined || q.colour) && !/\b(policy|return|refund|exchange|cancel|warranty|how long|how do|how can)\b/i.test(text));
    if (shopping) { ex.intent = 'product'; ex.product = q; } else if (asks || ex.issues.length) ex.intent = 'policy';
  }
  if (ex.size && ex.intent === 'other' && ctx.pending.some((p) => p.startsWith('size'))) ex.intent = 'case';
  // An order ID with nothing else we recognise: a bare ID is a tracking request, otherwise ask what went wrong instead of guessing from the FAQ.
  if (ex.orderId && ex.intent === 'other' && !ex.issues.length && !ctx.pending.length) {
    const rest = clean.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, ' ').replace(/[^\w\s]/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2);
    if (rest.length <= 2) ex.intent = 'status'; else { ex.issues.push({ type: 'unclear', itemHint: text, wanted: wish }); ex.intent = 'case'; }
  }
  return ex;
}

const llmSchema = z.object({
  orderId: z.string().nullish(),
  issues: z.array(z.object({
    type: z.enum([...ISSUE_TYPES, 'unclear'] as unknown as [string, ...string[]]),
    itemHint: z.string().nullish(), unworn: z.boolean().nullish(), tagAttached: z.boolean().nullish(),
    wantedSize: z.string().nullish(), wanted: z.enum(['refund', 'replacement', 'exchange']).nullish(),
  })).max(5).default([]),
  unworn: z.boolean().nullish(),
  wantsHuman: z.boolean().nullish(),
});

const EXTRACT_SYSTEM = `You extract structured facts from a customer message to an online sneaker store's support chat.
Return ONLY JSON: {"orderId": string|null, "issues": [{"type": ${[...ISSUE_TYPES, 'unclear'].map((t) => `"${t}"`).join('|')}, "itemHint": string|null, "unworn": boolean|null, "tagAttached": boolean|null, "wantedSize": string|null, "wanted": "refund"|"replacement"|"exchange"|null}], "unworn": boolean|null, "wantsHuman": boolean}
Rules: one entry per distinct problem. "wrong_item" = the pair that arrived is not what they ordered (wrong model, colour or SIZE: "I received the wrong size" is wrong_item, not size_exchange). "size_exchange" = the pair is the right model but the size does not fit. "change_of_mind" = the pair is fine but they no longer want it. "late_delivery" = not shipped or delayed. "missing_package" = never arrived or marked delivered but not received. "billing" = charged more than once. "refund_status" = asking where a refund is. "cancel_order" = wants to cancel an order. "authenticity" = doubts the pair is genuine. "price_match" = found it cheaper elsewhere. "address_change" = change the delivery address. "missing_accessory" = the box, invoice or an extra is missing from the parcel (not the pair itself). Use "unclear" when unhappy but no reason. Never guess: use null when the message does not say.`;

/** LLM extraction, validated with a schema. Any failure returns null so the rules result stands. */
export async function extractWithLLM(llm: LLM, text: string, pending: string[]): Promise<Extraction | null> {
  if (!llm.available) return null;
  try {
    const raw = await llm.complete({ tier: 'small', json: true, system: EXTRACT_SYSTEM, maxTokens: 400, user: `Slots the assistant just asked about: ${pending.join(', ') || 'none'}\nCustomer message: ${text}` });
    const p = llmSchema.parse(JSON.parse(raw.replace(/^```json\s*|```$/g, '').trim()));
    return {
      intent: 'case',
      orderId: p.orderId ? normalizeOrderId(p.orderId) : undefined,
      issues: p.issues.map((i) => ({ type: i.type as IssueMention['type'], itemHint: i.itemHint ?? undefined, unworn: i.unworn ?? undefined, tagAttached: i.tagAttached ?? undefined, wantedSize: i.wantedSize ?? undefined, wanted: i.wanted ?? undefined })),
      unworn: p.unworn ?? undefined, wantsHuman: p.wantsHuman ?? undefined, isQuestion: false, source: 'llm+rules',
    };
  } catch {
    return null;
  }
}

/** Rules are authoritative for IDs, proof, yes/no and choices. The LLM wins on how the problems are worded, when it returned something. */
/** Words that really do say "I no longer want it". A model sometimes files a bare "I want a refund" under change of mind, which
 *  would get a refusal before the customer has said what is wrong, so that label needs words behind it. */
const CHANGE_OF_MIND_WORDS = PATTERNS.find(([t]) => t === 'change_of_mind')![1];

/**
 * The rules are precise and run first; the model only ADDS what they missed. It never removes or replaces a rule finding, and a model
 * label is dropped when it would contradict the words (change of mind without any such words; "size exchange" for a pair that arrived
 * in the wrong size, which is a wrong item).
 */
export function mergeExtractions(rules: Extraction, llm: Extraction | null, text = ''): Extraction {
  if (!llm) return rules;
  const have = new Set(rules.issues.map((i) => i.type));
  const extra = llm.issues.filter((i) => {
    if (i.type === 'unclear' || have.has(i.type)) return false;
    if (i.type === 'change_of_mind' && !CHANGE_OF_MIND_WORDS.test(text)) return false;
    if (i.type === 'size_exchange' && have.has('wrong_item')) return false;
    if (i.type === 'wrong_item' && have.has('size_exchange')) return false;
    return true;
  });
  const kept = rules.issues.map((i) => {
    const same = llm.issues.find((x) => x.type === i.type);
    return same ? { ...i, itemHint: i.itemHint ?? same.itemHint, wanted: i.wanted ?? same.wanted } : i;
  });
  // An "unclear" rule finding is a placeholder: once the model names something real it is no longer needed (but the customer's wanted remedy is kept).
  const issues = [...(extra.length ? kept.filter((i) => i.type !== 'unclear') : kept), ...extra.map((i) => ({ ...i, wanted: i.wanted ?? rules.issues[0]?.wanted }))];
  return {
    ...rules,
    issues,
    intent: issues.length && rules.intent !== 'status' ? 'case' : rules.intent,
    orderId: rules.orderId ?? llm.orderId,
    unworn: rules.unworn ?? llm.unworn,
    wantsHuman: rules.wantsHuman || llm.wantsHuman,
    source: 'llm+rules',
  };
}
