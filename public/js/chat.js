import { h, icon, toast } from './dom.js';
import { api } from './api.js';
import { inr, fmtDate } from './format.js';
import { auth } from './auth.js';

const KEY = 'kerb.chat';
const STARTERS_IN = ['Where is my latest order?', 'My pair arrived damaged', 'I want to exchange my size', 'Can I return my order?'];
const STARTERS = ['My pair arrived damaged', 'Where is my order?', 'I want to cancel my order', 'Can I return a Final Sale pair?', 'Is Kerb Now available in 411045?', 'Which sneakers are under ₹9,000?'];

// A signed-in customer's chat is kept per account in localStorage, so closing the tab or refreshing never loses it, and the server
// remembers their latest conversation too (so another device can pick it up). A guest's chat lives only as long as the tab.
const keyFor = (u) => (u ? `kerb.chat.u.${u.id}` : KEY);
const storeFor = (u) => (u ? localStorage : sessionStorage);
const load = (u) => { try { return JSON.parse(storeFor(u).getItem(keyFor(u))) ?? null; } catch { return null; } };
const state = { sid: undefined, msgs: [], productId: undefined };
let owner = null; // the account the chat on screen belongs to
const save = () => { try { storeFor(owner).setItem(keyFor(owner), JSON.stringify({ sid: state.sid, productId: state.productId, msgs: state.msgs.slice(-40) })); } catch { /* storage full or blocked: the chat still works */ } };

let ui = null, busy = false, healthInfo = null;

/** Keep only what the page shows, so a long chat fits in session storage. */
function slim(t) {
  if (!t) return undefined;
  return {
    llm: t.llm, stage: t.stage, missing: t.missing, cache: t.cache, guards: t.guards, ms: t.ms, ticketId: t.ticketId,
    retrieved: (t.retrieved || []).slice(0, 6).map((r) => ({ id: r.id, doc: r.doc, score: r.score, stale: r.stale, conflict: r.conflict })),
    rulesChecked: t.rulesChecked,
    decisions: (t.decisions || []).map((d) => ({ type: d.type, status: d.status, allowed: d.allowed, denied: d.denied, held: d.held, title: d.item?.title, citations: (d.citations || []).map((c) => ({ ruleId: c.ruleId, title: c.title, docTitle: c.docTitle, effective: c.effective, text: c.text, role: c.role, note: c.note })) })),
  };
}

// ---------------------------------------------------------------- text: **bold**, lists and [P2] citation chips
function inline(text, msg) {
  const out = []; const re = /\*\*(.+?)\*\*|\[([A-Z]{1,3}\d{1,2}[a-z]?)\]/g; let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(m[1] !== undefined ? h('strong', {}, m[1]) : h('button', { class: 'cite', type: 'button', 'aria-expanded': 'false', title: 'Show the policy text', onclick: (e) => toggleSource(e.currentTarget, m[2], msg) }, m[2]));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
function body(text, msg) {
  const nodes = []; let list = null, kind = '';
  for (const raw of String(text).split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) { list = null; continue; }
    const b = line.match(/^\s*([•\-*]|\d+[.)])\s+(.*)$/);
    if (b) {
      const k = /\d/.test(b[1]) ? 'ol' : 'ul';
      if (!list || kind !== k) { list = h(k); kind = k; nodes.push(list); }
      list.append(h('li', {}, inline(b[2], msg)));
    } else { list = null; nodes.push(h('p', {}, inline(line, msg))); }
  }
  return nodes;
}

