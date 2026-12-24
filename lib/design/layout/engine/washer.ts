/**
 * Where the flat's washing machine goes when no bathroom has room for it: which rooms, by which water, and
 * the way left past it.
 */

import type { RoomType } from '@/lib/calculator/types';
import { getArchetype, ROOM_PROGRAMS } from '@/lib/design/products/catalog';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import { anchorsFor, type TechnicalAnchor } from '@/lib/design/technical/technical';
import { WASHER_COLUMN_DEPTH_M } from '@/lib/design/decor/joinery';
import { rayToPolygon } from '@/lib/design/rules/rules';
import type { LayoutOptions } from './types';

/**
 * Where a washing machine that no bathroom took finds its water: the technical points it wants in the
 * room, else the kitchen's run — laid by its water — at its ends and its middle. By its own rule alone it
 * stood on the wall it had most room on, in a studio by the dining table and the sofa.
 */
export function washerWater(room: PlanRoom, placed: readonly PlacedItem[], options: LayoutOptions): TechnicalAnchor[] {
  const points = anchorsFor('washer', options.anchors?.[room.id]);
  if (points.length > 0) return points;
  return placed
    .filter((p) => p.roomId === room.id && p.slot === 'kitchen_run')
    .flatMap((run) => [-0.5, 0, 0.5].map((at) => ({ kind: 'water_supply' as const, point: { x: run.position.x + Math.cos(run.rotation) * run.size.width * at, z: run.position.z - Math.sin(run.rotation) * run.size.width * at } })));
}

/** What a hall keeps to walk through past the washing machine's column: a doorway's width. */
export const HALL_WASHER_PASSAGE_M = 0.7;

/** The way left before a washing machine once its column is built round it (`WASHER_COLUMN_DEPTH_M` from the wall behind it). */
export function passageBefore(machine: PlacedItem, room: PlanRoom): number {
  const forward = { x: Math.sin(machine.rotation), z: Math.cos(machine.rotation) };
  const across = rayToPolygon(machine.position, forward, room.polygon);
  const behind = rayToPolygon(machine.position, { x: -forward.x, z: -forward.z }, room.polygon);
  return across == null || behind == null ? Infinity : across + behind - WASHER_COLUMN_DEPTH_M;
}

/** Where the washing machine goes when no bathroom has room for it, in this order (Nini, decision 3.6). */
export const WASHER_FALLBACK_ROOMS: RoomType[] = ['hallway', 'kitchen', 'balcony'];

/**
 * The rooms a piece added to the whole flat is tried in, in turn: the ones whose program has its kind
 * of piece (a bathroom for a washing machine, then where the engine stands one no bathroom took), then
 * the rest; the largest first of each. By size alone a machine went to the living room.
 */
export function roomsForPiece(kind: string, rooms: readonly PlanRoom[]): PlanRoom[] {
  const slot = getArchetype(kind)?.slot;
  const rank = (room: PlanRoom): number => {
    if ((ROOM_PROGRAMS[room.type] ?? []).some((e) => getArchetype(e.kind)?.slot === slot)) return 0;
    const fallback = slot === 'washer' ? WASHER_FALLBACK_ROOMS.indexOf(room.type) : -1;
    return fallback >= 0 ? 1 + fallback : 1 + WASHER_FALLBACK_ROOMS.length;
  };
  return [...rooms].sort((a, b) => rank(a) - rank(b) || b.areaM2 - a.areaM2);
}
