import { h, icon, toast } from '../dom.js';
import { api } from '../api.js';
import { auth } from '../auth.js';
import { fmtDateTime } from '../format.js';

export const STATUS = { open: ['With our team', 'open'], answered: ['New reply', 'answered'], resolved: ['Resolved', 'resolved'] };
const STAFF_STATUS = { open: 'Needs a reply', answered: 'Waiting on customer', resolved: 'Resolved' };
/** The same ticket reads differently to each side: "New reply" for the customer is "Waiting on customer" for the team. */
export const badge = (status, forStaff = false) => { const [t, k] = STATUS[status] ?? STATUS.open; return h('span', { class: `tstatus ${k}` }, forStaff ? STAFF_STATUS[status] ?? t : t); };

const signedOut = (next) => h('div', { class: 'wrap page' }, h('h1', {}, 'Your tickets'),
  h('div', { class: 'notice' }, 'Sign in to raise a ticket or to read the replies from our team. ', h('a', { class: 'link', href: `#/login?next=${next}` }, 'Sign in'), ' or ', h('a', { class: 'link', href: `#/login?mode=signup&next=${next}` }, 'create an account'), '.'));

/** Plain text with only **bold** turned into emphasis (the assistant writes that). Everything else stays literal text. */
const rich = (text) => String(text).split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? h('strong', {}, part) : part));

/** One message in a thread. The customer's are on the right, the team's and the assistant's on the left, each labelled. */
export function bubble(m, { forStaff } = {}) {
  const who = m.from === 'customer' ? (forStaff ? `Customer${m.name ? ` · ${m.name}` : ''}` : 'You') : m.from === 'staff' ? `Kerb support${m.name ? ` · ${m.name}` : ''}` : 'Kerb assistant';
  return h('div', { class: `tmsg ${m.from}` }, h('div', { class: 'tw' }, who, h('time', {}, fmtDateTime(m.at))), h('div', { class: 'tb' }, rich(m.text)));
}

/** Messages as plain text in paragraphs. Never innerHTML: a customer's words must not become markup on a staff member's screen. */
export function thread(messages, opts) { return h('div', { class: 'tthread', 'aria-live': 'polite' }, messages.map((m) => bubble(m, opts))); }

export async function ticketsPage(params, query) {
  await auth.ready();
  const user = auth.user();
  document.title = 'Your tickets · Kerb';
  if (!user) return signedOut(encodeURIComponent(params.id ? `/tickets/${params.id}` : '/tickets'));
  return params.id ? threadPage(params.id) : listPage(query.new === '1');
}

// ------------------------------------------------------------------------------------------------ list + new ticket
async function listPage(startNew) {
  const [{ tickets, topics }, orders] = await Promise.all([api.tickets(), api.myOrders().catch(() => [])]);
  const form = newForm(topics, orders);
  form.hidden = !startNew;
  const toggle = h('button', { class: 'btn small', type: 'button', onclick: () => { form.hidden = !form.hidden; toggle.replaceChildren(icon(form.hidden ? 'plus' : 'x', 16), form.hidden ? 'Raise a ticket' : 'Cancel'); if (!form.hidden) form.querySelector('select,textarea')?.focus(); } }, icon(startNew ? 'x' : 'plus', 16), startNew ? 'Cancel' : 'Raise a ticket');
  const rows = tickets.length
    ? tickets.map((t) => h('a', { class: `trow ${t.status}`, href: `#/tickets/${t.id}` },
      h('div', { class: 'trow-h' }, h('span', { class: 'idchip' }, t.id), badge(t.status), h('time', {}, fmtDateTime(t.updatedAt))),
      h('b', {}, t.subject),
      h('small', { class: 'muted' }, t.orderId ? `Order ${t.orderId}` : 'No order', t.last ? ` · ${t.last.from === 'staff' ? 'Kerb support' : 'You'}: ${t.last.text}` : '')))
    : [h('p', { class: 'muted' }, 'You have no tickets yet. Chat with the assistant first, or raise one here and a person will reply.')];
  return h('div', { class: 'wrap page tk' },
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Home'), icon('right', 14), h('span', {}, 'Tickets')),
    h('div', { class: 'tk-head' }, h('h1', {}, 'Your tickets'), toggle),
    h('p', { class: 'muted', style: { marginBottom: '16px' } }, 'Raise a ticket and a person writes back here. If the assistant hands a chat over to our team, it shows up here too.'),
    form,
    h('div', { class: 'tlist' }, rows));
}

