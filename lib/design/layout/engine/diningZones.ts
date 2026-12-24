/**
 * The floor a living room, or a studio's living half, keeps for its dining table: the zones tried, the best
 * of them, and which side of a room its kitchen is on (decision 3.3).
 */

import { effectiveSplit, partAt } from '@/lib/design/plan/studio';
import { ROOM_PROGRAMS } from '@/lib/design/products/catalog';
import { isOpenEdge, pointInPolygon, pointOnEdge, polygonBounds, roomEdges } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import type { Quad } from '@/lib/design/rules/rules';
import { livingScore } from '../composition';
import type { Box, LayoutArea, LayoutOptions, LayoutRelax } from './types';
import { programPiece } from './program';

/**
 * Per living room, its edges on a room separator with a kitchen across them — a kitchen, or a studio's
 * kitchen half (`LayoutOptions.kitchenSide`): read 30 cm past the middle of each open edge.
 */
export function kitchenSides(rooms: readonly PlanRoom[]): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const room of rooms) {
    if (room.type !== 'living_room' || !room.open?.length) continue;
    for (const edge of roomEdges(room.polygon)) {
      if (!isOpenEdge(room, edge.index)) continue;
      const middle = pointOnEdge(edge, 0.5);
      const across = { x: middle.x - edge.inward.x * 0.3, z: middle.z - edge.inward.z * 0.3 };
      const other = rooms.find((r) => r.id !== room.id && pointInPolygon(across, r.polygon));
      if (!other) continue;
      const kitchen = other.type === 'kitchen' || (other.type === 'studio' && effectiveSplit(other).parts[partAt(other, across)] === 'kitchen');
      if (kitchen) (out[room.id] ??= []).push(edge.index);
    }
  }
  return out;
}

/** How deep a living room's dining zone is tried, metres from one end of the room: a table for four with its chairs and the way round it. */
const DINING_ZONE_DEPTHS_M = [2.2, 2.6, 3.0] as const;

/** The sitting part a dining zone leaves: a sofa, its table and a TV across from it. */
const SITTING_PART_M = 2.6;

/** A living room shorter than this lays its dining table where the floor is left, as it always did. */
const DINING_ZONE_ROOM_M = 5;

/**
 * The floor a living room may keep for its dining table (Nini, decision 3.3: the dining table toward the
 * kitchen, the sofa and the TV in the other part — two functions, not one cluster in one half): a strip
 * across either end of its long side, `DINING_ZONE_DEPTHS_M` deep, where the room is
 * `DINING_ZONE_ROOM_M` long or more and the sitting part keeps `SITTING_PART_M`.
 */
export function diningZones(room: Pick<PlanRoom, 'polygon'>): Box[] {
  const b = polygonBounds(room.polygon);
  const alongX = b.width >= b.depth;
  const length = alongX ? b.width : b.depth;
  if (length < DINING_ZONE_ROOM_M) return [];
  const out: Box[] = [];
  for (const depth of DINING_ZONE_DEPTHS_M) {
    if (length - depth < SITTING_PART_M) continue;
    out.push(alongX ? { minX: b.minX, maxX: b.minX + depth, minZ: b.minZ, maxZ: b.maxZ } : { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.minZ + depth });
    out.push(alongX ? { minX: b.maxX - depth, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ } : { minX: b.minX, maxX: b.maxX, minZ: b.maxZ - depth, maxZ: b.maxZ });
  }
  return out;
}

/**
 * The dining zone a living room is laid out with (`diningZones`), or null to lay it as it always was:
 * each laid out without a draw and scored as one space (`livingScore`), the room as it always was
 * among them and kept on a tie. Only a room whose program lays a dining table.
 */
