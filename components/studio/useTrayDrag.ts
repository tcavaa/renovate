'use client';

/**
 * Carrying: a product off the shelf on the pointer, and what is dragged from a tray over the
 * canvas — a product rides on the pointer from the moment the drag starts, a fitting shows its
 * ghost on the nearest wall — until it is dropped or the drag ends off the canvas.
 */

import { useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n/client';
import type { ElectricalKind } from '@/lib/design/types';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { StudioView } from '@/components/design/StudioControls';
import type { ViewerApi } from '@/components/design/Viewer3D';
import type { PlanEditorApi } from '@/components/plan/PlanEditor';
import type { usePlanGate } from '@/hooks/usePlan';
import type { DesignActions, DesignStore } from '@/store/designStore';
import { FURNITURE_DRAG_TYPE } from './FurnitureTray';
import { ELECTRICAL_DRAG_TYPE } from './Trays';

type Inputs = Pick<DesignStore, 'carryingItemId' | 'focusRoomId'> & {
  products: CatalogProduct[];
  view: StudioView;
  viewerApi: ViewerApi | null;
  planApi: PlanEditorApi | null;
  canCatalog: boolean;
  gate: ReturnType<typeof usePlanGate>['gate'];
  /** Says over the canvas why something was not placed. */
  setRefused: (reason: string) => void;
  store: DesignActions;
};

export function useTrayDrag({ carryingItemId, focusRoomId, products, view, viewerApi, planApi, canCatalog, gate, setRefused, store }: Inputs) {
  const t = useT();
  /** What is being dragged from a tray right now, so the view can show it under the pointer. */
  const [draggingKind, setDraggingKind] = useState<ElectricalKind | null>(null);
  /** The dragged product has been put on the pointer in 3D (a carry the drop or the drag's end resolves). */
  const dragCarry = useRef(false);
  /** A product dropped before the viewer carried it: where it landed, applied once it does. */
  const pendingDrop = useRef<{ x: number; y: number } | null>(null);

  // The 3D view and the 2D board both carry; the walk-through has no pointer to carry on, so
  // entering it with a piece still on the pointer gives the piece up the way Escape does — an
  // added one goes, a swap that found no room is the old sofa again.
  useEffect(() => {
    if (view === 'walk' && carryingItemId) store.cancelCarry();
  }, [view, carryingItemId, store]);

  // A product dropped before the view carried it is set down where it was dropped as soon
  // as the carry exists.
  useEffect(() => {
    const drop = pendingDrop.current;
    const target = view === '3d' ? viewerApi : view === '2d' ? planApi : null;
    if (!carryingItemId || !drop || !target) return;
    pendingDrop.current = null;
    target.dropCarriedAt(drop.x, drop.y);
  }, [carryingItemId, viewerApi, planApi, view]);

  const endDragCarry = () => {
    if (dragCarry.current) {
      dragCarry.current = false;
      store.cancelCarry();
    }
  };

  /**
   * A tile clicked on the shelf: the product goes on the pointer (`beginAdd`), in the 3D
   * view and on the 2D board alike, and a click sets it down where it fits. It used to be
   * stood in the room by itself on the board, wherever the layout found a spot, which read
   * as the shelf placing furniture on its own.
   */
  const pickProduct = (product: CatalogProduct): boolean => view !== 'walk' && gate('catalog') && store.beginAdd(product, focusRoomId) !== null;

  /**
   * A tile picked up on the shelf: the product is put on the pointer at once (`beginAdd`) —
   * the tile's own picture is not dragged — and the model, or its footprint on the board,
   * follows the drag until it is dropped or the drag ends off the canvas.
   */
  const onDragProduct = (product: CatalogProduct | null) => {
    if (!product) {
      endDragCarry();
      return;
    }
    if (view === 'walk' || (view === '3d' && !viewerApi) || (view === '2d' && !planApi)) return;
    if (!gate('catalog')) return;
    if (store.beginAdd(product, focusRoomId) !== null) dragCarry.current = true;
  };

  /**
   * Dragging from a tray over the view: a carried product follows the pointer; a fitting
   * shows a ghost snapped to the nearest wall. Leaving the view takes the ghost away.
   */
  const onDragOver = (event: React.DragEvent) => {
    const types = event.dataTransfer.types;
    if (types.includes(FURNITURE_DRAG_TYPE)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (dragCarry.current) {
        if (view === '3d') viewerApi?.moveCarriedTo(event.clientX, event.clientY);
        else if (view === '2d') planApi?.moveCarriedTo(event.clientX, event.clientY);
      }
      return;
    }
    if (types.includes(ELECTRICAL_DRAG_TYPE)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (view === '3d' && viewerApi && draggingKind) viewerApi.previewElectricalAt(draggingKind, event.clientX, event.clientY);
    }
  };
  const onDragLeave = (event: React.DragEvent) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    viewerApi?.clearElectricalPreview();
  };

  /** A product or a fitting dragged from a tray and let go over the canvas. */
  const onDrop = (event: React.DragEvent) => {
    const kind = event.dataTransfer.getData(ELECTRICAL_DRAG_TYPE) as ElectricalKind | '';
    if (kind) {
      event.preventDefault();
      viewerApi?.clearElectricalPreview();
      const at = view === '3d' ? viewerApi?.fixtureSpotAt(kind, event.clientX, event.clientY) : null;
      if (at) {
        const id = store.addElectricalPoint(kind, at.position, at.roomId, products);
        if (id) store.selectElement({ kind: 'electrical', id });
      } else setRefused(t.build.fittingRefused);
      return;
    }
    const raw = event.dataTransfer.getData(FURNITURE_DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    const product = products.find((p) => p.id === Number(raw));
    if (!product || !canCatalog) return;
    const target = view === '3d' ? viewerApi : view === '2d' ? planApi : null;
    if (!target) return;
    if (dragCarry.current) {
      // Already on the pointer: set it down here. A spot that does not fit leaves it on the
      // pointer, outlined red, for the person to move.
      dragCarry.current = false;
      target.dropCarriedAt(event.clientX, event.clientY);
      return;
    }
    const at = view === '3d' && viewerApi ? viewerApi.floorPointAt(event.clientX, event.clientY) : null;
    pendingDrop.current = { x: event.clientX, y: event.clientY };
    if (store.beginAdd(product, at?.roomId ?? focusRoomId ?? null) === null) pendingDrop.current = null;
  };

  /** A fitting's tile picked up in the electric tray, or let go of (`null`). */
  const onDragKind = (kind: ElectricalKind | null) => {
    setDraggingKind(kind);
    if (!kind) viewerApi?.clearElectricalPreview();
  };

  return { pickProduct, onDragProduct, onDragKind, onDragOver, onDragLeave, onDrop };
}
