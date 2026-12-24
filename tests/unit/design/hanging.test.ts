import { describe, expect, it } from 'vitest';
import { hangFault } from '@/lib/design/layout/hanging';
import { matchProducts, type CatalogProduct } from '@/lib/design/products/matcher';
import { refreshRoom } from '@/lib/design/plan/planGeometry';
import { auditScene } from '@/lib/design/layout/sceneAudit';
import type { Opening, PlacedItem, PlanRoom } from '@/lib/design/types';

/**
 * What hangs on a wall hangs on that wall: between its ends, under the ceiling, across no door or
 * window (docs/design-studio/layout-and-matching.md, "What the product has to clear").
 */

const product = (id: number, kind: string, widthCm: number, depthCm: number, heightCm: number): CatalogProduct => ({
  id, nameKa: `p${id}`, slug: `p${id}`, brand: null, categorySlug: kind, pricePerUnit: 1000, unit: 'piece', imageUrl: null, colorHex: null, textureUrl: null,
  model3dKind: kind, model3dUrl: `/models/p${id}.glb`, widthCm, depthCm, heightCm, styleTags: ['modern'], tags: [], isFeatured: false, specs: null, coveragePerUnit: null, store: null,
});
/** A room `w` × `d` with its corner at the origin: wall 0 runs along z = 0 and faces +z. */
const rect = (type: PlanRoom['type'], w: number, d: number, openings: Opening[] = []): PlanRoom =>
  refreshRoom({ id: 'r', type, name: 'r', polygon: [{ x: 0, z: 0 }, { x: w, z: 0 }, { x: w, z: d }, { x: 0, z: d }], heightM: 2.7, areaM2: 0, perimeterM: 0, openings });
const opening = (kind: Opening['kind'], x: number, wall: number, widthM: number, sillM = 0, heightM = 2.1): Opening => ({ id: `${kind}-${x}`, kind, wallIndex: 0, t: x / wall, widthM, heightM, sillM, roomId: 'r', exterior: false });
const slot = (kind: string, slotName: PlacedItem['slot'], x: number, size: [number, number, number], elevationM = 0): PlacedItem => ({
  id: kind, roomId: 'r', slot: slotName, kind, position: { x, z: size[1] / 2 }, rotation: 0, elevationM, size: { width: size[0], depth: size[1], height: size[2] }, product: null,
});
const print = (x: number) => slot('artwork', 'artwork', x, [0.6, 0.05, 0.6], 1.2);
const hang = (items: PlacedItem[], catalog: CatalogProduct[], room: PlanRoom) => matchProducts(items, catalog, { styleId: 'modern', rooms: [room] });
const span = (item: PlacedItem) => [item.position.x - item.size.width / 2, item.position.x + item.size.width / 2];

describe('hanging a piece on a wall', () => {
  it('moves one wider than its slot along the wall, back between its ends', () => {
    const room = rect('bedroom', 3, 4);
    const [hung] = hang([print(0.5)], [product(1, 'artwork', 150, 4, 60)], room);
    expect(hung.product?.productId).toBe(1);
    expect(span(hung)[0]).toBeGreaterThanOrEqual(-0.01);
    expect(hangFault(hung, room)).toBeNull();
  });

  it('takes one that fits before one wider than the wall, and hangs none when none fits', () => {
    const room = rect('bedroom', 1.2, 4);
    const wide = { ...product(1, 'artwork', 200, 4, 60), isFeatured: true };
    expect(hang([print(0.6)], [wide, product(2, 'artwork', 80, 4, 60)], room)[0].product?.productId).toBe(2);
    expect(hang([print(0.6)], [wide], room)[0].product).toBeNull();
  });

  it('keeps off a door beside it', () => {
    const room = rect('bedroom', 3, 4, [opening('door', 0.5, 3, 0.9)]);
    const [hung] = hang([print(1.4)], [product(1, 'artwork', 130, 4, 60)], room);
    expect(span(hung)[0]).toBeGreaterThanOrEqual(0.94);
    expect(hangFault(hung, room)).toBeNull();
  });

  it('hangs none too tall for the wall over a bed', () => {
    const room = rect('bedroom', 1.8, 4);
    const items = [slot('bed_double', 'bed', 0.9, [1.6, 2.05, 1.05]), print(0.9)];
    const bed = product(1, 'bed_double', 160, 205, 105);
    const tall = { ...product(2, 'artwork', 80, 4, 180), isFeatured: true };
    expect(hang(items, [bed, tall, product(3, 'artwork', 80, 4, 60)], room)[1].product?.productId).toBe(3);
    expect(hang(items, [bed, tall], room)[1].product).toBeNull();
    // On a longer wall it hangs beside the bed.
    const long = rect('bedroom', 4, 4);
    const beside = hang(items, [bed, tall], long)[1];
    expect(beside.product?.productId).toBe(2);
    expect(span(beside)[0]).toBeGreaterThanOrEqual(1.69);
    expect(hangFault(beside, long)).toBeNull();
  });
});

describe('the whole-flat check of what hangs', () => {
  const found = (item: PlacedItem, room: PlanRoom) => auditScene({ plan: { rooms: [room], metresPerPixel: null, bounds: { width: 10, depth: 10 }, source: 'manual', wallThicknessM: 0.2, technical: { points: [] } }, items: [item] }).map((i) => i.code).filter((c) => c.startsWith('hung_'));
  it('finds a print through a wall or the ceiling, and one across an opening', () => {
    const room = rect('hallway', 3, 4, [opening('window', 2, 3, 1, 0.9, 1.4)]);
    expect(found(print(0.5), room)).toEqual([]);
    expect(found(print(0.2), room)).toEqual(['hung_past_wall']);
    expect(found({ ...print(0.5), elevationM: 2.3 }, room)).toEqual(['hung_past_wall']);
    expect(found(print(1.4), room)).toEqual(['hung_across_opening']);
    // A bath's wall mixer hangs too; one standing on the floor does not.
    const mixer = slot('bath_mixer', 'bath_mixer', 0.2, [1, 0.1, 0.2], 0.6);
    expect(hangFault(mixer, room)).toBe('past_wall');
    expect(hangFault({ ...mixer, elevationM: 0 }, room)).toBeNull();
  });
});
