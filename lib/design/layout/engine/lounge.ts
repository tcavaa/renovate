/**
 * Living rooms: the sofa, the coffee table, the TV unit and the TV laid out together, by Nini's ladder
 * (decisions 1, 2 and 3.3).
 */

import { ARCHETYPES, getArchetype, type Archetype, type ProgramEntry, type Size3 } from '@/lib/design/products/catalog';
import { isOpenEdge, isPassage, pointOnEdge, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom, SlotKind } from '@/lib/design/types';
import { anchorsFor } from '@/lib/design/technical/technical';
import {
  CONSOLE_BEHIND_SOFA_M, quadsOverlap, rayToPolygon, SMALL_COFFEE_TABLE_M, SOFA_OPEN_LINE_WAY_M, SOFA_TV_M,
  TV_CENTRE_M, TV_SIDE_MIN_M, TV_UNIT_CLEAR_M, TV_UNIT_CLEAR_MIN_M, TV_UNIT_NARROW_M, TV_UNIT_SHALLOW_M, TWO_SEAT_SOFA_M, type Quad,
} from '@/lib/design/rules/rules';
import { sofaFacesScreen } from '../composition';
import { blocksWindow } from '../manipulate';
import { backMiddle, QUAD_TOUCH_M } from '../pieceGeometry';
import type { Rng } from '../random';
import type { Box, LayoutOptions, LayoutState, Pose, RuleContext, TrialStep } from './types';
import { boxFor, facesWay, fitsInRoom, fitsToCorner, inflate, inTheWay, overlapsAny, sampleAlong } from './geometry';
import { coversOpening, openingPoints } from './openings';
import { copyState, rulesFrom } from './trials';
import { passagePaths, standingWall, TV_TOP_M, viewingQuad } from './screen';
import { resolvePose } from './resolve';
import { placeRelative } from './relative';
import { hangsIntoFloorPiece } from './hung';

/** One way a living room's sofa and TV are tried (`loungeRungs`). */
export interface LoungeRung {
  /** The room's own sofa (a corner one where its shape takes one, else a three-seat), a three-seat, or a two-seat (`TWO_SEAT_SOFA_M`). */
  sofa: 'own' | 'three' | 'two';
  /** The TV unit's width, metres; null: no unit, the TV hung on the wall. */
  unitM: number | null;
  /** The unit, or the TV, on any wall in front of the sofa — a side wall too — not only the one straight ahead. */
  side: boolean;
  /** Floor kept between the coffee table and the unit. */
  clearM: number;
  /** The unit anywhere on the wall the sofa faces, within its line of sight (`frontWallSpots`), not only in line with its middle. */
  facing?: boolean;
  /** The unit's depth, metres, where it is not the usual one (`TV_UNIT_SHALLOW_M`). */
  unitDepthM?: number;
  /** A small coffee table (`SMALL_COFFEE_TABLE_M`) from the start, so that the unit has its floor straight ahead in a shallow room. */
  smallTable?: boolean;
  /** No coffee table: a console table behind the sofa (`CONSOLE_BEHIND_SOFA_M`). */
  console: boolean;
}

/**
 * The ways a living room's sofa and TV are tried, the first that stands the TV on a wall taken
 * (`layoutLounge`): the room as it was always laid; a 1.2 m TV unit (`TV_UNIT_NARROW_M`); a smaller
 * sofa — a corner sofa's three-seat, then a two-seat; the unit anywhere on the wall the sofa faces
 * (`facing`), then with a small coffee table and 45 cm before it, then a shallow unit
 * (`TV_UNIT_SHALLOW_M`); the unit on another wall in front of the sofa, a side wall too; 45 cm between
 * the coffee table and the unit (`TV_UNIT_CLEAR_MIN_M`); a TV on the wall with no unit; and last no
 * coffee table, a console table behind the sofa. Nini's order (decision 3.3) but for the `facing` ones,
 * put before the side wall at the owner's word (24 Dec 2026): the TV straight across from the sofa
 * wherever a unit fits there. Each fallback is tried on its own first, then with the ones before it.
 */
