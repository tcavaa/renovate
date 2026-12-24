/** A tap on a floor or a wall: selected, or painted with the brush in hand. */

import type { ThreeEvent } from '@react-three/fiber';
import type { DragContext, PressContext, SurfacePress } from './state';

/**
 * Finishes: the pointer sees floors, walls and zones and nothing else — not the sofa in
 * front of the wall, not a socket on it, not a door. A tap paints (in a paint scope) or
 * chooses the surface; which of the two is decided on release.
 */
export function pressSurface(event: ThreeEvent<PointerEvent>, ctx: PressContext): void {
  const { dragRef, openingDragRef, surfacePressRef } = ctx.drags;
  const { shellHitAt, paintTargetAt, wallSideOf } = ctx.targets;
  const { paintScope, callbacks } = ctx;
  dragRef.current = null;
  openingDragRef.current = null;
  surfacePressRef.current = null;
  const hit = shellHitAt(event.clientX, event.clientY);
  if (!hit) return;
  const paint = paintScope ? paintTargetAt(event.clientX, event.clientY) : null;
  if (paintScope) {
    // With the brush in hand a tap paints or does nothing: a tap that lands on a wall
    // while the floor is being painted must not drop the brush and select the wall.
    if (paint) surfacePressRef.current = { roomId: paint.roomId, surface: paint.surface, x: event.clientX, y: event.clientY, paint };
    return;
  }
  if (hit.data.pickKind === 'zone' && !paint) {
    if (hit.data.zoneId) callbacks.current.onSelectElement?.({ kind: 'zone', id: hit.data.zoneId, roomId: hit.data.roomId });
    return;
  }
  if (hit.data.surface !== 'floor' && hit.data.surface !== 'wall') return;
  const side = hit.data.surface === 'wall' ? wallSideOf(hit.data, hit.point, hit.normal) : { roomId: hit.data.roomId, wallIndex: undefined };
  // The outside of the flat is nobody's wall: nothing to choose there.
  if (!side) return;
  surfacePressRef.current = { roomId: side.roomId, surface: hit.data.surface, wallIndex: side.wallIndex, x: event.clientX, y: event.clientY, paint };
}

/** A tap on a floor or wall with no travel is a selection; a drag is orbiting. */
export function releaseSurfacePress(press: SurfacePress, event: PointerEvent, ctx: DragContext): void {
  const { callbacks } = ctx;
  const { onSelectSurface } = callbacks.current;
  if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < 6) {
    if (press.paint) callbacks.current.onPaint?.(press.paint);
    else onSelectSurface?.({ roomId: press.roomId, surface: press.surface, wallIndex: press.wallIndex });
  }
}
