/** A wall decor piece: resized by its arrows, or moved by its body along its wall, up it and onto another. */

import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { decorDepth, placeDecorHandles } from '@/lib/design3d/decorHandles';
import { decorExtent, dragDecorHandle, isMovable, moveDecor, standsOnFloor, type DecorHandle } from '@/lib/design/decor/resize';
import { freeExtent } from '@/lib/design/decor/housing';
import { roomAtPoint } from '@/lib/design/layout/manipulate';
import { roomEdges, wallEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import { underCeiling } from '@/lib/design/rules/rules';
import type { DecorPiece, PlanRoom } from '@/lib/design/types';
import { DRAG_THRESHOLD_PX, dragFloorPlane, dragHit, dragNdc, dragRaycaster, dragWallNormal, dragWallPlane, dragWallPoint } from '../scratch';
import type { DecorDragState, DragContext, PressContext } from './state';

/**
 * The arrows a decor piece has no use for: joinery and boxes stand on the floor (no bottom arrow),
 * and a kitchen's corner leg is its worktop's height and fixed at its corner end — only its free
 * end moves.
 */
export function hiddenHandles(piece: Pick<DecorPiece, 'family' | 'params'>): DecorHandle[] {
  if (piece.params.corner) return ['bottom', 'top', piece.params.corner === 'right' ? 'left' : 'right'];
  return standsOnFloor(piece) ? ['bottom'] : [];
}

export function pressDecorHandle(event: ThreeEvent<PointerEvent>, decorId: string, handle: DecorHandle, ctx: PressContext): void {
  const { dragRef, openingDragRef, surfacePressRef, decorDragRef } = ctx.drags;
  const { decorGroup } = ctx.groups;
  const { plan, scene } = ctx;
  dragRef.current = null;
  openingDragRef.current = null;
  surfacePressRef.current = null;
  const piece = scene.decor?.find((d) => d.id === decorId);
  const raw = piece ? plan.rooms.find((r) => r.id === piece.roomId) : undefined;
  const room = raw ? underCeiling(raw, plan) : undefined;
  const edge = piece && room ? roomEdges(room.polygon).find((e) => e.index === piece.wallIndex) : undefined;
  if (piece && room && edge) {
    const depth = decorDepth(decorGroup.getObjectByName(`decor-${piece.id}`), edge);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(edge.inward.x, 0, edge.inward.z), new THREE.Vector3(edge.a.x + edge.inward.x * depth, 0, edge.a.z + edge.inward.z * depth));
    decorDragRef.current = { piece, room, edge, handle, depth, plane, startX: event.clientX, startY: event.clientY, moved: false, extent: null };
  }
}

export function pressDecor(event: ThreeEvent<PointerEvent>, decorId: string, ctx: PressContext): void {
  const { dragRef, surfacePressRef, openingDragRef, decorDragRef } = ctx.drags;
  const { decorGroup } = ctx.groups;
  const { walking } = ctx.modes;
  const { plan, scene, callbacks } = ctx;
  dragRef.current = null;
  surfacePressRef.current = null;
  openingDragRef.current = null;
  callbacks.current.onSelectElement?.({ kind: 'decor', id: decorId });
  // And held, it is moved: along its wall, up it, onto another wall of its room.
  const piece = scene.decor?.find((d) => d.id === decorId);
  const raw = piece ? plan.rooms.find((r) => r.id === piece.roomId) : undefined;
  const room = raw ? underCeiling(raw, plan) : undefined;
  const edge = piece && room ? roomEdges(room.polygon).find((e) => e.index === piece.wallIndex) : undefined;
  const stands = piece && room ? decorExtent(piece, room) : null;
  const built = piece ? decorGroup.getObjectByName(`decor-${piece.id}`) : undefined;
  if (piece && room && edge && stands && built && isMovable(piece) && !walking) {
    const depth = decorDepth(built, edge);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(edge.inward.x, 0, edge.inward.z), new THREE.Vector3(edge.a.x + edge.inward.x * depth, 0, edge.a.z + edge.inward.z * depth));
    // Where on the piece the press took hold, so it does not jump to the pointer.
    const held = standsOnFloor(piece) ? (event.ray.intersectPlane(dragFloorPlane, dragHit) ?? event.point) : event.point;
    const along = (held.x - edge.a.x) * edge.dir.x + (held.z - edge.a.z) * edge.dir.z;
    decorDragRef.current = { piece, room, edge, handle: 'move', depth, plane, startX: event.clientX, startY: event.clientY, moved: false, extent: null, place: null, grab: { along: along - stands.span.from, up: event.point.y - stands.height.from }, object: built };
  }
}

