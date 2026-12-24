import { describe, expect, it } from 'vitest';
import { layoutPlan, roomsForPiece } from '@/lib/design/layout/autoLayout';
import { box } from '@/lib/design/layout/composition';
import { partAt, studioParts } from '@/lib/design/plan/studio';
import { STYLE_IDS } from '@/lib/design/styles';
import { roomsFromWalls } from '@/lib/design/plan/walls';
import { pointInPolygon, roomEdges } from '@/lib/design/plan/planGeometry';
import type { FloorPlan, PlacedItem, PlanRoom, Wall } from '@/lib/design/types';
import { generatedFlat } from '../../helpers/generationAudit';
import { fixtureCatalog, fixturePlans } from '../../helpers/generationFixtures';

// A washing machine no bathroom took goes to the hall, a kitchen (a studio's kitchen half too) or the
// balcony (decision 3.6), and in a kitchen by its water: it stood by a studio's dining table, on the
// wall with most room, and in a kitchen half with no run at all.
const plans = new Map(fixturePlans().map((p) => [p.id, p.plan]));

/** What the floor a piece stands on is: its room's type, or its half's in a studio. */
function floorType(plan: FloorPlan, item: PlacedItem) {
  const room = plan.rooms.find((r) => r.id === item.roomId)!;
  return studioParts(room) ? studioParts(room)![partAt(room, item.position)].type : room.type;
}
const apart = (a: PlacedItem, b: PlacedItem) => {
  const [p, q] = [box(a), box(b)];
  return Math.hypot(Math.max(0, p.minX - q.maxX, q.minX - p.maxX), Math.max(0, p.minZ - q.maxZ, q.minZ - p.maxZ));
};

describe('a washing machine no bathroom took', () => {
  it('stands beside the kitchen run where a wall there is free', () => {
    // Industrial lays this kitchen another way, with no wall free by its run.
    for (const styleId of STYLE_IDS.filter((s) => s !== 'industrial')) {
      const { items } = generatedFlat('#393+front', plans.get('#393+front')!, fixtureCatalog(), styleId, 1);
      const washer = items.find((i) => i.slot === 'washer')!;
      expect(Math.min(...items.filter((i) => i.slot === 'kitchen_run' && i.roomId === washer.roomId).map((run) => apart(run, washer))), styleId).toBeLessThan(0.2);
    }
  }, 30_000);

  it('is never in a living room, nor in a kitchen with no run and no pipe, whichever room is a studio', () => {
    for (const [id, plan] of plans) {
      for (const studio of [null, ...plan.rooms.filter((r) => r.type !== 'studio' && r.areaM2 >= 9)]) {
        const flat = studio ? { ...plan, rooms: plan.rooms.map((r) => (r.id === studio.id ? { ...r, type: 'studio' as const } : r)) } : plan;
        const placed = layoutPlan(flat.rooms);
        for (const washer of placed.filter((i) => i.slot === 'washer')) {
          const on = floorType(flat, washer);
          expect(['bathroom', 'hallway', 'kitchen', 'balcony'], `${id} ${studio?.name}`).toContain(on);
          if (on === 'kitchen') expect(placed.some((i) => i.slot === 'kitchen_run' && i.roomId === washer.roomId), `${id} ${studio?.name}`).toBe(true);
        }
      }
    }
  }, 30_000);

  it('added by hand to the whole flat, is tried where it belongs before the largest room', () => {
    const rooms = plans.get('#393')!.rooms;
    const types = roomsForPiece('washer', rooms).map((r) => r.type);
    expect(types[0]).toBe('bathroom');
    const living = types.findIndex((t) => t === 'living_room' || t === 'bedroom');
    expect(living).toBeGreaterThan(Math.max(types.lastIndexOf('hallway'), types.lastIndexOf('kitchen'), types.lastIndexOf('balcony')));
    expect(roomsForPiece('bed_double', rooms)[0].type).toBe('bedroom');
    expect(roomsForPiece('washer', rooms)).toHaveLength(rooms.length);
  });

  it('leaves a hall wide enough to walk through, and goes to the kitchen before a narrow one', () => {
    const wall = (id: string, ax: number, az: number, bx: number, bz: number) => ({ id, a: { x: ax, z: az }, b: { x: bx, z: bz }, thicknessM: 0.12, heightM: 2.7 }) as Wall;
    const flat = (hall: number): PlanRoom[] => {
      const rooms = roomsFromWalls([
        wall('n', 0, 0, 6, 0), wall('e', 6, 0, 6, 6 + hall), wall('s', 6, 6 + hall, 0, 6 + hall), wall('w', 0, 6 + hall, 0, 0),
        wall('m', 0, 4, 6, 4), wall('k', 0, 4 + hall, 6, 4 + hall), wall('b', 1.7, 4 + hall, 1.7, 6 + hall),
      ]);
      const at = (z: number, x: number) => rooms.findIndex((r) => pointInPolygon({ x, z }, r.polygon));
      const types = new Map([[at(2, 3), 'kitchen'], [at(4 + hall / 2, 3), 'hallway'], [at(5 + hall, 0.8), 'bathroom'], [at(5 + hall, 4), 'bedroom']]);
      // The hall has a door in the middle of each end: it is walked through from one to the other.
      return rooms.map((r, i) => {
        const type = types.get(i) as PlanRoom['type'];
        const ends = type === 'hallway' ? roomEdges(r.polygon).filter((e) => e.length < 3) : [];
        return { ...r, type, openings: ends.map((e) => ({ id: `d${e.index}`, kind: 'door' as const, wallIndex: e.index, t: 0.5, widthM: 0.8, heightM: 2.05, sillM: 0 })) as PlanRoom['openings'] };
      });
    };
    const where = (rooms: PlanRoom[]) => rooms.find((r) => r.id === layoutPlan(rooms).find((i) => i.slot === 'washer')?.roomId)?.type;
    expect(where(flat(1.8))).toBe('hallway');
    expect(where(flat(1.2))).toBe('kitchen');
  });
});
