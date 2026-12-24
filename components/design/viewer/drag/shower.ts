/** A selected shower resized by its arrows: its tray across the floor, its glass up. */

import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { placeShowerHandles } from '@/lib/design3d/showerHandles';
import { dragShowerHandle, resizedShower, type ShowerHandle } from '@/lib/design/layout/shower';
import { DRAG_THRESHOLD_PX, dragHit, dragNdc, dragRaycaster } from '../scratch';
import type { DragContext, PressContext, ShowerDragState } from './state';

export function pressShowerHandle(event: ThreeEvent<PointerEvent>, itemId: string, handle: ShowerHandle, ctx: PressContext): void {
  const { dragRef, openingDragRef, surfacePressRef, showerDragRef } = ctx.drags;
  const { camera } = ctx.view;
  const { plan, scene } = ctx;
  dragRef.current = null;
  openingDragRef.current = null;
  surfacePressRef.current = null;
  const item = scene.items.find((i) => i.id === itemId);
  const room = item ? plan.rooms.find((r) => r.id === item.roomId) : undefined;
  if (item && room) {
    // A side or the front is read on the floor's level through the arrow; the top on an
    // upright plane through it that faces the camera.
    const normal = handle === 'top' ? new THREE.Vector3(camera.position.x - event.point.x, 0, camera.position.z - event.point.z).normalize() : new THREE.Vector3(0, 1, 0);
    if (normal.lengthSq() < 0.5) normal.set(0, 0, 1);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, event.point);
    showerDragRef.current = { item, room, handle, plane, startX: event.clientX, startY: event.clientY, moved: false, change: null };
  }
}

export function moveShowerDrag(sd: ShowerDragState, event: PointerEvent, ctx: DragContext): void {
  const { canvas, camera, orbitRef, showerHandles, moveFrame } = ctx;
  if (!sd.moved) {
    if (Math.abs(event.clientX - sd.startX) + Math.abs(event.clientY - sd.startY) < DRAG_THRESHOLD_PX) return;
    sd.moved = true;
    const orbit = orbitRef.current;
    if (orbit) orbit.enabled = false;
    canvas.style.cursor = sd.handle === 'top' ? 'ns-resize' : 'ew-resize';
  }
  const rect = canvas.getBoundingClientRect();
  dragNdc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  dragRaycaster.setFromCamera(dragNdc, camera);
  const hit = dragRaycaster.ray.intersectPlane(sd.plane, dragHit);
  if (!hit) return;
  const change = dragShowerHandle(sd.item, sd.room, sd.handle, { x: hit.x, z: hit.z }, hit.y);
  const next = change ? resizedShower(sd.item, sd.room, change) : null;
  if (!change || !next) return;
  sd.change = change;
  // The arrows and the frame follow live; the tray and the glass are rebuilt on release.
  placeShowerHandles(showerHandles, { ...sd.item, ...next }, sd.room);
  moveFrame();
}

export function releaseShowerDrag(sd: ShowerDragState, ctx: DragContext): void {
  const { canvas, orbitRef, callbacks, showerHandles, invalidate } = ctx;
  const orbit = orbitRef.current;
  if (orbit) orbit.enabled = true;
  canvas.style.cursor = 'default';
  // Back on the shower as it stands; the store's new size (if it takes it) moves them again.
  placeShowerHandles(showerHandles, sd.item, sd.room);
  invalidate();
  if (sd.moved && sd.change) callbacks.current.onResizeShower?.(sd.item.id, sd.change);
}
