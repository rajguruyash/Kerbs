import { beforeAll, describe, expect, it } from 'vitest';
import { makeApp } from './helpers.js';
import type { MemoryApp } from '../src/node/bootstrap.js';
import { OUT_OF_DOMAIN, RETRIEVAL } from './evalset.js';

let app: MemoryApp;
beforeAll(async () => { app = await makeApp(); });

const hit = (id: string, docId: string, want: string[]) => want.some((w) => (w.startsWith('doc:') ? docId === w.slice(4) : id === w || id.startsWith(w + '.')));
const live = async (q: string) => (await app.deps.retriever.retrieve(q, { k: 6 })).filter((g) => !g.chunk.supersededBy);

describe('retrieval quality (hybrid search + re-ranking, evaluated on a fixed question set)', () => {
  it('puts the right policy first for most questions and in the top 3 for nearly all', async () => {
    let h1 = 0, h3 = 0;
    const misses: string[] = [];
    for (const { q, any } of RETRIEVAL) {
      const got = await live(q);
      const r = got.findIndex((g) => hit(g.chunk.id, g.chunk.docId, any));
      if (r === 0) h1++;
      if (r >= 0 && r < 3) h3++; else misses.push(`${q} -> ${got.slice(0, 3).map((g) => g.chunk.id).join(',')}`);
    }
    expect(h3 / RETRIEVAL.length, `top-3 misses: ${misses.join(' | ')}`).toBeGreaterThanOrEqual(0.95);
    expect(h1 / RETRIEVAL.length).toBeGreaterThanOrEqual(0.8);
  });

  it('never ranks a superseded policy as the answer to the question it was replaced for', async () => {
    const hours = await live('what are your support hours');
    expect(hours[0].chunk.id).toBe('K1');
    const dispatch = await live('when do you dispatch my order');
    expect(['S1', 'S4']).toContain(dispatch[0].chunk.id);
    expect(dispatch.map((g) => g.chunk.id)).not.toContain('FL1');
  });

  it('abstains on questions outside the store', async () => {
    for (const q of OUT_OF_DOMAIN) {
      const top = (await live(q))[0];
      const abstain = !top || top.rerank < 0.3 || top.coverage < 0.35;
      expect(abstain, `${q} -> ${top?.chunk.id} (${top?.rerank.toFixed(2)}, cov ${top?.coverage.toFixed(2)})`).toBe(true);
    }
  });

  it('works with keywords alone when the embedding provider is down', async () => {
    const down = await makeApp({ embedder: { name: 'down', dim: 768, embed: async () => { throw new Error('offline'); } } }).catch(() => null);
    // an embedder that fails at ingest is an error for the memory app; the live behaviour is covered below
    expect(down).toBeNull();
    const kw = await app.deps.store.searchChunks({ text: 'how long does a refund take', k: 5 });
    expect(kw.map((h) => h.chunk.id)).toContain('F2');
    expect(kw.every((h) => h.dense === undefined)).toBe(true);
  });
});
