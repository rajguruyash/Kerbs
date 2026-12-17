import type { Chunk, Product } from '../types.js';
import type { Embedder } from '../llm/types.js';
import { MemoryStore } from '../store/memory.js';
import { chunkDocument, lintChunks, markSuperseded, type TopicConflict } from './chunker.js';
import { inr } from '../util/time.js';
import { sha } from '../util/text.js';

export interface DocFile { name: string; raw: string }
export interface Corpus { chunks: Chunk[]; version: string; conflicts: TopicConflict[]; problems: string[] }

const DELIVERY_TEXT = {
  now: 'Kerb Now: next-day delivery by 8 pm in select pin codes. Cannot be cancelled.',
  xpress: 'Kerb Xpress: ships within 24 hours. Cannot be cancelled.',
  standard: 'Standard delivery.',
} as const;

/** One searchable chunk per product. Everything in it comes from the catalogue, so product answers cannot drift from it. */
export function productChunk(p: Product): Chunk {
  const inStock = Object.entries(p.sizes).filter(([, n]) => n > 0).map(([s]) => s);
  const kind = p.category === 'box' ? 'Surprise Box' : p.category === 'care' ? 'care product' : `${p.category} sneaker`;
  const sizes = inStock.length ? (inStock[0] === 'One size' ? 'One size.' : `Sizes in stock: UK ${inStock.join(', ')}.`) : 'Sold out.';
  const flags = [
    p.sizeExchange ? 'Size exchange available.' : 'No size exchange.',
    p.finalSale ? 'Final Sale.' : '',
    p.personalized ? 'Kerb Custom: made to order.' : '',
    p.surpriseBox ? 'Surprise Box: sealed contents.' : '',
  ].filter(Boolean).join(' ');
  const text = `${p.title}. ${p.brand} ${p.model} in ${p.colorway}, a ${kind}. ${p.description} Material: ${p.material}. Fit: ${p.fit}. ` +
    `Price ${inr(p.price)} (MRP ${inr(p.mrp)}). ${sizes} ${DELIVERY_TEXT[p.delivery]} ${flags} Tags: ${p.tags.join(', ')}.`;
  return {
    id: `product:${p.id}`, docId: 'catalogue', docTitle: 'Kerb catalogue', kind: 'product', title: p.title, text,
    effective: p.release, productId: p.id, price: p.price,
  };
}

export function buildCorpus(docs: DocFile[], products: Product[]): Corpus {
  const chunks = [...docs.flatMap((d) => chunkDocument(d.raw, d.name)), ...products.map(productChunk)];
  const conflicts = markSuperseded(chunks);
  const problems = lintChunks(chunks);
  const version = sha(chunks.map((c) => `${c.id}|${c.effective}|${c.text}|${JSON.stringify(c.rule ?? null)}|${c.topic ?? ''}|${c.supersededBy ?? ''}|${(c.conflictsWith ?? []).join(',')}`).join('\n'));
  return { chunks, version, conflicts, problems };
}

export async function embedAll(chunks: Chunk[], embedder: Embedder, batch = 48): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < chunks.length; i += batch) {
    const part = chunks.slice(i, i + batch).map((c) => `${c.docTitle}: ${c.text}`);
    out.push(...(await embedder.embed(part, 'doc')));
  }
  return out;
}

export async function buildMemoryStore(docs: DocFile[], products: Product[], embedder: Embedder): Promise<{ store: MemoryStore; corpus: Corpus }> {
  const corpus = buildCorpus(docs, products);
  if (corpus.problems.length) throw new Error('policy dataset has problems:\n' + corpus.problems.join('\n'));
  const vectors = await embedAll(corpus.chunks, embedder);
  return { store: new MemoryStore(corpus.chunks, vectors, corpus.version, embedder.name), corpus };
}
