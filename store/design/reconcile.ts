/** A plan edit carried through to everything that stands on the plan. */

import { defaultFinishes, keepChosen } from '@/lib/design/designer/generateScene';
import { finishQuantity } from '@/lib/design/finishes/finishQuantity';
import { cellPolygon, patchInRange } from '@/lib/design/finishes/paint';
import { pointInPolygon, roomEdges } from '@/lib/design/plan/planGeometry';
import { withRoomNames } from '@/lib/design/plan/roomNames';
import { withPartialWallSeparators, withSplitRoomTypes } from '@/lib/design/plan/separators';
import { rebuildRooms } from '@/lib/design/plan/walls';
import { reprojectElectrical } from '@/lib/design/technical/electrical';
import { round2 } from '@/lib/round';
import type { FloorPlan, PlanRoom, SurfaceFinish, Wall } from '@/lib/design/types';
import type { DesignState } from './state';

/** A plan edit that changed the rooms: prune what belonged to rooms that are gone, re-home the rest. */
export const reconcile = (s: DesignState, drawn: FloorPlan): Partial<DesignState> => {
  // A partial wall standing in a living room or a kitchen is carried on across it by a room
  // separator, which follows the wall and goes with it (`withPartialWallSeparators`); a
  // room a separator cuts off takes its type from the one it came out of.
  const edited = withSplitRoomTypes(s.plan?.rooms ?? [], withPartialWallSeparators(drawn));
  // Whatever the edit did to the rooms — one drawn, one taken away, two merged — the names
  // the app gave are dealt again: a kind with one room has no number, a kind with several
  // is numbered 1…n (`withRoomNames`). A plan already dealt comes back as it was.
  const named = withRoomNames(edited.rooms);
  const plan = named === edited.rooms ? edited : { ...edited, rooms: named };
  const rooms = new Set(plan.rooms.map((r) => r.id));
  const items = s.items.flatMap((item) => {
    if (rooms.has(item.roomId)) return [item];
    // Its room merged into a neighbour: the piece stays where it stands if a room is there.
    const home = plan.rooms.find((r) => pointInPolygon(item.position, r.polygon));
    return home ? [{ ...item, roomId: home.id }] : [];
  });
  const finishes = fitToPlan(keepChosen(defaultFinishes(plan, s.styleId), s.finishes.filter((f) => rooms.has(f.roomId))), plan);
  const electrical = reprojectElectrical(
    s.electrical.filter((p) => rooms.has(p.roomId)),
    plan
  );
  // A decor piece goes with its room; one on a wall that moved is fitted again where it is drawn.
  const decor = s.decor.some((d) => !rooms.has(d.roomId)) ? s.decor.filter((d) => rooms.has(d.roomId)) : s.decor;
  return {
    plan,
    items,
    finishes,
    electrical,
    decor,
    focusRoomId: s.focusRoomId && rooms.has(s.focusRoomId) ? s.focusRoomId : null,
    selectedItemId: s.selectedItemId && items.some((i) => i.id === s.selectedItemId) ? s.selectedItemId : null,
  };
};

export const withWalls = (s: DesignState, walls: Wall[]): Partial<DesignState> | null => {
  if (!s.plan) return null;
  return reconcile(s, rebuildRooms(s.plan, walls));
};

/**
 * What was painted on part of a room has to still be on the room after its walls moved: a
 * strip past the end of a wall that got shorter, a wall the outline no longer has, a floor
 * tile the room no longer reaches are dropped rather than priced and drawn in thin air.
 *
 * And every finish left is measured again on its room as the room now stands, by the rule
 * the save route measures it with (`finishQuantity`): a room made bigger used to keep its
 * old floor area in the budget — a 12 m² floor on a 20 m² room — until the page was loaded
 * again from what the server had saved.
 */
function fitToPlan(finishes: SurfaceFinish[], plan: FloorPlan): SurfaceFinish[] {
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  return finishes.flatMap((finish) => {
    const room = rooms.get(finish.roomId);
    if (!room) return [];
    let fitted = finish;
    if (finish.wallIndex != null) {
      const edge = roomEdges(room.polygon).find((e) => e.index === finish.wallIndex);
      if (!edge) return [];
      if (finish.span) {
        const to = Math.min(finish.span.to, edge.length);
        if (to - finish.span.from < 0.05) return [];
        if (to !== finish.span.to) fitted = { ...finish, span: { from: finish.span.from, to } };
      }
    }
    if (finish.cells) {
      // Floor tiles are squares of the room's grid; on a wall the same list is patches of
      // that wall's own grid, so each is measured against the thing it was painted on.
      const kept =
        finish.surface === 'wall' && finish.wallIndex != null
          ? finish.cells.filter((cell) => patchInRange(room, finish.wallIndex!, cell))
          : finish.cells.filter((cell) => cellPolygon(room, cell).length > 0);
      if (kept.length === 0) return [];
      if (kept.length !== finish.cells.length) fitted = { ...fitted, cells: kept };
    }
    return [measured(room, fitted)];
  });
}

/** A finish's product counted over what the finish covers on its room now (`finishQuantity`). */
function measured(room: PlanRoom, finish: SurfaceFinish): SurfaceFinish {
  if (!finish.product) return finish;
  const qty = finishQuantity(room, finish);
  if (Math.abs(qty - finish.product.qty) < 1e-9) return finish;
  return { ...finish, product: { ...finish.product, qty, totalPrice: round2(finish.product.pricePerUnit * qty) } };
}
