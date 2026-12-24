/**
 * Doors and windows as the layout engine sees them: the floor each door keeps clear, and what stands
 * across an opening.
 */

import type { Archetype, Size3 } from '@/lib/design/products/catalog';
import { isPassage, pointOnEdge, roomEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { Opening, PlanRoom, Vec2 } from '@/lib/design/types';
import { doorClearFloor, doorLeastFloor, type DoorClearRect } from '@/lib/design/rules/rules';
import { doorFloor } from '../pieceGeometry';
import { doorStillWorks } from '../composition';
import type { Box, Pose, RuleContext } from './types';
import { boxFor, overlapsAny } from './geometry';

/**
 * Whether a piece squared into the corner at `corner` — its back on `back`, its side on `side` —
 * stands across a window or a door of either wall that it is tall enough to block (`coversOpening`).
 * Not a railing: a planter stands against a balcony's railing, the light comes in over it.
 */
export function cornerCoversOpening(room: PlanRoom, back: PlanEdge, side: PlanEdge, corner: Vec2, size: Size3): boolean {
  const on = (edge: PlanEdge, reach: number) => {
    const from = Math.hypot(corner.x - edge.a.x, corner.z - edge.a.z) < 0.01 ? 0 : edge.length - reach;
    return coversOpening(edge, (from + reach / 2) / edge.length, reach, size.height, room.openings.filter((o) => o.wallIndex === edge.index && o.kind !== 'railing'));
  };
  return on(back, size.width + 0.01) || on(side, size.depth + 0.01);
}

/**
 * The floor taken for a WC or a bed a room would go without (`DOOR_FLOOR_LAST_RESORT`): of the doors'
 * clear floors only what each door cannot do without (`doorLeastFloor`).
 */
export function onDoorFloor(boxes: Box[], room: PlanRoom): Box[] {
  const edges = roomEdges(room.polygon);
  const least = room.openings.filter(isPassage).flatMap((opening) => {
    const edge = edges.find((e) => e.index === opening.wallIndex);
    return edge ? [{ ...doorBox(edge, opening, doorLeastFloor(room.type, opening)), leaf: true as const }] : [];
  });
  return [...boxes.filter((box) => !box.door), ...least];
}

/** Whether a WC (as built) or a bed laid with `onDoorFloor` leaves every door of its room working at a pose (`doorStillWorks`), by what stands so far. */
export function worksAtDoor(pose: Pose, archetype: Archetype, room: PlanRoom, leaves: Box[], rules?: RuleContext): boolean {
  const built = boxFor(pose);
  return !overlapsAny(built, leaves) && doorStillWorks({ ...pose, id: 'dry-run', roomId: room.id, slot: archetype.slot, kind: archetype.kind, product: null }, room, rules?.placed ?? [], built);
}

/** Blocks the approach to every door so furniture never lands in a doorway: its clear floor (`doorZones`). */
export function doorKeepouts(room: PlanRoom, edges: PlanEdge[]): Box[] {
  return room.openings.filter(isPassage).flatMap((opening) => {
    const edge = edges.find((e) => e.index === opening.wallIndex);
    // The door's clear floor by the room (`doorClearFloor`: a bathroom's 70 cm × the door, another
    // room's 90 cm × the door and 10 cm either side, an archway's 55 cm, and the leaf's sweep of a
    // door opening into the room where it reaches further).
    return edge ? doorClearFloor(room.type, opening).map((floor) => ({ ...doorBox(edge, opening, floor), door: true as const })) : [];
  });
}

/** A rectangle of floor in front of an opening, squared onto the room's axes by the way the wall runs. */
function doorBox(edge: PlanEdge, opening: Opening, { widthAlong, depth }: DoorClearRect): Box {
  const centre = doorFloor(edge, opening.t, widthAlong, 0, depth).ahead(depth / 2);
  const sideways = Math.abs(edge.dir.x) > 0.5;
  const halfX = (sideways ? widthAlong : depth) / 2;
  const halfZ = (sideways ? depth : widthAlong) / 2;
  return { minX: centre.x - halfX, maxX: centre.x + halfX, minZ: centre.z - halfZ, maxZ: centre.z + halfZ };
}

/**
 * Would an item spanning `width` at position `t` block one of these openings?
 *
 * Doors always block. Windows only block something tall enough to reach them — a sofa under
 * a window is exactly where a sofa belongs, whereas a wardrobe there is not — and a railing
 * only something taller than it: an armchair against a balcony's railing is fine.
 */
export function coversOpening(
  edge: PlanEdge,
  t: number,
  width: number,
  itemHeight: number,
  openings: Opening[]
): boolean {
  const half = width / 2 / edge.length;
  const lo = t - half;
  const hi = t + half;
  return openings.some((o) => {
    if (o.kind === 'window' && itemHeight <= o.sillM + 0.05) return false;
    if (o.kind === 'railing' && itemHeight <= o.heightM + 0.05) return false;
    const oHalf = o.widthM / 2 / edge.length;
    return lo < o.t + oHalf && hi > o.t - oHalf;
  });
}

/**
 * The windows a room dresses and is laid out by: its own. In a studio's half the stretch of the
 * other half's window that reaches across the line (`Opening.reachesIn`) is only in the way of
 * what stands or hangs over it (`coversOpening`) — its curtain is the other half's to hang.
 */
export function ownWindows(room: PlanRoom): Opening[] {
  return room.openings.filter((o) => o.kind === 'window' && !o.reachesIn);
}

/** Where a room's own openings of a kind are, as points on its walls (not a stretch that reaches in from a studio's other half). */
export function openingPoints(
  room: PlanRoom,
  edges: PlanEdge[],
  filter: (o: Opening) => boolean
): Vec2[] {
  return room.openings.filter((o) => !o.reachesIn && filter(o)).flatMap((o) => {
    const edge = edges.find((e) => e.index === o.wallIndex);
    return edge ? [pointOnEdge(edge, o.t)] : [];
  });
}
