/**
 * Tables, islands and the seats round them: free-standing, against a wall, and a compact one for two.
 */

import { ARCHETYPES, type Archetype, type Size3 } from '@/lib/design/products/catalog';
import { polygonBounds, polygonCentroid, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import { COMPACT_TABLE_SIDES_M, DINING_LOUNGE_GAP_M, DINING_SEAT_M, FACING_COUNTERS_M } from '@/lib/design/rules/rules';
import { distanceToEdge } from '../pieceGeometry';
import type { Rng } from '../random';
import type { Box, Pose, RuleContext } from './types';
import { boxFor, boxSize, distanceToBox, fitsInRoom, inflate, normalise, overlaps, overlapsAny, spiralOffsets, toWalls } from './geometry';
import { placeAgainstWall } from './againstWall';

/**
 * A compact table against a wall (decision 3.5's two-seat table, a balcony's): the sides of
 * `COMPACT_TABLE_SIDES_M` in turn, at the wall `prefer` asks for, turned a quarter so its two seats
 * (`seatSlots`, along a square table's sides) face each other along the wall, its back to the wall
 * seating nobody. Looked for with the floor of a chair either side of it free along the wall
 * (`COMPACT_SEAT_M`), else of one chair beside it — the chairs then sit where the matcher seats them,
 * not pushed under the table past a door's clear floor. In a kitchen, last, one chair in front of the
 * table instead. Never a table no chair can sit at.
 */
export function placeCompactTable(archetype: Archetype, room: PlanRoom, walled: PlanEdge[], occupied: Box[], prefer: Parameters<typeof placeAgainstWall>[4], clearanceM: number, rng: Rng | undefined, rules: RuleContext): Pose | null {
  for (const seats of [2, 1]) {
    for (const side of COMPACT_TABLE_SIDES_M) {
      const group = placeAgainstWall({ ...archetype, size: { width: side + seats * COMPACT_SEAT_M, depth: side, height: archetype.size.height } }, room, walled, occupied, prefer, clearanceM, true, [], rng, undefined, rules);
      if (!group) continue;
      // With one chair, the table at one end of the floor found, the chair's at the other.
      const shift = seats === 1 ? COMPACT_SEAT_M / 2 : 0;
      const right = { x: Math.cos(group.rotation), z: -Math.sin(group.rotation) };
      const position = { x: group.position.x - right.x * shift, z: group.position.z - right.z * shift };
      return { ...group, position, rotation: group.rotation + Math.PI / 2, size: { width: side, depth: side, height: archetype.size.height } };
    }
  }
  // A kitchen too narrow for that: the chair in front of the table, facing the wall.
  if (room.type !== 'kitchen') return null;
  for (const side of COMPACT_TABLE_SIDES_M) {
    const group = placeAgainstWall({ ...archetype, size: { width: side, depth: side + COMPACT_SEAT_M, height: archetype.size.height } }, room, walled, occupied, prefer, 0, true, [], rng, undefined, rules);
    if (!group) continue;
    const back = { x: -Math.sin(group.rotation), z: -Math.cos(group.rotation) };
    return { ...group, position: { x: group.position.x + (back.x * COMPACT_SEAT_M) / 2, z: group.position.z + (back.z * COMPACT_SEAT_M) / 2 }, size: { width: side, depth: side, height: archetype.size.height } };
  }
  return null;
}

/** The floor a chair at a compact table takes beside it along the wall: a dining chair's 50 cm, less the 12 cm it is tucked under the table (`DINING_CHAIR_TUCK_M`). */
const COMPACT_SEAT_M = 0.4;

/** A dining table seats four at least (the rulebook, K-10 and L-6). */
export const MIN_DINING_TABLE_M = 1.2;

/** Free floor all round a kitchen island (K-6). */
export const ISLAND_CLEAR_M = 1.2;

/** Free-standing in the middle, nudged outward until it stops colliding. */
export function placeCentre(archetype: Archetype, room: PlanRoom, occupied: Box[], placed: PlacedItem[] = [], kitchenSide: PlanEdge[] = []): Pose | null {
  const island = archetype.slot === 'kitchen_island';
  const table = archetype.slot === 'dining_table';
  // An island keeps 120 cm from the run it faces (`FACING_COUNTERS_M`) — and from every wall and
  // piece round it (the rulebook, K-6): it never stands against a wall.
  const runs = island ? placed.filter((p) => p.roomId === room.id && p.slot === 'kitchen_run').map((p) => boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 })) : [];
  const standing = placed.filter((p) => p.roomId === room.id && !ARCHETYPES[p.kind]?.ghost).map((p) => boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }));
  // A living room's table stands well away from the sofa and its coffee table (L-6, L-8).
  const lounge = table ? placed.filter((p) => p.roomId === room.id && (p.slot === 'sofa' || p.slot === 'coffee_table' || p.slot === 'armchair' || p.slot === 'tv_unit')).map((p) => inflate(boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }), DINING_LOUNGE_GAP_M)) : [];
  // Where its sitting group is — the sofa and its coffee table — which the table stands away from, the
  // two functions apart where the room has the floor (decision 3.3: no clustering in one half).
  const sitting = table ? placed.filter((p) => p.roomId === room.id && (p.slot === 'sofa' || p.slot === 'coffee_table')) : [];
  const sittingAt = sitting.length > 0 ? { x: sitting.reduce((sum, p) => sum + p.position.x, 0) / sitting.length, z: sitting.reduce((sum, p) => sum + p.position.z, 0) / sitting.length } : null;
  const centroid = polygonCentroid(room.polygon);
  const bounds = polygonBounds(room.polygon);

  // Lay the long axis of the item along the long axis of the room.
  const rotation = bounds.width >= bounds.depth ? 0 : Math.PI / 2;

  // A dining table seats four at least — never a small table and one chair (K-10, L-6: 1.2 m or
  // more) — and a long kitchen takes a long table (K-12). Smaller sizes and a tighter walking gap
  // are tried before giving up; anything else keeps the old shrinking search.
  const long = Math.max(bounds.width, bounds.depth) / Math.max(0.1, Math.min(bounds.width, bounds.depth)) >= 1.6;
  const tries: Array<[Size3, number]> = table
    ? ([...(long ? [[1.8, 0.9, 0.45]] : []), [1.6, 0.9, 0.45], [1.6, 0.9, 0.32], [1.4, 0.85, 0.32], [MIN_DINING_TABLE_M, 0.82, 0.3]] as Array<[number, number, number]>).map(([w, d, g]): [Size3, number] => [{ width: w, depth: d, height: archetype.size.height }, g])
    : ([[1, 0.45], [1, 0.32], [0.85, 0.32], [0.72, 0.26]] as const).map(([shrink, g]): [Size3, number] => [{ width: archetype.size.width * shrink, depth: archetype.size.depth * shrink, height: archetype.size.height }, g]);

  for (const [size, gap] of tries) {
    // A kitchen's table stands beyond the run's working floor (in `occupied`) and as far from the
    // run as it can — at the short wall of a long kitchen, not in the middle of the cooking; a studio's
    // in front of its kitchen, as near the run as the working floor lets it (decision 3.4), the living
    // half beyond it. A living room's in the middle of the floor left free: the spot with the most room
    // round it.
    const run = table ? placed.find((p) => p.roomId === room.id && p.slot === 'kitchen_run') : undefined;
    const towardRun = room.studioPart != null ? -1 : 1;
    let best: { pose: Pose; score: number } | null = null;
    for (const offset of spiralOffsets(Math.max(1.8, Math.max(bounds.width, bounds.depth) / 2), 0.3)) {
      for (const rot of [rotation, rotation + Math.PI / 2]) {
        const pose: Pose = {
          position: { x: centroid.x + offset.x, z: centroid.z + offset.z },
          rotation: rot,
          size,
          elevationM: 0,
        };
        if (!fitsInRoom(pose, room.polygon)) continue;
        if (island) {
          const ring = boxFor({ ...pose, size: { ...size, width: size.width + 2 * ISLAND_CLEAR_M, depth: size.depth + 2 * ISLAND_CLEAR_M } });
          if (!fitsInRoom({ ...pose, size: boxSize(ring, size.height) }, room.polygon)) continue;
          if (overlapsAny(boxFor(pose), occupied) || overlapsAny(ring, standing)) continue;
        } else if (overlapsAny(inflate(boxFor(pose), gap), occupied)) continue;
        // A free-standing table has room for a chair on every side (else it stands against a wall — K-11).
        if (table && toWalls(boxFor(pose), room.polygon) < 0.42) continue;
        if (runs.length > 0 && overlapsAny(inflate(boxFor(pose), FACING_COUNTERS_M - 0.01), runs)) continue;
        if (lounge.length > 0 && overlapsAny(boxFor(pose), lounge)) continue;
        // A living room's: room round it up to 1.2 m, then away from the sitting group and toward the
        // kitchen across its open line where it has one — the dining nearer the kitchen, the sofa and
        // the TV in the other part (Nini, decision 3.3).
        const towardKitchen = kitchenSide.length > 0 ? Math.min(...kitchenSide.map((e) => distanceToEdge(pose.position, e))) : 0;
        const score = run
          ? towardRun * Math.hypot(pose.position.x - run.position.x, pose.position.z - run.position.z)
          : table && lounge.length > 0
            ? Math.min(1.2, toWalls(boxFor(pose), room.polygon), ...standing.map((b) => distanceToBox(pose.position, b))) * 3 +
              (sittingAt ? Math.hypot(pose.position.x - sittingAt.x, pose.position.z - sittingAt.z) * 0.8 : 0) -
              towardKitchen -
              Math.hypot(offset.x, offset.z) * 0.05
            : -Math.hypot(offset.x, offset.z);
        if (!best || score > best.score + 1e-6) best = { pose, score };
        if (!run && !(table && lounge.length > 0)) break;
      }
      if (best && !run && !(table && lounge.length > 0)) return best.pose;
    }
    if (best) return best.pose;
  }

  return null;
}

