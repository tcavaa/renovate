'use client';

/**
 * The finishes category's state, shared by its tray, the finishes catalogue and both views: the
 * surface and where a pick goes, the brush, the floor or wall picked out — and what follows from
 * them for the shelf (the room it applies to, what that surface has now, the options).
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { fill } from '@/lib/admin/list';
import { useT } from '@/lib/i18n/client';
import { formatM2L } from '@/lib/i18n/labels';
import { finishOptions, initialFinishBrowserState, type FinishBrowserState } from '@/lib/design/finishes/finishBrowser';
import type { PaintTarget } from '@/lib/design/finishes/paint';
import { isStyleFinish } from '@/lib/design/finishes/surfaces';
import { isTrimSurface, trimFor, trimLengthM } from '@/lib/design/finishes/trims';
import { isBaseFinish, wallEdgeAreaM2 } from '@/lib/design/finishes/zones';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { StudioView } from '@/components/design/StudioControls';
import type { usePlanGate } from '@/hooks/usePlan';
import type { DesignActions, DesignStore } from '@/store/designStore';
import type { StudioCategory } from './BuildBar';
import { firstFinishScope, isPaintScope, type FinishScope, type FinishSurface } from './Trays';

type SurfaceSelection = { roomId: string; surface: 'floor' | 'wall'; wallIndex?: number } | null;

type Inputs = Pick<DesignStore, 'plan' | 'finishes' | 'styleId' | 'focusRoomId'> & {
  products: CatalogProduct[];
  view: StudioView;
  /** The open category, readable from the viewer's long-lived callbacks. */
  categoryRef: RefObject<StudioCategory>;
  /** Unfolds the tray: a surface picked out or painted shows its shelf. */
  setTrayOpen: (open: boolean) => void;
  gate: ReturnType<typeof usePlanGate>['gate'];
  store: DesignActions;
};

