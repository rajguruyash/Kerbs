import { api } from './api.js';

// Who is signed in. The login itself is an httpOnly cookie the browser keeps; this only remembers the name and email for display.
let user = null;
let ready = null;
const listeners = new Set();
const emit = () => listeners.forEach((f) => f(user));

export const auth = {
  user: () => user,
  subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
  /** Resolves once the first /api/me answer is in, so pages can tell "signed out" from "not known yet". */
  ready: () => (ready ??= api.me().then((u) => { user = u; }).catch(() => { user = null; }).then(emit)),
  async signIn(creds) { user = await api.login(creds); emit(); return user; },
  async signUp(data) { user = await api.signup(data); emit(); return user; },
  async signOut() { try { await api.logout(); } finally { user = null; emit(); } },
};