/** Seats spaced around a table, each turned to face it. */
export function placeSeatAroundTable(
  archetype: Archetype,
  index: number,
  table: PlacedItem,
  room: PlanRoom,
  occupied: Box[]
): Pose | null {
  const seats = seatSlots(table, archetype.size.depth);
  if (index >= seats.length) return null;

  const slot = seats[index];
  const tableBox = boxFor({ position: table.position, rotation: table.rotation, size: table.size, elevationM: 0 });
  // Chairs tuck under the table, so only test against everything else.
  const others = occupied.filter((b) => !overlaps(b, tableBox));

  // Every chair stands a little under the table already (`seatSlots`); it is pushed in further
  // each time the room turns out to be tight — a chair half under the table is what a tight
  // kitchen looks like anyway.
  const toTable = normalise({ x: table.position.x - slot.position.x, z: table.position.z - slot.position.z });
  for (const tuck of [0, 0.1, 0.18]) {
    const pose: Pose = {
      position: { x: slot.position.x + toTable.x * tuck, z: slot.position.z + toTable.z * tuck },
      rotation: slot.rotation,
      size: archetype.size,
      elevationM: 0,
    };
    if (!fitsInRoom(pose, room.polygon)) continue;
    if (overlapsAny(boxFor(pose), others)) continue;
    return pose;
  }
  return null;
}

