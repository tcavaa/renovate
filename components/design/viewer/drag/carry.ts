'use client';

/** An item riding on the pointer until it is clicked down where it fits. */

import { useEffect } from 'react';
import type * as THREE from 'three';
import { hide } from '@/lib/design3d/live';
import { applyOutline } from '@/lib/design3d/outline';
import { hangOnWall, isWallHung, roomAtPoint, snapPlacement } from '@/lib/design/layout/manipulate';
import { withJoinery } from '@/lib/design/decor/housing';
import type { DesignScene, FloorPlan } from '@/lib/design/types';
import type { SceneView } from '../types';
import type { Outlines } from '../useOutlines';
import type { SceneGroups } from '../useSceneGroups';
import type { CarryState, DragContext, DragRefs } from './state';

interface CarryInput {
  view: Pick<SceneView, 'gl' | 'orbitRef' | 'invalidate'>;
  groups: Pick<SceneGroups, 'itemsById' | 'joinery'>;
  drags: Pick<DragRefs, 'carryRef'>;
  outlines: Outlines;
  plan: FloorPlan;
  scene: DesignScene;
  carryingItemId: string | null;
}

/**
 * Carrying: an item just added rides on the pointer. The camera stays put (orbit off), the
 * outline says whether the spot under the pointer fits, and a click sets it down only when
 * it does. Starts by showing where the item is now, so a click without moving still lands.
 */
export function useCarry({ view, groups, drags, outlines, plan, scene, carryingItemId }: CarryInput): void {
  const { gl, orbitRef, invalidate } = view;
  const { itemsById, joinery } = groups;
  const { carryRef } = drags;
  useEffect(() => {
    if (!carryingItemId) {
      carryRef.current = null;
      return;
    }
    const item = itemsById.get(carryingItemId);
    const room = plan.rooms.find((r) => r.id === item?.roomId);
    if (!item || !room) {
      carryRef.current = null;
      return;
    }
    const initial = snapPlacement(room, item, { position: item.position, rotation: item.rotation }, withJoinery(scene.items, joinery, item.id), plan.rooms);
    carryRef.current = { itemId: carryingItemId, room, result: initial };
    applyOutline(outlines.active, { ...item, position: initial.position, rotation: initial.rotation }, initial.valid ? 0x22c55e : 0xef4444);
    hide(outlines.hover);
    invalidate();
    const orbit = orbitRef.current;
    if (orbit) orbit.enabled = false;
    showCursor(gl, 'crosshair');
    return () => {
      if (orbit) orbit.enabled = true;
      showCursor(gl, 'default');
    };
  }, [carryingItemId, itemsById, plan.rooms, scene.items, joinery, outlines, gl, invalidate, orbitRef, carryRef]);
}

function showCursor(renderer: THREE.WebGLRenderer, cursor: 'crosshair' | 'default'): void {
  renderer.domElement.style.cursor = cursor;
}

/** Moves the carried item under a screen position and says, by its outline, whether it fits there. */
export function moveCarried(carry: CarryState, clientX: number, clientY: number, ctx: DragContext): void {
  const { itemsGroup, outlines, plan, items, joinery, floorPoint, hangTargetAt, moveFrame } = ctx;
  const item = items.find((i) => i.id === carry.itemId);
  const wrapper = itemsGroup.getObjectByName(`item-${carry.itemId}`);
  if (!item || !wrapper) return;
  const hung = isWallHung(item);
  // A wall-hung piece goes on the wall face under the pointer, at the height the pointer
  // is at; over the floor it snaps to the nearest wall from the floor point like anything
  // else. Everything else follows the plane of its own base.
  const target = hung ? hangTargetAt(clientX, clientY) : null;
  let room = target?.room ?? carry.room;
  let result = target ? hangOnWall(target.room, item, target.wallIndex, target.at, target.y, items) : null;
  if (!result) {
    const ground = floorPoint(clientX, clientY, hung ? 0 : item.elevationM);
    if (!ground) return;
    // Carrying into a neighbouring room re-homes the item there, like a drag does.
    room = roomAtPoint(plan.rooms, ground) ?? carry.room;
    result = snapPlacement(room, item, { position: ground, rotation: item.rotation }, withJoinery(items, joinery, item.id), plan.rooms);
  }
  carry.room = room;
  carry.result = result;
  const elevationM = result.elevationM ?? item.elevationM;
  wrapper.position.set(result.position.x, elevationM, result.position.z);
  wrapper.rotation.y = result.rotation;
  applyOutline(outlines.active, { ...item, position: result.position, rotation: result.rotation, elevationM }, result.valid ? 0x22c55e : 0xef4444);
  outlines.hover.visible = false;
  moveFrame();
}

export function releaseCarried(carry: CarryState, event: PointerEvent, ctx: DragContext): void {
  const { onPlaceItem, onCarryPlaced } = ctx.callbacks.current;
  const tapped = carry.pressX != null && carry.pressY != null && Math.hypot(event.clientX - carry.pressX, event.clientY - carry.pressY) < 6;
  carry.pressX = undefined;
  carry.pressY = undefined;
  // Only a tap sets the item down, and only where it fits; anywhere else it stays on the pointer.
  if (tapped && carry.result?.valid) {
    onPlaceItem?.(carry.itemId, carry.result.position, carry.result.rotation, carry.room.id, carry.result.elevationM);
    onCarryPlaced?.(carry.itemId);
  }
}
