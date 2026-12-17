// Re-creates the 19 demo orders relative to the current time:  npm run seed
// (The deployed site also does this by itself when the demo panel is opened and the orders are older than 30 minutes.)
import { loadDotEnv } from '../src/node/env.js';
import { readConfig } from '../src/config.js';
import { Rest, SupabaseStore } from '../src/store/supabase.js';
import { Catalogue } from '../src/shop/catalogue.js';
import { refreshDemoOrders } from '../src/shop/demo.js';
import { products } from '../src/data.js';

loadDotEnv();
const cfg = readConfig(process.env);
if (!cfg.supabase) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env first.'); process.exit(1); }
const r = await refreshDemoOrders(new SupabaseStore(new Rest(cfg.supabase)), new Catalogue(products), new Date(), true);
console.log(`Demo orders written (KRB-10001 to KRB-10019) at ${r.seededAt}.`);
