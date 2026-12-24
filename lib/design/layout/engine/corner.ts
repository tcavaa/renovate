/**
 * A piece squared into a corner — a plant, a shower — and a shower across the end of a narrow bathroom.
 */

import { ARCHETYPES, type Archetype, type Size3 } from '@/lib/design/products/catalog';
import { pointOnEdge, roomEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlanRoom } from '@/lib/design/types';
import {
  BATH_PASSAGE_M, BATH_PASSAGE_MIN_M, rayToPolygon, SHOWER_ACROSS_DEPTHS_M, SHOWER_ACROSS_MAX_M, SHOWER_LAST_RESORT_M,
  SHOWER_LONG_M2, SHOWER_MIN_M, SHOWER_ROOMY_M2, SHOWER_SIZES_M, WET_ROOM_TYPES,
} from '@/lib/design/rules/rules';
import { pickNearBest, type Rng } from '../random';
import type { Box, Pose, RuleContext, WetFallback } from './types';
import { alongLength, boxFor, clearanceBox, distanceToBox, fitsInRoom, inSight, overlapsAny } from './geometry';
import { cornerCoversOpening } from './openings';
import { WET_FIXTURES } from './program';

/**
 * A shower: in a corner, the largest area the bathroom allows (`placeInCorner`). Where a small
 * bathroom's fallbacks have come to them (`WetFallback`): across the end of a narrow room before any
 * corner (`placeShowerAcross`); and at the last the smaller shower first — 70 cm deep across the
 * end, then 70 × 90 in a corner (`SHOWER_LAST_RESORT_M`) — since the larger ones left the room
 * without an essential.
 */
export function placeShower(
  archetype: Archetype,
  room: PlanRoom,
  walled: PlanEdge[],
  occupied: Box[],
  clearanceM: number,
  rng: Rng | undefined,
  rules: RuleContext,
  relax: WetFallback
): Pose | null {
  const across = (depths: readonly number[]) => placeShowerAcross(archetype, room, walled, occupied, depths, rng, rules);
  const small = () => across([SHOWER_LAST_RESORT_M.depth]) ?? placeInCorner(archetype, room, walled, occupied, clearanceM, rng, rules, [{ ...SHOWER_LAST_RESORT_M, height: archetype.size.height }]);
  const usual = () => (relax.acrossFirst ? across(SHOWER_ACROSS_DEPTHS_M) : null) ?? placeInCorner(archetype, room, walled, occupied, clearanceM, rng, rules);
  if (!relax.smallShower) return usual();
  // Laid first, the smaller shower leaves the others their floor; laid after them, the largest that
  // still fits what they left.
  const first = !rules.placed.some((p) => p.roomId === room.id && WET_FIXTURES.has(p.slot));
  return first ? (small() ?? usual()) : (usual() ?? small());
}

/**
 * A shower across the end of a narrow bathroom (Nini's second fallback): wall to wall on a short
 * wall (`SHOWER_ACROSS_MAX_M` at most, no longer than the room runs from it), both walls beside it
 * walls, so its glass is its front alone (`showerGlass`); `depths` deep, the deepest that leaves a
 * way past it, the last one any. As a corner's shower, it keeps clear of what stands and is kept
 * clear, and is rather seen from the door.
 */
function placeShowerAcross(archetype: Archetype, room: PlanRoom, walled: PlanEdge[], occupied: Box[], depths: readonly number[], rng: Rng | undefined, rules: RuleContext): Pose | null {
  const standing = rules.placed.filter((p) => p.roomId === room.id && !ARCHETYPES[p.kind]?.ghost).map((p) => boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }));
  const isWalled = new Set(walled.map((e) => e.index));
  const n = room.polygon.length;
  const square = (a: PlanEdge, b: PlanEdge) => Math.abs(a.dir.x * b.dir.x + a.dir.z * b.dir.z) < 0.05;
  const all = new Map(roomEdges(room.polygon).map((e) => [e.index, e]));
  for (const depth of depths) {
    const spots: Array<{ value: Pose; score: number; cramped: boolean }> = [];
    for (const edge of walled) {
      const width = edge.length - 0.02;
      if (edge.length > SHOWER_ACROSS_MAX_M + 1e-6 || width < (depth < SHOWER_MIN_M ? SHOWER_LAST_RESORT_M.width : SHOWER_MIN_M) - 1e-6) continue;
      const before = all.get((edge.index - 1 + n) % n);
      const after = all.get((edge.index + 1) % n);
      if (!before || !after || !isWalled.has(before.index) || !isWalled.has(after.index) || !square(before, edge) || !square(after, edge)) continue;
      const mid = pointOnEdge(edge, 0.5);
      // The end of a room that runs on from it at least as far as the wall is long: a narrow room's.
      const reach = rayToPolygon({ x: mid.x + edge.inward.x * 0.01, z: mid.z + edge.inward.z * 0.01 }, edge.inward, room.polygon);
      if (reach == null || reach < edge.length) continue;
      const pose: Pose = {
        position: { x: mid.x + edge.inward.x * (depth / 2 + 0.01), z: mid.z + edge.inward.z * (depth / 2 + 0.01) },
        rotation: edge.facing,
        size: { width, depth, height: archetype.size.height },
        elevationM: 0,
      };
      if (!fitsInRoom(pose, room.polygon) || overlapsAny(boxFor(pose), occupied)) continue;
      const crowding = occupied.reduce((sum, box) => sum + 1 / (1 + distanceToBox(pose.position, box)), 0);
      const seen = inSight(pose, rules.doorBands);
      const cramped = overlapsAny(clearanceBox(pose, BATH_PASSAGE_MIN_M), standing) || overlapsAny(boxFor(pose), rules.passages);
      spots.push({ value: pose, score: -crowding + (seen ? 1.5 : 0), cramped });
    }
    const open = spots.filter((s) => !s.cramped);
    if (open.length > 0) return pickNearBest(open, 1, rng);
    if (depth === depths[depths.length - 1] && spots.length > 0) return pickNearBest(spots, 1, rng);
  }
  return null;
}

