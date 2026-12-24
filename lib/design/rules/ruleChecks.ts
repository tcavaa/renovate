/**
 * What the design rules (`lib/design/rules/rules.ts`, docs/design-studio/design-rules.md) say about a
 * flat as it stands: a radiator with furniture in front of it or reaching up to its window's
 * sill, a boiler on an inside wall, a door narrower than its room wants. Warnings, not
 * refusals — the person decides. Also the strips the layout engine keeps clear in front of
 * every radiator (`radiatorKeepouts`).
 *
 * Pure geometry over the plan and the placed items; no React, no store.
 */

import { getArchetype } from '@/lib/design/products/catalog';
import { pointInPolygon, pointOnEdge, roomEdges, wallEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import { TOWEL_RAIL_OVER_WC_MIN_M, outsideEdges, radiatorBodies, radiatorPoints, radiatorWallSpot, windowOver } from '@/lib/design/technical/radiators';
import {
  BASIN_TOP_M,
  BASIN_TOP_TOLERANCE_M,
  BED_SIDE_FREE_M,
  FACING_COUNTERS_M,
  RADIATOR_FLOOR_GAP_M,
  RADIATOR_KEEP_CLEAR_M,
  RADIATOR_SILL_GAP_M,
  SHOWER_MIN_M,
  SOFA_TV_M,
  SPLASH_ZONE_M,
  WC_SIDE_M,
  WET_ROOM_TYPES,
  entranceSightBands,
  BOILER_WET_CLEAR_M,
  footprintQuad,
  minDoorWidthM,
  quadsOverlap,
  rayToPolygon,
  roomSightBands,
  type Quad,
} from './rules';
import { floorTaken, showerArea } from '@/lib/design/layout/shower';
import { distanceToSegment, doorFloor, QUAD_TOUCH_M } from '@/lib/design/layout/pieceGeometry';
import { round2 } from '@/lib/round';
import type { KeepClear } from '@/lib/design/layout/manipulate';
import { BATH_OR_SHOWER, LIES_FLAT } from '@/lib/design/products/kinds';
import type { ElectricalPoint, FloorPlan, PlacedItem, PlanRoom, TechnicalPoint, Vec2 } from '@/lib/design/types';

export type RuleCode =
  | 'radiator_blocked'
  | 'radiator_under_sill'
  | 'boiler_not_exterior'
  | 'boiler_by_bath'
  | 'door_too_narrow'
  | 'door_swing_clash'
  | 'door_swing_blocked'
  | 'wc_faces_door'
  | 'kitchen_faces_entrance'
  | 'bed_side_tight'
  | 'sofa_tv_distance'
  | 'counters_too_close'
  | 'shower_too_small'
  | 'wc_side_tight'
  | 'basin_height'
  | 'socket_in_splash';

/** The ones about the building rather than the furniture: the technical step lists these. */
export const TECHNICAL_RULES: RuleCode[] = ['radiator_blocked', 'radiator_under_sill', 'boiler_not_exterior', 'boiler_by_bath', 'door_too_narrow', 'door_swing_clash'];

export interface RuleViolation {
  code: RuleCode;
  roomId: string;
  itemId?: string;
  pointId?: string;
  openingId?: string;
  /** The measure the rule is about, in metres (a door's width, the gap under a sill). */
  valueM?: number;
  /** What the rule asks for, in metres. */
  limitM?: number;
}

export { RADIATOR_HEIGHT_M } from '@/lib/design/technical/radiators';

interface Strip {
  roomId: string;
  point: TechnicalPoint;
  /** What nothing may stand in, as four corners on the floor: along the radiator, from the wall out past its front. */
  corners: Vec2[];
  /** What stands lower than this is under it, what starts higher than `top` is over it: neither is in its way. */
  bottom: number;
  top: number;
  /** The floor the layout keeps clear for it (`radiatorKeepouts`); null when it takes none. */
  floor: Vec2[] | null;
}

/**
 * What is to stay clear at each radiator: the floor in front of it — its length plus 5 cm each end,
 * its depth plus 30 cm — from the floor to its top. A heated towel rail hangs up the wall
 * (`TOWEL_RAIL_*`): in its way is only what stands up into it where it hangs — the WC it is hung
 * over stands under it. One hung over a WC (`TOWEL_RAIL_OVER_WC_MIN_M` or higher) takes no floor at
 * all; under a lower one the layout keeps the strip clear of what reaches up to the rail's bottom
 * (`radiatorKeepouts`' `bottom`) — a bath stands under it, a basin does not.
 */
function radiatorStrips(plan: FloorPlan): Strip[] {
  const out: Strip[] = [];
  for (const body of radiatorBodies(plan)) {
    const { edge } = body;
    const strip = (past: number, depth: number): Vec2[] => {
      const a = pointOnEdge(edge, Math.max(0, body.from - past) / edge.length);
      const b = pointOnEdge(edge, Math.min(edge.length, body.to + past) / edge.length);
      const out1 = (p: Vec2) => ({ x: p.x + edge.inward.x * depth, z: p.z + edge.inward.z * depth });
      return [a, b, out1(b), out1(a)];
    };
    const front = strip(RADIATOR_END_CLEAR_M, body.depthM + RADIATOR_KEEP_CLEAR_M);
    const base = { roomId: body.room.id, point: body.point, top: body.top };
    if (body.point.towelRail) out.push({ ...base, corners: strip(0, body.depthM), bottom: body.bottom, floor: body.bottom >= TOWEL_RAIL_OVER_WC_MIN_M ? null : front });
    else out.push({ ...base, corners: front, bottom: 0, floor: front });
  }
  return out;
}

/** Kept clear past each end of a radiator. */
const RADIATOR_END_CLEAR_M = 0.05;

/**
 * The strips in front of the radiators as boxes per room, for the layout engine's obstacles — a
 * towel rail hung over a WC has none, and a lower one's strip says the height its bottom is at
 * (`KeepClear.bottom`): what stays lower than the rail stands under it.
 */
export function radiatorKeepouts(plan: FloorPlan): Record<string, KeepClear[]> {
  const out: Record<string, KeepClear[]> = {};
  for (const strip of radiatorStrips(plan)) {
    if (!strip.floor) continue;
    const xs = strip.floor.map((c) => c.x);
    const zs = strip.floor.map((c) => c.z);
    (out[strip.roomId] ??= []).push({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), ...(strip.point.towelRail ? { bottom: strip.bottom } : {}) });
  }
  return out;
}

