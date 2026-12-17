import { h, icon } from '../dom.js';
import { api } from '../api.js';
import { inr, CATEGORY } from '../format.js';
import { art, productCard, brandInfo, brandCircle } from '../components.js';
import { pinStore } from '../store.js';

const TEN = ['halden-court-low-pine-white', 'voltra-pulse-4-volt', 'gantry-hoop-1-red-black', 'ember-skate-vulc-black-white', 'fathom-terra-90-cream-orange', 'juno-minimal-court-white', 'voltra-drift-gt-blue', 'halden-suede-terrace-tan', 'gantry-hoop-1-royal', 'fathom-ridge-trail-brown'];

export async function homePage() {
  const products = await api.products();
  const by = Object.fromEntries(products.map((p) => [p.id, p]));
  return h('div', {}, hero(by), kerbTen(by), picks(products), allProducts(products), nowSection(products), customs(by), mosaic(by, products), brands(products), guides());
}

// ------------------------------------------------------------------ hero
function hero(by) {
  const slides = [
    { bg: '#12372a', fg: '#fff', kick: 'Year-End Sale', title: ['Court classics,', 'year-end prices.'], body: 'The welcome code KERB500 takes ₹500 off orders of ₹5,000 or more.', cta: ['Shop the sale', '#/shop?sort=discount'], pid: 'halden-court-low-pine-white', btn: 'light' },
    { bg: '#b9f2d8', fg: '#0a3a29', kick: '⚡ Kerb Now', title: ['Next day.', 'By 8 pm.'], body: 'In select pin codes in Pune, Mumbai, Delhi NCR and Bengaluru. Check yours.', cta: ['Check my pin code', '#/shop?delivery=now'], pid: 'voltra-pulse-4-volt', btn: '' },
    { bg: '#e8e0ff', fg: '#261b52', kick: 'Kerb Customs', title: ['Your initials,', 'on the heel.'], body: 'Made to order and shipped 15 to 20 working days after you order.', cta: ['Make it yours', '#/p/juno-monogram-court-custom'], pid: 'juno-monogram-court-custom', btn: '' },
    { bg: '#3a2415', fg: '#ffe6c7', kick: 'Surprise Box', title: ['Open it', 'to find out.'], body: 'A sealed, numbered box. You see what is inside after you pay. From ₹999.', cta: ['See the boxes', '#/shop?cat=box'], pid: 'kerb-surprise-box-bronze', btn: 'light' },
  ].filter((s) => by[s.pid]);
  let i = 0, timer;
  const track = h('div', { class: 'slides' }, slides.map((s, n) => h('div', { class: 'slide', 'aria-roledescription': 'slide', 'aria-label': `${n + 1} of ${slides.length}`, style: { background: s.bg, color: s.fg } },
    h('div', { class: 'slide-in' },
      h('div', {}, h('div', { class: 'kick' }, s.kick), h('h1', {}, s.title[0], h('br'), s.title[1]), h('p', {}, s.body), h('a', { class: `btn ${s.btn}`, href: s.cta[1] }, s.cta[0], icon('right', 18, 2.6))),
      h('img', { class: 'art', src: art(by[s.pid]), alt: by[s.pid].title, width: 800, height: 560, fetchpriority: n === 0 ? 'high' : 'low', loading: n === 0 ? 'eager' : 'lazy' })))));
  const dots = h('div', { class: 'hero-ui' }, slides.map((s, n) => h('button', { type: 'button', 'aria-label': `Show slide ${n + 1}`, onclick: () => go(n) })));
  const go = (n) => {
    i = (n + slides.length) % slides.length;
    track.style.transform = `translateX(${-100 * i}%)`;
    [...dots.children].forEach((d, k) => d.setAttribute('aria-current', String(k === i)));
    play();
  };
  const play = () => {
    clearInterval(timer);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    timer = setInterval(() => { if (!track.isConnected) return clearInterval(timer); if (!document.hidden) go(i + 1); }, 6500);
  };
  const el = h('section', { class: 'hero', 'aria-roledescription': 'carousel', 'aria-label': 'Featured offers' },
    track,
    h('button', { class: 'hero-arrow l', type: 'button', 'aria-label': 'Previous slide', onclick: () => go(i - 1) }, icon('left')),
    h('button', { class: 'hero-arrow r', type: 'button', 'aria-label': 'Next slide', onclick: () => go(i + 1) }, icon('right')),
    dots);
  el.addEventListener('pointerenter', () => clearInterval(timer));
  el.addEventListener('pointerleave', play);
  go(0);
  return el;
}

