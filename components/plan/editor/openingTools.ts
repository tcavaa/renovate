/** The tools that put something in a wall: doors, windows, archways, and a balcony's railing drawn along it. */

import { round2 } from '@/lib/round';
import { OPENING_DEFAULTS } from '@/lib/design/plan/openingDefaults';
import { MIN_RAILING_M, alignAcross, holdsRailings, nearestWall, projectToEdge, railingClash, railingFits } from '@/lib/design/plan/openings';
import type { PlanEdge } from '@/lib/design/plan/planGeometry';
import { roomAtPoint } from '@/lib/design/layout/manipulate';
import { planWallThickness } from '@/lib/design/plan/walls';
import type { FloorPlan, PlanRoom, Vec2 } from '@/lib/design/types';
import type { OpeningTool } from '../PlanEditor';
import { DRAG_THRESHOLD_PX, SNAP_PX, type Board, type DraftRailing } from './board';
import { metresPerPx } from './snap';

/** The wall (room edge) a door or window would land on. */
export function wallTargetFor(board: Board, world: Vec2, preferRoomId?: string | null): { room: PlanRoom; edge: PlanEdge } | null {
  const { plan } = board.elements;
  const inside = roomAtPoint(plan.rooms, world);
  if (inside) return nearestWall([inside], world, Infinity, preferRoomId);
  return nearestWall(plan.rooms, world, 28 * metresPerPx(board.refs), preferRoomId);
}

/**
 * Where along a wall the railing tool is, metres from the edge's start: the pointer's foot on
 * it, onto a corner within reach, else on the 5 cm grid (1 cm with Shift).
 */
function railingSpot(board: Board, edge: PlanEdge, world: Vec2): number {
  const { shiftHeld } = board.refs;
  const s = Math.max(0, Math.min(edge.length, (world.x - edge.a.x) * edge.dir.x + (world.z - edge.a.z) * edge.dir.z));
  const reach = SNAP_PX * metresPerPx(board.refs);
  if (s <= reach) return 0;
  if (edge.length - s <= reach) return edge.length;
  const step = shiftHeld.current ? 0.01 : 0.05;
  return Math.max(0, Math.min(edge.length, Math.round(s / step) * step));
}

/** A railing may stand from `from` to `to` along this wall: a balcony's outer wall (`railingFits`). */
function railingOk(plan: FloorPlan, room: PlanRoom, edge: PlanEdge, from: number, to: number): boolean {
  return railingFits(plan.rooms, room.id, edge.index, from, to, planWallThickness(plan));
}

/** A railing may start here: the shortest railing about the spot fits. */
function railingStartOk(plan: FloorPlan, room: PlanRoom, edge: PlanEdge, s: number): boolean {
  if (!holdsRailings(room) || edge.length < MIN_RAILING_M) return false;
  const lo = Math.max(0, Math.min(s - MIN_RAILING_M / 2, edge.length - MIN_RAILING_M));
  return railingOk(plan, room, edge, lo, lo + MIN_RAILING_M);
}

/** Ends the railing being drawn at `to`: added when it may stand there, refused when not, dropped when too short to be one. */
function finishRailing(board: Board, draft: DraftRailing, to: number): void {
  const { plan } = board.elements;
  const { setDraftRailing } = board.sketch;
  const { callbacks, editedRef } = board.refs;
  setDraftRailing(null);
  const lo = Math.min(draft.from, to);
  const hi = Math.max(draft.from, to);
  if (hi - lo < MIN_RAILING_M - 1e-6) return;
  const id = railingOk(plan, draft.room, draft.edge, lo, hi) ? (callbacks.current.onAddRailing?.({ roomId: draft.room.id, wallIndex: draft.edge.index, t: (lo + hi) / 2 / draft.edge.length }, round2(hi - lo)) ?? null) : null;
  // A door in the way says so; anything else is the balcony's rule.
  if (id === null) callbacks.current.onRefused?.(railingFits(plan.rooms, draft.room.id, draft.edge.index, lo, hi, planWallThickness(plan), { doors: false }) ? 'onRailing' : 'railing');
  else {
    editedRef.current = true;
    callbacks.current.onSelect({ kind: 'opening', id, roomId: draft.room.id });
  }
}

