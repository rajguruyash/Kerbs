import type { Chunk, RetrievedChunk } from '../types.js';
import type { LLM } from '../llm/types.js';
import type { Store } from '../store/types.js';
import type { Retriever } from '../rag/retriever.js';
import type { Catalogue } from '../shop/catalogue.js';
import type { ServiceabilityData } from '../shop/serviceability.js';
import type { ChatResponse, TraceRetrieved } from './types.js';

export interface AgentDeps {
  store: Store;
  retriever: Retriever;
  llm: LLM;
  catalogue: Catalogue;
  serviceability: ServiceabilityData;
  now?: () => Date;
}

export type Trace = ChatResponse['trace'];

export const bodyOf = (c: Pick<Chunk, 'text' | 'title'>) => (c.text.startsWith(c.title + '. ') ? c.text.slice(c.title.length + 2) : c.text);
export const round = (n: number) => Math.round(n * 1000) / 1000;
export const r2 = (n: number) => Math.round(n * 100) / 100;

/** Record what was retrieved, once per chunk, keeping the best score. Shown in the "How I decided" panel. */
export function addTrace(trace: Trace, got: RetrievedChunk[]) {
  for (const g of got) {
    const entry: TraceRetrieved = {
      id: g.chunk.id, doc: g.chunk.docTitle, score: round(g.rerank), coverage: round(g.coverage), vector: round(g.vectorScore), lexical: round(g.lexScore),
      why: g.why, stale: !!g.chunk.supersededBy, conflict: !!g.chunk.conflictsWith?.length,
    };
    const prev = trace.retrieved.find((r) => r.id === entry.id);
    if (!prev) trace.retrieved.push(entry); else if (entry.score > prev.score) Object.assign(prev, entry);
  }
  trace.retrieved.sort((a, b) => b.score - a.score);
}
