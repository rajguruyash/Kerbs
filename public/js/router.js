import { h, $ } from './dom.js';
import { markActive } from './layout.js';

const routes = [];
export const route = (re, handler, title) => routes.push([re, handler, title]);

const parse = () => {
  const raw = location.hash.slice(1) || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path || '/', query: Object.fromEntries(new URLSearchParams(qs)) };
};

let token = 0, lastPath = null;
export async function render() {
  const { path, query } = parse();
  const view = $('#view');
  const mine = ++token;
  view.setAttribute('aria-busy', 'true');
  let node;
  const hit = routes.find(([re]) => re.test(path));
  try {
    if (!hit) node = notFound();
    else { const m = path.match(hit[0]); document.title = hit[2] ?? 'Kerb · sneakers, checked and delivered'; node = await hit[1]({ ...(m.groups || {}) }, query); }
  } catch (e) {
    console.error(e);
    node = h('div', { class: 'wrap page empty-state' }, h('h2', {}, 'Something went wrong'), h('p', { class: 'muted', style: { marginBottom: '16px' } }, e?.message || 'Please try again.'), h('button', { class: 'btn', type: 'button', onclick: render }, 'Try again'));
  }
  if (mine !== token) return; // a newer navigation won
  view.replaceChildren(node);
  view.removeAttribute('aria-busy');
  if (path !== lastPath) window.scrollTo(0, 0); // changing a filter on the same page keeps the scroll position
  lastPath = path;
  view.focus({ preventScroll: true });
  markActive();
}

const notFound = () => h('div', { class: 'wrap page empty-state' }, h('h1', {}, 'Not found'), h('p', { class: 'muted', style: { marginBottom: '16px' } }, 'That page does not exist.'), h('a', { class: 'btn', href: '#/' }, 'Back home'));
