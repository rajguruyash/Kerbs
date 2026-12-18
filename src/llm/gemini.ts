import type { CompleteRequest, Embedder, EmbedTask, LLM } from './types.js';
import { ProviderError } from './types.js';
import { l2normalize } from '../util/text.js';
import { EMBED_DIM } from './offline.js';

export interface GeminiConfig {
  apiKey: string;
  modelSmall: string;
  modelLarge: string;
  embedModel: string;
  /** Optional: only sent when set, because the accepted shape differs between model generations. */
  thinkingBudget?: number;
  timeoutMs?: number;
  baseUrl?: string;
  fetch?: typeof fetch;
}

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

/** Writing an answer may take a while (a model that thinks first can need half a minute), so it is allowed to; an embedding is quick. */
const GENERATE_TIMEOUT_MS = 60_000;
const EMBED_TIMEOUT_MS = 8_000;
/** The model asked for first gets this long in total (retries included) before the other model is tried; measured: normal answers take 8 to 20 s, a busy model can take over a minute and then still fail. */
const PREFERRED_BUDGET_MS = 35_000;
/** Newer Gemini models think before they answer, and the thinking counts against maxOutputTokens. Without headroom the visible answer is cut off
 *  after a greeting or mid-word ("...regarding your order **KRB"). The caller's limit is for the words; this is extra room for the thinking. */
const THINKING_HEADROOM = 2048;

async function call(cfg: GeminiConfig, path: string, body: unknown, defaultTimeoutMs: number, budgetMs = Infinity): Promise<any> {
  const f = cfg.fetch ?? fetch;
  const deadline = Date.now() + budgetMs;
  for (let attempt = 0; attempt < 3; attempt++) {
    const left = deadline - Date.now();
    if (left <= 0) throw new ProviderError('Gemini request failed: timed out');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Math.min(cfg.timeoutMs ?? defaultTimeoutMs, left));
    try {
      const res = await f(`${cfg.baseUrl ?? BASE}/${path}`, {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
        body: JSON.stringify(body),
      });
      if ((res.status === 429 || res.status === 503) && attempt < 2) {
        // 429 = the free tier is rate-limiting, 503 = the model is busy ("high demand"). Both pass: wait a little (longer the second time) and ask again; only then does the caller fall back.
        const ra = res.headers.get('retry-after');
        const secs = ra !== null && ra !== '' && Number.isFinite(Number(ra)) ? Number(ra) : 2 * (attempt + 1);
        const wait = Math.min(8000, secs * 1000);
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      if (!res.ok) throw new ProviderError(`Gemini ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 500)}`, res.status);
      return await res.json();
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new ProviderError(`Gemini request failed: ${(e as Error).name === 'AbortError' ? 'timed out' : (e as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new ProviderError('Gemini rate limit', 429);
}

export class GeminiLLM implements LLM {
  readonly available = true;
  constructor(private cfg: GeminiConfig) {}
  get name() { return `gemini:${this.cfg.modelSmall}/${this.cfg.modelLarge}`; }

  async complete(req: CompleteRequest): Promise<string> {
    const wanted = req.tier === 'small' ? this.cfg.modelSmall : this.cfg.modelLarge;
    const other = req.tier === 'small' ? this.cfg.modelLarge : this.cfg.modelSmall;
    try {
      return await this.generate(wanted, req, other !== wanted ? PREFERRED_BUDGET_MS : Infinity);
    } catch (e) {
      // A busy, rate-limited or slow model should not leave the customer without an answer: try the other model once before the caller falls back to its template.
      const transient = e instanceof ProviderError && (e.status === undefined || e.status === 429 || e.status === 503 || e.status >= 500);
      if (transient && other !== wanted) return await this.generate(other, req);
      throw e;
    }
  }

  private async generate(model: string, req: CompleteRequest, budgetMs = Infinity): Promise<string> {
    const generationConfig: Record<string, unknown> = { maxOutputTokens: (req.maxTokens ?? 400) + THINKING_HEADROOM, temperature: 0.2 };
    if (req.json) generationConfig.responseMimeType = 'application/json';
    const send = (withThinking: boolean) => call(this.cfg, `models/${model}:generateContent`, {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts: [{ text: req.user }] }],
      generationConfig: withThinking && this.cfg.thinkingBudget !== undefined ? { ...generationConfig, thinkingConfig: { thinkingBudget: this.cfg.thinkingBudget } } : generationConfig,
    }, GENERATE_TIMEOUT_MS, budgetMs);
    let data: any;
    try { data = await send(true); }
    catch (e) {
      // Newer models reject the old thinkingBudget shape with a 400. Ask again without it rather than failing.
      if (this.cfg.thinkingBudget !== undefined && e instanceof ProviderError && e.status === 400) data = await send(false);
      else throw e;
    }
    const parts: { text?: string; thought?: boolean }[] = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((p) => !p.thought).map((p) => p.text ?? '').join('').trim();
    if (!text) throw new ProviderError(`Gemini returned no text (${data?.candidates?.[0]?.finishReason ?? 'no candidate'})`);
    // A reply that was cut off is worse than none: the caller then uses its own checked template instead of showing half a sentence.
    if (data?.candidates?.[0]?.finishReason === 'MAX_TOKENS') throw new ProviderError('Gemini answer was cut off (MAX_TOKENS)');
    return text;
  }
}

export class GeminiEmbedder implements Embedder {
  readonly dim = EMBED_DIM;
  constructor(private cfg: GeminiConfig) {}
  get name() { return `gemini:${this.cfg.embedModel}:${EMBED_DIM}`; }

  async embed(texts: string[], task: EmbedTask): Promise<number[][]> {
    const taskType = task === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT';
    const model = `models/${this.cfg.embedModel}`;
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 90) {
      const chunk = texts.slice(i, i + 90);
      const data = await call(this.cfg, `${model}:batchEmbedContents`, {
        requests: chunk.map((t) => ({ model, content: { parts: [{ text: t.slice(0, 6000) }] }, taskType, outputDimensionality: this.dim })),
      }, EMBED_TIMEOUT_MS);
      const embeddings: { values: number[] }[] = data?.embeddings ?? [];
      if (embeddings.length !== chunk.length) throw new ProviderError('Gemini returned the wrong number of embeddings');
      // Truncated (Matryoshka) embeddings are not unit length, so normalise them for cosine search.
      out.push(...embeddings.map((e) => l2normalize(e.values)));
    }
    return out;
  }
}
