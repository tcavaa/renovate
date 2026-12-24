/**
 * The dining table and its chairs as one group, once the real products stand: a bought table is another
 * size than its slot, so its chairs can land in a doorway or before a radiator the slot kept clear of.
 * The whole group is moved (or turned a quarter) to the nearest place that puts none of it there.
 * Pure and isomorphic.
 */

import { polygonBounds } from '@/lib/design/plan/planGeometry';
import { decorFootprint } from '@/lib/design/decor/joinery';
import { LIES_FLAT } from '@/lib/design/products/kinds';
import type { DecorPiece, PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import { boxGap, diningCluster } from './composition';
import { clearsUnder, footprintInRoom, inDoorway, type KeepClear } from './manipulate';
import { axisBox, boxesOverlap } from './pieceGeometry';

type Box = { minX: number; maxX: number; minZ: number; maxZ: number };

/** How far the group is looked for from where it stands, and how finely, metres. */
const REACH_M = 1.5;
const STEP_M = 0.05;
/** Pieces nearer than this to each other count as touching, not standing in each other. */
const TOUCH_M = 0.01;
/** The way kept past the group, the wider tried first: a piece it stood nearer to may be `GIVE_M` nearer, no more. */
const WAYS_M = [0.6, 0.5];
const GIVE_M = 0.1;
/** A table this near a wall stands against it, and moves only along it. */
const AT_WALL_M = 0.12;

const boxOf = (item: Pick<PlacedItem, 'position' | 'size' | 'rotation'>): Box => axisBox(item.position, item.size, item.rotation, true);

/** The group moved by `by`, turned a quarter about the table's middle where `turned`. */
function movedGroup(group: PlacedItem[], table: PlacedItem, by: Vec2, turned: boolean): PlacedItem[] {
  return group.map((item) => {
    const dx = item.position.x - table.position.x;
    const dz = item.position.z - table.position.z;
    // A quarter turn as `rotation` turns: the way a piece faces is (sin, cos).
    const at = turned ? { x: dz, z: -dx } : { x: dx, z: dz };
    return { ...item, position: { x: table.position.x + at.x + by.x, z: table.position.z + at.z + by.z }, rotation: item.rotation + (turned ? Math.PI / 2 : 0) };
  });
}

/**
 * Each room's dining group moved off a door's way and the floor kept clear (`keepClear`: a radiator's
 * strip, a column) where a place near by takes the whole of it: inside the room, in no other piece nor
 * the joinery (`built`), no nearer than 60 cm (else 50) to a piece it was not that near already, not into the
 * sitting group. The place with the fewest pieces at fault, then the nearest; as it was where none has fewer. A chair no place
 * takes out of a door's way goes, where the table keeps two others.
 */
export function settleDining(items: PlacedItem[], rooms: readonly PlanRoom[], keepClear: Readonly<Record<string, KeepClear[]>>, built: readonly DecorPiece[]): PlacedItem[] {
  let next = items;
  for (const room of rooms) {
    const own = next.filter((i) => i.roomId === room.id);
    const tables = own.filter((i) => i.slot === 'dining_table');
    if (tables.length !== 1) continue;
    const [table] = tables;
    const group = [table, ...own.filter((i) => i.slot === 'dining_chair')];
    if (group.some((i) => i.locked)) continue;
    const clear = keepClear[room.id] ?? [];
    const atFault = (item: PlacedItem) => inDoorway(item, room) || clear.some((k) => !clearsUnder(k, item.size.height) && boxesOverlap(k, boxOf(item), TOUCH_M));
    const faults = (pieces: PlacedItem[]) => pieces.filter(atFault).length;
    const had = faults(group);
    if (had === 0) continue;

    const others = own.filter((i) => !group.includes(i) && i.elevationM < 0.05 && !LIES_FLAT.has(i.slot) && i.slot !== 'curtain').map(boxOf);
    for (const piece of built) {
      const corners = piece.roomId === room.id ? decorFootprint(piece, room) : null;
      if (corners) others.push({ minX: Math.min(...corners.map((c) => c.x)), maxX: Math.max(...corners.map((c) => c.x)), minZ: Math.min(...corners.map((c) => c.z)), maxZ: Math.max(...corners.map((c) => c.z)) });
    }
    const groupGap = (pieces: PlacedItem[], other: Box) => Math.min(...pieces.map((p) => boxGap(boxOf(p), other)));
    const near = others.map((o) => groupGap(group, o));
    const clustered = !!diningCluster(room, own)?.clustered;
    const fits = (pieces: PlacedItem[], way: number) => {
      const boxes = pieces.map(boxOf);
      if (!boxes.every((b) => footprintInRoom(b, room.polygon))) return false;
      if (others.some((o, i) => boxes.some((b) => boxesOverlap(o, b, 0)) || groupGap(pieces, o) < Math.min(way, near[i] - GIVE_M) - 1e-6)) return false;
      const ids = new Map(pieces.map((p) => [p.id, p]));
      return clustered || !diningCluster(room, own.map((i) => ids.get(i.id) ?? i))?.clustered;
    };

    // A table against a wall slides along it; one standing free goes anywhere.
    const bounds = polygonBounds(room.polygon);
    const at = boxOf(table);
    const lockX = at.minX - bounds.minX < AT_WALL_M || bounds.maxX - at.maxX < AT_WALL_M;
    const lockZ = at.minZ - bounds.minZ < AT_WALL_M || bounds.maxZ - at.maxZ < AT_WALL_M;
    const reach = Math.round(REACH_M / STEP_M);
    const moves: Array<{ by: Vec2; turned: boolean; far: number }> = [];
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        if ((lockX && i !== 0) || (lockZ && j !== 0)) continue;
        const by = { x: i * STEP_M, z: j * STEP_M };
        const far = Math.hypot(by.x, by.z);
        if (far > REACH_M + 1e-6) continue;
        moves.push({ by, turned: false, far });
        // Turned only where it stands free, and only rather than half a metre more.
        if (!lockX && !lockZ) moves.push({ by, turned: true, far: far + 0.5 });
      }
    }
    moves.sort((a, b) => a.far - b.far);
    let best: { pieces: PlacedItem[]; faults: number } | null = null;
    for (const way of WAYS_M) {
      for (const { by, turned } of moves) {
        if (best?.faults === 0) break;
        const pieces = movedGroup(group, table, by, turned);
        const count = faults(pieces);
        if (count < (best?.faults ?? had) && fits(pieces, way)) best = { pieces, faults: count };
      }
    }
    const settled = best?.pieces ?? group;
    // What no place clears: a chair still in a door's way is one too many where two others stay.
    const inWay = settled.filter((i) => i.slot === 'dining_chair' && i.origin !== 'calculator' && i.origin !== 'studio' && inDoorway(i, room));
    const spare = Math.max(0, settled.length - 1 - 2);
    const dropped = new Set(inWay.slice(0, spare).map((i) => i.id));
    const moved = new Map(settled.map((p) => [p.id, p]));
    next = next.filter((i) => !dropped.has(i.id)).map((i) => moved.get(i.id) ?? i);
  }
  return next;
}
