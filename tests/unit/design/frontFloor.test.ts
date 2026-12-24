import { describe, expect, it } from 'vitest';
import { layoutRoom } from '@/lib/design/layout/autoLayout';
import { box, frontFloor } from '@/lib/design/layout/composition';
import { footprintInRoom, footprintsOverlap } from '@/lib/design/layout/manipulate';
import { STYLE_IDS } from '@/lib/design/styles';
import { getArchetype } from '@/lib/design/products/catalog';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import { generatedFlat } from '../../helpers/generationAudit';
import { fixtureCatalog, fixturePlans } from '../../helpers/generationFixtures';

// The floor a person stands on before a basin (45 cm), a fridge (60 cm) and a shop's wardrobe (50 cm):
// kept by the layout where another spot or a smaller piece keeps it, and by the products chosen.
const catalog = fixtureCatalog();
const plans = new Map(fixturePlans().map((p) => [p.id, p.plan]));

/** What stands on the floor before a piece, or 'wall' where the room ends there first. */
function before(item: PlacedItem, room: PlanRoom, items: PlacedItem[]): string[] {
  const front = frontFloor(item)!;
  const asides = ['dining_chair', 'office_chair', 'stool', 'coffee_table'];
  const standing = items.filter((o) => o.id !== item.id && o.roomId === room.id && o.elevationM < 0.05 && !getArchetype(o.kind)?.ghost && !asides.includes(o.slot));
  return [...(footprintInRoom(front, room.polygon) ? [] : ['wall']), ...standing.filter((o) => footprintsOverlap(front, box(o))).map((o) => o.kind)];
}

describe('the floor before a piece', () => {
  it('is measured from its front, before its middle', () => {
    const piece = { slot: 'wardrobe' as const, position: { x: 1, z: 0.3 }, rotation: 0, size: { width: 1, depth: 0.6, height: 2 } };
    const front = frontFloor(piece)!;
    expect([front.minX, front.maxX, front.minZ, front.maxZ].map((n) => Math.round(n * 100) / 100)).toEqual([0.7, 1.3, 0.6, 1.1]);
    expect(frontFloor({ ...piece, slot: 'dresser' })).toBeNull();
  });

  // #394's and #386's bedrooms: the wardrobe was laid 3-5 cm from the bed with a smaller one, or another wall, free.
  it.each([['#394', 'r1'], ['#386', 'r1'], ['#386', 'r4'], ['#385', 'r1']])('%s %s: a wardrobe opens, whatever the style', (id, name) => {
    const plan = plans.get(id)!;
    const room = plan.rooms.find((r) => r.name === name)!;
    const laid = layoutRoom(room);
    const wardrobe = laid.find((i) => i.slot === 'wardrobe')!;
    expect(before(wardrobe, room, laid)).toEqual([]);
    for (const styleId of STYLE_IDS) {
      const scene = generatedFlat(id, plan, catalog, styleId, 1);
      for (const item of scene.items.filter((i) => i.roomId === room.id && i.slot === 'wardrobe')) expect(before(item, room, scene.items), styleId).toEqual([]);
    }
  }, 30_000);

  // #392 and #373: the washing machine and the table stood in the way of the fridge's door.
  it.each(['#392', '#393', '#408', '#373'])('%s: a fridge keeps 60 cm, whatever the style', (id) => {
    for (const styleId of STYLE_IDS) {
      const scene = generatedFlat(id, plans.get(id)!, catalog, styleId, 1);
      for (const item of scene.items.filter((i) => i.slot === 'fridge')) expect(before(item, scene.plan.rooms.find((r) => r.id === item.roomId)!, scene.items), styleId).toEqual([]);
    }
  }, 30_000);
});
