'use client';

import type { ThreeEvent } from '@react-three/fiber';
import type { SceneUserData } from '@/lib/design3d/buildScene';
import { pressDecor, pressDecorHandle } from './drag/decor';
import { pressItem } from './drag/item';
import { pressOpening } from './drag/opening';
import { pressFitting } from './drag/point';
import { pressShowerHandle } from './drag/shower';
import { pressStructure } from './drag/structure';
import { pressSurface } from './drag/surface';
import type { PressContext } from './drag/state';
import type { Viewer3DProps } from './types';

/**
 * Resolves the nearest thing under the pointer.
 *
 * R3F calls a handler once for *every* object the ray passes through, nearest first, so
 * without stopping propagation the last call — the wall behind the sofa — would be the one
 * that stuck.
 */
const pick = (event: ThreeEvent<PointerEvent>): SceneUserData | null => {
  event.stopPropagation();
  const data = event.object.userData as SceneUserData | undefined;
  return data?.pickKind ? data : null;
};

interface PointerHandlersInput extends PressContext {
  readOnly: boolean;
  selectedElement: Viewer3DProps['selectedElement'];
  hoveredId: string | null;
  setHoveredId: (id: string | null) => void;
  onHoverItem: Viewer3DProps['onHoverItem'];
}

/**
 * The R3F handlers of the group that holds the flat: hovering, and the press each kind of thing
 * answers. What follows a press is `useDragLoop`'s.
 */
