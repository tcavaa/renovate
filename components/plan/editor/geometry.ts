/** The plan editor's small pure geometry: screen to sheet, the carried piece's pose, rectangles. */

import { round2 } from '@/lib/round';
import { polygonsOverlap } from '@/lib/design/plan/drawing';
import { roomAtPoint, snapPlacement } from '@/lib/design/layout/manipulate';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import { toWorld, type Transform } from '../draw';

/** Client coordinates → metres on the sheet. */
export function clientToWorld(canvas: HTMLCanvasElement, transform: Transform, clientX: number, clientY: number): Vec2 {
  const rect = canvas.getBoundingClientRect();
  return toWorld(transform, clientX - rect.left, clientY - rect.top);
}

/** Where the carried piece would stand with the pointer at a point, and whether it fits there. */
export interface CarryPose {
  position: Vec2;
  rotation: number;
  roomId: string;
  valid: boolean;
}

/**
 * The carried piece under the pointer: in the room the point is in (its own room when the
 * point is outside every room), snapped like a drag and tested against the walls and the
 * other pieces. The same rule the 3D view carries by.
 */
export function carryPoseAt(rooms: PlanRoom[], items: PlacedItem[], item: PlacedItem, at: Vec2): CarryPose | null {
  const room = roomAtPoint(rooms, at) ?? rooms.find((r) => r.id === item.roomId) ?? null;
  if (!room) return null;
  const result = snapPlacement(room, item, { position: at, rotation: item.rotation }, items, rooms);
  return { position: result.position, rotation: result.rotation, roomId: room.id, valid: result.valid };
}

/** Would the rooms being dragged land on a room that is staying where it is? */
export function roomsWouldOverlap(rooms: PlanRoom[], movingIds: string[], delta: Vec2): boolean {
  const moving = new Set(movingIds);
  const staying = rooms.filter((r) => !moving.has(r.id));
  if (staying.length === 0) return false;
  return rooms
    .filter((r) => moving.has(r.id))
    .some((room) => {
      const moved = room.polygon.map((p) => ({ x: p.x + delta.x, z: p.z + delta.z }));
      return staying.some((other) => polygonsOverlap(moved, other.polygon));
    });
}

export function normaliseRect(a: Vec2, b: Vec2): { x: number; z: number; width: number; depth: number } {
  const x = Math.min(a.x, b.x);
  const z = Math.min(a.z, b.z);
  return { x: round2(x), z: round2(z), width: round2(Math.abs(b.x - a.x)), depth: round2(Math.abs(b.z - a.z)) };
}

export function roundCm(p: Vec2): Vec2 {
  return { x: round2(p.x), z: round2(p.z) };
}
