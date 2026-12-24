/** Rooms: added, resized, moved, taken away, divided and joined. */

import { DEFAULT_CEILING_M } from '@/lib/calculator/constants';
import { DEFAULT_WALL_THICKNESS_M, deriveOpenings, pointInPolygon, polygonBounds, refreshRoom } from '@/lib/design/plan/planGeometry';
import { isAutoRoomName, nextRoomName, withRoomNames } from '@/lib/design/plan/roomNames';
import { divideAlongPartialWall, joinRoom } from '@/lib/design/plan/separators';
import { defaultSplit, personsSplit } from '@/lib/design/plan/studio';
import { addWalls, moveRooms as moveRoomsIn, offsetWall as offsetWallIn, rebuildRooms, roomCluster, wallsBoundingRoom, wallsForRectangle, withBounds } from '@/lib/design/plan/walls';
import type { RoomType } from '@/lib/calculator/types';
import type { FloorPlan, PlanRoom, Vec2 } from '@/lib/design/types';
import { reconcile, withWalls } from './reconcile';
import type { RoomActions } from './actions';
import type { DesignContext } from './context';
import type { DesignState } from './state';

export const roomActions = ({ commit }: DesignContext): RoomActions => ({
  updateRoom: (roomId, patch) =>
    commit((s) => {
      if (!s.plan) return null;
      const room = s.plan.rooms.find((r) => r.id === roomId);
      const rooms = s.plan.rooms.map((r) => (r.id === roomId ? withStudioLine({ ...r, ...patch }) : r));
      // A room of another type now: the kind it left and the kind it joined are numbered
      // again. Only then — a name being typed must not be renumbered under the cursor.
      const retyped = !!room && patch.type !== undefined && patch.type !== room.type;
      return { plan: { ...s.plan, rooms: retyped ? withRoomNames(rooms) : rooms } };
    }),

  resizeRoom: (roomId, widthM, depthM) =>
    commit((s) => {
      if (!s.plan) return null;
      const room = s.plan.rooms.find((r) => r.id === roomId);
      if (!room) return null;
      const bounds = polygonBounds(room.polygon);

      // A plan built from walls resizes by moving the room's far walls, so the drawing
      // stays joined up; a plan without walls scales the outline as before.
      if (s.plan.walls && s.plan.walls.length > 0 && room.wallIds) {
        let walls = s.plan.walls;
        const dx = widthM - bounds.width;
        const dz = depthM - bounds.depth;
        const moveSide = (pick: (p: Vec2) => boolean, delta: number, axis: 'x' | 'z') => {
          const done = new Set<string>();
          room.polygon.forEach((p, i) => {
            const q = room.polygon[(i + 1) % room.polygon.length];
            if (!pick(p) || !pick(q)) return;
            const wallId = room.wallIds?.[i];
            if (!wallId || done.has(wallId)) return;
            done.add(wallId);
            const wall = walls.find((w) => w.id === wallId);
            if (!wall) return;
            // The wall's normal may point either way; move it along the axis asked for.
            const dir = { x: wall.b.x - wall.a.x, z: wall.b.z - wall.a.z };
            const normal = { x: -dir.z, z: dir.x };
            const sign = axis === 'x' ? Math.sign(normal.x) || 1 : Math.sign(normal.z) || 1;
            walls = offsetWallIn(walls, wallId, delta * sign);
          });
        };
        if (Math.abs(dx) > 0.001) moveSide((p) => Math.abs(p.x - bounds.maxX) < 1e-6, dx, 'x');
        if (Math.abs(dz) > 0.001) moveSide((p) => Math.abs(p.z - bounds.maxZ) < 1e-6, dz, 'z');
        // Its size is the person's now, not the reader's doubt.
        const rooms = s.plan.rooms.map((r) => (r.id === roomId ? { ...r, lowConfidence: undefined } : r));
        return withWalls({ ...s, plan: { ...s.plan, rooms } }, walls);
      }

      const scaleX = bounds.width > 0.01 ? widthM / bounds.width : 1;
      const scaleZ = bounds.depth > 0.01 ? depthM / bounds.depth : 1;
      const resized = refreshRoom({
        ...room,
        lowConfidence: undefined,
        polygon: room.polygon.map((p) => ({
          x: bounds.minX + (p.x - bounds.minX) * scaleX,
          z: bounds.minZ + (p.z - bounds.minZ) * scaleZ,
        })),
      });
      // Copies: `deriveOpenings` rewrites each room's openings in place, and the rooms as they
      // were are the undo history's.
      const rooms = s.plan.rooms.map((r) => (r.id === roomId ? resized : { ...r }));
      deriveOpenings(rooms, s.plan.wallThicknessM);
      return {
        plan: withBounds({ ...s.plan, rooms }),
        // The old layout was measured against the old outline.
        items: s.items.filter((i) => i.roomId !== roomId),
      };
    }),

  addRoom: (name) =>
    commit((s) => {
      const wallThicknessM = s.plan?.wallThicknessM ?? DEFAULT_WALL_THICKNESS_M;
      const existing = s.plan?.rooms ?? [];
      // Drop it just clear of everything else, so it never lands on top of a parsed room.
      const right = existing.length ? Math.max(...existing.flatMap((r) => r.polygon.map((p) => p.x))) + wallThicknessM + 0.4 : 0;
      const top = existing.length ? Math.min(...existing.flatMap((r) => r.polygon.map((p) => p.z))) : 0;
      const base: FloorPlan = s.plan ?? { rooms: [], metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', imageUrl: null, wallThicknessM, walls: [] };
      const walls = addWalls(base.walls ?? [], wallsForRectangle({ x: right, z: top, width: 4, depth: 3 }, wallThicknessM, 'user'));
      const plan = rebuildRooms(base, walls);
      const room = plan.rooms.find((r) => !existing.some((e) => e.id === r.id));
      const rooms = room ? plan.rooms.map((r) => (r.id === room.id ? { ...r, name, type: 'bedroom' as RoomType, origin: 'user' as const } : r)) : plan.rooms;
      return reconcile(s, { ...plan, rooms });
    }),

  addRectangleRoom: (rect, type, name) => {
    let created: string | null = null;
    commit((s) => {
      const wallThicknessM = s.plan?.wallThicknessM ?? DEFAULT_WALL_THICKNESS_M;
      const base: FloorPlan = s.plan ?? { rooms: [], metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', imageUrl: null, wallThicknessM, walls: [] };
      const before = new Set(base.rooms.map((r) => r.id));
      const walls = addWalls(base.walls ?? [], wallsForRectangle(rect, wallThicknessM, 'user'));
      const plan = rebuildRooms(base, walls);
      const centre = { x: rect.x + rect.width / 2, z: rect.z + rect.depth / 2 };
      const room = plan.rooms.find((r) => !before.has(r.id) && pointInPolygon(centre, r.polygon)) ?? plan.rooms.find((r) => !before.has(r.id));
      if (room) {
        created = room.id;
        const roomType = type ?? room.type;
        const roomName = name ?? (isAutoRoomName(room.name) ? nextRoomName(plan.rooms, roomType, room.id) : room.name);
        plan.rooms = plan.rooms.map((r) => (r.id === room.id ? { ...r, type: roomType, name: roomName, heightM: base.wallHeightM ?? base.rooms[0]?.heightM ?? DEFAULT_CEILING_M, origin: 'user' as const } : r));
      }
      return reconcile(s, plan);
    });
    return created;
  },

  moveRooms: (roomIds, delta) =>
    commit((s) => {
      if (!s.plan) return null;
      const plan = moveRoomsIn(s.plan, roomIds, delta);
      if (plan === s.plan) return null;
      // Rooms with a wall in common travel as one body, so what travels is the cluster —
      // the same one the walls were moved for — not just the rooms that were grabbed.
      const moving = new Set(roomCluster(s.plan, roomIds));
      // To the millimetre, like the walls: a room snapped onto its neighbour travels by
      // whatever closes the gap exactly, which is not always a whole centimetre, and a
      // sofa rounded differently from the wall it stands against ends up inside it.
      const shift = (p: Vec2): Vec2 => ({ x: Math.round((p.x + delta.x) * 1000) / 1000, z: Math.round((p.z + delta.z) * 1000) / 1000 });
      // Everything standing in a room travels with it: the furniture, the fittings on
      // its walls, the technical points, and whatever was painted on its floor.
      const withTechnical: FloorPlan = plan.technical
        ? { ...plan, technical: { ...plan.technical, points: plan.technical.points.map((p) => (p.roomId && moving.has(p.roomId) ? { ...p, position: shift(p.position) } : p)) } }
        : plan;
      const travelled: DesignState = {
        ...s,
        items: s.items.map((i) => (moving.has(i.roomId) ? { ...i, position: shift(i.position) } : i)),
        electrical: s.electrical.map((p) => (moving.has(p.roomId) ? { ...p, position: shift(p.position) } : p)),
        finishes: s.finishes.map((f) => (f.zone && moving.has(f.roomId) ? { ...f, zone: { ...f.zone, polygon: f.zone.polygon.map(shift) } } : f)),
      };
      return reconcile(travelled, withTechnical);
    }),

  removeRoom: (roomId) =>
    commit((s) => {
      if (!s.plan) return null;
      const room = s.plan.rooms.find((r) => r.id === roomId);
      if (!room) return null;
      // Take away the walls only this room used; a shared wall stays for its neighbour.
      // Asked of the geometry, like a move: `wallIds` names one wall per edge, and a side
      // a neighbour covers half of is two walls — the unnamed half used to be left
      // standing as a stub where the room had been.
      const walls = s.plan.walls ?? [];
      if (walls.length > 0 && room.wallIds) {
        const shared = new Set(s.plan.rooms.filter((r) => r.id !== roomId).flatMap((r) => [...wallsBoundingRoom(walls, r)]));
        const gone = new Set([...wallsBoundingRoom(walls, room)].filter((id) => !shared.has(id)));
        const kept = walls.filter((w) => !gone.has(w.id));
        const plan = rebuildRooms(s.plan, kept);
        // The room's area may now be a bounded face again (fully shared walls): drop it explicitly.
        plan.rooms = plan.rooms.filter((r) => r.id !== roomId);
        return reconcile(s, plan);
      }
      return reconcile(s, withBounds({ ...s.plan, rooms: s.plan.rooms.filter((r) => r.id !== roomId) }));
    }),

  splitRoom: (roomId, split) =>
    commit((s) => {
      if (!s.plan) return null;
      // The line dragged on the board is the person's: generation no longer places it (`personsSplit`).
      return { plan: { ...s.plan, rooms: s.plan.rooms.map((r) => (r.id === roomId ? { ...r, split: personsSplit(split) } : r)) } };
    }),
  setRoomWhole: (roomId, whole) =>
    commit((s) => {
      if (!s.plan) return null;
      const plan = whole ? joinRoom(s.plan, roomId) : divideAlongPartialWall(s.plan, roomId);
      return plan === s.plan ? null : reconcile(s, plan);
    }),
});

/**
 * A room that has just become a studio is divided the default way (kitchen a third, across
 * the longer side); a room that stopped being one lets go of its line.
 */
function withStudioLine(room: PlanRoom): PlanRoom {
  if (room.type === 'studio') return room.split ? room : { ...room, split: defaultSplit(room) };
  if (!room.split) return room;
  const { split: _split, ...rest } = room;
  return rest;
}
