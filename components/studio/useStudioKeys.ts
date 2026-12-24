'use client';

import { useEffect } from 'react';
import type { StudioView } from '@/components/design/StudioControls';
import type { usePlanGate } from '@/hooks/usePlan';
import type { DesignActions, DesignStore } from '@/store/designStore';

type Inputs = Pick<DesignStore, 'items' | 'selectedItemId' | 'selectedElement' | 'carryingItemId' | 'focusRoomId' | 'structureLocked'> & {
  view: StudioView;
  setView: (view: StudioView) => void;
  /** The two catalogue modals: an open one has the keyboard. */
  catalogBrowser: 'closed' | 'open' | 'minimized';
  finishCatalog: 'closed' | 'open' | 'minimized';
  rotateSelected: (steps: number) => void;
  /** Escape, in any view: the surface picked out and an armed fitting or technical point. */
  disarm: () => void;
  /** Escape, but on the board: every tool in hand. */
  putToolsDown: () => void;
  gate: ReturnType<typeof usePlanGate>['gate'];
  store: DesignActions;
};

/**
 * The studio's keys: R turns, M mirrors, Ctrl+Z/Y undo and redo, Ctrl+C/V copy and paste, Ctrl+D
 * duplicates, Delete removes, Escape clears, 1/2/3 switch the view. The 2D board handles
 * Delete and Escape itself.
 */
export function useStudioKeys({ items, selectedItemId, selectedElement, carryingItemId, focusRoomId, structureLocked, view, setView, catalogBrowser, finishCatalog, rotateSelected, disarm, putToolsDown, gate, store }: Inputs) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable)) return;
      // A catalogue modal has the keyboard while it is open: Delete there must not take the
      // selected piece out of the room behind it, and Escape is its own to close with.
      if (catalogBrowser === 'open' || finishCatalog === 'open') return;
      const code = event.code;
      if (event.metaKey || event.ctrlKey) {
        if (code === 'KeyZ' && !event.shiftKey) {
          event.preventDefault();
          store.undo();
        } else if (code === 'KeyY' || (code === 'KeyZ' && event.shiftKey)) {
          event.preventDefault();
          store.redo();
        } else if (code === 'KeyC' && selectedItemId) {
          event.preventDefault();
          store.copyItem(selectedItemId);
        } else if (code === 'KeyV') {
          event.preventDefault();
          if (gate('catalog')) store.pasteItem(focusRoomId);
        } else if (code === 'KeyD' && selectedItemId) {
          event.preventDefault();
          if (gate('catalog')) store.duplicateItem(selectedItemId, { carry: view !== 'walk' });
        }
        return;
      }
      if (code === 'Escape') {
        if (carryingItemId) store.cancelCarry();
        else {
          store.selectItem(null);
          store.selectElement(null);
        }
        // A fitting or a technical point armed for the next click is disarmed whatever the
        // view; the rest of the tools are the board's to put down while it is showing.
        disarm();
        if (view !== '2d') putToolsDown();
      } else if (code === 'KeyR' && selectedItemId) {
        event.preventDefault();
        rotateSelected(event.shiftKey ? -1 : 1);
      } else if (code === 'KeyM' && selectedItemId) {
        event.preventDefault();
        if (gate('moveFurniture')) store.mirrorItem(selectedItemId);
      } else if ((code === 'Delete' || code === 'Backspace') && view !== '2d') {
        if (selectedItemId) {
          const item = items.find((i) => i.id === selectedItemId);
          if (item && !item.locked && gate('catalog')) store.removeItem(selectedItemId);
        } else if (selectedElement) {
          const structural = selectedElement.kind === 'wall' || selectedElement.kind === 'opening' || selectedElement.kind === 'column' || selectedElement.kind === 'beam';
          if (structural && structureLocked) return;
          if (selectedElement.kind === 'wall') {
            if (selectedElement.ids && selectedElement.ids.length > 1) store.removeWalls(selectedElement.ids);
            else store.removeWall(selectedElement.id);
          }
          if (selectedElement.kind === 'opening') store.removeOpening(selectedElement.roomId, selectedElement.id);
          if (selectedElement.kind === 'column') store.removeColumn(selectedElement.id);
          if (selectedElement.kind === 'beam') store.removeBeam(selectedElement.id);
          if (selectedElement.kind === 'electrical') store.removeElectricalPoint(selectedElement.id);
          if (selectedElement.kind === 'zone' && gate('catalog')) store.removeFinishZone(selectedElement.roomId, selectedElement.id);
        }
      } else if (code === 'Digit1') setView('2d');
      else if (code === 'Digit2') setView('3d');
      else if (code === 'Digit3') setView('walk');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rotateSelected, selectedItemId, selectedElement, carryingItemId, store, focusRoomId, items, structureLocked, view, setView, disarm, putToolsDown, catalogBrowser, finishCatalog, gate]);
}
