async function req(path, opts = {}) {
  let res;
  try { res = await fetch(path, { headers: { 'content-type': 'application/json' }, ...opts }); }
  catch { throw Object.assign(new Error('Could not reach the server. Check your connection and try again.'), { status: 0 }); }
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw Object.assign(new Error(body?.message || (res.status === 429 ? 'Too many requests. Please wait a moment.' : `Something went wrong (${res.status}).`)), { status: res.status, body });
  return body;
}
const post = (path, data) => req(path, { method: 'POST', body: JSON.stringify(data) });

let productsP, policiesP;
export const api = {
  products: () => (productsP ??= req('/api/products').then((r) => r.products).catch((e) => { productsP = undefined; throw e; })),
  policies: () => (policiesP ??= fetch('/policies.json').then((r) => { if (!r.ok) throw new Error('policies unavailable'); return r.json(); }).catch((e) => { policiesP = undefined; throw e; })),
  pincode: (pin) => req(`/api/pincode/${encodeURIComponent(pin)}`),
  quote: (data) => post('/api/checkout/quote', data),
  checkout: (data) => post('/api/checkout', data),
  lookup: (data) => post('/api/orders/lookup', data),
  demoOrders: () => req('/api/demo/orders'),
  resetDemo: () => post('/api/demo/reset', {}),
  chat: (data) => post('/api/chat', data),
  health: () => req('/api/health'),
  me: () => req('/api/me').then((r) => r.user),
  myOrders: () => req('/api/me/orders').then((r) => r.orders),
  signup: (data) => post('/api/auth/signup', data).then((r) => r.user),
  login: (data) => post('/api/auth/login', data).then((r) => r.user),
  logout: () => post('/api/auth/logout', {}),
  // tickets (customer)
  tickets: () => req('/api/me/tickets'),
  ticket: (id) => req(`/api/me/tickets/${encodeURIComponent(id)}`).then((r) => r.ticket),
  newTicket: (data) => post('/api/me/tickets', data).then((r) => r.ticket),
  replyTicket: (id, text) => post(`/api/me/tickets/${encodeURIComponent(id)}/reply`, { text }).then((r) => r.ticket),
  myChat: () => req('/api/me/chat').then((r) => r.chat),
  // support desk (staff)
  staffTickets: (status) => req(`/api/staff/tickets${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  staffTicket: (id) => req(`/api/staff/tickets/${encodeURIComponent(id)}`),
  staffReply: (id, text, resolve) => post(`/api/staff/tickets/${encodeURIComponent(id)}/reply`, { text, resolve: !!resolve }).then((r) => r.ticket),
  staffStatus: (id, status) => post(`/api/staff/tickets/${encodeURIComponent(id)}/status`, { status }).then((r) => r.ticket),
};