export function usePointerHandlers({ readOnly, selectedElement, hoveredId, setHoveredId, onHoverItem, ...press }: PointerHandlersInput) {
  const { view, groups, targets, drags, modes, callbacks, paintScope } = press;
  const { gl } = view;
  const { itemsById } = groups;
  const { shellHitAt } = targets;
  const { dragRef, carryRef, carryUpdateRef, openingDragRef, decorDragRef, showerDragRef, surfacePressRef } = drags;
  const { walking, editingOpenings, building, wiring, finishing, structureLocked } = modes;

  const handleMove = (event: ThreeEvent<PointerEvent>) => {
    if (readOnly) return; // nothing to point at in a view that only looks
    if (carryRef.current) return; // the carried item owns the pointer
    if (dragRef.current?.moved || decorDragRef.current?.moved || showerDragRef.current?.moved) return; // the drag loop owns the pointer

    const data = pick(event);
    if (data?.pickKind === 'decor-handle') {
      gl.domElement.style.cursor = data.handle === 'top' || data.handle === 'bottom' ? 'ns-resize' : 'ew-resize';
      return;
    }
    if (data?.pickKind === 'shower-handle') {
      gl.domElement.style.cursor = data.showerHandle === 'top' ? 'ns-resize' : 'ew-resize';
      return;
    }
    // The selected decor piece is moved by its body.
    if (data?.pickKind === 'decor' && data.decorId && selectedElement?.kind === 'decor' && selectedElement.id === data.decorId && !building && !wiring && !finishing && !walking) {
      gl.domElement.style.cursor = 'move';
      return;
    }
    if (building) {
      const structural = data?.pickKind === 'wall' || data?.pickKind === 'column' || data?.pickKind === 'beam' || data?.pickKind === 'opening' || (data?.pickKind === 'surface' && data.surface === 'wall' && !!data.wallId);
      gl.domElement.style.cursor = structural ? (structureLocked ? 'pointer' : 'move') : 'default';
      if (hoveredId) {
        setHoveredId(null);
        onHoverItem?.(null, null);
      }
      return;
    }
    if (wiring || (data?.pickKind === 'electrical' && !building && !finishing)) {
      gl.domElement.style.cursor = data?.pickKind === 'electrical' ? 'move' : 'default';
      if (hoveredId) {
        setHoveredId(null);
        onHoverItem?.(null, null);
      }
      return;
    }
    if (editingOpenings) {
      gl.domElement.style.cursor = data?.pickKind === 'opening' ? 'ew-resize' : 'default';
      if (hoveredId) {
        setHoveredId(null);
        onHoverItem?.(null, null);
      }
      return;
    }
    if (finishing) {
      // Only the room itself answers while it is being painted; the furniture is looked through.
      gl.domElement.style.cursor = shellHitAt(event.clientX, event.clientY) ? (paintScope ? 'crosshair' : 'pointer') : 'default';
      if (hoveredId) {
        setHoveredId(null);
        onHoverItem?.(null, null);
      }
      return;
    }
    const itemId = data?.pickKind === 'item' ? (data.itemId ?? null) : null;

    if (itemId !== hoveredId) {
      setHoveredId(itemId);
      gl.domElement.style.cursor = itemId && !walking ? 'grab' : 'default';
      const item = itemId ? (itemsById.get(itemId) ?? null) : null;
      onHoverItem?.(item, item ? { x: event.clientX, y: event.clientY } : null);
    } else if (itemId) {
      onHoverItem?.(itemsById.get(itemId) ?? null, { x: event.clientX, y: event.clientY });
    }
  };

  const handleOut = () => {
    if (carryRef.current || dragRef.current?.moved) return;
    setHoveredId(null);
    gl.domElement.style.cursor = 'default';
    onHoverItem?.(null, null);
  };

  /**
   * A press starts a *potential* drag.
   *
   * Whether it becomes a drag or a selection is decided on release, by how far the pointer
   * travelled. OrbitControls captures the pointer so waiting for a click event is not
   * reliable, and committing to a drag immediately would make the scene impossible to orbit.
   */
  const handleDown = (event: ThreeEvent<PointerEvent>) => {
    // Only the camera answers in a view that only looks; the press goes to the controls.
    if (readOnly) return;
    if (carryRef.current) {
      // A press while carrying is a candidate "set it down here"; decided on release.
      carryRef.current.pressX = event.clientX;
      carryRef.current.pressY = event.clientY;
      carryUpdateRef.current?.(event.clientX, event.clientY);
      dragRef.current = null;
      surfacePressRef.current = null;
      return;
    }
    const data = pick(event);

    // A selected shower's arrow: a press starts resizing its tray across the floor, or its glass up.
    if (data?.pickKind === 'shower-handle' && data.itemId && data.showerHandle) {
      pressShowerHandle(event, data.itemId, data.showerHandle, press);
      return;
    }

    // A selected decor piece's arrow: a press starts resizing it, along its wall or up it.
    if (data?.pickKind === 'decor-handle' && data.decorId && data.handle) {
      pressDecorHandle(event, data.decorId, data.handle, press);
      return;
    }

    // Finishes: the pointer sees floors, walls and zones and nothing else (`pressSurface`).
    if (finishing) {
      pressSurface(event, press);
      return;
    }

    // Build mode: walls, columns and beams are picked, and dragged when unlocked.
    if (building && data && (data.pickKind === 'wall' || data.pickKind === 'column' || data.pickKind === 'beam' || (data.pickKind === 'surface' && data.surface === 'wall' && data.wallId))) {
      pressStructure(event, data, press);
      return;
    }

    // Sockets and lights: picked in any mode, dragged in electrical mode.
    if (data?.pickKind === 'electrical' && data.electricalId) {
      pressFitting(event, data.electricalId, press);
      return;
    }

    // A custom decor piece: picked to open its card (materials, colours, its light line).
    if (data?.pickKind === 'decor' && data.decorId && !building && !wiring && !finishing) {
      pressDecor(event, data.decorId, press);
      return;
    }

    // A radiator: picked like a fitting; it is moved on the plan, its card counts its sections.
    if (data?.pickKind === 'technical' && data.technicalId) {
      dragRef.current = null;
      surfacePressRef.current = null;
      openingDragRef.current = null;
      callbacks.current.onSelectElement?.({ kind: 'technical', id: data.technicalId });
      return;
    }

    // A floor zone with its own finish.
    if (data?.pickKind === 'zone' && data.zoneId && data.roomId) {
      dragRef.current = null;
      surfacePressRef.current = null;
      callbacks.current.onSelectElement?.({ kind: 'zone', id: data.zoneId, roomId: data.roomId });
      return;
    }

    if (editingOpenings) {
      dragRef.current = null;
      surfacePressRef.current = null;
      if (data?.pickKind !== 'opening' || !data.openingId) {
        openingDragRef.current = null;
        if (!building) return;
      }
      if (data?.pickKind === 'opening' && data.openingId) {
        pressOpening(event, data.openingId, data.roomId, press);
        return;
      }
      if (!building) return;
    }
    const itemId = data?.pickKind === 'item' ? data.itemId : null;
    if (!itemId) {
      dragRef.current = null;
      surfacePressRef.current =
        data?.pickKind === 'surface' && data.roomId && (data.surface === 'floor' || data.surface === 'wall')
          ? { roomId: data.roomId, surface: data.surface, wallIndex: data.wallIndex, x: event.clientX, y: event.clientY }
          : null;
      return;
    }
    pressItem(event, itemId, press);
  };

  return { handleMove, handleOut, handleDown };
}
