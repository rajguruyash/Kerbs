import { describe, expect, it, vi } from 'vitest';
import { GeminiEmbedder, GeminiLLM, type GeminiConfig } from '../src/llm/gemini.js';
import { ProviderError } from '../src/llm/types.js';
import { readConfig } from '../src/config.js';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const cfg = (fetch: GeminiConfig['fetch'], extra: Partial<GeminiConfig> = {}): GeminiConfig => ({ apiKey: 'test-key', modelSmall: 'small-m', modelLarge: 'large-m', embedModel: 'embed-m', fetch, timeoutMs: 500, ...extra });

describe('GeminiLLM', () => {
  it('sends the key as a header (never in the URL), the system prompt separately, and picks the model by tier', async () => {
    const f = vi.fn(async () => json({ candidates: [{ content: { parts: [{ text: ' hello ' }] } }] }));
    const llm = new GeminiLLM(cfg(f as unknown as typeof fetch));
    expect(await llm.complete({ tier: 'small', system: 'SYS', user: 'USER', maxTokens: 50 })).toBe('hello');
    await llm.complete({ tier: 'large', system: 'S', user: 'U', json: true });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/small-m:generateContent');
    expect(url).not.toContain('test-key');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
    const body = JSON.parse(init.body as string);
    expect(body.systemInstruction.parts[0].text).toBe('SYS');
    expect(body.contents[0].parts[0].text).toBe('USER');
    expect(body.generationConfig.maxOutputTokens).toBe(50 + 2048); // the caller's 50 for the words, plus room for the model to think
    expect(body.generationConfig.thinkingConfig).toBeUndefined();
    expect((f.mock.calls[1] as unknown as [string])[0]).toContain('models/large-m:');
    expect(JSON.parse((f.mock.calls[1] as unknown as [string, RequestInit])[1].body as string).generationConfig.responseMimeType).toBe('application/json');
  });

  it('only sends a thinking budget when one is configured, and drops "thought" parts from the answer', async () => {
    const f = vi.fn(async () => json({ candidates: [{ content: { parts: [{ text: 'private reasoning', thought: true }, { text: 'the answer' }] } }] }));
    const llm = new GeminiLLM(cfg(f as unknown as typeof fetch, { thinkingBudget: 0 }));
    expect(await llm.complete({ tier: 'small', system: 's', user: 'u' })).toBe('the answer');
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });

  it('retries twice after a 429, then gives up with a typed error', async () => {
    const f = vi.fn(async () => json({ error: 'slow down' }, 429, { 'retry-after': '0' }));
    await expect(new GeminiLLM(cfg(f as unknown as typeof fetch, { modelLarge: 'small-m' })).complete({ tier: 'small', system: 's', user: 'u' })).rejects.toBeInstanceOf(ProviderError);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('succeeds when the retry does', async () => {
    let n = 0;
    const f = vi.fn(async () => (n++ === 0 ? json({}, 429, { 'retry-after': '0' }) : json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })));
    expect(await new GeminiLLM(cfg(f as unknown as typeof fetch)).complete({ tier: 'small', system: 's', user: 'u' })).toBe('ok');
  });

  it('waits up to a minute for an answer but only 8 seconds for an embedding, unless told otherwise', async () => {
    vi.useFakeTimers();
    try {
      const seen: number[] = [];
      const slow = (async (_u: string, init: RequestInit) => new Promise((_res, rej) => { const t0 = Date.now(); init.signal!.addEventListener('abort', () => { seen.push(Date.now() - t0); rej(Object.assign(new Error('aborted'), { name: 'AbortError' })); }); })) as unknown as typeof fetch;
      const c = { apiKey: 'k', modelSmall: 's', modelLarge: 's', embedModel: 'e', fetch: slow } as never;
      const a = new GeminiLLM(c).complete({ tier: 'small', system: 's', user: 'u' }).catch((e) => e);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(await a).toBeInstanceOf(ProviderError);
      const b = new GeminiEmbedder(c).embed(['x'], 'query').catch((e) => e);
      await vi.advanceTimersByTimeAsync(9_000);
      expect(await b).toBeInstanceOf(ProviderError);
      expect(seen[0]).toBeGreaterThanOrEqual(59_000);
      expect(seen[1]).toBeLessThanOrEqual(8_500);
    } finally { vi.useRealTimers(); }
  });

  it('waits out a 503 "high demand" and asks again', async () => {
    let n = 0;
    const f = vi.fn(async () => (n++ === 0 ? json({ error: 'busy' }, 503, { 'retry-after': '0' }) : json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })));
    expect(await new GeminiLLM(cfg(f as unknown as typeof fetch)).complete({ tier: 'large', system: 's', user: 'u' })).toBe('ok');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('asks again without thinkingBudget when the model rejects it with a 400', async () => {
    const bodies: any[] = [];
    const f = vi.fn(async (_u: string, init: RequestInit) => { const b = JSON.parse(String(init.body)); bodies.push(b); return b.generationConfig.thinkingConfig ? json({ error: 'bad' }, 400) : json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }); });
    expect(await new GeminiLLM(cfg(f as unknown as typeof fetch, { thinkingBudget: 0 })).complete({ tier: 'small', system: 's', user: 'u' })).toBe('ok');
    expect(bodies[0].generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(bodies[1].generationConfig.thinkingConfig).toBeUndefined();
  });

  it('tries the other model when the wanted one stays busy', async () => {
    const urls: string[] = [];
    const f = vi.fn(async (u: string) => { urls.push(u); return u.includes('large-m') ? json({ error: 'busy' }, 503, { 'retry-after': '0' }) : json({ candidates: [{ content: { parts: [{ text: 'from small' }] } }] }); });
    expect(await new GeminiLLM(cfg(f as unknown as typeof fetch)).complete({ tier: 'large', system: 's', user: 'u' })).toBe('from small');
    expect(urls.filter((u) => u.includes('large-m'))).toHaveLength(3);
    expect(urls.some((u) => u.includes('small-m'))).toBe(true);
  });

  it('treats an answer cut off at the token limit as a failure, never as a reply', async () => {
    const f = vi.fn(async () => json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Hi Yash, regarding your order **KRB' }] } }] }));
    await expect(new GeminiLLM(cfg(f as unknown as typeof fetch)).complete({ tier: 'large', system: 's', user: 'u' })).rejects.toThrow(/cut off/);
  });

  it('does not fall back to the other model on a bad request', async () => {
    const f = vi.fn(async () => json({ error: 'bad' }, 400));
    await expect(new GeminiLLM(cfg(f as unknown as typeof fetch)).complete({ tier: 'large', system: 's', user: 'u' })).rejects.toMatchObject({ status: 400 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('turns an empty candidate, a server error and a timeout into ProviderError', async () => {
    const empty = new GeminiLLM(cfg((async () => json({ candidates: [{ finishReason: 'SAFETY' }] })) as unknown as typeof fetch));
    await expect(empty.complete({ tier: 'small', system: 's', user: 'u' })).rejects.toThrow(/SAFETY/);
    const err = new GeminiLLM(cfg((async () => json({ error: 'boom' }, 500)) as unknown as typeof fetch));
    await expect(err.complete({ tier: 'small', system: 's', user: 'u' })).rejects.toMatchObject({ status: 500 });
    const slow = new GeminiLLM(cfg(((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))))) as unknown as typeof fetch, { timeoutMs: 30 }));
    await expect(slow.complete({ tier: 'small', system: 's', user: 'u' })).rejects.toThrow(/timed out/);
  });
});

describe('GeminiEmbedder', () => {
  const unit = (n: number) => Array.from({ length: 768 }, (_, i) => (i === n ? 3 : 0));
  it('asks for 768 dimensions with the right task type, in batches, and returns unit vectors', async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      return json({ embeddings: body.requests.map((_: unknown, i: number) => ({ values: unit(i) })) });
    });
    const e = new GeminiEmbedder(cfg(f as unknown as typeof fetch));
    const texts = Array.from({ length: 100 }, (_, i) => `text ${i}`);
    const v = await e.embed(texts, 'doc');
    expect(v).toHaveLength(100);
    expect(f).toHaveBeenCalledTimes(2); // 90 + 10
    const first = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).requests[0];
    expect(first).toMatchObject({ model: 'models/embed-m', taskType: 'RETRIEVAL_DOCUMENT', outputDimensionality: 768 });
    expect(Math.hypot(...v[0])).toBeCloseTo(1, 6);
    await e.embed(['q'], 'query');
    expect(JSON.parse((f.mock.calls[2] as unknown as [string, RequestInit])[1].body as string).requests[0].taskType).toBe('RETRIEVAL_QUERY');
  });

  it('fails loudly if the provider returns the wrong number of vectors', async () => {
    const e = new GeminiEmbedder(cfg((async () => json({ embeddings: [] })) as unknown as typeof fetch));
    await expect(e.embed(['a', 'b'], 'doc')).rejects.toThrow(/wrong number/);
  });
});