export function loungeRungs(sofaKind: string): LoungeRung[] {
  const base: LoungeRung = { sofa: 'own', unitM: ARCHETYPES.tv_unit.size.width, side: false, clearM: TV_UNIT_CLEAR_M, console: false };
  const narrow = TV_UNIT_NARROW_M;
  const corner = sofaKind === 'sofa_corner';
  return [
    base,
    { ...base, unitM: narrow },
    ...(corner ? [{ ...base, sofa: 'three' as const }, { ...base, sofa: 'three' as const, unitM: narrow }] : []),
    { ...base, sofa: 'two' },
    { ...base, sofa: 'two', unitM: narrow },
    { ...base, facing: true },
    { ...base, facing: true, unitM: narrow },
    { ...base, facing: true, unitM: narrow, smallTable: true, clearM: TV_UNIT_CLEAR_MIN_M },
    { ...base, facing: true, unitM: narrow, smallTable: true, clearM: TV_UNIT_CLEAR_MIN_M, sofa: 'two' },
    { ...base, facing: true, unitM: narrow, unitDepthM: TV_UNIT_SHALLOW_M, smallTable: true, clearM: TV_UNIT_CLEAR_MIN_M },
    { ...base, facing: true, unitM: narrow, unitDepthM: TV_UNIT_SHALLOW_M, smallTable: true, clearM: TV_UNIT_CLEAR_MIN_M, sofa: 'two' },
    { ...base, side: true },
    { ...base, side: true, unitM: narrow, sofa: 'two' },
    { ...base, clearM: TV_UNIT_CLEAR_MIN_M },
    { ...base, clearM: TV_UNIT_CLEAR_MIN_M, unitM: narrow, sofa: 'two', side: true },
    { ...base, unitM: null },
    { ...base, unitM: null, sofa: 'two', side: true },
    { ...base, console: true, clearM: TV_UNIT_CLEAR_MIN_M, unitM: narrow, sofa: 'two', side: true },
  ];
}

/** What laying a living room's lounge out one way (`LoungeRung`) gave: the pieces in order, the floor kept, and what of it stood. */
export interface LoungeTrial {
  rung: LoungeRung;
  steps: TrialStep[];
  /** Floor nothing laid after may take: the way behind a sofa standing free. */
  keep: Box[];
  sofa: boolean;
  /** A coffee table, or the console behind the sofa in its place. */
  table: boolean;
  unit: boolean;
  tv: boolean;
  /** The TV stands on a unit with the whole of its back on a wall, or hangs on a wall: a real wall behind the screen. */
  good: boolean;
  /** Where the screen is (the unit, or the TV with none), for the sofa's distance to it. */
  screen: Pose | null;
}

/**
 * What `layoutLounge` offers a living room: the program's entries it lays, the first try (the room
 * as it was always laid out), and, one by one, what may stand in for it (`next`), best first.
 */
interface LoungePlan {
  entries: Set<ProgramEntry>;
  first: LoungeTrial;
  next: () => LoungeTrial | null;
}

/**
 * A living room's sofa, coffee table, TV unit and TV laid out together (Nini, 23 Nov 2026, decisions
 * 1, 2 and 3.3). The first try is the room as it was always laid out — the sofa where its unit then
 * stands on a wall (`RuleContext.screenFor`), with the room's draw. Where the TV does not then stand
 * or hang on a real wall, the sofa may stand free, its back to the room separator's open line with
 * the way kept behind it (`SOFA_OPEN_LINE_WAY_M`), facing the TV on a wall (decision 2); and where
 * neither does, her fallbacks in her order (`loungeRungs`), each laid at its best spot without a draw.
 * What may stand in for the first try (`LoungePlan.next`): each fallback that stands the TV on a wall
 * (with the sofa); where the first try has no sofa, the first fallback with one. `layoutArea` lays
 * each out with the rest of the room and keeps the first that keeps the room's pieces.
 *
 * Where no coffee table stands, a smaller one (`SMALL_COFFEE_TABLE_M` — a round, nesting or side
 * table) in front of the sofa, else — Nini's preference to no table — the same way laid with a
 * console table behind the sofa, where that keeps its sofa, unit and TV. Stands nothing into `state`
 * (it is what stands before the lounge); null when the room's program has no sofa.
 */
