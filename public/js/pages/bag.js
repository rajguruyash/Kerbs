import { h, icon, debounce } from '../dom.js';
import { api } from '../api.js';
import { inr, sizeLabel } from '../format.js';
import { art } from '../components.js';
import { bagStore, pinStore } from '../store.js';
import { openChat } from '../chat.js';
import { auth } from '../auth.js';

const PAY = [['upi', 'UPI'], ['card', 'Credit or debit card'], ['netbanking', 'Net banking'], ['emi', 'EMI (₹3,000 and above)'], ['cod', 'Partial cash on delivery']];
const FIELD_OF = { pincode: 'pin' };

export async function bagPage() {
  const [products] = await Promise.all([api.products(), auth.ready()]);
  const user = auth.user();
  const by = new Map(products.map((p) => [p.id, p]));
  // drop anything that is no longer sold
  bagStore.lines().map((l, i) => (by.has(l.productId) ? null : i)).filter((i) => i !== null).reverse().forEach((i) => bagStore.remove(i));
  const lines = bagStore.lines();
  document.title = 'Your bag · Kerb';

  if (!lines.length) return h('div', { class: 'wrap page' }, h('div', { class: 'empty-state' }, h('h2', {}, 'Your bag is empty'), h('p', { class: 'muted', style: { marginBottom: '18px' } }, 'Pick a pair and it will wait here.'), h('a', { class: 'btn', href: '#/shop' }, 'Start shopping')));

  const st = { payment: 'upi', coupon: '', couponMsg: '', quote: null, cod: true };
  const sum = h('aside', { class: 'sum', 'aria-live': 'polite' });
  const couponMsg = h('div', { style: { fontSize: '13px', marginTop: '6px' } });
  const banner = h('div', { hidden: true, class: 'notice bad', role: 'alert', style: { marginBottom: '14px' } });
  const inputs = {
    pin: h('input', { id: 'f-pin', name: 'pin', inputmode: 'numeric', maxlength: 6, autocomplete: 'postal-code', required: true, value: pinStore.get() }),
  };
  const errs = Object.fromEntries(Object.keys(inputs).map((k) => [k, h('div', { class: 'err', role: 'alert' })]));
  const field = (key, label) => h('div', { class: 'field' }, h('label', { for: inputs[key].id }, label), inputs[key], errs[key]);
  const payEls = h('div', { class: 'pay', role: 'radiogroup', 'aria-label': 'Payment method' });
  const submit = h('button', { class: 'btn block', type: 'submit', disabled: !user }, user ? 'Place demo order' : 'Sign in to order');

  const rawSubtotal = lines.reduce((a, l) => a + by.get(l.productId).price * l.qty, 0);
  const payload = () => ({ items: lines.map((l) => ({ productId: l.productId, size: l.size, qty: l.qty })), pincode: inputs.pin.value.trim(), payment: st.payment, ...(st.coupon ? { coupon: st.coupon } : {}) });

  const drawPay = () => {
    const total = st.quote?.total ?? rawSubtotal;
    payEls.replaceChildren(...PAY.map(([v, label]) => {
      const off = (v === 'emi' && total < 3000) || (v === 'cod' && !st.cod);
      const r = h('input', { type: 'radio', name: 'pay', value: v, checked: st.payment === v, disabled: off });
      r.addEventListener('change', () => { st.payment = v; drawPay(); refresh(); });
      return h('label', { class: off ? 'off' : '' }, r, label);
    }));
  };
  const drawSum = (msg) => {
    const q = st.quote;
    sum.replaceChildren(...[
      h('h3', { style: { fontSize: '18px', fontWeight: '900', marginBottom: '14px' } }, 'Order summary'),
      h('dl', {},
        h('dt', {}, `Items (${lines.reduce((a, l) => a + l.qty, 0)})`), h('dd', {}, inr(q?.subtotal ?? rawSubtotal)),
        q?.discount ? [h('dt', {}, `Coupon ${q.coupon}`), h('dd', { style: { color: 'var(--green)' } }, `−${inr(q.discount)}`)] : null,
        h('dt', {}, 'Delivery'), h('dd', {}, 'Free'),
        h('dt', { class: 'tot' }, 'Total'), h('dd', { class: 'tot' }, inr(q?.total ?? rawSubtotal))),
      q?.codAdvance ? h('p', { style: { marginTop: '12px', fontSize: '13.5px' } }, `Pay ${inr(q.codAdvance)} now as the advance; the rest is cash on delivery.`) : null,
      q?.campaign ? h('p', { class: 'muted', style: { marginTop: '10px', fontSize: '12.5px' } }, 'Placed during the Year-End Sale: its extended exchange window applies.') : null,
      msg ? h('p', { style: { marginTop: '12px', color: 'var(--red)', fontWeight: '600', fontSize: '13.5px' } }, msg) : null,
      h('div', { style: { marginTop: '16px' } }, submit),
      h('p', { class: 'muted', style: { marginTop: '12px', fontSize: '12.5px' } }, 'This is a demo store. No payment is taken and nothing is shipped. Please do not enter real card or bank details.')].filter(Boolean));
  };

  let seq = 0;
  const refresh = debounce(async () => {
    const mine = ++seq;
    if (!/^[1-9]\d{5}$/.test(inputs.pin.value.trim())) { st.quote = null; drawSum('Add your pin code to see the final total.'); drawPay(); return; }
    try {
      const [r, pc] = await Promise.all([api.quote(payload()), api.pincode(inputs.pin.value.trim())]);
      if (mine !== seq) return;
      st.quote = r.quote; st.cod = pc.codAvailable; st.couponMsg = st.coupon ? `${st.coupon} applied` : '';
      couponMsg.textContent = st.couponMsg; couponMsg.style.color = 'var(--green)';
      if (st.payment === 'cod' && !st.cod) st.payment = 'upi';
      drawSum(); drawPay();
    } catch (e) {
      if (mine !== seq) return;
      if (e.body?.field === 'coupon' || /coupon/i.test(e.message)) { couponMsg.textContent = e.message; couponMsg.style.color = 'var(--red)'; st.coupon = ''; st.quote = null; return refresh(); }
      st.quote = null; drawSum(e.message); drawPay();
    }
  }, 220);

  const applyCoupon = (box) => { const v = box.value.trim().toUpperCase(); st.coupon = v; couponMsg.textContent = v ? 'Checking…' : ''; couponMsg.style.color = ''; refresh(); };
  const couponBox = h('input', { id: 'f-coupon', placeholder: 'Coupon code', maxlength: 20, 'aria-label': 'Coupon code', style: { textTransform: 'uppercase' } });
  couponBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(couponBox); } });
  inputs.pin.addEventListener('change', () => { pinStore.set(inputs.pin.value.trim()); refresh(); });

  const lineEls = lines.map((l, i) => {
    const p = by.get(l.productId);
    return h('div', { class: 'line' },
      h('a', { href: `#/p/${p.id}` }, h('img', { src: art(p), alt: p.title, width: 800, height: 560 })),
      h('div', {}, h('div', { class: 'brand' }, p.brand), h('h3', {}, h('a', { href: `#/p/${p.id}` }, p.title)), h('div', { class: 'muted', style: { fontSize: '13px' } }, l.size ? sizeLabel(l.size) : ''),
        h('div', { class: 'qty', role: 'group', 'aria-label': 'Quantity' },
          h('button', { type: 'button', 'aria-label': 'One fewer', onclick: () => { l.qty > 1 ? bagStore.setQty(i, l.qty - 1) : bagStore.remove(i); } }, icon('minus', 16)),
          h('span', { 'aria-live': 'polite' }, String(l.qty)),
          h('button', { type: 'button', 'aria-label': 'One more', onclick: () => bagStore.setQty(i, l.qty + 1) }, icon('plus', 16)))),
      h('div', { style: { textAlign: 'right' } }, h('b', {}, inr(p.price * l.qty)), h('div', {}, h('button', { class: 'link', type: 'button', style: { fontSize: '12.5px', color: 'var(--mute)', marginTop: '10px' }, onclick: () => bagStore.remove(i) }, 'Remove'))));
  });

  const form = h('form', { class: 'two', novalidate: true },
    h('div', {},
      h('h1', { style: { fontFamily: 'var(--cond)', fontSize: 'clamp(38px,5vw,64px)', textTransform: 'uppercase', fontWeight: '900', lineHeight: '.95', marginBottom: '8px' } }, 'Your bag'),
      lineEls,
      h('div', { style: { margin: '26px 0' } }, h('label', { for: 'f-coupon', style: { fontWeight: '800', fontSize: '12px', letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--mute)' } }, 'Coupon'),
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '6px', maxWidth: '380px' } }, couponBox, h('button', { class: 'btn ghost small', type: 'button', style: { minHeight: '48px' }, onclick: () => applyCoupon(couponBox) }, 'Apply')), couponMsg,
        h('p', { class: 'muted', style: { fontSize: '12.5px', marginTop: '6px' } }, 'Try KERB500: ₹500 off orders of ₹5,000 or more (not on Surprise Boxes or Final Sale).')),
      h('h2', { style: { fontSize: '20px', fontWeight: '900', margin: '10px 0 12px' } }, 'Your details'),
      user
        ? h('p', { class: 'notice good', style: { marginBottom: '14px' } }, 'Ordering as ', h('b', {}, user.name), ` (${user.email}). This order is saved to your account.`)
        : h('div', { class: 'notice', style: { marginBottom: '14px' } }, h('p', { style: { marginBottom: '10px' } }, 'Sign in to place an order. It is saved to your account, so the assistant can see it and help you with it.'),
          h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, h('a', { class: 'btn small', href: '#/login?next=/bag' }, 'Sign in'), h('a', { class: 'btn ghost small', href: '#/login?mode=signup&next=/bag' }, 'Create an account'))),
      banner, field('pin', 'Pin code'),
      h('h2', { style: { fontSize: '20px', fontWeight: '900', margin: '22px 0 12px' } }, 'Payment'), payEls),
    sum);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    Object.values(errs).forEach((x) => { x.textContent = ''; }); banner.hidden = true;
    if (!user) { location.hash = '#/login?next=/bag'; return; }
    if (submit.disabled) return;
    submit.disabled = true; submit.textContent = 'Placing order…';
    try {
      const r = await api.checkout(payload());
      sessionStorage.setItem('kerb.last', JSON.stringify({ order: r.order, note: r.note }));
      bagStore.clear();
      location.hash = '#/thanks';
    } catch (err) {
      const k = FIELD_OF[err.body?.field];
      if (err.status === 401) { location.hash = '#/login?next=/bag'; return; }
      if (k) { errs[k].textContent = err.message; inputs[k].focus(); }
      else { banner.hidden = false; banner.textContent = err.message; banner.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    } finally { submit.disabled = !user; submit.textContent = user ? 'Place demo order' : 'Sign in to order'; }
  });

  drawPay(); drawSum();
  if (inputs.pin.value) refresh();
  return h('div', { class: 'wrap page' }, form);
}

