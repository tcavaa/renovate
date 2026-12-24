import { describe, expect, it } from 'vitest';
import { settleDining } from '@/lib/design/layout/diningGroup';
import { inDoorway } from '@/lib/design/layout/manipulate';
import { refreshRoom } from '@/lib/design/plan/planGeometry';
import type { Opening, PlacedItem, PlanRoom } from '@/lib/design/types';

// The dining table and its chairs moved as one, once the bought table's size put a chair in a door's
// way or before a radiator (`settleDining`).

const door = (t: number): Omit<Opening, 'roomId' | 'id'> => ({ kind: 'door', wallIndex: 0, t, widthM: 0.8, heightM: 2.05, sillM: 0, exterior: false });
function room(w: number, d: number, openings: Array<Omit<Opening, 'roomId' | 'id'>> = []): PlanRoom {
  return refreshRoom({ id: 'k', type: 'kitchen', name: 'k', polygon: [{ x: 0, z: 0 }, { x: w, z: 0 }, { x: w, z: d }, { x: 0, z: d }], heightM: 2.7, areaM2: 0, perimeterM: 0, openings: openings.map((o, i) => ({ ...o, id: `o${i}`, roomId: 'k' })) });
}
const piece = (id: string, slot: PlacedItem['slot'], x: number, z: number, width: number, depth: number, rotation = 0): PlacedItem => ({ id, roomId: 'k', slot, kind: slot, position: { x, z }, rotation, elevationM: 0, size: { width, depth, height: 0.8 }, product: null });
/** A 1.2 × 0.8 m table at (x, z) with a chair at each long side and each end. */
const group = (x: number, z: number): PlacedItem[] => [
  piece('t', 'dining_table', x, z, 1.2, 0.8),
  piece('n', 'dining_chair', x, z - 0.6, 0.45, 0.45),
  piece('s', 'dining_chair', x, z + 0.6, 0.45, 0.45, Math.PI),
  piece('e', 'dining_chair', x + 0.8, z, 0.45, 0.45, -Math.PI / 2),
  piece('w', 'dining_chair', x - 0.8, z, 0.45, 0.45, Math.PI / 2),
];
const find = (items: PlacedItem[], id: string) => items.find((i) => i.id === id)!;

describe('a dining table settled with its chairs', () => {
  it('moves off a door’s way, every chair as it stood to the table', () => {
    const r = room(4, 4, [door(0.5)]);
    const items = group(2, 1.5);
    expect(inDoorway(find(items, 'n'), r)).toBe(true);
    const out = settleDining(items, [r], {}, []);
    expect(out).toHaveLength(5);
    expect(out.some((i) => inDoorway(i, r))).toBe(false);
    const by = { x: find(out, 't').position.x - 2, z: find(out, 't').position.z - 1.5 };
    expect(Math.hypot(by.x, by.z)).toBeLessThan(0.5);
    for (const item of items) {
      expect(find(out, item.id).position.x - item.position.x).toBeCloseTo(by.x, 6);
      expect(find(out, item.id).position.z - item.position.z).toBeCloseTo(by.z, 6);
    }
  });

  it('moves off the floor a radiator keeps clear', () => {
    const r = room(4, 4);
    const strip = { minX: 0, maxX: 0.4, minZ: 1.2, maxZ: 2.4 };
    const out = settleDining(group(1.2, 1.8), [r], { k: [strip] }, []);
    expect(find(out, 'w').position.x - 0.225).toBeGreaterThanOrEqual(0.4 - 0.011);
  });

  it('leaves alone a group in nobody’s way, and one the person locked', () => {
    const r = room(4, 4, [door(0.5)]);
    const clear = group(2, 2.4);
    expect(settleDining(clear, [r], {}, [])).toBe(clear);
    const locked = group(2, 1.5).map((i) => ({ ...i, locked: true }));
    expect(settleDining(locked, [r], {}, [])).toBe(locked);
  });

  it('never stands in another piece, and where no place is clear takes away only the chair in the door’s way', () => {
    // 2.6 m deep with a cupboard along the far wall: nowhere to go.
    const r = room(2.2, 2.6, [door(0.5)]);
    const cupboard = piece('c', 'bookshelf', 1.1, 2.4, 2.2, 0.4);
    const out = settleDining([...group(1.1, 1.45).filter((i) => i.id !== 'e'), cupboard], [r], {}, []);
    expect(out.map((i) => i.id).sort()).toEqual(['c', 's', 't', 'w']);
    expect(find(out, 't').position).toEqual({ x: 1.1, z: 1.45 });
    // The last two chairs stay whatever they stand in.
    const two = [...group(1.1, 1.45).filter((i) => i.id === 't' || i.id === 'n' || i.id === 's'), cupboard];
    expect(settleDining(two, [r], {}, [])).toHaveLength(4);
  });
});
