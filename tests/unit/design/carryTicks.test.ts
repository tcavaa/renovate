import { describe, expect, it } from 'vitest';
import { carriedQuantities, carriedTicks, quantitiesFromCalculator, ticksFromCalculator } from '@/lib/design/budget/carryTicks';
import { priceScene } from '@/lib/design/budget/pricing';
import { tickFor } from '@/lib/design/budget/ticks';
import { picksFromCalculator, pickEdits } from '@/lib/design/fromCalculator';
import { carriedEdits } from '@/lib/design/designer/generateScene';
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

describe('quantities carried from one dressing of the flat to another', () => {
  const doors = (ids: string[], productId: number | null) => ids.map((id) => opening(id, 'door', productId));

  it('follow the same doors into another product, and keep a material’s figure', () => {
    const quantities = { [tickFor.opening(1)]: 2, 'material:cement': 12, [tickFor.finish(5)]: 30 };
    const after = board(doors(['a', 'b', 'c'], 11));
    const carried = carriedQuantities(quantities, board(doors(['a', 'b', 'c'], 1)), after);
    expect(carried).toEqual({ [tickFor.opening(11)]: 2, 'material:cement': 12, [tickFor.finish(5)]: 30 });
    const cost = priceScene(after.plan, { styleId: 'modern', mode: 'full', budgetGel: null, items: [], finishes: [], electrical: [], quantities: carried }, { homeState: 'white_frame' });
    expect(cost.lines.find((l) => l.tick === tickFor.opening(11))).toMatchObject({ qty: 2, originalQty: 3, total: 200 });
  });

  it('keep the difference where the design has more of them', () => {
    const before = board([], ['1', '2', '3', '4'].map((id) => socket(id, 5)));
    const after = board([], ['1', '2', '3', '4', '5', '6'].map((id) => socket(id, 5)));
    expect(carriedQuantities({ [tickFor.fixture(5)]: 3 }, before, after)).toEqual({ [tickFor.fixture(5)]: 5 });
    expect(carriedQuantities({ [tickFor.fixture(5)]: 6 }, before, after)).toEqual({ [tickFor.fixture(5)]: 8 });
    // All new points, none of the old: by their kind.
    expect(carriedQuantities({ [tickFor.fixture(5)]: 3 }, before, board([], [socket('x', 6), socket('y', 6)]))).toEqual({ [tickFor.fixture(6)]: 1 });
  });

  it('never leave less than was asked for on a shorter line', () => {
    const before = board(doors(['a', 'b', 'c', 'd', 'e'], 1));
    expect(carriedQuantities({ [tickFor.opening(1)]: 2 }, before, board(doors(['a', 'b', 'c'], 11)))).toEqual({ [tickFor.opening(11)]: 2 });
    expect(carriedQuantities({ [tickFor.opening(1)]: 2 }, before, board(doors(['a'], 11)))).toEqual({});
  });

  it('put two lines’ changes together when they become one', () => {
    const before = board([...doors(['a', 'b'], 1), ...doors(['c', 'd'], 2)]);
    expect(carriedQuantities({ [tickFor.opening(1)]: 1, [tickFor.opening(2)]: 1 }, before, board(doors(['a', 'b', 'c', 'd'], 11)))).toEqual({ [tickFor.opening(11)]: 2 });
  });

  it('are let go when the line is counted in another unit, and the same map when nothing changes', () => {
    const now = board([opening('w', 'window', null)]);
    const quantities = { [tickFor.openingEstimate('w')]: 3 };
    expect(carriedQuantities(quantities, now, board([opening('w', 'window', 12)]))).toEqual({});
    expect(carriedQuantities(quantities, now, now)).toBe(quantities);
  });

  it('from the calculation go over the design’s own on a line, and leave its other lines', () => {
    const calc = board(doors(['a', 'b'], 1));
    const kept = { [tickFor.opening(1)]: 5, 'item:x': 2 };
    expect(quantitiesFromCalculator({ [tickFor.opening(1)]: 1, [tickFor.furniture('a', 7, 0)]: 3, [tickFor.pick('sanitary_global')]: 2 }, calc, calc, kept)).toEqual({ [tickFor.opening(1)]: 1, 'item:x': 2 });
  });
});

describe('a piece ticked off the calculation', () => {
  const pick = (productId: number, qty = 1): SelectedProduct => ({ productId, nameKa: `p${productId}`, pricePerUnit: 10, unit: 'piece', qty, totalPrice: 10 * qty, imageUrl: null });
  const item = (id: string, productId: number, extra: Partial<PlacedItem> = {}) => ({ id, roomId: 'a', slot: 'sofa', kind: 'sofa_3seat', position: { x: 2, z: 2 }, elevationM: 0, rotation: 0, size: { width: 2, depth: 1, height: 0.8 }, product: product(productId), origin: 'calculator', ...extra }) as PlacedItem;

  it('stands in the design and is not bought there, copy by copy, wherever it was moved', () => {
    const furniture = { a: [pick(7), pick(7), pick(8, 2)], b: [pick(9)] };
    const picks = picksFromCalculator({ sanitary_global: pick(16) }, furniture, { excluded: [tickFor.furniture('a', 7, 1), tickFor.furniture('a', 8, 0), tickFor.furniture('b', 9, 0), tickFor.pick('sanitary_global')] });
    const items = [item('s1', 7), item('s2', 7), item('c1', 8), item('c2', 8), item('m', 9, { pickedFor: 'b' } as Partial<PlacedItem>), item('basin', 16), item('style', 7, { origin: 'style' })];
    const { excluded: out } = pickEdits(items, flat([]), picks);
    expect(out).toEqual(['s2', 'c1', 'c2', 'm', 'basin'].map(tickFor.item));
    // The generation puts both kinds together.
    const plan = flat([opening('d', 'door', 11)]);
    expect(carriedEdits({ excluded: [tickFor.opening(1)], quantities: {} }, board([opening('d', 'door', 1)]), { plan, electrical: [], items }, picks).excluded).toEqual([tickFor.opening(11), ...out]);
  });

  it('is bought as many times as the calculation’s sheet was changed to', () => {
    const edits = (qty: number, pieces: number) => pickEdits(Array.from({ length: pieces }, (_, i) => item(`c${i}`, 8)), flat([]), picksFromCalculator({}, { a: [pick(8, 4)] }, { quantities: { [tickFor.furniture('a', 8, 0)]: qty } }));
    expect(edits(6, 4)).toEqual({ excluded: [], quantities: { 'item:c0': 3 } });
    expect(edits(2, 4)).toEqual({ excluded: ['item:c2', 'item:c3'], quantities: {} });
    expect(edits(4, 4)).toEqual({ excluded: [], quantities: {} });
    // A pick for the whole flat, over the pieces placed for it; a line ticked off stays off.
    const basins = [item('b1', 16), item('b2', 16)];
    const whole = (excluded: string[] = []) => pickEdits(basins, flat([]), picksFromCalculator({ sanitary_global: pick(16, 2) }, {}, { excluded, quantities: { [tickFor.pick('sanitary_global')]: 3 } }));
    expect(whole()).toEqual({ excluded: [], quantities: { 'item:b1': 2 } });
    expect(whole([tickFor.pick('sanitary_global')])).toEqual({ excluded: ['item:b1', 'item:b2'], quantities: {} });
  });
});
