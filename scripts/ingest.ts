// Chunks the policy documents and the catalogue, embeds them, and writes everything to Supabase.
// Run after the migration, and again whenever a document in data/ changes:  npm run ingest
import { buildCorpus, embedAll } from '../src/rag/ingest.js';
import { loadDocs } from '../src/node/load.js';
import { loadDotEnv } from '../src/node/env.js';
import { readConfig } from '../src/config.js';
import { makeEmbedder } from '../src/runtime.js';
import { ProviderError } from '../src/llm/types.js';
import { Rest } from '../src/store/supabase.js';
import { ingestCorpus } from '../src/store/ingest.js';
import { products } from '../src/data.js';

loadDotEnv();
const cfg = readConfig(process.env);
if (!cfg.supabase) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env first (see .env.example).'); process.exit(1); }

const corpus = buildCorpus(loadDocs(), products);
if (corpus.problems.length) { console.error('The policy documents have problems:\n  ' + corpus.problems.join('\n  ')); process.exit(1); }
console.log(`Parsed ${corpus.chunks.length} chunks (${corpus.chunks.filter((c) => c.rule).length} with machine-readable rules). Version ${corpus.version}.`);
for (const c of corpus.conflicts) console.log(`  topic "${c.topic}" ${c.kind}: ${c.chunks.join(' vs ')}`);

const embedder = makeEmbedder(cfg);
console.log(`Embedding with ${embedder.name}${cfg.gemini ? '' : ' (no GEMINI_API_KEY set, so keyword search will do most of the work)'}...`);
// The free Gemini tier counts every text in a batch as a request (about 100 a minute), so embed a few at a time, pause between
// batches, and wait out a 429 instead of giving up. Re-running is safe: nothing is written until every vector is ready.
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const vectors: number[][] = [];
const BATCH = 20;
for (let i = 0; i < corpus.chunks.length; i += BATCH) {
  const part = corpus.chunks.slice(i, i + BATCH);
  for (let attempt = 1; ; attempt++) {
    try { vectors.push(...(await embedAll(part, embedder, BATCH))); break; }
    catch (e) {
      const rate = e instanceof ProviderError && e.status === 429;
      if (!rate || attempt >= 8) { console.error(`\nEmbedding failed: ${(e as Error).message}`); process.exit(1); }
      console.log(`  rate limited, waiting 30 s (try ${attempt} of 8)...`);
      await sleep(30_000);
    }
  }
  console.log(`  embedded ${Math.min(i + BATCH, corpus.chunks.length)} of ${corpus.chunks.length}`);
  if (embedder.name.startsWith('gemini') && i + BATCH < corpus.chunks.length) await sleep(13_000);
}

const rest = new Rest(cfg.supabase);
const r = await ingestCorpus(rest, corpus, vectors, embedder.name);
console.log(`Done: ${r.upserted} chunks written, ${r.removed} stale removed.`);
