import { h, icon, toast } from '../dom.js';
import { api } from '../api.js';
import { inr, pctOff, sizeLabel, CATEGORY } from '../format.js';
import { addToBag, pinChecker, priceLine, productCard, tagsFor } from '../components.js';
import { bagStore } from '../store.js';
import { openChat } from '../chat.js';

const ANGLE_NAME = { lateral: 'Outer side', medial: 'Inner side', top: 'From above', heel: 'Heel', toe: 'Toe', sole: 'Sole' };
const THING_NAME = { lateral: 'Front', medial: 'Other side', top: 'From above', heel: 'Back', toe: 'Side', sole: 'Underneath' };

/** Policy sections that apply to this pair, shown with their IDs so they can be read in full. */
function termIds(p) {
  const ids = [p.delivery === 'now' ? 'N1' : p.delivery === 'xpress' ? 'N2' : 'S1'];
  if (p.surpriseBox) ids.push('Z1', 'Z3');
  else if (p.personalized) ids.push('P1', 'P2', 'P3');
  else if (p.finalSale) ids.push('C1');
  else if (p.category !== 'care') ids.push(p.sizeExchange ? 'R5' : 'R6', 'R3');
  else ids.push('R3');
  ids.push('D1');
  if (p.category !== 'care' && !p.surpriseBox) ids.push('A2');
  return ids;
}
const firstSentence = (t) => { const m = t.match(/^.*?[.!?](\s|$)/); return (m ? m[0] : t).trim().slice(0, 200); };

