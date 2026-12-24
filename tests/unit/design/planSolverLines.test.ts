import { describe, expect, it } from 'vitest';
import { solvePlan, type RoughRoom } from '@/lib/design/reading/planSolver';

const rough = (id: string, x0: number, y0: number, x1: number, y1: number, extra: Partial<RoughRoom> = {}): RoughRoom => ({ id, box: { x0, y0, x1, y1 }, widthM: null, depthM: null, ...extra }) as RoughRoom;

describe('solvePlan — two walls a corridor apart stay two', () => {
  it('does not chain one wall into the next through the estimates between them', () => {
    // The sides come out about 1.8 % of the image apart, each within the snap of the next, the first
    // and the last 5.4 % apart: half a metre of a 9 m flat, taken off the rooms either side.
    const solved = solvePlan(
      [rough('a', 0.05, 0.05, 0.3, 0.393), rough('b', 0.32, 0.05, 0.6, 0.411), rough('c', 0.05, 0.439, 0.3, 0.95), rough('d', 0.32, 0.457, 0.6, 0.95)],
      { aspect: 1 }
    );
    const lines = (id: string) => solved.rooms.find((r) => r.id === id)!.lines;
    expect(lines('a').y1).toBe(lines('b').y1);
    expect(lines('c').y0).toBe(lines('d').y0);
    expect(lines('c').y0).toBeGreaterThan(lines('a').y1);
  });
});

describe('solvePlan — a drawn scale bar', () => {
  const rooms = [rough('a', 0.1, 0.1, 0.5, 0.6), rough('b', 0.51, 0.1, 0.9, 0.6)];

  it('gives the scale of a drawing with nothing else printed', () => {
    // 5 m over a quarter of the image's width: 20 m across.
    const solved = solvePlan(rooms, { aspect: 1, dimensions: [{ axis: 'x', from: 0.2, to: 0.45, at: 0.97, metres: 5 }] });
    expect(solved.scaleKnown).toBe(true);
    expect(solved.initialScale.x).toBeCloseTo(20, 3);
    expect(solved.initialScale.y).toBeCloseTo(20, 3);
  });

  it('is not listened to where the rooms have sizes of their own', () => {
    const solved = solvePlan([rough('a', 0.1, 0.1, 0.5, 0.6, { widthM: 4, depthM: 5 }), rooms[1]], { aspect: 1, dimensions: [{ axis: 'x', from: 0.2, to: 0.45, at: 0.97, metres: 9 }] });
    expect(solved.initialScale.x).toBeLessThan(12);
  });
});
