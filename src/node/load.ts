// Node-only helpers: read the policy documents from disk. The Worker never imports this file.
import fs from 'node:fs';
import path from 'node:path';
import type { DocFile } from '../rag/ingest.js';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');

export function loadDocs(root = ROOT): DocFile[] {
  const out: DocFile[] = [];
  for (const dir of ['policies', 'kb']) {
    const full = path.join(root, 'data', dir);
    for (const f of fs.readdirSync(full).filter((x) => x.endsWith('.md')).sort()) out.push({ name: `${dir}/${f}`, raw: fs.readFileSync(path.join(full, f), 'utf8') });
  }
  return out;
}
