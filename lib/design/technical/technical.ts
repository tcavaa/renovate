/**
 * The technical setup: what the building provides before anything is designed.
 *
 * Pipes, drains, the panel, radiators, air conditioning — each is a point on the plan with a
 * kind and a height. They do two things downstream: the layout engine keeps the toilet by
 * the sewer and the sink by the water (`technicalAnchors`), and the budget counts every
 * point as work to be done. The works list (`WORK_ITEMS`) is the other half of the step: the
 * phases the renovation needs, pre-ticked from the home state and editable, which replace
 * the home state's fixed phase list in the estimate.
 *
 * Pure data and pure functions; the editor and the layout engine read them.
 */

import { round2 } from '@/lib/round';
import type { HomeState, RoomType } from '@/lib/calculator/types';
import { CEILING_PHASE, FLOOR_PHASE, HOME_STATES } from '@/lib/calculator/constants';
import { defaultExistingForHomeState, PHASES_ALREADY_DONE } from '@/lib/design/plan/existing';
import { pointInPolygon, roomEdges, wallEdges } from '@/lib/design/plan/planGeometry';
import { closestOnSegment, DEFAULT_WALL_HEIGHT_M } from '@/lib/design/plan/walls';
import { BATH_OR_SHOWER } from '@/lib/design/products/kinds';
import { COLD_WATER_SLOTS, HOT_WATER_SLOTS, RADIATOR_FLOOR_GAP_M, SHAFT_FIXTURES, SHAFT_MAX_DISTANCE_M, WET_ROOM_TYPES, kitchenRunZones } from '@/lib/design/rules/rules';
import type { DesignMode, FloorPlan, PlacedItem, PlanRoom, SlotKind, TechnicalKind, TechnicalPoint, Vec2 } from '@/lib/design/types';

export interface TechnicalKindInfo {
  /** Where it sits: on a wall, on the floor, or either. */
  placement: 'wall' | 'floor' | 'any';
  /** Usual height of the point above the floor. */
  defaultElevationM: number;
  /** The archetypes that want to stand near this point. */
  attracts: string[];
}

/**
 * The pieces the layout draws to a water pipe: those fed by it (`COLD_WATER_SLOTS`,
 * `HOT_WATER_SLOTS`) but the WC, which is drawn to the sewer (its shaft) rather than its cold
 * pipe — and an island, whose sink may take water though automatic placement brings it none.
 */
const DRAWN_TO_COLD: string[] = [...COLD_WATER_SLOTS.filter((slot) => slot !== 'toilet'), 'kitchen_island'];
const DRAWN_TO_HOT: string[] = [...HOT_WATER_SLOTS, 'kitchen_island'];

/** What each kind of point is: where it sits, how high, and what the layout stands near it. Where a room gets one is `autoTechnical`'s (`BY_ROOM`). */
export const TECHNICAL_KINDS: Record<TechnicalKind, TechnicalKindInfo> = {
  water_supply: { placement: 'wall', defaultElevationM: 0.5, attracts: DRAWN_TO_COLD },
  water_hot: { placement: 'wall', defaultElevationM: 0.5, attracts: DRAWN_TO_HOT },
  // Every piece fed water drains (`COLD_WATER_SLOTS`).
  sewer: { placement: 'any', defaultElevationM: 0, attracts: [...COLD_WATER_SLOTS] },
  floor_drain: { placement: 'floor', defaultElevationM: 0, attracts: ['shower', 'bathtub', 'washer'] },
  electrical_panel: { placement: 'wall', defaultElevationM: 1.4, attracts: [] },
  gas: { placement: 'wall', defaultElevationM: 1.0, attracts: ['kitchen_run'] },
  radiator: { placement: 'wall', defaultElevationM: RADIATOR_FLOOR_GAP_M, attracts: [] },
  ac_unit: { placement: 'wall', defaultElevationM: 2.1, attracts: [] },
  extractor: { placement: 'wall', defaultElevationM: 2.2, attracts: [] },
  boiler: { placement: 'wall', defaultElevationM: 1.6, attracts: [] },
  heating_pipe: { placement: 'any', defaultElevationM: 0, attracts: [] },
};

export const TECHNICAL_KIND_LIST = Object.keys(TECHNICAL_KINDS) as TechnicalKind[];

/**
 * A wall split unit's own height — what hangs below the bracket.
 */
export const AC_UNIT_HEIGHT_M = 0.3;
/**
 * How much room is left above it. A split unit draws its air in through the top, so it is
 * hung a hand's width under the ceiling — 15 to 20 cm is the fitter's rule, and this is the
 * middle of it. Any lower and it blows along the ceiling badly; any higher and it starves.
 */
