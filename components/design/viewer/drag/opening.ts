/** A door or window slid along its wall (build mode, unlocked). */

import type { ThreeEvent } from '@react-three/fiber';
import { cornerMargin, edgeOf, projectToEdge, railingClash } from '@/lib/design/plan/openings';
import { pointOnEdge } from '@/lib/design/plan/planGeometry';
import { DRAG_THRESHOLD_PX } from '../scratch';
import type { DragContext, OpeningDragState, PressContext } from './state';

export function pressOpening(event: ThreeEvent<PointerEvent>, openingId: string, roomId: string, ctx: PressContext): void {
  const { openingDragRef } = ctx.drags;
  const { shell } = ctx.groups;
  const { plan, callbacks } = ctx;
  const room = plan.rooms.find((r) => r.id === roomId);
  const opening = room?.openings.find((o) => o.id === openingId);
  const trim = shell.getObjectByName(`opening-${openingId}`);
  if (!room || !opening || !trim) return;
  callbacks.current.onSelectElement?.({ kind: 'opening', id: opening.id, roomId: room.id });
  const edge = edgeOf(room, opening.wallIndex);
  if (!edge || opening.locked) return;
  openingDragRef.current = { room, opening, edge, trim, startX: event.clientX, startY: event.clientY, moved: false, t: opening.t };
}

export function moveOpeningDrag(od: OpeningDragState, event: PointerEvent, ctx: DragContext): void {
  const { canvas, orbitRef, floorPoint, moveFrame } = ctx;
  const travel = Math.abs(event.clientX - od.startX) + Math.abs(event.clientY - od.startY);
  if (!od.moved) {
    if (travel < DRAG_THRESHOLD_PX) return;
    od.moved = true;
    const orbit = orbitRef.current;
    if (orbit) orbit.enabled = false;
    canvas.style.cursor = 'ew-resize';
  }
  const ground = floorPoint(event.clientX, event.clientY, 0);
  if (!ground) return;
  const t = projectToEdge(od.edge, ground, od.opening.widthM, cornerMargin(od.opening.kind));
  od.t = t;
  // Slide the whole trim (frame, leaf, slab) along the wall as a live preview; the
  // wall's hole follows when the plan commits on release.
  const from = pointOnEdge(od.edge, od.opening.t);
  const to = pointOnEdge(od.edge, t);
  od.trim.position.set(to.x - from.x, 0, to.z - from.z);
  moveFrame();
}

export function releaseOpeningDrag(od: OpeningDragState, ctx: DragContext): void {
  const { canvas, orbitRef, invalidate } = ctx;
  const { onMoveOpening } = ctx.callbacks.current;
  const orbit = orbitRef.current;
  if (orbit) orbit.enabled = true;
  canvas.style.cursor = 'default';
  // Onto a railing's stretch (or a railing onto a door's) it does not go: back to its place.
  if (od.moved && Math.abs(od.t - od.opening.t) > 1e-4 && !railingClash(od.room, od.opening, od.t, od.edge.length)) onMoveOpening?.(od.room.id, od.opening.id, od.t);
  else {
    od.trim.position.set(0, 0, 0);
    invalidate();
  }
}
