import type { Chunk, Order, SupportRequest, Ticket, User } from '../types.js';
import type { CaseState } from '../support/types.js';
import type { CacheHit, ChunkHit, SearchQuery, Store } from './types.js';
import { BM25 } from './bm25.js';
import { cosine, normalizeQuery, tokenize } from '../util/text.js';

const RRF_K = 60;

/** In-process store. Same contract as the Supabase store, so every test of the agent also covers the real wiring. */
const byTouched = (a: Ticket, b: Ticket) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt);

export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  private bm25: BM25;
  private sessions = new Map<string, CaseState>();
  private orders = new Map<string, Order>();
  private users = new Map<string, User>();
  private tickets = new Map<string, Ticket>();
  private requests: SupportRequest[] = [];
  private cache = new Map<string, { question: string; embedding?: number[]; answer: unknown; version: string }>();
  // New orders continue after the demo orders (KRB-10001 to KRB-10019), exactly as the SQL counter does.
  private counters = new Map<string, number>([['KRB', 10099]]);
  private kv = new Map<string, unknown>();

  constructor(private chunks: Chunk[], private vectors: (number[] | undefined)[], private version: string, private embedderName?: string) {
    this.bm25 = new BM25(chunks.map((c) => tokenize(`${c.docTitle} ${c.title} ${c.text}`)));
  }

  async searchChunks(q: SearchQuery): Promise<ChunkHit[]> {
    const ok = (c: Chunk) => (!q.kinds || q.kinds.includes(c.kind)) && !(q.maxPrice !== undefined && c.price !== undefined && c.price > q.maxPrice);
    const dense: { i: number; s: number }[] = [];
    if (q.embedding) {
      this.chunks.forEach((c, i) => { const v = this.vectors[i]; if (v && ok(c)) dense.push({ i, s: cosine(q.embedding!, v) }); });
      dense.sort((a, b) => b.s - a.s);
    }
    const lex = this.bm25.scores(tokenize(q.text)).map((s, i) => ({ i, s })).filter((x) => x.s > 0 && ok(this.chunks[x.i])).sort((a, b) => b.s - a.s);
    const fused = new Map<number, ChunkHit>();
    const bump = (i: number, rank: number, kind: 'dense' | 'lex', raw: number) => {
      const e = fused.get(i) ?? { chunk: this.chunks[i], fused: 0 };
      e.fused += 1 / (RRF_K + rank + 1);
      e[kind] = raw;
      fused.set(i, e);
    };
    dense.slice(0, 20).forEach((d, r) => bump(d.i, r, 'dense', d.s));
    lex.slice(0, 20).forEach((d, r) => bump(d.i, r, 'lex', d.s));
    return [...fused.values()].sort((a, b) => b.fused - a.fused).slice(0, q.k);
  }

  async rulesForIssue(issue: string): Promise<Chunk[]> {
    return this.chunks.filter((c) => c.kind === 'policy' && c.rule && (c.rule.issue.includes(issue) || c.rule.issue.includes('*')));
  }

  async getChunks(ids: string[]): Promise<Chunk[]> {
    const want = new Set(ids);
    return this.chunks.filter((c) => want.has(c.id));
  }

  async chunksByTopic(topic: string): Promise<Chunk[]> {
    return this.chunks.filter((c) => c.topic === topic);
  }

  async chunkStats() { return { count: this.chunks.length, version: this.version, embedder: this.embedderName }; }

  async kvGet<T>(key: string) { return (this.kv.has(key) ? structuredClone(this.kv.get(key)) : null) as T | null; }
  async kvPut(key: string, value: unknown) { this.kv.set(key, structuredClone(value)); }

  async cacheGet(question: string, embedding: number[] | undefined, threshold: number, version: string): Promise<CacheHit | null> {
    const exact = this.cache.get(normalizeQuery(question));
    if (exact && exact.version === version) return { answer: exact.answer, similarity: 1, exact: true };
    if (!embedding) return null;
    let best: CacheHit | null = null;
    for (const e of this.cache.values()) {
      if (e.version !== version || !e.embedding) continue;
      const s = cosine(embedding, e.embedding);
      if (s >= threshold && (!best || s > best.similarity)) best = { answer: e.answer, similarity: s, exact: false };
    }
    return best;
  }

  async cachePut(question: string, embedding: number[] | undefined, answer: unknown, version: string) {
    this.cache.set(normalizeQuery(question), { question, embedding, answer, version });
  }

  async getSession(id: string) { const s = this.sessions.get(id); return s ? structuredClone(s) : null; }
  async putSession(state: CaseState) { this.sessions.set(state.sessionId, structuredClone(state)); }

  async getOrder(id: string) { const o = this.orders.get(id.toUpperCase()); return o ? structuredClone(o) : null; }
  async putOrder(order: Order) { this.orders.set(order.id.toUpperCase(), structuredClone(order)); }
  async listOrders(limit = 50) { return [...this.orders.values()].slice(0, limit).map((o) => structuredClone(o)); }

  async listOrdersForUser(userId: string, limit = 50) {
    return [...this.orders.values()].filter((o) => o.userId === userId).sort((a, b) => b.placedAt.localeCompare(a.placedAt)).slice(0, limit).map((o) => structuredClone(o));
  }

  async createUser(user: User) {
    const email = user.email.toLowerCase();
    if ([...this.users.values()].some((u) => u.email === email)) return false;
    this.users.set(user.id, structuredClone({ ...user, email }));
    return true;
  }
  async updateUser(user: User) { if (this.users.has(user.id)) this.users.set(user.id, structuredClone(user)); }
  async getUser(id: string) { const u = this.users.get(id); return u ? structuredClone(u) : null; }
  async getUserByEmail(email: string) { const e = email.trim().toLowerCase(); const u = [...this.users.values()].find((x) => x.email === e); return u ? structuredClone(u) : null; }

  async nextId(prefix: string) {
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    return `${prefix}-${String(n).padStart(4, '0')}`;
  }
  async putRequest(r: SupportRequest) { this.requests.push(structuredClone(r)); }
  async putTicket(t: Ticket) { this.tickets.set(t.id, structuredClone(t)); }
  async getTicket(id: string) { const t = this.tickets.get(id); return t ? structuredClone(t) : null; }
  async listTickets(limit = 50) { return [...this.tickets.values()].sort(byTouched).slice(0, limit).map((t) => structuredClone(t)); }
  async listTicketsForUser(userId: string, limit = 50) { return [...this.tickets.values()].filter((t) => t.userId === userId).sort(byTouched).slice(0, limit).map((t) => structuredClone(t)); }
  async listRequests(limit = 50) { return this.requests.slice(-limit).map((r) => structuredClone(r)); }
}
