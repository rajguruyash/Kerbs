import { h, icon } from '../dom.js';
import { auth } from '../auth.js';

const safeNext = (n) => (typeof n === 'string' && /^\/[\w\-/?=&%.]*$/.test(n) && !n.startsWith('//') ? n : '/orders');

/** One page for both: ?mode=signup shows the create-account form. After success it returns to where the customer came from. */
export async function loginPage(_p, query) {
  await auth.ready();
  const next = safeNext(query.next);
  if (auth.user()) { location.hash = `#${next}`; return h('div'); }
  const signup = query.mode === 'signup';
  document.title = `${signup ? 'Create an account' : 'Sign in'} · Kerb`;

  const f = {
    name: h('input', { id: 'a-name', autocomplete: 'name', required: true, maxlength: 60 }),
    email: h('input', { id: 'a-email', type: 'email', autocomplete: 'email', required: true, maxlength: 120 }),
    phone: h('input', { id: 'a-phone', type: 'tel', autocomplete: 'tel', required: true, maxlength: 16, placeholder: '10-digit mobile number' }),
    password: h('input', { id: 'a-pw', type: 'password', autocomplete: signup ? 'new-password' : 'current-password', required: true, maxlength: 100, minlength: signup ? 8 : 1 }),
  };
  const errs = Object.fromEntries(Object.keys(f).map((k) => [k, h('div', { class: 'err', role: 'alert' })]));
  const banner = h('div', { class: 'notice bad', role: 'alert', hidden: true, style: { marginBottom: '14px' } });
  const field = (k, label, hint) => h('div', { class: 'field' }, h('label', { for: f[k].id }, label), f[k], hint ? h('div', { class: 'muted', style: { fontSize: '12.5px' } }, hint) : null, errs[k]);
  const btn = h('button', { class: 'btn block', type: 'submit' }, signup ? 'Create account' : 'Sign in');
  const other = `#/login?${signup ? '' : 'mode=signup&'}next=${encodeURIComponent(next)}`.replace('?&', '?');

  const form = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    Object.values(errs).forEach((x) => { x.textContent = ''; }); banner.hidden = true;
    btn.disabled = true; btn.textContent = signup ? 'Creating…' : 'Signing in…';
    try {
      if (signup) await auth.signUp({ name: f.name.value, email: f.email.value, phone: f.phone.value, password: f.password.value });
      else await auth.signIn({ email: f.email.value, password: f.password.value });
      location.hash = `#${next}`;
    } catch (err) {
      const k = err.body?.field;
      if (k && errs[k]) { errs[k].textContent = err.message; f[k].focus(); } else { banner.hidden = false; banner.textContent = err.message; }
    } finally { btn.disabled = false; btn.textContent = signup ? 'Create account' : 'Sign in'; }
  } },
    banner,
    signup ? field('name', 'Full name') : null,
    field('email', 'Email'),
    signup ? field('phone', 'Mobile number', 'Used to deliver and to confirm your orders. Never shown to other customers.') : null,
    field('password', 'Password', signup ? 'At least 8 characters.' : ''),
    btn);

  return h('div', { class: 'wrap page' }, h('div', { class: 'authbox' },
    h('h1', {}, signup ? 'Create your account' : 'Sign in'),
    h('p', { class: 'muted', style: { marginBottom: '18px' } }, signup ? 'Your orders are saved to your account, so the assistant can see them and help with the right one.' : 'Sign in to place orders and to let the assistant see them.'),
    form,
    h('p', { style: { marginTop: '16px', fontSize: '14px' } }, signup ? 'Already have an account? ' : 'New to Kerb? ', h('a', { class: 'link', href: other }, signup ? 'Sign in' : 'Create an account')),
    h('p', { class: 'muted', style: { marginTop: '14px', fontSize: '12.5px' } }, icon('info', 14), ' Demo store: use a made-up password. Please do not reuse a real one.')));
}