export function layoutLounge(ctx: {
  room: PlanRoom;
  edges: PlanEdge[];
  program: ProgramEntry[];
  pieceOf: (entry: ProgramEntry) => { kind: string; archetype: Archetype } | null;
  options: LayoutOptions;
  doorBands: Quad[];
  state: LayoutState;
  stand: (into: LayoutState, archetype: Archetype, kind: string, pose: Pose, id: string) => void;
  screenAfter: (at: number, piece: { kind: string; archetype: Archetype }) => RuleContext['screenFor'];
  /** The sofa in place of the room's own (a three-seat where its shape took a corner one). */
  sofaKind?: string;
}): LoungePlan | null {
  const { room, edges, program, pieceOf, options, doorBands, state, stand } = ctx;
  const slotOf = (entry: ProgramEntry) => getArchetype(entry.kind)?.slot;
  const at = program.findIndex((e) => slotOf(e) === 'sofa');
  const sofaEntry = program[at];
  const resolved = sofaEntry ? pieceOf(sofaEntry) : null;
  const own = resolved && ctx.sofaKind && getArchetype(ctx.sofaKind) ? { kind: ctx.sofaKind, archetype: getArchetype(ctx.sofaKind)! } : resolved;
  if (!sofaEntry || !own) return null;
  const entryOf = (slot: SlotKind) => program.find((e) => slotOf(e) === slot);
  const coffeeEntry = entryOf('coffee_table');
  const unitEntry = entryOf('tv_unit');
  const tvEntry = entryOf('tv');
  const coffee = coffeeEntry ? pieceOf(coffeeEntry) : null;
  const unitPiece = unitEntry ? pieceOf(unitEntry) : null;
  const tvPiece = tvEntry ? pieceOf(tvEntry) : null;
  const walled = edges.filter((e) => !isOpenEdge(room, e.index));
  const anchors = options.anchors?.[room.id];
  const doorPoints = openingPoints(room, edges, isPassage);
  const consoleArchetype = getArchetype('console_table');

  const rulesOf = (into: LayoutState): RuleContext => rulesFrom(into, room, options, doorBands);
  const put = (into: LayoutState, steps: TrialStep[], step: TrialStep) => {
    stand(into, step.archetype, step.kind, step.pose, 'trial');
    steps.push(step);
  };

  type LoungeSofa = { kind: string; archetype: Archetype; widths: number[] | null };
  /** The sofa a rung lays: the room's own, a three-seat, or a three-seat's slot laid as wide as a two-seat. */
  const sofaOf = (rung: LoungeRung): LoungeSofa => {
    const piece = rung.sofa === 'own' ? own : { kind: 'sofa_3seat', archetype: getArchetype('sofa_3seat')! };
    return { ...piece, widths: rung.sofa === 'two' ? [...TWO_SEAT_SOFA_M] : null };
  };
  /** The floor a sofa is looked for as: with the console behind it, the two as one block. */
  const blockDepth = (sofa: Archetype, rung: LoungeRung) => sofa.size.depth + (rung.console && consoleArchetype ? CONSOLE_BEHIND_SOFA_M.depth + 0.02 : 0);
  const none = (rung: LoungeRung): LoungeTrial => ({ rung, steps: [], keep: [], sofa: false, table: false, unit: false, tv: false, good: false, screen: null });

  /**
   * Lays the rest of the lounge off a sofa whose floor (with the console behind it, when the rung has
   * one) is `block`: the coffee table, then the unit and the TV over it — or the TV on the wall —
   * straight ahead, then (`side`) on another wall in front. `way`: the floor kept behind a free sofa.
   */
  const layFrom = (rung: LoungeRung, sofa: LoungeSofa, block: Pose, way: Box | null): LoungeTrial => {
    const into = copyState(state);
    const steps: TrialStep[] = [];
    const forward = { x: Math.sin(block.rotation), z: Math.cos(block.rotation) };
    const depth = sofa.archetype.size.depth;
    const behind = block.size.depth - depth;
    const sofaArchetype = { ...sofa.archetype, size: { ...block.size, depth } };
    const sofaPose: Pose = { ...block, size: sofaArchetype.size, position: { x: block.position.x + (forward.x * behind) / 2, z: block.position.z + (forward.z * behind) / 2 } };
    put(into, steps, { kind: sofa.kind, archetype: sofaArchetype, pose: sofaPose });
    let table = false;
    if (behind > 0 && consoleArchetype) {
      const size = { ...consoleArchetype.size, width: Math.min(CONSOLE_BEHIND_SOFA_M.width, block.size.width - 0.2), depth: CONSOLE_BEHIND_SOFA_M.depth };
      const off = (block.size.depth - size.depth) / 2;
      put(into, steps, { kind: 'console_table', archetype: { ...consoleArchetype, size }, pose: { position: { x: block.position.x - forward.x * off, z: block.position.z - forward.z * off }, rotation: block.rotation, size, elevationM: 0 } });
      table = true;
    }
    const keep = way ? [way] : [];
    into.occupied.push(...keep);
    if (!rung.console && coffee) {
      const archetype = rung.smallTable ? { ...coffee.archetype, size: { ...coffee.archetype.size, ...SMALL_COFFEE_TABLE_M } } : coffee.archetype;
      const pose = resolvePose(archetype, 0, room, edges, into.placed, inTheWay(into.occupied, archetype.size.height));
      if (pose) {
        put(into, steps, { kind: coffee.kind, archetype, pose });
        table = true;
      }
    }
    const result = { rung, keep, sofa: true, table };
    const bare = { ...result, steps, unit: false, tv: false, good: false, screen: null };
    if (!tvPiece) return bare;

    if (rung.unitM == null) {
      // A TV on the wall with no unit (the fifth fallback): straight ahead first, then (`side`) on another wall in front.
      const hung = frontWallSpots(tvPiece.archetype, sofaPose, room, walled, into.placed, [], rung.clearM, true).find((s) => rung.side || s.ahead)?.pose;
      if (!hung) return bare;
      put(into, steps, { kind: tvPiece.kind, archetype: tvPiece.archetype, pose: hung });
      return { ...result, steps, unit: false, tv: true, good: true, screen: hung };
    }
    if (!unitPiece) return bare;

    const unitArchetype = { ...unitPiece.archetype, size: { ...unitPiece.archetype.size, width: rung.unitM, depth: rung.unitDepthM ?? unitPiece.archetype.size.depth } };
    const occupied = inTheWay(into.occupied, unitArchetype.size.height);
    // As the engine always stood it — the wall straight ahead (`placeRelative`) — then any wall in front.
    const ahead = placeRelative(unitArchetype, 0, room, into.placed, occupied, rung.clearM);
    const coffeeBox = into.placed.filter((p) => p.slot === 'coffee_table').map((p) => boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }));
    const tries = [...(ahead ? [ahead] : []), ...(rung.side || rung.facing ? frontWallSpots(unitArchetype, sofaPose, room, walled, into.placed, occupied, rung.clearM, false, coffeeBox).filter((s) => rung.side || (s.ahead && sofaFacesScreen(sofaPose, s.pose))).map((s) => s.pose) : [])];
    let found: { steps: TrialStep[]; unit: Pose; tv: boolean; good: boolean } | null = null;
    for (const unitPose of tries) {
      const withUnit = copyState(into);
      const unitSteps = [...steps];
      put(withUnit, unitSteps, { kind: unitPiece.kind, archetype: unitArchetype, pose: unitPose });
      const tvPose = resolvePose(tvPiece.archetype, 0, room, edges, withUnit.placed, inTheWay(withUnit.occupied, tvPiece.archetype.size.height));
      if (tvPose) put(withUnit, unitSteps, { kind: tvPiece.kind, archetype: tvPiece.archetype, pose: tvPose });
      const good = !!tvPose && standingWall(unitPose, room, walled) != null;
      if (good || !found) found = { steps: unitSteps, unit: unitPose, tv: !!tvPose, good };
      if (good) break;
    }
    if (!found) return bare;
    return { ...result, steps: found.steps, unit: true, tv: found.tv, good: found.good, screen: found.unit };
  };

  /** A free spot's worth by its screen (`bestAlongWalls`' own measure): 2.5–3.5 m to the screen's back, the floor between off the ways between doors. */
  const viewing = (sofa: Pose, screen: Pose) => {
    const back = backMiddle({ position: screen.position, rotation: screen.rotation, size: screen.size });
    const d = Math.hypot(back.x - sofa.position.x, back.z - sofa.position.z) - 0.05;
    const off = d < SOFA_TV_M.min ? SOFA_TV_M.min - d : d > SOFA_TV_M.max ? d - SOFA_TV_M.max : 0;
    let worth = off === 0 ? 10 : -off * 16;
    const view = viewingQuad(sofa.position, sofa.rotation, sofa.size.width, sofa.size.depth, d + 0.05);
    if (passagePaths(doorPoints).some((path) => quadsOverlap(path, view, QUAD_TOUCH_M))) worth -= 25;
    return worth;
  };

  /** The sofa of a rung against a wall, as the engine always looked for it: its screen's wall in the scoring (`screenFor`). */
  const againstWall = (rung: LoungeRung, sofa: LoungeSofa, rng: Rng | undefined, screenFor: RuleContext['screenFor']): Pose | null => {
    for (const width of sofa.widths ?? [sofa.archetype.size.width]) {
      const archetype = { ...sofa.archetype, size: { ...sofa.archetype.size, width, depth: blockDepth(sofa.archetype, rung) } };
      const exact = sofa.widths != null || rung.console;
      const pose = resolvePose(archetype, 0, room, edges, state.placed, inTheWay(state.occupied, archetype.size.height), { exact, anchors: anchorsFor(sofa.kind, anchors), rng, rules: { ...rulesOf(state), screenFor } });
      if (pose) return pose;
    }
    return null;
  };

  /** The sofa of a rung standing free, its back to an open line (decision 2): the best spot whose TV is on a wall. */
  const standingFree = (rung: LoungeRung, sofa: LoungeSofa): LoungeTrial | null => {
    if (!room.open?.length) return null;
    for (const width of sofa.widths ?? [sofa.archetype.size.width]) {
      const size = { ...sofa.archetype.size, width, depth: blockDepth(sofa.archetype, rung) };
      let best: { trial: LoungeTrial; score: number } | null = null;
      for (const spot of freeSofaSpots(size, room, edges, inTheWay(state.occupied, size.height))) {
        const trial = layFrom(rung, sofa, spot.pose, spot.way);
        if (!trial.good || !trial.screen) continue;
        const score = viewing(trial.steps[0].pose, trial.screen) - (spot.gap - SOFA_OPEN_LINE_WAY_M[0]) * 2 + spot.centred * 3;
        if (!best || score > best.score) best = { trial, score };
      }
      if (best) return best.trial;
    }
    return null;
  };

  /**
   * One rung: the sofa against a wall; where its TV is not then on a wall, standing free; else the
   * wall's as it is. In a studio laid out with its sofa as the divider (`LayoutOptions.sofaFree`),
   * standing free first, its back to the kitchen.
   */
  const trial = (rung: LoungeRung, rng: Rng | undefined, first: boolean): LoungeTrial => {
    const sofa = sofaOf(rung);
    if (options.sofaFree?.[room.id]) {
      const free = standingFree(rung, sofa);
      if (free) return free;
    }
    // The first try is the engine's own dry run (`screenAfter`): the unit on a wall wherever any spot gives it one.
    const screenFor: RuleContext['screenFor'] = first
      ? ctx.screenAfter(at, own)
      : (pose) => {
          const t = layFrom(rung, sofa, pose, null);
          return t.good ? t.screen : null;
        };
    const pose = againstWall(rung, sofa, rng, screenFor);
    const onWall = pose ? layFrom(rung, sofa, pose, null) : null;
    if (onWall?.good) return onWall;
    return standingFree(rung, sofa) ?? onWall ?? none(rung);
  };

  /**
   * No coffee table: a smaller one — a round, nesting or side table — in front of the sofa, clear of
   * the unit by the rung's floor; else the same way laid with a console behind the sofa (Nini: rather
   * that than no table), where that keeps its sofa, unit and TV. Else as it is.
   */
  const withTable = (laid: LoungeTrial): LoungeTrial => {
    if (!laid.sofa || laid.table || !coffee) return laid;
    const into = copyState(state);
    for (const step of laid.steps) stand(into, step.archetype, step.kind, step.pose, 'trial');
    const small = { ...coffee.archetype, size: { ...coffee.archetype.size, ...SMALL_COFFEE_TABLE_M } };
    const units = into.placed.filter((p) => p.slot === 'tv_unit').map((p) => inflate(boxFor({ position: p.position, rotation: p.rotation, size: p.size, elevationM: 0 }), laid.rung.clearM - 0.01));
    const pose = resolvePose(small, 0, room, edges, into.placed, [...inTheWay(into.occupied, small.size.height), ...units]);
    if (pose) {
      // Before the unit and the TV, as the coffee table is laid.
      const at = laid.steps.findIndex((s) => s.archetype.slot === 'tv_unit' || s.archetype.slot === 'tv');
      const table = { kind: coffee.kind, archetype: small, pose };
      return { ...laid, table: true, steps: at < 0 ? [...laid.steps, table] : [...laid.steps.slice(0, at), table, ...laid.steps.slice(at)] };
    }
    if (laid.rung.console || !consoleArchetype) return laid;
    const behind = trial({ ...laid.rung, console: true }, undefined, false);
    return behind.sofa && behind.table && behind.tv >= laid.tv && behind.unit >= laid.unit && behind.good >= laid.good ? behind : laid;
  };

  const rungs = loungeRungs(own.kind);
  const base = trial(rungs[0], options.rng, true);
  const first = withTable(base);
  // What may stand in for the first try, in order: the first try with a console behind its sofa where
  // no table of any size stood in front of it; then, where its TV is not on a wall, the first try
  // without its draw and each fallback that stands it on one; then, where it has no sofa, the first
  // fallback with one.
  const queue: Array<() => LoungeTrial | null> = [];
  if (!first.table && first.sofa && !first.rung.console) {
    queue.push(() => {
      const behind = trial({ ...base.rung, console: true }, undefined, false);
      return behind.sofa && behind.table && behind.tv >= base.tv && behind.unit >= base.unit && behind.good >= base.good ? behind : null;
    });
  }
  let withSofa: LoungeTrial | null = null;
  if (!base.good) {
    // The room as it is always laid, without its draw: the drawn spot is one near the best, and the
    // best may be the one whose TV has a wall.
    if (options.rng) {
      queue.push(() => {
        const undrawn = trial(rungs[0], undefined, true);
        return undrawn.sofa && undrawn.good ? withTable(undrawn) : null;
      });
    }
    for (const rung of rungs.slice(1)) {
      queue.push(() => {
        const result = trial(rung, undefined, false);
        if (result.sofa) withSofa ??= result;
        return result.sofa && result.good ? withTable(result) : null;
      });
    }
  }
  if (!base.sofa) queue.push(() => (withSofa ? withTable(withSofa) : null));
  return {
    entries: new Set([sofaEntry, ...[coffeeEntry, unitEntry, tvEntry].filter((e): e is ProgramEntry => !!e)]),
    first,
    next: () => {
      while (queue.length > 0) {
        const found = queue.shift()!();
        if (found) return found;
      }
      return null;
    },
  };
}

