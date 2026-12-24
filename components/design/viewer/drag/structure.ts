/** Walls, columns and beams in build mode: picked, and a wall dragged sideways when unlocked. */

import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { SceneUserData } from '@/lib/design3d/buildScene';
import { wallHeightFor, wallLength, wallNormal } from '@/lib/design/plan/walls';
import type { DragContext, PressContext, WallDragState } from './state';

export function pressStructure(event: ThreeEvent<PointerEvent>, data: SceneUserData, ctx: PressContext): void {
  const { dragRef, surfacePressRef, openingDragRef, pointDragRef, wallDragRef } = ctx.drags;
  const { structureLocked } = ctx.modes;
  const { threeScene } = ctx.view;
  const { floorPoint } = ctx.targets;
  const { plan, callbacks } = ctx;
  dragRef.current = null;
  surfacePressRef.current = null;
  openingDragRef.current = null;
  if (data.pickKind === 'beam' && data.beamId) {
    callbacks.current.onSelectElement?.({ kind: 'beam', id: data.beamId });
    return;
  }
  if (data.pickKind === 'column' && data.columnId) {
    callbacks.current.onSelectElement?.({ kind: 'column', id: data.columnId });
    const column = plan.columns?.find((c) => c.id === data.columnId);
    const object = event.object;
    if (!structureLocked && column && !column.locked) {
      pointDragRef.current = { what: 'column', id: column.id, object, origin: object.position.clone(), originYaw: object.rotation.y, start: floorPoint(event.clientX, event.clientY, 0) ?? column.position, position: column.position, moved: false, absolute: false };
    }
    return;
  }
  const wallId = data.wallId;
  if (!wallId) return;
  callbacks.current.onSelectElement?.({ kind: 'wall', id: wallId });
  const wall = plan.walls?.find((w) => w.id === wallId);
  if (!structureLocked && wall && !wall.locked) {
    const start = floorPoint(event.clientX, event.clientY, 0);
    if (!start) return;
    // A translucent slab the wall's size, shown where the wall would land.
    const length = wallLength(wall);
    const height = wallHeightFor(plan, wall);
    const ghost = new THREE.Mesh(new THREE.BoxGeometry(length, height, wall.thicknessM), new THREE.MeshBasicMaterial({ color: 0x6c47ff, transparent: true, opacity: 0.35, depthWrite: false }));
    ghost.position.set((wall.a.x + wall.b.x) / 2, height / 2, (wall.a.z + wall.b.z) / 2);
    ghost.rotation.y = -Math.atan2(wall.b.z - wall.a.z, wall.b.x - wall.a.x);
    ghost.visible = false;
    ghost.renderOrder = 6;
    threeScene.add(ghost);
    wallDragRef.current = { wallId, normal: wallNormal(wall), start, distance: 0, moved: false, ghost };
  }
}

export function moveWallDrag(wd: WallDragState, event: PointerEvent, ctx: DragContext): void {
  const { canvas, orbitRef, plan, floorPoint, moveFrame } = ctx;
  const ground = floorPoint(event.clientX, event.clientY, 0);
  if (!ground) return;
  const raw = (ground.x - wd.start.x) * wd.normal.x + (ground.z - wd.start.z) * wd.normal.z;
  wd.distance = Math.round(raw * 100) / 100;
  if (!wd.moved && Math.abs(raw) < 0.03) return;
  if (!wd.moved) {
    wd.moved = true;
    const orbit = orbitRef.current;
    if (orbit) orbit.enabled = false;
    canvas.style.cursor = 'move';
  }
  const wall = plan.walls?.find((w) => w.id === wd.wallId);
  if (!wall) return;
  wd.ghost.visible = true;
  wd.ghost.position.x = (wall.a.x + wall.b.x) / 2 + wd.normal.x * wd.distance;
  wd.ghost.position.z = (wall.a.z + wall.b.z) / 2 + wd.normal.z * wd.distance;
  moveFrame();
}

export function releaseWallDrag(wd: WallDragState, ctx: DragContext): void {
  const { canvas, orbitRef, threeScene, invalidate } = ctx;
  const { onOffsetWall } = ctx.callbacks.current;
  threeScene.remove(wd.ghost);
  wd.ghost.geometry.dispose();
  (wd.ghost.material as THREE.Material).dispose();
  invalidate();
  const orbit = orbitRef.current;
  if (orbit) orbit.enabled = true;
  canvas.style.cursor = 'default';
  if (wd.moved && Math.abs(wd.distance) >= 0.01) onOffsetWall?.(wd.wallId, wd.distance);
}
