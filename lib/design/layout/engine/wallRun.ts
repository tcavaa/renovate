/**
 * The kitchen run along its wall, the wall's other end left for the fridge.
 */

import type { Archetype, Size3 } from '@/lib/design/products/catalog';
import { pointOnEdge, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlanRoom } from '@/lib/design/types';
import type { TechnicalAnchor } from '@/lib/design/technical/technical';
import { KITCHEN_RUN_M, type Quad } from '@/lib/design/rules/rules';
import { weightedOrder, type Rng } from '../random';
import type { Box, Pose } from './types';
import { boxFor, clearanceBox, fitsInRoom, inSight, minDistance, overlapsAny, sampleAlong } from './geometry';
import { coversOpening } from './openings';

/** Kitchen counters: stretch along the wall rather than sitting at a fixed width. */
export function placeWallRun(
  archetype: Archetype,
  room: PlanRoom,
  edges: PlanEdge[],
  occupied: Box[],
  prefer: 'longest' | 'shortest',
  clearanceM: number,
  anchors: TechnicalAnchor[] = [],
  rng?: Rng,
  leave?: Size3,
  entranceBands: Quad[] = [],
  shorter?: ShorterRun
): Pose | null {
  // Out of sight of the flat's front door first; only when no wall works out of it, in sight.
  for (const hidden of entranceBands.length > 0 ? [true, false] : [false]) {
    const pose = placeWallRunOnce(archetype, room, edges, occupied, prefer, clearanceM, anchors, rng, leave, hidden ? entranceBands : [], shorter);
    if (pose) return pose;
  }
  return null;
}

