'use client';

import { useEffect } from 'react';
import type { BoardRefs } from './board';
import type { Sketch } from './useSketch';

/** How far one press of W/A/S/D (or an arrow) slides the sheet. */
const PAN_STEP_PX = 60;
const PAN_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [1, 0],
  ArrowLeft: [1, 0],
  KeyD: [-1, 0],
  ArrowRight: [-1, 0],
};

/** Space pans, shift frees the angle, Escape ends a run or clears the selection, Delete deletes. */
export function useBoardKeys(sketch: Sketch, refs: BoardRefs, redraw: () => void): void {
  const { draftWall, setDraftWall, draftBeam, setDraftBeam, draftRailing, setDraftRailing, setGuides } = sketch;
  const { transformRef, callbacks, spaceHeld, shiftHeld, userAdjustedRef } = refs;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable)) return;
      // A dialog over the board keeps its keys: Space presses its button rather than panning,
      // and Delete does not take the point selected behind it.
      if (target instanceof HTMLElement && target.closest('[role="dialog"]')) return;
      if (e.code === 'Space') {
        spaceHeld.current = true;
        e.preventDefault();
      }
      if (e.key === 'Shift') shiftHeld.current = true;
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        if (e.code === 'KeyZ' && callbacks.current.onUndo) {
          e.preventDefault();
          if (e.shiftKey) callbacks.current.onRedo?.();
          else callbacks.current.onUndo();
        } else if (e.code === 'KeyY' && callbacks.current.onRedo) {
          e.preventDefault();
          callbacks.current.onRedo();
        }
        return;
      }
      if (e.code === 'Escape') {
        if (draftWall || draftBeam || draftRailing?.started) {
          setDraftWall(null);
          setDraftBeam(null);
          setDraftRailing(null);
          setGuides([]);
        } else if (!callbacks.current.carryingItemId) {
          // A piece on the pointer is the page's to give up (`cancelCarry`); the board says
          // nothing then, so a swap that came back keeps its selection.
          callbacks.current.onSelect(null);
          callbacks.current.onSelectItem?.(null);
          callbacks.current.onEscape?.();
        }
      }
      if ((e.code === 'Delete' || e.code === 'Backspace') && !e.metaKey && !e.ctrlKey) {
        callbacks.current.onDelete?.();
      }
      if (e.code === 'Enter' && draftWall) {
        setDraftWall(null);
        setGuides([]);
      }
      // WASD and the arrows slide the sheet, the same keys the 3D view uses — matched on
      // `code`, because on a Georgian layout W types წ and D types დ.
      const step = PAN_STEP_PX * (e.shiftKey ? 2.5 : 1);
      const pan = PAN_KEYS[e.code];
      if (pan) {
        e.preventDefault();
        const tr = transformRef.current;
        transformRef.current = { ...tr, offsetX: tr.offsetX + pan[0] * step, offsetY: tr.offsetY + pan[1] * step };
        userAdjustedRef.current = true;
        redraw();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeld.current = false;
      if (e.key === 'Shift') shiftHeld.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [draftWall, draftBeam, draftRailing, setDraftWall, setDraftBeam, setDraftRailing, setGuides, transformRef, callbacks, spaceHeld, shiftHeld, userAdjustedRef, redraw]);
}
