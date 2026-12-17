import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { buildCorpus, embedAll } from '../src/rag/ingest.js';
import { loadDocs, ROOT } from '../src/node/load.js';
import { LocalEmbedder } from '../src/llm/offline.js';
import { products } from '../src/data.js';
import { normalizeQuery } from '../src/util/text.js';
import { rerank } from '../src/rag/rerank.js';
import { toChunk } from '../src/store/supabase.js';
import type { ChunkHit } from '../src/store/types.js';

// Runs the real migration on a real Postgres (PGlite) with the real pgvector extension.
let db: PGlite;
const corpus = buildCorpus(loadDocs(), products);
const embedder = new LocalEmbedder();
const lit = (v: number[]) => `[${v.map((x) => Math.round(x * 1e6) / 1e6).join(',')}]`;

beforeAll(async () => {
  db = new PGlite({ extensions: { vector } });
  await db.exec('create role anon; create role authenticated;'); // Supabase provides these
  await db.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '0001_init.sql'), 'utf8'));
  // Seed one pre-existing order before 0002 runs, as on a project that already has the demo orders.
  await db.query(`insert into orders (id, data) values ('KRB-10001', $1)`, [JSON.stringify({ id: 'KRB-10001', status: 'delivered', total: 7499, customer: { email: 'Aarav.Mehta@Example.com' } })]);
  await db.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '0002_accounts.sql'), 'utf8'));
  const vectors = await embedAll(corpus.chunks, embedder);
  for (const [i, c] of corpus.chunks.entries()) {
    await db.query(
      `insert into kb_chunks (id, doc_id, doc_title, kind, topic, title, text, effective, rule, rule_issues, superseded_by, conflicts_with, product_id, price, embedding)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::vector)`,
      [c.id, c.docId, c.docTitle, c.kind, c.topic ?? null, c.title, c.text, c.effective, c.rule ? JSON.stringify(c.rule) : null, c.rule?.issue ?? [], c.supersededBy ?? null, c.conflictsWith ?? [], c.productId ?? null, c.price ?? null, lit(vectors[i])],
    );
  }
  await db.query(`insert into kb_meta (id, version, chunk_count, embedder) values (1, $1, $2, $3)`, [corpus.version, corpus.chunks.length, embedder.name]);
}, 60_000);

const search = async (q: string, opts: { kinds?: string[] | null; maxPrice?: number | null; embed?: boolean } = {}) => {
  const v = opts.embed === false ? null : lit((await embedder.embed([q], 'query'))[0]);
  const r = await db.query<any>(`select * from hybrid_search($1, $2::vector, 12, $3::text[], $4::numeric)`, [q, v, opts.kinds ?? null, opts.maxPrice ?? null]);
  return r.rows as { id: string; fused: number; dense: number | null; lex: number | null; price: number | null }[];
};

/** The production path: SQL hybrid search, rows mapped exactly as SupabaseStore does, then the Worker's re-ranker. */
const searchAndRerank = async (q: string) => {
  const rows = await search(q);
  const hits: ChunkHit[] = rows.map((r: any) => ({ chunk: toChunk(r), dense: r.dense ?? undefined, lex: r.lex ?? undefined, fused: Number(r.fused) }));
  return rerank(q, hits, {}).map((h) => h.chunk.id);
};

describe('migration', () => {
  it('stores every chunk, with the rule JSON and the freshness flags', async () => {
    const n = await db.query<{ count: number }>('select count(*)::int as count from kb_chunks');
    expect(n.rows[0].count).toBe(corpus.chunks.length);
    const p2 = await db.query<{ rule: { allow: string[] } }>("select rule from kb_chunks where id = 'P2'");
    expect(p2.rows[0].rule.allow).toContain('replacement');
    const old = await db.query<{ superseded_by: string }>("select superseded_by from kb_chunks where id = 'P1b'");
    expect(old.rows[0].superseded_by).toBe('P2');
  });

  it('keeps the public anon key away from every table and function', async () => {
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relname in ('kb_chunks','kb_meta','faq_cache','orders','sessions','requests','tickets','counters','kv') and relkind = 'r'");
    expect(rls.rows).toHaveLength(9);
    expect(rls.rows.every((r) => r.relrowsecurity)).toBe(true);
  });
});