function placeWallRunOnce(
  archetype: Archetype,
  room: PlanRoom,
  edges: PlanEdge[],
  occupied: Box[],
  prefer: 'longest' | 'shortest',
  clearanceM: number,
  anchors: TechnicalAnchor[],
  rng: Rng | undefined,
  leave: Size3 | undefined,
  avoid: Quad[],
  shorter?: ShorterRun
): Pose | null {
  const least = shorter?.leastM;
  const { depth, height } = archetype.size;
  // The kitchen run goes on the wall the water comes to, when the plan says where that is.
  const anchorPoints = anchors.map((a) => a.point);
  const nearAnchor = (edge: PlanEdge) => (anchorPoints.length === 0 ? 0 : minDistance(pointOnEdge(edge, 0.5), anchorPoints));
  // A wall with no window comes first: the wall cabinets and the backsplash need the wall over the
  // worktop — the run used to go under a window, the cabinets shortened round it or none at all.
  const clean = (edge: PlanEdge) => edge.length >= 2.2 && !room.openings.some((o) => o.wallIndex === edge.index && o.kind === 'window');
  const sorted = [...edges].sort((a, b) => {
    if (anchorPoints.length > 0) {
      const byAnchor = nearAnchor(a) - nearAnchor(b);
      if (Math.abs(byAnchor) > 0.5) return byAnchor;
    }
    if (clean(a) !== clean(b)) return clean(a) ? -1 : 1;
    return prefer === 'longest' ? b.length - a.length : a.length - b.length;
  });
  // Generating with no water point to follow, the run may take any long enough wall, the longer the
  // likelier — the walls with no window first.
  const weight = (e: PlanEdge) => (prefer === 'longest' ? e.length : 1 / Math.max(e.length, 0.5));
  const order = rng && anchorPoints.length === 0 ? [...weightedOrder(sorted.filter(clean), weight, rng), ...weightedOrder(sorted.filter((e) => !clean(e)), weight, rng)] : sorted;

  for (const edge of order) {
    const blocked = room.openings.filter((o) => o.wallIndex === edge.index);
    // Standing against this wall at `t`, `size` big — or null where it would not stand.
    const standing = (t: number, size: Size3, clearance: number): Pose | null => {
      if (coversOpening(edge, t, size.width, size.height, blocked)) return null;
      const anchor = pointOnEdge(edge, t);
      const pose: Pose = {
        position: { x: anchor.x + edge.inward.x * (size.depth / 2 + 0.02), z: anchor.z + edge.inward.z * (size.depth / 2 + 0.02) },
        rotation: edge.facing,
        size,
        elevationM: 0,
      };
      if (!fitsInRoom(pose, room.polygon) || overlapsAny(boxFor(pose), occupied)) return null;
      if (clearance > 0 && overlapsAny(clearanceBox(pose, clearance), occupied)) return null;
      if (inSight(pose, avoid)) return null;
      return pose;
    };

    // From one corner, the other end of the wall left for the fridge (`leaveFor`): the run, the
    // fridge and the wall cabinets on one wall, the way a small kitchen is fitted — the cabinets
    // used to hang over the fridge the room put at the run's end afterwards.
    // A kitchen's third fallback (`KitchenFallback.shorter`): shorter runs, down to `least`, each slid
    // along the wall with the fridge hard beside it, at the end the fallback asks first — not only the
    // one length from either corner, which any keep-clear floor in a corner refused.
    // The fridge's room is its own width and 2 cm, the pieces a centimetre apart and off the wall's
    // ends: a 1.98 m wall takes a 1.2 m run and a 72 cm fridge (RK1 — the corners' two tries keep 8 cm).
    if (leave && least != null) {
      const spare = { ...leave, width: leave.width + 0.02 };
      for (const runLength of shorterRuns(Math.min(edge.length - spare.width - 0.03, archetype.size.width * 1.6), least)) {
        for (const from of slideStarts(edge.length, runLength + 0.01 + spare.width)) {
          for (const fridgeBefore of shorter?.fridgeBefore ? [true, false] : [false, true]) {
            const runFrom = fridgeBefore ? from + spare.width + 0.01 : from;
            const fridgeFrom = fridgeBefore ? from : from + runLength + 0.01;
            const pose = standing((runFrom + runLength / 2) / edge.length, { width: runLength, depth, height }, clearanceM * 0.4);
            if (pose && standing((fridgeFrom + spare.width / 2) / edge.length, spare, 0)) return pose;
          }
        }
      }
    }
    if (leave) {
      const runLength = Math.min(edge.length - leave.width - 0.08, archetype.size.width * 1.6);
      const spare = { ...leave, width: leave.width + 0.04 };
      for (const fromStart of runLength >= KITCHEN_RUN_M.studio ? [true, false] : []) {
        const t = fromStart ? (0.02 + runLength / 2) / edge.length : 1 - (0.02 + runLength / 2) / edge.length;
        const pose = standing(t, { width: runLength, depth, height }, clearanceM * 0.4);
        const end = fromStart ? 1 - (0.02 + spare.width / 2) / edge.length : (0.02 + spare.width / 2) / edge.length;
        if (pose && standing(end, spare, 0)) return pose;
      }
    }

    // Try the full wall first, then progressively shorter runs — a counter that has to stop
    // short of a doorway is still a counter.
    // A kitchen's third fallback tries 1.5 m and a studio's kitchen 1.2 m too (`least`).
    const shortest = least == null ? [] : [KITCHEN_RUN_M.small, KITCHEN_RUN_M.studio].filter((m) => m >= least - 1e-6);
    for (const target of [edge.length - 0.3, edge.length * 0.7, edge.length * 0.5, KITCHEN_RUN_M.preferred, ...shortest]) {
      const runLength = Math.min(target, archetype.size.width * 1.6);
      if (runLength < (least ?? KITCHEN_RUN_M.studio)) continue;

      for (const t of sampleAlong(edge, runLength)) {
        const pose = standing(t, { width: runLength, depth, height }, clearanceM * 0.4);
        if (pose) return pose;
      }
    }
  }

  return null;
}

/** A kitchen's shorter-run fallback (`KitchenFallback.shorter`): the shortest run it lays, and which end of the run its fridge is tried at first. */
interface ShorterRun {
  leastM: number;
  fridgeBefore: boolean;
}

/** The run lengths a kitchen's shorter-run fallback tries: the longest, then every 15 cm down to `least`, longest first. */
function shorterRuns(longest: number, least: number): number[] {
  const out: number[] = [];
  for (let m = Math.floor(longest * 20) / 20; m >= least - 1e-6; m = Math.round((m - 0.15) * 100) / 100) out.push(m);
  if (out.length > 0 && out[out.length - 1] > least + 1e-6) out.push(least);
  return out;
}

/** Where along a wall `length` long a group `width` wide may begin, a centimetre off its ends: either corner first, then every 10 cm between. */
function slideStarts(length: number, width: number): number[] {
  const last = length - width - 0.01;
  if (last < 0.01 - 1e-6) return [];
  const out = [0.01, last];
  for (let s = 0.11; s < last - 1e-6; s += 0.1) out.push(s);
  return out;
}
