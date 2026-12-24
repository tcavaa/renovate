import { describe, expect, it } from 'vitest';
import { roomsFromWalls } from '@/lib/design/plan/walls';
import { ROOM_PROGRAMS } from '@/lib/design/products/catalog';
import type { Wall } from '@/lib/design/types';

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
});
