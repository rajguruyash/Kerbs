import { h, icon, toast, dialog } from './dom.js';
import { inr, pctOff, sizeLabel } from './format.js';
import { api } from './api.js';
import { bagStore, pinStore } from './store.js';

export const art = (p, angle = 'lateral') => p.images.find((i) => i.angle === angle)?.src ?? p.images[0].src;

export function tagsFor(p) {
  const out = [];
  const off = pctOff(p.mrp, p.price);
  if (off >= 1) out.push(h('span', { class: 'tag sale' }, `-${off}%`));
  if (p.delivery === 'now') out.push(h('span', { class: 'tag now' }, '⚡ Now'));
  else if (p.delivery === 'xpress') out.push(h('span', { class: 'tag soft' }, 'Xpress'));
  if (p.personalized) out.push(h('span', { class: 'tag' }, 'Custom'));
  else if (p.finalSale) out.push(h('span', { class: 'tag' }, 'Final sale'));
  else if (p.surpriseBox) out.push(h('span', { class: 'tag' }, 'Surprise'));
  return out.slice(0, 3);
}

export function priceLine(p) {
  return h('div', { class: 'price' }, h('b', {}, inr(p.price)), p.mrp > p.price ? h('s', {}, inr(p.mrp)) : null, p.mrp > p.price ? h('em', {}, `${pctOff(p.mrp, p.price)}% off`) : null);
}

const hasSizes = (p) => Object.keys(p.sizes).length > 1 || !/^one size$/i.test(Object.keys(p.sizes)[0] ?? '');
const inStock = (p) => Object.entries(p.sizes).filter(([, n]) => n > 0).map(([s]) => s);

/** A product tile. Move the mouse across the picture to turn the pair through all six angles. */
export function productCard(p) {
  const imgs = p.images;
  const img = h('img', { src: imgs[0].src, alt: `${p.title}, ${imgs[0].angle}`, loading: 'lazy', width: 800, height: 560, decoding: 'async' });
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, imgs.map((_, n) => h('i', { class: n === 0 ? 'on' : '' })));
  let cur = 0, warmed = false;
  const show = (n) => {
    if (n === cur) return;
    cur = n; img.src = imgs[n].src; img.alt = `${p.title}, ${imgs[n].angle}`;
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k === n));
  };
  const media = h('a', { class: 'media', href: `#/p/${p.id}`, 'aria-label': p.title }, img, h('div', { class: 'tags' }, tagsFor(p)), dots);
  media.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (!warmed) { warmed = true; imgs.forEach((i) => { new Image().src = i.src; }); }
    const r = media.getBoundingClientRect();
    show(Math.min(imgs.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * imgs.length))));
  });
  media.addEventListener('pointerleave', () => show(0));
  const add = h('button', { class: 'add', type: 'button', 'aria-label': `Quick add ${p.title}`, onclick: () => quickAdd(p) }, icon('plus', 20, 2.4));
  return h('article', { class: 'card' },
    h('div', { style: { position: 'relative' } }, media, add),
    h('a', { class: 'meta', href: `#/p/${p.id}` },
      h('span', { class: 'brand' }, p.brand),
      h('span', { class: 'title' }, p.title),
      priceLine(p),
      p.emi && p.price >= 3000 ? h('span', { class: 'emi' }, `${inr(p.emi)}/month`) : null));
}

/** Size picker in a small dialog. One-size items go straight to the bag. */
export function quickAdd(p) {
  if (!hasSizes(p)) { return addToBag(p, Object.keys(p.sizes)[0]); }
  let chosen;
  const sizes = h('div', { class: 'sizes' });
  const addBtn = h('button', { class: 'btn block', type: 'button', disabled: true }, 'Add to bag');
  for (const [s, n] of Object.entries(p.sizes)) {
    const b = h('button', { class: 'sz', type: 'button', 'aria-pressed': 'false', disabled: n <= 0 }, sizeLabel(s), n > 0 && n <= 3 ? h('small', {}, `${n} left`) : null);
    b.addEventListener('click', () => { chosen = s; [...sizes.children].forEach((c) => c.setAttribute('aria-pressed', String(c === b))); addBtn.disabled = false; });
    sizes.append(b);
  }
  const d = dialog([
    h('button', { class: 'ibtn x', type: 'button', 'aria-label': 'Close', onclick: () => d.close() }, icon('x')),
    h('h3', {}, 'Pick a size'), h('div', { class: 'muted' }, p.title),
    h('div', { class: 'sheet-sizes' }, sizes),
    addBtn,
    h('p', { class: 'muted', style: { marginTop: '12px', fontSize: '13px' } }, h('a', { class: 'link', href: `#/p/${p.id}`, onclick: () => d.close() }, 'See all six angles and details')),
  ], { label: `Choose a size for ${p.title}` });
  addBtn.addEventListener('click', () => { if (addToBag(p, chosen)) d.close(); });
}

