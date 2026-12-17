// Checks the pieces you set up, one by one, and says what to fix:  npm run doctor
import { loadDotEnv } from '../src/node/env.js';
import { readConfig } from '../src/config.js';
import { GeminiEmbedder, GeminiLLM } from '../src/llm/gemini.js';
import { Rest } from '../src/store/supabase.js';

loadDotEnv();
const cfg = readConfig(process.env);
let bad = 0;
const ok = (m: string) => console.log(`  ok    ${m}`);
const no = (m: string, fix: string) => { bad++; console.log(`  FAIL  ${m}\n        -> ${fix}`); };
const skip = (m: string) => console.log(`  skip  ${m}`);

console.log('Gemini');
if (!cfg.gemini) skip('GEMINI_API_KEY is not set: the assistant will use rules and templates only (still works, but answers are less fluent).');
else {
  try { const v = await new GeminiEmbedder(cfg.gemini).embed(['hello'], 'query'); ok(`embeddings: ${cfg.gemini.embedModel} returned ${v[0].length} numbers`); }
  catch (e) { no(`embeddings (${cfg.gemini.embedModel}): ${(e as Error).message}`, 'check the key, or set GEMINI_EMBED_MODEL to a model your key can use (list: https://ai.google.dev/gemini-api/docs/models)'); }
  for (const [tier, model] of [['small', cfg.gemini.modelSmall], ['large', cfg.gemini.modelLarge]] as const) {
    // A larger model can think for several seconds, so give it far longer than the app's own 8 s limit and report how long it took.
    try { const t0 = Date.now(); const t = await new GeminiLLM({ ...cfg.gemini, timeoutMs: 45_000 }).complete({ tier, system: 'Reply with one word.', user: 'Say ready.', maxTokens: 20 }); ok(`${tier} model ${model} answered: "${t.slice(0, 30)}" in ${((Date.now() - t0) / 1000).toFixed(1)} s`); }
    catch (e) { no(`${tier} model ${model}: ${(e as Error).message}`, `set GEMINI_MODEL_${tier.toUpperCase()} to a model name from the AI Studio list`); }
  }
}

console.log('Supabase');
if (!cfg.supabase) no('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set', 'copy .env.example to .env and fill them in (Project settings, API)');
else {
  const rest = new Rest(cfg.supabase);
  try {
    const meta = await rest.select<{ version: string; chunk_count: number; embedder: string }>('kb_meta', { select: '*', id: 'eq.1' });
    if (!meta[0]) no('the tables exist but the knowledge base is empty', 'run: npm run ingest');
    else ok(`knowledge base: ${meta[0].chunk_count} chunks, embedded with ${meta[0].embedder}, version ${meta[0].version}`);
    if (meta[0] && cfg.gemini && !meta[0].embedder.startsWith('gemini')) no(`chunks were embedded with ${meta[0].embedder} but GEMINI_API_KEY is set`, 'run: npm run ingest (it will re-embed with Gemini)');
    const orders = await rest.select<{ id: string }>('orders', { select: 'id', limit: '1' });
    orders.length ? ok('demo orders are present') : no('no demo orders yet', 'run: npm run seed (or just open the site once)');
    try {
      await rest.select('users', { select: 'id', limit: '1' });
      await rest.select('orders', { select: 'user_id,status', limit: '1' });
      ok('accounts are set up (users table and order columns)');
    } catch { no('accounts are not set up', 'run supabase/migrations/0002_accounts.sql in the Supabase SQL editor'); }
    const hit = await rest.rpc<unknown[]>('hybrid_search', { query_text: 'refund', query_embedding: null, match_count: 3, kinds: null, max_price: null });
    hit.length ? ok('hybrid_search works') : no('hybrid_search returned nothing', 'run: npm run ingest');
  } catch (e) {
    no((e as Error).message, 'run supabase/migrations/0001_init.sql in the Supabase SQL editor, and check the URL and the service-role key');
  }
}
console.log(bad ? `\n${bad} problem${bad > 1 ? 's' : ''} to fix.` : '\nEverything checks out.');
process.exit(bad ? 1 : 0);
