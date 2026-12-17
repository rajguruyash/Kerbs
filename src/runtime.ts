import type { Embedder, LLM } from './llm/types.js';
import { ProviderError } from './llm/types.js';
import { GeminiEmbedder, GeminiLLM } from './llm/gemini.js';
import { LocalEmbedder, NoLLM } from './llm/offline.js';
import { Rest, SupabaseStore } from './store/supabase.js';
import { Retriever } from './rag/retriever.js';
import { Catalogue } from './shop/catalogue.js';
import { SupportAgent } from './support/agent.js';
import type { AgentDeps } from './support/deps.js';
import type { Config } from './config.js';
import { products, serviceability } from './data.js';

export interface RuntimeMode {
  store: 'memory' | 'supabase';
  llm: string;
  embedder: string;
  /** false when the stored vectors came from a different embedding model: retrieval then uses keywords only. */
  denseSearch: boolean;
  kbVersion: string;
  chunks: number;
}

export interface Runtime {
  agent: SupportAgent;
  deps: AgentDeps;
  mode: RuntimeMode;
  /** Things the owner should fix (empty knowledge base, mismatched embedder). Shown by /api/health, never to customers. */
  warnings: string[];
}

export const makeLlm = (cfg: Config): LLM => (cfg.gemini ? new GeminiLLM(cfg.gemini) : new NoLLM());
export const makeEmbedder = (cfg: Config): Embedder => (cfg.gemini ? new GeminiEmbedder(cfg.gemini) : new LocalEmbedder());

/** Stand-in used when the stored vectors cannot be searched with the configured model: callers fall back to keyword search. */
class DisabledEmbedder implements Embedder {
  readonly dim = 768;
  constructor(readonly name: string) {}
  async embed(): Promise<number[][]> { throw new ProviderError('dense search disabled: embedder mismatch'); }
}

/** The public (anon / publishable) key reads nothing and writes nothing here (RLS has no policies), which looks like an empty database. */
export function keyProblem(key: string): string | undefined {
  let role: unknown;
  try { role = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch { /* not a JWT: a new-style key */ }
  if (key.startsWith('sb_publishable_') || role === 'anon') return 'SUPABASE_SERVICE_ROLE_KEY holds the public (anon/publishable) key. Use the service_role (or "secret") key from Supabase → Project settings → API.';
  return undefined;
}

export async function buildSupabaseRuntime(cfg: Config, now?: () => Date): Promise<Runtime> {
  if (!cfg.supabase) throw new Error('Supabase is not configured (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).');
  const store = new SupabaseStore(new Rest(cfg.supabase));
  const llm = makeLlm(cfg);
  let embedder = makeEmbedder(cfg);
  const warnings: string[] = [];
  const stats = await store.chunkStats();
  let dense = true;
  if (!stats.count) warnings.push('The knowledge base is empty. Run `npm run ingest`.');
  else if (stats.embedder && stats.embedder !== embedder.name) {
    dense = false;
    warnings.push(`Stored vectors were made by "${stats.embedder}" but this deployment embeds queries with "${embedder.name}". Vector search is off until you re-run \`npm run ingest\` with the same settings.`);
    embedder = new DisabledEmbedder(embedder.name);
  }
  const bad = keyProblem(cfg.supabase.serviceKey);
  if (bad) warnings.push(bad);
  try { await store.rest.select('users', { select: 'id', limit: '1' }); }
  catch (e) { warnings.push(`Accounts are not set up (${(e as Error).message.slice(0, 160)}). Run supabase/migrations/0002_accounts.sql in the Supabase SQL editor.`); }
  const catalogue = new Catalogue(products);
  const deps: AgentDeps = { store, retriever: new Retriever(store, embedder), llm, catalogue, serviceability, now };
  return {
    agent: new SupportAgent(deps), deps, warnings,
    mode: { store: 'supabase', llm: llm.name, embedder: stats.embedder ?? embedder.name, denseSearch: dense, kbVersion: stats.version, chunks: stats.count },
  };
}

/** A runtime is rebuilt every few minutes so a fresh `npm run ingest` is picked up without a redeploy. */
export function cachedRuntime(build: () => Promise<Runtime>, ttlMs = 5 * 60_000): () => Promise<Runtime> {
  let cur: { at: number; p: Promise<Runtime> } | undefined;
  return () => {
    if (!cur || Date.now() - cur.at > ttlMs) {
      const p = build();
      cur = { at: Date.now(), p };
      p.catch(() => { if (cur?.p === p) cur = undefined; }); // do not cache a failure
    }
    return cur.p;
  };
}
