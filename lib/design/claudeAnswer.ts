import type Anthropic from '@anthropic-ai/sdk';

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