/**
 * Every rule the flat breaks, room by room — the building's (radiators, the boiler, doors) and the
 * furniture's (the brief's layout rules and sizes); `electrical` adds the sockets'.
 */
export function ruleViolations(plan: FloorPlan, items: PlacedItem[], electrical: ElectricalPoint[] = []): RuleViolation[] {
  const out: RuleViolation[] = [];

  // Nothing standing in front of a radiator (a curtain may hang there; a rug lies under), nothing
  // standing up into a towel rail.
  for (const strip of radiatorStrips(plan)) {
    const blocker = items.find((item) => {
      if (item.roomId !== strip.roomId || item.slot === 'curtain') return false;
      if (getArchetype(item.kind)?.ghost) return false;
      if (item.elevationM >= strip.top || item.elevationM + item.size.height <= strip.bottom) return false;
      return quadsOverlap(footprintQuad(item), strip.corners, QUAD_TOUCH_M);
    });
    if (blocker) out.push({ code: 'radiator_blocked', roomId: strip.roomId, pointId: strip.point.id, itemId: blocker.id });
  }

  // A radiator's top at least 10 cm under its window's sill.
  for (const point of radiatorPoints(plan)) {
    const window = windowOver(plan, point);
    const height = point.radiator?.heightM;
    if (!window || !height) continue;
    const gap = window.sillM - ((point.elevationM ?? RADIATOR_FLOOR_GAP_M) + height);
    if (gap < RADIATOR_SILL_GAP_M - 0.005) out.push({ code: 'radiator_under_sill', roomId: radiatorWallSpot(plan, point)?.room.id ?? point.roomId ?? '', pointId: point.id, valueM: round2(gap), limitM: RADIATOR_SILL_GAP_M });
  }

  // The boiler: off an outside wall its flue has to be checked (a shaft or a coaxial flue) — the
  // hall's cupboard, the owner's first place for it, is rarely on one; and never by a shower or a bath.
  for (const point of plan.technical?.points ?? []) {
    if (point.kind !== 'boiler') continue;
    const room = plan.rooms.find((r) => r.id === point.roomId);
    if (!room) continue;
    // A shower is the floor it takes — its tray and glass (`floorTaken`), not the column at its back.
    const wet = items.some((i) => {
      if (i.roomId !== room.id || !BATH_OR_SHOWER.has(i.slot)) return false;
      const taken = floorTaken(i);
      return pointInPolygon(point.position, footprintQuad({ ...taken, size: { ...taken.size, width: taken.size.width + 2 * BOILER_WET_CLEAR_M, depth: taken.size.depth + 2 * BOILER_WET_CLEAR_M } }));
    });
    if (wet) out.push({ code: 'boiler_by_bath', roomId: room.id, pointId: point.id });
    const wall = nearestWall(wallEdges(room), point.position);
    if (!wall || wall.distance > 0.5) continue;
    if (!outsideEdges(plan, room).some((e) => e.index === wall.edge.index)) out.push({ code: 'boiler_not_exterior', roomId: room.id, pointId: point.id });
  }

  // Doors 80 cm or wider; 70 cm into a bathroom or a toilet. An interior door is two halves, one
  // per room — the other half is the door of another room at the same spot: it is measured once,
  // against the more lenient of its two rooms.
  const doors = plan.rooms.flatMap((room) => {
    const edges = wallEdges(room);
    return room.openings.flatMap((door) => {
      const edge = door.kind === 'door' ? edges.find((e) => e.index === door.wallIndex) : undefined;
      return edge ? [{ room, door, at: pointOnEdge(edge, door.t), edge }] : [];
    });
  });
  const seen = new Set<string>();
  for (const { room, door, at, edge } of doors) {
    if (seen.has(door.id)) continue;
    const twin = doors.find((d) => d.room.id !== room.id && !seen.has(d.door.id) && Math.hypot(d.at.x - at.x, d.at.z - at.z) < 0.6);
    seen.add(door.id);
    if (twin) seen.add(twin.door.id);
    // A half not twinned yet: the room behind it is the one just through the wall.
    const probe = { x: at.x - edge.inward.x * 0.3, z: at.z - edge.inward.z * 0.3 };
    const behind = twin?.room ?? plan.rooms.find((r) => r.id !== room.id && pointInPolygon(probe, r.polygon));
    const limit = Math.min(minDoorWidthM(room.type), behind ? minDoorWidthM(behind.type) : Infinity);
    if (door.widthM < limit - 0.005) out.push({ code: 'door_too_narrow', roomId: room.id, openingId: door.id, valueM: door.widthM, limitM: limit });
  }

  out.push(...doorSwings(plan, items), ...layoutRules(plan, items), ...splashZones(items, electrical));
  return out;
}

