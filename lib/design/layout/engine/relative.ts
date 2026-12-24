/**
 * A piece placed off another: the coffee table and the TV unit off the sofa, the nightstands off the bed,
 * the armchair, the chairs — and the rug under them.
 */

import { mainSlot, type Archetype, type Size3 } from '@/lib/design/products/catalog';
import { polygonBounds } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import { ARMCHAIR_DINING_GAP_M, rayToPolygon, TV_UNIT_CLEAR_M } from '@/lib/design/rules/rules';
import { blocksWindow } from '../manipulate';
import type { Box, Pose } from './types';
import { boxFor, fitsInRoom, inflate, overlaps, overlapsAny } from './geometry';
import { TV_TOP_M } from './screen';
import { placeSeatAroundTable } from './tables';

/** Positioned off an already-placed anchor (coffee table off the sofa, chairs off the table). */
export function placeRelative(
  archetype: Archetype,
  index: number,
  room: PlanRoom,
  placed: PlacedItem[],
  occupied: Box[],
  clearM = TV_UNIT_CLEAR_M
): Pose | null {
  const rule = archetype.placement;
  if (rule.type !== 'relative') return null;

  const anchor = [...placed].reverse().find((p) => p.slot === rule.to);
  if (!anchor) return null;

  // Dining chairs are the one case that wants a ring rather than a single offset.
  if (archetype.slot === 'dining_chair') {
    return placeSeatAroundTable(archetype, index, anchor, room, occupied);
  }

  const forward = { x: Math.sin(anchor.rotation), z: Math.cos(anchor.rotation) };
  const right = { x: forward.z, z: -forward.x };

  // Paired items (two nightstands) mirror across the anchor; a single item will take
  // whichever side is free.
  const preferredSide = index % 2 === 0 ? 1 : -1;

  let rotation = anchor.rotation;
  if (rule.align === 'facing') rotation = anchor.rotation + Math.PI;
  if (rule.align === 'sideways') rotation = anchor.rotation + Math.PI / 2;

  // A desk chair stands with its seat under the desk (`gapM` below zero): like the chairs at a
  // table, it is tested against everything but the piece it slides under.
  const anchorBox = boxFor({ position: anchor.position, rotation: anchor.rotation, size: anchor.size, elevationM: 0 });
  // An armchair keeps its distance from the dining table and its chairs.
  const dining = archetype.slot === 'armchair' ? placed.filter((p) => p.roomId === room.id && (p.slot === 'dining_table' || p.slot === 'dining_chair')).map((p) => inflate(boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }), ARMCHAIR_DINING_GAP_M)) : [];
  const others = [...(rule.gapM != null && rule.gapM < 0 ? occupied.filter((b) => !overlaps(b, anchorBox)) : occupied), ...dining];

  // An armchair beside the sofa, turned about 45° towards the TV (the owner's notes): either end
  // of the sofa, a little ahead of its front, turned in towards the middle.
  if (archetype.slot === 'armchair' && rule.to === 'sofa') {
    for (const side of [preferredSide, -preferredSide]) {
      for (const ahead of [anchor.size.depth / 2 + 0.15, anchor.size.depth / 2 + 0.45, anchor.size.depth / 2 - 0.05]) {
        const lateral = side * (anchor.size.width / 2 + archetype.size.width * 0.62 + 0.12);
        const pose: Pose = {
          position: { x: anchor.position.x + forward.x * ahead + right.x * lateral, z: anchor.position.z + forward.z * ahead + right.z * lateral },
          rotation: anchor.rotation - side * (Math.PI / 4),
          size: archetype.size,
          elevationM: 0,
        };
        if (fitsInRoom(pose, room.polygon) && !overlapsAny(boxFor(pose), others)) return pose;
      }
    }
  }

  // The TV unit leaves 60 cm of floor (`TV_UNIT_CLEAR_M`) before the coffee table; with no spot
  // that does, there is no TV unit.
  const coffee = archetype.slot === 'tv_unit' ? placed.find((p) => p.roomId === room.id && p.slot === 'coffee_table') : undefined;
  const coffeeBox = coffee ? [boxFor({ position: coffee.position, rotation: coffee.rotation, size: coffee.size, elevationM: 0 })] : [];

  const tries = relativeSpots(archetype, rule, anchor, room, preferredSide, clearM);
  // The TV unit: the TV hangs over it, so a stretch of its wall with no window over it comes
  // first — a low unit may stand under a sill, the TV over it may not (`placeAbove`).
  let underWindow: Pose | null = null;
  for (const { forward: ahead, lateral } of tries) {
    const position = {
      x: anchor.position.x + forward.x * ahead + right.x * lateral,
      z: anchor.position.z + forward.z * ahead + right.z * lateral,
    };
    const pose: Pose = { position, rotation, size: archetype.size, elevationM: 0 };
    if (!fitsInRoom(pose, room.polygon)) continue;
    if (overlapsAny(boxFor(pose), others)) continue;
    if (coffeeBox.length > 0 && overlapsAny(inflate(boxFor(pose), clearM - 0.01), coffeeBox)) continue;
    if (rule.toWall && blocksWindow({ ...pose, slot: archetype.slot, size: { ...pose.size, height: TV_TOP_M } }, room)) {
      underWindow ??= pose;
      continue;
    }
    return pose;
  }

  return underWindow;
}