// ------------------------------------------------------------------ ten pairs on a floor
function kerbTen(by) {
  const list = TEN.map((id) => by[id]).filter(Boolean);
  return h('section', { class: 'block ten' }, h('div', { class: 'wrap' },
    h('div', { class: 'sh' }, h('div', {}, h('h2', {}, 'The Kerb 10'), h('p', {}, 'Ten pairs to start with: one of each kind of shoe, picked by us.'))),
    h('div', { class: 'floor', role: 'list' }, list.map((p, n) => h('a', { class: 'fl', role: 'listitem', href: `#/p/${p.id}` },
      h('span', { class: 'no', 'aria-hidden': 'true' }, String(n + 1)),
      h('img', { src: art(p), alt: p.title, loading: 'lazy', width: 800, height: 560 }),
      h('div', { class: 't' }, p.title, h('small', {}, inr(p.price))))))));
}

// ------------------------------------------------------------------ picks: budget, brand, kind
function picks(products) {
  const shoes = products.filter((p) => p.category !== 'care' && p.category !== 'box');
  const st = { band: Infinity, brand: null, cat: 'all' };
  const bands = [[Infinity, 'Any budget'], [12000, 'Under ₹12,000'], [8000, 'Under ₹8,000']];
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Budget' });
  const circles = h('div', { class: 'circles', role: 'group', 'aria-label': 'Brand' });
  const tabs = h('div', { class: 'tabs', role: 'group', 'aria-label': 'Kind of shoe' });
  const host = h('div', { 'aria-live': 'polite' });
  const cats = ['all', ...new Set(shoes.map((p) => p.category))];
  const info = brandInfo(shoes);
  const draw = () => {
    seg.replaceChildren(...bands.map(([v, label]) => h('button', { type: 'button', 'aria-pressed': String(st.band === v), onclick: () => { st.band = v; draw(); } }, label)));
    circles.replaceChildren(...info.map((b) => brandCircle(b, { pressed: st.brand === b.name, onClick: () => { st.brand = st.brand === b.name ? null : b.name; draw(); } })));
    tabs.replaceChildren(...cats.map((c) => h('button', { type: 'button', 'aria-pressed': String(st.cat === c), onclick: () => { st.cat = c; draw(); } }, c === 'all' ? 'All' : CATEGORY[c] ?? c)));
    const list = shoes.filter((p) => p.price <= st.band && (!st.brand || p.brand === st.brand) && (st.cat === 'all' || p.category === st.cat));
    host.replaceChildren(list.length ? h('div', { class: 'row' }, list.map(productCard)) : h('p', { class: 'empty' }, 'Nothing fits all three. Widen the budget or pick another brand.'));
  };
  draw();
  return h('section', { class: 'block picks' }, h('div', { class: 'wrap' },
    h('div', { class: 'sh' }, h('div', {}, h('h2', {}, 'Kerb picks'), h('p', {}, 'Set a budget, tap a brand, choose a kind of shoe. The row below updates as you go.')), seg),
    circles, tabs, host));
}

// ------------------------------------------------------------------ all products
function allProducts(products) {
  const shoes = products.filter((p) => p.category !== 'care' && p.category !== 'box');
  return h('section', { class: 'block' }, h('div', { class: 'wrap' },
    h('div', { class: 'sh' }, h('div', {}, h('h2', {}, 'All products'), h('p', {}, 'Move the mouse across a pair to turn it through six angles.')), h('a', { class: 'btn ghost', href: '#/shop' }, 'See everything', icon('right', 18, 2.6))),
    h('div', { class: 'grid' }, shoes.slice(0, 14).map(productCard))));
}

