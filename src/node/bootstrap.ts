import fs from 'node:fs';
import path from 'node:path';
import type { Embedder, LLM } from '../llm/types.js';
import { LocalEmbedder, NoLLM } from '../llm/offline.js';
import { GeminiEmbedder, GeminiLLM, type GeminiConfig } from '../llm/gemini.js';
import { buildCorpus, embedAll, type Corpus } from '../rag/ingest.js';
import { ProviderError } from '../llm/types.js';
import { MemoryStore } from '../store/memory.js';
import { Retriever } from '../rag/retriever.js';
import { Catalogue } from '../shop/catalogue.js';
import { seedOrders } from '../shop/orders.js';
import { SupportAgent } from '../support/agent.js';
import type { AgentDeps } from '../support/deps.js';
import type { RuntimeMode } from '../runtime.js';
import { products, serviceability } from '../data.js';
import { loadDocs, ROOT } from './load.js';
import type { DocFile } from '../rag/ingest.js';

export interface MemoryAppOptions {
  /** Freeze the clock (tests, the generated demo). Leave out for a live clock. */
  now?: Date;
  /** Use these policy documents instead of the ones in data/ (tests that remove or change a policy). */
  docs?: DocFile[];
  llm?: LLM;
  embedder?: Embedder;
  /** Use Gemini for the language model and embeddings while keeping the data in memory (local development with a key). */
  gemini?: GeminiConfig;
}

/**
 * The free Gemini tier counts every text in a batch as a request (about 100 a minute), so embedding all the policies at once
 * is refused with a 429. Do it a few at a time, pause between batches and wait out a 429, as `npm run ingest` does.
 */
async function embedPaced(corpus: Corpus, embedder: Embedder): Promise<number[][]> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const BATCH = 20;
  const out: number[][] = [];
  console.log(`Embedding ${corpus.chunks.length} policy sections with ${embedder.name} (once; the result is kept in data/.cache)...`);
  for (let i = 0; i < corpus.chunks.length; i += BATCH) {
    for (let attempt = 1; ; attempt++) {
      try { out.push(...(await embedAll(corpus.chunks.slice(i, i + BATCH), embedder, BATCH))); break; }
      catch (e) {
        if (!(e instanceof ProviderError && e.status === 429) || attempt >= 6) throw e;
        await sleep(30_000);
      }
    }
    if (i + BATCH < corpus.chunks.length) await sleep(13_000);
  }
  return out;
}

/** Embedding 140 chunks on every restart would burn free-tier quota, so vectors are kept on disk per knowledge-base version. */
async function vectorsFor(corpus: Corpus, embedder: Embedder): Promise<number[][]> {
  if (embedder instanceof LocalEmbedder) return embedAll(corpus.chunks, embedder);
  const file = path.join(ROOT, 'data', '.cache', `vectors-${corpus.version}-${embedder.name.replace(/[^\w.-]/g, '_')}.json`);
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as number[][]; } catch { /* not cached yet */ }
  const v = embedder.name.startsWith('gemini') ? await embedPaced(corpus, embedder) : await embedAll(corpus.chunks, embedder);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(v));
  return v;
}

/** The whole assistant running against an in-memory store: no database, and no network unless a Gemini key is given. */
export async function createMemoryApp(opts: MemoryAppOptions = {}) {
  const warnings: string[] = [];
  const corpus = buildCorpus(opts.docs ?? loadDocs(), products);
  if (corpus.problems.length) throw new Error('policy dataset has problems:\n' + corpus.problems.join('\n'));

  let embedder: Embedder = opts.embedder ?? (opts.gemini ? new GeminiEmbedder(opts.gemini) : new LocalEmbedder());
  let vectors: number[][];
  try {
    vectors = await vectorsFor(corpus, embedder);
  } catch (e) {
    if (opts.embedder) throw e;
    warnings.push(`Could not embed the policies with ${embedder.name} (${(e as Error).message.slice(0, 120)}). Using the local embedder instead.`);
    embedder = new LocalEmbedder();
    vectors = await vectorsFor(corpus, embedder);
  }
  const llm: LLM = opts.llm ?? (opts.gemini ? new GeminiLLM(opts.gemini) : new NoLLM());

  const store = new MemoryStore(corpus.chunks, vectors, corpus.version, embedder.name);
  const catalogue = new Catalogue(products);
  const seedAt = opts.now ?? new Date();
  for (const o of seedOrders(catalogue, seedAt)) await store.putOrder(o);
  await store.kvPut('demo-orders-seeded-at', { at: seedAt.toISOString() });

  const deps: AgentDeps = {
    store, retriever: new Retriever(store, embedder), llm, catalogue, serviceability,
    now: opts.now ? () => opts.now! : undefined,
  };
  const mode: RuntimeMode = { store: 'memory', llm: llm.name, embedder: embedder.name, denseSearch: true, kbVersion: corpus.version, chunks: corpus.chunks.length };
  return { agent: new SupportAgent(deps), deps, store, corpus, catalogue, embedder, mode, warnings };
}

export type MemoryApp = Awaited<ReturnType<typeof createMemoryApp>>;
