'use client';

import { useEffect } from 'react';
import type { DesignScene, ElectricalPoint, FloorPlan } from '@/lib/design/types';
import { moveCarried, releaseCarried } from './drag/carry';
import { moveDecorDrag, releaseDecorDrag } from './drag/decor';
import { moveItemDrag, releaseItemDrag } from './drag/item';
import { moveOpeningDrag, releaseOpeningDrag } from './drag/opening';
import { movePointDrag, releasePointDrag } from './drag/point';
import { moveShowerDrag, releaseShowerDrag } from './drag/shower';
import { moveWallDrag, releaseWallDrag } from './drag/structure';
import { releaseSurfacePress } from './drag/surface';
import type { DragContext, DragRefs } from './drag/state';
import type { usePaintGlow } from './usePaintGlow';
import type { Outlines } from './useOutlines';
import type { PointerTargets } from './usePointerTargets';
import type { SceneGroups } from './useSceneGroups';
import type { Callbacks, EditModes, SceneView, Viewer3DProps } from './types';

interface DragLoopInput {
  view: SceneView;
  groups: SceneGroups;
  targets: PointerTargets;
  drags: DragRefs;
  modes: Pick<EditModes, 'walking' | 'finishing'>;
  callbacks: React.RefObject<Callbacks>;
  setDragging: (dragging: boolean) => void;
  outlines: Outlines;
  showPaintGlow: ReturnType<typeof usePaintGlow>['showPaintGlow'];
  plan: FloorPlan;
  scene: DesignScene;
  electrical: ElectricalPoint[];
  paintScope: Viewer3DProps['paintScope'];
}

/**
 * The drag itself runs on native listeners rather than R3F events.
 *
 * The moment you drag faster than the object follows, the pointer leaves its geometry and
 * R3F stops delivering moves for it. Listening on the canvas keeps the drag alive wherever
 * the pointer goes.
 */
export function useDragLoop({ view, groups, targets, drags, modes, callbacks, setDragging, outlines, showPaintGlow, plan, scene, electrical, paintScope }: DragLoopInput): void {
  const { gl, camera, threeScene, orbitRef, invalidate, moveFrame } = view;
  const { joinery, itemsGroup, decorHandles, showerHandles } = groups;
  const { floorPoint, hangTargetAt, paintTargetAt } = targets;
  const { walking, finishing } = modes;

  useEffect(() => {
    const canvas = gl.domElement;
    const { dragRef, carryRef, carryUpdateRef, openingDragRef, decorDragRef, showerDragRef, surfacePressRef, wallDragRef, pointDragRef } = drags;
    const ctx: DragContext = { canvas, camera, threeScene, orbitRef, invalidate, moveFrame, drags, callbacks, setDragging, outlines, plan, items: scene.items, decor: scene.decor, joinery, electrical, itemsGroup, decorHandles, showerHandles, floorPoint, hangTargetAt };

    carryUpdateRef.current = (clientX, clientY) => {
      const carry = carryRef.current;
      if (!carry) return;
      moveCarried(carry, clientX, clientY, ctx);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (carryRef.current && !walking) {
        carryUpdateRef.current?.(event.clientX, event.clientY);
        return;
      }
      // Painting: the tile or strip under the pointer lights up (not while the view is being turned).
      if (paintScope && finishing && !walking) showPaintGlow(event.buttons === 0 ? paintTargetAt(event.clientX, event.clientY) : null);
      const wd = wallDragRef.current;
      if (wd) {
        if (!walking) moveWallDrag(wd, event, ctx);
        return;
      }
      const pd = pointDragRef.current;
      if (pd) {
        if (!walking) movePointDrag(pd, event, ctx);
        return;
      }
      const sd = showerDragRef.current;
      if (sd) {
        if (!walking) moveShowerDrag(sd, event, ctx);
        return;
      }
      const dd = decorDragRef.current;
      if (dd) {
        if (!walking) moveDecorDrag(dd, event, ctx);
        return;
      }
      const od = openingDragRef.current;
      if (od) {
        if (!walking) moveOpeningDrag(od, event, ctx);
        return;
      }
      const drag = dragRef.current;
      if (!drag) return;
      // Inside the flat, dragging the view takes priority over dragging furniture.
      if (walking) return;
      moveItemDrag(drag, event, ctx);
    };

    const onPointerUp = (event: PointerEvent) => {
      const sd = showerDragRef.current;
      if (sd) {
        showerDragRef.current = null;
        releaseShowerDrag(sd, ctx);
        return;
      }
      const dd = decorDragRef.current;
      if (dd) {
        decorDragRef.current = null;
        releaseDecorDrag(dd, ctx);
        return;
      }
      const wd = wallDragRef.current;
      if (wd) {
        wallDragRef.current = null;
        releaseWallDrag(wd, ctx);
        return;
      }
      const pd = pointDragRef.current;
      if (pd) {
        pointDragRef.current = null;
        releasePointDrag(pd, ctx);
        return;
      }

      const carry = carryRef.current;
      if (carry) {
        releaseCarried(carry, event, ctx);
        return;
      }

      const od = openingDragRef.current;
      openingDragRef.current = null;
      if (od) {
        releaseOpeningDrag(od, ctx);
        return;
      }

      const press = surfacePressRef.current;
      surfacePressRef.current = null;
      if (press) releaseSurfacePress(press, event, ctx);

      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      releaseItemDrag(drag, ctx);
    };

    const onPointerLeave = () => showPaintGlow(null);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [gl, camera, walking, plan, scene.items, scene.decor, joinery, electrical, floorPoint, hangTargetAt, outlines, itemsGroup, threeScene, paintScope, finishing, paintTargetAt, showPaintGlow, invalidate, moveFrame, decorHandles, showerHandles, orbitRef, drags, callbacks, setDragging]);
}
