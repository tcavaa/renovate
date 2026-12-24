import { describe, expect, it } from 'vitest';
import { roomsFromWalls } from '@/lib/design/plan/walls';
import { ROOM_PROGRAMS } from '@/lib/design/products/catalog';
import { layoutPlan } from '@/lib/design/layout/autoLayout';
import { refreshRoom } from '@/lib/design/plan/planGeometry';
import type { PlanRoom, Wall } from '@/lib/design/types';

const box = (w: number, d: number): Wall[] =>
  [[0, 0, w, 0], [w, 0, w, d], [w, d, 0, d], [0, d, 0, 0]].map(([ax, az, bx, bz], i) => ({ id: `w${i}`, a: { x: ax, z: az }, b: { x: bx, z: bz }, thicknessM: 0.12, heightM: 2.7 }) as Wall);

describe('small rooms', () => {
  it('calls a leftover cell no WC fits in a closet, a bigger one a bathroom', () => {
    expect(roomsFromWalls(box(1, 1.1))[0]?.type).toBe('closet');
    expect(roomsFromWalls(box(1.6, 2))[0]?.type).toBe('bathroom');
  });

  it('gives a closet of any size its wardrobes', () => {
    expect(ROOM_PROGRAMS.closet.find((e) => e.kind === 'wardrobe')?.minAreaM2).toBe(0);
  });

  it('stands a cupboard in a closet a metre wide, clear of its door', () => {
    // 1.08 × 2.14 m, the door in the middle of a long side: the narrowest wardrobe (1.17 m) has no wall there.
    const closet = refreshRoom({ id: 'c', type: 'closet', name: 'c', polygon: [{ x: 0, z: 0 }, { x: 1.08, z: 0 }, { x: 1.08, z: 2.14 }, { x: 0, z: 2.14 }], heightM: 2.7, areaM2: 0, perimeterM: 0, openings: [{ id: 'd', kind: 'door', wallIndex: 3, t: 0.5, widthM: 0.7, heightM: 2.1, sillM: 0, roomId: 'c', exterior: false }] } as PlanRoom);
    const cupboards = layoutPlan([closet], { styleId: 'scandinavian' }).filter((i) => i.slot === 'wardrobe');
    expect(cupboards.length).toBeGreaterThan(0);
    for (const c of cupboards) {
      expect(c.size.depth).toBeLessThan(0.4);
      // On an end wall, out of the door's 70 cm.
      expect(Math.min(c.position.z, 2.14 - c.position.z) + c.size.depth / 2).toBeLessThan(0.73);
    }
  });
});