export async function productPage({ id }) {
  const all = await api.products();
  const p = all.find((x) => x.id === id);
  if (!p) return h('div', { class: 'wrap page empty-state' }, h('h1', {}, 'Not found'), h('p', { class: 'muted' }, 'We do not have that pair.'), h('a', { class: 'btn', href: '#/shop' }, 'Back to the shop'));
  document.title = `${p.title} · Kerb`;
  const names = p.category === 'care' || p.category === 'box' ? THING_NAME : ANGLE_NAME;
  let cur = 0, size;

  // ----- gallery: six angles
  const stageImg = h('img', { src: p.images[0].src, alt: `${p.title}, ${names[p.images[0].angle] ?? p.images[0].angle}`, width: 800, height: 560, decoding: 'async' });
  const lab = h('span', { class: 'tag soft lab' }, names[p.images[0].angle] ?? p.images[0].angle);
  const thumbs = h('div', { class: 'thumbs', role: 'group', 'aria-label': 'Choose a view' });
  const show = (n) => {
    cur = (n + p.images.length) % p.images.length;
    const im = p.images[cur];
    stageImg.src = im.src; stageImg.alt = `${p.title}, ${names[im.angle] ?? im.angle}`; lab.textContent = names[im.angle] ?? im.angle;
    [...thumbs.children].forEach((b, k) => b.setAttribute('aria-current', String(k === cur)));
  };
  p.images.forEach((im, n) => thumbs.append(h('button', { type: 'button', 'aria-label': `Show ${names[im.angle] ?? im.angle}`, 'aria-current': String(n === 0), onclick: () => show(n) }, h('img', { src: im.src, alt: '', loading: 'lazy' }), h('span', {}, names[im.angle] ?? im.angle))));
  const stage = h('div', { class: 'stage', tabindex: '0', role: 'group', 'aria-roledescription': 'gallery', 'aria-label': `${p.title} pictures. Use the arrow keys to turn the pair.` },
    stageImg, lab,
    h('button', { class: 'nav2 l', type: 'button', 'aria-label': 'Previous view', onclick: () => show(cur - 1) }, icon('left')),
    h('button', { class: 'nav2 r', type: 'button', 'aria-label': 'Next view', onclick: () => show(cur + 1) }, icon('right')));
  stage.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); show(cur + 1); } if (e.key === 'ArrowLeft') { e.preventDefault(); show(cur - 1); } });
  p.images.forEach((im) => { const i = new Image(); i.src = im.src; }); // warm all six so turning the pair is instant

  // ----- sizes
  const sizesEl = h('div', { class: 'sizes', role: 'group', 'aria-label': 'Size' });
  const sizeMsg = h('div', { class: 'muted', style: { fontSize: '13px', minHeight: '20px' }, 'aria-live': 'polite' });
  const oneSize = Object.keys(p.sizes).length === 1 && !/^\d/.test(Object.keys(p.sizes)[0]);
  if (oneSize) size = Object.keys(p.sizes)[0];
  if (!oneSize) {
    for (const [s, n] of Object.entries(p.sizes)) {
      const b = h('button', { class: 'sz', type: 'button', 'aria-pressed': 'false', disabled: n <= 0, 'aria-label': `${sizeLabel(s)}${n <= 0 ? ', sold out' : n <= 3 ? `, ${n} left` : ''}` }, sizeLabel(s).replace('UK ', ''), n > 0 && n <= 3 ? h('small', {}, `${n} left`) : n <= 0 ? h('small', {}, 'sold out') : null);
      b.addEventListener('click', () => { size = s; sizeMsg.textContent = ''; sizeMsg.style.color = ''; [...sizesEl.children].forEach((c) => c.setAttribute('aria-pressed', String(c === b))); });
      sizesEl.append(b);
    }
  }
  const needSize = () => { if (size) return true; sizeMsg.textContent = 'Pick a size to continue.'; sizeMsg.style.color = 'var(--red)'; sizesEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); return false; };

  // ----- terms from the policy documents
  const terms = h('ul', { class: 'terms' }, h('li', { class: 'muted' }, 'Loading the policy terms…'));
  api.policies().then((pol) => {
    const secs = new Map(pol.groups.flatMap((g) => g.docs.flatMap((d) => d.sections.map((s) => [s.id, s]))));
    const rows = termIds(p).map((tid) => secs.get(tid)).filter(Boolean);
    terms.replaceChildren(...rows.map((s) => h('li', {}, h('a', { class: 'idchip', href: `#/help/${s.id}`, title: 'Read the full policy' }, s.id), h('span', {}, h('b', {}, s.title + '. '), firstSentence(s.text)))));
  }).catch(() => terms.replaceChildren(h('li', {}, h('a', { class: 'link', href: '#/help' }, 'Read the policies'))));

  const deliveryText = p.delivery === 'now' ? '⚡ Kerb Now: next day by 8 pm in select pin codes. Check yours below. Cannot be cancelled.' : p.delivery === 'xpress' ? 'Kerb Xpress: ships within 24 hours of your order. Cannot be cancelled.' : 'Standard delivery: dispatched 7 to 12 working days after verification, then 3 to 7 days with the courier.';
  const similar = all.filter((x) => x.id !== p.id && x.category === p.category).slice(0, 5);

  const buy = h('div', { class: 'buy' },
    h('div', { class: 'tags', style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, tagsFor(p)),
    h('div', { class: 'brand', style: { marginTop: '10px' } }, p.brand),
    h('h1', {}, p.title),
    h('div', { class: 'cw' }, p.colorway),
    h('div', { class: 'pp' }, h('b', {}, inr(p.price)), p.mrp > p.price ? h('s', {}, inr(p.mrp)) : null, p.mrp > p.price ? h('em', {}, `${pctOff(p.mrp, p.price)}% off`) : null),
    h('div', { class: 'muted', style: { fontSize: '13px' } }, 'Inclusive of all taxes', p.emi && p.price >= 3000 ? ` · or ${inr(p.emi)}/month on EMI` : ''),
    oneSize ? null : h('div', { style: { marginTop: '22px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' } }, h('b', {}, 'Select size (UK)'), h('a', { class: 'link', style: { fontSize: '13px' }, href: '#/help/sizing' }, 'Size guide')),
    oneSize ? null : sizesEl, sizeMsg,
    h('div', { class: 'ctas' },
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { if (needSize()) addToBag(p, size); } }, 'Add to bag'),
      h('button', { class: 'btn', type: 'button', onclick: () => { if (needSize() && addToBag(p, size)) location.hash = '#/bag'; } }, 'Buy now')),
    h('button', { class: 'btn ghost block', type: 'button', onclick: () => openChat({ productId: p.id, prefill: p.surpriseBox ? 'Can I cancel a Surprise Box?' : p.personalized ? 'Can I return a custom pair?' : 'Does this come in UK 9, and can I exchange the size?' }) }, icon('chat', 18), 'Ask Kerb about this pair'),
    h('div', { class: 'perks' },
      h('div', {}, icon('truck', 20), h('span', {}, deliveryText)),
      h('div', {}, icon('shield', 20), h('span', {}, 'Every pair is checked five ways before it ships. See Kerb Verify.')),
      h('div', {}, icon('swap', 20), h('span', {}, p.sizeExchange ? 'Size exchange available.' : 'No size exchange on this pair.'))),
    h('div', { style: { marginBottom: '16px' } }, h('b', { style: { display: 'block', marginBottom: '8px' } }, 'Check delivery'), pinChecker()),
    h('details', { class: 'acc', open: true }, h('summary', {}, 'Terms that apply to this pair', icon('down', 18)), h('div', { class: 'in' }, terms)),
    h('details', { class: 'acc' }, h('summary', {}, 'Details', icon('down', 18)), h('div', { class: 'in' }, h('p', {}, p.description), h('p', { style: { marginTop: '8px' } }, h('b', {}, 'Material: '), p.material), h('p', { style: { marginTop: '8px' } }, h('b', {}, 'Fit: '), p.fit))));

  return h('div', { class: 'wrap' },
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Home'), icon('right', 14), h('a', { href: `#/shop?cat=${p.category}` }, CATEGORY[p.category] ?? p.category), icon('right', 14), h('span', {}, p.model)),
    h('div', { class: 'pdp' }, h('div', { class: 'gal' }, thumbs, stage), buy),
    similar.length ? h('section', { class: 'block', style: { paddingTop: '20px' } }, h('div', { class: 'sh' }, h('h2', { style: { fontSize: 'clamp(28px,4vw,44px)' } }, 'More like this')), h('div', { class: 'row' }, similar.map(productCard))) : null);
}
