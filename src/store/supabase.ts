import type { Chunk, Order, SupportRequest, Ticket, User } from '../types.js';
import type { CaseState } from '../support/types.js';
import type { CacheHit, ChunkHit, SearchQuery, Store } from './types.js';
import { normalizeQuery } from '../util/text.js';

export interface SupabaseConfig {
  url: string;
  /** The service-role (or "secret") key. It lives only in the Worker's secrets and never reaches the browser. */
  serviceKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class StoreError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

/** A small PostgREST client. No SDK: the Worker bundle stays tiny and every request shape is testable with a fake fetch. */
export class Rest {
  private base: string;
  constructor(private cfg: SupabaseConfig) { this.base = cfg.url.replace(/\/+$/, '') + '/rest/v1'; }

  private headers(extra: Record<string, string> = {}) {
    const h: Record<string, string> = { apikey: this.cfg.serviceKey, 'content-type': 'application/json', ...extra };
    // Legacy keys are JWTs and also go in Authorization. The newer "secret" keys are not JWTs and must only be sent as `apikey`.
    if (this.cfg.serviceKey.startsWith('eyJ')) h.authorization = `Bearer ${this.cfg.serviceKey}`;
    return h;
  }

  async request<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
    const f = this.cfg.fetch ?? fetch;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.cfg.timeoutMs ?? 6000);
    try {
      const res = await f(`${this.base}/${path}`, { method, headers: this.headers(extra), body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
      const text = await res.text();
      if (!res.ok) throw new StoreError(`Supabase ${res.status} on ${method} ${path.split('?')[0]}: ${text.slice(0, 200)}`, res.status);
      return (text ? JSON.parse(text) : undefined) as T;
    } catch (e) {
      if (e instanceof StoreError) throw e;
      throw new StoreError(`Supabase request failed: ${(e as Error).name === 'AbortError' ? 'timed out' : (e as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  select<T>(table: string, params: Record<string, string>): Promise<T[]> { return this.request('GET', `${table}?${new URLSearchParams(params)}`); }
  upsert(table: string, rows: object | object[], onConflict = 'id'): Promise<void> {
    return this.request('POST', `${table}?on_conflict=${onConflict}`, rows, { prefer: 'resolution=merge-duplicates,return=minimal' });
  }
  rpc<T>(fn: string, args: object): Promise<T> { return this.request('POST', `rpc/${fn}`, args); }
  delete(table: string, params: Record<string, string>): Promise<void> {
    return this.request('DELETE', `${table}?${new URLSearchParams(params)}`, undefined, { prefer: 'return=minimal' });
  }
}

interface ChunkRow {
  id: string; doc_id: string; doc_title: string; kind: Chunk['kind']; topic: string | null; title: string; text: string; effective: string;
  rule: Chunk['rule'] | null; superseded_by: string | null; conflicts_with: string[] | null; product_id: string | null; price: number | string | null;
}
interface HitRow extends ChunkRow { dense: number | null; lex: number | null; fused: number }

const COLUMNS = 'id,doc_id,doc_title,kind,topic,title,text,effective,rule,superseded_by,conflicts_with,product_id,price';
const SAFE_ID = /^[\w#:.\-]+$/;
const ORDER_ID = /^[A-Z]{2,4}-\d{3,6}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;
const USER_ID = /^[A-Za-z0-9_-]{8,64}$/;
const quoteList = (ids: string[]) => `(${ids.map((i) => `"${i}"`).join(',')})`;

export const toChunk = (r: ChunkRow): Chunk => ({
  id: r.id, docId: r.doc_id, docTitle: r.doc_title, kind: r.kind, topic: r.topic ?? undefined, title: r.title, text: r.text, effective: r.effective,
  rule: r.rule ?? undefined, supersededBy: r.superseded_by ?? undefined, conflictsWith: r.conflicts_with?.length ? r.conflicts_with : undefined,
  productId: r.product_id ?? undefined, price: r.price === null || r.price === undefined ? undefined : Number(r.price),
});

/** Postgres + pgvector through Supabase's REST API. The heavy retrieval work (vector search, full-text, rank fusion) happens in SQL. */
export class SupabaseStore implements Store {
  readonly kind = 'supabase' as const;
  private stats?: { at: number; v: { count: number; version: string; embedder?: string } };

  constructor(readonly rest: Rest) {}

  async searchChunks(q: SearchQuery): Promise<ChunkHit[]> {
    const rows = await this.rest.rpc<HitRow[]>('hybrid_search', {
      query_text: q.text, query_embedding: q.embedding ?? null, match_count: q.k, kinds: q.kinds ?? null, max_price: q.maxPrice ?? null,
    });
    return rows.map((r) => ({ chunk: toChunk(r), dense: r.dense ?? undefined, lex: r.lex ?? undefined, fused: Number(r.fused) }));
  }

  async rulesForIssue(issue: string): Promise<Chunk[]> {
    if (!/^[a-z_]+$/.test(issue)) return [];
    const rows = await this.rest.select<ChunkRow>('kb_chunks', { select: COLUMNS, kind: 'eq.policy', rule: 'not.is.null', rule_issues: `ov.{${issue},*}` });
    return rows.map(toChunk);
  }

  async getChunks(ids: string[]): Promise<Chunk[]> {
    const safe = ids.filter((i) => SAFE_ID.test(i));
    if (!safe.length) return [];
    return (await this.rest.select<ChunkRow>('kb_chunks', { select: COLUMNS, id: `in.${quoteList(safe)}` })).map(toChunk);
  }

  async chunksByTopic(topic: string): Promise<Chunk[]> {
    return (await this.rest.select<ChunkRow>('kb_chunks', { select: COLUMNS, topic: `eq.${topic}` })).map(toChunk);
  }

  async chunkStats() {
    // The version only changes when someone runs `npm run ingest`, so one lookup a minute is plenty.
    if (this.stats && Date.now() - this.stats.at < 60_000) return this.stats.v;
    const rows = await this.rest.select<{ version: string; chunk_count: number; embedder: string }>('kb_meta', { select: 'version,chunk_count,embedder', id: 'eq.1' });
    const v = rows[0] ? { count: rows[0].chunk_count, version: rows[0].version, embedder: rows[0].embedder } : { count: 0, version: '' };
    this.stats = { at: Date.now(), v };
    return v;
  }

  async cacheGet(question: string, embedding: number[] | undefined, threshold: number, version: string): Promise<CacheHit | null> {
    const rows = await this.rest.rpc<{ answer: unknown; similarity: number; exact: boolean }[]>('match_faq_cache', {
      norm_key: normalizeQuery(question), query_embedding: embedding ?? null, threshold, v: version,
    });
    return rows[0] ? { answer: rows[0].answer, similarity: Number(rows[0].similarity), exact: rows[0].exact } : null;
  }

  async cachePut(question: string, embedding: number[] | undefined, answer: unknown, version: string) {
    await this.rest.upsert('faq_cache', { key: normalizeQuery(question), question: question.slice(0, 300), embedding: embedding ?? null, answer, version }, 'key');
  }

  async getSession(id: string): Promise<CaseState | null> {
    if (!SESSION_ID.test(id)) return null;
    const rows = await this.rest.select<{ data: CaseState }>('sessions', { select: 'data', id: `eq.${id}` });
    return rows[0]?.data ?? null;
  }
  async putSession(state: CaseState) {
    await this.rest.upsert('sessions', { id: state.sessionId, data: state, updated_at: new Date().toISOString() });
  }

  async getOrder(id: string): Promise<Order | null> {
    const key = id.toUpperCase();
    if (!ORDER_ID.test(key)) return null;
    const rows = await this.rest.select<{ data: Order }>('orders', { select: 'data', id: `eq.${key}` });
    return rows[0]?.data ?? null;
  }
  /** The whole order is kept as JSON, and the columns people look at in the Supabase table editor are filled in next to it. */
  private orderRow(o: Order) {
    return { id: o.id.toUpperCase(), data: o, user_id: o.userId ?? null, customer_email: o.customer.email.toLowerCase(), status: o.status, total: o.total, updated_at: new Date().toISOString() };
  }
  async putOrder(order: Order) { await this.rest.upsert('orders', this.orderRow(order)); }
  async putOrders(orders: Order[]) { if (orders.length) await this.rest.upsert('orders', orders.map((o) => this.orderRow(o))); }
  async listOrders(limit = 50) {
    return (await this.rest.select<{ data: Order }>('orders', { select: 'data', order: 'updated_at.desc', limit: String(limit) })).map((r) => r.data);
  }

  async listOrdersForUser(userId: string, limit = 50) {
    if (!USER_ID.test(userId)) return [];
    return (await this.rest.select<{ data: Order }>('orders', { select: 'data', user_id: `eq.${userId}`, order: 'updated_at.desc', limit: String(limit) })).map((r) => r.data);
  }

  async createUser(user: User): Promise<boolean> {
    try {
      await this.rest.request('POST', 'users', { id: user.id, email: user.email.toLowerCase(), data: user, created_at: user.createdAt }, { prefer: 'return=minimal' });
      return true;
    } catch (e) {
      if (e instanceof StoreError && e.status === 409) return false; // the unique index on email
      throw e;
    }
  }
  async updateUser(user: User) {
    if (!USER_ID.test(user.id)) return;
    await this.rest.request('PATCH', `users?id=eq.${user.id}`, { data: user }, { prefer: 'return=minimal' });
  }
  async getUser(id: string): Promise<User | null> {
    if (!USER_ID.test(id)) return null;
    return (await this.rest.select<{ data: User }>('users', { select: 'data', id: `eq.${id}` }))[0]?.data ?? null;
  }
  async getUserByEmail(email: string): Promise<User | null> {
    return (await this.rest.select<{ data: User }>('users', { select: 'data', email: `eq.${email.trim().toLowerCase()}` }))[0]?.data ?? null;
  }

  async kvGet<T>(key: string): Promise<T | null> {
    const rows = await this.rest.select<{ value: T }>('kv', { select: 'value', key: `eq.${key}` });
    return rows[0]?.value ?? null;
  }
  async kvPut(key: string, value: unknown) {
    await this.rest.upsert('kv', { key, value, updated_at: new Date().toISOString() }, 'key');
  }

  async nextId(prefix: string): Promise<string> { return this.rest.rpc<string>('next_id', { p: prefix }); }
  async putRequest(r: SupportRequest) { await this.rest.upsert('requests', { id: r.id, data: r }); }
  // Tickets keep everything in the data column, so no migration is needed: the owner and the sort come out of the JSON.
  async putTicket(t: Ticket) { await this.rest.upsert('tickets', { id: t.id, data: t }); }
  async getTicket(id: string): Promise<Ticket | null> {
    if (!SAFE_ID.test(id)) return null;
    return (await this.rest.select<{ data: Ticket }>('tickets', { select: 'data', id: `eq.${id}` }))[0]?.data ?? null;
  }
  async listTickets(limit = 50) {
    return (await this.rest.select<{ data: Ticket }>('tickets', { select: 'data', order: 'data->>updatedAt.desc.nullslast,created_at.desc', limit: String(limit) })).map((r) => r.data);
  }
  async listTicketsForUser(userId: string, limit = 50) {
    if (!USER_ID.test(userId)) return [];
    return (await this.rest.select<{ data: Ticket }>('tickets', { select: 'data', 'data->>userId': `eq.${userId}`, order: 'data->>updatedAt.desc.nullslast,created_at.desc', limit: String(limit) })).map((r) => r.data);
  }
  async listRequests(limit = 50) { return (await this.rest.select<{ data: SupportRequest }>('requests', { select: 'data', order: 'created_at.desc', limit: String(limit) })).map((r) => r.data); }
}
