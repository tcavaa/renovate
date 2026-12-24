/**
 * What hangs on a wall, from the ceiling or at a window — and the mat at the front door.
 */

import { ARCHETYPES, type Archetype } from '@/lib/design/products/catalog';
import { alongEdge, pointOnEdge, polygonCentroid, wallRun, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import {
  BATH_PASSAGE_MIN_M, BLIND_LOWERED, BLIND_OVER_HEAD_M, BLIND_OVERLAP_M, CURTAIN_OVERLAP_M, CURTAIN_UNDER_CEILING_M,
  MIRROR_NEAR_BASIN_M,
} from '@/lib/design/rules/rules';
import { backMiddle, wallBehind } from '../pieceGeometry';
import { weightedOrder, type Rng } from '../random';
import type { Pose } from './types';
import { boxFor, clearanceBox, fitsInRoom, overlaps, overlapsAny, sampleAlong } from './geometry';
import { coversOpening, ownWindows } from './openings';
import { tvWidthFor } from './screen';

/**
 * A bathroom's mirror where the wall over its basin cannot take it — a window over the basin, the
 * door beside it (Nini's fifth fallback): on the stretch of wall nearest the basin, its middle within
 * `MIRROR_NEAR_BASIN_M` of the basin's, at the height it hangs over a basin, across no opening and
 * with nothing standing under it or before it but the basin — no mirror over the WC or the machine.
 * Null with no basin, or no such stretch.
 */
export function mirrorNearBasin(archetype: Archetype, room: PlanRoom, walled: PlanEdge[], placed: PlacedItem[], rule: Extract<Archetype['placement'], { type: 'wall-mounted' }>): Pose | null {
  const basin = placed.find((p) => p.roomId === room.id && p.slot === 'sink');
  if (!basin) return null;
  const { width, depth, height } = archetype.size;
  const middle = rule.aboveHeightM ?? rule.heightM;
  const others = placed
    .filter((p) => p.roomId === room.id && p !== basin && !ARCHETYPES[p.kind]?.ghost && p.elevationM < 0.05)
    .map((p) => boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }));
  let best: { pose: Pose; distance: number } | null = null;
  for (const edge of walled) {
    if (edge.length < width) continue;
    const blocked = room.openings.filter((o) => o.wallIndex === edge.index);
    for (const t of sampleAlong(edge, width)) {
      if (coversOpening(edge, t, width, middle + height / 2, blocked)) continue;
      const anchor = pointOnEdge(edge, t);
      const distance = Math.hypot(anchor.x - basin.position.x, anchor.z - basin.position.z);
      if (distance > MIRROR_NEAR_BASIN_M || (best && distance >= best.distance)) continue;
      const pose: Pose = {
        position: { x: anchor.x + edge.inward.x * (depth / 2 + 0.01), z: anchor.z + edge.inward.z * (depth / 2 + 0.01) },
        rotation: edge.facing,
        size: archetype.size,
        elevationM: middle - height / 2,
      };
      if (hangsIntoFloorPiece(pose, placed)) continue;
      const floor = { ...pose, elevationM: 0 };
      if (overlapsAny(boxFor(floor), others) || overlapsAny(clearanceBox(floor, BATH_PASSAGE_MIN_M), others)) continue;
      best = { pose, distance };
    }
  }
  return best?.pose ?? null;
}

export function placeOnCeiling(
  archetype: Archetype,
  room: PlanRoom,
  placed: PlacedItem[]
): Pose | null {
  // Hang it over the table if there is one, otherwise over the middle of the room; once the room is
  // laid out it is hung again over what it lights (`hangPendantSlots`: the coffee table, the bed too).
  const table = placed.find((p) => p.slot === 'dining_table' || p.slot === 'kitchen_island');
  const position = table ? table.position : polygonCentroid(room.polygon);

  return {
    position,
    rotation: 0,
    size: archetype.size,
    elevationM: room.heightM - archetype.size.height,
  };
}