export function addToBag(p, size) {
  if (!size) { toast('Pick a size first.'); return false; }
  if (!bagStore.add(p.id, size, 1)) { toast('Your bag is full (6 different pairs at most).'); return false; }
  toast(`Added: ${p.title}${/^\d/.test(size) ? `, UK ${size}` : ''}`);
  return true;
}

// ----- brand badges (initials on the brand's own colour; these are made-up brands, so no logos exist)
const sat = (hex) => { const n = parseInt(hex.slice(1), 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255; return Math.max(r, g, b) - Math.min(r, g, b); };
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
export function brandInfo(products) {
  const m = new Map();
  for (const p of products) {
    if (m.has(p.brand)) { m.get(p.brand).count++; continue; }
    const bg = [...p.swatch].sort((a, b) => sat(b) - sat(a))[0];
    m.set(p.brand, { name: p.brand, bg, fg: lum(bg) > 0.55 ? '#111' : '#fff', initials: p.brand.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase(), count: 1 });
  }
  return [...m.values()];
}
export function brandCircle(b, { pressed, onClick, href } = {}) {
  const inner = [h('i', { style: { background: b.bg, color: b.fg } }, b.initials), h('span', {}, b.name)];
  return href ? h('a', { class: 'bc', href }, inner) : h('button', { class: 'bc', type: 'button', 'aria-pressed': String(!!pressed), onclick: onClick }, inner);
}

// ----- the delivery pin code dialog
export function openPinDialog(onSaved) {
  const input = h('input', { id: 'pin-in', inputmode: 'numeric', maxlength: 6, autocomplete: 'postal-code', value: pinStore.get(), placeholder: '6-digit pin code', 'aria-label': 'Pin code', autofocus: true });
  const out = h('div', { class: 'pinres', hidden: true, 'aria-live': 'polite' });
  const save = h('button', { class: 'btn', type: 'button', hidden: true }, 'Use this pin code');
  let last;
  const check = async () => {
    const v = input.value.trim();
    out.hidden = false; out.textContent = 'Checking…'; save.hidden = true;
    try {
      const r = await api.pincode(v);
      out.textContent = r.summary; last = r.valid ? r.pincode : undefined; save.hidden = !r.valid;
    } catch (e) { out.textContent = e.message; }
  };
  const d = dialog([
    h('button', { class: 'ibtn x', type: 'button', 'aria-label': 'Close', onclick: () => d.close() }, icon('x')),
    h('h3', {}, 'Where should we deliver?'),
    h('p', { class: 'muted', style: { marginBottom: '14px' } }, 'Delivery speed and cash on delivery depend on your pin code.'),
    h('div', { class: 'pinbox', style: { background: 'var(--tile)', boxShadow: 'none' } }, input, h('button', { class: 'btn small', type: 'button', onclick: check }, 'Check')),
    out, h('div', { style: { marginTop: '14px', display: 'flex', gap: '10px' } }, save, pinStore.get() ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { pinStore.set(''); d.close(); onSaved?.(); } }, 'Clear') : null),
  ], { label: 'Delivery pin code' });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
  save.addEventListener('click', () => { if (last) { pinStore.set(last); toast(`Delivering to ${last}`); d.close(); onSaved?.(); } });
}

export const skeleton = (n = 8) => h('div', { class: 'wrap page' }, h('div', { class: 'grid' }, Array.from({ length: n }, () => h('div', { class: 'card' }, h('div', { class: 'media', style: { opacity: '.6' } }), h('div', { class: 'meta' }, h('span', { class: 'brand' }, ' '), h('span', { class: 'title' }, ' '))))));

/** Inline pin-code check used on the product page and the Kerb Now listing. */
export function pinChecker({ label = 'Delivery', onResult } = {}) {
  const input = h('input', { inputmode: 'numeric', maxlength: 6, placeholder: 'Enter pin code', 'aria-label': 'Pin code', value: pinStore.get() });
  const out = h('div', { class: 'pinres', hidden: true, 'aria-live': 'polite' });
  const run = async () => {
    const v = input.value.trim(); if (!v) return;
    out.hidden = false; out.textContent = 'Checking…';
    try {
      const r = await api.pincode(v);
      out.textContent = r.summary;
      if (r.valid) pinStore.set(r.pincode);
      onResult?.(r);
    } catch (e) { out.textContent = e.message; }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  const el = h('div', { class: 'pinchk' }, h('div', { class: 'pinbox', style: { background: 'var(--tile)', boxShadow: 'none' } }, icon('pin', 18), input, h('button', { class: 'btn small', type: 'button', onclick: run }, 'Check')), out);
  if (input.value) run();
  void label;
  return el;
}
