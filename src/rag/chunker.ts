import { z } from 'zod';
import type { Chunk, PolicyRule, Remedy } from '../types.js';
import { ISSUE_TYPES, REMEDIES } from '../types.js';
import { FACT_NAMES } from '../policy/facts.js';

const cond = z.union([
  z.boolean(), z.number(), z.string(),
  z.object({ lt: z.number().optional(), lte: z.number().optional(), gt: z.number().optional(), gte: z.number().optional() }).strict(),
]);
const remedy = z.enum(REMEDIES as [Remedy, ...Remedy[]]);
const ruleSchema = z.object({
  issue: z.union([z.string(), z.array(z.string())]),
  when: z.record(cond).default({}),
  whenAny: z.array(z.record(cond)).default([]),
  allow: z.array(remedy).default([]),
  deny: z.array(remedy).default([]),
  supersedes: z.array(z.string()).default([]),
  requires: z.array(z.string()).default([]),
  notes: z.array(z.string()).default([]),
}).strict();

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28);

function frontMatter(raw: string, file: string): { meta: Record<string, string>; body: string } {
  const m = raw.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: document is missing front matter`);
  const meta: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  return { meta, body: m[2] };
}

const MAX_CHARS = 900;

/**
 * One chunk per `## ` section. A section may carry two kinds of machine-readable annotation:
 *   <!-- rule: {...} -->    what the engine decides (validated against a schema and the known fact names)
 *   <!-- topic: name -->    chunks about the same topic in different documents are compared for freshness and conflicts
 */
export function chunkDocument(raw: string, file: string): Chunk[] {
  const { meta, body } = frontMatter(raw, file);
  for (const k of ['id', 'title', 'effective', 'kind']) if (!meta[k]) throw new Error(`${file}: front matter needs "${k}"`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.effective)) throw new Error(`${file}: effective must be YYYY-MM-DD`);
  if (!['policy', 'kb', 'product'].includes(meta.kind)) throw new Error(`${file}: unknown kind "${meta.kind}"`);
  const kind = meta.kind as Chunk['kind'];
  const whole = meta.supersededBy; // a document that a newer document replaces in full

  const sections = body.split(/^## /m);
  const intro = sections.shift()!.replace(/^# .*$/m, '').trim();
  const chunks: Chunk[] = [];
  if (intro) chunks.push({ id: `${meta.id}#intro`, docId: meta.id, docTitle: meta.title, kind, topic: meta.topic, title: meta.title, text: intro, effective: meta.effective });

  for (const sec of sections) {
    const nl = sec.indexOf('\n');
    const heading = sec.slice(0, nl).trim();
    let text = sec.slice(nl + 1).trim();
    const hm = heading.match(/^([A-Z]+\d+[a-z]?):\s*(.*)$/);
    const id = hm ? hm[1] : `${meta.id}#${slug(heading)}`;
    const title = hm ? hm[2] : heading;

    let topic = meta.topic;
    const tm = text.match(/<!--\s*topic:\s*([a-z0-9_]+)\s*-->/);
    if (tm) { topic = tm[1]; text = text.replace(tm[0], '').trim(); }

    let rule: PolicyRule | undefined;
    const rm = text.match(/<!--\s*rule:\s*(\{[\s\S]*?\})\s*-->/);
    if (rm) {
      let json: unknown;
      try { json = JSON.parse(rm[1]); } catch (e) { throw new Error(`${file} ${id}: rule is not valid JSON (${(e as Error).message})`); }
      const parsed = ruleSchema.safeParse(json);
      if (!parsed.success) throw new Error(`${file} ${id}: bad rule: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
      const r = parsed.data;
      const issues = Array.isArray(r.issue) ? r.issue : [r.issue];
      for (const i of issues) if (i !== '*' && !(ISSUE_TYPES as string[]).includes(i)) throw new Error(`${file} ${id}: unknown issue "${i}"`);
      const facts = [...Object.keys(r.when), ...r.whenAny.flatMap((w) => Object.keys(w))];
      for (const f of facts) if (!(FACT_NAMES as readonly string[]).includes(f)) throw new Error(`${file} ${id}: unknown fact "${f}"`);
      rule = {
        id, docId: meta.id, docTitle: meta.title, effective: meta.effective, issue: issues,
        when: r.when, whenAny: r.whenAny, allow: r.allow, deny: r.deny, supersedes: r.supersedes, requires: r.requires, notes: r.notes,
      };
      text = text.replace(rm[0], '').trim();
    }

    // Long sections without a rule are split on paragraph boundaries so every chunk stays focused.
    const pieces: string[] = [];
    if (text.length <= MAX_CHARS || rule) pieces.push(text);
    else {
      let cur = '';
      for (const p of text.split(/\n\n+/)) {
        if ((cur + '\n\n' + p).length > MAX_CHARS && cur) { pieces.push(cur); cur = p; } else cur = cur ? cur + '\n\n' + p : p;
      }
      if (cur) pieces.push(cur);
    }
    pieces.forEach((p, i) => chunks.push({
      id: pieces.length > 1 ? `${id}.${i + 1}` : id, docId: meta.id, docTitle: meta.title, kind, topic, title,
      text: `${title}. ${p}`, effective: meta.effective, rule: i === 0 ? rule : undefined,
    }));
  }
  if (whole) for (const c of chunks) c.replacedByDoc = whole;
  return chunks;
}

const numbersIn = (s: string): Set<number> => new Set([...s.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ''))));

/** Number thresholds a rule is built on. The prose has to state the same numbers. */
function ruleNumbers(rule: PolicyRule): number[] {
  const out: number[] = [];
  const grab = (w: Record<string, unknown>) => {
    for (const c of Object.values(w)) if (c && typeof c === 'object') for (const n of Object.values(c as Record<string, number>)) if (typeof n === 'number') out.push(n);
  };
  grab(rule.when);
  rule.whenAny.forEach(grab);
  for (const s of [...rule.requires, ...rule.notes]) numbersIn(s).forEach((n) => out.push(n));
  return out;
}

/**
 * Dataset checks that run at ingest and in tests.
 *  - every rule id is unique and every `supersedes` points at a real rule
 *  - the numbers a rule is built on (72 hours, 15%, ₹500) appear in the prose that customers read
 */
export function lintChunks(chunks: Chunk[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    if (seen.has(c.id)) problems.push(`duplicate chunk id ${c.id}`);
    seen.add(c.id);
  }
  const rules = new Set(chunks.filter((c) => c.rule).map((c) => c.id));
  for (const c of chunks) {
    if (!c.rule) continue;
    for (const s of c.rule.supersedes) if (!rules.has(s)) problems.push(`${c.id} supersedes unknown rule ${s}`);
    if (!c.rule.allow.length && !c.rule.deny.length && !c.rule.notes.length && !c.rule.requires.length) problems.push(`${c.id} has a rule that decides nothing`);
    const prose = numbersIn(c.text);
    for (const n of ruleNumbers(c.rule)) if (!prose.has(n)) problems.push(`${c.id}: the rule uses ${n} but the text never says it`);
  }
  return problems;
}

export interface TopicConflict { topic: string; chunks: string[]; kind: 'conflict' }

/**
 * Work out which chunks are stale or in conflict. Two sources:
 *  - an explicit `supersedes` on a rule (the newer rule names the one it replaces)
 *  - the `topic` annotation: among different documents on the same topic, the newest wins; documents with the
 *    same effective date and different text are flagged as conflicting, because nothing in the data says which is right
 */
export function markSuperseded(chunks: Chunk[]): TopicConflict[] {
  const byId = new Map(chunks.map((c) => [c.id, c]));
  for (const c of chunks) {
    if (!c.rule) continue;
    for (const oldId of c.rule.supersedes) {
      const old = byId.get(oldId);
      if (old && !old.supersededBy) old.supersededBy = c.id;
    }
  }
  const conflicts: TopicConflict[] = [];
  const byTopic = new Map<string, Chunk[]>();
  for (const c of chunks) if (c.topic) byTopic.set(c.topic, [...(byTopic.get(c.topic) ?? []), c]);
  for (const [topic, group] of byTopic) {
    const docs = new Set(group.map((c) => c.docId));
    if (docs.size < 2) continue;
    const newest = group.reduce((a, b) => (b.effective > a.effective ? b : a)).effective;
    const top = group.filter((c) => c.effective === newest);
    for (const c of group) if (c.effective < newest && !c.supersededBy) c.supersededBy = top[0].id;
    const topDocs = new Set(top.map((c) => c.docId));
    if (topDocs.size > 1) {
      for (const c of top) c.conflictsWith = top.filter((o) => o.docId !== c.docId).map((o) => o.id);
      conflicts.push({ topic, chunks: top.map((c) => c.id), kind: 'conflict' });
    }
  }
  // A chunk of a replaced document with no counterpart on a topic is marked as replaced by the document itself.
  for (const c of chunks) if (c.replacedByDoc && !c.supersededBy) c.supersededBy = c.replacedByDoc;
  return conflicts;
}
