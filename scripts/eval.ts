import { createMemoryApp } from '../src/node/bootstrap.js';
import { RETRIEVAL, OUT_OF_DOMAIN } from '../tests/evalset.js';

const app = await createMemoryApp({ now: new Date('2026-12-17T12:00:00Z') });
const hit = (id: string, docId: string, want: string[]) => want.some((w) => (w.startsWith('doc:') ? docId === w.slice(4) : id === w || id.startsWith(w + '.')));
let h1 = 0, h3 = 0, h6 = 0;
for (const { q, any } of RETRIEVAL) {
  const got = (await app.deps.retriever.retrieve(q, { k: 6 })).filter((g) => !g.chunk.supersededBy);
  const r = got.findIndex((g) => hit(g.chunk.id, g.chunk.docId, any));
  if (r === 0) h1++; if (r >= 0 && r < 3) h3++; if (r >= 0) h6++;
  if (r !== 0) console.log(`${r < 0 ? 'MISS' : 'rank ' + (r + 1)}  "${q}" want ${any.join('/')}  got ${got.slice(0, 4).map((g) => `${g.chunk.id}(${g.rerank.toFixed(2)})`).join(' ')}`);
}
const n = RETRIEVAL.length;
console.log(`\nhit@1 ${h1}/${n}  hit@3 ${h3}/${n}  hit@6 ${h6}/${n}`);
let abst = 0;
for (const q of OUT_OF_DOMAIN) {
  const got = (await app.deps.retriever.retrieve(q, { k: 6 })).filter((g) => !g.chunk.supersededBy);
  const t = got[0];
  const ab = !t || t.rerank < 0.3 || t.coverage < 0.35;
  if (ab) abst++; else console.log(`NOT ABSTAINED "${q}" -> ${t.chunk.id} score ${t.rerank.toFixed(2)} cov ${t.coverage.toFixed(2)}`);
}
console.log(`abstained ${abst}/${OUT_OF_DOMAIN.length}`);