function newForm(topics, orders) {
  const topic = h('select', { id: 't-topic', required: true }, topics.map((t) => h('option', { value: t }, t)));
  const order = h('select', { id: 't-order' }, h('option', { value: '' }, 'Not about a particular order'), orders.map((o) => h('option', { value: o.id }, `${o.id} · ${o.items.map((i) => i.title).join(', ')}`)));
  const msg = h('textarea', { id: 't-msg', rows: 5, maxlength: 2000, required: true, placeholder: 'Tell us what happened. The more detail you give, the fewer questions we have to ask.', style: { height: 'auto', padding: '12px 14px' } });
  const err = h('div', { class: 'err', role: 'alert' });
  const btn = h('button', { class: 'btn', type: 'submit' }, icon('send', 16), 'Send to our team');
  return h('form', { class: 'tnew', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; btn.disabled = true;
    try {
      const t = await api.newTicket({ topic: topic.value, message: msg.value, ...(order.value ? { orderId: order.value } : {}) });
      toast(`Ticket ${t.id} raised`);
      location.hash = `#/tickets/${t.id}`;
    } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  } },
    h('h2', {}, 'New ticket'),
    h('div', { class: 'field' }, h('label', { for: 't-topic' }, 'What is it about?'), topic),
    h('div', { class: 'field' }, h('label', { for: 't-order' }, 'Which order?'), order),
    h('div', { class: 'field' }, h('label', { for: 't-msg' }, 'Your message'), msg),
    err, btn);
}

// ------------------------------------------------------------------------------------------------ one ticket
async function threadPage(id) {
  let t;
  try { t = await api.ticket(id); } catch (e) {
    if (e.status === 404) return h('div', { class: 'wrap page empty-state' }, h('h1', {}, 'No such ticket'), h('p', { class: 'muted', style: { marginBottom: '16px' } }, 'It is not on your account.'), h('a', { class: 'btn', href: '#/tickets' }, 'Your tickets'));
    throw e;
  }
  const head = h('div', { class: 'tk-top' });
  const box = h('div');
  const draw = (x) => {
    t = x;
    head.replaceChildren(h('div', { class: 'trow-h' }, h('span', { class: 'idchip' }, t.id), badge(t.status)), h('h1', {}, t.subject),
      h('p', { class: 'muted' }, [t.orderId ? `Order ${t.orderId} · ` : '', `Opened ${fmtDateTime(t.createdAt)}`, t.status === 'answered' && t.lastStaff ? ` · ${t.lastStaff} replied` : ''].join('')));
    const stick = box.querySelector('.tthread');
    const atEnd = !stick || stick.scrollTop + stick.clientHeight >= stick.scrollHeight - 40;
    box.replaceChildren(thread(t.messages));
    const th = box.querySelector('.tthread'); if (atEnd) th.scrollTop = th.scrollHeight;
  };
  draw(t);
  const text = h('textarea', { id: 'tr-text', rows: 3, maxlength: 2000, placeholder: t.status === 'resolved' ? 'Write here to reopen this ticket' : 'Write a reply', 'aria-label': 'Your reply', style: { height: 'auto', padding: '12px 14px' } });
  const err = h('div', { class: 'err', role: 'alert' });
  const btn = h('button', { class: 'btn', type: 'submit' }, icon('send', 16), 'Send reply');
  const form = h('form', { class: 'treply', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!text.value.trim()) return;
    btn.disabled = true;
    try { draw(await api.replyTicket(t.id, text.value)); text.value = ''; } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  } }, text, err, btn);
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
  const root = h('div', { class: 'wrap page tk tk-one' },
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Home'), icon('right', 14), h('a', { href: '#/tickets' }, 'Tickets'), icon('right', 14), h('span', {}, t.id)),
    head, box, form,
    h('p', { class: 'muted', style: { fontSize: '12.5px', marginTop: '10px' } }, 'A person from our team replies here, usually within one business day. This page refreshes by itself.'));
  // Look for a reply every 15 seconds while this page is on screen. It stops itself once the page is gone.
  const timer = setInterval(async () => {
    if (!root.isConnected) { clearInterval(timer); return; }
    if (document.hidden) return;
    try { const x = await api.ticket(t.id); if (x.messages.length !== t.messages.length || x.status !== t.status) draw(x); } catch { /* try again next time */ }
  }, 15000);
  return root;
}