describe('readConfig', () => {
  it('has nothing enabled without keys', () => {
    const c = readConfig({});
    expect(c.gemini).toBeUndefined();
    expect(c.supabase).toBeUndefined();
    expect(c.adminToken).toBeUndefined();
  });
  it('trims blanks, treats empty strings as unset, and applies defaults', () => {
    const c = readConfig({ GEMINI_API_KEY: '  abc ', GEMINI_MODEL_SMALL: '', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: ' ', CHAT_RATE_PER_MINUTE: 'nope' });
    expect(c.gemini?.apiKey).toBe('abc');
    expect(c.gemini?.modelSmall).toBe('gemini-3.5-flash-lite');
    expect(c.supabase).toBeUndefined(); // the URL alone is not enough
    expect(c.chatRate).toBe(20);
  });
});

describe('GeminiLLM time budget', () => {
  it('gives the preferred model 35 s in total, then asks the other model instead of waiting a minute or more', async () => {
    vi.useFakeTimers();
    try {
      const ok = { candidates: [{ content: { parts: [{ text: 'from the small model' }] } }] };
      const f = vi.fn((url: string, init: RequestInit) => url.includes('large-m')
        ? new Promise<Response>((_, rej) => init.signal!.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
        : Promise.resolve(json(ok)));
      const llm = new GeminiLLM({ apiKey: 'k', modelSmall: 'small-m', modelLarge: 'large-m', embedModel: 'e', fetch: f as unknown as typeof fetch });
      const answer = llm.complete({ tier: 'large', system: 's', user: 'u' });
      await vi.advanceTimersByTimeAsync(35_000);
      expect(await answer).toBe('from the small model');
      expect(f).toHaveBeenCalledTimes(2);
      expect((f.mock.calls[1] as unknown as [string])[0]).toContain('models/small-m:');
    } finally { vi.useRealTimers(); }
  });
});