export function moveDecorDrag(dd: DecorDragState, event: PointerEvent, ctx: DragContext): void {
  const { canvas, camera, orbitRef, plan, items, decor, decorHandles, moveFrame } = ctx;
  if (!dd.moved) {
    if (Math.abs(event.clientX - dd.startX) + Math.abs(event.clientY - dd.startY) < DRAG_THRESHOLD_PX) return;
    dd.moved = true;
    const orbit = orbitRef.current;
    if (orbit) orbit.enabled = false;
    canvas.style.cursor = dd.handle === 'move' ? 'move' : dd.handle === 'top' || dd.handle === 'bottom' ? 'ns-resize' : 'ew-resize';
  }
  // The pointer on the plane of the piece's face: metres along its wall, and up it.
  const rect = canvas.getBoundingClientRect();
  dragNdc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  dragRaycaster.setFromCamera(dragNdc, camera);
  if (dd.handle === 'move') {
    // The wall under the pointer: the piece's own while the pointer is on it, else the wall
    // of its room the pointer looks at from inside — the piece hops onto it.
    const ray = dragRaycaster.ray;
    const onWall = (edge: PlanEdge) => {
      const hit = ray.intersectPlane(dragWallPlane.setFromNormalAndCoplanarPoint(dragWallNormal.set(edge.inward.x, 0, edge.inward.z), dragWallPoint.set(edge.a.x + edge.inward.x * dd.depth, 0, edge.a.z + edge.inward.z * dd.depth)), dragHit);
      return hit ? { edge, along: (hit.x - edge.a.x) * edge.dir.x + (hit.z - edge.a.z) * edge.dir.z, up: hit.y, distance: hit.distanceTo(ray.origin) } : null;
    };
    const own = onWall(dd.edge);
    const floorPiece = standsOnFloor(dd.piece);
    const grab = dd.grab ?? { along: 0, up: 0 };
    const stood = decorExtent(dd.piece, dd.room);
    // Flat decor slides on its own wall while the pointer is on that wall. Off it — and for
    // joinery and boxes always — the piece moves as furniture does: the pointer's spot on
    // the floor picks the room it is over, any room of the flat, and the nearest wall of it.
    let target: { edge: PlanEdge; along: number; up: number; room: PlanRoom } | null =
      !floorPiece && own && own.along > -0.15 && own.along < dd.edge.length + 0.15 && own.up > 0.02 && own.up < dd.room.heightM + 0.3 ? { edge: own.edge, along: own.along, up: own.up, room: dd.room } : null;
    if (!target) {
      const ground = ray.intersectPlane(dragFloorPlane, dragHit);
      const spot = ground ? { x: ground.x, z: ground.z } : null;
      const over = spot ? (roomAtPoint(plan.rooms, spot) ?? plan.rooms.find((r) => r.id === dd.room.id) ?? null) : null;
      if (spot && over) {
        const room = over.id === dd.room.id ? dd.room : underCeiling(over, plan);
        let nearest = Infinity;
        for (const edge of wallEdges(room)) {
          const along = (spot.x - edge.a.x) * edge.dir.x + (spot.z - edge.a.z) * edge.dir.z;
          const off = (spot.x - edge.a.x) * edge.inward.x + (spot.z - edge.a.z) * edge.inward.z;
          const past = Math.max(0, -along, along - edge.length);
          // Its own wall holds on a little, so a slide along it does not flicker onto the next at a corner.
          const distance = Math.hypot(Math.abs(off), past) - (room.id === dd.room.id && edge.index === dd.edge.index ? 0.25 : 0);
          if (distance < nearest) {
            nearest = distance;
            // Onto another wall it keeps the height it hangs at.
            target = { edge, along, up: (stood?.height.from ?? 0) + grab.up, room };
          }
        }
      }
    }
    if (!target && own) target = { edge: own.edge, along: own.along, up: own.up, room: dd.room };
    const sameWall = !!target && target.room.id === dd.room.id && target.edge.index === dd.edge.index;
    // On another wall the piece comes under the pointer by its middle.
    const held = target && !sameWall ? Math.abs(dd.piece.span.to - dd.piece.span.from) / 2 : grab.along;
    const wanted = target ? moveDecor(dd.piece, target.room, target.edge.index, target.along - held, target.up - grab.up) : null;
    // Joinery goes only where it fits: the frame stays at the last place it did.
    const free = wanted && target ? freeExtent(dd.piece, wanted, wanted.wallIndex, target.room, items, decor ?? [], true) : null;
    if (!free || !wanted || !target) return;
    dd.place = { roomId: target.room.id, wallIndex: wanted.wallIndex, ...free };
    placeDecorHandles(decorHandles, dd.piece, target.edge, free, dd.depth, hiddenHandles(dd.piece));
    // The built piece slides with it: its content is in its wall's frame, from the wall's start.
    const stands = decorExtent(dd.piece, dd.room);
    if (dd.object && stands) {
      const shift = free.span.from - stands.span.from;
      dd.object.position.set(target.edge.a.x + target.edge.dir.x * shift, free.height.from - stands.height.from, target.edge.a.z + target.edge.dir.z * shift);
      dd.object.rotation.y = Math.atan2(target.edge.inward.x, target.edge.inward.z);
    }
    moveFrame();
    return;
  }
  const hit = dragRaycaster.ray.intersectPlane(dd.plane, dragHit);
  if (!hit) return;
  const along = (hit.x - dd.edge.a.x) * dd.edge.dir.x + (hit.z - dd.edge.a.z) * dd.edge.dir.z;
  const dragged = dragDecorHandle(dd.piece, dd.room, dd.handle, along, hit.y);
  // Joinery grows as far as the wall is clear beside it.
  const extent = dragged ? freeExtent(dd.piece, dragged, dd.edge.index, dd.room, items, decor ?? [], false) : null;
  if (!extent) return;
  dd.extent = extent;
  // The arrows and the frame follow live; the piece is rebuilt at its new size on release.
  placeDecorHandles(decorHandles, dd.piece, dd.edge, extent, dd.depth, hiddenHandles(dd.piece));
  moveFrame();
}

export function releaseDecorDrag(dd: DecorDragState, ctx: DragContext): void {
  const { canvas, orbitRef, callbacks, decorHandles, invalidate } = ctx;
  const orbit = orbitRef.current;
  if (orbit) orbit.enabled = true;
  canvas.style.cursor = 'default';
  // Back where the piece stands; the store's new size or place (if it takes it) moves them again.
  const stands = decorExtent(dd.piece, dd.room);
  if (stands) placeDecorHandles(decorHandles, dd.piece, dd.edge, stands, dd.depth, hiddenHandles(dd.piece));
  if (dd.object) {
    dd.object.position.set(dd.edge.a.x, 0, dd.edge.a.z);
    dd.object.rotation.y = Math.atan2(dd.edge.inward.x, dd.edge.inward.z);
  }
  invalidate();
  if (dd.moved && dd.handle === 'move' && dd.place) callbacks.current.onMoveDecor?.(dd.piece.id, dd.place);
  else if (dd.moved && dd.extent) callbacks.current.onResizeDecor?.(dd.piece.id, dd.extent);
}
