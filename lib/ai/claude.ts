import Anthropic from '@anthropic-ai/sdk';

/**
 * The app's one way to ask Claude for a structured answer: the plan reader, the designer and the
 * reviewer differ in their prompt, schema, effort and room to answer, and in nothing else. The
 * plan check (`lib/design/planCheck`) asks another way — a yes or no from Haiku that never throws —
 * and shares only the client.
 */

export class MissingApiKeyError extends Error {
  constructor() {
    super('ANTHROPIC_API_KEY is not configured');
    this.name = 'MissingApiKeyError';
  }
}

/** The client, or null with no key: the app works without one (CLAUDE.md, rule 8). */
export function claudeClient(apiKey: string | undefined = process.env.ANTHROPIC_API_KEY): Anthropic | null {
  return apiKey ? new Anthropic({ apiKey }) : null;
}

/** List prices, US dollars per million tokens: what a call costs, logged with it. */
export const PRICE_PER_MTOK: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};

export interface ClaudeUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  durationMs: number;
  /** The model that answered: another than asked for when a refusal was retried on it. */
  model: string;
  costUsd: number;
}

/** What a call cost; a model with no row is priced as the dearest known, never thrown over: the answer is paid for by then. */
export function callCostUsd(model: string, tokens: Pick<ClaudeUsage, 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>): number {
  const price = PRICE_PER_MTOK[model] ?? PRICE_PER_MTOK['claude-opus-5-6'];
  const usd = (tokens.inputTokens * price.input + tokens.outputTokens * price.output + tokens.cacheReadTokens * price.cacheRead + tokens.cacheWriteTokens * price.cacheWrite) / 1_000_000;
  return Math.round(usd * 10000) / 10000;
}

export interface ClaudeQuestion {
  /** Who is asking, for the errors: "The designer". */
  who: string;
  model: string;
  system: string;
  /** Keep the system prompt in the cache: for one that many calls share. */
  cacheSystem?: boolean;
  /** The JSON schema the answer keeps to. */
  schema: Record<string, unknown>;
  effort: 'low' | 'medium' | 'high';
  maxTokens: number;
  content: Anthropic.Beta.BetaContentBlockParam[];
  apiKey?: string;
  signal?: AbortSignal;
}

/** Asks, and gives back the answer's JSON, parsed and not yet checked. Throws without a key and on any answer that is not a whole one (`structuredAnswer`). */
export async function askClaude<T>(q: ClaudeQuestion): Promise<{ answer: T; usage: ClaudeUsage }> {
  const client = claudeClient(q.apiKey);
  if (!client) throw new MissingApiKeyError();
  const started = Date.now();
  // Streamed only to keep a long answer clear of the HTTP timeout; it is used whole.
  const stream = client.beta.messages.stream(
    {
      model: q.model,
      max_tokens: q.maxTokens,
      // A refusal here would be a false positive; the server retries it on another model. Haiku has no server-side fallback.
      ...(q.model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      thinking: { type: 'adaptive' },
      output_config: { effort: q.effort, format: { type: 'json_schema', schema: q.schema } },
      system: [{ type: 'text', text: q.system, ...(q.cacheSystem ? { cache_control: { type: 'ephemeral' as const } } : {}) }],
      messages: [{ role: 'user', content: q.content }],
    },
    q.signal ? { signal: q.signal } : undefined
  );
  const response = await stream.finalMessage();
  const answer = JSON.parse(structuredAnswer(response, q.who)) as T;
  const u = response.usage;
  const tokens = { inputTokens: u.input_tokens, outputTokens: u.output_tokens, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 };
  return { answer, usage: { ...tokens, durationMs: Date.now() - started, model: response.model, costUsd: callCostUsd(q.model, tokens) } };
}

/**
 * The JSON text of a structured answer, or a clear error where the call ended without a whole one.
 *
 * All of these arrive as HTTP 200: a refusal, an answer cut off at `max_tokens`, and (from Claude
 * Opus 5.6) `schema_enforcement_failed`, where the text may not match the schema and must not be used.
 * The callers fall back on any of them: the CV parser for a plan, the engine for a design.
 */
export function structuredAnswer(response: Anthropic.Beta.BetaMessage, who: string): string {
  const stop: string | null = response.stop_reason;
  if (stop === 'refusal') throw new Error(`${who} declined`);
  if (stop === 'max_tokens') throw new Error(`${who} ran out of room`);
  if (stop === 'schema_enforcement_failed') throw new Error(`${who} gave an answer outside the schema`);
  const block = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text');
  if (!block) throw new Error(`${who} returned nothing (stop_reason: ${stop})`);
  return block.text;
}