export const AC_CEILING_GAP_M = 0.18;
/** However low the ceiling, the unit does not come down to head height. */
export const AC_MIN_ELEVATION_M = 1.8;

/** A cooker hood's bottom above the floor: 65 cm over a 90 cm worktop. */
export const COOKER_HOOD_ELEVATION_M = 1.55;
/** The rooms where an extractor is a cooker hood over the hob; anywhere else it is a fan high in the wall. */
export const HOOD_ROOM_TYPES: readonly RoomType[] = ['kitchen', 'studio'];

/**
 * Where a point of this kind sits above the floor in *this* room.
 *
 * Most kinds have one usual height — a socket is a socket whatever the ceiling. An air
 * conditioner is the exception: it is hung from the ceiling down, not from the floor up, so
 * in a 3.2 m room it belongs 40 cm higher than in a 2.8 m one. And an extractor in a kitchen is
 * a cooker hood over the hob, not a fan high in the wall. The number is the bottom of the unit,
 * which is what the 3D view and the inspector both read, and the person can change it
 * afterwards like any other height.
 */
export function technicalElevation(kind: TechnicalKind, room?: { heightM?: number; type?: RoomType } | null): number {
  const info = TECHNICAL_KINDS[kind];
  if (kind === 'extractor' && room?.type && HOOD_ROOM_TYPES.includes(room.type)) return COOKER_HOOD_ELEVATION_M;
  if (kind !== 'ac_unit') return info.defaultElevationM;
  const ceiling = room?.heightM ?? DEFAULT_WALL_HEIGHT_M;
  return round2(Math.max(AC_MIN_ELEVATION_M, ceiling - AC_CEILING_GAP_M - AC_UNIT_HEIGHT_M));
}

/** The works a renovation may need, in the order they happen; `phase` is the calculator's phase number. */
export interface WorkItem {
  key: string;
  phase: number;
}

/** One work per phase of the renovation team's book (`lib/calculator/constants`), in the team's order. */
export const WORK_ITEMS: WorkItem[] = [
  { key: 'strip_out', phase: 0 },
  { key: 'walls', phase: 1 },
  { key: 'heating', phase: 2 },
  { key: 'screed', phase: 3 },
  { key: 'electrical', phase: 4 },
  { key: 'plastering', phase: 5 },
  { key: 'painting', phase: 6 },
  { key: 'plumbing', phase: 7 },
  { key: 'bathroom_prep', phase: 8 },
  { key: 'bathroom_tiling', phase: 9 },
  { key: 'kitchen_tiling', phase: 10 },
  { key: 'flooring', phase: 11 },
  { key: 'ceiling', phase: 12 },
  { key: 'doors', phase: 13 },
  { key: 'debris', phase: 14 },
];

/** A stored works list in the book's order: unknown keys dropped, no repeats. */
export function normalizeWorks(works: readonly string[]): string[] {
  const chosen = new Set(works);
  return WORK_ITEMS.filter((w) => chosen.has(w.key)).map((w) => w.key);
}

/**
 * The works grouped by the stage of the house they take it through — the team's own lists
 * set side by side: from an old renovation back to bare walls (the strip-out), what a black
 * frame needs that a white one does not (the walls, the screed, the plaster), what a white
 * frame needs that a green one does not (heating, wiring, plumbing, the bathroom's floor and
 * walls, the doors), and what every one of them still needs to be finished. The checklist
 * offers each stage as its own group, so the person ticks what their renovation needs by
 * where their home stands today.
 */
export interface WorkStage {
  /** The home state the stage starts from — its name is the group's title. */
  homeState: HomeState;
  phases: number[];
}

export const WORK_STAGES: WorkStage[] = [
  { homeState: 'old_renovation', phases: [0] },
  { homeState: 'black_frame', phases: [1, 3, 5] },
  { homeState: 'white_frame', phases: [2, 4, 7, 8, 13] },
  { homeState: 'green_frame', phases: [6, 9, 10, 11, 12, 14] },
];

/** The works of one stage, in the order they happen. */
export function worksForStage(stage: WorkStage): WorkItem[] {
  return WORK_ITEMS.filter((w) => stage.phases.includes(w.phase));
}

/** The works a home state implies — the starting point of the checklist. */
export function defaultWorksForHomeState(homeState: HomeState): string[] {
  const phases = new Set(HOME_STATES[homeState].includedPhases);
  return WORK_ITEMS.filter((w) => phases.has(w.phase)).map((w) => w.key);
}

/** The calculator's phase numbers for a list of works. */
export function phasesForWorks(works: string[]): number[] {
  const wanted = new Set(normalizeWorks(works));
  return WORK_ITEMS.filter((w) => wanted.has(w.key)).map((w) => w.phase);
}