/** Tucks the item into whichever corner has the most room left; a shower in the largest of the sizes it may take (or `only` these). */
export function placeInCorner(
  archetype: Archetype,
  room: PlanRoom,
  walled: PlanEdge[],
  occupied: Box[],
  clearanceM: number,
  rng?: Rng,
  rules?: RuleContext,
  only?: Size3[]
): Pose | null {
  // A shower takes the largest area the bathroom allows, 80 × 80 at least (`SHOWER_SIZES_M`).
  const shower = archetype.slot === 'shower';
  const sizes: Size3[] = only ?? (shower
    ? SHOWER_SIZES_M.filter((s) => (room.areaM2 >= SHOWER_ROOMY_M2 || s.width <= 0.9) && (room.areaM2 >= SHOWER_LONG_M2 || s.width <= 1.2)).map((s) => ({ ...s, height: archetype.size.height }))
    : [archetype.size]);
  const wetFixture = WET_ROOM_TYPES.includes(room.type) && WET_FIXTURES.has(archetype.slot);
  const standing = (rules?.placed ?? []).filter((p) => p.roomId === room.id && !ARCHETYPES[p.kind]?.ghost).map((p) => boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }));
  const all = roomEdges(room.polygon);
  const byIndex = new Map(all.map((e) => [e.index, e]));
  const isWalled = new Set(walled.map((e) => e.index));
  const n = room.polygon.length;

  for (const size of sizes) {
    const spots: Array<{ value: Pose; score: number; cramped: boolean }> = [];
    for (let i = 0; i < n; i++) {
      const corner = room.polygon[i];
      const prev = byIndex.get((i - 1 + n) % n);
      const next = byIndex.get(i);
      if (!prev || !next || !isWalled.has(prev.index) || !isWalled.has(next.index)) continue;
      // Square into the corner: its back on one of the two walls, its side on the other.
      // A centimetre off both walls, so a box on the wall's line does not count as through it.
      const w = size.width / 2 + 0.01;
      const d = size.depth / 2 + 0.01;
      const candidates: Pose[] = [
        { position: { x: corner.x + next.dir.x * w + next.inward.x * d, z: corner.z + next.dir.z * w + next.inward.z * d }, rotation: next.facing, size, elevationM: 0 },
        { position: { x: corner.x - prev.dir.x * w + prev.inward.x * d, z: corner.z - prev.dir.z * w + prev.inward.z * d }, rotation: prev.facing, size, elevationM: 0 },
      ];
      for (const [k, pose] of candidates.entries()) {
        if (!fitsInRoom(pose, room.polygon)) continue;
        if (overlapsAny(boxFor(pose), occupied)) continue;
        // A balcony's planter keeps off its windows and its door (Nini, decision 3.6: the light and
        // the way in): on neither wall of its corner does it stand across one.
        if (room.type === 'balcony' && cornerCoversOpening(room, k === 0 ? next : prev, k === 0 ? prev : next, corner, size)) continue;
        // Prefer the emptiest corner; a bathroom's shower one seen from the door.
        const crowding = occupied.reduce((sum, box) => sum + 1 / (1 + distanceToBox(pose.position, box)), 0);
        const seen = shower && inSight(pose, rules?.doorBands ?? []);
        const cramped = wetFixture && (overlapsAny(clearanceBox(pose, BATH_PASSAGE_MIN_M), standing) || overlapsAny(boxFor(pose), rules?.passages ?? []));
        const tight = wetFixture && overlapsAny(clearanceBox(pose, Math.max(clearanceM, BATH_PASSAGE_M)), standing);
        // A long shower runs along the room's length, not across it (the rulebook, BA-11).
        const along = shower && size.width > size.depth ? alongLength(pose.rotation, room) : 0;
        spots.push({ value: pose, score: -crowding + (seen ? 1.5 : 0) - (tight ? 1 : 0) + along, cramped });
      }
    }
    const open = spots.filter((s) => !s.cramped);
    // The largest size with a corner that leaves a way past it; the last size takes any corner.
    if (open.length > 0) return pickNearBest(open, 1, rng);
    if (size === sizes[sizes.length - 1] && spots.length > 0) return pickNearBest(spots, 1, rng);
  }
  return null;
}