/**
 * Where a piece placed off another may stand, best first, as (metres ahead of the anchor's
 * centre, metres to its right). Measured from both pieces' sizes where the rule says so
 * (`gapM`, `beside`, `toWall`), so the pair still looks arranged when products of other sizes
 * fill them: the matcher re-measures with the real sizes (`relativeOffset`).
 */
function relativeSpots(
  archetype: Archetype,
  rule: Extract<Archetype['placement'], { type: 'relative' }>,
  anchor: PlacedItem,
  room: PlanRoom,
  preferredSide: number,
  clearM = TV_UNIT_CLEAR_M
): Array<{ forward: number; lateral: number }> {
  const out: Array<{ forward: number; lateral: number }> = [];
  const size = archetype.size;
  if (rule.beside != null) {
    // A nightstand: its back in line with the bed's back (the wall), just off the bed's side.
    const ahead = -anchor.size.depth / 2 + size.depth / 2;
    for (const extra of [0, 0.1]) {
      const lateral = anchor.size.width / 2 + size.width / 2 + rule.beside + extra;
      out.push({ forward: ahead, lateral: lateral * preferredSide }, { forward: ahead, lateral: -lateral * preferredSide });
    }
    return out;
  }
  const laterals =
    rule.lateral === 0
      ? [0, 0.45, -0.45, 0.9, -0.9]
      : [rule.lateral * preferredSide, -rule.lateral * preferredSide];
  if (rule.toWall) {
    // The TV unit: back to the wall the sofa faces, when that wall is a sensible way off. The
    // sofa was stood where this lands the unit on a wall, when its room has such a spot
    // (`bestAlongWalls`); in a room with none, what it faces may be a room separator's open line,
    // and the unit stands there as it always did — until the room has a rule of its own for it.
    const forward = { x: Math.sin(anchor.rotation), z: Math.cos(anchor.rotation) };
    const reach = rayToPolygon(anchor.position, forward, room.polygon);
    if (reach != null) {
      const ahead = reach - size.depth / 2 - 0.02;
      const clear = ahead - size.depth / 2 - anchor.size.depth / 2;
      // 1.5 m of floor before the sofa at least — 15 cm less where the unit may keep 45 cm from the
      // coffee table rather than 60 (the living room's fourth fallback).
      if (clear >= 1.5 - (TV_UNIT_CLEAR_M - clearM) && clear <= 4.2) for (const lateral of laterals) out.push({ forward: ahead, lateral });
    }
  }
  if (rule.gapM != null) {
    // The coffee table this far off the sofa's front (a little nearer or further when it must).
    const base = anchor.size.depth / 2 + rule.gapM + size.depth / 2;
    for (const ahead of [base, base - 0.08, base + 0.12, base + 0.25]) for (const lateral of laterals) out.push({ forward: ahead, lateral });
    return out;
  }
  // If the ideal spot is taken, pull the item in towards the anchor before giving up.
  // A centred item (lateral 0) is instead nudged sideways in growing steps — a television
  // a little off the sofa's axis beats no television, and it is usually a door that sits
  // exactly on that axis.
  for (const shrink of [1, 0.82, 0.66, 0.5, 0.38]) for (const lateral of laterals) out.push({ forward: rule.forward * shrink, lateral });
  return out;
}

/** Rugs: sized to the item they sit under, clamped so they stay inside the room. */
export function placeUnder(
  archetype: Archetype,
  room: PlanRoom,
  placed: PlacedItem[]
): Pose | null {
  const rule = archetype.placement;
  if (rule.type !== 'under') return null;

  // Under its piece — or, in a room with none of it, under the piece the room is laid out round
  // (`mainSlot`): an office has no coffee table, but a rug under the desk is still the right idea.
  // Never under whatever happens to stand first: with no bed laid that was the wardrobe, with no
  // sofa a bookcase. A room with neither has no rug.
  const main = mainSlot(room.type);
  const anchor = [...placed].reverse().find((p) => p.slot === rule.to) ?? (main ? placed.find((p) => p.slot === main) : undefined);
  if (!anchor) return null;

  const bounds = polygonBounds(room.polygon);
  const size: Size3 = {
    width: Math.min(anchor.size.width + rule.padM * 2, bounds.width - 0.5),
    depth: Math.min(anchor.size.depth + rule.padM * 2, bounds.depth - 0.5),
    height: archetype.size.height,
  };

  // A rug centred on a bed would run halfway into the wall behind it, so the rug is allowed
  // to slide out into the room until it sits fully on the floor.
  const forward = { x: Math.sin(anchor.rotation), z: Math.cos(anchor.rotation) };

  for (const shrink of [1, 0.85, 0.7]) {
    for (const slide of [0, 0.3, 0.6, 0.9, 1.2]) {
      const pose: Pose = {
        position: {
          x: anchor.position.x + forward.x * slide,
          z: anchor.position.z + forward.z * slide,
        },
        rotation: anchor.rotation,
        size: { ...size, width: size.width * shrink, depth: size.depth * shrink },
        elevationM: 0,
      };
      if (fitsInRoom(pose, room.polygon)) return pose;
    }
  }

  return null;
}
