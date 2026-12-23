import { describe, expect, it } from 'vitest';

import { DESIGN_MODEL, PRICE_PER_MTOK } from '@/lib/design/aiDesign';
import { structuredAnswer } from '@/lib/design/claudeAnswer';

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

it('has a price for the model the designer runs on', () => {
  // The cost is worked out after the paid call: a missing row would throw the design away.
  expect(PRICE_PER_MTOK[DESIGN_MODEL]).toBeDefined();
});