export function useStudioFinishes({ plan, finishes, styleId, focusRoomId, products, view, categoryRef, setTrayOpen, gate, store }: Inputs) {
  const t = useT();
  const rooms = plan?.rooms ?? [];
  // The first chip of each surface is the smallest piece — a square metre — and that is what the brush opens on.
  const [finishScopeState, setFinishScope] = useState<FinishScope>('cell');
  const [finishSurface, setFinishSurface] = useState<FinishSurface>('floor');
  // A square metre of wall needs the height of the click, which the board has not: while
  // the board is the view the brush is the metre-wide strip (the chip stands disabled and
  // says why), and the square metre is back the moment the 3D view is.
  const finishScope: FinishScope = view === '2d' && finishScopeState === 'patch' ? 'strip' : finishScopeState;
  /**
   * The brush of the two painting scopes: the product a click on a floor tile or a wall
   * strip lays down. `null` is the style's default — the eraser — and `undefined` an empty
   * brush, which paints nothing until a swatch is picked.
   */
  const [brush, setBrush] = useState<CatalogProduct | null | undefined>(undefined);
  const [selectedSurface, setSelectedSurface] = useState<SurfaceSelection>(null);
  // A floor or wall picked out belongs to the room in focus when it was picked. Another room
  // in focus — or the whole flat — lets go of it: kept, "every room" went on laying the pick
  // in the room clicked before, and only there. Followed while rendering, as React asks; a
  // click that brings its own room into focus keeps the surface it picked.
  const [surfaceFocus, setSurfaceFocus] = useState(focusRoomId);
  if (surfaceFocus !== focusRoomId) {
    setSurfaceFocus(focusRoomId);
    if (selectedSurface && selectedSurface.roomId !== focusRoomId) setSelectedSurface(null);
  }
  // The finishes catalogue: shut, open, or folded to a chip while its pick is laid or painted.
  const [finishCatalog, setFinishCatalog] = useState<'closed' | 'open' | 'minimized'>('closed');
  const [finishCatalogState, setFinishCatalogState] = useState<FinishBrowserState>(initialFinishBrowserState);
  const [finishCatalogLast, setFinishCatalogLast] = useState<CatalogProduct | null>(null);

  // A tap on a floor or a wall chooses the surface the finishes tray applies to — in the
  // finishes category only. Elsewhere the floor and the walls are just the room.
  const onSelectSurface = useCallback(
    (sel: SurfaceSelection) => {
      if (categoryRef.current !== 'finishes') return;
      setSelectedSurface(sel);
      if (sel) {
        store.selectItem(null);
        store.selectElement(null);
        setFinishSurface(sel.surface);
        setFinishScope(firstFinishScope(sel.surface));
        setTrayOpen(true);
      }
    },
    [store, categoryRef, setTrayOpen]
  );
  // A click with the brush: the tile or the strip takes what is in it. An empty brush paints
  // nothing; the tray says to pick a material first.
  const brushRef = useRef(brush);
  useEffect(() => {
    brushRef.current = brush;
  }, [brush]);
  const onPaint = useCallback(
    (target: PaintTarget) => {
      if (categoryRef.current !== 'finishes') return;
      setTrayOpen(true);
      if (brushRef.current === undefined) return;
      if (!gate('catalog')) return;
      store.paintSurface(target, brushRef.current);
    },
    [store, gate, categoryRef, setTrayOpen]
  );

  /**
   * Finish picks go where the scope says: the room, one wall, half the floor, a drawn zone —
   * or, in the two painting scopes, into the brush, to be laid down a click at a time.
   */
  const pickFinish = (surface: FinishSurface, product: CatalogProduct | null) => {
    if (!gate('catalog')) return;
    if (isPaintScope(finishScope)) {
      setBrush(product);
      return;
    }
    const roomId = selectedSurface?.roomId ?? focusRoomId;
    const room = roomId ? rooms.find((r) => r.id === roomId) : null;
    // "The style's own" is a product too, where the catalogue has it: tiles in a bathroom.
    if (!room) {
      store.setFinish(rooms.map((r) => r.id), surface, product, products);
      return;
    }
    if (surface === 'wall' && finishScope === 'wall' && selectedSurface?.wallIndex != null) {
      store.setWallFinish(room.id, selectedSurface.wallIndex, product);
      return;
    }
    store.setFinish([room.id], surface, product, products);
  };

  /**
   * What is being finished, from the tray's tabs or the catalogue's. The brush goes with the
   * surface (a floor laminate does not paint a wall), and each surface opens on its first
   * chip, the smallest piece; a moulding has only the room.
   */
  const chooseFinishSurface = (surface: FinishSurface) => {
    setFinishSurface(surface);
    setFinishScope(firstFinishScope(surface));
    setBrush(undefined);
  };

  /**
   * A finish picked in the catalogue does what its swatch on the shelf does — the brush in a
   * painting scope, laid on the room or the wall otherwise — and the modal folds to a chip so
   * the room is in view to paint or to look at.
   */
  const pickFromFinishCatalog = (product: CatalogProduct) => {
    if (!gate('catalog')) return;
    pickFinish(finishSurface, product);
    setFinishCatalogLast(product);
    setFinishCatalog('minimized');
    setTrayOpen(true);
  };

  // The finishes shelf: the room it applies to, what that surface has now, and the options.
  const finishRoom = rooms.find((r) => r.id === (selectedSurface?.roomId ?? focusRoomId)) ?? null;
  const trimSurface = isTrimSurface(finishSurface) ? finishSurface : null;
  const finishShelfOptions = finishOptions(products, finishSurface, finishRoom, styleId);
  // The style's own finish — a product too, the one its look is — is the "style default" swatch.
  const baseFinishId = (roomId: string) => {
    const base = trimSurface ? trimFor(finishes, roomId, trimSurface) : finishes.find((f) => f.roomId === roomId && f.surface === finishSurface && isBaseFinish(f));
    return base && !isStyleFinish(base) ? (base.product?.productId ?? null) : null;
  };
  const painting = isPaintScope(finishScope);
  const currentFinishId: number | null | 'mixed' | undefined = (() => {
    // While painting, the shelf shows what is in the brush.
    if (painting) return brush === undefined ? undefined : (brush?.id ?? null);
    if (!finishRoom) {
      const ids = rooms.map((r) => baseFinishId(r.id));
      return ids.every((id) => id === ids[0]) ? (ids[0] ?? null) : 'mixed';
    }
    if (finishSurface === 'wall' && finishScope === 'wall' && selectedSurface?.wallIndex != null) {
      return finishes.find((f) => f.roomId === finishRoom.id && f.surface === 'wall' && f.wallIndex === selectedSurface.wallIndex)?.product?.productId ?? baseFinishId(finishRoom.id);
    }
    return baseFinishId(finishRoom.id);
  })();
  const canClearPartial = !!finishRoom && !trimSurface && finishes.some((f) => f.roomId === finishRoom.id && f.surface === finishSurface && !isBaseFinish(f));
  const hasSelectedWall = selectedSurface?.surface === 'wall' && selectedSurface.wallIndex != null;
  const finishArea = painting
    ? null
    : finishRoom && trimSurface
      ? `${trimLengthM(finishRoom, trimSurface)} ${t.design.finishPerM}`
      : finishRoom
    ? finishSurface === 'wall' && finishScope === 'wall' && selectedSurface?.wallIndex != null
      ? `${fill(t.build.wallN, { n: selectedSurface.wallIndex + 1 })} · ${formatM2L(t, wallEdgeAreaM2(finishRoom, selectedSurface.wallIndex))}`
      : finishSurface === 'floor'
        ? formatM2L(t, finishRoom.areaM2)
        : null
    : null;

  return {
    finishSurface,
    finishScope,
    setFinishScope,
    setBrush,
    setSelectedSurface,
    onSelectSurface,
    onPaint,
    pickFinish,
    chooseFinishSurface,
    finishCatalog,
    setFinishCatalog,
    finishCatalogState,
    setFinishCatalogState,
    finishCatalogLast,
    pickFromFinishCatalog,
    finishRoom,
    trimSurface,
    finishShelfOptions,
    painting,
    currentFinishId,
    canClearPartial,
    hasSelectedWall,
    finishArea,
  };
}
