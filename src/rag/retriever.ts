import type { ChunkKind, RetrievedChunk } from '../types.js';
import type { Embedder } from '../llm/types.js';
import type { Store } from '../store/types.js';
import { parseBudget } from '../util/budget.js';
import { cleanQuery, normalizeQuery } from '../util/text.js';
import { rerank } from './rerank.js';

export interface RetrieveOpts {
  k?: number;
  kinds?: ChunkKind[];
  maxPrice?: number;
  queryVector?: number[];
  issue?: string;
}

/**
 * 1. embed the question (cached; if the provider is down, the search degrades to keywords only)
 * 2. hybrid search in the store: dense + keyword, fused with reciprocal-rank fusion
 * 3. re-rank with coverage, intent and freshness features
 */
export class Retriever {
  private memo = new Map<string, number[]>();
  constructor(private store: Store, private embedder: Embedder) {}

  /** Never throws: no embedding simply means keyword-only retrieval. */
  async embedQuery(q: string): Promise<number[] | undefined> {
    q = cleanQuery(q) || q;
    const key = normalizeQuery(q);
    const hit = this.memo.get(key);
    if (hit) return hit;
    try {
      const v = (await this.embedder.embed([q], 'query'))[0];
      if (this.memo.size > 300) this.memo.delete(this.memo.keys().next().value!);
      this.memo.set(key, v);
      return v;
    } catch {
      return undefined;
    }
  }

  async retrieve(query: string, opts: RetrieveOpts = {}): Promise<RetrievedChunk[]> {
    query = cleanQuery(query) || query;
    const embedding = opts.queryVector ?? (await this.embedQuery(query));
    const maxPrice = opts.maxPrice ?? parseBudget(query).max;
    const hits = await this.store.searchChunks({ text: query, embedding, k: 20, kinds: opts.kinds, maxPrice });
    return rerank(query, hits, { issue: opts.issue }).slice(0, opts.k ?? 6);
  }
}
