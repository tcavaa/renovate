import { describe, expect, it } from 'vitest';
import { buildPlanFromReading, normaliseReading, type AiPlanReading } from '@/lib/design/reading/aiPlan';
import { polygonAreaM2 } from '@/lib/design/plan/planGeometry';
import { cutCorners, runsAtSlant } from '@/lib/design/reading/slants';
import type { Wall } from '@/lib/design/types';

const wall = (id: string, ax: number, az: number, bx: number, bz: number): Wall => ({ id, a: { x: ax, z: az }, b: { x: bx, z: bz }, thicknessM: 0.2, origin: 'existing' });
const box = [wall('top', 0, 0, 4, 0), wall('right', 4, 0, 4, 3), wall('bottom', 4, 3, 0, 3), wall('left', 0, 3, 0, 0)];

describe('cutCorners (A36)', () => {
  it('shortens the two walls of a corner to the slant and puts the slant between them', () => {
    const out = cutCorners(box, [{ from: { x: 3, z: 3 }, to: { x: 4, z: 2 } }]);
    expect(out).toHaveLength(5);
    expect(out.find((w) => w.id === 'bottom')!.a).toEqual({ x: 3, z: 3 });
    expect(out.find((w) => w.id === 'right')!.b).toEqual({ x: 4, z: 2 });
    expect(out.find((w) => w.id === 'slant-1')).toMatchObject({ a: { x: 3, z: 3 }, b: { x: 4, z: 2 } });
  });

  it('takes the whole of a wall it uses up, as a bay’s side', () => {
    const out = cutCorners(box, [{ from: { x: 3, z: 3 }, to: { x: 4, z: 0.1 } }]);
    expect(out.some((w) => w.id === 'right')).toBe(false);
    expect(out.find((w) => w.id === 'slant-1')!.b).toEqual({ x: 4, z: 0 });
  });

  it('is as thick as the plan’s walls, and so is the front of a bay between two of them', () => {
    const measured = box.map((w) => (w.id === 'right' ? { ...w, thicknessM: 0.08 } : w.id === 'bottom' ? { ...w, thicknessM: 0.3 } : w));
    const out = cutCorners(measured, [{ from: { x: 3, z: 3 }, to: { x: 4, z: 2 } }, { from: { x: 1, z: 3 }, to: { x: 0, z: 2 } }]);
    expect(out.filter((w) => w.id.startsWith('slant-') || w.id === 'bottom').map((w) => w.thicknessM)).toEqual([0.2, 0.2, 0.2]);
    expect(out.find((w) => w.id === 'right')!.thicknessM).toBe(0.08);
  });

  it('leaves a corner a third wall joins, a slant across nothing, and a wall drawn a little off', () => {
    const joined = [...box, wall('inner', 4, 3, 6, 3)];
    expect(cutCorners(joined, [{ from: { x: 3, z: 3 }, to: { x: 4, z: 2 } }])).toEqual(joined);
    expect(cutCorners(box, [{ from: { x: 1.5, z: 1.2 }, to: { x: 2.2, z: 1.9 } }])).toEqual(box);
    expect(runsAtSlant({ x: 0, z: 0 }, { x: 3, z: 0.1 })).toBe(false);
  });
});

describe('a read plan with a bay window', () => {
  // A 5 × 4 m room with a bay 2.4 m wide and 0.8 m deep below it, on a picture 10 m across and down.
  const reading: AiPlanReading = {
    unitSystem: 'metric',
    rooms: [
      {
        name: 'Living',
        type: 'living_room',
        areaLabel: null,
        parts: [
          { box: { x0: 0.1, y0: 0.1, x1: 0.6, y1: 0.5 }, widthLabel: '5.0', depthLabel: '4.0' },
          { box: { x0: 0.23, y0: 0.5, x1: 0.47, y1: 0.58 }, widthLabel: null, depthLabel: null },
        ],
      },
    ],
    slants: [
      { from: { x: 0.23, y: 0.5 }, to: { x: 0.31, y: 0.58 } },
      { from: { x: 0.39, y: 0.58 }, to: { x: 0.47, y: 0.5 } },
    ],
    openings: [
      { kind: 'window', roomA: 'Living', roomB: null, side: 'left', from: { x: 0.25, y: 0.52 }, to: { x: 0.29, y: 0.56 }, widthLabel: null, hinge: null, swingsInto: null },
      { kind: 'window', roomA: 'Living', roomB: null, side: 'bottom', from: { x: 0.32, y: 0.58 }, to: { x: 0.38, y: 0.58 }, widthLabel: null, hinge: null, swingsInto: null },
    ],
    notes: null,
  };

  it('has the bay’s slanted sides, and the window in one of them', () => {
    const { plan } = buildPlanFromReading(normaliseReading(reading));
    const [room] = plan.rooms;
    expect(plan.rooms).toHaveLength(1);
    // 20 m² and a trapezium 2.4 and 0.8 m wide, 0.8 m deep — not the 1.9 m² of its rectangle.
    expect(polygonAreaM2(room.polygon)).toBeGreaterThan(20.9);
    expect(polygonAreaM2(room.polygon)).toBeLessThan(21.7);
    const edge = (i: number) => ({ a: room.polygon[i], b: room.polygon[(i + 1) % room.polygon.length] });
    const slanted = room.polygon.map((_, i) => i).filter((i) => runsAtSlant(edge(i).a, edge(i).b));
    expect(slanted).toHaveLength(2);
    const windows = room.openings.filter((o) => o.kind === 'window');
    expect(windows).toHaveLength(2);
    expect(windows.filter((o) => slanted.includes(o.wallIndex))).toHaveLength(1);
  });

  it('is the rectangle it was in a reading from before slants', () => {
    const { plan } = buildPlanFromReading(normaliseReading({ ...reading, slants: undefined }));
    expect(plan.rooms[0].polygon.length).toBe(8);
  });
});