export function pressRailing(board: Board, world: Vec2, e: { clientX: number; clientY: number }): void {
  const { plan } = board.elements;
  const { draftRailing, setDraftRailing } = board.sketch;
  const { callbacks } = board.refs;
  // Drawn like a wall, along one: a press where it starts, then a drag to where it ends
  // — or a click, and a second click there. The second click ends it here.
  if (draftRailing?.started) {
    finishRailing(board, draftRailing, railingSpot(board, draftRailing.edge, world));
    return;
  }
  const target = wallTargetFor(board, world);
  if (!target) return;
  const s = railingSpot(board, target.edge, world);
  if (!railingStartOk(plan, target.room, target.edge, s)) {
    callbacks.current.onRefused?.('railing');
    return;
  }
  setDraftRailing({ room: target.room, edge: target.edge, from: s, to: s, valid: true, started: true, pressed: true, startX: e.clientX, startY: e.clientY });
}

export function hoverRailing(board: Board, world: Vec2): void {
  const { plan } = board.elements;
  const { draftRailing, setDraftRailing } = board.sketch;
  if (draftRailing?.started) {
    const to = railingSpot(board, draftRailing.edge, world);
    const valid = Math.abs(to - draftRailing.from) < MIN_RAILING_M || railingOk(plan, draftRailing.room, draftRailing.edge, draftRailing.from, to);
    if (to !== draftRailing.to || valid !== draftRailing.valid) setDraftRailing({ ...draftRailing, to, valid });
    return;
  }
  const target = wallTargetFor(board, world);
  if (!target) {
    if (draftRailing) setDraftRailing(null);
    return;
  }
  const s = railingSpot(board, target.edge, world);
  setDraftRailing({ room: target.room, edge: target.edge, from: s, to: s, valid: railingStartOk(plan, target.room, target.edge, s), started: false, pressed: false, startX: 0, startY: 0 });
}

/**
 * A railing pressed and dragged along its wall is drawn where it is let go; pressed and let
 * go where it went down, it waits for the click that ends it.
 */
export function releaseRailing(board: Board, draftRailing: DraftRailing, world: Vec2, e: { clientX: number; clientY: number }): void {
  const { setDraftRailing } = board.sketch;
  const to = railingSpot(board, draftRailing.edge, world);
  const dragged = Math.hypot(e.clientX - draftRailing.startX, e.clientY - draftRailing.startY) > DRAG_THRESHOLD_PX;
  if (dragged && Math.abs(to - draftRailing.from) >= MIN_RAILING_M - 1e-6) finishRailing(board, draftRailing, to);
  else setDraftRailing({ ...draftRailing, to, pressed: false });
}

export function pressOpening(board: Board, world: Vec2, tool: Exclude<OpeningTool, 'railing'>): void {
  const { plan } = board.elements;
  const { callbacks, editedRef } = board.refs;
  const target = wallTargetFor(board, world);
  if (!target) return;
  const widthM = Math.min(OPENING_DEFAULTS[tool].widthM, Math.max(0.5, target.edge.length - 0.3));
  const tt = alignAcross(plan.rooms, target.edge, projectToEdge(target.edge, world, widthM), widthM, tool);
  const id = callbacks.current.onAddOpening?.(tool, { roomId: target.room.id, wallIndex: target.edge.index, t: tt }) ?? null;
  if (id === null) callbacks.current.onRefused?.(railingClash(target.room, { kind: tool, wallIndex: target.edge.index, widthM }, tt, target.edge.length) ? 'onRailing' : 'opening');
  else {
    editedRef.current = true;
    callbacks.current.onSelect({ kind: 'opening', id, roomId: target.room.id });
  }
}

export function hoverOpening(board: Board, world: Vec2, tool: Exclude<OpeningTool, 'railing'>): void {
  const { plan } = board.elements;
  const { setGhostOpening } = board.sketch;
  const target = wallTargetFor(board, world);
  if (!target) {
    setGhostOpening(null);
    return;
  }
  const widthM = Math.min(OPENING_DEFAULTS[tool].widthM, Math.max(0.5, target.edge.length - 0.3));
  setGhostOpening({ room: target.room, edge: target.edge, t: alignAcross(plan.rooms, target.edge, projectToEdge(target.edge, world, widthM), widthM, tool), widthM, kind: tool, openingId: null, faded: false });
}