/**
 * Where a sofa may stand free with its back to a room separator's open line (decision 2): along each
 * open line, square to it, the way behind it 90 or 80 cm (`SOFA_OPEN_LINE_WAY_M`) — or further in,
 * where that brings it about 3 m from the wall ahead — the sofa and the way on the room's floor.
 */
function freeSofaSpots(size: Size3, room: PlanRoom, edges: PlanEdge[], occupied: Box[]): Array<{ pose: Pose; way: Box; gap: number; centred: number }> {
  const out: Array<{ pose: Pose; way: Box; gap: number; centred: number }> = [];
  for (const edge of edges) {
    if (!isOpenEdge(room, edge.index) || edge.length < size.width) continue;
    // Square to the room where the line is within a few degrees of it, as the walls are.
    const square = Math.round(edge.facing / (Math.PI / 2)) * (Math.PI / 2);
    const rotation = Math.abs(edge.facing - square) < 0.05 ? square : edge.facing;
    for (const t of sampleAlong(edge, size.width)) {
      const anchor = pointOnEdge(edge, t);
      const reach = rayToPolygon({ x: anchor.x + edge.inward.x * 0.01, z: anchor.z + edge.inward.z * 0.01 }, edge.inward, room.polygon) ?? 0;
      // The sofa's middle 3 m (and the unit's depth) from the wall ahead.
      const inFrom = Math.round((reach - 3 - ARCHETYPES.tv_unit.size.depth - size.depth / 2) * 100) / 100;
      const gaps = [...SOFA_OPEN_LINE_WAY_M, ...(inFrom > SOFA_OPEN_LINE_WAY_M[0] ? [inFrom] : [])];
      for (const gap of gaps) {
        const pose: Pose = { position: { x: anchor.x + edge.inward.x * (gap + size.depth / 2), z: anchor.z + edge.inward.z * (gap + size.depth / 2) }, rotation, size, elevationM: 0 };
        if (!fitsInRoom(pose, room.polygon) || overlapsAny(boxFor(pose), occupied)) continue;
        // The way: from 5 cm off the line (a line a degree off square) to the sofa's back.
        const way: Pose = { position: { x: anchor.x + edge.inward.x * ((gap + 0.05) / 2), z: anchor.z + edge.inward.z * ((gap + 0.05) / 2) }, rotation, size: { width: size.width, depth: gap - 0.07, height: 0.01 }, elevationM: 0 };
        if (!fitsInRoom(way, room.polygon)) continue;
        out.push({ pose, way: boxFor(way), gap, centred: 1 - Math.abs(t - 0.5) * 2 });
      }
    }
  }
  return out;
}

