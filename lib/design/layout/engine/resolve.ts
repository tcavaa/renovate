/**
 * A piece's pose by its placement rule: which of the engine's placements each rule asks for.
 */

import { ARCHETYPES, type Archetype } from '@/lib/design/products/catalog';
import { isOpenEdge, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import type { TechnicalAnchor } from '@/lib/design/technical/technical';
import { KITCHEN_RUN_M, WET_ROOM_TYPES } from '@/lib/design/rules/rules';
import type { Rng } from '../random';
import type { Box, LayoutRelax, Pose, RuleContext } from './types';
import { placeAgainstWall, placeInNiche } from './againstWall';
import { placeWallRun } from './wallRun';
import { MIN_DINING_TABLE_M, placeCentre, placeCompactTable } from './tables';
import { placeRelative, placeUnder } from './relative';
import { placeInCorner, placeShower } from './corner';
import { mirrorNearBasin, placeAbove, placeAtEntrance, placeAtWindow, placeOnCeiling, placeOnWall } from './hung';

export function resolvePose(
  archetype: Archetype,
  index: number,
  room: PlanRoom,
  edges: PlanEdge[],
  placed: PlacedItem[],
  occupied: Box[],
  options: { exact?: boolean; anchors?: TechnicalAnchor[]; rng?: Rng; rules?: RuleContext; relax?: LayoutRelax } = {}
): Pose | null {
  const rule = archetype.placement;
  const rng = options.rng;
  const rules = options.rules ?? { doorBands: [], entranceBands: [], placed, passages: [] };
  // A room separator is no wall: nothing stands against it, runs along it or hangs on it.
  const walled = edges.filter((e) => !isOpenEdge(room, e.index));

  switch (rule.type) {
    case 'wall': {
      // A wardrobe goes into a niche when the room has one it fits (the brief: use the niches for it).
      if (archetype.slot === 'wardrobe' && !options.exact) {
        const inNiche = placeInNiche(archetype, room, occupied);
        if (inNiche) return inNiche;
      }
      const beside = rule.beside ? placed.find((p) => p.slot === rule.beside) : undefined;
      // A table laid against a wall (a balcony's) is a compact one, its two seats along the wall.
      if (archetype.slot === 'dining_table' && !options.exact) return placeCompactTable(archetype, room, walled, occupied, rule.prefer, rule.clearanceM, rng, rules);
      return placeAgainstWall(archetype, room, walled, occupied, rule.prefer, rule.clearanceM, options.exact ?? false, options.anchors ?? [], rng, beside, rules);
    }
    case 'wall-run': {
      // The fridge's end of the wall is left only for a fridge still to come: one a kitchen's
      // fallback stood first (`KitchenFallback.fridgeFirst`) has its own wall.
      const relax = options.relax ?? {};
      const leaveFor = rule.leaveFor && !placed.some((p) => p.roomId === room.id && p.slot === rule.leaveFor) ? rule.leaveFor : undefined;
      const leave = leaveFor ? Object.values(ARCHETYPES).find((a) => a.slot === leaveFor)?.size : undefined;
      // A kitchen's first fallback lays the run on the wall it is given (`KitchenFallback.runEdge`).
      const walls = relax.runEdge != null ? walled.filter((e) => e.index === relax.runEdge) : walled;
      return placeWallRun(archetype, room, walls, occupied, rule.prefer, rule.clearanceM, options.anchors ?? [], rng, leave, rules.entranceBands, relax.shorter ? { leastM: KITCHEN_RUN_M.studio, ...relax.shorter } : undefined);
    }
    case 'center':
      // A table with no room to stand free (1.2 m round it in a kitchen) stands against a wall
      // instead (the rulebook, K-11) — seats on its three open sides — never a smaller one.
      // Where no table for four fits even so, a kitchen's fourth fallback (`KitchenFallback.smallTable`)
      // stands a two-seat one against a wall, turned so its two chairs face each other along it.
      return (
        placeCentre(archetype, room, occupied, rules.placed, rules.kitchenSide) ??
        (archetype.slot === 'dining_table' && !options.exact
          ? placeAgainstWall({ ...archetype, size: { width: MIN_DINING_TABLE_M, depth: 0.82, height: archetype.size.height } }, room, walled, occupied, 'any', 0.7, true, [], rng, undefined, rules)
          : null) ??
        (archetype.slot === 'dining_table' && !options.exact && options.relax?.smallTable ? placeCompactTable(archetype, room, walled, occupied, 'any', 0.7, rng, rules) : null)
      );
    case 'relative':
      return placeRelative(archetype, index, room, placed, occupied);
    case 'corner':
      return archetype.slot === 'shower'
        ? placeShower(archetype, room, walled, occupied, rule.clearanceM, rng, rules, options.relax ?? {})
        : placeInCorner(archetype, room, walled, occupied, rule.clearanceM, rng, rules);
    case 'ceiling':
      return placeOnCeiling(archetype, room, placed);
    case 'wall-mounted':
      // Over its piece when the room has one (the wall cabinets over the run, the mirror over the
      // basin, a print over the bed, the TV over its unit), else on a wall — the TV nowhere.
      // A bathroom's mirror hangs over its basin, else on another stretch of wall near it (Nini's
      // fifth fallback, `mirrorNearBasin`), and nowhere else.
      if (archetype.slot === 'mirror' && WET_ROOM_TYPES.includes(room.type)) return placeAbove(archetype, room, walled, placed, rule) ?? mirrorNearBasin(archetype, room, walled, placed, rule);
      return (rule.above ? placeAbove(archetype, room, walled, placed, rule) : null) ?? (rule.onlyAbove ? null : placeOnWall(archetype, index, room, walled, rule.heightM, placed, rng));
    case 'under':
      return placeUnder(archetype, room, placed);
    case 'window':
      return placeAtWindow(archetype, index, room, edges);
    case 'entrance':
      return placeAtEntrance(archetype, room, edges);
    default:
      return null;
  }
}
