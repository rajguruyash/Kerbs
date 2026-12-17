# Architecture notes

## Policy documents are both text and data

```markdown
## P2: Damaged personalized products are replacement only
<!-- rule: {"issue":"damaged","when":{"personalized":true,"damaged":true},
              "allow":["replacement"],"deny":["refund"],"supersedes":["P1b"],"requires":["..."]} -->
Effective 20 November 2026, personalized products that arrive damaged are eligible for a replacement only...
```

The chunker (`src/rag/chunker.ts`) makes one chunk per `##` section. The prose is embedded and shown
to the customer; the JSON is validated with zod at startup (a typo fails the boot, it is not ignored)
and travels with the chunk. So retrieval decides *which* rules the engine may consider, and the engine
decides the outcome. A rule the retriever misses cannot apply, which is why retrieval is tested
against the rules each scenario needs (`tests/rag.test.ts`).

Rule fields: `issue` (damaged, change_of_mind, wrong_item, late_delivery, missing_package, billing, or `*`),
`when` (all must hold; supports `{lte, gt, ...}`), `whenAny` (OR groups), `allow`, `deny`,
`supersedes`, `requires` (next steps shown to the customer). The effective date comes from the document.

## Facts

`buildFacts` (`src/support/policyEngine.ts`) turns order + item + issue into the facts rules are written
against: `damaged`, `used`, `personalized`, `clearance`, `oversize`, `holidayOrder`, `daysSinceDelivery`,
`daysSinceShipped`, `lateDays`, `duplicateCharge`. An unknown fact never satisfies a condition, which
is why the agent asks for it (`used`) before deciding.

## Conflict resolution (`resolve`)

1. Keep only rules whose issue matches and whose conditions hold.
2. If an applicable rule lists another in `supersedes`, drop the older one (reason: explicit).
3. While two surviving rules clash (one allows what the other denies):
   - different **scope** (count of personalized / clearance / holidayOrder / oversize conditions): the narrower wins,
     unless the narrower rule is *older* than the general one it beats, which is ambiguous, so escalate;
   - same scope, different date: the newer wins;
   - same scope, same date: escalate.
4. Allowed remedies = union of `allow`; denied = union of `deny` minus allowed. No rule left with an
   allow or deny means escalate ("no policy covers this, I will not guess").

Every dropped rule is returned with its reason and becomes a "Policy note" in the reply and a
`superseded` citation in the trace.

## Conversation state (`CaseState`)

Order, issues (each with type, resolved item, used flag, wanted remedy), questions asked and how many
times, the slots pending from the last turn, decisions made, and the stage
(`collecting → recommended → closed`, or `escalated`). Each turn: extract → fold into state → compute
missing slots → ask or decide. Yes/no and numbered answers are bound to the slot that was asked, so
"yes" means something specific.

## LLM use and failure modes

| Call | Model tier | If it fails |
|---|---|---|
| extraction (JSON, zod-validated) | small | rule-based extraction stands |
| decision wording | large | template reply |
| FAQ answer | small | template built from the retrieved chunks |

The decision-wording guard (`guardReply`) is in `src/support/respond.ts` and is tested in `tests/llm.test.ts`.

## Where to change things

- New policy or rule: add a section to a file in `data/policies/`, restart. No code change needed
  unless it uses a new fact or issue type.
- New fact: add it in `buildFacts`. New issue type: add it to `IssueType`, the extractor, the slot rules and `QUERY` in `agent.ts`.
