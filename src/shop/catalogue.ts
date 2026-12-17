import type { DeliveryKind, Product } from '../types.js';
import type { ProductCard, ProductQuery } from '../support/types.js';
import { tokenize } from '../util/text.js';
import { parseBudget } from '../util/budget.js';
import { emiEstimate } from '../policy/params.js';

export const ANGLES = ['lateral', 'medial', 'top', 'heel', 'toe', 'sole'] as const;
export type Angle = (typeof ANGLES)[number];

const COLOURS = ['white', 'black', 'grey', 'gray', 'green', 'blue', 'navy', 'red', 'orange', 'yellow', 'volt', 'tan', 'brown', 'cream', 'olive', 'teal', 'gold', 'sage', 'bone', 'gum', 'cobalt', 'royal'];
const CATEGORY_WORDS: Record<string, Product['category']> = {
  running: 'running', run: 'running', runner: 'running', runners: 'running', jogging: 'running', marathon: 'running', gym: 'running',
  basketball: 'basketball', hoops: 'basketball', hoop: 'basketball', court: 'basketball',
  skate: 'skate', skating: 'skate', skateboard: 'skate', skater: 'skate',
  trail: 'trail', hiking: 'trail', hike: 'trail', outdoor: 'trail',
  lifestyle: 'lifestyle', casual: 'lifestyle', everyday: 'lifestyle', daily: 'lifestyle', retro: 'lifestyle', office: 'lifestyle', college: 'lifestyle',
  box: 'box', boxes: 'box', surprise: 'box', mystery: 'box',
  care: 'care', cleaner: 'care', clean: 'care', kit: 'care',
};

export class Catalogue {
  private byId = new Map<string, Product>();
  constructor(public readonly products: Product[]) {
    for (const p of products) this.byId.set(p.id, p);
  }

  get(id: string) { return this.byId.get(id); }
  brands(): string[] { return [...new Set(this.products.map((p) => p.brand))]; }

  inStockSizes(p: Product): string[] {
    return Object.entries(p.sizes).filter(([, n]) => n > 0).map(([s]) => s).sort((a, b) => Number(a) - Number(b));
  }

  /** Another live size of the same product, optionally a specific one. */
  hasOtherSize(productId: string, current: string | undefined, wanted?: string): boolean {
    const p = this.get(productId);
    if (!p) return false;
    if (wanted) return wanted !== current && (p.sizes[wanted] ?? 0) > 0;
    return Object.entries(p.sizes).some(([s, n]) => s !== current && n > 0 && s !== 'One size');
  }

  image(p: Product, angle: Angle = 'lateral'): string {
    return p.images?.find((i) => i.angle === angle)?.src ?? p.images?.[0]?.src ?? `/art/${p.id}/${angle}.svg`;
  }

  card(p: Product, size?: string): ProductCard {
    const sizes = this.inStockSizes(p);
    const note = size ? ((p.sizes[size] ?? 0) > 0 ? `UK ${size}: ${p.sizes[size]} in stock` : `UK ${size}: out of stock`) : undefined;
    return { id: p.id, title: p.title, brand: p.brand, price: p.price, mrp: p.mrp, image: this.image(p), sizesInStock: sizes, delivery: p.delivery, note };
  }

  emi(p: Product) { return emiEstimate(p.price); }

  /** Read what the customer wants out of free text: brand, category, colour, budget, size, delivery speed. */
  parseQuery(text: string, context?: { productId?: string }): ProductQuery {
    const t = text.toLowerCase();
    const q: ProductQuery = { text };
    q.brand = this.brands().find((b) => t.includes(b.toLowerCase()));
    for (const w of t.split(/[^a-z]+/)) { if (CATEGORY_WORDS[w]) { q.category = CATEGORY_WORDS[w]; break; } }
    q.colour = COLOURS.find((c) => new RegExp(`\\b${c}\\b`).test(t));
    const b = parseBudget(text);
    q.maxPrice = b.max; q.minPrice = b.min;
    const sz = t.match(/\b(?:uk|size|sz)\s*(\d{1,2}(?:\.5)?)\b/);
    if (sz) q.size = sz[1];
    if (/\b(tomorrow|same day|next day|kerb now|fast delivery|urgent|quick delivery|today)\b/.test(t)) q.delivery = 'now';
    if (/\bxpress\b/.test(t)) q.delivery = 'xpress';
    if (/\b(compare|versus|vs\.?|difference between)\b/.test(t)) q.compare = true;
    if (context?.productId && /\b(this|these|it|that pair|the pair)\b/.test(t)) q.productId = context.productId;
    return q;
  }

  /** Hard filters: a pair that fails any of these is never shown for the query. */
  matches(p: Product, q: ProductQuery): boolean {
    if (q.brand && p.brand !== q.brand) return false;
    if (q.category && p.category !== q.category) {
      const everyday = q.category === 'lifestyle' && p.tags.includes('everyday');
      const trailRun = q.category === 'running' && p.category === 'trail';
      if (!everyday && !trailRun) return false;
    }
    if (q.maxPrice !== undefined && p.price > q.maxPrice) return false;
    if (q.minPrice !== undefined && p.price < q.minPrice) return false;
    if (q.size && (p.sizes[q.size] ?? 0) <= 0) return false;
    if (q.delivery === 'now' && p.delivery === 'standard') return false;
    if (q.delivery === 'xpress' && p.delivery !== 'xpress') return false;
    if (!q.size && this.inStockSizes(p).length === 0) return false;
    return true;
  }

  search(q: ProductQuery, limit = 4): Product[] {
    if (q.productId) { const p = this.get(q.productId); return p ? [p] : []; }
    const words = new Set(tokenize(q.text).filter((w) => !['show', 'find', 'recommend', 'pair', 'sneaker', 'look', 'want', 'need', 'buy', 'good', 'best', 'cheap', 'budget', 'rupee', 'size', 'uk', 'price', 'under', 'below'].includes(w)));
    const scored = this.products.filter((p) => this.matches(p, q)).map((p) => {
      let s = 0;
      const hay = new Set(tokenize([p.title, p.brand, p.model, p.colorway, p.category, ...p.tags, p.material].join(' ')));
      for (const w of words) if (hay.has(w)) s += 1;
      if (q.colour && hay.has(tokenize(q.colour)[0])) s += 2;
      if (p.category === 'box' && q.category !== 'box') s -= 5; // boxes and care kits only when asked for
      if (p.category === 'care' && q.category !== 'care') s -= 5;
      return { p, s };
    }).filter((x) => x.s > -5);
    scored.sort((a, b) => b.s - a.s || a.p.price - b.p.price);
    return scored.slice(0, limit).map((x) => x.p);
  }

  deliveryLabel(d: DeliveryKind): string {
    return d === 'now' ? 'Kerb Now (next day in select cities)' : d === 'xpress' ? 'Kerb Xpress (leaves within 24 hours)' : 'Standard delivery';
  }
}
