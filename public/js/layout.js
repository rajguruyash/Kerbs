import { h, icon, toast, dialog, debounce, $ } from './dom.js';
import { api } from './api.js';
import { inr } from './format.js';
import { bagStore, pinStore, subscribe } from './store.js';
import { auth } from './auth.js';
import { art, openPinDialog } from './components.js';
import { matches } from './pages/shop.js';
import { openChat } from './chat.js';

const NAV = [['New', '#/shop?sort=new'], ['Lifestyle', '#/shop?cat=lifestyle'], ['Running', '#/shop?cat=running'], ['Basketball', '#/shop?cat=basketball'], ['Skate', '#/shop?cat=skate'], ['Care', '#/shop?cat=care'], ['Surprise Box', '#/shop?cat=box'], ['⚡ Now', '#/shop?delivery=now', 'now'], ['Sale', '#/shop?sort=discount', 'sale'], ['Track order', '#/orders'], ['Help', '#/help']];
const HINTS = ['Search “Halden Court”', 'Search “running shoes under 10000”', 'Search “skate”', 'Search “Surprise Box”', 'Search “custom”'];
const TICKER = ['Demo store · no real payments', 'Year-End Sale · welcome code KERB500', '⚡ Kerb Now · next day by 8 pm in select pin codes', 'Every pair checked five ways', 'Ask Kerb · answers come with their policy source'];

function couponDialog() {
  const d = dialog([
    h('button', { class: 'ibtn x', type: 'button', 'aria-label': 'Close', onclick: () => d.close() }, icon('x')),
    h('h3', {}, 'Welcome offer'),
    h('p', { class: 'muted', style: { marginBottom: '14px' } }, '₹500 off orders of ₹5,000 or more. One coupon per order. Not valid on Surprise Boxes or Final Sale pairs.'),
    h('div', { class: 'oid', style: { display: 'block', textAlign: 'center', font: '900 28px/1 ui-monospace,Menlo,monospace', background: 'var(--mint)', color: 'var(--mint-ink)', padding: '16px', borderRadius: '12px', letterSpacing: '.12em' } }, 'KERB500'),
    h('div', { style: { display: 'flex', gap: '10px', marginTop: '16px' } },
      h('button', { class: 'btn', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText('KERB500'); toast('Copied KERB500'); } catch { toast('Type KERB500 at checkout'); } d.close(); } }, 'Copy code'),
      h('a', { class: 'btn ghost', href: '#/shop', onclick: () => d.close() }, 'Shop now')),
  ], { label: 'Welcome coupon' });
}