/**
 * Where a piece stands hard against an end of what takes a wall's floor — a door's clear floor, a
 * piece — as positions along the wall: a stretch between two doors exactly as wide as the unit falls
 * between the evenly spaced ones (`sampleAlong`).
 */
function flushSpots(edge: PlanEdge, width: number, depth: number, occupied: Box[]): number[] {
  const out: number[] = [];
  for (const box of occupied) {
    const corners = [{ x: box.minX, z: box.minZ }, { x: box.maxX, z: box.minZ }, { x: box.maxX, z: box.maxZ }, { x: box.minX, z: box.maxZ }];
    if (Math.min(...corners.map((c) => (c.x - edge.a.x) * edge.inward.x + (c.z - edge.a.z) * edge.inward.z)) > depth + 0.02) continue;
    const along = corners.map((c) => (c.x - edge.a.x) * edge.dir.x + (c.z - edge.a.z) * edge.dir.z);
    // Half a millimetre off it, clear of the arithmetic's own noise.
    out.push(Math.min(...along) - width / 2 - 0.0005, Math.max(...along) + width / 2 + 0.0005);
  }
  return out.map((a) => a / edge.length).filter((t) => t * edge.length >= width / 2 && (1 - t) * edge.length >= width / 2);
}

/**
 * The spots on the walls in front of a sofa for its TV unit — or, `hung`, its TV with no unit — best
 * first (the living room's third and fifth fallbacks): on a wall facing the sofa or across its line of
 * sight (a side wall), ahead of the sofa's front and at least `TV_SIDE_MIN_M` from its middle; a unit
 * on the floor clear of what stands and `clearM` off the coffee table (`keepFrom`), and a TV — over the
 * unit or hung — clear of the windows; scored 2.5–3.5 m from the sofa, by how squarely it faces it and,
 * on a wall facing the sofa, by how near its line of sight. `ahead`: on a wall facing the sofa.
 */