// ---------------------------------------------------------------- sources
function localSource(id, msg) {
  for (const d of msg.trace?.decisions || []) for (const c of d.citations || []) if (c.ruleId === id) return { id, title: c.title, doc: c.docTitle, effective: c.effective, text: c.text, role: c.role, note: c.note };
  return null;
}
async function remoteSource(id) {
  const pol = await api.policies();
  for (const g of pol.groups) for (const d of g.docs) for (const s of d.sections) if (s.id === id) return { id, title: s.title, doc: d.title, effective: s.effective, text: s.text, role: s.supersededBy ? 'superseded' : undefined, note: s.supersededBy ? `Replaced by ${s.supersededBy}.` : undefined };
  return null;
}
const ROLE = { applied: ['Applied', 'ok'], superseded: ['Replaced by a newer rule', 'old'], conflict: ['Two policies disagree', 'warn'] };
function sourceCard(s) {
  const r = s.role && ROLE[s.role];
  return h('div', { class: 'src', 'data-id': s.id },
    h('div', { class: 'src-h' }, h('span', { class: 'idchip' }, s.id), h('b', {}, s.title), r ? h('span', { class: `st ${r[1]}` }, r[0]) : null),
    h('div', { class: 'muted src-m' }, `${s.doc} · in force from ${fmtDate(s.effective)}`),
    h('p', {}, s.text),
    s.note ? h('p', { class: 'src-n' }, s.note) : null,
    h('a', { class: 'link', href: `#/help/${s.id}`, onclick: () => { if (matchMedia('(max-width:700px)').matches) setOpen(false); } }, 'Open in Help'));
}
async function toggleSource(chip, id, msg) {
  const wrap = chip.closest('.mwrap'); const host = wrap.querySelector('.srcs');
  const existing = host.querySelector(`[data-id="${id}"]`);
  if (existing) { existing.remove(); chip.setAttribute('aria-expanded', 'false'); return; }
  chip.setAttribute('aria-expanded', 'true');
  let s = localSource(id, msg);
  if (!s) { try { s = await remoteSource(id); } catch { /* offline */ } }
  host.append(s ? sourceCard(s) : h('div', { class: 'src', 'data-id': id }, h('p', {}, `I could not load ${id} just now. You can find it under Help.`)));
}

// ---------------------------------------------------------------- "how I decided"
function why(t) {
  if (!t) return null;
  const rows = [];
  const add = (k, v) => v !== undefined && v !== '' && rows.push(h('div', { class: 'wr' }, h('b', {}, k), h('span', {}, v)));
  add('Stage', t.stage);
  add('Answer written by', t.llm?.answer ? `${t.llm.model ?? 'the model'}, then checked` : 'a fixed template (no model needed)');
  if (t.llm?.fallback) add('Fell back because', t.llm.fallback);
  add('FAQ cache', t.cache);
  for (const r of t.rulesChecked || []) add(`Rules for “${r.issue}”`, `${r.fetched} fetched, ${r.applicable.length} apply (${r.applicable.join(', ') || 'none'}), ${r.live.length} in force (${r.live.join(', ') || 'none'})${r.held.length ? `, held: ${r.held.join(', ')}` : ''}`);
  for (const d of t.decisions || []) add(`Decision: ${d.type}`, `${d.status}${d.allowed.length ? `; allowed: ${d.allowed.join(', ')}` : ''}${d.denied.length ? `; not allowed: ${d.denied.join(', ')}` : ''}${d.held?.length ? `; for a person to settle: ${d.held.join(', ')}` : ''}`);
  if ((t.retrieved || []).length) add('Read', t.retrieved.map((r) => `${r.id}${r.stale ? ' (replaced)' : ''}${r.conflict ? ' (disputed)' : ''}`).join(', '));
  if ((t.guards || []).length) add('Checks', t.guards.join(' · '));
  if (t.missing?.length) add('Still needed', t.missing.join(', '));
  if (t.ticketId) add('Ticket', t.ticketId);
  if (t.ms !== undefined) add('Time', `${t.ms} ms`);
  return h('details', { class: 'why' }, h('summary', {}, 'How I decided'), rows);
}

// ---------------------------------------------------------------- messages
function productCard(p) {
  return h('a', { class: 'pc', href: `#/p/${p.id}`, onclick: () => { if (matchMedia('(max-width:700px)').matches) setOpen(false); } },
    h('img', { src: p.image, alt: '', loading: 'lazy', width: 800, height: 560 }),
    h('div', {}, h('small', {}, p.brand), h('b', {}, p.title), h('span', {}, inr(p.price), p.mrp > p.price ? h('s', {}, inr(p.mrp)) : null), p.note ? h('em', {}, p.note) : null));
}
function messageEl(m, { last } = {}) {
  if (m.role === 'user') return h('div', { class: 'mwrap me' }, h('div', { class: 'bub' }, m.text));
  const bub = h('div', { class: `bub${m.role === 'error' ? ' bad' : ''}` }, body(m.text, m));
  const wrap = h('div', { class: 'mwrap bot' }, bub, h('div', { class: 'srcs' }));
  if (m.products?.length) wrap.append(h('div', { class: 'pcs' }, m.products.map(productCard)));
  if (m.ticketId && auth.user()) wrap.append(h('a', { class: 'btn small tklink', href: `#/tickets/${m.ticketId}`, onclick: () => { if (matchMedia('(max-width:700px)').matches) setOpen(false); } }, icon('chat', 16), `Open ticket ${m.ticketId}`));
  const w = why(m.trace); if (w) wrap.append(w);
  if (m.role === 'error') wrap.append(h('button', { class: 'btn ghost small', type: 'button', onclick: retry }, 'Try again'));
  if (last && m.suggestions?.length) wrap.append(h('div', { class: 'sugg' }, m.suggestions.map((s) => h('button', { type: 'button', onclick: () => send(s) }, s))));
  return wrap;
}
function scrollEnd(el) { const box = ui.list; if (el && el.offsetHeight > box.clientHeight * 0.8) box.scrollTop = el.offsetTop - 8; else box.scrollTop = box.scrollHeight; }
function stripSuggestions() { ui.list.querySelectorAll('.sugg').forEach((n) => n.remove()); }

