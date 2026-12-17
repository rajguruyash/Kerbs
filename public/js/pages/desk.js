import { h, icon, toast } from '../dom.js';
import { api } from '../api.js';
import { auth } from '../auth.js';
import { fmtDateTime, inr } from '../format.js';
import { badge, thread } from './tickets.js';

const TABS = [['open', 'Needs a reply'], ['answered', 'Waiting on customer'], ['resolved', 'Resolved'], ['', 'All']];

/** The support desk. Only an account made with `npm run add-agent` gets in; everyone else is turned away here and again by the API. */
export async function deskPage(params, query) {
  await auth.ready();
  document.title = 'Support desk · Kerb';
  const user = auth.user();
  const next = encodeURIComponent(params.id ? `/desk/${params.id}` : '/desk');
  if (!user) return h('div', { class: 'wrap page' }, h('div', { class: 'authbox' }, h('h1', {}, 'Support desk'), h('p', { class: 'muted', style: { marginBottom: '16px' } }, 'For Kerb support staff. Sign in with your staff account.'), h('a', { class: 'btn block', href: `#/login?next=${next}` }, 'Sign in')));
  if (!user.staff) return h('div', { class: 'wrap page empty-state' }, h('h1', {}, 'Staff only'), h('p', { class: 'muted', style: { marginBottom: '16px' } }, 'This area is for Kerb support staff. Your account is a customer account.'), h('a', { class: 'btn', href: '#/tickets' }, 'Your tickets'));

  const status = TABS.some(([k]) => k === (query.status ?? 'open')) ? (query.status ?? 'open') : 'open';
  const selected = params.id;
  const tabs = h('div', { class: 'dtabs', role: 'tablist' });
  const list = h('div', { class: 'dlist', 'aria-label': 'Tickets' });
  const pane = h('div', { class: 'dpane' }, h('p', { class: 'muted' }, 'Choose a ticket from the list.'));
  const root = h('div', { class: `wrap page desk${selected ? ' has-sel' : ''}` },
    h('div', { class: 'tk-head' }, h('h1', {}, 'Support desk'), h('button', { class: 'ibtn', type: 'button', title: 'Refresh', 'aria-label': 'Refresh', onclick: () => loadList(true) }, icon('refresh', 18))),
    h('div', { class: 'dgrid' }, h('div', { class: 'dleft' }, tabs, list), pane));

  const go = (st) => { location.hash = `#/desk${selected ? `/${selected}` : ''}?status=${st}`; };
  async function loadList(manual) {
    try {
      const r = await api.staffTickets(status);
      tabs.replaceChildren(...TABS.map(([k, label]) => h('button', { class: `dtab${k === status ? ' on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(k === status), onclick: () => go(k) }, label, k ? h('i', {}, r.counts[k]) : h('i', {}, r.counts.open + r.counts.answered + r.counts.resolved))));
      list.replaceChildren(...(r.tickets.length ? r.tickets.map((t) => h('a', { class: `drow${t.id === selected ? ' on' : ''}`, href: `#/desk/${t.id}?status=${status}` },
        h('div', { class: 'trow-h' }, h('span', { class: 'idchip' }, t.id), badge(t.status, true), h('time', {}, fmtDateTime(t.updatedAt))),
        h('b', {}, t.customer ?? 'Customer', t.source === 'form' ? '' : ' · from the assistant'),
        h('small', { class: 'muted' }, t.subject), t.last ? h('small', { class: 'muted' }, `${t.last.from === 'staff' ? 'You' : 'Customer'}: ${t.last.text}`) : null)) : [h('p', { class: 'muted', style: { padding: '12px' } }, 'Nothing here.')]));
      if (manual) toast('Refreshed');
    } catch (e) { list.replaceChildren(h('p', { class: 'notice bad' }, e.message)); }
  }
  await loadList(false);
  if (selected) await openTicket(selected);

  async function openTicket(id) {
    let d;
    try { d = await api.staffTicket(id); } catch (e) { pane.replaceChildren(h('p', { class: 'notice bad' }, e.status === 404 ? 'No such ticket.' : e.message)); return; }
    let t = d.ticket;
    const top = h('div'); const msgs = h('div'); const text = h('textarea', { rows: 4, maxlength: 2000, placeholder: 'Write your reply to the customer', 'aria-label': 'Your reply', style: { height: 'auto', padding: '12px 14px' } });
    const err = h('div', { class: 'err', role: 'alert' });
    const draw = (x) => {
      t = x;
      top.replaceChildren(
        h('button', { class: 'btn ghost small dback', type: 'button', onclick: () => { location.hash = `#/desk?status=${status}`; } }, icon('left', 16), 'All tickets'),
        h('div', { class: 'trow-h' }, h('span', { class: 'idchip' }, t.id), badge(t.status, true), t.source === 'form' ? h('span', { class: 'muted' }, 'raised on the Tickets page') : h('span', { class: 'muted' }, 'handed over by the assistant')),
        h('h2', {}, t.subject),
        h('p', { class: 'muted' }, `${t.customer ?? 'Customer'}${t.email ? ` · ${t.email}` : ''}${t.signedIn ? '' : ' · not signed in, so they cannot read replies on the site'}`));
      msgs.replaceChildren(thread(t.messages, { forStaff: true }));
      const th = msgs.querySelector('.tthread'); th.scrollTop = th.scrollHeight;
    };
    draw(t);
    const send = async (resolve) => {
      err.textContent = '';
      if (!text.value.trim()) { err.textContent = 'Write a reply first.'; return; }
      sendBtn.disabled = doneBtn.disabled = true;
      try { draw(await api.staffReply(t.id, text.value, resolve)); text.value = ''; toast(resolve ? 'Sent and resolved' : 'Reply sent'); loadList(false); }
      catch (e) { err.textContent = e.message; } finally { sendBtn.disabled = doneBtn.disabled = false; }
    };
    const sendBtn = h('button', { class: 'btn', type: 'button', onclick: () => send(false) }, icon('send', 16), 'Send reply');
    const doneBtn = h('button', { class: 'btn ghost', type: 'button', onclick: () => send(true) }, icon('check', 16), 'Send and resolve');
    const flip = h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
      try { draw(await api.staffStatus(t.id, t.status === 'resolved' ? 'open' : 'resolved')); loadList(false); } catch (e) { err.textContent = e.message; }
    } }, t.status === 'resolved' ? 'Reopen' : 'Mark resolved');
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(false); } });
    pane.replaceChildren(top, orderCard(d.order), gathered(t), h('h3', { class: 'dh' }, 'Conversation'), msgs, h('div', { class: 'dreply' }, text, err, h('div', { class: 'dact' }, sendBtn, doneBtn, flip)));
  }

  // The queue refreshes by itself so a new ticket appears without anyone reloading. It stops when this page is gone.
  const timer = setInterval(() => { if (!root.isConnected) { clearInterval(timer); return; } if (!document.hidden) loadList(false); }, 20000);
  return root;
}

function orderCard(o) {
  if (!o) return h('div', { class: 'dcard muted' }, 'No order attached to this ticket.');
  return h('div', { class: 'dcard' }, h('b', {}, `Order ${o.id}`, ' · ', o.status), h('div', {}, o.items.map((i) => `${i.title} (UK ${i.size}, ${inr(i.price)})`).join(', ')),
    h('small', { class: 'muted' }, `${inr(o.total)} · ${o.paymentMethod} · pin ${o.pincode} · placed ${fmtDateTime(o.placedAt)}${o.refund ? ` · refund ${o.refund.status} ${inr(o.refund.amount)}` : ''}`),
    o.events?.length ? h('ul', { class: 'devents' }, o.events.map((e) => h('li', {}, `${fmtDateTime(e.at)} · ${e.label}`))) : null);
}

function gathered(t) {
  if (!t.summary?.length) return null;
  return h('details', { class: 'dcard' }, h('summary', {}, 'What the assistant gathered'), h('p', { class: 'muted', style: { margin: '6px 0' } }, t.reason), h('pre', { class: 'dsum' }, t.summary.join('\n')));
}
