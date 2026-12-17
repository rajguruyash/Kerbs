/**
 * A sliding-window limiter, one window per key (the caller's IP). It lives in the memory of one Worker isolate, so it is a
 * best-effort brake against a runaway client or script, not a hard guarantee. For a hard limit, add a Cloudflare rate-limiting rule.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private perMinute: number, private windowMs = 60_000) {}

  allow(key: string, now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= this.perMinute) { this.hits.set(key, recent); return false; }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => t > cutoff)) this.hits.delete(k);
    return true;
  }
}
