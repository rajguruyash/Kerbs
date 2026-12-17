/** Passwords are never stored. Only a salted PBKDF2-SHA256 hash is, and WebCrypto does the work in both Node and Workers. */
export interface PasswordRecord { hash: string; salt: string; iter: number }

// Cloudflare Workers caps PBKDF2 at 100,000 iterations, which is also a sensible floor.
export const PBKDF2_ITERATIONS = 100_000;

const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array, iter: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, key, 256));
}

export async function hashPassword(password: string, iter = PBKDF2_ITERATIONS): Promise<PasswordRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { hash: b64(await derive(password, salt, iter)), salt: b64(salt), iter };
}

export async function checkPassword(password: string, rec: PasswordRecord): Promise<boolean> {
  const got = await derive(password, unb64(rec.salt), rec.iter);
  const want = unb64(rec.hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
