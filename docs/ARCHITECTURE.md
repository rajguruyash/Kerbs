# Architecture notes

How the assistant decides, and where to change things. The README has the overview; this file has the detail.

## Policy documents are both text and data

```markdown
## P2: Damaged custom pairs are replaced, not refunded
<!-- rule: {"issue":["damaged"],"when":{"personalized":true,"delivered":true,"hoursSinceDelivery":{"lte":72}},
              "allow":["replacement"],"deny":["refund"],"supersedes":["P1b"],"requires":["..."]} -->
From 5 December 2026 a custom pair that arrives damaged is replaced, not refunded ...
```

The chunker (`src/rag/chunker.ts`) makes one chunk per `##` section. The prose is embedded and shown to the customer; the JSON is
validated with zod at startup (a typo, or a fact name not in `src/policy/facts.ts`, fails the boot instead of silently never matching) and
travels with the chunk. The effective date comes from the document's front matter. So retrieval decides *which* rules the engine may
consider, and the engine decides the outcome. A rule the retriever misses cannot apply, which is why retrieval is tested against the
rules each scenario needs (`tests/retrieval.test.ts`, `npm run eval`).

Rule fields: `issue` (a list of issue types, or `*`), `when` (all must hold; numbers accept `{lt, lte, gt, gte}`), `whenAny` (OR groups),
`allow`, `deny`, `supersedes` (ids of older rules this one replaces), `requires` (next steps shown to the customer), `notes`.

The policy set deliberately contains the awkward cases: an old shipping rule superseded by the damage policy (S10/S10b -> D1), an old custom
rule superseded by a newer custom update (P1b -> P2), two same-date rules that disagree (sale terms vs final sale; where a cancellation
refund goes: X5 vs S11), legacy FAQ documents that were replaced, and a rule that does not take effect until a future date.

## Facts

`buildFacts` (`src/policy/buildFacts.ts`) turns order + item + issue into the facts rules are written against (`src/policy/facts.ts`):
order state (`delivered`, `dispatched`, `cancelled`, `sellerConfirmed`), elapsed times computed in code (`hoursSinceDelivery`,
`daysSinceDelivery`, ...), what the product is (`personalized`, `finalSale`, `saleOrder`, `surpriseBox`, `nowOrXpress`, `cod`), exchange
conditions, what the customer told us (`unworn`, `tagAttached`) and the payment record (`duplicateCharge`). Everything except
what the customer told us comes from the order record, never from the conversation. **An unknown fact never satisfies a condition**, which
is why the agent asks for `unworn` before deciding.

## Conflict resolution (`resolve` in `src/policy/engine.ts`)

1. Keep rules whose issue matches, whose conditions hold, and whose effective date is not in the future.
2. If a live rule lists another in `supersedes`, drop the older one (reason: `explicit`).
3. While two live rules clash (one allows what the other denies):
   - different **scope** (the count of scope facts in `when`: personalized, finalSale, saleOrder, surpriseBox, nowOrXpress, cod): the narrower wins, unless it is *older* than the general rule it would beat, which is ambiguous, so the clash becomes a **dispute**;
   - same scope, different effective date: the newer wins;
   - same scope, same date: **dispute**.
4. Remedies still in dispute are **held**. Allowed = union of `allow` minus held; denied = union of `deny` minus allowed minus held.
   Status is `decided`, `partial` (some part held), `unresolved` (everything held) or `none` (no rule says anything, so a person decides).

Every dropped rule comes back with its reason; it becomes a visible "Policy note" in the reply when it would have given the customer a
different answer, and a `superseded` citation in the trace. A dispute becomes a ticket and an honest sentence naming the two documents and
the real reason (newer-but-less-specific, or same date).

## Conversation state (`CaseState`, `src/support/types.ts`)

Order (id, proof), issues (each with type, resolved item, wanted remedy), questions asked and how many times, the slots pending from the
last turn, decisions made, requests registered, the stage (`collecting` -> `recommended` -> `closed`, or `escalated`), the ticket id and the
history. Each turn: extract -> fold into state -> compute missing slots -> ask or decide.

- Yes/no and numbered answers are bound to the slot that was asked, so "yes" means something specific.
- Extraction is rules first (`extract.ts`, typo and slang tolerant); the small model adds structure for longer messages (`>= 20` characters); the two are merged and zod-validated. If the model fails, the rules stand.
- A complaint that was already decided does not reopen the case (`stage` stays `recommended`); arguing with the decision, or asking again for a denied remedy, is answered by `defend()` in `agent.ts`: same decision, precedence explained, offer still open.
- Registrations (`actions.ts`) run only after an explicit accept and return the ids the reply quotes.
- The customer's *claim* about the product (personalized or not) is compared with the order record; a disagreement is stated and the record wins.

## LLM use and failure modes

| Call | Tier | Guarded by | If it fails |
|---|---|---|---|
| extraction (JSON) | small | zod schema | rule-based extraction stands |
| wording of a decision | large | `runGuards`: citations exist, figures and ids come from the order, no denied remedy promised, the deciding policy is cited, no leaked template keys, no "took precedence" claim without a recorded conflict | template reply |
| FAQ answer | small | `checkCitations`, `checkFigures` | extractive answer built from the retrieved chunks |
| embeddings | `gemini-embedding-001` | none needed | local hash embedder |

`src/llm/gemini.ts`: 60 s per request, retry on 429/503 (2 s then 4 s), retry without a thinking budget on 400, the preferred model gets
35 s in total before the other model is tried, and a `MAX_TOKENS` finish reason throws so truncated text is never shown.

The FAQ route abstains ("I don't have reliable information") when the best re-ranked chunk is below a relevance threshold or covers too
few of the question's terms. City names in a question ("shipping to Pune") are not held against the answer.

## Where to change things

- **New policy or rule:** add a section to a file in `data/policies/` (or `data/kb/`), run `npm run check:data`, restart. No code change unless it uses a new fact or issue type.
- **New fact:** add the name to `src/policy/facts.ts` and compute it in `buildFacts`.
- **New issue type:** add it to `IssueType` / `ISSUE_TYPES` in `src/types.ts`, a pattern in `extract.ts`, a label in `slots.ts`, and (if it needs slots) the slot rules.
- **Wording:** `src/support/respond.ts` (system prompt + templates); guards in `src/support/guards.ts`.

## Tests

`tests/policy-engine.test.ts` (the engine on its own), `tests/agent.test.ts` (conversations), `tests/assessment.test.ts` (the ten situations
in the brief, asserting remedies, cited rules and what was registered), `tests/messy.test.ts` (typos, slang, interruptions),
`tests/guards.test.ts`, `tests/retrieval.test.ts`, `tests/gemini.test.ts` (with a fake `fetch`), `tests/desk.test.ts` (tickets and the staff
desk), `tests/api.test.ts`, `tests/auth.test.ts`, `tests/sql.test.ts` (the SQL on PGlite), `tests/supabase.test.ts`, `tests/dataset.test.ts`.
`npm run scenarios` plays long, messy conversations against the real model and is not part of `npm test`.
