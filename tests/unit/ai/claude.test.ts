import { describe, expect, it } from 'vitest';

import { callCostUsd, claudeClient, PRICE_PER_MTOK, structuredAnswer } from '@/lib/ai/claude';
import { DESIGN_MODEL } from '@/lib/design/designer/aiDesign';
import { PLAN_MODEL } from '@/lib/design/reading/aiPlan';

const answer = (stop_reason: string, content: unknown[] = [{ type: 'text', text: '{"rooms":[]}' }]) => ({ stop_reason, content }) as never;

describe('structuredAnswer', () => {
  it('gives the text of a whole answer', () => {
    expect(structuredAnswer(answer('end_turn', [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"a":1}' }]), 'The designer')).toBe('{"a":1}');
  });

  it.each([
    ['refusal', 'declined'],
    ['max_tokens', 'ran out of room'],
    ['schema_enforcement_failed', 'outside the schema'],
  ])('refuses the text of an answer that ended with %s', (stop, message) => {
    expect(() => structuredAnswer(answer(stop), 'The designer')).toThrow(message);
  });

  it('says so when there is no text', () => {
    expect(() => structuredAnswer(answer('end_turn', []), 'The designer')).toThrow('returned nothing');
  });
});

it('has a price for the models the app runs on, and prices any other without throwing', () => {
  // The cost is worked out after the paid call: a missing row would throw the design away.
  for (const model of [DESIGN_MODEL, PLAN_MODEL]) expect(PRICE_PER_MTOK[model]).toBeDefined();
  const tokens = { inputTokens: 15_497, outputTokens: 5_490, cacheReadTokens: 0, cacheWriteTokens: 6_240 };
  expect(callCostUsd('claude-opus-5-6', tokens)).toBeCloseTo(0.203, 3);
  expect(callCostUsd('claude-some-other', tokens)).toBeGreaterThan(0);
});

it('gives no client without a key', () => {
  expect(claudeClient('')).toBeNull();
});