/**
 * Pieces that stand on the floor and are in the way: not what lies flat or dresses a window
 * (`LIES_FLAT`: a rug, a curtain, the door mat) nor a lamp hung up. Every one of those is a ghost
 * too, so the ghost test alone already passes over them.
 */
function solid(item: PlacedItem): boolean {
  return item.elevationM < 0.05 && !getArchetype(item.kind)?.ghost && !LIES_FLAT.has(item.slot);
}

/**
 * How many of a room's doors a piece stands in the swing of (`door_swing_blocked`, as `doorSwings`
 * checks it): what a layout is scored on before it is chosen (`lib/design/composition`).
 */
export function blockedDoorSwings(room: PlanRoom, items: readonly PlacedItem[]): number {
  return doorSwings({ rooms: [room] } as FloorPlan, items.filter((i) => i.roomId === room.id)).filter((v) => v.code === 'door_swing_blocked').length;
}

/**
 * The floor a door's leaf sweeps, in the room it opens into: a square as wide as the door, from
 * the wall out. Two doors whose squares overlap hit each other; a piece standing in one stops it.
 */
function doorSwings(plan: FloorPlan, items: readonly PlacedItem[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const room of plan.rooms) {
    const edges = roomEdges(room.polygon);
    const swings = room.openings.flatMap((door) => {
      // The half that swings `out` is the other room's leaf (`leafOnOtherSide`).
      if (door.kind !== 'door' || door.swing === 'out') return [];
      const edge = edges.find((e) => e.index === door.wallIndex);
      if (!edge) return [];
      // The leaf's square: the door's width across, from 2 cm in to the door's width in (`doorFloor`).
      return [{ door, quad: doorFloor(edge, door.t, door.widthM, 0.02, door.widthM).quad }];
    });
    for (let i = 0; i < swings.length; i++) {
      for (let j = i + 1; j < swings.length; j++) {
        if (quadsOverlap(swings[i].quad, swings[j].quad, QUAD_TOUCH_M)) out.push({ code: 'door_swing_clash', roomId: room.id, openingId: swings[i].door.id });
      }
      const blocker = items.find((item) => item.roomId === room.id && solid(item) && quadsOverlap(footprintQuad(item), swings[i].quad, QUAD_TOUCH_M));
      if (blocker) out.push({ code: 'door_swing_blocked', roomId: room.id, openingId: swings[i].door.id, itemId: blocker.id });
    }
  }
  return out;
}

