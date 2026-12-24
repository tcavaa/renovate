/** A piece of furniture in hand: lifted, moved across the floor or along a wall, and set down. */

import type { ThreeEvent } from '@react-three/fiber';
import { applyOutline } from '@/lib/design3d/outline';
import { roomEdges } from '@/lib/design/plan/planGeometry';
import { hangOnWall, isWallHung, roomAtPoint, snapPlacement, type SnapResult } from '@/lib/design/layout/manipulate';
import { withJoinery } from '@/lib/design/decor/housing';
import { DRAG_THRESHOLD_PX } from '../scratch';
import type { DragContext, DragState, PressContext } from './state';

export function pressItem(event: ThreeEvent<PointerEvent>, itemId: string, ctx: PressContext): void {
  const { dragRef, surfacePressRef } = ctx.drags;
  const { itemsById, itemsGroup } = ctx.groups;
  const { floorPoint, hangTargetAt } = ctx.targets;
  const { plan } = ctx;
  surfacePressRef.current = null;

  const item = itemsById.get(itemId);
  const wrapper = itemsGroup.getObjectByName(`item-${itemId}`);
  const room = plan.rooms.find((r) => r.id === item?.roomId);
  if (!item || !wrapper || !room) {
    dragRef.current = null;
    return;
  }

  const ground = floorPoint(event.clientX, event.clientY, item.elevationM);
  // A wall-hung piece is grabbed where the pointer is on it; behind that spot is its wall,
  // and the piece keeps its distance from the pointer along that wall and up it.
  let hang: DragState['hang'];
  if (isWallHung(item)) {
    const target = hangTargetAt(event.clientX, event.clientY);
    const edge = target && target.room.id === item.roomId ? roomEdges(target.room.polygon).find((e) => e.index === target.wallIndex) : null;
    if (target && edge) {
      const along = (item.position.x - target.at.x) * edge.dir.x + (item.position.z - target.at.z) * edge.dir.z;
      hang = { roomId: target.room.id, wallIndex: target.wallIndex, along, up: item.elevationM + item.size.height / 2 - target.y };
    }
  }
  dragRef.current = {
    itemId,
    item,
    wrapper,
    room,
    grab: ground ? { x: item.position.x - ground.x, z: item.position.z - ground.z } : { x: 0, z: 0 },
    hang,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
    result: null,
  };
}

export function moveItemDrag(drag: DragState, event: PointerEvent, ctx: DragContext): void {
  const { canvas, orbitRef, callbacks, setDragging, outlines, plan, items, joinery, floorPoint, hangTargetAt, moveFrame } = ctx;
  const { dragRef } = ctx.drags;
  // A locked piece is selected by a click and never lifted: the drag orbits the view.
  if (drag.item.locked) return;

  const travel = Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY);
  // The plan moves no furniture: the drag orbits, as over a locked piece, and the page is
  // told once that it was a piece the person tried to move. Past that it is no drag at all
  // (the release must not select the piece the orbit started on).
  if (callbacks.current.lockItems) {
    if (travel >= DRAG_THRESHOLD_PX) {
      dragRef.current = null;
      callbacks.current.onLockedDrag?.();
    }
    return;
  }
  if (!drag.moved) {
    if (travel < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    setDragging(true);
    // Stop the camera orbiting while a piece of furniture is in hand.
    const orbit = orbitRef.current;
    if (orbit) orbit.enabled = false;
    canvas.style.cursor = 'grabbing';
    callbacks.current.onHoverItem?.(null, null);
  }

  const hung = isWallHung(drag.item);
  // A wall-hung piece is dragged along the wall face under the pointer, up and down it
  // and onto another wall, keeping the offset it was grabbed at while it stays on its own
  // wall; see the carry above.
  const target = hung ? hangTargetAt(event.clientX, event.clientY) : null;
  let room = target?.room ?? drag.room;
  let result: SnapResult | null = null;
  if (target) {
    const held = drag.hang && drag.hang.roomId === target.room.id && drag.hang.wallIndex === target.wallIndex ? drag.hang : undefined;
    result = hangOnWall(target.room, drag.item, target.wallIndex, target.at, target.y, items, held);
  }
  if (!result) {
    const ground = floorPoint(event.clientX, event.clientY, hung ? 0 : drag.item.elevationM);
    if (!ground) return;
    const desired = hung ? ground : { x: ground.x + drag.grab.x, z: ground.z + drag.grab.z };
    // Dragging into a neighbouring room re-homes the item there.
    room = roomAtPoint(plan.rooms, desired) ?? drag.room;
    result = snapPlacement(room, drag.item, { position: desired, rotation: drag.item.rotation }, withJoinery(items, joinery, drag.item.id), plan.rooms);
  }
  drag.room = room;
  drag.result = result;

  const elevationM = result.elevationM ?? drag.item.elevationM;
  drag.wrapper.position.set(result.position.x, elevationM, result.position.z);
  drag.wrapper.rotation.y = result.rotation;

  applyOutline(
    outlines.active,
    { ...drag.item, position: result.position, rotation: result.rotation, elevationM },
    result.valid ? 0x22c55e : 0xef4444
  );
  outlines.hover.visible = false;
  moveFrame();
}

export function releaseItemDrag(drag: DragState, ctx: DragContext): void {
  const { canvas, orbitRef, callbacks, setDragging, invalidate } = ctx;
  const { onSelectItem, onPlaceItem } = callbacks.current;
  const orbit = orbitRef.current;
  if (orbit) orbit.enabled = true;
  canvas.style.cursor = 'default';

  if (!drag.moved) {
    onSelectItem?.(drag.itemId);
    return;
  }

  setDragging(false);

  if (drag.result?.valid) {
    onPlaceItem?.(drag.itemId, drag.result.position, drag.result.rotation, drag.room.id, drag.result.elevationM);
    onSelectItem?.(drag.itemId);
  } else {
    // Refused: put it back where it came from rather than leave it overlapping.
    drag.wrapper.position.set(drag.item.position.x, drag.item.elevationM, drag.item.position.z);
    drag.wrapper.rotation.y = drag.item.rotation;
    invalidate();
  }
}
