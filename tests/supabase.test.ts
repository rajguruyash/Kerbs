import { describe, expect, it, vi } from 'vitest';
import { Rest, StoreError, SupabaseStore, toChunk } from '../src/store/supabase.js';
import { ingestCorpus } from '../src/store/ingest.js';
import { buildCorpus } from '../src/rag/ingest.js';
import { loadDocs } from '../src/node/load.js';
import { products } from '../src/data.js';

type Call = { url: URL; method: string; headers: Record<string, string>; body?: any };
function fake(respond: (c: Call) => unknown = () => []) {
  const calls: Call[] = [];
  const f = vi.fn(async (url: string, init: RequestInit) => {
    const call: Call = { url: new URL(url), method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    const out = respond(call);
    if (out instanceof Response) return out;
    return new Response(out === undefined ? '' : JSON.stringify(out), { status: 200 });
  });
  const rest = new Rest({ url: 'https://abc.supabase.co/', serviceKey: 'sb_secret_test', fetch: f as unknown as typeof fetch });
  return { calls, rest, store: new SupabaseStore(rest), f };
}

const row = (over: Record<string, unknown> = {}) => ({ id: 'D1', doc_id: 'damage', doc_title: 'Damage & Defects Policy', kind: 'policy', topic: null, title: 'Damaged on arrival', text: 'Damaged on arrival. 72 hours', effective: '2026-12-01', rule: { id: 'D1', allow: ['replacement'] }, superseded_by: null, conflicts_with: [], product_id: null, price: null, ...over });

describe('Rest client', () => {
  it('sends a new-style secret key only as apikey, and a legacy JWT key as both apikey and bearer', async () => {
    const a = fake();
    await a.rest.select('orders', { select: 'id' });
    expect(a.calls[0].headers.apikey).toBe('sb_secret_test');
    expect(a.calls[0].headers.authorization).toBeUndefined();
    const calls: Call[] = [];
    const f = (async (u: string, i: RequestInit) => { calls.push({ url: new URL(u), method: 'GET', headers: i.headers as Record<string, string> }); return new Response('[]'); }) as unknown as typeof fetch;
    await new Rest({ url: 'https://x.supabase.co', serviceKey: 'eyJhbGciOi.payload.sig', fetch: f }).select('orders', {});
    expect(calls[0].headers.authorization).toBe('Bearer eyJhbGciOi.payload.sig');
  });

  it('puts the base path right, whatever the trailing slash on the URL', async () => {
    const { calls, rest } = fake();
    await rest.select('kb_meta', { select: '*' });
    expect(calls[0].url.href).toBe('https://abc.supabase.co/rest/v1/kb_meta?select=*');
  });

  it('wraps a failed request in a StoreError that names the table and carries the status, never the key', async () => {
    const { store } = fake(() => new Response('{"message":"relation \\"public.kb_chunks\\" does not exist"}', { status: 404 }));
    const err = await store.searchChunks({ text: 'x', k: 3 }).catch((e) => e);
    expect(err).toBeInstanceOf(StoreError);
    expect(err.status).toBe(404);
    expect(err.message).toContain('hybrid_search');
    expect(err.message).not.toContain('sb_secret_test');
  });

  it('times out instead of hanging', async () => {
    const slow = (async (_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' }))))) as unknown as typeof fetch;
    const rest = new Rest({ url: 'https://x.supabase.co', serviceKey: 'k', fetch: slow, timeoutMs: 20 });
    await expect(rest.select('orders', {})).rejects.toThrow(/timed out/);
  });
});

describe('SupabaseStore', () => {
  it('runs hybrid search in SQL and maps the rows back to chunks', async () => {
    const { calls, store } = fake(() => [{ ...row(), dense: 0.8, lex: 0.5, fused: 0.03 }]);
    const hits = await store.searchChunks({ text: 'refund time', embedding: [0.1, 0.2], k: 7, kinds: ['policy'], maxPrice: 9000 });
    expect(calls[0].url.pathname).toBe('/rest/v1/rpc/hybrid_search');
    expect(calls[0].body).toEqual({ query_text: 'refund time', query_embedding: [0.1, 0.2], match_count: 7, kinds: ['policy'], max_price: 9000 });
    expect(hits[0].chunk).toMatchObject({ id: 'D1', docTitle: 'Damage & Defects Policy', effective: '2026-12-01' });
    expect(hits[0]).toMatchObject({ dense: 0.8, lex: 0.5, fused: 0.03 });
  });

  it('degrades to keyword-only by sending a null embedding', async () => {
    const { calls, store } = fake();
    await store.searchChunks({ text: 'refund', k: 3 });
    expect(calls[0].body.query_embedding).toBeNull();
    expect(calls[0].body.kinds).toBeNull();
  });

  it('fetches every rule for an issue with a filter, not a similarity search', async () => {
    const { calls, store } = fake(() => [row()]);
    const rules = await store.rulesForIssue('damaged');
    expect(rules).toHaveLength(1);
    expect(decodeURIComponent(calls[0].url.search)).toContain('rule_issues=ov.{damaged,*}');
    expect(calls[0].url.searchParams.get('kind')).toBe('eq.policy');
    expect(calls[0].url.searchParams.get('rule')).toBe('not.is.null');
  });

  it('never sends a malformed issue, chunk id, order id or session id to the database', async () => {
    const { calls, store } = fake();
    expect(await store.rulesForIssue('damaged,*)&x=1')).toEqual([]);
    expect(await store.getChunks(['ok-1', 'bad"id', 'also bad'])).toEqual([]);
    expect(await store.getOrder('1; drop table orders')).toBeNull();
    expect(await store.getSession('../../etc')).toBeNull();
    expect(calls.map((c) => c.url.search).filter((s) => s.includes('ok-1'))).toHaveLength(1); // only the safe id went out
  });

  it('upper-cases order ids and returns the stored record', async () => {
    const order = { id: 'KRB-10001', total: 1 };
    const { calls, store } = fake(() => [{ data: order }]);
    expect(await store.getOrder('krb-10001')).toEqual(order);
    expect(calls[0].url.searchParams.get('id')).toBe('eq.KRB-10001');
  });

  it('writes with an upsert so a retry is harmless', async () => {
    const { calls, store } = fake(() => undefined);
    await store.putOrder({ id: 'krb-10001', userId: 'user-1', customer: { email: 'Buyer@Example.com' }, status: 'delivered', total: 7499 } as never);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url.search).toBe('?on_conflict=id');
    expect(calls[0].headers.prefer).toBe('resolution=merge-duplicates,return=minimal');
    expect(calls[0].body).toMatchObject({ id: 'KRB-10001', user_id: 'user-1', customer_email: 'buyer@example.com', status: 'delivered', total: 7499 });
  });

  it('asks Postgres for IDs, so two requests can never get the same one', async () => {
    const { calls, store } = fake(() => 'KRB-10100');
    expect(await store.nextId('KRB')).toBe('KRB-10100');
    expect(calls[0].url.pathname).toBe('/rest/v1/rpc/next_id');
    expect(calls[0].body).toEqual({ p: 'KRB' });
  });

  it('looks the knowledge-base version up once a minute, not on every question', async () => {
    const { calls, store } = fake(() => [{ version: 'v1', chunk_count: 142, embedder: 'gemini:x:768' }]);
    await store.chunkStats(); await store.chunkStats(); await store.chunkStats();
    expect(calls).toHaveLength(1);
    expect(await store.chunkStats()).toEqual({ count: 142, version: 'v1', embedder: 'gemini:x:768' });
  });

  it('reports an empty knowledge base as zero chunks rather than failing', async () => {
    const { store } = fake(() => []);
    expect(await store.chunkStats()).toEqual({ count: 0, version: '' });
  });

  it('asks the FAQ cache function with the normalised question and the version', async () => {
    const { calls, store } = fake(() => [{ answer: { reply: 'x' }, similarity: 0.97, exact: false }]);
    const hit = await store.cacheGet('How long does a REFUND take?', [0.5], 0.93, 'v1');
    expect(calls[0].body).toMatchObject({ norm_key: 'how long does a refund take', query_embedding: [0.5], threshold: 0.93, v: 'v1' });
    expect(hit).toEqual({ answer: { reply: 'x' }, similarity: 0.97, exact: false });
  });

  it('maps a chunk row with nulls to a clean chunk', () => {
    const c = toChunk(row({ topic: null, superseded_by: null, conflicts_with: [], price: '8999' }) as never);
    expect(c.topic).toBeUndefined();
    expect(c.supersededBy).toBeUndefined();
    expect(c.conflictsWith).toBeUndefined();
    expect(c.price).toBe(8999);
  });
});

describe('ingest', () => {
  it('upserts chunks in small batches, removes stale ones, records the version and embedder, and clears old cache entries', async () => {
    const corpus = buildCorpus(loadDocs(), products);
    const { calls, rest } = fake((c) => (c.url.pathname.endsWith('/kb_chunks') && c.method === 'GET' ? [{ id: 'OLD-1' }, { id: corpus.chunks[0].id }] : undefined));
    const vectors = corpus.chunks.map(() => new Array(768).fill(0.123456789));
    const r = await ingestCorpus(rest, corpus, vectors, 'gemini:test:768');
    expect(r).toMatchObject({ upserted: corpus.chunks.length, removed: 1, version: corpus.version });

    const chunkWrites = calls.filter((c) => c.method === 'POST' && c.url.pathname.endsWith('/kb_chunks'));
    expect(chunkWrites.length).toBe(Math.ceil(corpus.chunks.length / 25));
    expect(chunkWrites.every((c) => c.body.length <= 25)).toBe(true);
    const sent = chunkWrites.flatMap((c) => c.body);
    expect(sent).toHaveLength(corpus.chunks.length);
    expect(sent[0].embedding[0]).toBe(0.123457); // trimmed to 6 decimals
    expect(sent.find((x: any) => x.id === 'P2').rule_issues).toContain('damaged');
    expect(sent.find((x: any) => x.id === 'P1b').superseded_by).toBe('P2');

    const del = calls.filter((c) => c.method === 'DELETE');
    expect(del.map((c) => decodeURIComponent(c.url.search))).toEqual(expect.arrayContaining(['?id=in.("OLD-1")', `?version=neq.${corpus.version}`]));
    const meta = calls.find((c) => c.url.pathname.endsWith('/kb_meta'))!;
    expect(meta.body).toMatchObject({ id: 1, version: corpus.version, chunk_count: corpus.chunks.length, embedder: 'gemini:test:768' });
  });

  it('writes chunks without a vector when there is no embedding, so keyword search still works', async () => {
    const corpus = buildCorpus(loadDocs(), products);
    const { calls, rest } = fake((c) => (c.method === 'GET' ? [] : undefined));
    await ingestCorpus(rest, corpus, corpus.chunks.map(() => undefined), 'none');
    expect(calls.find((c) => c.method === 'POST')!.body[0].embedding).toBeNull();
  });
});

import { keyProblem } from '../src/runtime.js';
describe('keyProblem', () => {
  const jwt = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.sig`;
  it('flags the public key, in either format, and accepts the service key', () => {
    expect(keyProblem(jwt('anon'))).toMatch(/public/);
    expect(keyProblem('sb_publishable_abc')).toMatch(/public/);
    expect(keyProblem(jwt('service_role'))).toBeUndefined();
    expect(keyProblem('sb_secret_abc')).toBeUndefined();
  });
});
