/** A press held: what each gesture does as the pointer moves, and what it leaves behind when it is let go. */

import { roomUnderRect, roundCm, snapRectangle, snapRoomMove, snapWallOffset } from '@/lib/design/plan/drawing';
import { alignAcross, cornerMargin, projectToEdge, railingClash } from '@/lib/design/plan/openings';
import { roomAtPoint, snapPlacement } from '@/lib/design/layout/manipulate';
import { clampT, tAtCoordinate } from '@/lib/design/plan/studio';
import { wallNormal, wallsClash } from '@/lib/design/plan/walls';
import type { Vec2 } from '@/lib/design/types';
import { DRAG_THRESHOLD_PX, MOVE_STEP_M, SNAP_PX, type Board, type Gesture } from './board';
import { normaliseRect, roomsWouldOverlap } from './geometry';
import { wallTargetFor } from './openingTools';
import { paintKey, paintTargetFor } from './paintTool';
import { metresPerPx, snapOnBoard } from './snap';

/** The pointer moved with a press held; the gesture is changed in place, and the board redrawn from it. */
export function moveGesture(board: Board, gesture: Gesture, world: Vec2, e: { clientX: number; clientY: number }): void {
  const { plan, walls, items } = board.elements;
  const { tool, wallThicknessM } = board.hand;
  const { setGestureVersion, setGrabbing, setGuides, setGhostOpening, paintHover, setPaintHover } = board.sketch;
  const { transformRef, callbacks, shiftHeld, userAdjustedRef } = board.refs;
  const { redraw } = board;
  switch (gesture.kind) {
    case 'pan': {
      const dx = e.clientX - gesture.startX;
      const dy = e.clientY - gesture.startY;
      // A press the select tool turned into a pan is still a click until the pointer has
      // travelled; the view stays put until then.
      if (!gesture.moved) {
        if (Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) return;
        gesture.moved = true;
        setGrabbing(true);
      }
      transformRef.current = { ...transformRef.current, offsetX: gesture.offsetX + dx, offsetY: gesture.offsetY + dy };
      userAdjustedRef.current = true;
      redraw();
      return;
    }
    case 'rect': {
      gesture.current = tool === 'room' ? snapOnBoard(board, world).point : world;
      if (tool === 'room') {
        // The rectangle is shown where it will land — pulled onto the walls it is drawn
        // against — so what is let go of is what appears. A rectangle over a room that
        // is already there is shown in the refusal colour and not taken.
        const snapped = snapRectangle(normaliseRect(gesture.start, gesture.current), walls, wallThicknessM, SNAP_PX * metresPerPx(board.refs) * 1.5);
        gesture.snapped = snapped.rect;
        gesture.overlaps = roomUnderRect(snapped.rect, plan.rooms) !== null;
        setGuides(gesture.overlaps ? [] : snapped.guides);
      }
      setGestureVersion((v) => v + 1);
      return;
    }
    case 'wall-drag': {
      const n = wallNormal(gesture.wall);
      const raw = (world.x - gesture.startWorld.x) * n.x + (world.z - gesture.startWorld.z) * n.z;
      // Pulled onto the line of a parallel wall it comes close to, with the line the
      // two would share drawn across the sheet — the same lines a room drag shows.
      const snap = snapWallOffset(gesture.wall, walls, raw, SNAP_PX * metresPerPx(board.refs));
      gesture.distance = Math.round(snap.distance * 100) / 100;
      gesture.moved = gesture.moved || Math.abs(raw) * transformRef.current.scale > DRAG_THRESHOLD_PX;
      // Shift can be pressed or let go in the middle of the drag: what counts is where it is at the drop.
      gesture.alone = shiftHeld.current;
      setGuides(snap.guides);
      setGestureVersion((v) => v + 1);
      return;
    }
    case 'node-drag': {
      const snapped = snapOnBoard(board, world, null, null);
      gesture.to = snapped.point;
      gesture.alone = shiftHeld.current;
      gesture.moved = gesture.moved || Math.hypot(world.x - gesture.from.x, world.z - gesture.from.z) * transformRef.current.scale > DRAG_THRESHOLD_PX;
      setGuides(snapped.guides);
      setGestureVersion((v) => v + 1);
      return;
    }
    case 'opening-drag': {
      const target = callbacks.current.onMoveOpeningToWall ? wallTargetFor(board, world, gesture.room.id) : null;
      const room = target?.room ?? gesture.room;
      const edge = target?.edge ?? gesture.edge;
      const tt = alignAcross(plan.rooms, edge, projectToEdge(edge, world, gesture.opening.widthM, cornerMargin(gesture.opening.kind)), gesture.opening.widthM, gesture.opening.kind, gesture.opening.id, cornerMargin(gesture.opening.kind));
      gesture.target = { room, edge, t: tt };
      gesture.moved = true;
      setGhostOpening({ room, edge, t: tt, widthM: gesture.opening.widthM, kind: gesture.opening.kind, openingId: gesture.opening.id, faded: false });
      return;
    }
    case 'point-drag': {
      gesture.position = gesture.what === 'column' ? snapOnBoard(board, world).point : roundCm(world);
      gesture.moved = true;
      setGestureVersion((v) => v + 1);
      return;
    }
    case 'item-drag': {
      const desired = { x: world.x + gesture.grab.x, z: world.z + gesture.grab.z };
      const room = roomAtPoint(plan.rooms, desired) ?? plan.rooms.find((r) => r.id === gesture.roomId) ?? null;
      if (!room) return;
      const result = snapPlacement(room, gesture.item, { position: desired, rotation: gesture.item.rotation }, items, plan.rooms);
      gesture.position = result.position;
      gesture.roomId = room.id;
      gesture.valid = result.valid;
      gesture.moved = gesture.moved || Math.hypot(result.position.x - gesture.item.position.x, result.position.z - gesture.item.position.z) > 0.02;
      setGestureVersion((v) => v + 1);
      return;
    }
    case 'paint': {
      // The brush paints whatever it passes over, each tile or strip once.
      const target = paintTargetFor(board, world);
      const key = paintKey(target);
      if (target && key !== gesture.last) callbacks.current.onPaint?.(target);
      gesture.last = key;
      if (paintKey(paintHover) !== key) setPaintHover(target);
      return;
    }
    case 'divider-drag': {
      // The line follows the pointer across the room, on the 5 cm grid (1 cm with Shift),
      // and stops where either part would get too small.
      const step = shiftHeld.current ? 0.01 : 0.05;
      const coordinate = Math.round((gesture.split.axis === 'x' ? world.x : world.z) / step) * step;
      const next = clampT(gesture.room, gesture.split.axis, tAtCoordinate(gesture.room, gesture.split.axis, coordinate));
      if (next !== gesture.split.t) {
        gesture.split = { ...gesture.split, t: next };
        gesture.moved = true;
        setGestureVersion((v) => v + 1);
      }
      return;
    }
    case 'room-drag': {
      // A wall of the travellers that comes near a wall staying behind lands exactly on
      // its line, so two rooms pushed together have one wall between them; the guides
      // say which line that is. Nothing in reach: the grid.
      const raw = { x: world.x - gesture.startWorld.x, z: world.z - gesture.startWorld.z };
      const snapped = snapRoomMove(gesture.moving, gesture.staying, raw, { tolM: SNAP_PX * metresPerPx(board.refs) * 1.5, gridM: shiftHeld.current ? MOVE_STEP_M : 0.05 });
      gesture.delta = snapped.delta;
      gesture.moved = gesture.moved || Math.hypot(raw.x, raw.z) * transformRef.current.scale > DRAG_THRESHOLD_PX;
      setGuides(gesture.moved ? snapped.guides : []);
      // Dropped on a room that is staying put, the two outlines would cross and the wall
      // graph would trace the crossing as a sliver room with walls through it; a wall set
      // down half inside another does the same damage a few centimetres at a time.
      const delta = snapped.delta;
      gesture.overlaps =
        roomsWouldOverlap(plan.rooms, gesture.roomIds, delta) ||
        wallsClash(gesture.moving.map((w) => ({ ...w, a: { x: w.a.x + delta.x, z: w.a.z + delta.z }, b: { x: w.b.x + delta.x, z: w.b.z + delta.z } })), gesture.staying);
      setGestureVersion((v) => v + 1);
      return;
    }
  }
}