function welcome() {
  const u = auth.user();
  return h('div', { class: 'mwrap bot' },
    h('div', { class: 'bub' }, h('p', {}, u ? `Hi ${u.name.split(' ')[0]}, I’m Kerb’s support assistant.` : 'Hi, I’m Kerb’s support assistant.'), h('p', {}, u ? 'You are signed in, so I can see the orders on your account and answer about the right one without asking for an email. I answer from the written policies and show the section I used, so you can check me.' : 'I can sort out a problem with an order, explain a policy, check a pin code or help you find a pair. I answer from the written policies and show the section I used, so you can check me.'), u ? null : h('p', { class: 'muted' }, 'Sign in and I can see your orders.')),
    h('div', { class: 'sugg' }, (u ? STARTERS_IN : STARTERS).map((s) => h('button', { type: 'button', onclick: () => send(s) }, s))));
}

function render() {
  ui.list.replaceChildren(welcome());
  state.msgs.forEach((m, i) => ui.list.append(messageEl(m, { last: i === state.msgs.length - 1 })));
  ui.list.scrollTop = ui.list.scrollHeight;
}

let lastUser = '';
async function send(text) {
  text = String(text || '').trim();
  if (!text || busy) return;
  busy = true; lastUser = text;
  stripSuggestions();
  state.msgs = state.msgs.filter((m) => m.role !== 'error');
  ui.list.querySelectorAll('.bub.bad').forEach((n) => n.closest('.mwrap')?.remove());
  const um = { role: 'user', text }; state.msgs.push(um);
  ui.list.append(messageEl(um));
  ui.input.value = ''; autosize(); ui.send.disabled = true;
  const typing = h('div', { class: 'mwrap bot' }, h('div', { class: 'bub typing', 'aria-label': 'Kerb is typing' }, h('i'), h('i'), h('i')));
  ui.list.append(typing); ui.list.scrollTop = ui.list.scrollHeight;
  // A model that thinks first can take half a minute. Say so, instead of leaving three dots that look stuck.
  const slow = setTimeout(() => { typing.firstChild.append(h('span', { class: 'slowmsg' }, ' Still working on it, this one needs a moment…')); ui.list.scrollTop = ui.list.scrollHeight; }, 10000);
  let m;
  try {
    const r = await api.chat({ message: text, ...(state.sid ? { sessionId: state.sid } : {}), ...(state.productId ? { productId: state.productId } : {}) });
    state.sid = r.sessionId;
    m = { role: 'bot', text: r.reply, route: r.route, products: r.products, suggestions: r.suggestions, trace: slim(r.trace), ticketId: r.trace?.ticketId };
  } catch (e) {
    m = { role: 'error', text: e.status === 429 ? 'You are sending messages quickly. Give me a few seconds and try again.' : `I could not answer that just now. ${e.message}` };
  }
  clearTimeout(slow);
  typing.remove();
  state.msgs.push(m); save();
  const el = messageEl(m, { last: true });
  ui.list.append(el); scrollEnd(el);
  busy = false; ui.send.disabled = !ui.input.value.trim(); ui.input.focus();
}
const retry = () => send(lastUser || [...state.msgs].reverse().find((m) => m.role === 'user')?.text);

function autosize() { ui.input.style.height = 'auto'; ui.input.style.height = Math.min(ui.input.scrollHeight, 130) + 'px'; ui.count.textContent = ui.input.value.length > 1200 ? `${ui.input.value.length}/1500` : ''; }

function newChat() {
  state.sid = undefined; state.msgs = []; state.productId = undefined; save(); render(); if (!ui.panel.hidden) ui.input.focus();
}

