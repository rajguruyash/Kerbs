import { buildCorpus } from '../src/rag/ingest.js';
import { loadDocs } from '../src/node/load.js';
import { products } from '../src/data.js';

const c = buildCorpus(loadDocs(), products);
const byKind = c.chunks.reduce<Record<string, number>>((a, x) => ((a[x.kind] = (a[x.kind] ?? 0) + 1), a), {});
console.log('chunks', c.chunks.length, byKind, 'version', c.version);
console.log('rules', c.chunks.filter((x) => x.rule).length);
console.log('problems', c.problems.length ? c.problems : 'none');
console.log('topic conflicts', c.conflicts);
console.log('superseded', c.chunks.filter((x) => x.supersededBy).map((x) => `${x.id}->${x.supersededBy}`).join(', '));