function frontWallSpots(archetype: Archetype, sofa: Pose, room: PlanRoom, walls: PlanEdge[], placed: PlacedItem[], occupied: Box[], clearM: number, hung: boolean, keepFrom: Box[] = []): Array<{ pose: Pose; ahead: boolean }> {
  const forward = { x: Math.sin(sofa.rotation), z: Math.cos(sofa.rotation) };
  const { width, depth, height } = archetype.size;
  const spots: Array<{ value: { pose: Pose; ahead: boolean }; score: number }> = [];
  for (const edge of walls) {
    if (edge.length < width) continue;
    const facing = facesWay(edge.facing, sofa.rotation + Math.PI);
    if (!facing && !facesWay(edge.facing, sofa.rotation + Math.PI / 2) && !facesWay(edge.facing, sofa.rotation - Math.PI / 2)) continue;
    const blocked = room.openings.filter((o) => o.wallIndex === edge.index);
    for (const t of [...sampleAlong(edge, width), ...(hung ? [] : flushSpots(edge, width, depth, occupied))]) {
      const anchor = pointOnEdge(edge, t);
      const out = depth / 2 + (hung ? 0.01 : 0.02);
      const pose: Pose = { position: { x: anchor.x + edge.inward.x * out, z: anchor.z + edge.inward.z * out }, rotation: edge.facing, size: archetype.size, elevationM: hung ? TV_CENTRE_M - height / 2 : 0 };
      const off = { x: pose.position.x - sofa.position.x, z: pose.position.z - sofa.position.z };
      const ahead = off.x * forward.x + off.z * forward.z;
      const distance = Math.hypot(off.x, off.z);
      if (ahead < sofa.size.depth / 2 + 0.5 || distance < TV_SIDE_MIN_M) continue;
      if (hung) {
        if (coversOpening(edge, t, width, TV_CENTRE_M + height / 2, blocked) || hangsIntoFloorPiece(pose, placed)) continue;
      } else {
        if (!fitsToCorner(pose, room.polygon) || overlapsAny(boxFor(pose), occupied)) continue;
        if (keepFrom.length > 0 && overlapsAny(inflate(boxFor(pose), clearM - 0.01), keepFrom)) continue;
        if (coversOpening(edge, t, width, height, blocked)) continue;
        if (blocksWindow({ ...pose, slot: archetype.slot, size: { ...pose.size, height: TV_TOP_M } }, room)) continue;
      }
      const away = distance < SOFA_TV_M.min ? SOFA_TV_M.min - distance : distance > SOFA_TV_M.max ? distance - SOFA_TV_M.max : 0;
      // On a wall facing the sofa, as near its line of sight as it will go: 2.5 m straight ahead
      // rather than in range off to one side.
      const lateral = Math.abs(off.x * forward.z - off.z * forward.x);
      spots.push({ value: { pose, ahead: facing }, score: (away === 0 ? 10 : -away * 16) + (ahead / distance) * 10 - (facing ? lateral * 16 : 0) });
    }
  }
  return spots.sort((a, b) => b.score - a.score).map((s) => s.value);
}