/**
 * How far a dining chair's seat stands under its table's edge, as the table is laid: pushed
 * in, the way chairs are left at a table — a chair standing clear of the edge looked set out
 * for a photograph rather than lived with.
 */
export const DINING_CHAIR_TUCK_M = 0.12;

/**
 * Seat positions around a rectangular table: along both long sides first, then the ends, each
 * chair (`chairDepth` deep) with its seat `DINING_CHAIR_TUCK_M` under the edge, 60 cm of the
 * table's width a person (`DINING_SEAT_M`).
 */
export function seatSlots(table: Pick<PlacedItem, 'position' | 'rotation' | 'size'>, chairDepth = 0.5): Array<{ position: Vec2; rotation: number }> {
  const forward = { x: Math.sin(table.rotation), z: Math.cos(table.rotation) };
  const right = { x: forward.z, z: -forward.x };

  const perSide = Math.max(1, Math.min(4, Math.floor(table.size.width / DINING_SEAT_M + 1e-6)));
  const out = chairDepth / 2 - DINING_CHAIR_TUCK_M;
  const sideOffset = table.size.depth / 2 + out;
  const endOffset = table.size.width / 2 + out;

  const slots: Array<{ position: Vec2; rotation: number }> = [];

  for (let side = 0; side < 2; side++) {
    const sign = side === 0 ? 1 : -1;
    for (let i = 0; i < perSide; i++) {
      const spread = (i - (perSide - 1) / 2) * (table.size.width / perSide);
      slots.push({
        position: {
          x: table.position.x + right.x * spread + forward.x * sideOffset * sign,
          z: table.position.z + right.z * spread + forward.z * sideOffset * sign,
        },
        rotation: table.rotation + (sign === 1 ? Math.PI : 0),
      });
    }
  }

  if (table.size.depth >= 0.82) {
    for (const sign of [1, -1]) {
      slots.push({
        position: {
          x: table.position.x + right.x * endOffset * sign,
          z: table.position.z + right.z * endOffset * sign,
        },
        rotation: table.rotation + (sign === 1 ? -Math.PI / 2 : Math.PI / 2),
      });
    }
  }

  // Interleave the two long sides so a table that only fits four seats still looks balanced.
  const ordered: typeof slots = [];
  for (let i = 0; i < perSide; i++) {
    ordered.push(slots[i]);
    if (slots[perSide + i]) ordered.push(slots[perSide + i]);
  }
  ordered.push(...slots.slice(perSide * 2));
  return ordered;
}

export function seatCountFor(archetype: Archetype, placed: PlacedItem[]): number {
  const table = [...placed].reverse().find((p) => p.slot === 'dining_table');
  if (!table) return 0;
  return seatSlots(table).length;
}
