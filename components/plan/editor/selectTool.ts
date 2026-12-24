import { effectiveSplit, isStudio, partAt } from '@/lib/design/plan/studio';
import { wallsForMove } from '@/lib/design/plan/walls';
import type { Vec2 } from '@/lib/design/types';
import type { Board, Gesture } from './board';
import { hitTest, movesOnPress, openingAt } from './hitTest';
import { metresPerPx } from './snap';

/**
 * The select tool's press: it picks what it landed on, one thing at a time, and takes hold of
 * it when it can move on this board (`pressMoves`).
 */
export function pressSelect(board: Board, world: Vec2, e: { clientX: number; clientY: number }): void {
  const { plan, walls, columns, technical, electrical, items, selection } = board.elements;
  const { gestureRef, setGestureVersion, setGrabbing } = board.sketch;
  const { transformRef, callbacks, shiftHeld } = board.refs;
  const tr = transformRef.current;
  const hit = hitTest(board, world, metresPerPx(board.refs), !!callbacks.current.onSplitRoom);
  const moves = movesOnPress(board, hit);
  let gesture: Gesture | null = null;
  if (hit.kind === 'node' && selection?.kind === 'wall') {
    const wall = walls.find((w) => w.id === selection.id)!;
    const from = Math.hypot(wall.a.x - world.x, wall.a.z - world.z) <= Math.hypot(wall.b.x - world.x, wall.b.z - world.z) ? wall.a : wall.b;
    gesture = { kind: 'node-drag', wallId: wall.id, from, to: from, moved: false, alone: shiftHeld.current };
  } else if (hit.kind === 'wall' && shiftHeld.current && selection?.kind === 'wall' && selection.id !== hit.id && !walls.find((w) => w.id === hit.id)?.separator) {
    // Shift-click on another wall gathers it (or lets it go), to change them together; a
    // Shift-press on the wall in hand still drags it alone.
    const gathered = selection.ids ?? [selection.id];
    const ids = gathered.includes(hit.id!) ? gathered.filter((id) => id !== hit.id) : [...gathered, hit.id!];
    callbacks.current.onSelect({ kind: 'wall', id: ids.includes(selection.id) ? selection.id : ids[0], ...(ids.length > 1 ? { ids } : {}) });
  } else if (hit.kind === 'wall') {
    callbacks.current.onSelect({ kind: 'wall', id: hit.id! });
    const wall = walls.find((w) => w.id === hit.id)!;
    if (moves) gesture = { kind: 'wall-drag', wall, startWorld: world, distance: 0, moved: false, alone: shiftHeld.current };
  } else if (hit.kind === 'opening') {
    const o = openingAt(plan, world, metresPerPx(board.refs))!;
    callbacks.current.onSelect({ kind: 'opening', id: o.opening.id, roomId: o.room.id });
    if (moves) gesture = { kind: 'opening-drag', room: o.room, opening: o.opening, edge: o.edge, target: { room: o.room, edge: o.edge, t: o.opening.t }, moved: false };
  } else if (hit.kind === 'column' || hit.kind === 'technical' || hit.kind === 'electrical') {
    callbacks.current.onSelect({ kind: hit.kind, id: hit.id! });
    const position = hit.kind === 'column' ? columns.find((c) => c.id === hit.id)!.position : hit.kind === 'technical' ? technical.find((p) => p.id === hit.id)!.position : electrical.find((p) => p.id === hit.id)!.position;
    if (moves) gesture = { kind: 'point-drag', what: hit.kind, id: hit.id!, position, moved: false };
  } else if (hit.kind === 'beam') {
    callbacks.current.onSelect({ kind: 'beam', id: hit.id! });
  } else if (hit.kind === 'item') {
    const item = items.find((i) => i.id === hit.id)!;
    callbacks.current.onSelectItem?.(item.id);
    callbacks.current.onSelect(null);
    if (moves) gesture = { kind: 'item-drag', item, grab: { x: item.position.x - world.x, z: item.position.z - world.z }, position: item.position, roomId: item.roomId, valid: true, moved: false };
  } else if (hit.kind === 'zone') {
    callbacks.current.onSelect({ kind: 'zone', id: hit.id!, roomId: hit.roomId! });
  } else if (hit.kind === 'divider') {
    const room = plan.rooms.find((r) => r.id === hit.id)!;
    callbacks.current.onSelect({ kind: 'room', id: room.id });
    callbacks.current.onSelectRoom?.(room.id);
    callbacks.current.onSelectRoomPart?.(room.id, null);
    gesture = { kind: 'divider-drag', room, split: effectiveSplit(room), moved: false };
  } else if (hit.kind === 'room') {
    const id = hit.id!;
    callbacks.current.onSelect({ kind: 'room', id });
    callbacks.current.onSelectRoom?.(id);
    // A click in one half of a studio picks that half out, for its type.
    const clicked = plan.rooms.find((r) => r.id === id);
    callbacks.current.onSelectRoomPart?.(id, clicked && isStudio(clicked) ? partAt(clicked, world) : null);
    if (moves) {
      // Rooms with a wall in common are one body: the drag takes every room joined to
      // the one grabbed, and nothing is ever pulled apart. The selection stays the room
      // clicked — Delete must not take the flat with it.
      const move = wallsForMove(plan, [id]);
      gesture = { kind: 'room-drag', roomIds: move.roomIds, moving: move.moving, staying: move.staying, startWorld: world, delta: { x: 0, z: 0 }, moved: false, overlaps: false };
    }
  }
  // The empty sheet, and whatever this board does not let move, slide the view instead —
  // once the pointer has travelled: a press let go where it went down is a click, and a
  // click on the empty sheet lets go of the selection (`dropGesture`).
  const onSheet = hit.kind === null;
  gestureRef.current = gesture ?? { kind: 'pan', startX: e.clientX, startY: e.clientY, offsetX: tr.offsetX, offsetY: tr.offsetY, moved: false, onSheet };
  if (!gesture && onSheet) setGrabbing(true);
  setGestureVersion((v) => v + 1);
}
