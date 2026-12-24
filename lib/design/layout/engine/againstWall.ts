/**
 * A piece stood against a wall: every spot along every wall scored by what an interior designer would ask of
 * it, and one of the best taken.
 */

import { ARCHETYPES, type Archetype, type Size3 } from '@/lib/design/products/catalog';
import { isPassage, pointOnEdge, polygonBounds, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import type { TechnicalAnchor } from '@/lib/design/technical/technical';
import {
  BATH_PASSAGE_M, BATH_PASSAGE_MIN_M, BED_SIDE_FREE_M, quadsOverlap, rayToPolygon, roomNiches,
  SHALLOW_WARDROBE_DEPTH_M, SOFA_TV_M, WARDROBE_DEPTH_M, WC_AS_BUILT_DEPTH_M, WC_BOX_DEPTH_M, WC_SIDE_M,
  WET_ROOM_TYPES,
} from '@/lib/design/rules/rules';
import { isLargeSize, isTightPassage, longSideGaps } from '../clearance';
import { blocksWindow, footprintInRoom } from '../manipulate';
import { backMiddle, QUAD_TOUCH_M, wallBehind } from '../pieceGeometry';
import { pickNearBest, type Rng } from '../random';
import { frontFloor } from '../composition';
import type { Box, Pose, RuleContext } from './types';
import {
  acrossOverlap, boxCentre, boxFor, boxSize, clearanceBox, facesWay, fitsInRoom, fitsToCorner, inSight, LAID_FRONT_SHARE,
  minDistance, overlapsAny, sampleAlong, flushSpots } from './geometry';
import { coversOpening, openingPoints, worksAtDoor } from './openings';
import { WET_FIXTURES } from './program';
import { passagePaths, standingWall, TV_TOP_M, viewingQuad } from './screen';

/** How far below the best spot's score a spot may be and still be drawn (`pickNearBest`). */
const SPOT_SPREAD = 10;

/** A double bed's spread: another wall of the same merit, not another stretch of its wall. */
const BED_SPREAD = 3;

/** Stands the item flat against the best available wall. */
export function placeAgainstWall(
  archetype: Archetype,
  room: PlanRoom,
  edges: PlanEdge[],
  occupied: Box[],
  prefer: 'longest' | 'opposite-door' | 'beside-window' | 'shortest' | 'any' | 'near-entrance',
  clearanceM: number,
  exact = false,
  anchors: TechnicalAnchor[] = [],
  rng?: Rng,
  beside?: PlacedItem,
  rules?: RuleContext
): Pose | null {
  const doorPoints = openingPoints(room, edges, isPassage);
  const windowPoints = openingPoints(room, edges, (o) => o.kind === 'window');

  // A wardrobe comes in many widths; a bed does not. When the standard width finds no wall,
  // storage tries narrower slots before giving up — the matcher then prefers a product that
  // fits the slot it was given. Not when the size is a real product's (`exact`): a 1.9 m
  // cabinet handed a 1.2 m slot lands on its neighbours.
  const widths = !exact && NARROWABLE.has(archetype.kind)
    ? [1, 0.8, 0.65].map((f) => archetype.size.width * f)
    : [archetype.size.width];
  // A closet about a metre wide has no wall for the narrowest of those: a shallow cupboard on its end
  // wall, clear of the door between, rather than a closet with a mirror and nowhere to hang a coat.
  const sizes = widths.map((width) => ({ width, depth: archetype.size.depth }));
  if (!exact && room.type === 'closet' && archetype.slot === 'wardrobe') sizes.push(CLOSET_CUPBOARD_M);

  for (const { width, depth } of sizes) {
    // A WC is placed with 40 cm from its centre to either side (`WC_SIDE_M`): its spot is looked
    // for as that wide, then it stands at its own size in the middle of it. And as deep as it will
    // stand once the box of its cistern is built behind it (`WC_AS_BUILT_DEPTH_M`, `wcBoxes`), so
    // the box does not stand it out into a door's clear floor or the fixture laid before it; it is
    // put with its back on the wall, the rest of that depth in front of it. A small bathroom's
    // smaller WC (`WC_COMPACT_DEPTH_M`) is its own depth and the box's.
    const wc = archetype.slot === 'toilet';
    const builtDepth = Math.max(archetype.size.depth, Math.min(archetype.size.depth, WC_AS_BUILT_DEPTH_M - WC_BOX_DEPTH_M) + WC_BOX_DEPTH_M);
    const search = wc ? { ...archetype.size, width: Math.max(width, 2 * WC_SIDE_M), depth: builtDepth } : { ...archetype.size, width, depth };
    const found = bestAlongWalls(archetype, search, room, edges, occupied, prefer, clearanceM, doorPoints, windowPoints, anchors, rng, beside, rules);
    if (found && wc) {
      const back = (search.depth - archetype.size.depth) / 2;
      return { ...found, position: { x: found.position.x - Math.sin(found.rotation) * back, z: found.position.z - Math.cos(found.rotation) * back }, size: { ...found.size, width, depth: archetype.size.depth } };
    }
    if (found) return found;
  }
  return null;
}

/**
 * A wardrobe built into a niche: the recess's whole width (less 2 cm each side), 60 cm deep, or a
 * shallow 38 cm one in a recess under 60 cm (`roomNiches`, the widest first). Null when the room
 * has no niche it fits.
 */
export function placeInNiche(archetype: Archetype, room: PlanRoom, occupied: Box[]): Pose | null {
  for (const niche of roomNiches(room)) {
    const depth = niche.depthM >= WARDROBE_DEPTH_M ? WARDROBE_DEPTH_M : niche.depthM >= SHALLOW_WARDROBE_DEPTH_M ? SHALLOW_WARDROBE_DEPTH_M : null;
    if (depth === null) continue;
    const size = { width: niche.widthM - 0.04, depth, height: archetype.size.height };
    const anchor = pointOnEdge(niche.back, 0.5);
    const pose: Pose = {
      position: { x: anchor.x + niche.back.inward.x * (depth / 2 + 0.02), z: anchor.z + niche.back.inward.z * (depth / 2 + 0.02) },
      rotation: niche.back.facing,
      size,
      elevationM: 0,
    };
    if (!fitsInRoom(pose, room.polygon) || overlapsAny(boxFor(pose), occupied)) continue;
    if (coversOpening(niche.back, 0.5, size.width, size.height, room.openings.filter((o) => o.wallIndex === niche.back.index))) continue;
    return pose;
  }
  return null;
}

/** The width beside a double bed for a nightstand and the step to it: 60–70 cm free (`BED_SIDE_FREE_M`). */
const BEDSIDE_M = BED_SIDE_FREE_M;

/** The least cupboard a narrow closet is given: 80 cm wide, a shallow wardrobe's depth. */
const CLOSET_CUPBOARD_M = { width: 0.8, depth: SHALLOW_WARDROBE_DEPTH_M };

const NARROWABLE = new Set([
  'wardrobe', 'bookshelf', 'storage_shelf', 'dresser', 'tv_unit', 'console_table', 'shoe_cabinet', 'desk', 'sofa_3seat',
]);

function bestAlongWalls(
  archetype: Archetype,
  size: Size3,
  room: PlanRoom,
  edges: PlanEdge[],
  occupied: Box[],
  prefer: 'longest' | 'opposite-door' | 'beside-window' | 'shortest' | 'any' | 'near-entrance',
  clearanceM: number,
  doorPoints: Vec2[],
  windowPoints: Vec2[],
  anchors: TechnicalAnchor[] = [],
  rng?: Rng,
  beside?: PlacedItem,
  rules?: RuleContext
): Pose | null {
  const { width, depth, height } = size;
  const anchorPoints = anchors.map((a) => a.point);
  const spots: Array<{ value: Pose; score: number; seen?: boolean; cramped?: boolean; screen?: { ahead: number; wall: number | null } }> = [];
  const bounds = polygonBounds(room.polygon);
  // In a bathroom or a toilet each fixture keeps free floor in front of it, and out of the others'.
  const wetFixture = WET_ROOM_TYPES.includes(room.type) && WET_FIXTURES.has(archetype.slot);
  const standing = (rules?.placed ?? []).filter((p) => p.roomId === room.id && !ARCHETYPES[p.kind]?.ghost).map((p) => boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }));
  const sofa = rules?.placed.find((p) => p.roomId === room.id && p.slot === 'sofa');
  const bed = rules?.placed.find((p) => p.roomId === room.id && p.slot === 'bed');
  const entrancePoints = openingPoints(room, edges, (o) => o.kind === 'door' && !!o.exterior);
  const solid = occupied.filter((b) => !b.leaf);
  const leaves = occupied.filter((b) => b.leaf);

  for (const edge of edges) {
    // A piece that fits its wall may stand on it, corner to corner (`sampleAlong`).
    if (edge.length < width) continue;

    // Don't stand a wardrobe in a doorway or across a window.
    const blocked = room.openings.filter((o) => o.wallIndex === edge.index);
    // Hard against an end of the piece it goes beside, when that piece stands on this wall.
    const ends = beside ? besideSpots(edge, beside, width) : [];

    // A table for one with its chair in front (deeper than wide, `placeCompactTable`) tries the ends of
    // what takes its wall's floor too: the gap it goes in is often its own size.
    const flush = archetype.slot === 'dining_table' && depth > width ? flushSpots(edge, width, depth, occupied) : [];
    for (const t of [...ends, ...sampleAlong(edge, width), ...flush]) {
      const anchor = pointOnEdge(edge, t);
      const centre = {
        x: anchor.x + edge.inward.x * (depth / 2 + 0.02),
        z: anchor.z + edge.inward.z * (depth / 2 + 0.02),
      };

      const pose: Pose = {
        position: centre,
        rotation: edge.facing,
        size,
        elevationM: 0,
      };

      if (!(wetFixture ? fitsToCorner : fitsInRoom)(pose, room.polygon)) continue;
      if (overlapsAny(boxFor(pose), solid)) continue;
      if (leaves.length > 0 && !worksAtDoor({ ...pose, size: { ...size, width: Math.min(width, archetype.size.width) } }, archetype, room, leaves, rules)) continue;
      if (coversOpening(edge, t, width, height, blocked)) continue;
      if (rules?.opens) {
        const front = frontFloor({ ...pose, slot: archetype.slot }, LAID_FRONT_SHARE);
        if (front && (!footprintInRoom(front, room.polygon) || overlapsAny(front, standing))) continue;
        if (bed && facesWay(edge.facing, bed.rotation + Math.PI) && acrossOverlap(pose, bed) > 0.2) continue;
      }

      let score = 0;
      if (prefer === 'longest') score += edge.length * 3;
      if (prefer === 'shortest') score += 30 - edge.length * 3;
      // The wall furthest from the door, not that wall's far corner: a bed pushed into the corner
      // left room for one nightstand.
      if (prefer === 'opposite-door') score += minDistance(pointOnEdge(edge, 0.5), doorPoints) * 6;
      if (prefer === 'beside-window') score += 24 - minDistance(centre, windowPoints) * 5;
      if (prefer === 'any') score += edge.length;
      // By the flat's front door (coats where one comes in).
      if (prefer === 'near-entrance') score += entrancePoints.length > 0 ? 24 - minDistance(centre, entrancePoints) * 6 : edge.length;
      // A WC stands in the middle of its wall (the rulebook, BA-5), not pushed to one end.
      if (archetype.slot === 'toilet') score += (1 - Math.abs(t - 0.5) * 2) * 8;

      // Centred on the wall looks deliberate; jammed in a corner looks accidental.
      score += (1 - Math.abs(t - 0.5) * 2) * 3;
      // A double bed wants a nightstand each side: room for both on this wall — clear of a door's
      // swing too, which pushed a bed 45 cm off the far wall and left one nightstand a sliver —
      // the bed in the middle.
      if (archetype.kind === 'bed_double') {
        const heads = { width: width + 2 * BEDSIDE_M, depth: 0.45, height: 0.6 };
        const headPose: Pose = {
          position: { x: anchor.x + edge.inward.x * (heads.depth / 2 + 0.02), z: anchor.z + edge.inward.z * (heads.depth / 2 + 0.02) },
          rotation: edge.facing,
          size: heads,
          elevationM: 0,
        };
        if (fitsInRoom(headPose, room.polygon) && !overlapsAny(boxFor(headPose), occupied) && !coversOpening(edge, t, heads.width, heads.height, blocked)) score += 14;
        // Strong enough that a draw (`BED_SPREAD`) keeps it within about 25 cm of the middle.
        score += (1 - Math.abs(t - 0.5) * 2) * 20;
      }
      // A big piece leaves room to walk past its long sides, or none at all: the gap the studio
      // warns of (`tightSpots`) — a bed 45 cm off the side wall — is the last choice.
      if (isLargeSize(size) && longSideGaps(boxFor(pose), bounds).some(isTightPassage)) score -= 16;

      // Reward keeping the walking space in front of the item genuinely clear.
      const approach = clearanceBox(pose, clearanceM);
      if (fitsInRoom({ ...pose, position: boxCentre(approach), size: boxSize(approach, height) }, room.polygon)) {
        score += 8;
      }
      if (!overlapsAny(approach, occupied)) score += 12;

      // The fridge at the end of the run: above every preference but the pipes.
      if (ends.includes(t)) score += 40;

      // Seen straight through a doorway: a WC never when anything else fits (below), a bed rather
      // not — though it is no fault if it is.
      // The WC itself, not the 80 cm its spot is looked for as (`WC_SIDE_M`): the corner beside the
      // door's line hid it, and was never taken for its elbow room showing.
      const seen = inSight(archetype.slot === 'toilet' ? { ...pose, size: { ...size, width: archetype.size.width } } : pose, rules?.doorBands ?? []);
      if (seen && archetype.slot === 'bed') score -= 12;
      // Opening a bathroom's door one sees the basin, the shower or the bath; and the long walls
      // take the basin and the bath, the WC the rest.
      if (wetFixture && (archetype.slot === 'sink' || archetype.slot === 'bathtub')) {
        if (seen) score += 6;
        score += edge.length * 2;
      }
      // Less than `BATH_PASSAGE_MIN_M` in front of it (or standing in another's) is no way past;
      // less than the full `BATH_PASSAGE_M` is tight, and taken only when nothing roomier is.
      const cramped = wetFixture && (overlapsAny(clearanceBox(pose, BATH_PASSAGE_MIN_M), standing) || overlapsAny(boxFor(pose), rules?.passages ?? []));
      if (wetFixture && !cramped && overlapsAny(clearanceBox(pose, Math.max(clearanceM, BATH_PASSAGE_M)), standing)) score -= 10;
      // A bookcase beside or behind the sofa, not in its line of sight (on the TV's wall).
      if (archetype.kind === 'bookshelf' && sofa) {
        if (facesWay(edge.facing, sofa.rotation + Math.PI)) score -= 20;
        else score += facesWay(edge.facing, sofa.rotation) ? 8 : 4;
      }
      // A wardrobe beside the bed, never facing it from the foot.
      if (archetype.slot === 'wardrobe' && bed) {
        if (facesWay(edge.facing, bed.rotation + Math.PI) && acrossOverlap(pose, bed) > 0.2) score -= 20;
        else if (!facesWay(edge.facing, bed.rotation)) score += 6;
      }
      // The sofa 2.5–3.5 m from the screen on the wall it faces.
      let screen: { ahead: number; wall: number | null } | undefined;
      if (archetype.slot === 'sofa') {
        const forward = { x: Math.sin(edge.facing), z: Math.cos(edge.facing) };
        // What it faces is the first thing ahead, a wall or a room separator's open line; the wall
        // its screen is on is the one its TV unit would stand against, when it would against one.
        const outline = rayToPolygon(centre, forward, room.polygon);
        const facing = (ahead: number): number => {
          let worth = 0;
          const off = ahead - 0.05 < SOFA_TV_M.min ? SOFA_TV_M.min - (ahead - 0.05) : ahead - 0.05 > SOFA_TV_M.max ? ahead - 0.05 - SOFA_TV_M.max : 0;
          worth += off === 0 ? 10 : -off * 16;
          // It faces the TV, which hangs on the wall ahead: not a wall of windows.
          const tvPose = { position: { x: centre.x + forward.x * (ahead - 0.25), z: centre.z + forward.z * (ahead - 0.25) }, rotation: edge.facing + Math.PI, size: { width: 1.6, depth: 0.4, height: TV_TOP_M }, elevationM: 0 };
          if (blocksWindow({ ...tvPose, slot: 'tv_unit' }, room)) worth -= 14;
          // Nobody walks between the sofa and the TV to get through the room (the rulebook, L-5):
          // the floor between them stays off the way from one door to another.
          const view = viewingQuad(centre, edge.facing, width, depth, ahead);
          if (passagePaths(doorPoints).some((path) => quadsOverlap(path, view, QUAD_TOUCH_M))) worth -= 25;
          return worth;
        };
        const unit = rules?.screenFor?.(pose) ?? null;
        const behind = unit ? standingWall(unit, room, edges) : null;
        // Straight ahead, how far ahead its wall is; on a side wall (the living room's third
        // fallback, `frontWallSpots`), how far its back is.
        const away = (screenPose: Pose, gap: number) => {
          if (facesWay(screenPose.rotation, edge.facing + Math.PI)) return (screenPose.position.x - centre.x) * forward.x + (screenPose.position.z - centre.z) * forward.z + screenPose.size.depth / 2 + gap;
          const back = backMiddle(screenPose);
          return Math.hypot(back.x - centre.x, back.z - centre.z);
        };
        screen = {
          ahead: outline != null ? facing(outline) : 0,
          wall: unit && behind ? facing(away(unit, behind.gap)) : null,
        };
      }

      // A fixture wants its pipe: the toilet by the sewer, the sink by the water. Strong
      // enough to outweigh the wall preferences, which are about looks, not plumbing.
      if (anchorPoints.length > 0) score += Math.max(0, 40 - minDistance(centre, anchorPoints) * 12);

      spots.push({ value: pose, score, seen, cramped, screen });
    }
  }

  // A sofa's TV unit stands on a wall: where some spot of the sofa gives it one, the sofa takes
  // one of those, scored by its distance to that wall. Where none does — every wall ahead too
  // near, or a separator's line — the room is laid as it always was, the screen whatever the sofa
  // faces: what stands there instead is a rule of the room's still to be written.
  if (spots.some((s) => s.screen)) {
    const walled = spots.filter((s) => s.screen?.wall != null);
    if (walled.length > 0) spots.splice(0, spots.length, ...walled);
    for (const spot of spots) spot.score += walled.length > 0 ? spot.screen!.wall! : spot.screen?.ahead ?? 0;
  }
  // A fixture that would leave no way past it goes only when nothing else fits.
  if (wetFixture && spots.some((s) => !s.cramped)) spots.splice(0, spots.length, ...spots.filter((s) => !s.cramped));
  // A WC is not what the door opens onto: the spots seen through a doorway go, unless no other fits.
  if (archetype.slot === 'toilet' && spots.some((s) => !s.seen)) return pickNearBest(spots.filter((s) => !s.seen), SPOT_SPREAD, rng);

  // The best spot; generating, any spot close to it — another wall of similar merit, another
  // stretch of the same wall. A fixture by its pipe keeps it: the anchor's pull is far above the spread.
  // A double bed keeps to the middle of its wall with a nightstand each side: a draw within the
  // usual spread put one 80 cm off the middle, and a wider real bed then left room for one.
  return pickNearBest(spots, archetype.kind === 'bed_double' ? BED_SPREAD : SPOT_SPREAD, rng);
}

/**
 * Where a piece `width` wide stands hard against either end of `piece` along this wall (2 cm
 * apart), as positions along the edge — none when `piece` does not stand against this wall.
 */
function besideSpots(edge: PlanEdge, piece: PlacedItem, width: number): number[] {
  // Its back within 10 cm of this wall's line, square to it within 0.05 rad.
  if (!wallBehind(piece, [edge], { facing: Math.cos(0.05), by: 'gap', min: -0.1, max: 0.1 })) return [];
  const along = (piece.position.x - edge.a.x) * edge.dir.x + (piece.position.z - edge.a.z) * edge.dir.z;
  const reach = piece.size.width / 2 + 0.02 + width / 2;
  return [along - reach, along + reach].map((a) => a / edge.length).filter((t) => t - width / 2 / edge.length >= -1e-6 && t + width / 2 / edge.length <= 1 + 1e-6);
}
