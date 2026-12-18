# Kerb: a sneaker store with a policy-grounded support assistant

**What this is.** A demo sneaker store ("Kerb": an original brand; every pair, order and person is made up, no real payments) with a
customer-support assistant in the bottom-right corner. It was built for the *AI-Powered Intelligent Customer Support Assistant*
assessment. The assistant reads the customer's own order, asks only for what is missing, retrieves the relevant policy sections,
**resolves conflicting or superseded policies with deterministic code**, and recommends a resolution that cites the policies it used.
Nothing is registered (replacement, refund, exchange, cancellation, escalation) until the customer says yes.

- **Live demo:** https://kerbs.yash-rajguru.workers.dev (Cloudflare Workers + Supabase + Gemini; it runs whatever was last pushed to `main`)
- **Demo conversations with the engine's decisions:** [docs/DEMO.md](docs/DEMO.md) (regenerate with `npm run demo`, no keys needed)
- **Architecture notes:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

The assessment's acceptance scenario, in one line: a customer asks for a refund on a **damaged personalized** pair. The general damage
policy and the older custom-pair policy allow a refund; the newer *Kerb Custom: Damage Policy Update* says replacement only. The assistant
applies the update, offers a replacement, refuses the refund, explains why, and cites the policies. See [demo 2](#2-damaged-personalized-pair-with-conflicting-policies-the-critical-scenario).

---

## A. Run it (no keys needed)

Needs Node 20 or newer.

```bash
npm install
npm start            # http://localhost:3000   (PORT=3011 npm start for another port)
```

With no keys it runs **fully offline**: data lives in memory, embeddings are a local hash embedder, and replies are templates. The
decisions are identical to the model-assisted mode; only the wording is plainer. 19 demo orders are pre-loaded; open the chat (**Ask Kerb**, bottom right) and try:

| Say this | Order + email to give |
|---|---|
| "my shoes came damaged yesterday" | `KRB-10001` `aarav.mehta@example.com` (ordinary pair) |
| "I received my order yesterday and want a refund" | `KRB-10002` `diya.nair@example.com` (personalized pair: the conflict) |
| "damaged, the box is missing and I got the wrong size" | `KRB-10003` `rohan.kulkarni@example.com` (two pairs) |
| "can I swap for size 8" | `KRB-10004` `isha.kapoor@example.com` |
| "cancel my order" | `KRB-10007` `arjun.verma@example.com` |

You can also create an account (**Sign in → Create an account**, any made-up email and an 8+ character password), place a demo order (it
is saved as already *delivered*), and the assistant will know your orders without asking.

### Optional: Gemini (free tier)

Create a key at https://aistudio.google.com/apikey and put it in `.env` (copy `.env.example`; `.env` is git-ignored):

```
GEMINI_API_KEY=<your key>
```

Then `npm run doctor` checks the key and model names. Without a key everything still works.

### Optional: Supabase (so accounts, orders and tickets persist)

1. In the Supabase SQL editor run `supabase/migrations/0001_init.sql`, then `0002_accounts.sql`.
2. In `.env` set `SUPABASE_URL=<your project URL>`, `SUPABASE_SERVICE_ROLE_KEY=<the service_role key>` (a password: only ever in `.env` or Cloudflare secrets) and `SESSION_SECRET=<output of openssl rand -hex 32>`.
3. `npm run ingest` (chunks + embeds the policies), `npm run doctor`, `npm start`.
4. Staff: `npm run add-agent -- you@example.com "Your Name"` makes a support agent who can open the desk at `/#/desk`.

### Deploy (Cloudflare Workers)

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GEMINI_API_KEY      # optional
npm run deploy
```

### Commands

| Command | What it does |
|---|---|
| `npm test` | 266 tests (vitest), including `tests/assessment.test.ts`, which checks the assessment's ten situations by decision and policy reference |
| `npm run typecheck` | strict TypeScript, no emit |
| `npm run scenarios` | 42 messy-customer conversations (77 checks) (typos, slang, Hinglish, interruptions, injections) against the **real Gemini** key in `.env`, with in-memory data; also checks the engine's decisions |
| `npm run demo` | regenerates `docs/DEMO.md` offline and deterministically |
| `npm run check:data` | validates the policy dataset (rule JSON, ids, dates, supersession, topic conflicts) |
| `npm run eval` | retrieval quality on 40 labelled questions (hit@1 35/40, hit@3 39/40, hit@6 40/40; 5/5 off-topic questions abstained) |
| `npm run build:site` | rebuilds the product art and `public/policies.json` |

There is no linter configured; `npm run typecheck` (strict TypeScript) is the static check.

---

## B. Architecture

```
 Browser (vanilla JS, hash routes, DOM built with textContent only)
   |  /api/chat   /api/auth/*   /api/me/*   /api/staff/*
   v
 Hono app  (Node locally, Cloudflare Worker when deployed)   same-origin check, rate limits, signed httpOnly session cookie
   |
   v
 Support agent  (src/support/agent.ts)  one turn =
   1. extract      rules first (regex + typo-tolerant), small LLM adds structure when the message is long enough; both merged, zod-validated
   2. case state   order, issues, pending questions, asked counts, decisions, stage; restored from the session each turn
   3. slots        what is still missing? (order+proof, which pair, which problem, used/unworn ...) ask ONE thing, never twice
   4. retrieve     hybrid search over policy chunks (dense + keyword, fused with RRF) then re-rank; abstain when nothing is relevant
   5. decide       policy engine (src/policy/engine.ts): rules + facts from the order record -> allowed / denied / held, and WHY
   6. write        template, optionally rephrased by the large LLM; every model reply is checked by guards (src/support/guards.ts)
   7. act          registrations (replacement, refund, exchange, cancel, ticket) happen in code, only after an explicit "accept"
   |
   v
 Store: Supabase (Postgres + pgvector, via PostgREST)  or  in-memory (offline mode and tests)
```

| Part | Choice |
|---|---|
| Frontend | Vanilla JS ES modules, hash router, no build step for the app code |
| Backend | Hono on Node (local) and Cloudflare Workers (deployed); the same `createApp` runs in both |
| LLM | Google Gemini free tier. Small tier `gemini-3.5-flash-lite` (extraction, FAQ answers); large tier `gemini-3.8-flash` (wording of decisions). Names are config, not code. Optional: the app runs without a key |
| Embeddings | `gemini-embedding-001` at 768 dimensions, cached on disk (`data/.cache`, git-ignored) and in Supabase; falls back to a deterministic local hash embedder |
| Retrieval | One chunk per `##` section of `data/policies/*.md` and `data/kb/*.md`; dense + keyword (BM25 / Postgres FTS) fused by Reciprocal Rank Fusion; re-ranked on IDF coverage, title match, intent, freshness, supersession |
| Conflict resolution | Deterministic. Machine-readable rules are embedded in the policy documents as `<!-- rule: {...} -->`, validated at startup |
| Conversation state | `CaseState` per session (order, issues, asked slots, decisions, stage); chat history also kept per account |
| Storage | Supabase tables `users`, `orders`, `sessions`, `requests`, `tickets`, `kv`, `counters`, `kb_chunks`, `kb_meta`, `faq_cache`; or memory |

### How the layers stay separate

| Kind of information | Where it lives | Who may change it |
|---|---|---|
| What the customer **said** | `extract.ts` output, a claim | the customer (it is only a claim) |
| What the **order record** says (personalized? delivered when? how many pairs?) | `Order` + `buildFacts` | nobody in the conversation |
| **Policies** | markdown documents, retrieved as chunks, rules validated by zod | the policy authors |
| **Conversation state** | `CaseState` | the agent code |
| The **decision** (allowed, denied, held, which rule was applied, which were replaced) | `resolve()` in `src/policy/engine.ts` | code only; no model sees an undecided remedy |
| The **words** | template, optionally rephrased by the model | guards reject anything that contradicts the decision |

When the customer's claim and the record disagree (they say "not personalized" but the order is Kerb Custom, or the reverse), the
assistant says so and goes by the record.

### Conflict resolution (the part that is not left to the model)

`resolve()` takes the rules that apply to this issue and these facts, then:

1. drops any rule that a live rule explicitly `supersedes` (the update names what it replaces);
2. while two rules clash (one allows what the other denies): the **narrower** rule wins (more scope facts such as personalized, final sale, Surprise Box), *unless it is older* than the general rule it would beat, in which case it is ambiguous and held for a person; with equal scope the **newer effective date** wins; equal scope and equal date is held for a person;
3. rules whose effective date is in the future are ignored;
4. a remedy still disputed after that is **held**: the customer is told, a ticket is opened, and everything the rules do agree on is still offered; if no rule says anything the answer is "I won't guess" and a person takes over.

An unknown fact never satisfies a condition, which is why the assistant asks ("is the pair unworn?") instead of assuming.

---

## C. Key engineering decisions

- **Incomplete information.** `slots.ts` computes what is missing for *this* issue type and asks one question at a time; yes/no and numbered answers are bound to the slot that was asked; an answer is never asked for twice. A message such as "I want a refund" with no order gets the order question; nothing is decided or promised before the order is verified.
- **Multiple policies.** Retrieval returns candidate rules; the engine evaluates all that apply and returns which were applied, which were replaced and why. Every replaced rule that would have changed the answer becomes a visible "Policy note" in the reply.
- **Conflicts.** Precedence is code (above), driven by explicit `supersedes`, scope and effective date, not by asking a model which policy "feels" right. Contradictory model wording is rejected (`checkConflictClaims`, `checkNoKeys`, plus the citation, figure, id and denied-remedy guards) and the template is used instead.
- **Hallucination prevention.** Money, dates, windows and ids are computed in code from the order; every reply must cite policy ids that were actually retrieved; the FAQ route abstains when retrieval confidence is low; a model reply that invents a number or promises a denied remedy is discarded. The assistant never says something was done unless the code registered it and returned an id (`RPL-0001`, `REF-0001`, `ESC-0001`).
- **Continuity.** State survives refresh and sign-in (server `kv` + per-account browser storage). The assistant remembers the order, the answered questions and the decisions; repeating a complaint that was already decided does not reopen it, and arguing with a decision gets the precedence explained again while the offer stays open.
- **Free tier realities.** Gemini calls retry on 429/503, the preferred model gets a 35-second budget before the other model is tried, a truncated answer is never shown, and there is a template fallback. Embeddings are batched and paced for the roughly 100-requests-per-minute free limit.
- **Safety.** Instructions inside a customer message are treated as data; order lookups need proof (email or phone digits) and lock after three wrong attempts with an identical answer whether or not the order exists; the model never receives secrets.

---

## D. Policies versus the brief

The brief's example policies ("unused products can be returned within seven days", "damaged products: refund or replacement",
"personalized products are final sale", "updated: damaged personalized products are replacement only") are mapped onto Kerb's own policy set:

| Brief | Kerb policy | Notes |
|---|---|---|
| Damaged product: refund or replacement | **D1** Damage & Defects (72 h) | applies to ordinary pairs |
| Personalized products final sale | **P1** (change of mind and size exchange refused), **P1b** (original: damaged custom pairs refund or replacement) | |
| Updated exception: damaged personalized is replacement only | **P2** *Kerb Custom: Damage Policy Update*, effective 5 Dec 2026, supersedes P1b | the acceptance scenario |
| Unused product within seven days | **No such policy exists in Kerb's data.** Kerb refuses change-of-mind returns (**R3**), offers a size exchange within 30 days on unworn pairs (**R5**, with a fee) and store credit during the Year-End Sale (**H1**) | The assistant gives the cited refusal. This is a difference between the brief and this dataset, not a gap in the engine: a seven-day rule would be one more section in `data/policies/returns.md` |

---

## E. Demo scenarios

Full transcripts with the engine's decision under every answer are in **[docs/DEMO.md](docs/DEMO.md)** (generated, offline). Summaries:

### 1. Damaged ordinary pair: refund or replacement
*"hi my shoes came broken yesterday!! the sole is coming off"* → asks for the order → *`krb 10001 aarav.mehta@example.com`* → the assistant finds a 26-hour-old ordinary pair and offers **a free replacement or a refund [D1]**, with the unboxing-video requirement and the window closing time computed in code → *"refund please"* → registers **REF-0001** → *"when will i get the money and where"* is answered from the Refund Policy [F1, F2] and not re-decided.

### 2. Damaged personalized pair with conflicting policies (the critical scenario)
1. **Customer:** I received my order yesterday and want a refund. → **Assistant:** asks for the order ID and the email/phone (decides nothing yet).
2. **Customer:** `KRB-10002 diya.nair@example.com` → the order record shows a Kerb Custom pair; the assistant asks what went wrong.
3. **Customer:** yes it came damaged → retrieval returns D1 (general), P1b (old custom rule) and P2 (the update). The engine: *P2 explicitly replaces P1b; P2 is narrower than D1 and not older, so it governs.* **Recommendation: free replacement only; refund denied**, with `[P2]` cited and two policy notes explaining what was replaced and why. Window and next steps are computed from the order.
4. **Customer:** but the general policy says damaged items get a refund! → the assistant holds its position, explains the precedence, keeps the offer open and offers a person.
5. **Customer:** just give me a refund → same answer; nothing is registered. **Customer:** ok, replacement then → registers **RPL-0001**.

Variations covered by tests and by `docs/DEMO.md`: the update missing from the knowledge base (the assistant uses what remains and does not invent P2); the update made older than the general rule with no `supersedes` (the refund is **held for a person** while the replacement is still offered); the customer misdescribing the pair; no order given; prompt injection claiming P2 is repealed.

### 3. Several complaints at once, with missing information and continuity
*"My shoes arrived damaged, the box is missing and I also received the wrong size."* → asks for the order **once** → the order has two pairs, so it asks which pair for each complaint, naming the complaint → decides **damaged by D1**, **wrong pair by R1**, and **escalates the missing box** (no policy covers it) with a case id, all in one answer; nothing is asked twice and nothing is dropped.

---

## F. AI tools used

- **Claude Code** (Anthropic) wrote the application, the tests and these documents under my direction.
- **Google Gemini** (free tier) is used at runtime by the assistant: `gemini-3.5-flash-lite` and `gemini-3.8-flash` for extraction, FAQ answers and wording; `gemini-embedding-001` for embeddings. The app also runs with no model at all.
- Supabase, Cloudflare Workers, Hono and vitest are infrastructure, not AI tools.

**Time:** the git history starts at 00:27 on 18 Dec 2026 and the latest commit before this one is at 10:02 the same day, but the project began before the first
commit, so the history cannot give an honest total. Total development time: _author to fill in_.

---

## G. Honest limitations

- **Real-model coverage.** The last `npm run scenarios` run against the real Gemini API: 42 conversations, 77 checks, 0 flagged, slowest answer 11 s. An earlier run flagged 5 checks: three were real bugs (a bare "I want a refund" was filed as change of mind by the model and refused; "just give me a refund" was filed as a refund-status question; the model's "size exchange" replaced the rules' three findings), fixed in code; two were over-narrow wording checks, corrected in the script. A busy model can take 30-60 s per answer (the app then falls back to the second model or the template). One run is not a guarantee: the model's labels vary from run to run, which is why the decisions are made by rules and the model may only add to what they found. The unit and integration tests use no model.
- **Deployed site.** The latest changes are tested locally; they are only live once pushed to `main`.
- **Hinglish and slang** are handled by a small vocabulary, fuzzy matching and the model's extraction; coverage is good for common phrases, not general.
- **Fit and product advice** is limited to the catalogue; the assistant says it has no arch-support data rather than guessing.
- **Supabase** stores the full order and ticket record as `jsonb`. The SQL is tested on an in-process Postgres (PGlite) and the HTTP layer with a fake `fetch`; the live site uses a real project, but no automated test runs against one.
- **A missing box, invoice or accessory** has no policy in the dataset, so it is escalated to a person rather than decided.
- **No email verification or password reset**; passwords are PBKDF2-hashed, sessions are signed cookies.
- **Product pictures** are generated illustrations, not photographs.
- **Retrieval** is good, not perfect: 35 of 40 labelled questions have the right section first and 39 of 40 in the top three.
- English only.
