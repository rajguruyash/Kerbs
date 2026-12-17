import { createMemoryApp, type MemoryApp, type MemoryAppOptions } from '../src/node/bootstrap.js';
import type { ChatResponse } from '../src/support/types.js';

/** A fixed "now", so every demo order is in the same situation on every run. */
export const NOW = new Date('2026-12-17T12:00:00Z');

export const makeApp = (opts: MemoryAppOptions = {}) => createMemoryApp({ now: NOW, ...opts });

/** Plays a conversation and returns every response. */
export async function converse(app: MemoryApp, turns: string[]): Promise<ChatResponse[]> {
  const out: ChatResponse[] = [];
  let sid: string | undefined;
  for (const t of turns) {
    const r = await app.agent.handle(sid, t);
    sid = r.sessionId;
    out.push(r);
  }
  return out;
}

export const last = <T>(xs: T[]) => xs[xs.length - 1];
