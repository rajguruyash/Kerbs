import { h, icon, toast } from '../dom.js';
import { api } from '../api.js';
import { inr, fmtDateTime, sizeLabel } from '../format.js';
import { openChat } from '../chat.js';
import { auth } from '../auth.js';
import { art } from '../components.js';

const quoted = (note) => [...note.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

export async function ordersPage(_p, query) {
  document.title = 'Your orders · Kerb';
  const [products] = await Promise.all([api.products(), auth.ready()]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const user = auth.user();
  const result = h('div', { 'aria-live': 'polite' });
  const id = h('input', { id: 'o-id', name: 'id', placeholder: 'KRB-10001', autocomplete: 'off', required: true, value: (query.id || '').toUpperCase(), maxlength: 12 });
  const proof = h('input', { id: 'o-proof', name: 'proof', placeholder: 'Email on the order, or last 4 digits of the phone', autocomplete: 'off', required: true, maxlength: 120 });
  const err = h('div', { class: 'err', role: 'alert', style: { color: 'var(--red)', fontSize: '13.5px', minHeight: '20px' } });
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Track order');

  const show = (r) => {
    const o = r.order, t = r.tracking;
    result.replaceChildren(h('div', { class: 'trk' },
      h('span', { class: 'status' }, o.status), h('h2', { style: { fontSize: '20px', margin: '10px 0 4px', fontWeight: '800' } }, t.headline),
      h('ul', { style: { margin: '8px 0 12px', paddingLeft: '18px', color: '#34343a' } }, t.lines.map((l) => h('li', {}, l))),
      h('div', { style: { borderTop: '1px solid var(--line)', paddingTop: '12px' } }, o.items.map((i) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '3px 0' } }, h('span', {}, i.title, i.size && /^\d/.test(i.size) ? ` · ${sizeLabel(i.size)}` : ''), h('b', {}, inr(i.price)))), h('div', { style: { display: 'flex', justifyContent: 'space-between', paddingTop: '8px', fontWeight: '900' } }, h('span', {}, 'Total'), h('span', {}, inr(o.total)))),
      h('ol', { class: 'tl' }, o.events.map((e) => h('li', {}, e.label, h('small', {}, fmtDateTime(e.at))))),
      h('button', { class: 'btn ghost small', type: 'button', style: { marginTop: '8px' }, onclick: () => openChat({ prefill: `I need help with order ${o.id}. My details are ${proof.value.trim()}. ` }) }, icon('chat', 16), 'Get help with this order')));
  };
  const lookup = async (e) => {
    e?.preventDefault(); err.textContent = '';
    const v = proof.value.trim();
    const body = { id: id.value.trim().toUpperCase(), ...(v.includes('@') ? { email: v } : { last4: v.replace(/\D/g, '').slice(-4) }) };
    btn.disabled = true; btn.textContent = 'Looking…';
    try { show(await api.lookup(body)); } catch (x) { result.replaceChildren(); err.textContent = x.message; }
    finally { btn.disabled = false; btn.textContent = 'Track order'; }
  };

  // demo orders
  const demoHost = h('div', {}, h('p', { class: 'muted' }, 'Loading the demo orders…'));
  const loadDemo = async () => {
    try {
      const d = await api.demoOrders();
      demoHost.replaceChildren(
        h('p', { class: 'muted', style: { marginBottom: '10px', fontSize: '13.5px' } }, 'These nineteen orders are fictional and sit in different situations, so you can try the assistant on real cases. Their dates move forward with the clock, so a few are time-sensitive. If a window has closed, press “Reset demo orders”.'),
        h('div', { class: 'demowrap' }, h('table', { class: 'demo' },
          h('thead', {}, h('tr', {}, ['Order', 'Use these details', 'Situation', ''].map((t) => h('th', {}, t)))),
          h('tbody', {}, d.orders.map((o) => {
            const phrases = quoted(o.note);
            return h('tr', {},
              h('td', {}, h('code', {}, o.id)),
              h('td', {}, h('div', {}, o.email), h('div', { class: 'muted' }, `or phone ending ${o.phoneLast4}`)),
              h('td', {}, o.note.replace(/\s*Try:.*$/, '').replace(/Click "Reset demo orders" first[^.]*\.\s*/, '')),
              h('td', {}, h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                h('button', { class: 'btn ghost small', type: 'button', onclick: () => { id.value = o.id; proof.value = o.email; lookup(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, 'Look up'),
                phrases[0] ? h('button', { class: 'btn small', type: 'button', onclick: () => openChat({ prefill: `${phrases[0]}. Order ${o.id}, ${o.email}` }) }, 'Try in chat') : null)));
          })))),
        h('div', { style: { marginTop: '14px' } }, h('button', { class: 'btn ghost small', type: 'button', onclick: async (e) => { e.target.disabled = true; try { await api.resetDemo(); toast('Demo orders reset.'); await loadDemo(); } catch (x) { toast(x.message); } } }, icon('refresh', 16), 'Reset demo orders')));
    } catch (e) { demoHost.replaceChildren(h('p', { class: 'notice bad' }, e.message)); }
  };
  loadDemo();

  const mine = h('section', { class: 'mine' });
  if (user) {
    mine.append(h('h2', {}, `Your orders, ${user.name.split(' ')[0]}`), h('p', { class: 'muted' }, 'Loading…'));
    api.myOrders().then((orders) => {
      mine.replaceChildren(h('h2', {}, `Your orders, ${user.name.split(' ')[0]}`),
        ...(orders.length ? orders.map((o) => {
          const p = byId.get(o.items[0]?.productId);
          return h('div', { class: 'myo' },
            p ? h('img', { src: art(p), alt: '', width: 800, height: 560 }) : null,
            h('div', { class: 'grow' }, h('b', {}, o.id, ' · ', o.status), h('div', {}, o.items.map((i) => i.title).join(', ')), h('small', {}, `${inr(o.total)} · ${o.tracking.headline}`)),
            h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
              h('button', { class: 'btn ghost small', type: 'button', onclick: () => show({ order: o, tracking: o.tracking }) }, 'Timeline'),
              h('button', { class: 'btn small', type: 'button', onclick: () => openChat({ prefill: `I need help with order ${o.id}. ` }) }, icon('chat', 16), 'Get help')));
        }) : [h('p', { class: 'muted' }, 'No orders yet. When you place one it shows up here already delivered, because this is a demo store.')]));
    }).catch((e) => mine.replaceChildren(h('p', { class: 'notice bad' }, e.message)));
  } else {
    mine.append(h('div', { class: 'notice' }, 'Sign in to see your orders. ', h('a', { class: 'link', href: '#/login?next=/orders' }, 'Sign in'), ' or ', h('a', { class: 'link', href: '#/login?mode=signup&next=/orders' }, 'create an account'), '.'));
  }

  const form = h('form', { onsubmit: lookup, novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'o-id' }, 'Order ID'), id),
    h('div', { class: 'field' }, h('label', { for: 'o-proof' }, 'Email or last 4 digits of phone'), proof),
    err, btn);
  return h('div', { class: 'wrap page' },
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Home'), icon('right', 14), h('span', {}, 'Track an order')),
    h('h1', {}, 'Your orders'),
    mine,
    h('div', { class: 'ord' }, h('div', {}, h('h2', { style: { fontSize: '22px', fontWeight: '900', marginBottom: '8px' } }, 'Look up an order'), form, h('div', { style: { marginTop: '18px' } }, result)), h('div', {}, h('h2', { style: { fontSize: '22px', fontWeight: '900', marginBottom: '8px' } }, 'Try the demo orders'), demoHost)));
}
