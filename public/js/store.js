// The bag and the delivery pin code live in this browser only (localStorage).
const listeners = new Set();
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: the bag lasts for this page only */ } };

let bag = (load('kerb.bag', []) || []).filter((l) => l && typeof l.productId === 'string' && Number.isInteger(l.qty)).map((l) => ({ productId: l.productId, size: typeof l.size === 'string' ? l.size : undefined, qty: Math.min(3, Math.max(1, l.qty)) })).slice(0, 6);
let pin = typeof load('kerb.pin', '') === 'string' && /^[1-9]\d{5}$/.test(load('kerb.pin', '')) ? load('kerb.pin', '') : '';

const emit = () => listeners.forEach((f) => f());
export const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };

export const bagStore = {
  lines: () => bag,
  count: () => bag.reduce((a, l) => a + l.qty, 0),
  add(productId, size, qty = 1) {
    const hit = bag.find((l) => l.productId === productId && l.size === size);
    if (hit) hit.qty = Math.min(3, hit.qty + qty);
    else { if (bag.length >= 6) return false; bag.push({ productId, size, qty: Math.min(3, qty) }); }
    save('kerb.bag', bag); emit(); return true;
  },
  setQty(i, qty) { if (!bag[i]) return; bag[i].qty = Math.min(3, Math.max(1, qty)); save('kerb.bag', bag); emit(); },
  remove(i) { bag.splice(i, 1); save('kerb.bag', bag); emit(); },
  clear() { bag = []; save('kerb.bag', bag); emit(); },
};
export const pinStore = {
  get: () => pin,
  set(v) { pin = /^[1-9]\d{5}$/.test(v) ? v : ''; save('kerb.pin', pin); emit(); },
};
