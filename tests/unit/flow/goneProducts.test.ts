import { beforeEach, describe, expect, it } from 'vitest';
import { unseenGoneProducts, useSaveProblems } from '@/lib/flow/saveQueue';

const product = (productId: number) => ({ productId, nameKa: `p${productId}`, nameEn: null, nameRu: null });
const unseen = () => unseenGoneProducts(useSaveProblems.getState(), 9).map((p) => p.productId);

describe('the notice of products no longer sold', () => {
  beforeEach(() => useSaveProblems.setState({ goneProducts: {}, goneSeen: {} }));

  it('names each once for both halves, stays closed once closed, and returns when another goes', () => {
    const { reportGone, dismissGone } = useSaveProblems.getState();
    reportGone('design', 9, [product(1), product(2)]);
    reportGone('calculator', 9, [product(2)]);
    expect(unseen()).toEqual([2, 1]);
    dismissGone(9);
    reportGone('design', 9, [product(1)]);
    expect(unseen()).toEqual([]);
    reportGone('design', 9, [product(1), product(3)]);
    expect(unseen()).toEqual([2, 1, 3]);
    reportGone('design', 9, []);
    reportGone('calculator', 9, []);
    expect(unseen()).toEqual([]);
  });
});