export function thanksPage() {
  let last;
  try { last = JSON.parse(sessionStorage.getItem('kerb.last')); } catch { /* none */ }
  if (!last?.order) { location.hash = '#/'; return h('div'); }
  const o = last.order;
  document.title = `Order ${o.id} · Kerb`;
  return h('div', { class: 'wrap page' }, h('div', { class: 'done' },
    h('div', { class: 'tag now', style: { fontSize: '12px' } }, `Demo order ${(o.status || 'placed').toLowerCase()}`),
    h('h1', { style: { marginTop: '12px' } }, 'Thank you'),
    h('div', { class: 'oid' }, o.id),
    h('p', {}, `${o.items.length} ${o.items.length === 1 ? 'pair' : 'pairs'}, total ${inr(o.total)}${o.coupon ? ` (coupon ${o.coupon.code} took off ${inr(o.coupon.discount)})` : ''}.`),
    o.codAdvance ? h('p', { class: 'muted' }, `Advance paid: ${inr(o.codAdvance)}. The rest is cash on delivery.`) : null,
    h('p', { class: 'notice', style: { margin: '18px 0', textAlign: 'left' } }, last.note),
    h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' } },
      h('a', { class: 'btn', href: '#/orders' }, 'See my orders'),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => openChat({ prefill: `I need help with order ${o.id}. ` }) }, icon('chat', 18), 'Ask Kerb about it'),
      h('a', { class: 'btn ghost', href: '#/shop' }, 'Keep shopping'))));
}
