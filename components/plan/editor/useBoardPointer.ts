'use client';

import type { Vec2, PlacedItem } from '@/lib/design/types';
import type { Board } from './board';
import { hoverRun, pressBeam, pressColumn, pressElectrical, pressRectangle, pressTechnical, pressWall } from './drawTools';
import { clientToWorld } from './geometry';
import { dropGesture, moveGesture } from './gestures';
import { hitTest } from './hitTest';
import { hoverOpening, hoverRailing, pressOpening, pressRailing, releaseRailing } from './openingTools';
import { hoverPaint, pressPaint } from './paintTool';
import { pressSelect } from './selectTool';
import { metresPerPx } from './snap';

interface Carry {
  carried: PlacedItem | null;
  setCarryAt: (at: { id: string; world: Vec2 }) => void;
  dropCarriedAt: (world: Vec2) => boolean;
}

/**
 * The canvas's pointer handlers. They decide whose the event is — the view's, the carried
 * piece's, the gesture's in progress or the tool's in hand — and pass it on. Plain closures
 * over the render's board, like handlers written in the component.
 */
export function useBoardPointer(board: Board, { carried, setCarryAt, dropCarriedAt }: Carry, readOnly: boolean) {
  const { tool } = board.hand;
  const { gestureRef, setGestureVersion, setGrabbing, hover, setHover, setPointerWorld, setGuides, draftWall, setDraftWall, draftBeam, setDraftBeam, draftRailing, setDraftRailing, setGhostOpening, setPaintHover } = board.sketch;
  const { canvasRef, transformRef, callbacks, spaceHeld, editedRef } = board.refs;

  const worldOf = (e: { clientX: number; clientY: number }): Vec2 => clientToWorld(canvasRef.current!, transformRef.current, e.clientX, e.clientY);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // A synthetic pointer (tests) has no capture; the drag still works while the pointer stays over the canvas.
    }
    const world = worldOf(e);
    const tr = transformRef.current;
    // Space, the middle button, and any press on a board that is only looked at slide the view
    // from the first pixel, whatever the tool.
    const wantsPan = readOnly || e.button === 1 || spaceHeld.current;
    if (wantsPan) {
      gestureRef.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, offsetX: tr.offsetX, offsetY: tr.offsetY, moved: true, onSheet: false };
      setGrabbing(true);
      return;
    }
    if (e.button !== 0) return;
    // A piece on the pointer: the click sets it down where it fits, and nothing else happens
    // on the board until it is down or given up.
    if (carried) {
      dropCarriedAt(world);
      return;
    }

    switch (tool) {
      case 'wall':
      case 'divider':
        return pressWall(board, world);
      case 'beam':
        return pressBeam(board, world);
      case 'room':
      case 'zone':
        return pressRectangle(board, world);
      case 'paint':
        return pressPaint(board, world);
      case 'railing':
        return pressRailing(board, world, e);
      case 'door':
      case 'window':
      case 'archway':
        return pressOpening(board, world, tool);
      case 'column':
        return pressColumn(board, world);
      case 'technical':
        return pressTechnical(board, world);
      case 'electrical':
        return pressElectrical(board, world);
      case 'select':
      default:
        return pressSelect(board, world, e);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const world = worldOf(e);
    const gesture = gestureRef.current;
    setPointerWorld(world);

    if (gesture) return moveGesture(board, gesture, world, e);

    // No gesture: the carried piece, else previews and hover.
    if (carried) {
      setCarryAt({ id: carried.id, world });
      return;
    }
    if (tool === 'paint') return hoverPaint(board, world);
    if (tool === 'wall' || tool === 'column' || tool === 'beam' || tool === 'divider') return hoverRun(board, world);
    if (tool === 'railing') return hoverRailing(board, world);
    if (tool === 'door' || tool === 'window' || tool === 'archway') return hoverOpening(board, world, tool);
    // A board only looked at hovers nothing: nothing on it answers the pointer.
    if (tool === 'select' && !readOnly) {
      const hit = hitTest(board, world, metresPerPx(board.refs), !!callbacks.current.onSplitRoom);
      if (hit.kind !== hover.kind || hit.id !== hover.id) setHover(hit);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'railing' && draftRailing?.started && draftRailing.pressed) return releaseRailing(board, draftRailing, worldOf(e), e);
    const gesture = gestureRef.current;
    gestureRef.current = null;
    setGuides([]);
    setGrabbing(false);
    if (!gesture) return;
    if (gesture.kind !== 'pan') editedRef.current = true;
    dropGesture(board, gesture);
    setGestureVersion((v) => v + 1);
  };

  const onDoubleClick = () => {
    if (draftWall) {
      setDraftWall(null);
      setGuides([]);
    }
  };

  const onContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    // A right click ends a wall run, like in CAD, and gives up a railing half drawn.
    if (draftWall) setDraftWall(null);
    if (draftBeam) setDraftBeam(null);
    if (draftRailing?.started) setDraftRailing(null);
    setGuides([]);
  };

  const onPointerLeave = () => {
    setPointerWorld(null);
    setPaintHover(null);
    if (!gestureRef.current) setHover({ kind: null });
    if ((tool === 'door' || tool === 'window' || tool === 'archway') && !gestureRef.current) setGhostOpening(null);
    if (tool === 'railing' && !draftRailing?.started) setDraftRailing(null);
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onDoubleClick, onContextMenu, onPointerLeave };
}
