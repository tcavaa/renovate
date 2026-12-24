/**
 * Bathrooms and toilets: the orders their fixtures are tried in, how a layout is ranked, and a small
 * bathroom's fallbacks. (What is built round the fixtures after is `../bathroom.ts`.)
 */

import { getArchetype, ROOM_PROGRAMS, type ProgramEntry } from '@/lib/design/products/catalog';
import { pointOnEdge, roomEdges } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import { BASIN_COMPACT_M, BATH_PASSAGE_MIN_M, SPLASH_ZONE_M, WC_BOX_DEPTH_M, type Quad } from '@/lib/design/rules/rules';
import { wallBehind } from '../pieceGeometry';
import { streamRng } from '../random';
import { doorStillWorks } from '../composition';
import type { Box, LayoutArea, LayoutOptions, WetFallback } from './types';
import { boxFor, clearanceBox, distanceToBox, inSight, overlaps } from './geometry';
import { WET_FIXTURES } from './program';
import { ranksAbove } from './trials';

/** What each of a wet room's fixtures is worth to it, for choosing among layouts (`wetScore`). */
const WET_WEIGHT: Record<string, number> = { toilet: 10, sink: 6, shower: 5, bathtub: 5, washer: 2 };

/**
 * The orders a wet room's fixtures are tried in, best first on a tie: the basin first (it takes
 * the wall seen from the door — the owner: "you could have placed the washbasin directly in front
 * of the wall you see when you open the door"), then the bath and the shower their corners, then
 * the WC; the WC after the basin; the WC first; the bath and the shower first. A WC laid out first
 * in the middle of a wall left no corner wide enough for a shower, and the shower first can leave a
 * narrow room no place for the WC. What is not a fixture (the mirror) keeps its place after them.
 */
const WET_ORDERS = [
  ['sink', 'bathtub', 'shower', 'toilet', 'washer'],
  ['sink', 'toilet', 'bathtub', 'shower', 'washer'],
  ['toilet', 'sink', 'bathtub', 'shower', 'washer'],
  ['bathtub', 'shower', 'sink', 'toilet', 'washer'],
];

function wetOrders(program: ProgramEntry[], orders: string[][] = WET_ORDERS): ProgramEntry[][] {
  const fixtures = program.filter((e) => WET_FIXTURES.has(getArchetype(e.kind)?.slot ?? ''));
  const rest = program.filter((e) => !fixtures.includes(e));
  const seen = new Set<string>();
  const out: ProgramEntry[][] = [];
  for (const kinds of orders) {
    const ordered = [...kinds.map((k) => fixtures.find((e) => e.kind === k)).filter((e): e is ProgramEntry => !!e), ...fixtures.filter((e) => !kinds.includes(e.kind))];
    const key = ordered.map((e) => e.kind).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([...ordered, ...rest]);
  }
  return out;
}

/** How good a wet room's layout is: its fixtures by worth, less for each that leaves no way to it. */
function wetScore(items: PlacedItem[]): number {
  const fixtures = items.filter((i) => WET_FIXTURES.has(i.slot));
  let score = fixtures.reduce((sum, i) => sum + (WET_WEIGHT[i.slot] ?? 0), 0);
  for (const item of fixtures) {
    const front = clearanceBox({ position: item.position, rotation: item.rotation, size: item.size, elevationM: 0 }, BATH_PASSAGE_MIN_M - 0.02);
    if (fixtures.some((o) => o !== item && overlaps(front, boxFor({ position: o.position, rotation: o.rotation, size: o.size, elevationM: 0 })))) score -= 4;
  }
  return score;
}

/** The free floor a fixture is reached over: along its front, this wide at least (or its own width). */
const WET_ACCESS_M = 0.6;

/**
 * How many of a wet room's fixtures leave no way to them (`wetLayout`'s fallbacks take none that
 * does): the 38 cm before a fixture with no free stretch `WET_ACCESS_M` wide, or as wide as the
 * fixture, along it — a shower across the end of a room is stepped into beside the WC before part
 * of it, a basin or a WC needs its whole front.
 */