export function placeOnWall(
  archetype: Archetype,
  index: number,
  room: PlanRoom,
  edges: PlanEdge[],
  heightM: number,
  placed: PlacedItem[] = [],
  rng?: Rng
): Pose | null {
  const { width, depth, height } = archetype.size;
  const longestFirst = edges.filter((e) => e.length >= width + 0.3).sort((a, b) => b.length - a.length);
  // Generating, a print or a mirror may hang on any wall wide enough, the longer the likelier.
  const candidates = rng ? weightedOrder(longestFirst, (e) => e.length, rng) : longestFirst;

  // A small bathroom has an opening on nearly every wall, so look for a clear stretch of
  // wall rather than a wall with nothing on it at all.
  let skipped = 0;
  for (const edge of candidates) {
    const blocked = room.openings.filter((o) => o.wallIndex === edge.index);
    for (const t of sampleAlong(edge, width)) {
      if (coversOpening(edge, t, width, heightM + height / 2, blocked)) continue;

      const anchor = pointOnEdge(edge, t);
      const pose: Pose = {
        position: {
          x: anchor.x + edge.inward.x * (depth / 2 + 0.01),
          z: anchor.z + edge.inward.z * (depth / 2 + 0.01),
        },
        rotation: edge.facing,
        size: archetype.size,
        elevationM: heightM - height / 2,
      };
      // Not into what stands below it: a mirror hung over the washing machine, a print behind the wardrobe.
      if (hangsIntoFloorPiece(pose, placed)) continue;
      if (skipped++ < index) continue;
      return pose;
    }
  }

  return null;
}

/**
 * Hung over a piece standing against a wall — the wall cabinets over the kitchen run, the mirror
 * over the basin, a print over the bed: on the same wall and centred over it, its middle at
 * `aboveHeightM` (or `heightM`) and at least 15 cm over the piece's top. The cabinets are as long
 * as the run (`stretch`), shortened and slid along it where the full length would cross a window
 * or a door; anything else keeps its own width, no wider than the piece — the TV (`onlyAbove`)
 * smaller and slid along its unit too. Null when the room has none of those pieces, or no stretch
 * over it is clear.
 */
export function placeAbove(
  archetype: Archetype,
  room: PlanRoom,
  edges: PlanEdge[],
  placed: PlacedItem[],
  rule: Extract<Archetype['placement'], { type: 'wall-mounted' }>
): Pose | null {
  const slots = Array.isArray(rule.above) ? rule.above : rule.above ? [rule.above] : [];
  const under = slots.map((slot) => placed.find((p) => p.slot === slot)).find(Boolean);
  if (!under) return null;
  const { depth, height } = archetype.size;
  const middle = Math.max(rule.aboveHeightM ?? rule.heightM, rule.stretch ? 0 : under.size.height + (rule.aboveGapM ?? 0.15) + height / 2);
  // The wall it stands against: one that faces as it does (within 0.1 rad), the nearest to its back, within 30 cm.
  const behind = wallBehind(under, edges, { facing: Math.cos(0.1), by: 'distance', max: 0.3 });
  // Where along it the back's middle is, as a share of its length — measured as the slots along it are.
  const back = backMiddle(under);
  const wall = behind && { edge: behind.edge, t: ((back.x - behind.edge.a.x) * (behind.edge.b.x - behind.edge.a.x) + (back.z - behind.edge.a.z) * (behind.edge.b.z - behind.edge.a.z)) / (behind.edge.length * behind.edge.length) };
  if (!wall) {
    // A TV unit standing free in the room (its back to no wall, facing a sofa across a big room): a
    // TV on its stand on its top, in the middle — the matcher gives such a slot only a TV on a stand.
    if (!rule.onlyAbove || rule.stretch) return null;
    return { position: { ...under.position }, rotation: under.rotation, size: { ...archetype.size, width: Math.min(archetype.size.width, under.size.width) }, elevationM: under.size.height };
  }
  const { edge, t: centre } = wall;
  // The wall is that edge and the edges that run on from it in line: a unit across the joint of
  // two of them has one wall behind it, and the windows and doors of each are in the way.
  const run = wallRun(edge, edges);
  // A piece that goes nowhere else (`onlyAbove`: the TV) may also be smaller and slide along its
  // piece: a TV centred on a unit that runs past a window would cover the window.
  const own = Math.min(archetype.size.width, Math.max(under.size.width, 0.4));
  // A TV as large as its distance from the sofa asks (decision 1, `tvInchesFor`) where that is wider
  // than the archetype's 65″, no wider than its unit — first, then as before.
  const larger = archetype.slot === 'tv' ? Math.min(under.size.width, tvWidthFor(under, placed)) : 0;
  const widths = rule.stretch
    ? [1, 0.75, 0.5].map((f) => under.size.width * f).filter((w) => w >= 0.6)
    : rule.onlyAbove
      ? [...(larger > own + 0.01 ? [larger] : []), own, own * 0.85, own * 0.7]
      : [own];
  for (const width of widths) {
    const slack = rule.stretch || rule.onlyAbove ? (under.size.width - width) / 2 : 0;
    for (const offset of [0, -slack, slack, -slack / 2, slack / 2]) {
      const t = centre + offset / edge.length;
      if (t - width / 2 / edge.length < run.from / edge.length || t + width / 2 / edge.length > run.to / edge.length) continue;
      const anchor = pointOnEdge(edge, t);
      if (run.edges.some((part) => coversOpening(part, alongEdge(part, anchor) / part.length, width, middle + height / 2, room.openings.filter((o) => o.wallIndex === part.index)))) continue;
      const pose: Pose = {
        position: { x: anchor.x + edge.inward.x * (depth / 2 + 0.01), z: anchor.z + edge.inward.z * (depth / 2 + 0.01) },
        rotation: edge.facing,
        size: { ...archetype.size, width },
        elevationM: middle - height / 2,
      };
      if (hangsIntoFloorPiece(pose, placed.filter((p) => p !== under))) continue;
      return pose;
    }
  }
  return null;
}