/** Show the chat that belongs to this person: their saved one, else their latest on the server. Never someone else's. */
let adoptToken = 0;
async function adopt(u) {
  const mine = ++adoptToken;
  if (owner && owner.id !== u?.id) { try { storeFor(owner).removeItem(keyFor(owner)); } catch { /* ignore */ } } // a shared computer keeps nothing of the last person
  owner = u ?? null;
  const saved = load(owner);
  state.sid = saved?.sid; state.msgs = saved?.msgs ?? []; state.productId = saved?.productId;
  if (ui) render();
  if (owner && !state.msgs.length) {
    try {
      const chat = await api.myChat();
      if (mine !== adoptToken || state.msgs.length || !chat?.messages?.length) return;
      state.sid = chat.sessionId;
      state.msgs = chat.messages.map((m) => ({ role: m.role, text: m.text }));
      const lastBot = [...state.msgs].reverse().find((m) => m.role === 'bot');
      if (chat.ticketId && lastBot) lastBot.ticketId = chat.ticketId;
      save(); if (ui) render();
    } catch { /* no saved chat on the server: start empty */ }
  }
}

export function setOpen(open) {
  mount();
  ui.panel.hidden = !open; ui.fab.hidden = open;
  document.body.classList.toggle('chat-open', open);
  if (open) { ui.input.focus(); loadHealth(); ui.list.scrollTop = ui.list.scrollHeight; }
  else ui.fab.focus?.();
}
export function openChat({ prefill, productId, send: autoSend } = {}) {
  setOpen(true);
  if (productId) state.productId = productId;
  if (prefill) { ui.input.value = prefill; autosize(); ui.send.disabled = false; ui.input.focus(); ui.input.setSelectionRange(prefill.length, prefill.length); }
  if (autoSend) send(prefill);
}

async function loadHealth() {
  if (healthInfo) return;
  try {
    const hh = await api.health();
    healthInfo = hh;
    const model = hh.llm && hh.llm !== 'none' ? hh.llm : 'offline mode (no model key set)';
    ui.status.textContent = `${hh.chunks} policy sections · ${model}`;
  } catch { ui.status.textContent = 'Answers from the written policies'; }
}

export function mount() {
  if (ui) return ui;
  const list = h('div', { class: 'msgs', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' });
  const input = h('textarea', { rows: 1, maxlength: 1500, placeholder: 'Describe the problem or ask a question', 'aria-label': 'Your message' });
  const sendBtn = h('button', { class: 'sendbtn', type: 'submit', 'aria-label': 'Send', disabled: true }, icon('send', 20));
  const count = h('span', { class: 'cc' });
  const status = h('span', { class: 'cs' }, 'Answers from the written policies');
  const panel = h('section', { class: 'chat', hidden: true, 'aria-label': 'Kerb support assistant' },
    h('header', {}, h('div', { class: 'av' }, 'K'), h('div', { class: 'ht' }, h('b', {}, 'Kerb assistant'), status),
      h('a', { class: 'tkbtn', href: '#/tickets?new=1', title: 'Raise a ticket: a person replies', onclick: () => setOpen(false) }, icon('plus', 15), 'Ticket'),
      h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Start a new chat', title: 'New chat', onclick: newChat }, icon('refresh', 18)),
      h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Close chat', onclick: () => setOpen(false) }, icon('x', 20))),
    list,
    h('form', { class: 'composer', onsubmit: (e) => { e.preventDefault(); send(input.value); } }, h('div', { class: 'cwrap' }, input, count), sendBtn),
    h('p', { class: 'fine2' }, 'Demo store. Please do not share real card or bank details.'));
  const fab = h('button', { class: 'fab', type: 'button', onclick: () => setOpen(true), 'aria-label': 'Ask Kerb' }, icon('chat', 22), h('span', {}, 'Ask Kerb'));
  document.getElementById('chat-root').append(panel, fab);
  ui = { list, input, send: sendBtn, count, status, panel, fab };
  input.addEventListener('input', () => { autosize(); sendBtn.disabled = busy || !input.value.trim(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); } });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  // Each person sees only their own chat. Signing in or out swaps to the right one; refreshing keeps it.
  auth.subscribe((u) => { if ((u?.id) !== owner?.id) adopt(u); });
  auth.ready().then(() => { if ((auth.user()?.id) !== owner?.id || !state.msgs.length) adopt(auth.user()); });
  render();
  void toast;
  return ui;
}
