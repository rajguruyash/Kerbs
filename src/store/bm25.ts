/** Small BM25 index. Used by the in-memory store; Postgres uses its own full-text ranking in the deployed version. */
export class BM25 {
  private tf: Map<string, number>[];
  private df = new Map<string, number>();
  private len: number[];
  private avg: number;

  constructor(docs: string[][], private k1 = 1.5, private b = 0.75) {
    this.tf = docs.map((d) => {
      const m = new Map<string, number>();
      for (const t of d) m.set(t, (m.get(t) ?? 0) + 1);
      for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      return m;
    });
    this.len = docs.map((d) => d.length);
    this.avg = this.len.reduce((a, b) => a + b, 0) / Math.max(1, docs.length);
  }

  idf(term: string): number {
    const n = this.df.get(term) ?? 0;
    return Math.log(1 + (this.tf.length - n + 0.5) / (n + 0.5));
  }

  scores(query: string[]): number[] {
    const q = [...new Set(query)];
    return this.tf.map((m, i) => {
      let s = 0;
      for (const t of q) {
        const f = m.get(t);
        if (!f) continue;
        s += this.idf(t) * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * this.len[i]) / this.avg)));
      }
      return s;
    });
  }
}
