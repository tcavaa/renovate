/**
 * A kitchen as the engine lays it, and Nini's fallbacks for one that goes without a must-have (decision
 * 3.5). (The run's own units are `../kitchen.ts`.)
 */

import { ROOM_PROGRAMS } from '@/lib/design/products/catalog';
import { isOpenEdge, roomEdges } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import { KITCHEN_RUN_M, type Quad } from '@/lib/design/rules/rules';
import { kitchenWorktopM } from '../kitchenCorner';
import type { KitchenFallback, LayoutArea, LayoutOptions } from './types';
import { keepsEveryPiece, ranksAbove } from './trials';

/**
 * How a kitchen's layout ranks (Nini, decision 3.5), compared in turn: how many of its must-haves it
 * has — the run, the fridge and, where `withTable`, a dining table or an island; they are of one
 * importance, unranked — then its worktop by `KITCHEN_RUN_M` (2 from 1.8 m, 1 from 1.5 m, else 0).
 */
export function kitchenRank(items: readonly PlacedItem[], worktopM: number, withTable: boolean): number[] {
  const has = (...slots: string[]) => (items.some((i) => slots.includes(i.slot)) ? 1 : 0);
  const musts = has('kitchen_run') + has('fridge') + (withTable ? has('dining_table', 'kitchen_island') : 0);
  const worktop = worktopM >= KITCHEN_RUN_M.preferred - 1e-6 ? 2 : worktopM >= KITCHEN_RUN_M.small - 1e-6 ? 1 : 0;
  return [musts, worktop];
}

/**
 * A kitchen as the engine lays it: as it always was, with its draw; and where that kitchen goes
 * without a must-have or its worktop is short of 1.8 m (`kitchenRank`), Nini's fallbacks in turn
 * (`KitchenFallback`), each laid with no draw, kept only when it ranks above what the kitchen had,
 * takes none of its pieces (`keepsEveryPiece`) and makes the worktop — the run and the leg it turns
 * round its corner (`kitchenWorktopM`) — no shorter than the room's least (`KITCHEN_RUN_M`: 1.5 m, a
 * studio's kitchen 1.2 m) where it was longer: a 1.2 m run with a 1.4 m leg is a kitchen's worktop.
 * The first level that gives the kitchen everything ends the ladder. A studio's kitchen half
 * (`idPrefix`) is held to its table too (Nini, decision 3.4: an island or a table in front of the
 * kitchen), at any size of the half (`roomPiece`) — the studio is laid out as one space
 * (`composeStudios`), and its table is the kitchen's.
 */
export function kitchenLayout(layoutArea: LayoutArea, room: PlanRoom, options: LayoutOptions, idPrefix: string, doorBands: Quad[]): PlacedItem[] {
  const program = ROOM_PROGRAMS.kitchen;
  const first = layoutArea(room, options, idPrefix, doorBands, program);
  const studio = idPrefix !== '';
  const withTable = true;
  const least = studio ? KITCHEN_RUN_M.studio : KITCHEN_RUN_M.small;
  const judged = (items: PlacedItem[]) => {
    const worktop = kitchenWorktopM(room, items);
    return { items, worktop, rank: kitchenRank(items, worktop, withTable) };
  };
  const full = (rank: number[]) => rank[0] === (withTable ? 3 : 2) && rank[1] === 2;
  let kept = judged(first);
  if (full(kept.rank)) return first;
  const had = kept;

  const walls = roomEdges(room.polygon).filter((e) => !isOpenEdge(room, e.index) && e.length >= KITCHEN_RUN_M.studio).map((e) => e.index);
  const fridgeFirst = [...program.filter((e) => e.kind === 'fridge'), ...program.filter((e) => e.kind !== 'fridge')];
  const base: KitchenFallback[][] = [
    walls.map((runEdge) => ({ runEdge })),
    [{ fridgeFirst: true }, ...walls.map((runEdge) => ({ fridgeFirst: true, runEdge }))],
    [false, true].flatMap((fridgeBefore) => [{ shorter: { fridgeBefore } }, ...walls.map((runEdge) => ({ shorter: { fridgeBefore }, runEdge }))]),
  ];
  // Her fourth, the smaller table, with each of the three before it — and alone.
  const levels = withTable ? [...base, [{}, ...base.flat()].map((f) => ({ ...f, smallTable: true }))] : base;
  for (const level of levels) {
    for (const fallback of level) {
      const items = layoutArea(room, { ...options, rng: undefined }, idPrefix, doorBands, fallback.fridgeFirst ? fridgeFirst : program, fallback);
      const tried = judged(items);
      if (!ranksAbove(tried.rank, kept.rank) || !keepsEveryPiece(had.items, items)) continue;
      if (tried.worktop < Math.min(had.worktop, least) - 1e-6) continue;
      kept = tried;
    }
    if (full(kept.rank)) break;
  }
  return kept.items;
}
