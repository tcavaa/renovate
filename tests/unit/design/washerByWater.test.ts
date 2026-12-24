import { describe, expect, it } from 'vitest';
import { layoutPlan, roomsForPiece } from '@/lib/design/layout/autoLayout';
import { box } from '@/lib/design/layout/composition';
import { partAt, studioParts } from '@/lib/design/plan/studio';
import { STYLE_IDS } from '@/lib/design/styles';
import type { FloorPlan, PlacedItem } from '@/lib/design/types';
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
});
