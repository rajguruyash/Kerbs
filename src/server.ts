// Local server: `npm run dev`. With SUPABASE_URL set it uses the real database, otherwise it runs fully in memory and offline.
import path from 'node:path';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { loadDotEnv } from './node/env.js';
import { createMemoryApp } from './node/bootstrap.js';
import { buildSupabaseRuntime, cachedRuntime, type Runtime } from './runtime.js';
import { ROOT } from './node/load.js';

loadDotEnv();
const cfg = readConfig(process.env);

const getRuntime = cachedRuntime(async (): Promise<Runtime> => {
  if (cfg.supabase) return buildSupabaseRuntime(cfg);
  const m = await createMemoryApp({ gemini: cfg.gemini });
  return { agent: m.agent, deps: m.deps, mode: m.mode, warnings: m.warnings };
}, 24 * 3_600_000);

const api = createApp({ runtime: () => getRuntime(), config: () => cfg });
const app = new Hono();
app.route('/', api);
app.use('*', serveStatic({ root: path.relative(process.cwd(), path.join(ROOT, 'public')) || '.' }));

const rt = await getRuntime();
serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  console.log(`Kerb is running at http://localhost:${info.port}`);
  console.log(`  store: ${rt.mode.store} | model: ${rt.mode.llm} | embeddings: ${rt.mode.embedder} | chunks: ${rt.mode.chunks}`);
  for (const w of rt.warnings) console.log(`  warning: ${w}`);
});