export function bestDiningZone(layoutArea: LayoutArea, room: PlanRoom, given: LayoutOptions, bands: Quad[]): { zone: Box | null; sofaKind?: string } | null {
  const entry = ROOM_PROGRAMS.living_room.find((e) => e.kind === 'dining_table');
  if (!entry || !programPiece(entry, room, given)) return null;
  // A room whose shape takes a corner sofa is tried with a three-seat too: the corner sofa may leave the
  // dining table no floor of its own (decision 3.3: by the room's proportions, the functions apart).
  const sofa = ROOM_PROGRAMS.living_room.find((e) => e.kind === 'sofa_3seat');
  const corner = !!sofa && programPiece(sofa, room, given)?.kind === 'sofa_corner';
  return bestZone(layoutArea, room, given, '', bands, diningZones(room), {}, undefined, corner ? [undefined, 'sofa_3seat'] : [undefined]);
}

/**
 * A studio's living half laying the studio's table (`LayoutRelax.studioTable`): the zone for it along
 * the line to the kitchen half — the table before the kitchen, the sofa's group beyond it — each of
 * `DINING_ZONE_DEPTHS_M` deep where the half keeps `SITTING_PART_M` past it.
 */
export function lineZones(area: PlanRoom, line: readonly number[]): Box[] {
  const b = polygonBounds(area.polygon);
  const out: Box[] = [];
  for (const edge of roomEdges(area.polygon).filter((e) => line.includes(e.index))) {
    // The line runs along x (its inward normal along z) or along z.
    const alongX = Math.abs(edge.inward.z) > 0.5;
    const extent = alongX ? b.depth : b.width;
    for (const depth of DINING_ZONE_DEPTHS_M) {
      if (extent - depth < SITTING_PART_M) continue;
      const a = alongX ? edge.a.z : edge.a.x;
      const towards = alongX ? edge.inward.z : edge.inward.x;
      const [lo, hi] = towards > 0 ? [a, a + depth] : [a - depth, a];
      out.push(alongX ? { minX: b.minX, maxX: b.maxX, minZ: lo, maxZ: hi } : { minX: lo, maxX: hi, minZ: b.minZ, maxZ: b.maxZ });
    }
  }
  return out;
}

/**
 * The zone a living room (or a studio's living half) lays its dining table in, or null to lay it as it
 * always was — and, where `sofas` offers one, the sofa it is laid with: each laid out without a draw
 * and scored as one space (`livingScore`, toward the kitchen across `kitchenSide`, `lengthM` the long
 * side the functions share). The best zone that keeps as many of the essentials as any way does.
 */
export function bestZone(layoutArea: LayoutArea, room: PlanRoom, given: LayoutOptions, idPrefix: string, bands: Quad[], zones: Box[], relax: LayoutRelax, lengthM?: number, sofas: Array<string | undefined> = [undefined]): { zone: Box | null; sofaKind?: string } | null {
  if (zones.length === 0 && sofas.length < 2) return null;
  const options = { ...given, rng: undefined, roomRng: undefined };
  const essentials = (items: PlacedItem[]) => ['sofa', 'tv', 'dining_table'].filter((slot) => items.some((i) => i.slot === slot)).length;
  const tried = sofas.flatMap((sofaKind) =>
    [null, ...zones].map((zone) => {
      const items = layoutArea(room, options, idPrefix, bands, undefined, { ...relax, ...(zone ? { diningZone: zone } : {}), ...(sofaKind ? { sofaKind } : {}) });
      return { zone, sofaKind, essentials: essentials(items), score: livingScore(room, items, given.kitchenSide?.[room.id], lengthM) };
    })
  );
  // A zone keeps the dining floor whatever the room's draw does with the sofa: it is taken wherever one
  // keeps the room's essentials — the sofa, the TV and the table — and the room as it always was only
  // where none does.
  const most = Math.max(...tried.map((t) => t.essentials));
  const pool = tried.filter((t) => t.essentials === most && t.zone);
  const best = (pool.length > 0 ? pool : tried.filter((t) => t.essentials === most)).reduce((a, b) => (b.score > a.score + 1e-6 ? b : a));
  return best.zone || best.sofaKind ? best : null;
}
