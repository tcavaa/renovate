import { describe, expect, it } from 'vitest';
import { carriedTicks, ticksFromCalculator } from '@/lib/design/budget/carryTicks';
import { priceScene } from '@/lib/design/budget/pricing';
import { tickFor } from '@/lib/design/budget/ticks';
import { picksFromCalculator, pickTicks } from '@/lib/design/fromCalculator';
import { generatedTicks } from '@/lib/design/designer/generateScene';
import { refreshRoom } from '@/lib/design/plan/planGeometry';
import type { SelectedProduct } from '@/lib/calculator/types';
import type { ElectricalPoint, FloorPlan, Opening, PlacedItem, SceneProduct } from '@/lib/design/types';

/** What was ticked off follows the door, the fitting or the piece — not the product it had that day. */

const product = (id: number): SceneProduct => ({ productId: id, nameKa: `p${id}`, slug: `p${id}`, brand: null, pricePerUnit: 100, unit: 'piece', qty: 1, totalPrice: 100, imageUrl: null, colorHex: null, textureUrl: null, model3dUrl: null, categorySlug: 'doors', store: null });
const opening = (id: string, kind: 'door' | 'window', productId: number | null, extra: Partial<Opening> = {}): Opening => ({ id, kind, roomId: 'a', wallIndex: 0, t: 0.5, widthM: 0.9, heightM: 2, sillM: 0, exterior: kind === 'window', product: productId == null ? null : product(productId), ...extra });
const flat = (openings: Opening[]): FloorPlan => ({
  rooms: [{ ...refreshRoom({ id: 'a', type: 'living_room', name: 'a', polygon: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 4 }, { x: 0, z: 4 }], heightM: 2.7, areaM2: 0, perimeterM: 0, openings: [] }), openings }],
  metresPerPixel: null,
  bounds: { width: 5, depth: 4 },
  source: 'manual',
  wallThicknessM: 0.12,
});
const board = (openings: Opening[], electrical: ElectricalPoint[] = []) => ({ plan: flat(openings), electrical });
const socket = (id: string, productId: number | null) => ({ id, kind: 'socket', roomId: 'a', position: { x: 1, z: 0 }, elevationM: 0.3, rotation: 0, product: productId == null ? null : product(productId) }) as unknown as ElectricalPoint;

describe('ticks carried from one dressing of the flat to another', () => {
  it('keep a door and its window off the sheet in another style', () => {
    const before = board([opening('d', 'door', 1), opening('w', 'window', 2)]);
    const after = board([opening('d', 'door', 11), opening('w', 'window', 12)]);
    expect(carriedTicks([tickFor.opening(1), 'labour:tiling'], before, after)).toEqual(['labour:tiling', tickFor.opening(11)]);
    const excluded = carriedTicks([tickFor.opening(1), tickFor.opening(2)], before, after);
    const cost = priceScene(after.plan, { styleId: 'modern', mode: 'full', budgetGel: null, items: [], finishes: [], electrical: [], excluded }, { homeState: 'white_frame' });
    expect(cost.lines.filter((l) => l.section === 'openings').length).toBeGreaterThan(0);
    expect(cost.openingsTotal).toBe(0);
  });

  it('take a line off only when everything on it was off', () => {
    const before = board([opening('d1', 'door', 1), opening('d2', 'door', 2)]);
    const same = board([opening('d1', 'door', 11), opening('d2', 'door', 11)]);
    expect(carriedTicks([tickFor.opening(1)], before, same)).toEqual([]);
    expect(carriedTicks([tickFor.opening(1), tickFor.opening(2)], before, same)).toEqual([tickFor.opening(11)]);
  });

  it('read a new fitting by its kind, and an estimate and a product as the one thing they are', () => {
    const before = board([opening('d', 'door', null)], [socket('s1', 5)]);
    const after = board([opening('d', 'door', 11)], [socket('s1', 5), socket('s2', 6)]);
    expect(carriedTicks([tickFor.openingEstimate('d'), tickFor.fixture(5)], before, after).sort()).toEqual([tickFor.fixture(5), tickFor.fixture(6), tickFor.opening(11)].sort());
    expect(carriedTicks([tickFor.openingEstimate('d')], before, after)).toEqual([tickFor.opening(11)]);
  });

  it('are the same list when nothing changes', () => {
    const now = board([opening('d', 'door', 1)]);
    const list = [tickFor.opening(1), 'material:x'];
    expect(carriedTicks(list, now, now)).toBe(list);
  });

  it('from the calculation add to the design’s own and leave the calculation’s own lines behind', () => {
    const calc = board([opening('d', 'door', 1)]);
    const design = board([opening('other', 'door', 11)]);
    expect(ticksFromCalculator([tickFor.opening(1), tickFor.pick('sanitary_global'), tickFor.furniture('a', 7, 0)], calc, design, ['item:x'])).toEqual(['item:x', tickFor.opening(11)]);
  });
});

describe('a piece ticked off the calculation', () => {
  const pick = (productId: number, qty = 1): SelectedProduct => ({ productId, nameKa: `p${productId}`, pricePerUnit: 10, unit: 'piece', qty, totalPrice: 10 * qty, imageUrl: null });
  const item = (id: string, productId: number, extra: Partial<PlacedItem> = {}) => ({ id, roomId: 'a', slot: 'sofa', kind: 'sofa_3seat', position: { x: 2, z: 2 }, elevationM: 0, rotation: 0, size: { width: 2, depth: 1, height: 0.8 }, product: product(productId), origin: 'calculator', ...extra }) as PlacedItem;

  it('stands in the design and is not bought there, copy by copy, wherever it was moved', () => {
    const furniture = { a: [pick(7), pick(7), pick(8, 2)], b: [pick(9)] };
    const picks = picksFromCalculator({ sanitary_global: pick(16) }, furniture, [tickFor.furniture('a', 7, 1), tickFor.furniture('a', 8, 0), tickFor.furniture('b', 9, 0), tickFor.pick('sanitary_global')]);
    const items = [item('s1', 7), item('s2', 7), item('c1', 8), item('c2', 8), item('m', 9, { pickedFor: 'b' } as Partial<PlacedItem>), item('basin', 16), item('style', 7, { origin: 'style' })];
    const out = pickTicks(items, flat([]), picks);
    expect(out).toEqual(['s2', 'c1', 'c2', 'm', 'basin'].map(tickFor.item));
    // The generation puts both kinds together.
    const plan = flat([opening('d', 'door', 11)]);
    expect(generatedTicks([tickFor.opening(1)], board([opening('d', 'door', 1)]), { plan, electrical: [], items }, picks)).toEqual([tickFor.opening(11), ...out]);
  });
});
