# Kerb: a sneaker store with a support assistant that reads your orders

A demo sneaker store ("Kerb", an original brand; every brand, pair, order and person is made up) with a support assistant in the
bottom-right corner. Customers create an account (email + password), place an order, and the order is saved to Supabase already
**delivered**. The assistant then answers from that order: it reads the signed-in customer's own orders, asks the right clarifying
questions, retrieves the relevant policies, resolves conflicting policies (or escalates), and recommends a resolution with citations.

Built for the "AI-Powered Intelligent Customer Support Assistant" assessment. No real payments.

## Run it on your computer

Needs Node 20 or newer.

```bash
cd kerb-store
npm install
npm start            # open http://localhost:3000
```

That is all. With no keys it runs **fully offline**: the data lives in memory (so accounts and orders vanish when you stop the
server), embeddings are local, and replies come from templates. Use another port with `PORT=3011 npm start`.

Then try it:

1. Click **Sign in** (top right) → **Create an account**. Any made-up email and an 8+ character password.
2. Open a pair, choose a size, **Add to bag**, open the bag, enter a pin code (try `560001`), press **Place demo order**.
3. The order shows as **Delivered** straight away (demo shortcut: delivery is fast-forwarded). Click **Ask Kerb about it** and say
   "the pair arrived damaged" or "I want to exchange for a size 10". The assistant already knows the order, so it never asks for an
   email. With several orders it lists them and asks which one.
4. Not signed in? The nineteen fictional demo orders (page **Your orders**, `KRB-10001` and up) open with an order ID plus the email or the
   last 4 digits of the phone shown there.

## Connect Supabase (so accounts and orders are kept)

1. In the Supabase dashboard open **SQL editor** and run, in this order, the whole of:
   `supabase/migrations/0001_init.sql`, then `supabase/migrations/0002_accounts.sql`.
2. Open **Project settings → API**. Copy the **service_role** (or "secret") key. It is a password: it goes only in `.env`, never in
   chat, git or the browser.
3. `cp .env.example .env` if you have no `.env` yet, then set:
   ```
   SUPABASE_URL=https://pcpbwyghqqfowmyusprd.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<the key from step 2>
   SESSION_SECRET=<any long random string, e.g. the output of: openssl rand -hex 32>
   ```
4. Load the policies into the database, then check everything:
   ```bash
   npm run ingest      # chunks + embeds the policies into Supabase
   npm run doctor      # checks Supabase, accounts, the knowledge base, and Gemini if a key is set
   npm start
   ```
Orders now appear in the Supabase **Table editor** (`orders`: id, user_id, customer_email, status, total, plus the full record in `data`;
accounts in `users`). The assistant reads exactly these rows.

## Add Gemini (optional, free tier)

Get a key at https://aistudio.google.com/apikey and set `GEMINI_API_KEY` in `.env`. Model names change often: run `npm run doctor`
and adjust `GEMINI_MODEL_*` if it reports one as unknown. Without a key the assistant still works, using rules and templates.

## Deploy (Cloudflare Workers)

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GEMINI_API_KEY      # optional
npm run deploy                              # builds the site assets, then wrangler deploy
```

## Commands

| Command | What it does |
|---|---|
| `npm test` | 188 tests: policy engine, retrieval, agent conversations, accounts and orders, the Supabase client, the SQL on a real Postgres (PGlite) |
| `npm run typecheck` | strict TypeScript |
| `npm run check:data` | validates the policy dataset (ids, dates, supersession, conflicts) |
| `npm run eval` | retrieval quality on a labelled question set |
| `npm run build:site` | redraws the product art (`public/art`) and rebuilds `public/policies.json` |

## How the pieces fit

```
browser (vanilla JS, hash routes) ── /api/* ──► Hono app (Node locally, Cloudflare Worker deployed)
   login cookie (httpOnly, signed, 30 days)         │
                                                    ├─ auth: PBKDF2-SHA256 hashes, HMAC-signed cookie, same-origin check
                                                    ├─ checkout: signed-in only, order saved to the account, marked delivered
                                                    └─ assistant: extract → case state → retrieve policies (vector + keyword,
                                                       fused, re-ranked) → deterministic policy engine → guarded reply
Store = Supabase (Postgres + pgvector, through PostgREST)  or  in-memory (offline / tests)
```

- **Who owns an order:** an order placed from an account belongs to it. Only that signed-in account can open it, in chat or by
  lookup; nobody else can, even with its email. Orders without an account (the demo orders) open with email or phone proof.
  Signing in or out starts a new conversation, so nothing carries from one person to the next.
- **Delivered by default:** a new order gets a compressed real timeline (placed, verified, confirmed, dispatched, delivered, all within
  the last 45 minutes), so return, exchange and damage rules apply to it immediately.
- **Policy conflicts:** newer replaces older where the documents say so (`supersededBy`); the one real same-day conflict and the
  equal-scope case are disclosed to the customer and escalated to a ticket. The model never decides a remedy; it only phrases what the
  engine allowed, and its output is checked (citations exist, numbers and IDs come from the order, no promised remedy that was denied).

## Honest limits

- Product pictures are generated illustrations (six angles each), not photographs. `Product.images` takes your own licensed photos.
- Not yet run against a real Supabase project, a real Gemini key, or a real Cloudflare deploy: everything above was tested locally,
  with Supabase's SQL tested on an in-process Postgres and its HTTP calls tested with a fake `fetch`.
- In memory mode there is no password reset and nothing persists. With Supabase there is still no email verification or reset flow.
- `docs/ARCHITECTURE.md` and a generated `docs/DEMO.md` of scripted scenarios still need writing for the new store.

## Time and tools

AI tool used: Claude Code (this whole project). Time taken: fill in your own figure.