/**
 * The phases an estimate should run: the ticked works when there are any, the home state
 * otherwise — and the home state too when a stored list names nothing that still exists, so
 * every part of the budget works from the same phases.
 */
export function effectivePhases(homeState: HomeState, works?: string[] | null): number[] {
  const ticked = works && works.length > 0 ? phasesForWorks(works) : [];
  return ticked.length > 0 ? ticked : HOME_STATES[homeState].includedPhases;
}

/**
 * The works once the person has said, in the calculator, that the flat does *not* have something its
 * home state comes with: a green frame whose doors are unticked is a flat whose doors are replaced, so
 * the doors' work is one of its works. The calculator asks no list of works, only what is there; the
 * studio asks both and keeps them apart. Null when nothing is replaced — the home state's works stand.
 */
export function worksWithReplaced(homeState: HomeState, works: readonly string[] | null | undefined, existing: readonly string[] | null | undefined): string[] | null {
  if (!existing) return null;
  const replaced = new Set(defaultExistingForHomeState(homeState).filter((key) => !existing.includes(key)).flatMap((key) => PHASES_ALREADY_DONE[key] ?? []));
  if (replaced.size === 0) return null;
  const stored = normalizeWorks(works ?? []);
  return normalizeWorks([...(stored.length > 0 ? stored : defaultWorksForHomeState(homeState)), ...WORK_ITEMS.filter((w) => replaced.has(w.phase)).map((w) => w.key)]);
}

// ---------------------------------------------------------------------------
// The step's checks
// ---------------------------------------------------------------------------

/**
 * What the technical step asks the person to look at before going on, in the order it asks:
 * the automatic placement (the points and the radiators, with each heated room's sections), the
 * works — and, for a renovation, how the floor and the ceiling are done and what the flat
 * already has. It is the part of the journey people skip, and every answer left at its default
 * is a guess in the budget: a flat with no pipes marked is priced as though it needed no plumbing.
 */
export const TECHNICAL_CHECKS = ['auto', 'works', 'choices', 'existing'] as const;
export type TechnicalCheck = (typeof TECHNICAL_CHECKS)[number];

/**
 * The checks this project is asked: all of them for a renovation, where "how it is done" only
 * while the laminate or the ceiling is among the works; the first two for a design only,
 * which prices neither works nor what is already there.
 */
export function technicalChecks(mode: DesignMode, works: readonly string[]): TechnicalCheck[] {
  const phases = new Set(phasesForWorks([...works]));
  return TECHNICAL_CHECKS.filter((check) => {
    if (check === 'existing') return mode === 'full';
    if (check === 'choices') return mode === 'full' && (phases.has(FLOOR_PHASE) || phases.has(CEILING_PHASE));
    return true;
  });
}

/** A check named in a URL (`technicalCheckHref`), or null for anything else. */
export function technicalCheckFrom(value: string | null | undefined): TechnicalCheck | null {
  return (TECHNICAL_CHECKS as readonly string[]).includes(value ?? '') ? (value as TechnicalCheck) : null;
}

/** The checks not looked at yet (`plan.technical.checked`), in the order they are asked. */
export function uncheckedTechnical(checks: readonly TechnicalCheck[], checked: readonly string[] | null | undefined): TechnicalCheck[] {
  const done = new Set(checked ?? []);
  return checks.filter((check) => !done.has(check));
}

// ---------------------------------------------------------------------------
// Anchors for the layout engine
// ---------------------------------------------------------------------------

export interface TechnicalAnchor {
  kind: TechnicalKind;
  point: Vec2;
}

/** The technical points that belong to a room: inside it, or within reach of its walls. */
export function technicalPointsIn(plan: FloorPlan, room: PlanRoom, reachM = 0.35): TechnicalPoint[] {
  const points = plan.technical?.points ?? [];
  return points.filter((p) => {
    if (p.roomId === room.id) return true;
    if (p.roomId && p.roomId !== room.id) return false;
    if (pointInPolygon(p.position, room.polygon)) return true;
    return roomEdges(room.polygon).some((e) => closestOnSegment(p.position, e.a, e.b).distance <= reachM);
  });
}

/** Per room, the points each archetype wants to be near. */
export function technicalAnchors(plan: FloorPlan): Record<string, TechnicalAnchor[]> {
  const out: Record<string, TechnicalAnchor[]> = {};
  for (const room of plan.rooms) {
    const points = technicalPointsIn(plan, room);
    if (points.length > 0) out[room.id] = points.map((p) => ({ kind: p.kind, point: p.position }));
  }
  return out;
}

