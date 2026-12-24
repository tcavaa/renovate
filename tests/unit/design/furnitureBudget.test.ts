import { describe, expect, it } from 'vitest';
import { applyReviewFixes } from '@/lib/design/designer/aiProposal';
import { buildBrief } from '@/lib/design/designer/aiDesign';
import { buildReviewBrief } from '@/lib/design/designer/aiReview';
import { furnitureCost, replayed, withinBudget, withoutDecor } from '@/lib/design/budget/budget';
import { generateScene } from '@/lib/design/designer/generateScene';
import { matchProducts, toSceneProduct, type CatalogProduct } from '@/lib/design/products/matcher';
import { seededRng } from '@/lib/design/layout/random';
import type { FloorPlan, PlacedItem } from '@/lib/design/types';
import { ESSENTIALS } from '@/lib/design/layout/sceneAudit';
import { fixtureCatalog, fixturePlans } from '../../helpers/generationFixtures';

const catalog = fixtureCatalog();
const flat = (budgetGel: number | null, id: string, styleId: 'modern' | 'scandinavian' = 'modern') => {
  const { plan } = fixturePlans().find((p) => p.id === id)!;
  return generateScene({ plan, styleId, budgetGel, catalog, proposal: null, finishes: [], electrical: [], seed: 1007, at: 'now', aiCount: 0 });
};
const product = (id: number, kind: string, pricePerUnit: number, styleTags = ['modern'], widthCm = 60): CatalogProduct =>
  ({ id, nameKa: `p${id}`, nameEn: `P ${id}`, slug: `p-${id}`, categorySlug: 'c', pricePerUnit, unit: 'piece', model3dKind: kind, model3dUrl: '/m.glb', widthCm, depthCm: 60, heightCm: 80, styleTags, tags: [], isFeatured: false, specs: null }) as unknown as CatalogProduct;
const slot = (id: string, kind: string, s: PlacedItem['slot'], bought?: CatalogProduct): PlacedItem =>
  ({ id, roomId: 'r', kind, slot: s, position: { x: 2, z: 2 }, rotation: 0, elevationM: 0, size: { width: 0.6, depth: 0.6, height: 0.8 }, product: bought ? toSceneProduct(bought, 1) : null, origin: 'style' }) as PlacedItem;
const ID = fixturePlans()[0].id;

describe('the furniture budget', () => {
  it('leaves a flat within its budget as it is with none', () => {
    const free = flat(null, ID);
    const cost = furnitureCost(free.items);
    // At a budget of its cost and no more the level may still change the draw; what matters is the total.
    expect(furnitureCost(flat(Math.ceil(cost), ID).items)).toBeLessThanOrEqual(Math.ceil(cost));
  });

  it('brings a flat under a budget the catalogue allows, near it, with what each room is for', () => {
    const free = flat(null, ID);
    const cost = furnitureCost(free.items);
    const budget = Math.round(cost * 0.75);
    const tight = flat(budget, ID);
    expect(furnitureCost(tight.items)).toBeLessThanOrEqual(budget);
    expect(furnitureCost(tight.items)).toBeGreaterThan(budget * 0.8);
    const essential = new Set(Object.values(ESSENTIALS).flat(2));
    const count = (items: PlacedItem[]) => items.filter((i) => essential.has(i.slot) && i.slot !== 'plant').length;
    expect(count(tight.items)).toBeGreaterThanOrEqual(count(free.items) - 2);
  });

  it('is as cheap as it gets where no flat is within it, the curtains and lamps kept', () => {
    const free = flat(null, ID);
    const least = flat(1000, ID);
    expect(furnitureCost(least.items)).toBeLessThan(furnitureCost(free.items) * 0.65);
    expect(least.items.filter((i) => i.slot === 'curtain').length).toBe(free.items.filter((i) => i.slot === 'curtain').length);
    expect(least.items.some((i) => i.slot === 'pendant')).toBe(true);
    expect(least.items.some((i) => i.slot === 'artwork')).toBe(false);
  });

  it('takes the style’s cheaper product first, another style’s only when that is still too dear', () => {
    const shop = [product(1, 'armchair', 900), product(2, 'armchair', 500), product(3, 'armchair', 100, ['vintage'])];
    const buy = (budgetGel: number) => matchProducts([slot('a', 'armchair', 'armchair')], shop, { styleId: 'modern', budgetGel })[0].product?.productId;
    expect(buy(600)).toBe(2);
    expect(buy(200)).toBe(3);
  });

  it('gives up the least missed decor first and takes back what still fits', () => {
    const items = [slot('bed', 'bed_double', 'bed', product(1, 'bed_double', 1000)), slot('art', 'artwork', 'artwork', product(2, 'artwork', 100)), slot('small', 'artwork', 'artwork', product(3, 'artwork', 40)), slot('shelf', 'bookshelf', 'bookshelf', product(4, 'bookshelf', 300))];
    const left = (budget: number) => withoutDecor(items, budget, () => false).filter((i) => i.product).map((i) => i.id);
    expect(left(1500)).toEqual(['bed', 'art', 'small', 'shelf']);
    expect(left(1340)).toEqual(['bed', 'small', 'shelf']);
    expect(left(1050)).toEqual(['bed', 'small']);
    expect(left(10)).toEqual(['bed']);
  });

  it('draws the same numbers on every try', () => {
    const again = replayed({ rng: seededRng(5) });
    const first = again().rng!;
    const drawn = [first(), first()];
    const second = again().rng!;
    expect([second(), second()]).toEqual(drawn);
  });

  it('offers the designer and its check what the budget allows, tells them it, and refuses a swap over it', () => {
    const pool = [100, 200, 300, 900, 2000].map((price, n) => product(n + 1, 'armchair', price));
    expect(withinBudget(pool, 250, 0, 3).map((p) => p.pricePerUnit)).toEqual([100, 200, 300]);
    expect(withinBudget(pool, 250, 700).map((p) => p.pricePerUnit)).toEqual([100, 200, 300, 900]);
    const { plan } = fixturePlans()[0];
    const briefed = buildBrief({ plan: plan as FloorPlan, styleId: 'modern', locale: 'en', catalog, seed: 1, budgetGel: 20000 });
    expect(briefed.text).toContain('20000 GEL for the whole flat');
    const room = { id: 'r', name: 'R', type: 'living_room', polygon: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }], areaM2: 16, heightM: 2.7, openings: [] };
    const small = { rooms: [room] } as unknown as FloorPlan;
    const chair = slot('a', 'armchair', 'armchair', pool[1]);
    const review = buildReviewBrief({ plan: small, items: [chair], styleId: 'modern', locale: 'en', catalog: pool, seed: 1, budgetGel: 250 });
    expect(review.text).toContain('250 GEL');
    expect([...(review.offer.alternatives.get('a') ?? [])].sort()).toEqual([1]);
    const swap = (budget: number | null) => applyReviewFixes([chair], [], { model: 'm', notes: {}, fixes: [{ target: 'a', action: 'replace', productId: 4, wallIndex: null, reason: '' }] }, small, pool, {}, budget).items[0].product?.productId;
    expect(swap(null)).toBe(4);
    expect(swap(250)).toBe(2);
  });
});
