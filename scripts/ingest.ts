// Chunks the policy documents and the catalogue, embeds them, and writes everything to Supabase.
// Run after the migration, and again whenever a document in data/ changes:  npm run ingest
import { buildCorpus, embedAll } from '../src/rag/ingest.js';
import { loadDocs } from '../src/node/load.js';
import { loadDotEnv } from '../src/node/env.js';
import { readConfig } from '../src/config.js';
import { makeEmbedder } from '../src/runtime.js';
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
const vectors = await embedAll(corpus.chunks, embedder);

const rest = new Rest(cfg.supabase);
const r = await ingestCorpus(rest, corpus, vectors, embedder.name);
console.log(`Done: ${r.upserted} chunks written, ${r.removed} stale removed.`);
