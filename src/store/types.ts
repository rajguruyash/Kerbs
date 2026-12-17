import type { Chunk, ChunkKind, Order, SupportRequest, Ticket, User } from '../types.js';
import type { CaseState } from '../support/types.js';

export interface ChunkHit {
  chunk: Chunk;
  dense?: number; // cosine similarity, when the query had an embedding
  lex?: number; // keyword score (BM25 in memory, ts_rank in Postgres)
  fused: number; // reciprocal-rank fusion of the two lists
}

export interface SearchQuery {
  text: string;
  embedding?: number[]; // absent when no embedding provider is available: the search degrades to keyword only
  k: number;
  kinds?: ChunkKind[];
  maxPrice?: number;
}

export interface CacheHit { answer: unknown; similarity: number; exact: boolean }

/**
 * Everything the support agent reads and writes. Two implementations: an in-memory one (tests, local
 * development, offline demo) and Supabase (Postgres + pgvector) for the deployed site. The agent never knows which.
 */
export interface Store {
  readonly kind: 'memory' | 'supabase';

  // knowledge
  searchChunks(q: SearchQuery): Promise<ChunkHit[]>;
  /** Every policy rule written for an issue type (and the catch-all '*' rules). A filter, not a similarity search: a decision must see ALL its rules. */
  rulesForIssue(issue: string): Promise<Chunk[]>;
  getChunks(ids: string[]): Promise<Chunk[]>;
  chunksByTopic(topic: string): Promise<Chunk[]>;
  /** `embedder` is the model that produced the stored vectors: a query must be embedded by the same one. */
  chunkStats(): Promise<{ count: number; version: string; embedder?: string }>;

  // semantic FAQ cache
  cacheGet(question: string, embedding: number[] | undefined, threshold: number, version: string): Promise<CacheHit | null>;
  cachePut(question: string, embedding: number[] | undefined, answer: unknown, version: string): Promise<void>;

  // conversation state
  getSession(id: string): Promise<CaseState | null>;
  putSession(state: CaseState): Promise<void>;

  // shop data
  getOrder(id: string): Promise<Order | null>;
  putOrder(order: Order): Promise<void>;
  /** One round trip for many orders, where the store supports it. */
  putOrders?(orders: Order[]): Promise<void>;
  listOrders(limit?: number): Promise<Order[]>;
  /** Every order an account placed, newest first. This is what the assistant reads for a signed-in customer. */
  listOrdersForUser(userId: string, limit?: number): Promise<Order[]>;

  // accounts
  /** false when the email is already registered. */
  createUser(user: User): Promise<boolean>;
  getUser(id: string): Promise<User | null>;
  getUserByEmail(email: string): Promise<User | null>;
  /** Replace an existing account (used to make someone a support agent). */
  updateUser(user: User): Promise<void>;

  // small key-value area (the demo orders remember when they were last re-anchored to "now")
  kvGet<T>(key: string): Promise<T | null>;
  kvPut(key: string, value: unknown): Promise<void>;

  // records the agent creates
  nextId(prefix: string): Promise<string>;
  putRequest(r: SupportRequest): Promise<void>;
  /** Insert or replace by id. */
  putTicket(t: Ticket): Promise<void>;
  getTicket(id: string): Promise<Ticket | null>;
  /** Every ticket, most recently touched first. */
  listTickets(limit?: number): Promise<Ticket[]>;
  listTicketsForUser(userId: string, limit?: number): Promise<Ticket[]>;
  listRequests(limit?: number): Promise<SupportRequest[]>;
}
