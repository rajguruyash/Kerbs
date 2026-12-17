/** A signed, expiring session token: base64url(payload).base64url(HMAC-SHA256). Stateless, so a Worker needs no session table. */
export interface TokenPayload { uid: string; exp: number }

const enc = new TextEncoder();
const toB64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const hmacKey = (secret: string) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export async function signToken(payload: TokenPayload, secret: string): Promise<string> {
  const body = toB64u(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)));
  return `${body}.${toB64u(sig)}`;
}

export async function readToken(token: string | undefined, secret: string, nowMs: number): Promise<TokenPayload | null> {
  if (!token || token.length > 400) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64u(sig) as BufferSource, enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(fromB64u(body))) as TokenPayload;
    return typeof p.uid === 'string' && typeof p.exp === 'number' && p.exp > nowMs ? p : null;
  } catch { return null; }
}
