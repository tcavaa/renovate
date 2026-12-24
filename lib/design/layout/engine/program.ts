/**
 * What a room is laid out with: the piece each entry of its program gives this room, the decor it may go
 * without, and a balcony's own program.
 */

import { ARCHETYPES, getArchetype, resolveVariant, type Archetype, type ProgramEntry } from '@/lib/design/products/catalog';
import { polygonBounds } from '@/lib/design/plan/planGeometry';
import type { PlanRoom, SlotKind } from '@/lib/design/types';
import {
  BALCONY_TWO_SEATS_M, BASIN_COMPACT_M, BATH_WITH_SHOWER_M2, COMPACT_TABLE_SIDES_M, SHOWER_FIRST_STYLES,
  WC_COMPACT_DEPTH_M, windowDressing,
} from '@/lib/design/rules/rules';
import type { LayoutOptions, LayoutRelax, WetFallback } from './types';
import { ownWindows } from './openings';

/** Decor a generated room may go without, and how likely each is to be laid out when it fits. */
export const OPTIONAL_DECOR: Record<string, number> = {
  artwork: 0.8,
  plant: 0.7,
  // More floor lamps (the owner's notes): a room that has room for one nearly always gets it.
  floor_lamp: 0.95,
  armchair: 0.75,
  bookshelf: 0.75,
  dresser: 0.8,
  rug: 0.85,
  rug_bed: 0.8,
  // Every window is dressed (the rulebook, G-20): curtains and blinds are never left out.
  stool: 0.6,
};

/** The slots of the decor a room may go without (`OPTIONAL_DECOR`): a living room's fallback may give them up for its TV's wall. */
export const DECOR_SLOTS: ReadonlySet<string> = new Set(Object.keys(OPTIONAL_DECOR).map((kind) => ARCHETYPES[kind]?.slot).filter((slot): slot is SlotKind => !!slot));

/** The fixtures of a bathroom or a toilet that each want free floor in front (`BATH_PASSAGE_M`). */
export const WET_FIXTURES = new Set(['toilet', 'sink', 'shower', 'bathtub', 'washer']);

/**
 * What the layout furnishes a balcony with (Nini, 23 Nov 2026, decision 3.6): a room to sit out in,
 * whatever its size — a compact table against a wall away from the door (`roomPiece`,
 * `placeCompactTable`), two chairs at it where the balcony is deep enough and one where it is narrow
 * (`balconySeats`), and planters in its corners, off its windows and its door (`cornerCoversOpening`);
 * the furniture first. The shelf's balcony (`ROOM_PROGRAMS.balcony`) is what the studio's rooms were
 * made from, and stays as it was.
 */
export const BALCONY_PROGRAM: ProgramEntry[] = [
  { kind: 'dining_table', count: 1, minAreaM2: 0 },
  { kind: 'dining_chair', count: 'fill', minAreaM2: 0 },
  { kind: 'plant', count: 2, minAreaM2: 0 },
];

/** How many sit at a balcony's table (decision 3.6): two where the balcony is `BALCONY_TWO_SEATS_M` deep or more, one where it is narrower. */
export function balconySeats(room: PlanRoom): number {
  const bounds = polygonBounds(room.polygon);
  return Math.min(bounds.width, bounds.depth) >= BALCONY_TWO_SEATS_M - 1e-6 ? 2 : 1;
}

/**
 * A program's piece as this room lays it: on a balcony the dining table is a compact one against a
 * wall away from the door (`COMPACT_TABLE_SIDES_M`, `placeCompactTable`); in a kitchen trying the
 * two-seat table (`smallTable`), and in a studio's kitchen half, the table and its chairs are laid in a
 * kitchen of any size. Anything else as it is.
 */
export function roomPiece(entry: ProgramEntry, room: PlanRoom, options: Pick<LayoutOptions, 'styleId' | 'skipDecor'>, relax: LayoutRelax): { kind: string; archetype: Archetype } | null {
  const dining = entry.kind === 'dining_table' || entry.kind === 'dining_chair';
  // A studio's kitchen half seats the studio at any size (decision 3.4): its table stands where one
  // fits; its living half lays the table only where the kitchen half had no floor for one.
  if (dining && room.studioPart != null && room.type === 'living_room' && !relax.studioTable) return null;
  const ungated = dining && ((room.type === 'kitchen' && (relax.smallTable || room.studioPart != null)) || (room.type === 'living_room' && relax.studioTable));
  const piece = programPiece(ungated ? { ...entry, minAreaM2: 0 } : entry, room, options);
  if (!piece || room.type !== 'balcony' || piece.archetype.slot !== 'dining_table') return piece;
  const side = COMPACT_TABLE_SIDES_M[0];
  return { ...piece, archetype: { ...piece.archetype, size: { width: side, depth: side, height: piece.archetype.size.height }, placement: { type: 'wall', prefer: 'opposite-door', clearanceM: 0.6 } } };
}

/**
 * The piece a program entry lays in this room (a studio's half is a room of its own, `partRoom`), or
 * null where the room gets none of it: too small, a bath where the style showers, no window for a
 * curtain. What the AI designer is asked about is gated here too (`programKinds`).
 */
export function programPiece(entry: ProgramEntry, room: PlanRoom, options: Pick<LayoutOptions, 'styleId' | 'skipDecor'> = {}): { kind: string; archetype: Archetype } | null {
  // A studio's sofa is a three-seat, else a two-seat — never a corner sofa (Nini, decision 3.4).
  const own = room.studioPart != null && entry.cornerWhereFits ? { ...entry, cornerWhereFits: false } : entry;
  const kind = windowDressing(resolveVariant(own, room.areaM2, room.polygon), room.type, options.styleId);
  const archetype = getArchetype(kind);
  if (!archetype) return null;

  if (options.skipDecor && archetype.ghost && archetype.slot !== 'rug') return null;

  const gate = entry.minAreaM2 ?? archetype.minRoomAreaM2 ?? 0;
  if (room.areaM2 < gate) return null;
  // A Scandinavian or Industrial bathroom is a shower first: a bath only where both fit.
  if (archetype.slot === 'bathtub' && options.styleId && SHOWER_FIRST_STYLES.includes(options.styleId) && room.areaM2 < BATH_WITH_SHOWER_M2) return null;
  // A curtain or a blind needs a window: a room without one draws nothing for it.
  if (archetype.placement.type === 'window' && ownWindows(room).length === 0) return null;
  return { kind, archetype };
}

/** A small bathroom's fourth fallback (`WetFallback.compact`): the WC 48 cm deep, the basin 45 × 35 cm (`compactWc`: the WC alone); anything else as it is. */
export function compacted(piece: { kind: string; archetype: Archetype } | null, relax: WetFallback): { kind: string; archetype: Archetype } | null {
  if (!piece || !(relax.compact || relax.compactWc)) return piece;
  const { archetype } = piece;
  if (archetype.slot === 'toilet') return { ...piece, archetype: { ...archetype, size: { ...archetype.size, depth: WC_COMPACT_DEPTH_M } } };
  if (archetype.slot === 'sink' && relax.compact) return { ...piece, archetype: { ...archetype, size: { ...archetype.size, ...BASIN_COMPACT_M } } };
  return piece;
}