// ------------------------------------------------------------------ Kerb Now
function nowSection(products) {
  const list = products.filter((p) => p.delivery === 'now');
  const input = h('input', { inputmode: 'numeric', maxlength: 6, placeholder: 'Your pin code', 'aria-label': 'Your pin code', value: pinStore.get() });
  const res = h('div', { class: 'pinres', hidden: true, 'aria-live': 'polite' });
  const go = async () => {
    res.hidden = false; res.textContent = 'Checking…';
    try { const r = await api.pincode(input.value.trim()); res.replaceChildren(h('b', {}, r.valid ? (r.nowAvailable ? '⚡ Kerb Now is available. ' : 'Not Kerb Now here. ') : 'Check the pin code. '), r.summary.replace(/^Kerb Now is (not )?available[^.]*\.\s*/, '')); if (r.valid) pinStore.set(r.pincode); }
    catch (e) { res.textContent = e.message; }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  return h('section', { class: 'block now', id: 'now' }, h('div', { class: 'wrap split' },
    h('div', {}, h('h2', {}, '⚡ Kerb', h('br'), 'Now'), h('p', {}, 'Order before the cut-off and it arrives by 8 pm the next day, in select pin codes. Cannot be cancelled once placed.'),
      h('div', { class: 'pinbox' }, input, h('button', { class: 'btn small', type: 'button', onclick: go }, 'Check')), res),
    h('div', { class: 'row' }, list.map(productCard))));
}

// ------------------------------------------------------------------ customs
function customs(by) {
  const list = ['juno-monogram-court-custom', 'ember-name-edition-custom'].map((id) => by[id]).filter(Boolean);
  if (!list.length) return h('span');
  return h('section', { class: 'block customs' }, h('div', { class: 'wrap cust' },
    h('div', {}, h('h2', {}, 'Kerb', h('br'), 'Customs'), h('p', {}, 'Your initials in gold on the heel tab, or your name printed on the heel. Each pair is made for you and ships 15 to 20 working days after you order. Custom pairs are final, so read the terms before you order.'),
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, h('a', { class: 'btn', href: `#/p/${list[0].id}` }, 'Make it yours'), h('a', { class: 'btn ghost', href: '#/help/custom' }, 'Custom pair terms'))),
    h('div', { class: 'pair' }, list.map(productCard))));
}

// ------------------------------------------------------------------ category mosaic
function mosaic(by, products) {
  const count = (c) => products.filter((p) => p.category === c).length;
  const tiles = [
    ['lifestyle', 'Lifestyle', 'halden-court-low-pine-white', '#d6efe2', 'w tall'], ['running', 'Running', 'voltra-pulse-4-volt', '#eef8b6', 'w'], ['basketball', 'Basketball', 'gantry-hoop-1-red-black', '#ffd9d9', 'w'],
    ['skate', 'Skate', 'ember-skate-vulc-navy-gum', '#d9e4ff', ''], ['trail', 'Trail', 'fathom-ridge-trail-brown', '#f1e4d1', ''], ['care', 'Care', 'kerb-care-kit', '#cdeeee', ''],
    ['box', 'Surprise Box', 'kerb-surprise-box-bronze', '#f6e0c4', 'w'],
  ].filter(([, , id]) => by[id]);
  return h('section', { class: 'block' }, h('div', { class: 'wrap' },
    h('div', { class: 'sh' }, h('h2', {}, 'Shop by kind')),
    h('div', { class: 'mosaic' }, [...tiles.map(([c, label, id, bg, cls]) => h('a', { class: `mt ${cls}`, href: `#/shop?cat=${c}`, style: { background: bg } }, h('b', {}, label), h('small', {}, `${count(c)} ${count(c) === 1 ? 'pair' : 'pairs'}`), h('img', { src: art(by[id], c === 'care' || c === 'box' ? 'lateral' : 'lateral'), alt: '', loading: 'lazy' }))),
      h('a', { class: 'mt w', href: '#/shop', style: { background: 'var(--ink)', color: '#fff' } }, h('b', {}, 'Everything'), h('small', {}, `${products.length} products`))])));
}

// ------------------------------------------------------------------ brands
function brands(products) {
  return h('section', { class: 'block', style: { paddingTop: 0 } }, h('div', { class: 'wrap' },
    h('div', { class: 'sh' }, h('div', {}, h('h2', {}, 'Brands we stock'), h('p', {}, 'Every brand here is made up for this demo, so there are no real logos.'))),
    h('div', { class: 'brandrow' }, brandInfo(products).map((b) => brandCircle(b, { href: `#/shop?brand=${encodeURIComponent(b.name)}` })))));
}

// ------------------------------------------------------------------ guides
function guides() {
  const g = [
    ['Guide', 'Find your size', 'How Kerb sizes run, brand by brand, and what to do between sizes.', '#/help/sizing'],
    ['Guide', 'Look after your pair', 'What is safe on leather, mesh, knit and canvas, and what is not.', '#/help/care'],
    ['Guide', 'How Kerb works', 'Verification, the five authenticity checks and what happens after you pay.', '#/help/how-kerb-works'],
    ['Track', 'Where is my order?', 'Look an order up with its ID and the email or phone digits on it.', '#/orders'],
  ];
  return h('section', { class: 'block', style: { paddingTop: 0 } }, h('div', { class: 'wrap' },
    h('div', { class: 'sh' }, h('h2', {}, 'Kerb guides')),
    h('div', { class: 'guides' }, g.map(([k, t, d, href]) => h('a', { class: 'gd', href }, h('div', {}, h('small', {}, k), h('h3', {}, t), h('p', { class: 'muted' }, d)), h('span', {}, 'Read more →'))))));
}
