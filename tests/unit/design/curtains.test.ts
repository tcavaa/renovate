import { describe, expect, it } from 'vitest';
import { curtainRunsInto, dressWindows, fitCurtains } from '@/lib/design/layout/curtains';
import { refreshRoom } from '@/lib/design/plan/planGeometry';
import type { DecorPiece, PlacedItem, PlanRoom, SlotKind } from '@/lib/design/types';

/** Curtains fitted to what is free beside their windows (docs/design-studio/layout-and-matching.md). */

/** A room 4 m wide; its window, 1.4 m wide, `middle` along wall 0 (z = 0, facing +z). */
const roomWith = (middle: number): PlanRoom =>
  refreshRoom({ id: 'r', type: 'bedroom', name: 'r', polygon: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }], heightM: 2.7, areaM2: 0, perimeterM: 0, openings: [{ id: 'w', kind: 'window', wallIndex: 0, t: middle / 4, widthM: 1.4, heightM: 1.4, sillM: 0.9, roomId: 'r', exterior: true }] });
const product = { productId: 1, nameKa: 'c', nameEn: null, nameRu: null, slug: 'c', brand: null, pricePerUnit: 100, unit: 'piece', qty: 1, totalPrice: 100, imageUrl: null, colorHex: null, textureUrl: null, model3dUrl: null, categorySlug: 'curtain', store: null } as PlacedItem['product'];
const piece = (kind: string, slot: SlotKind, x: number, z: number, size: [number, number, number], patch: Partial<PlacedItem> = {}): PlacedItem => ({
  id: kind, roomId: 'r', slot, kind, position: { x, z }, rotation: 0, elevationM: 0, size: { width: size[0], depth: size[1], height: size[2] }, product, ...patch,
});
const curtain = (x: number) => piece('curtain', 'curtain', x, 0.09, [1.85, 0.12, 2.65]);
const wardrobe = (x: number) => piece('wardrobe', 'wardrobe', x, 0.3, [1, 0.6, 2.2]);
const ends = (item: PlacedItem) => [item.position.x - item.size.width / 2, item.position.x + item.size.width / 2];

describe('fitting a curtain to its window', () => {
  it('draws it in on the side a wardrobe stands, the window still covered', () => {
    const room = roomWith(2);
    // The window runs 1.3–2.7 m; the wardrobe's side is at 2.8 m.
    const items = [curtain(2), wardrobe(3.3)];
    expect(curtainRunsInto(items[0], room, items)).toBe('wardrobe');
    const [fitted, other] = fitCurtains(items, [room]);
    expect(ends(fitted)[0]).toBeCloseTo(1.075);
    expect(ends(fitted)[1]).toBeCloseTo(2.8);
    expect(curtainRunsInto(fitted, room, items)).toBeNull();
    expect(other).toBe(items[1]);
  });

  it('never uncovers the window, stops at the side wall, and is bought at its width', () => {
    const room = roomWith(0.75);
    const [fitted] = fitCurtains([{ ...curtain(0.75), size: { width: 2.6, depth: 0.12, height: 2.65 } }, wardrobe(1.94)], [room]);
    expect(ends(fitted)[0]).toBeCloseTo(0);
    expect(ends(fitted)[1]).toBeCloseTo(1.45);
    expect(fitted.product).toMatchObject({ qty: 1, totalPrice: 100 });
  });

  it('stands a lamp in front of the window before its curtain, and leaves a low chest under it', () => {
    const room = roomWith(1);
    // The window runs 0.3–1.7 m; the lamp in the corner reaches 25 cm in front of it.
    const lamp = piece('floor_lamp', 'floor_lamp', 0.275, 0.275, [0.55, 0.55, 1.6]);
    const chest = piece('dresser', 'dresser', 1.3, 0.24, [0.6, 0.45, 0.8]);
    const items = dressWindows([curtain(1), lamp, chest], [room]);
    expect(curtainRunsInto(items[0], room, items)).toBeNull();
    expect(items[1].position.z - 0.275).toBeCloseTo(0.15);
    expect(items[2]).toBe(chest);
    // With a table before it, it goes to the nearest place along a wall where no curtain hangs in it.
    const table = piece('coffee_table', 'coffee_table', 0.4, 0.8, [0.8, 0.45, 0.4]);
    const moved = dressWindows([curtain(1), lamp, table], [room]);
    expect(moved[1].position).not.toEqual(lamp.position);
    expect(curtainRunsInto(moved[0], room, moved)).toBeNull();
    // A calculation's pick stays where it was put.
    const picked = { ...lamp, origin: 'calculator' as const };
    expect(dressWindows([curtain(1), picked], [room])[1]).toBe(picked);
  });

  it('keeps out of joinery, and hangs as laid where nothing stands beside it', () => {
    const room = roomWith(2);
    const joinery: DecorPiece = { id: 'd', roomId: 'r', family: 'cabinet', wallIndex: 0, span: { from: 0, to: 1.2 }, height: { from: 0, to: 2.4 }, params: { sections: [{ kind: 'doors', widthMm: 1200, heightMm: 2400, depthMm: 600 }] }, materials: {}, itemId: null };
    expect(ends(fitCurtains([curtain(2)], [room], [joinery])[0])[0]).toBeCloseTo(1.2);
    const free = [curtain(2)];
    expect(fitCurtains(free, [room])[0]).toBe(free[0]);
  });
});
