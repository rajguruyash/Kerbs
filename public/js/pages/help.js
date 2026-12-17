import { h, icon, debounce } from '../dom.js';
import { api } from '../api.js';
import { fmtDate } from '../format.js';
import { openChat } from '../chat.js';

export async function helpPage({ rest }) {
  document.title = 'Help and policies · Kerb';
  const pol = await api.policies();
  const docs = pol.groups.flatMap((g) => g.docs);
  const target = rest ? decodeURIComponent(rest) : '';
  const docOf = (id) => docs.find((d) => d.id === id);
  const secDoc = (id) => docs.find((d) => d.sections.some((s) => s.id === id));

  const nav = h('nav', { class: 'hnav', 'aria-label': 'Policy documents' }, pol.groups.map((g) => [h('h4', {}, g.name), g.docs.map((d) => h('a', { href: `#/help/${d.id}` }, d.title))]));
  const body = h('div', {});
  const q = h('input', { type: 'search', placeholder: 'Search the policies: refund, custom, exchange…', 'aria-label': 'Search the policies' });
  const count = h('p', { class: 'muted', 'aria-live': 'polite', style: { fontSize: '13px', marginBottom: '6px' } });

  const draw = (term) => {
    const t = term.trim().toLowerCase();
    let shown = 0;
    body.replaceChildren(...pol.groups.flatMap((g) => g.docs.map((d) => {
      const secs = d.sections.filter((s) => !t || `${s.id} ${s.title} ${s.text} ${d.title}`.toLowerCase().includes(t));
      if (!secs.length) return null;
      shown += secs.length;
      const replaced = d.replacedBy && docOf(d.replacedBy);
      return h('section', { class: 'doc', id: `doc-${d.id}` },
        h('h2', {}, d.title),
        h('div', { class: 'eff' }, `In force from ${fmtDate(d.effective)}`, replaced ? [' · ', h('span', { class: 'st' }, `Replaced by ${replaced.title}`)] : ''),
        d.intro ? h('p', { class: 'muted' }, d.intro) : null,
        secs.map((s) => h('div', { class: `sec${s.supersededBy ? ' old' : ''}`, id: `s-${s.id}` },
          h('h3', {}, h('span', { class: 'idchip' }, s.id), s.title, s.supersededBy ? h('span', { class: 'st' }, `Replaced by ${s.supersededBy}`) : null, s.conflictsWith.length ? h('span', { class: 'st' }, `Disputed with ${s.conflictsWith.join(', ')}`) : null),
          h('p', {}, s.text))));
    })).filter(Boolean));
    count.textContent = t ? `${shown} matching ${shown === 1 ? 'section' : 'sections'}` : `${docs.length} documents, ${docs.reduce((a, d) => a + d.sections.length, 0)} sections`;
  };
  q.addEventListener('input', debounce(() => draw(q.value), 120));
  draw('');

  // scroll to a document or a section named in the address
  queueMicrotask(() => requestAnimationFrame(() => {
    const el = target && (document.getElementById(`s-${target}`) || (docOf(target) && document.getElementById(`doc-${target}`)));
    if (el) { el.scrollIntoView({ block: 'start' }); if (el.classList.contains('sec')) { el.classList.add('hl'); setTimeout(() => el.classList.remove('hl'), 2600); } }
  }));
  void secDoc;

  return h('div', { class: 'wrap page' },
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Home'), icon('right', 14), h('span', {}, 'Help')),
    h('h1', {}, 'Help and policies'),
    h('p', { class: 'muted', style: { maxWidth: '62ch' } }, 'This is everything the assistant reads. When it answers, it cites these sections by ID, and a newer rule replaces an older one only where the documents say so.'),
    h('div', { style: { margin: '14px 0 0' } }, h('button', { class: 'btn', type: 'button', onclick: () => openChat({}) }, icon('chat', 18), 'Ask the assistant')),
    h('div', { class: 'hsearch' }, icon('search', 18), q),
    count,
    h('div', { class: 'help' }, nav, body));
}
