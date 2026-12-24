import { describe, expect, it } from 'vitest';
import { shownSpecs } from '@/lib/catalog/shownSpecs';

describe('shownSpecs', () => {
  it('shows what people wrote and not what the engine keeps', () => {
    expect(shownSpecs({ source: 'library', triangles: 4668, normalUrl: '/t.webp', colors: ['#fff'], 'მასალა': 'MDF', 'Fire class': 2 })).toEqual([['მასალა', 'MDF'], ['Fire class', '2']]);
  });
  it('takes a product with no specs', () => {
    expect(shownSpecs(null)).toEqual([]);
    expect(shownSpecs([])).toEqual([]);
  });
});
