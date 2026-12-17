import { h, icon } from '../dom.js';
import { api } from '../api.js';
import { CATEGORY } from '../format.js';
import { productCard, pinChecker } from '../components.js';

const STOP = new Set(['shoes', 'shoe', 'sneakers', 'sneaker', 'for', 'the', 'a', 'an', 'under', 'below', 'than', 'less', 'rs', 'inr', 'in', 'with', 'and', 'me', 'show', 'budget', 'max', 'upto', 'up', 'to']);
const words = (s) => s.toLowerCase().replace(/₹/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);

/** Words must all be found in the pair's text; a number of 1,000 or more is read as a maximum price. */
export function matches(p, q) {
  let max = Infinity;
  const need = [];
  for (const w of words(q)) {
    if (/^\d{4,6}$/.test(w)) max = Math.min(max, Number(w));
    else if (!STOP.has(w)) need.push(w);
  }
  const hay = `${p.brand} ${p.model} ${p.colorway} ${p.category} ${p.title} ${p.tags.join(' ')}`.toLowerCase();
  return p.price <= max && need.every((w) => hay.includes(w));
}

const SORTS = [['featured', 'Featured'], ['new', 'Newest'], ['discount', 'Biggest discount'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low']];
const sorter = {
  featured: () => 0,
  new: (a, b) => b.release.localeCompare(a.release),
  discount: (a, b) => (b.mrp - b.price) / b.mrp - (a.mrp - a.price) / a.mrp,
  'price-asc': (a, b) => a.price - b.price,
  'price-desc': (a, b) => b.price - a.price,
};

export async function shopPage(_params, query) {
  const all = await api.products();
  const st = { cat: query.cat || '', brand: query.brand || '', q: (query.q || '').slice(0, 80), sort: sorter[query.sort] ? query.sort : 'featured', delivery: query.delivery || '' };
  const go = (patch) => {
    const next = { ...st, ...patch };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v && !(k === 'sort' && v === 'featured')) qs.set(k, v);
    location.hash = `#/shop${qs.toString() ? '?' + qs : ''}`;
  };
  let list = all.filter((p) => (!st.cat || p.category === st.cat) && (!st.brand || p.brand === st.brand) && (!st.delivery || p.delivery === st.delivery) && (!st.q || matches(p, st.q)));
  list = [...list].sort(sorter[st.sort]);
  const cats = [...new Set(all.map((p) => p.category))];
  const brands = [...new Set(all.map((p) => p.brand))].sort();
  const title = st.q ? `Results for “${st.q}”` : st.delivery === 'now' ? '⚡ Kerb Now' : st.delivery === 'xpress' ? 'Kerb Xpress' : st.cat ? CATEGORY[st.cat] ?? st.cat : st.brand || 'All products';

  document.title = `${title.replace(/[“”]/g, '"')} · Kerb`;
  return h('div', { class: 'wrap page' },
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Home'), icon('right', 14), h('span', {}, 'Shop')),
    h('h1', {}, title),
    h('p', { class: 'muted', 'aria-live': 'polite' }, `${list.length} ${list.length === 1 ? 'product' : 'products'}`),
    st.delivery === 'now' ? h('div', { style: { margin: '18px 0', maxWidth: '520px' } }, h('p', { style: { marginBottom: '10px' } }, 'Kerb Now arrives by 8 pm the next day in select pin codes. Check yours:'), pinChecker()) : null,
    h('div', { class: 'filters', role: 'group', 'aria-label': 'Filters' },
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!st.cat), onclick: () => go({ cat: '' }) }, 'All'),
      cats.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(st.cat === c), onclick: () => go({ cat: st.cat === c ? '' : c }) }, CATEGORY[c] ?? c)),
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(st.delivery === 'now'), onclick: () => go({ delivery: st.delivery === 'now' ? '' : 'now' }) }, '⚡ Now'),
      h('span', { class: 'spacer' }),
      h('select', { 'aria-label': 'Brand', onchange: (e) => go({ brand: e.target.value }) }, h('option', { value: '' }, 'All brands'), brands.map((b) => h('option', { value: b, selected: b === st.brand }, b))),
      h('select', { 'aria-label': 'Sort', onchange: (e) => go({ sort: e.target.value }) }, SORTS.map(([v, l]) => h('option', { value: v, selected: v === st.sort }, l)))),
    list.length ? h('div', { class: 'grid' }, list.map(productCard))
      : h('div', { class: 'empty-state' }, h('h2', {}, 'No pairs match that'), h('p', { class: 'muted', style: { marginBottom: '18px' } }, 'Try fewer words, a different brand, or ask the assistant to help you find something.'), h('a', { class: 'btn', href: '#/shop' }, 'See everything')));
}