/** The anchors an archetype cares about, nearest first. */
export function anchorsFor(kind: string, anchors: TechnicalAnchor[] | undefined): TechnicalAnchor[] {
  if (!anchors) return [];
  return anchors.filter((a) => TECHNICAL_KINDS[a.kind].attracts.includes(kind));
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

export interface TechnicalSuggestion {
  code: 'far_from_sewer' | 'far_from_shaft' | 'far_from_water' | 'radiator_not_exterior' | 'no_extractor' | 'no_drain';
  roomId: string;
  itemId?: string;
  pointId?: string;
  distanceM?: number;
}

/** Furniture is a fixture: how far it may stand from the pipe it needs before we say so. */
export const MAX_FIXTURE_DISTANCE_M = 1.6;

/**
 * Each fixture is checked against the pipe that decides where it can go: a shower and a bath
 * against their drain (`far_from_sewer`); a basin, a kitchen run and a washer against the water
 * (`far_from_water`) — a WC, fed cold too, is checked by its shaft instead (`SHAFT_FIXTURES`).
 */
const CHECKED_BY_DRAIN: ReadonlySet<SlotKind> = BATH_OR_SHOWER;
const CHECKED_BY_WATER: readonly string[] = COLD_WATER_SLOTS.filter((slot) => !CHECKED_BY_DRAIN.has(slot) && slot !== 'toilet');

/**
 * What the technical setup says about the design as it stands: a toilet far from the sewer,
 * a sink far from the water, a radiator on an interior wall, a bathroom with no extractor.
 * Hints, not rules — the person decides.
 */
export function technicalSuggestions(plan: FloorPlan, items: PlacedItem[]): TechnicalSuggestion[] {
  const out: TechnicalSuggestion[] = [];
  const anchors = technicalAnchors(plan);
  for (const room of plan.rooms) {
    const here = anchors[room.id] ?? [];
    const sewer = here.filter((a) => a.kind === 'sewer' || a.kind === 'floor_drain');
    const shaft = here.filter((a) => a.kind === 'sewer');
    const water = here.filter((a) => a.kind === 'water_supply' || a.kind === 'water_hot');
    // A corner kitchen's leg (`legOf`) is part of its run: the sink is the run's, and so are its hints.
    for (const item of items.filter((i) => i.roomId === room.id && !i.legOf)) {
      if (CHECKED_BY_DRAIN.has(item.slot) && sewer.length > 0) {
        const d = nearest(item.position, sewer);
        if (d > MAX_FIXTURE_DISTANCE_M) out.push({ code: 'far_from_sewer', roomId: room.id, itemId: item.id, distanceM: round1(d) });
      }
      // The sewer stands for the plumbing shaft: the WC, the kitchen's sink and the washer close to it.
      if (SHAFT_FIXTURES.includes(item.slot) && shaft.length > 0) {
        const zones = item.slot === 'kitchen_run' ? kitchenRunZones(room, item, plan.technical?.points ?? [], items) : null;
        const d = nearest(zones?.sink ?? item.position, shaft);
        if (d > SHAFT_MAX_DISTANCE_M) out.push({ code: 'far_from_shaft', roomId: room.id, itemId: item.id, distanceM: round1(d) });
      }
      if (CHECKED_BY_WATER.includes(item.slot) && water.length > 0) {
        const d = nearest(item.position, water);
        if (d > MAX_FIXTURE_DISTANCE_M + 0.6) out.push({ code: 'far_from_water', roomId: room.id, itemId: item.id, distanceM: round1(d) });
      }
    }
    const points = technicalPointsIn(plan, room);
    for (const point of points) {
      // A radiator belongs under a window, on an exterior wall — or under a window onto a balcony.
      // A bathroom's towel rail hangs where the towels are wanted, on any wall.
      if (point.kind !== 'radiator' || point.towelRail) continue;
      const edges = wallEdges(room);
      const near = edges
        .map((e) => ({ e, d: closestOnSegment(point.position, e.a, e.b).distance }))
        .sort((p, q) => p.d - q.d)[0];
      if (!near || near.d > 0.4) continue;
      const exterior = room.openings.some((o) => o.wallIndex === near.e.index && (o.exterior || o.kind === 'window'));
      if (!exterior) out.push({ code: 'radiator_not_exterior', roomId: room.id, pointId: point.id });
    }
    if (WET_ROOM_TYPES.includes(room.type)) {
      if (!points.some((p) => p.kind === 'extractor')) out.push({ code: 'no_extractor', roomId: room.id });
      if (room.type === 'bathroom' && !points.some((p) => p.kind === 'floor_drain' || p.kind === 'sewer')) out.push({ code: 'no_drain', roomId: room.id });
    }
  }
  return out;
}

function nearest(point: Vec2, anchors: TechnicalAnchor[]): number {
  return Math.min(...anchors.map((a) => Math.hypot(a.point.x - point.x, a.point.z - point.z)));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
