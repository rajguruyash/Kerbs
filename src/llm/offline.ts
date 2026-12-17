import type { CompleteRequest, Embedder, EmbedTask, LLM } from './types.js';
import { fnv, l2normalize, tokenize } from '../util/text.js';

export const EMBED_DIM = 768;

/**
 * Deterministic hashing embedder: canonical word tokens, word pairs and character trigrams are hashed into
 * 768 signed buckets. It needs no network and no key, so tests, local development and the "no Gemini key yet"
 * deployment all work. It is weaker than a learned embedding model, which is why retrieval is hybrid.
 */
export class LocalEmbedder implements Embedder {
  readonly name = 'local-hash-768';
  readonly dim = EMBED_DIM;

  async embed(texts: string[], _task: EmbedTask = 'doc'): Promise<number[][]> {
    return texts.map((t) => this.one(t));
  }

  private one(text: string): number[] {
    const v = new Array<number>(this.dim).fill(0);
    const add = (feature: string, w: number) => {
      const h = fnv(feature);
      v[h % this.dim] += (h & 0x80000000 ? -1 : 1) * w;
    };
    const toks = tokenize(text);
    toks.forEach((t, i) => {
      add('w:' + t, 1);
      if (i > 0) add('b:' + toks[i - 1] + '_' + t, 0.6);
      const padded = `^${t}$`;
      for (let j = 0; j + 3 <= padded.length; j++) add('c:' + padded.slice(j, j + 3), 0.18);
    });
    return l2normalize(v);
  }
}

/** The "no model" LLM: every caller falls back to its deterministic template. */
export class NoLLM implements LLM {
  readonly name = 'none';
  readonly available = false;
  async complete(_req: CompleteRequest): Promise<string> {
    throw new Error('no LLM configured');
  }
}