export function mountHeader(root) {
  const pinText = h('span', {}, '');
  const deliver = h('button', { class: 'deliver', type: 'button', onclick: () => openPinDialog() }, icon('pin', 18), pinText);
  const input = h('input', { type: 'search', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'sug', 'aria-label': 'Search Kerb', autocomplete: 'off', placeholder: HINTS[0], maxlength: 60 });
  const sug = h('div', { class: 'suggest', id: 'sug', role: 'listbox', hidden: true });
  const search = h('form', { class: 'search', role: 'search', onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v) { sug.hidden = true; location.hash = `#/shop?q=${encodeURIComponent(v)}`; input.blur(); } } }, icon('search', 18), input, sug);
  const badge = h('span', { class: 'badge', hidden: true });
  const account = h('div', { class: 'acct' });
  const bagBtn = h('a', { class: 'ibtn', href: '#/bag', 'aria-label': 'Bag' }, icon('bag', 22), badge);

  // rotating placeholder
  let n = 0;
  setInterval(() => { if (document.activeElement !== input && !input.value) input.placeholder = HINTS[++n % HINTS.length]; }, 3200);

  // as-you-type suggestions from the bundled catalogue
  const draw = debounce(async () => {
    const v = input.value.trim();
    if (v.length < 2) { sug.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    let list = [];
    try { list = (await api.products()).filter((p) => matches(p, v)).slice(0, 5); } catch { /* the full search page will show the error */ }
    sug.replaceChildren(...list.map((p) => h('a', { href: `#/p/${p.id}`, role: 'option', onclick: () => { sug.hidden = true; } }, h('img', { src: art(p), alt: '', width: 64, height: 45 }), h('div', {}, h('b', {}, p.title), h('small', {}, inr(p.price))))),
      h('a', { class: 'all', href: `#/shop?q=${encodeURIComponent(v)}`, onclick: () => { sug.hidden = true; } }, list.length ? 'See all results' : 'No quick matches. Search anyway'));
    sug.hidden = false; input.setAttribute('aria-expanded', 'true');
  }, 140);
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { sug.hidden = true; input.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('click', (e) => { if (!search.contains(e.target)) sug.hidden = true; });

  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' }, h('div', { class: 'wrap' }, NAV.map(([label, href, cls]) => h('a', { href, class: cls || '' }, label))));
  root.replaceChildren(
    h('div', { class: 'wrap bar' },
      h('a', { class: 'logo', href: '#/', 'aria-label': 'Kerb home' }, h('span', {}, 'Kerb'), h('span', {}, 'Sneakers')),
      h('div', { class: 'mid' }, deliver, search),
      h('div', { class: 'acts' },
        h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Ask the support assistant', onclick: () => openChat({}) }, icon('chat', 22)),
        account,
        bagBtn,
        h('button', { class: 'btn small cta-coupon', type: 'button', onclick: couponDialog }, icon('tag', 16), 'Get ₹500 off'))),
    nav);

  const sync = () => {
    const pin = pinStore.get();
    pinText.replaceChildren(pin ? h('span', {}, 'Delivering to ', h('b', {}, pin)) : h('b', {}, 'Add pin code'));
    const c = bagStore.count(); badge.textContent = String(c); badge.hidden = !c;
  };
  subscribe(sync); sync();
  // A small number on the Tickets link: replies waiting for a customer, or tickets waiting for a staff member.
  let pending = 0;
  const deskLink = (u) => h('a', { class: 'acct-tk', href: u.staff ? '#/desk' : '#/tickets', title: u.staff ? 'Support desk' : 'Your tickets' }, icon(u.staff ? 'shield' : 'chat', 18), h('span', {}, u.staff ? 'Support desk' : 'Tickets'), pending ? h('i', { class: 'tkn', 'aria-label': `${pending} waiting` }, pending) : null);
  const drawAccount = (u) => {
    if (!u) { pending = 0; account.replaceChildren(h('a', { class: 'btn ghost small signin', href: '#/login' }, icon('user', 16), 'Sign in')); return; }
    account.replaceChildren(deskLink(u), h('a', { class: 'acct-name', href: '#/orders', title: u.email }, icon('user', 18), h('span', {}, u.name.split(' ')[0])),
      h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Sign out', title: 'Sign out', onclick: async () => { await auth.signOut(); toast('Signed out'); location.hash = '#/'; } }, icon('out', 18)));
  };
  const refreshPending = async () => {
    const u = auth.user(); if (!u || document.hidden) return;
    try {
      const n = u.staff ? (await api.staffTickets('open')).counts.open : (await api.tickets()).unread;
      if (n !== pending) { pending = n; drawAccount(auth.user()); }
    } catch { /* the badge is a nicety: leave it as it was */ }
  };
  auth.subscribe((u) => { pending = 0; drawAccount(u); refreshPending(); });
  addEventListener('hashchange', refreshPending);
  setInterval(refreshPending, 60000);
  auth.ready().then(refreshPending);
  drawAccount(auth.user());

  // the black strip under the header scrolls away with the page
  const items = [...TICKER, ...TICKER].map((t, i) => h('span', {}, t, h('i', {}, ' ✦')));
  $('#view').before(h('div', { class: 'ticker', 'aria-hidden': 'true' }, h('div', {}, items)));
}

export function markActive() {
  const cur = location.hash || '#/';
  document.querySelectorAll('.nav a').forEach((a) => { if (a.getAttribute('href') === cur) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}

export function mountFooter(root) {
  const col = (title, links) => h('div', {}, h('h4', {}, title), links.map(([t, href]) => h('a', { href }, t)));
  root.replaceChildren(h('div', { class: 'wrap' },
    h('div', { class: 'fg' },
      h('div', {}, h('div', { class: 'logo' }, h('span', {}, 'Kerb'), h('span', {}, 'Sneakers')), h('p', { class: 'note' }, 'A demo sneaker store with a support assistant that answers from written policies and shows its sources. No real payments are taken, and every brand, order and person here is made up.')),
      col('Shop', [['New arrivals', '#/shop?sort=new'], ['Running', '#/shop?cat=running'], ['Basketball', '#/shop?cat=basketball'], ['Skate', '#/shop?cat=skate'], ['Kerb Now', '#/shop?delivery=now'], ['Surprise Box', '#/shop?cat=box']]),
      col('Help', [['Track an order', '#/orders'], ['Shipping and delivery', '#/help/shipping'], ['Returns and exchanges', '#/help/returns'], ['Refunds', '#/help/refunds'], ['Cancellations', '#/help/cancellations'], ['Damaged on arrival', '#/help/damage']]),
      col('Trust', [['Authenticity', '#/help/authenticity'], ['Payments and EMI', '#/help/payments'], ['Kerb Custom', '#/help/custom'], ['Terms of use', '#/help/terms'], ['All policies', '#/help'], ['help@kerb.example', 'mailto:help@kerb.example']])),
    h('div', { class: 'fine' }, '© 2026 Kerb (demo). Not affiliated with any real retailer or brand.')));
}