/** The press let go: what the gesture did is handed to the page. */
export function dropGesture(board: Board, gesture: Gesture): void {
  const { plan, walls } = board.elements;
  const { tool, wallThicknessM } = board.hand;
  const { setGhostOpening } = board.sketch;
  const { callbacks } = board.refs;
  switch (gesture.kind) {
    case 'rect': {
      const rect = normaliseRect(gesture.start, gesture.current);
      if (rect.width >= 0.3 && rect.depth >= 0.3) {
        if (tool === 'room') {
          const snapped = gesture.snapped ?? snapRectangle(rect, walls, wallThicknessM, SNAP_PX * metresPerPx(board.refs) * 1.5).rect;
          // Rooms do not lie on top of each other: the wall graph would trace the
          // crossings as slivers and nothing could be pulled apart again.
          if (roomUnderRect(snapped, plan.rooms)) callbacks.current.onRefused?.('overlap');
          else callbacks.current.onAddRectangle?.(snapped);
        } else if (tool === 'zone' && gesture.roomId) {
          callbacks.current.onAddZone?.(gesture.roomId, rect);
        }
      }
      break;
    }
    case 'wall-drag':
      if (gesture.moved && Math.abs(gesture.distance) >= 0.01) callbacks.current.onOffsetWall?.(gesture.wall.id, gesture.distance, gesture.alone);
      break;
    case 'node-drag':
      if (gesture.moved && (Math.abs(gesture.to.x - gesture.from.x) > 0.005 || Math.abs(gesture.to.z - gesture.from.z) > 0.005)) callbacks.current.onMoveNode?.(gesture.from, gesture.to, gesture.alone ? gesture.wallId : null);
      break;
    case 'opening-drag': {
      setGhostOpening(null);
      if (!gesture.moved) break;
      const { room, edge, t: tt } = gesture.target;
      const sameWall = room.id === gesture.room.id && edge.index === gesture.opening.wallIndex;
      if (sameWall) {
        if (Math.abs(tt - gesture.opening.t) > 1e-4) {
          // Not onto a railing's stretch, nor a railing onto a door's or a window's.
          if (railingClash(room, gesture.opening, tt, edge.length)) callbacks.current.onRefused?.('onRailing');
          else if (callbacks.current.onMoveOpening) callbacks.current.onMoveOpening(gesture.room.id, gesture.opening.id, tt);
          else callbacks.current.onMoveOpeningToWall?.(gesture.room.id, gesture.opening.id, { roomId: room.id, wallIndex: edge.index, t: tt });
        }
      } else {
        const id = callbacks.current.onMoveOpeningToWall?.(gesture.room.id, gesture.opening.id, { roomId: room.id, wallIndex: edge.index, t: tt }) ?? null;
        if (id === null) callbacks.current.onRefused?.(railingClash(room, { kind: gesture.opening.kind, wallIndex: edge.index, widthM: gesture.opening.widthM }, tt, edge.length) ? 'onRailing' : gesture.opening.kind === 'railing' ? 'railing' : 'opening');
        else callbacks.current.onSelect({ kind: 'opening', id, roomId: room.id });
      }
      break;
    }
    case 'point-drag':
      if (gesture.moved) {
        if (gesture.what === 'column') callbacks.current.onMoveColumn?.(gesture.id, gesture.position);
        if (gesture.what === 'technical') callbacks.current.onMoveTechnical?.(gesture.id, gesture.position);
        if (gesture.what === 'electrical') callbacks.current.onMoveElectrical?.(gesture.id, gesture.position);
      }
      break;
    case 'item-drag':
      if (gesture.moved && gesture.valid) callbacks.current.onMoveItem?.(gesture.item.id, gesture.position, gesture.item.rotation, gesture.roomId);
      break;
    case 'divider-drag':
      if (gesture.moved) callbacks.current.onSplitRoom?.(gesture.room.id, gesture.split);
      break;
    case 'room-drag':
      if (gesture.moved && (Math.abs(gesture.delta.x) >= MOVE_STEP_M || Math.abs(gesture.delta.z) >= MOVE_STEP_M)) {
        // Rooms do not lie on top of each other, however they got there.
        if (gesture.overlaps) callbacks.current.onRefused?.('overlap');
        else callbacks.current.onMoveRooms?.(gesture.roomIds, gesture.delta);
      }
      break;
    case 'pan':
      // A press on the empty sheet let go where it went down was a click: it lets go of the selection.
      if (gesture.onSheet && !gesture.moved) {
        callbacks.current.onSelect(null);
        callbacks.current.onSelectRoom?.(null);
        callbacks.current.onSelectItem?.(null);
      }
      break;
    case 'paint':
      break;
  }
}
