/** The press and the hover of the tools that draw lines and rectangles or set a point down. */

import { pointElementAt, roundCm } from '@/lib/design/plan/drawing';
import { roomAtPoint } from '@/lib/design/layout/manipulate';
import type { Vec2 } from '@/lib/design/types';
import type { Board } from './board';
import { metresPerPx, snapOnBoard } from './snap';

/** Walls and room separators: a separator is drawn exactly as a wall is, in runs, corner by corner. */
export function pressWall(board: Board, world: Vec2): void {
  const { tool } = board.hand;
  const { draftWall, setDraftWall, setGuides } = board.sketch;
  const { callbacks, editedRef } = board.refs;
  const snapped = snapOnBoard(board, world, draftWall?.anchor ?? null);
  if (!draftWall) {
    setDraftWall({ anchor: snapped.point, current: snapped.point });
  } else {
    const a = draftWall.anchor;
    const b = snapped.point;
    if (Math.hypot(b.x - a.x, b.z - a.z) >= 0.1) {
      editedRef.current = true;
      if (tool === 'divider') callbacks.current.onAddSeparator?.(a, b);
      else callbacks.current.onAddWall?.(a, b);
      // The run continues from the point just placed; a click on an existing junction ends it.
      setDraftWall(snapped.snappedTo === 'node' ? null : { anchor: b, current: b });
    }
  }
  setGuides(snapped.guides);
}

export function pressBeam(board: Board, world: Vec2): void {
  const { draftBeam, setDraftBeam } = board.sketch;
  const { callbacks, editedRef } = board.refs;
  const snapped = snapOnBoard(board, world, draftBeam?.anchor ?? null);
  if (!draftBeam) setDraftBeam({ anchor: snapped.point, current: snapped.point });
  else {
    const a = draftBeam.anchor;
    if (Math.hypot(snapped.point.x - a.x, snapped.point.z - a.z) >= 0.2) {
      editedRef.current = true;
      callbacks.current.onAddBeam?.(a, snapped.point);
    }
    setDraftBeam(null);
    callbacks.current.onToolDone?.();
  }
}

/** The room and zone tools: the first corner of a rectangle. */
export function pressRectangle(board: Board, world: Vec2): void {
  const { plan } = board.elements;
  const { tool } = board.hand;
  const { gestureRef, setGestureVersion } = board.sketch;
  const room = tool === 'zone' ? roomAtPoint(plan.rooms, world) : null;
  if (tool === 'zone' && !room) return;
  const start = tool === 'room' ? snapOnBoard(board, world).point : world;
  gestureRef.current = { kind: 'rect', start, current: start, roomId: room?.id ?? null };
  setGestureVersion((v) => v + 1);
}

export function pressColumn(board: Board, world: Vec2): void {
  const { callbacks, editedRef } = board.refs;
  editedRef.current = true;
  callbacks.current.onAddColumn?.(snapOnBoard(board, world).point);
  callbacks.current.onToolDone?.();
}

export function pressTechnical(board: Board, world: Vec2): void {
  const { plan, technical } = board.elements;
  const { technicalKind } = board.hand;
  const { gestureRef, setGestureVersion } = board.sketch;
  const { callbacks, editedRef } = board.refs;
  // A click on a point already there picks it up rather than stacking another on it.
  const existing = pointElementAt(technical, world, 14 * metresPerPx(board.refs));
  if (existing) {
    callbacks.current.onSelect({ kind: 'technical', id: existing.id });
    gestureRef.current = { kind: 'point-drag', what: 'technical', id: existing.id, position: existing.position, moved: false };
    setGestureVersion((v) => v + 1);
    return;
  }
  editedRef.current = true;
  callbacks.current.onAddTechnical?.(technicalKind, roundCm(world), roomAtPoint(plan.rooms, world)?.id ?? null);
  callbacks.current.onToolDone?.();
}

export function pressElectrical(board: Board, world: Vec2): void {
  const { plan } = board.elements;
  const { electricalKind } = board.hand;
  const { callbacks, editedRef } = board.refs;
  const room = roomAtPoint(plan.rooms, world);
  if (!room) {
    callbacks.current.onRefused?.('opening');
    return;
  }
  editedRef.current = true;
  callbacks.current.onAddElectrical?.(electricalKind, roundCm(world), room.id);
  callbacks.current.onToolDone?.();
}

/** The run being drawn follows the pointer; before its first point, only the guides show. */
export function hoverRun(board: Board, world: Vec2): void {
  const { tool } = board.hand;
  const { draftWall, setDraftWall, draftBeam, setDraftBeam, setGuides } = board.sketch;
  if ((tool === 'wall' || tool === 'divider') && draftWall) {
    const snapped = snapOnBoard(board, world, draftWall.anchor);
    setDraftWall({ anchor: draftWall.anchor, current: snapped.point });
    setGuides(snapped.guides);
    return;
  }
  if (tool === 'beam' && draftBeam) {
    const snapped = snapOnBoard(board, world, draftBeam.anchor);
    setDraftBeam({ anchor: draftBeam.anchor, current: snapped.point });
    setGuides(snapped.guides);
    return;
  }
  const snapped = snapOnBoard(board, world);
  setGuides(snapped.guides);
}
