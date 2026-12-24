/**
 * The floor a piece takes and the floor kept free round it, as boxes: a piece as built (`builtFloor`),
 * what is kept clear round a WC or an island (`keptRound`), a kitchen run's working floor, and whose
 * front floor counts.
 */

import { ISLAND_CLEAR_M } from '@/lib/design/layout/autoLayout';
import { floorFootprint, footprintOf, pieceWall, type Footprint } from '@/lib/design/layout/manipulate';
import { axes } from '@/lib/design/layout/pieceGeometry';
import { isCustomKitchenSlot } from '@/lib/design/products/kinds';
import { KITCHEN_CIRCULATION_M, WC_BOX_DEPTH_M, WC_SIDE_M } from '@/lib/design/rules/rules';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';

/** The kitchen's own pieces: the run, what hangs over it and what stands at its end or before it. */
export function isKitchenFurniture(item: Pick<PlacedItem, 'slot'>): boolean {
  return item.slot === 'fridge' || isCustomKitchenSlot(item.slot);
}

/** The working floor in front of a kitchen run: as wide as the run, `KITCHEN_CIRCULATION_M` deep (the layout's `clearanceBox`). */
export function workingFloor(run: Pick<PlacedItem, 'position' | 'rotation' | 'size'>): Footprint {
  const { forward } = axes(run.rotation);
  const ahead = run.size.depth / 2 + KITCHEN_CIRCULATION_M / 2;
  return footprintOf({ x: run.position.x + forward.x * ahead, z: run.position.z + forward.z * ahead }, { width: run.size.width, depth: KITCHEN_CIRCULATION_M }, run.rotation);
}

/**
 * The floor a piece takes once generation has built round it, as a box where it stands: a shower
 * its tray and glass (`floorFootprint`, `floorTaken`); a WC with its back on a wall the box its
 * concealed cistern is built into behind it as well (`wcBoxes`, `WC_BOX_DEPTH_M` deep), which stands
 * the WC that much further out (`clearOfDecor`) — a WC matched flush to the wall beside a shower
 * was pushed out by its box into the shower's tray; anything else its own box.
 */
export function builtFloor(item: PlacedItem, room: PlanRoom): Footprint {
  if (item.slot !== 'toilet' || item.elevationM >= 0.05 || !pieceWall(item, room)) return floorFootprint(item);
  const { forward } = axes(item.rotation);
  const ahead = WC_BOX_DEPTH_M / 2;
  return footprintOf({ x: item.position.x + forward.x * ahead, z: item.position.z + forward.z * ahead }, { width: item.size.width, depth: item.size.depth + WC_BOX_DEPTH_M }, item.rotation);
}

/**
 * What the layout keeps clear round a piece, as a box where it stands (`stand` in `autoLayout`):
 * a WC 40 cm either side of its centre (`WC_SIDE_M`), as deep as the WC — the layout's box, not the
 * cistern's box the WC is stood out by besides (measured that deep, it re-chose basins the app's
 * own check, `wc_side_tight`, never faulted); an island 1.2 m all round (`ISLAND_CLEAR_M`). Null for
 * anything else.
 */
export function keptRound(item: PlacedItem): Footprint | null {
  if (item.elevationM >= 0.05) return null;
  if (item.slot === 'toilet') return footprintOf(item.position, { ...item.size, width: Math.max(item.size.width, 2 * WC_SIDE_M) }, item.rotation);
  if (item.slot !== 'kitchen_island') return null;
  const box = footprintOf(item.position, item.size, item.rotation);
  return { minX: box.minX - ISLAND_CLEAR_M, maxX: box.maxX + ISLAND_CLEAR_M, minZ: box.minZ - ISLAND_CLEAR_M, maxZ: box.maxZ + ISLAND_CLEAR_M };
}

/** Whether a piece on the floor before another is in the way of whoever uses it: not a chair or a stool, moved aside, nor a coffee table. */
export const standsBefore = (item: PlacedItem): boolean => !MOVED_ASIDE.has(item.slot);

const MOVED_ASIDE: ReadonlySet<string> = new Set(['dining_chair', 'office_chair', 'stool', 'coffee_table']);

/** An axis box as a piece standing square on it: what the tests of a piece (`inDoorway`) take. */
export function boxPose(box: Footprint): Pick<PlacedItem, 'position' | 'rotation' | 'size'> {
  return { position: { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 }, rotation: 0, size: { width: box.maxX - box.minX, depth: box.maxZ - box.minZ, height: 0 } };
}