/** Whether a piece hung on a wall would cut into something standing on the floor below it. */
export function hangsIntoFloorPiece(pose: Pose, placed: PlacedItem[]): boolean {
  const box = boxFor(pose);
  return placed.some((p) => {
    if (ARCHETYPES[p.kind]?.ghost || p.elevationM > 0.05) return false;
    if (p.size.height <= pose.elevationM - 0.02) return false;
    return overlaps(box, boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }));
  });
}

/** A door mat on the floor just inside the flat's front door, centred on it; null in a room it does not open into. */
export function placeAtEntrance(archetype: Archetype, room: PlanRoom, edges: PlanEdge[]): Pose | null {
  const door = room.openings.find((o) => o.kind === 'door' && o.exterior && !o.reachesIn);
  const edge = door && edges.find((e) => e.index === door.wallIndex);
  if (!door || !edge) return null;
  const at = pointOnEdge(edge, door.t);
  const size = { ...archetype.size, width: Math.min(archetype.size.width, Math.max(0.5, door.widthM)) };
  const inset = size.depth / 2 + 0.03;
  const pose: Pose = { position: { x: at.x + edge.inward.x * inset, z: at.z + edge.inward.z * inset }, rotation: edge.facing, size, elevationM: 0 };
  return fitsInRoom(pose, room.polygon) ? pose : null;
}

export function placeAtWindow(
  archetype: Archetype,
  index: number,
  room: PlanRoom,
  edges: PlanEdge[]
): Pose | null {
  const windows = ownWindows(room);
  const opening = windows[index];
  if (!opening) return null;

  const edge = edges.find((e) => e.index === opening.wallIndex);
  if (!edge) return null;

  const anchor = pointOnEdge(edge, opening.t);
  if (archetype.kind === 'blind') {
    // A roller blind: its cassette on the wall just over the window's head (under the ceiling),
    // a little wider than the window, let down a third of the way.
    const top = Math.min(opening.sillM + opening.heightM + BLIND_OVER_HEAD_M, room.heightM - 0.02);
    const height = top - (opening.sillM + opening.heightM * (1 - BLIND_LOWERED));
    return {
      position: {
        x: anchor.x + edge.inward.x * (archetype.size.depth / 2 + 0.01),
        z: anchor.z + edge.inward.z * (archetype.size.depth / 2 + 0.01),
      },
      rotation: edge.facing,
      size: { width: opening.widthM + 2 * BLIND_OVERLAP_M, depth: archetype.size.depth, height: Math.round(height * 100) / 100 },
      elevationM: Math.round((top - height) * 100) / 100,
    };
  }
  return {
    position: {
      x: anchor.x + edge.inward.x * (archetype.size.depth / 2 + 0.03),
      z: anchor.z + edge.inward.z * (archetype.size.depth / 2 + 0.03),
    },
    rotation: edge.facing,
    size: {
      width: opening.widthM + 2 * CURTAIN_OVERLAP_M,
      depth: archetype.size.depth,
      // From just under the ceiling to the floor: it makes the room look taller.
      height: room.heightM - CURTAIN_UNDER_CEILING_M,
    },
    elevationM: 0,
  };
}