function blockedFixtures(items: PlacedItem[]): number {
  const fixtures = items.filter((i) => WET_FIXTURES.has(i.slot));
  return fixtures.filter((item) => {
    const pose = { position: item.position, rotation: item.rotation, size: item.size, elevationM: 0 };
    const front = clearanceBox(pose, BATH_PASSAGE_MIN_M - 0.02);
    // Along the fixture's width: the stretches of its front another fixture stands in.
    const across = Math.abs(Math.cos(item.rotation)) > 0.5;
    const [lo, hi] = across ? [front.minX, front.maxX] : [front.minZ, front.maxZ];
    const taken = fixtures
      .filter((o) => o !== item)
      .map((o) => boxFor({ position: o.position, rotation: o.rotation, size: o.size, elevationM: 0 }))
      .filter((box) => overlaps(front, box))
      .map((box) => (across ? [box.minX, box.maxX] : [box.minZ, box.maxZ]) as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let free = 0;
    let from = lo;
    for (const [a, b] of taken) {
      free = Math.max(free, Math.min(a, hi) - from);
      from = Math.max(from, b);
    }
    free = Math.max(free, hi - from);
    return free < Math.min(WET_ACCESS_M, hi - lo) - 0.01;
  }).length;
}

/** The draws each fallback's layout is tried with besides the best spots (`wetLayout`). */
const FALLBACK_DRAWS = [0, 1, 2, 3, 4, 5];

const WET_FALLBACKS: WetFallback[] = [
  {},
  { acrossFirst: true },
  { acrossFirst: true, withoutBath: true },
  { acrossFirst: true, withoutBath: true, compact: true },
  { acrossFirst: true, withoutBath: true, compact: true, smallShower: true },
  { acrossFirst: true, withoutBath: true, compact: true, smallShower: true, onDoorFloor: true },
];

/**
 * The orders a fallback tries a wet room's fixtures in: `WET_ORDERS`, and Nini's order of what
 * must be had (the WC, the basin, the shower, the washing machine, the bath: what is laid first gets
 * the floor) with the shower first too (across the end of a narrow room, the rest has a square
 * floor); without the bath as well, where the fallback takes a shower instead of it.
 */
const FALLBACK_ORDERS = [...WET_ORDERS, ['toilet', 'sink', 'shower', 'washer', 'bathtub'], ['shower', 'toilet', 'sink', 'washer', 'bathtub']];

function fallbackOrders(program: ProgramEntry[], relax: WetFallback): ProgramEntry[][] {
  const both = wetOrders(program, FALLBACK_ORDERS);
  // On the door's clear floor the WC is tried with no basin too: in a room that small the basin can take the way to it.
  if (relax.onDoorFloor) both.push(...wetOrders(program.filter((e) => e.kind !== 'sink'), FALLBACK_ORDERS));
  if (!relax.withoutBath || !program.some((e) => e.kind === 'bathtub')) return both;
  // The shower instead of the bath — and the bath with no shower besides it (a bath has its own,
  // the program's rule): one of the two where the room has no floor for both and its essentials.
  const without = (kind: string) => wetOrders(program.filter((e) => e.kind !== kind), FALLBACK_ORDERS);
  return [...both, ...without('shower'), ...without('bathtub')];
}

/**
 * How a wet room's layout ranks by what it must have (Nini, decision 3.1), compared in turn: the
 * WC; the basin and a shower or a bath — the same importance in a flat's only bathroom, else the
 * basin first; the mirror; the washing machine; a bath (a larger room's); then `wetScore`.
 */
export function wetRank(items: PlacedItem[], onlyBathroom: boolean): number[] {
  const has = (...slots: string[]) => (items.some((i) => slots.includes(i.slot)) ? 1 : 0);
  const basin = has('sink');
  const wash = has('shower', 'bathtub');
  return [has('toilet'), ...(onlyBathroom ? [basin + wash] : [basin, wash]), has('mirror'), has('washer'), has('bathtub'), wetScore(items)];
}

/** The floor a WC laid against its wall takes once the box of its cistern is built behind it (`WC_BOX_DEPTH_M`). */
function builtWc(wc: PlacedItem): Box {
  const ahead = WC_BOX_DEPTH_M / 2;
  return boxFor({ ...wc, position: { x: wc.position.x + Math.sin(wc.rotation) * ahead, z: wc.position.z + Math.cos(wc.rotation) * ahead }, size: { ...wc.size, depth: wc.size.depth + WC_BOX_DEPTH_M } });
}

/** Whether a wet room's layout goes without a piece it must have: the WC, the basin, its mirror, a bathroom's shower or bath. */
function missesEssential(room: PlanRoom, items: PlacedItem[]): boolean {
  const has = (...slots: string[]) => items.some((i) => slots.includes(i.slot));
  return !has('toilet') || !has('sink') || !has('mirror') || (room.type === 'bathroom' && !has('shower', 'bathtub'));
}

/**
 * Whether a wet room's basin keeps a stretch of its wall out of the splash zone of the shower and
 * the bath (`SPLASH_ZONE_M`), where the basin's socket goes (`electrical.ts`): with none it would
 * stand in the zone. A fallback that lays a room so is not taken (`wetLayout`).
 */
function basinSocketDry(room: PlanRoom, items: PlacedItem[]): boolean {
  const sink = items.find((i) => i.slot === 'sink');
  const wet = items.filter((i) => i.slot === 'shower' || i.slot === 'bathtub').map((i) => boxFor({ ...i, elevationM: 0 }));
  if (!sink || wet.length === 0) return true;
  const wall = wallBehind(sink, roomEdges(room.polygon), { facing: null, by: 'distance', max: 0.45 });
  if (!wall) return true;
  for (let s = 0.05; s <= wall.edge.length - 0.05 + 1e-9; s += 0.05) {
    const point = pointOnEdge(wall.edge, s / wall.edge.length);
    if (wet.every((box) => distanceToBox(point, box) >= SPLASH_ZONE_M)) return true;
  }
  return false;
}

/** Whether the door opens onto the WC, as it will stand with the box of its cistern behind it. */
function wcSeen(items: PlacedItem[], doorBands: Quad[]): boolean {
  return items.some((i) => i.slot === 'toilet' && inSight({ position: i.position, rotation: i.rotation, size: i.size, elevationM: 0 }, doorBands));
}

/** The fallbacks a WC's place out of the door's sight is looked for with (`wcOutOfSight`): a compact WC last, every other fixture as large as it was. */
const SIGHT_FALLBACKS: WetFallback[] = [{}, { acrossFirst: true }, { compactWc: true }, { acrossFirst: true, compactWc: true }];

/**
 * A bathroom or a toilet as laid whose door opens onto its WC (BA-4: never where another spot
 * fits): laid again in every order and with a few draws, by `SIGHT_FALLBACKS` in turn, and the best
 * of those that keep every piece and the shower's size, hide the WC, leave a way to each fixture and
 * the basin's socket dry. The room as it was where there is none — a room not much wider than its
 * door has no such spot.
 */
function wcOutOfSight(layoutArea: LayoutArea, room: PlanRoom, options: LayoutOptions, idPrefix: string, doorBands: Quad[], laid: PlacedItem[]): PlacedItem[] {
  if (!wcSeen(laid, doorBands)) return laid;
  const program = ROOM_PROGRAMS[room.type] ?? [];
  const blocked = blockedFixtures(laid);
  const showerSide = (items: PlacedItem[]) => Math.min(...items.filter((i) => i.slot === 'shower').map((i) => Math.min(i.size.width, i.size.depth)));
  const seed = Math.round(laid.reduce((sum, i) => sum + i.position.x * 7919 + i.position.z * 104729 + i.rotation * 31, 0) * 1000);
  // A basin the room's fallbacks made small stays small here: nothing larger was found to fit.
  const small = laid.some((i) => i.slot === 'sink' && i.size.width <= BASIN_COMPACT_M.width + 0.001);
  for (const [level, way] of SIGHT_FALLBACKS.entries()) {
    const relax = small ? { ...way, compact: true } : way;
    let best: { items: PlacedItem[]; score: number } | null = null;
    for (const candidate of fallbackOrders(program, relax)) {
      const key = `sight:${level}:${candidate.map((e) => e.kind).join(',')}`;
      const draws: LayoutOptions[] = [{ ...options, rng: undefined }, ...(options.rng ? FALLBACK_DRAWS.map((k) => ({ ...options, rng: streamRng(seed, `${key}:${k}`) })) : [])];
      for (const drawn of draws) {
        const items = layoutArea(room, drawn, idPrefix, doorBands, candidate, relax);
        if (!items.some((i) => i.slot === 'toilet') || wcSeen(items, doorBands)) continue;
        if (!laid.every((i) => items.some((k) => k.slot === i.slot)) || showerSide(items) < showerSide(laid) - 0.01) continue;
        if (blockedFixtures(items) > blocked || !basinSocketDry(room, items)) continue;
        const score = wetScore(items);
        if (!best || score > best.score) best = { items, score };
      }
    }
    if (best) return best.items;
  }
  return laid;
}

/**
 * A wet room's fixtures as the engine lays them: in whichever of a few orders gives the best room
 * (`wetScore`), as always; and where that room goes without an essential, Nini's fallbacks in turn
 * (`WET_FALLBACKS`), each kept only when it ranks above what the room had (`wetRank`), leaves a way
 * to every fixture and the basin's socket out of the splash zone — the first that gives the room
 * every essential and every fixture it had ends the ladder. A room that has them all is laid as it
 * always was.
 */
export function wetLayout(layoutArea: LayoutArea, room: PlanRoom, options: LayoutOptions, idPrefix: string, doorBands: Quad[]): PlacedItem[] {
  const program = ROOM_PROGRAMS[room.type] ?? [];
  let best: { items: PlacedItem[]; score: number } | null = null;
  for (const candidate of wetOrders(program)) {
    const items = layoutArea(room, options, idPrefix, doorBands, candidate);
    const score = wetScore(items);
    if (!best || score > best.score) best = { items, score };
  }
  if (!best) return [];
  if (!missesEssential(room, best.items)) return wcOutOfSight(layoutArea, room, options, idPrefix, doorBands, best.items);
  const only = (options.bathrooms ?? 1) <= 1;
  // The room as laid gives way only to a layout with more of what it must have; one fallback's
  // layout to another's with as much and a better `wetScore` too.
  let kept = { items: best.items, rank: wetRank(best.items, only), fallback: false };
  // A room this tight has few layouts that hold everything, and one draw can miss them: each
  // fallback is laid with no draw (every piece at its best spot) and, generating, with a few draws
  // of its own — streams from a number read off the room as the draw laid it, so each is laid the
  // same whatever was tried before it, and the room's own stream is drawn no further.
  const seed = options.rng ? Math.round(best.items.reduce((sum, i) => sum + i.position.x * 7919 + i.position.z * 104729 + i.rotation * 31, 0) * 1000) : null;
  const drawsOf = (key: string): LayoutOptions[] => [{ ...options, rng: undefined }, ...(seed == null ? [] : FALLBACK_DRAWS.map((k) => ({ ...options, rng: streamRng(seed, `${key}:${k}`) })))];
  for (const [level, relax] of WET_FALLBACKS.entries()) {
    if (relax.onDoorFloor && kept.rank[0] > 0) break;
    for (const candidate of fallbackOrders(program, relax)) for (const drawn of drawsOf(`${level}:${candidate.map((e) => e.kind).join(',')}`)) {
      const items = layoutArea(room, drawn, idPrefix, doorBands, candidate, relax);
      // A fallback leaves a way to every fixture and the basin's socket out of the splash zone.
      if (blockedFixtures(items) > 0 || !basinSocketDry(room, items)) continue;
      // On the door's clear floor, the door works with the WC as built and everything else standing.
      if (relax.onDoorFloor && !items.some((i) => i.slot === 'toilet' && doorStillWorks(i, room, items, builtWc(i)))) continue;
      const rank = wetRank(items, only);
      const musts = rank.slice(0, -1);
      const keptMusts = kept.rank.slice(0, -1);
      if (ranksAbove(musts, keptMusts) || (kept.fallback && !ranksAbove(keptMusts, musts) && ranksAbove(rank, kept.rank))) kept = { items, rank, fallback: true };
    }
    // Done once it has every essential and every fixture it had — else on, for a layout that ranks
    // higher still (a bath given up for the mirror may come back without the shower beside it).
    if (!missesEssential(room, kept.items) && best.items.every((i) => !WET_FIXTURES.has(i.slot) || kept.items.some((k) => k.slot === i.slot))) break;
  }
  return wcOutOfSight(layoutArea, room, options, idPrefix, doorBands, kept.items);
}
