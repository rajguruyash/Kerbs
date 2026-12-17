// Cloudflare Worker entry. Static files in public/ are served by Workers Assets before this code runs;
// only /api/* reaches it (see run_worker_first in wrangler.jsonc).
import { createApp } from './app.js';
import { readConfig, type EnvVars } from './config.js';
import { buildSupabaseRuntime, cachedRuntime, type Runtime } from './runtime.js';

const runtimes = new Map<string, () => Promise<Runtime>>();

/** One cached runtime per distinct configuration, kept for the life of the isolate. */
function runtimeFor(env: EnvVars): Promise<Runtime> {
  const cfg = readConfig(env);
  const key = [cfg.supabase?.url, cfg.supabase?.serviceKey, cfg.gemini?.apiKey, cfg.gemini?.modelSmall, cfg.gemini?.modelLarge, cfg.gemini?.embedModel].join('|');
  let get = runtimes.get(key);
  if (!get) { get = cachedRuntime(() => buildSupabaseRuntime(cfg)); runtimes.set(key, get); }
  return get();
}

export default createApp({
  runtime: (env) => runtimeFor(env as EnvVars),
  config: (env) => readConfig(env as EnvVars),
});
