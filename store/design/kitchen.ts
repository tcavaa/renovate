/** The made-to-measure kitchen: its corner, its length, the material it is made in. */

import { settleFitted } from '@/lib/design/layout/fitted';
import { KITCHEN_LENGTH_M, kitchenToWall, stretchedKitchen, withKitchenMaterial, withKitchenMaterials } from '@/lib/design/layout/kitchen';
import { KITCHEN_LEG_M, kitchenLeg, kitchenLegOf, radiatorObstacles, runFromCorner, runIntoCorner } from '@/lib/design/layout/kitchenCorner';
import { linkedDecor } from './joinery';
import type { KitchenActions } from './actions';
import type { DesignContext } from './context';

export const kitchenActions = ({ set, get, commit }: DesignContext): KitchenActions => ({
  setKitchenCorner: (itemId, corner) => {
    let ok = false;
    commit((s) => {
      const run = s.items.find((i) => i.id === itemId);
      const room = run && s.plan?.rooms.find((r) => r.id === run.roomId);
      if (!run || !room) return null;
      const was = kitchenLegOf(itemId, s.items);
      const without = s.items.filter((i) => i.legOf !== itemId);
      // A leg drawn as joinery (how a corner was first made) gives way to the furniture.
      const decor = s.decor.some((d) => d.params.corner) ? s.decor.filter((d) => !d.params.corner) : s.decor;
      if (!corner) {
        if (without.length === s.items.length && decor === s.decor) return null;
        ok = true;
        return { items: without, decor, selectedItemId: itemId };
      }
      // The run fills its corner first; the leg goes on from it along the next wall — neither over a radiator.
      const radiators = radiatorObstacles(s.plan);
      const inCorner = runIntoCorner(run, room, corner, [...without, ...radiators]);
      const items = inCorner ? without.map((i) => (i.id === itemId ? inCorner : i)) : without;
      const legs = inCorner ? kitchenLeg(inCorner, room, corner, [...items, ...radiators], decor, was ? was.size.width : KITCHEN_LEG_M.initial) : [];
      if (legs.length === 0) return null;
      ok = true;
      return { items: [...items, ...legs], decor };
    });
    return ok;
  },
  setKitchenLegLength: (itemId, lengthM) => {
    let ok = false;
    commit((s) => {
      const run = s.items.find((i) => i.id === itemId);
      const room = run && s.plan?.rooms.find((r) => r.id === run.roomId);
      const was = kitchenLegOf(itemId, s.items);
      if (!run || !room || !was?.legCorner) return null;
      // Built again from its corner at the new length: the leg, and the wall cabinets over it.
      const without = s.items.filter((i) => i.legOf !== itemId);
      const legs = kitchenLeg(run, room, was.legCorner, [...without, ...radiatorObstacles(s.plan)], s.decor, lengthM);
      if (legs.length === 0) return null;
      ok = true;
      return { items: [...without, ...legs] };
    });
    return ok;
  },

  setKitchenMaterial: (itemId, product) => commit((s) => ({ items: s.items.map((i) => (i.id === itemId ? withKitchenMaterial(i, product, true) : i)) })),

  // The material is bought again for the new façade by `ensureKitchenMaterials`, which the
  // studio runs whenever a kitchen's length changes (`kitchenMaterialSignature`).
  setKitchenLength: (itemId, widthM) => {
    const { items, plan } = get();
    const item = items.find((i) => i.id === itemId);
    const room = item && plan?.rooms.find((r) => r.id === item.roomId);
    // A corner kitchen grows from its corner: the end the leg is at stays there.
    const leg = item ? kitchenLegOf(item.id, items) : null;
    const length = Math.min(KITCHEN_LENGTH_M.max, Math.max(KITCHEN_LENGTH_M.min, widthM));
    const next = item && room ? (leg?.legCorner ? runFromCorner(item, room, leg.legCorner, length, items.filter((i) => i.legOf !== item.id)) : stretchedKitchen(item, widthM, room, items)) : null;
    if (!next) return false;
    commit((s) => {
      const moved = s.items.map((i) => (i.id === itemId ? next : i));
      return s.plan ? settleFitted(linkedDecor(s), moved, s.plan.rooms) : { items: moved };
    });
    return true;
  },

  stretchKitchenToWall: (itemId) => {
    const { items, plan } = get();
    const item = items.find((i) => i.id === itemId);
    const room = item && plan?.rooms.find((r) => r.id === item.roomId);
    const next = item && room ? kitchenToWall(item, room, items) : null;
    if (!next) return false;
    commit((s) => {
      const moved = s.items.map((i) => (i.id === itemId ? next : i));
      return s.plan ? settleFitted(linkedDecor(s), moved, s.plan.rooms) : { items: moved };
    });
    return true;
  },
  ensureKitchenMaterials: (catalog) => {
    const { items, styleId } = get();
    if (catalog.length === 0) return;
    const next = withKitchenMaterials(items, catalog, styleId);
    if (next !== items) set({ items: next });
  },
});
