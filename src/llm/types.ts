export type EmbedTask = 'doc' | 'query';

export interface Embedder {
  readonly name: string;
  readonly dim: number;
  embed(texts: string[], task: EmbedTask): Promise<number[][]>;
}

export interface CompleteRequest {
  tier: 'small' | 'large'; // small = cheap and fast (extraction, FAQ); large = wording a decision
  system: string;
  user: string;
  json?: boolean;
  maxTokens?: number;
}

export interface LLM {
  readonly name: string;
  readonly available: boolean;
  complete(req: CompleteRequest): Promise<string>;
}

/** Thrown by remote providers so callers can record WHY they fell back to the deterministic path. */
export class ProviderError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}
