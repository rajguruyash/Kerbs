import type { Corpus } from '../rag/ingest.js';
import { Rest } from './supabase.js';

const q = (id: string) => `"${id}"`;
const round6 = (v: number[]) => v.map((x) => Math.round(x * 1e6) / 1e6);

/**
 * Writes the policy corpus into Supabase: chunks (with their rules, freshness flags and vectors) plus one `kb_meta`
 * row recording the version and which embedding model made the vectors. Idempotent: re-running replaces everything,
 * removes chunks that no longer exist in the documents, and drops FAQ-cache entries from older versions.
 */
export async function ingestCorpus(rest: Rest, corpus: Corpus, vectors: (number[] | undefined)[], embedderName: string) {
  const rows = corpus.chunks.map((c, i) => ({
    id: c.id, doc_id: c.docId, doc_title: c.docTitle, kind: c.kind, topic: c.topic ?? null, title: c.title, text: c.text, effective: c.effective,
    rule: c.rule ?? null, rule_issues: c.rule?.issue ?? [], superseded_by: c.supersededBy ?? null, conflicts_with: c.conflictsWith ?? [],
    product_id: c.productId ?? null, price: c.price ?? null, embedding: vectors[i] ? round6(vectors[i]!) : null,
  }));
  for (let i = 0; i < rows.length; i += 25) await rest.upsert('kb_chunks', rows.slice(i, i + 25));

  const have = (await rest.select<{ id: string }>('kb_chunks', { select: 'id', limit: '5000' })).map((r) => r.id);
  const keep = new Set(corpus.chunks.map((c) => c.id));
  const stale = have.filter((id) => !keep.has(id));
  for (let i = 0; i < stale.length; i += 25) await rest.delete('kb_chunks', { id: `in.(${stale.slice(i, i + 25).map(q).join(',')})` });

  await rest.upsert('kb_meta', { id: 1, version: corpus.version, chunk_count: rows.length, embedder: embedderName, ingested_at: new Date().toISOString() });
  await rest.delete('faq_cache', { version: `neq.${corpus.version}` });
  return { upserted: rows.length, removed: stale.length, version: corpus.version };
}
