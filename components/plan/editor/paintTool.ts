import { cellAt, patchAt, stripAt, wallSpotAt, type PaintTarget } from '@/lib/design/finishes/paint';
import { roomAtPoint } from '@/lib/design/layout/manipulate';
import type { Vec2 } from '@/lib/design/types';
import type { Board } from './board';
import { metresPerPx } from './snap';

/**
 * What the paint brush would paint at a point. The floor: the tile of the room the point
 * is in. A wall: the strip nearest to the point on the walls of the room the point is in —
 * so a shared wall is always painted on the side the pointer is on.
 */
export function paintTargetFor(board: Board, world: Vec2): PaintTarget | null {
  const { plan } = board.elements;
  const { paintScope } = board.hand;
  const room = roomAtPoint(plan.rooms, world);
  if (!room || !paintScope) return null;
  if (paintScope === 'cell') {
    const cell = cellAt(room, world);
    return cell ? { roomId: room.id, surface: 'floor', cell } : null;
  }
  const spot = wallSpotAt(room, world, Math.max(0.6, 40 * metresPerPx(board.refs)));
  if (!spot) return null;
  const span = stripAt(spot.edge, spot.s);
  // A plan is flat: the square metre it can point at is the one at the foot of the wall.
  return paintScope === 'patch'
    ? { roomId: room.id, surface: 'wall', wallIndex: spot.edge.index, span, patch: patchAt(spot.edge, room.heightM, spot.s, 0) }
    : { roomId: room.id, surface: 'wall', wallIndex: spot.edge.index, span };
}

/** The same tile, strip or patch gives the same key, so the brush paints each once as it passes. */
export function paintKey(target: PaintTarget | null): string {
  return !target ? '' : target.surface === 'floor' ? `${target.roomId}|f|${target.cell[0]}|${target.cell[1]}` : `${target.roomId}|w|${target.wallIndex}|${target.patch ? target.patch.join(',') : target.span.from}`;
}

/** The brush put down: paints what is under it, and the drag from here paints on. */
export function pressPaint(board: Board, world: Vec2): void {
  const { gestureRef } = board.sketch;
  const { callbacks, editedRef } = board.refs;
  const target = paintTargetFor(board, world);
  gestureRef.current = { kind: 'paint', last: paintKey(target) };
  if (target) {
    editedRef.current = true;
    callbacks.current.onPaint?.(target);
  }
}

/** The tile or strip under the brush, before the press. */
export function hoverPaint(board: Board, world: Vec2): void {
  const { paintHover, setPaintHover } = board.sketch;
  const target = paintTargetFor(board, world);
  if (paintKey(target) !== paintKey(paintHover)) setPaintHover(target);
}
