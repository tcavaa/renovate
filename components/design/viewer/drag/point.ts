/** What stands on a point of the plan: sockets, switches and lights, and the columns (pressed in `structure.ts`). */

import type { ThreeEvent } from '@react-three/fiber';
import { ELECTRICAL_KINDS, wallSpotNear } from '@/lib/design/technical/electrical';
import type { DragContext, PointDragState, PressContext } from './state';

export function pressFitting(event: ThreeEvent<PointerEvent>, electricalId: string, ctx: PressContext): void {
  const { dragRef, surfacePressRef, openingDragRef, pointDragRef } = ctx.drags;
  const { wiring, building } = ctx.modes;
  const { electricalGroup } = ctx.groups;
  const { floorPoint } = ctx.targets;
  const { electrical, callbacks } = ctx;
  dragRef.current = null;
  surfacePressRef.current = null;
  openingDragRef.current = null;
  callbacks.current.onSelectElement?.({ kind: 'electrical', id: electricalId });
  const point = electrical.find((p) => p.id === electricalId);
  if ((wiring || !building) && point && !point.locked) {
    const object = electricalGroup.getObjectByName(`electrical-${point.id}`);
    const start = floorPoint(event.clientX, event.clientY, 0);
    if (object && start) pointDragRef.current = { what: 'electrical', id: point.id, object, origin: object.position.clone(), originYaw: object.rotation.y, start, position: point.position, moved: false, absolute: false };
  }
}

export function movePointDrag(pd: PointDragState, event: PointerEvent, ctx: DragContext): void {
  const { canvas, orbitRef, plan, electrical, floorPoint, moveFrame } = ctx;
  const ground = floorPoint(event.clientX, event.clientY, 0);
  if (!ground) return;
  const dx = ground.x - pd.start.x;
  const dz = ground.z - pd.start.z;
  if (!pd.moved && Math.hypot(dx, dz) < 0.03) return;
  if (!pd.moved) {
    pd.moved = true;
    const orbit = orbitRef.current;
    if (orbit) orbit.enabled = false;
    canvas.style.cursor = 'move';
  }
  // A wall fitting sticks to the walls: it slides along the one it is on and hops
  // onto the nearest wall of its room when the pointer crosses the floor to another.
  // Ceiling lights and strips move freely; columns too.
  const fitting = pd.what === 'electrical' ? electrical.find((p) => p.id === pd.id) : null;
  const fittingRoom = fitting ? plan.rooms.find((r) => r.id === fitting.roomId) : null;
  if (fitting && fittingRoom && ELECTRICAL_KINDS[fitting.kind].placement === 'wall') {
    const spot = wallSpotNear(fittingRoom, ground);
    if (!spot) return;
    pd.absolute = true;
    pd.position = { x: Math.round(spot.position.x * 100) / 100, z: Math.round(spot.position.z * 100) / 100 };
    pd.object.position.set(spot.position.x + spot.edge.inward.x * 0.006, pd.origin.y, spot.position.z + spot.edge.inward.z * 0.006);
    pd.object.rotation.y = spot.edge.facing;
    moveFrame();
    return;
  }
  pd.position = { x: Math.round((pd.start.x + dx) * 100) / 100, z: Math.round((pd.start.z + dz) * 100) / 100 };
  // Slide the piece live; the store re-projects it on release.
  pd.object.position.set(pd.origin.x + dx, pd.origin.y, pd.origin.z + dz);
  moveFrame();
}

export function releasePointDrag(pd: PointDragState, ctx: DragContext): void {
  const { canvas, orbitRef, invalidate } = ctx;
  const { onMoveColumn, onMoveElectrical } = ctx.callbacks.current;
  const orbit = orbitRef.current;
  if (orbit) orbit.enabled = true;
  canvas.style.cursor = 'default';
  if (pd.moved) {
    const target = pd.absolute ? pd.position : { x: pd.origin.x + (pd.position.x - pd.start.x), z: pd.origin.z + (pd.position.z - pd.start.z) };
    if (pd.what === 'column') onMoveColumn?.(pd.id, target);
    else onMoveElectrical?.(pd.id, target);
  } else {
    pd.object.position.copy(pd.origin);
    pd.object.rotation.y = pd.originYaw;
    invalidate();
  }
}