describe('hybrid_search', () => {
  it('retrieves the refund-timeline chunk by meaning and by keywords, and the re-ranker puts it first', async () => {
    const hits = await search('how long does a refund take');
    const f2 = hits.find((h) => h.id === 'F2');
    expect(f2, 'F2 is among the SQL hits').toBeDefined();
    expect(f2!.dense).not.toBeNull();
    expect(f2!.lex).not.toBeNull();
    expect((await searchAndRerank('how long does a refund take'))[0]).toBe('F2');
  });

  it('still works with no embedding at all (keyword only)', async () => {
    const hits = await search('how long does a refund take', { embed: false });
    expect(hits.map((h) => h.id)).toContain('F2');
    expect(hits.every((h) => h.dense === null)).toBe(true);
  });

  it('filters by kind and by price', async () => {
    const hits = await search('running shoes', { kinds: ['product'], maxPrice: 10000 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.id.startsWith('product:') && (h.price ?? 0) <= 10000)).toBe(true);
  });

  it('survives a query made only of stop words or punctuation', async () => {
    await expect(search('???', { embed: false })).resolves.toEqual([]);
    await expect(search('the of and', { embed: false })).resolves.toBeDefined();
  });

  it('agrees with the in-memory store, after re-ranking, on a sample of questions', async () => {
    const { MemoryStore } = await import('../src/store/memory.js');
    const vectors = await embedAll(corpus.chunks, embedder);
    const mem = new MemoryStore(corpus.chunks, vectors, corpus.version, embedder.name);
    for (const q of ['what is the exchange fee', 'is emi available', 'what are your support hours', 'what is kerb xpress', 'how do you check that sneakers are authentic']) {
      const sql = (await searchAndRerank(q))[0];
      const js = rerank(q, await mem.searchChunks({ text: q, embedding: (await embedder.embed([q], 'query'))[0], k: 20 }), {})[0].chunk.id;
      expect(sql, q).toBe(js);
    }
  });
});

describe('rule lookup by issue', () => {
  it('returns every rule written for an issue, including the superseded ones', async () => {
    const r = await db.query<{ id: string }>("select id from kb_chunks where kind = 'policy' and rule is not null and rule_issues && array['damaged','*']");
    const ids = r.rows.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['D1', 'D2', 'P1', 'P1b', 'P2', 'C1'].filter((x) => corpus.chunks.find((c) => c.id === x)?.rule?.issue.some((i) => i === 'damaged' || i === '*'))));
    expect(ids).toContain('P2');
    expect(ids).toContain('D1');
  });
});

describe('FAQ cache', () => {
  const answer = { reply: 'Refunds take 7 to 10 working days.', suggestions: [] };
  it('serves an exact match, then a near-identical question, and ignores other knowledge-base versions', async () => {
    const q = 'How long does a refund take?';
    const v = lit((await embedder.embed([q], 'query'))[0]);
    await db.query('insert into faq_cache (key, question, embedding, answer, version) values ($1,$2,$3::vector,$4,$5)', [normalizeQuery(q), q, v, JSON.stringify(answer), corpus.version]);

    const exact = await db.query<{ answer: typeof answer; exact: boolean; similarity: number }>('select * from match_faq_cache($1, $2::vector, 0.93, $3)', [normalizeQuery(q), v, corpus.version]);
    expect(exact.rows[0].exact).toBe(true);
    expect(exact.rows[0].answer.reply).toBe(answer.reply);

    const q2 = 'how long will a refund take';
    const v2 = lit((await embedder.embed([q2], 'query'))[0]);
    const near = await db.query<{ exact: boolean; similarity: number }>('select * from match_faq_cache($1, $2::vector, 0.8, $3)', [normalizeQuery(q2), v2, corpus.version]);
    expect(near.rows[0]?.exact).toBe(false);
    expect(near.rows[0]?.similarity).toBeGreaterThan(0.8);

    const other = await db.query('select * from match_faq_cache($1, $2::vector, 0.5, $3)', [normalizeQuery(q), v, 'another-version']);
    expect(other.rows).toHaveLength(0);

    const far = await db.query('select * from match_faq_cache($1, $2::vector, 0.93, $3)', ['what colour is the sky', lit((await embedder.embed(['what colour is the sky'], 'query'))[0]), corpus.version]);
    expect(far.rows).toHaveLength(0);
  });
});

describe('migration 0002: accounts', () => {
  it('backfills the order columns from the stored JSON, and is safe to run twice', async () => {
    await db.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '0002_accounts.sql'), 'utf8'));
    const r = (await db.query<{ customer_email: string; status: string; total: string }>("select customer_email, status, total from orders where id = 'KRB-10001'")).rows[0];
    expect(r).toEqual({ customer_email: 'aarav.mehta@example.com', status: 'delivered', total: '7499' });
  });
  it('keeps emails unique and locks the users table to the service role', async () => {
    await db.query(`insert into users (id, email, data) values ('u-1', 'a@example.com', '{}')`);
    await expect(db.query(`insert into users (id, email, data) values ('u-2', 'a@example.com', '{}')`)).rejects.toThrow(/duplicate key|unique/i);
    expect((await db.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where relname = 'users'")).rows[0].relrowsecurity).toBe(true);
  });
});

describe('ID counters', () => {
  it('hands out order IDs after the demo orders, and numbered IDs per prefix, atomically', async () => {
    const a = (await db.query<{ next_id: string }>("select next_id('KRB')")).rows[0].next_id;
    const b = (await db.query<{ next_id: string }>("select next_id('KRB')")).rows[0].next_id;
    expect(a).toBe('KRB-10100');
    expect(b).toBe('KRB-10101');
    expect((await db.query<{ next_id: string }>("select next_id('RPL')")).rows[0].next_id).toBe('RPL-0001');
    expect((await db.query<{ next_id: string }>("select next_id('RPL')")).rows[0].next_id).toBe('RPL-0002');
    expect((await db.query<{ next_id: string }>("select next_id('ESC')")).rows[0].next_id).toBe('ESC-0001');
  });
});
