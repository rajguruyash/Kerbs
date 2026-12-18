// Shared text helpers. The tokenizer folds a few synonyms so the offline embedder, the in-memory keyword
// index and the re-ranker treat "broken", "cracked" and "damaged" alike, WITHOUT merging concepts the
// policies keep apart (exchange is not replacement, refund is not gift card).
const CANON: Record<string, string> = {
  broken: 'damaged', cracked: 'damaged', torn: 'damaged', ripped: 'damaged', scratched: 'damaged', defective: 'damaged',
  defect: 'damaged', damage: 'damaged', damaged: 'damaged', peeling: 'damaged', separated: 'damaged', scuffed: 'damaged', crushed: 'damaged',
  refunded: 'refund', refunds: 'refund', reimburse: 'refund', reimbursement: 'refund', money: 'refund',
  returned: 'return', returns: 'return', returning: 'return',
  personalised: 'personalized', personalized: 'personalized', custom: 'personalized', customised: 'personalized',
  customized: 'personalized', monogram: 'personalized', monogrammed: 'personalized', bespoke: 'personalized', initials: 'personalized',
  replaced: 'replacement', replace: 'replacement', replacing: 'replacement', replacement: 'replacement', reship: 'replacement',
  swap: 'exchange', swapped: 'exchange', swapping: 'exchange', exchanged: 'exchange', exchanging: 'exchange', exchange: 'exchange',
  delayed: 'late', delay: 'late', late: 'late', overdue: 'late', lost: 'missing', missing: 'missing', undelivered: 'missing',
  twice: 'duplicate', double: 'duplicate', duplicate: 'duplicate', overcharged: 'duplicate', doubled: 'duplicate',
  cancelled: 'cancel', canceled: 'cancel', cancelling: 'cancel', canceling: 'cancel', cancellation: 'cancel', cancel: 'cancel',
  fake: 'counterfeit', counterfeit: 'counterfeit', replica: 'counterfeit', knockoff: 'counterfeit',
  authentic: 'authentic', authenticity: 'authentic', genuine: 'authentic', legit: 'authentic',
  sneakers: 'sneaker', sneaker: 'sneaker', shoes: 'sneaker', shoe: 'sneaker', kicks: 'sneaker', trainers: 'sneaker', pair: 'sneaker', pairs: 'sneaker',
  products: 'product', items: 'item',
  shipping: 'dispatch', shipped: 'dispatch', ship: 'dispatch', ships: 'dispatch', dispatch: 'dispatch', dispatched: 'dispatch', dispatches: 'dispatch', delivered: 'delivery', arrive: 'delivery', arrived: 'delivery', arrives: 'delivery', parcel: 'package',
  tracking: 'track', tracked: 'track', giftcard: 'gift', voucher: 'coupon', promo: 'coupon', discount: 'coupon',
  cheaper: 'price', pricing: 'price', prices: 'price', cost: 'price', costs: 'price', rs: 'rupee', inr: 'rupee', rupees: 'rupee',
  hours: 'hour', hrs: 'hour', hr: 'hour', days: 'day', weeks: 'week', minutes: 'minute', mins: 'minute',
  tight: 'small', snug: 'small', narrow: 'small', loose: 'large', huge: 'large', bigger: 'large', smaller: 'small',
};

const STOP = new Set(('a an the and or but if of to in on at for with from by is are was were be been am it its i me my we our you your this that these those ' +
  'do does did can could would should will have has had not no so as than then there their they them what when where which who how about into over under up out just please ' +
  'long take takes took get got today tell know want need help thing things something anything say make made let ' +
  // chat filler: it says nothing about the question, but it dilutes how much of the question a policy section covers
  'u ur r lol lmao pls plz bro bhai yaar hey hi hii hello ok okay thx ya yea yeah btw tbh').split(' '));

export function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('es')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function tokenize(text: string, keepStop = false): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().replace(/₹/g, ' rupee ').split(/[^a-z0-9]+/)) {
    if (!raw) continue;
    if (!keepStop && STOP.has(raw)) continue;
    out.push(CANON[raw] ?? stem(raw));
  }
  return out;
}

/** Words customers actually mistype, checked one slip at a time (a missing, extra, changed or swapped letter) against the words the policies use. */
const VOCAB = [...Object.keys(CANON), 'return', 'refund', 'exchange', 'delivery', 'payment', 'warranty', 'package', 'courier', 'address', 'invoice', 'received', 'ordered', 'cash', 'policy', 'charged', 'replacement', 'shipping'];
function oneSlip(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const ra = a.slice(i), rb = b.slice(i);
  return ra.slice(1) === rb.slice(1) || ra.slice(1) === rb || ra === rb.slice(1) || (ra.length > 1 && rb.length > 1 && ra[0] === rb[1] && ra[1] === rb[0] && ra.slice(2) === rb.slice(2));
}
const SLANG: Record<string, string> = { u: 'you', ur: 'your', r: 'are', wat: 'what', abt: 'about', whats: 'what is', wheres: 'where is', hows: 'how is' };
const KNOWN = new Set(VOCAB);
const FILLER = new Set(['lol', 'lmao', 'pls', 'plz', 'bro', 'bhai', 'yaar', 'hii', 'btw', 'tbh']);

/**
 * Tidies a customer's wording before it is searched: slang ("u", "ur"), filler ("lol", "bro") and a one-letter typo in a policy
 * word ("shiping", "retrun", "replacment") are fixed, and a bare 6-digit pin code is dropped (the pin-code checker handles those).
 */
export function cleanQuery(q: string): string {
  return q.toLowerCase().replace(/\b\d{6}\b/g, ' ').split(/([^a-z0-9₹']+)/).map((tok) => {
    if (!/^[a-z']+$/.test(tok)) return tok;
    if (FILLER.has(tok)) return '';
    if (SLANG[tok]) return SLANG[tok];
    if (tok.length >= 6 && !KNOWN.has(tok) && !STOP.has(tok)) { const fix = VOCAB.find((v) => v.length >= 5 && oneSlip(tok, v)); if (fix) return fix; }
    return tok;
  }).join('').replace(/\s+/g, ' ').trim();
}

export function normalizeQuery(q: string): string {
  return q.toLowerCase().replace(/[^a-z0-9₹ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

export function l2normalize(v: number[]): number[] {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
}

export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Short, stable, non-cryptographic fingerprint (used for cache keys and index versions). */
export function sha(s: string): string {
  return fnv(s).toString(16).padStart(8, '0') + fnv(s.split('').reverse().join('')).toString(16).padStart(8, '0');
}

export const unique = <T>(xs: T[]): T[] => [...new Set(xs)];

export const list = (xs: string[], conj = 'or') => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ` ${conj} ` + xs[xs.length - 1]);
