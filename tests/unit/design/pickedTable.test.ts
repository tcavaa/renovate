import { describe, expect, it } from 'vitest';
import { layOutFlat } from '@/lib/design/designer/generateScene';
import { diningCluster } from '@/lib/design/layout/composition';
import { footprintInRoom, footprintOf, footprintsOverlap } from '@/lib/design/layout/manipulate';
import { refreshRoom } from '@/lib/design/plan/planGeometry';
import { viewingQuad } from '@/lib/design/layout/engine/screen';
import { footprintQuad, quadsOverlap } from '@/lib/design/rules/rules';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { FloorPlan, Opening } from '@/lib/design/types';
import { fixtureCatalog } from '../../helpers/generationFixtures';

// A long dining table picked in the calculator for a living room with no place of its own for one: the
// lounge is laid out again round a place kept for it, not the table stood against the sofa.

const hole = (kind: 'door' | 'window', wallIndex: number, t: number, widthM: number): Omit<Opening, 'id' | 'roomId'> => ({ kind, wallIndex, t, widthM, heightM: kind === 'door' ? 2.05 : 1.4, sillM: kind === 'door' ? 0 : 0.9, exterior: kind === 'window' });
const living = refreshRoom({
  id: 'l', type: 'living_room', name: 'l', heightM: 2.7, areaM2: 0, perimeterM: 0,
  polygon: [{ x: 0, z: 0 }, { x: 4.34, z: 0 }, { x: 4.34, z: 3.78 }, { x: 0, z: 3.78 }],
  openings: [hole('door', 0, 0.4, 0.9), hole('window', 0, 0.77, 1.3), hole('door', 2, 0.806, 0.85)].map((o, i) => ({ ...o, id: `o${i}`, roomId: 'l' })),
});
const plan = { version: 1, rooms: [living] } as unknown as FloorPlan;
const catalog = fixtureCatalog();
const table: CatalogProduct = { ...catalog.find((p) => p.model3dKind === 'dining_table')!, id: 999001, slug: 'long-table', widthCm: 293, depthCm: 124, heightCm: 75 };
const lay = (seed: number) => layOutFlat({ plan, styleId: 'scandinavian', budgetGel: null, catalog: [...catalog, table], proposal: null, seed, calculatorPicks: { furniture: [{ roomId: 'l', productId: table.id }], productIds: [] } as never });

describe('a long table picked for a living room', () => {
  it('stands out of the sitting group, the sofa and the TV on its unit still there', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { items, rooms } = lay(seed);
      const own = items.filter((i) => i.roomId === 'l');
      const picked = own.find((i) => i.product?.productId === table.id);
      expect(picked, `seed ${seed}`).toBeDefined();
      for (const slot of ['sofa', 'tv', 'tv_unit', 'coffee_table']) expect(own.some((i) => i.slot === slot), `${slot}, seed ${seed}`).toBe(true);
      // A way past it (the 1.2 m a laid table keeps is more than a small room has beside a 3 m one).
      expect(diningCluster(rooms[0], items)!.gap, `seed ${seed}`).toBeGreaterThanOrEqual(0.73);
      // Not between the sofa and the screen either.
      const at = (slot: string) => own.find((i) => i.slot === slot)!;
      const far = Math.hypot(at('tv_unit').position.x - at('sofa').position.x, at('tv_unit').position.z - at('sofa').position.z);
      expect(quadsOverlap(viewingQuad(at('sofa').position, at('sofa').rotation, at('sofa').size.width, at('sofa').size.depth, far), footprintQuad(picked!), 0.01), `view, seed ${seed}`).toBe(false);
      const box = footprintOf(picked!.position, picked!.size, picked!.rotation);
      expect(footprintInRoom(box, rooms[0].polygon)).toBe(true);
      for (const o of own.filter((i) => ['sofa', 'tv_unit', 'coffee_table', 'armchair', 'bookshelf'].includes(i.slot))) expect(footprintsOverlap(box, footprintOf(o.position, o.size, o.rotation), 0.02), `${o.slot}, seed ${seed}`).toBe(false);
    }
  });

  it('is laid the same way twice from one seed', () => {
    expect(lay(2).items).toEqual(lay(2).items);
  });
});