/** The brief's layout rules and sizes, piece by piece. */
function layoutRules(plan: FloorPlan, items: PlacedItem[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  const entrance = entranceSightBands(plan.rooms);
  for (const room of plan.rooms) {
    const here = items.filter((i) => i.roomId === room.id);
    const doors = roomSightBands(room).map((b) => b.quad);
    const others = (item: PlacedItem) => here.filter((o) => o !== item && solid(o)).map(footprintQuad);
    // Free metres from a point along a direction: to the walls, or to the nearest piece in the way.
    const free = (from: Vec2, dir: Vec2, obstacles: Quad[]) => Math.min(rayToPolygon(from, dir, room.polygon) ?? Infinity, ...obstacles.map((q) => rayToPolygon(from, dir, q) ?? Infinity));

    for (const item of here) {
      const quad = footprintQuad(item);
      const forward = { x: Math.sin(item.rotation), z: Math.cos(item.rotation) };
      const right = { x: forward.z, z: -forward.x };
      const left = { x: -right.x, z: -right.z };

      if (item.slot === 'toilet') {
        // Opening the door, one sees the basin, the shower or the bath — not the WC.
        if (doors.some((band) => quadsOverlap(quad, band, QUAD_TOUCH_M))) out.push({ code: 'wc_faces_door', roomId: room.id, itemId: item.id });
        // 40 cm from its centre to whatever is either side.
        const side = Math.min(free(item.position, right, others(item)), free(item.position, left, others(item)));
        if (side < WC_SIDE_M - 0.01) out.push({ code: 'wc_side_tight', roomId: room.id, itemId: item.id, valueM: round2(side), limitM: WC_SIDE_M });
      }

      if (item.slot === 'kitchen_run' && entrance.some((band) => band.roomId === room.id && quadsOverlap(quad, band.quad, QUAD_TOUCH_M))) {
        out.push({ code: 'kitchen_faces_entrance', roomId: room.id, itemId: item.id });
      }

      // A double bed: 60–70 cm free each side, measured beside its foot half (its head has the nightstands).
      if (item.slot === 'bed' && item.size.width >= 1.2) {
        const foot = { x: item.position.x + forward.x * (item.size.depth / 4), z: item.position.z + forward.z * (item.size.depth / 4) };
        const blockers = here.filter((o) => o !== item && solid(o) && o.slot !== 'nightstand').map(footprintQuad);
        for (const dir of [right, left]) {
          const start = { x: foot.x + dir.x * (item.size.width / 2), z: foot.z + dir.z * (item.size.width / 2) };
          const gap = free(start, dir, blockers);
          if (gap < BED_SIDE_FREE_M - 0.01) {
            out.push({ code: 'bed_side_tight', roomId: room.id, itemId: item.id, valueM: round2(gap), limitM: BED_SIDE_FREE_M });
            break;
          }
        }
      }

      if (item.slot === 'sofa') {
        // The TV unit's back — or, a TV on the wall with no unit (the living room's fifth fallback), the TV's.
        const tv = here.find((o) => o.slot === 'tv_unit') ?? here.find((o) => o.slot === 'tv' && o.elevationM > 0.3);
        if (tv) {
          const tvForward = { x: Math.sin(tv.rotation), z: Math.cos(tv.rotation) };
          const screen = { x: tv.position.x - tvForward.x * (tv.size.depth / 2), z: tv.position.z - tvForward.z * (tv.size.depth / 2) };
          const distance = Math.hypot(screen.x - item.position.x, screen.z - item.position.z) - 0.05;
          if (distance < SOFA_TV_M.min - 0.05 || distance > SOFA_TV_M.max + 0.05) out.push({ code: 'sofa_tv_distance', roomId: room.id, itemId: item.id, valueM: round2(distance) });
        }
      }

      if (item.slot === 'kitchen_island') {
        for (const run of here.filter((o) => o.slot === 'kitchen_run')) {
          const gap = quadGap(quad, footprintQuad(run));
          if (gap < FACING_COUNTERS_M - 0.02) out.push({ code: 'counters_too_close', roomId: room.id, itemId: item.id, valueM: round2(gap), limitM: FACING_COUNTERS_M });
        }
      }

      // A shower is the floor it takes — its tray and glass (`areaM`) — not the column standing in it:
      // the check measured a 49 cm shower column and warned of a shower the engine itself laid out.
      const showerArea = item.areaM ?? item.size;
      if (item.slot === 'shower' && Math.min(showerArea.width, showerArea.depth) < SHOWER_MIN_M - 0.005) {
        out.push({ code: 'shower_too_small', roomId: room.id, itemId: item.id, valueM: round2(Math.min(showerArea.width, showerArea.depth)), limitM: SHOWER_MIN_M });
      }

      if (item.slot === 'sink' && WET_ROOM_TYPES.includes(room.type)) {
        const top = item.elevationM + item.size.height;
        if (Math.abs(top - BASIN_TOP_M) > BASIN_TOP_TOLERANCE_M) out.push({ code: 'basin_height', roomId: room.id, itemId: item.id, valueM: round2(top), limitM: BASIN_TOP_M });
      }
    }
  }
  return out;
}

/**
 * The floor each shower and bath of a room wets, as outlines: a shower's tray with its glass
 * (`showerArea` — the piece itself is only the column standing in it), a bath's own footprint.
 */
export function wetFootprints(items: readonly PlacedItem[], roomId: string): Array<{ item: PlacedItem; quad: Quad }> {
  return items
    .filter((i) => i.roomId === roomId && BATH_OR_SHOWER.has(i.slot))
    .map((item) => {
      const area = showerArea(item);
      return { item, quad: area ? footprintQuad({ position: area.centre, rotation: area.rotation, size: { width: area.width, depth: area.depth, height: item.size.height } }) : footprintQuad(item) };
    });
}

/** Whether a point is in a splash zone: within `SPLASH_ZONE_M` of the floor a shower or a bath wets. */
export function inSplashZone(point: Vec2, wet: ReadonlyArray<{ quad: Quad }>): boolean {
  return wet.some((w) => distanceToQuad(point, w.quad) < SPLASH_ZONE_M);
}

/** No socket within 60 cm of a shower or a bath — the splash zone. */
function splashZones(items: PlacedItem[], electrical: ElectricalPoint[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  const byRoom = new Map<string, Array<{ item: PlacedItem; quad: Quad }>>();
  for (const point of electrical) {
    if (!point.kind.startsWith('socket')) continue;
    if (!byRoom.has(point.roomId)) byRoom.set(point.roomId, wetFootprints(items, point.roomId));
    const near = byRoom.get(point.roomId)!.find((w) => inSplashZone(point.position, [w]));
    if (near) out.push({ code: 'socket_in_splash', roomId: point.roomId, pointId: point.id, itemId: near.item.id });
  }
  return out;
}

/** How far a point is from a convex outline: 0 inside it. */
function distanceToQuad(p: Vec2, quad: Vec2[]): number {
  const sides = quad.map((a, i) => {
    const b = quad[(i + 1) % quad.length];
    return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
  });
  if (sides.every((s) => s >= 0) || sides.every((s) => s <= 0)) return 0;
  return Math.min(...quad.map((a, i) => distanceToSegment(p, a, quad[(i + 1) % quad.length])));
}

/** The gap between two convex outlines that do not overlap: the nearest corner of one to a side of the other. */
function quadGap(a: Vec2[], b: Vec2[]): number {
  if (quadsOverlap(a, b, QUAD_TOUCH_M)) return 0;
  let best = Infinity;
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    for (const p of from) for (let i = 0; i < to.length; i++) best = Math.min(best, distanceToSegment(p, to[i], to[(i + 1) % to.length]));
  }
  return best;
}

function nearestWall(edges: PlanEdge[], point: Vec2): { edge: PlanEdge; distance: number } | null {
  let best: { edge: PlanEdge; distance: number } | null = null;
  for (const edge of edges) {
    const s = Math.max(0, Math.min(edge.length, (point.x - edge.a.x) * edge.dir.x + (point.z - edge.a.z) * edge.dir.z));
    const distance = Math.hypot(point.x - (edge.a.x + edge.dir.x * s), point.z - (edge.a.z + edge.dir.z * s));
    if (!best || distance < best.distance) best = { edge, distance };
  }
  return best;
}

/**
 * A warning about a piece in plain English, for the AI's check of the flat (`aiReview`'s
 * PROBLEMS); null for one that is not about a piece the check can move or swap. The person reads
 * the warnings in their own language (`components/design/ruleText.ts`).
 */
export function ruleProblem(v: RuleViolation): string | null {
  const cm = (m: number | undefined) => Math.round((m ?? 0) * 100);
  switch (v.code) {
    case 'radiator_blocked':
      return 'stands in front of a radiator (keep 30 cm clear in front of it)';
    case 'door_swing_blocked':
      return "is in a door's swing";
    case 'wc_faces_door':
      return 'is what the door opens onto (the rules: on opening the door one sees the basin, the shower or the bath, not the WC)';
    case 'kitchen_faces_entrance':
      return "is in sight straight from the flat's front door (the rules: not facing the entrance)";
    case 'bed_side_tight':
      return `leaves only ${cm(v.valueM)} cm beside it (the rules: 60–70 cm each side of a double bed)`;
    case 'sofa_tv_distance':
      return `is ${(v.valueM ?? 0).toFixed(1)} m from the TV (the rules: 2.5–3.5 m)`;
    case 'counters_too_close':
      return `is ${cm(v.valueM)} cm from the kitchen run (the rules: 120 cm between facing counters)`;
    case 'shower_too_small':
      return `is ${cm(v.valueM)} cm across (the rules: at least 80 × 80, better 90 × 90)`;
    case 'wc_side_tight':
      return `has ${cm(v.valueM)} cm from its centre to the side (the rules: 40 cm)`;
    case 'basin_height':
      return `has its top at ${cm(v.valueM)} cm (the rules: 85 cm)`;
    default:
      return null;
  }
}

