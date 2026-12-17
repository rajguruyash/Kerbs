import type { GeminiConfig } from './llm/gemini.js';

/** Everything the app reads from the environment: Worker vars and secrets on Cloudflare, `.env` locally. */
export interface EnvVars {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL_SMALL?: string;
  GEMINI_MODEL_LARGE?: string;
  GEMINI_EMBED_MODEL?: string;
  GEMINI_THINKING_BUDGET?: string;
  /** How long to wait for Gemini to write an answer (default 60). Raise it for a slow model. */
  GEMINI_TIMEOUT_SECONDS?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  ADMIN_TOKEN?: string;
  SESSION_SECRET?: string;
  CHAT_RATE_PER_MINUTE?: string;
  CHECKOUT_RATE_PER_MINUTE?: string;
  PORT?: string;
}

export interface Config {
  gemini?: GeminiConfig;
  supabase?: { url: string; serviceKey: string };
  adminToken?: string;
  /** Signs the login cookie. Falls back to the Supabase key, then to a random per-process value (everyone is signed out on restart). */
  sessionSecret: string;
  chatRate: number;
  checkoutRate: number;
  port: number;
}

const num = (v: string | undefined, d: number) => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? n : d; };
// Made on first use, not at load: Cloudflare Workers refuse to generate random values in global scope.
let fallbackSecret: string | undefined;
const randomSecret = () => (fallbackSecret ??= crypto.randomUUID() + crypto.randomUUID());
const clean = (v: string | undefined) => { const t = v?.trim(); return t ? t : undefined; };

export function readConfig(env: EnvVars | Record<string, string | undefined> = {}): Config {
  const e = env as EnvVars;
  const key = clean(e.GEMINI_API_KEY);
  const url = clean(e.SUPABASE_URL);
  const serviceKey = clean(e.SUPABASE_SERVICE_ROLE_KEY);
  const thinking = clean(e.GEMINI_THINKING_BUDGET);
  return {
    gemini: key ? {
      apiKey: key,
      // Model names change often. These are the defaults; override them with GEMINI_MODEL_* if Google AI Studio lists others.
      modelSmall: clean(e.GEMINI_MODEL_SMALL) ?? 'gemini-3.5-flash-lite',
      modelLarge: clean(e.GEMINI_MODEL_LARGE) ?? 'gemini-3.8-flash',
      embedModel: clean(e.GEMINI_EMBED_MODEL) ?? 'gemini-embedding-001',
      timeoutMs: clean(e.GEMINI_TIMEOUT_SECONDS) && Number(e.GEMINI_TIMEOUT_SECONDS) > 0 ? Number(e.GEMINI_TIMEOUT_SECONDS) * 1000 : undefined,
      thinkingBudget: thinking !== undefined && Number.isFinite(Number(thinking)) ? Number(thinking) : undefined,
    } : undefined,
    supabase: url && serviceKey ? { url, serviceKey } : undefined,
    adminToken: clean(e.ADMIN_TOKEN),
    sessionSecret: clean(e.SESSION_SECRET) ?? serviceKey ?? randomSecret(),
    chatRate: num(e.CHAT_RATE_PER_MINUTE, 20),
    checkoutRate: num(e.CHECKOUT_RATE_PER_MINUTE, 6),
    port: num(e.PORT, 3000),
  };
}
