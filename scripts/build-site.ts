/**
 * Generates the static files the storefront needs and the repository does not store by hand:
 *   public/art/<product>/<angle>.svg   six drawn views of every product
 *   public/policies.json               the policy documents, grouped for the Help page
 * Run with `npm run build:site` (the deploy script runs it first). Pass --sheet to also write a contact sheet for checking the art.
 */
import fs from 'node:fs';
import path from 'node:path';
import { products } from '../src/data.js';
import { buildCorpus } from '../src/rag/ingest.js';
import { loadDocs, ROOT } from '../src/node/load.js';
import { ANGLES, ANGLE_LABEL, renderAngle } from './art/index.js';

const pub = path.join(ROOT, 'public');
const write = (rel: string, body: string) => { const f = path.join(pub, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return Buffer.byteLength(body); };

// ---- art
fs.rmSync(path.join(pub, 'art'), { recursive: true, force: true });
let bytes = 0, files = 0;
for (const p of products) for (const a of ANGLES) { bytes += write(`art/${p.id}/${a}.svg`, renderAngle(p.title, p.art, a)); files++; }
console.log(`art: ${files} drawings for ${products.length} products, ${(bytes / 1024).toFixed(0)} KB`);

// ---- policies
const corpus = buildCorpus(loadDocs(), products);
const GROUPS: { name: string; blurb: string; docs: string[] }[] = [
  { name: 'Orders and delivery', blurb: 'Where your pair is and when it arrives.', docs: ['shipping', 'fast-delivery', 'tracking', 'cancellations'] },
  { name: 'Returns and refunds', blurb: 'What you can send back, swap or get money for.', docs: ['returns', 'refunds', 'damage', 'final-sale', 'surprise-box', 'custom', 'custom-update', 'price-match'] },
  { name: 'Payments and offers', blurb: 'How you pay, and what the sale terms are.', docs: ['payments', 'credits', 'year-end-sale'] },
  { name: 'Trust and support', blurb: 'Authenticity, who to write to, and the terms of use.', docs: ['authenticity', 'support', 'terms'] },
  { name: 'Guides', blurb: 'Sizing, care and how Kerb works.', docs: ['sizing', 'care', 'how-kerb-works', 'faq-general'] },
  { name: 'Older versions', blurb: 'Replaced documents, kept so you can see what changed.', docs: ['support-legacy', 'faq-legacy'] },
];
const byDoc = new Map<string, typeof corpus.chunks>();
for (const c of corpus.chunks) if (c.kind !== 'product') byDoc.set(c.docId, [...(byDoc.get(c.docId) ?? []), c]);
const listed = new Set(GROUPS.flatMap((g) => g.docs));
const missing = [...byDoc.keys()].filter((d) => !listed.has(d));
if (missing.length) throw new Error(`policies.json: documents not placed in a group: ${missing.join(', ')}`);

const strip = (title: string, text: string) => (text.startsWith(title + '. ') ? text.slice(title.length + 2) : text);
const policies = {
  version: corpus.version,
  groups: GROUPS.map((g) => ({
    name: g.name, blurb: g.blurb,
    docs: g.docs.filter((d) => byDoc.has(d)).map((d) => {
      const chunks = byDoc.get(d)!;
      const intro = chunks.find((c) => c.id.endsWith('#intro'));
      return {
        id: d, title: chunks[0].docTitle, effective: chunks[0].effective,
        intro: intro?.text ?? '',
        replacedBy: intro?.supersededBy ?? null,
        sections: chunks.filter((c) => !c.id.endsWith('#intro')).map((c) => ({
          id: c.id, title: c.title, text: strip(c.title, c.text), effective: c.effective,
          supersededBy: c.supersededBy ?? null, conflictsWith: c.conflictsWith ?? [],
        })),
      };
    }),
  })),
};
const n = write('policies.json', JSON.stringify(policies));
console.log(`policies.json: ${[...byDoc.values()].flat().length} sections in ${byDoc.size} documents, ${(n / 1024).toFixed(0)} KB`);

// ---- optional contact sheet, for looking at the art while it is being drawn
if (process.argv.includes('--sheet')) {
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
  const rows = products.filter((p) => !only || only.includes(p.art.archetype) || only.includes(p.id)).map((p) =>
    `<section data-k="${p.id} ${p.art.archetype}"><h3>${p.title} <small>${p.art.archetype}</small></h3><div class="row">${ANGLES.map((a) => `<figure><img loading="lazy" src="/art/${p.id}/${a}.svg" alt=""><figcaption>${ANGLE_LABEL[a]}</figcaption></figure>`).join('')}</div></section>`).join('');
  write('_sheet.html', `<!doctype html><meta charset="utf-8"><title>art sheet</title><style>
body{font:13px system-ui;margin:16px;background:var(--bg,#f3f1ec)}h3{margin:18px 0 4px}small{color:#888;font-weight:400}
.row{display:grid;grid-template-columns:repeat(var(--cols,6),1fr);gap:8px}figure{margin:0;background:var(--tile,#fff);border-radius:8px;padding:6px}img{width:100%;display:block}figcaption{text-align:center;color:#888;font-size:11px}
button{margin-right:6px}</style><script>const q=new URLSearchParams(location.search);addEventListener('DOMContentLoaded',()=>{if(q.get('cols'))document.body.style.setProperty('--cols',q.get('cols'));const o=q.get('only');if(o)document.querySelectorAll('section').forEach(s=>{if(!o.split(',').some(k=>s.dataset.k.includes(k)))s.remove()})})</script>
<div><button onclick="document.body.style.setProperty('--tile','#fff')">white</button><button onclick="document.body.style.setProperty('--tile','#e8e6df')">warm</button><button onclick="document.body.style.setProperty('--tile','#16161a')">black</button><button onclick="document.body.style.setProperty('--tile','#c9f2e0')">mint</button></div>${rows}`);
  console.log('wrote public/_sheet.html (delete it before committing)');
}
