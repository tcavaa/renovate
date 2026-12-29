import { describe, expect, it } from 'vitest';
import { patchOf } from '@/lib/validations/patch';
import { categorySchema, shelfRoomSchema } from '@/lib/validations/category.schema';
import { decorPieceSchema } from '@/lib/validations/design.schema';
import { workerSelfSchema } from '@/lib/validations/partner.schema';
import { productSchema } from '@/lib/validations/product.schema';
import { storeSchema } from '@/lib/validations/store.schema';
import { workerSchema } from '@/lib/validations/worker.schema';

describe('an edit', () => {
  it.each([
    ['product', patchOf(productSchema)],
    ['category', patchOf(categorySchema)],
    ['studio room', patchOf(shelfRoomSchema)],
    ['store', patchOf(storeSchema)],
    ['worker', patchOf(workerSchema)],
    ['worker of their own', patchOf(workerSelfSchema)],
  ])('of a %s changes only what was sent: no default comes back for a field left out', (_, edit) => {
    expect(edit.parse({})).toEqual({});
  });

  it('keeps the field it sends, and still refuses a wrong one', () => {
    expect(patchOf(productSchema).parse({ isActive: false })).toEqual({ isActive: false });
    expect(patchOf(productSchema).safeParse({ isActive: 'no' }).success).toBe(false);
  });

  it('is not what a new row is made with: that one has its defaults', () => {
    expect(categorySchema.shape.isVisible.parse(undefined)).toBe(true);
  });
});

describe('a decor piece', () => {
  it('is saved with only the materials its family has', () => {
    const { materials } = decorPieceSchema.shape;
    expect(materials.safeParse({}).success).toBe(true);
    expect(materials.safeParse({ notASlot: {} }).success).toBe(false);
  });
});
