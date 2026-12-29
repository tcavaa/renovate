'use client';

/**
 * The plan editor's view: framing the plan or what is selected, the buttons' and the wheel's zoom,
 * and what a resize of the canvas does to it. The transform itself is a ref (`transformRef`),
 * so sliding the sheet re-renders nothing but the canvas's own component.
 */

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { openingWorldPoint } from '@/lib/design/plan/openings';
import type { Vec2 } from '@/lib/design/types';
import type { BoardInsets } from '../PlanEditor';
import type { BoardElements, BoardRefs } from './board';
import type { CarryPose } from './geometry';

const NO_INSETS: BoardInsets = { top: 0, right: 0, bottom: 0, left: 0 };

interface BoardViewOptions {
  elements: BoardElements;
  selectedRoomId: string | null;
  selectedItemId: string | null;
  fitKey: unknown;
  /** The `fitKey` the view was last fitted for. */
  fittedRef: RefObject<unknown>;
  refs: BoardRefs;
  redraw: () => void;
}

/** Fits the view to the plan whenever `fitKey` changes, and hands back the two ways of framing it. */
export function useBoardView({ elements, selectedRoomId, selectedItemId, fitKey, fittedRef, refs, redraw }: BoardViewOptions): { fitView: () => void; focusView: () => void } {
  const { plan, walls, columns, beams, technical, electrical, items, layers, selection } = elements;
  const { canvasRef, transformRef, callbacks, userAdjustedRef } = refs;

  /** Frames these points with the margin the chains need; the whole plan when none are given. */
  const frame = useCallback((only?: Vec2[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const points = only ?? [...plan.rooms.flatMap((r) => r.polygon), ...walls.flatMap((w) => [w.a, w.b])];
    // What floats over the sheet is taken off it first: the plan is framed in what is left.
    const cover = callbacks.current.fitInsets?.() ?? NO_INSETS;
    const width = Math.max(1, canvas.clientWidth - cover.left - cover.right);
    const height = Math.max(1, canvas.clientHeight - cover.top - cover.bottom);
    if (points.length === 0) {
      // A blank sheet shows room for a flat of about a hundred square metres — sixteen by
      // ten metres at most — with the origin a metre in from the top left corner, where the
      // first wall usually starts. Zooming in and out is the person's, not the plan's.
      const scale = Math.max(36, Math.min(64, Math.min(width / 16, height / 10)));
      // Two and a half metres in from the corner rather than one: the first room's dimension
      // chain runs above and to the left of it, and the totals plate sits in that corner.
      const inset = layers.dimensions ? scale * 2.5 : scale;
      transformRef.current = { scale, offsetX: cover.left + inset, offsetY: cover.top + inset };
      redraw();
      return;
    }
    // A single piece is framed with a room's worth of sheet round it, not blown up to fill it.
    const least = only ? 3 : 0;
    const midX = (Math.min(...points.map((p) => p.x)) + Math.max(...points.map((p) => p.x))) / 2;
    const midZ = (Math.min(...points.map((p) => p.z)) + Math.max(...points.map((p) => p.z))) / 2;
    const minX = Math.min(midX - least / 2, ...points.map((p) => p.x));
    const maxX = Math.max(midX + least / 2, ...points.map((p) => p.x));
    const minZ = Math.min(midZ - least / 2, ...points.map((p) => p.z));
    const maxZ = Math.max(midZ + least / 2, ...points.map((p) => p.z));
    // The dimension chains stand outside the plan and need the room for it.
    const margin = layers.dimensions ? 100 : 48;
    const scale = Math.max(8, Math.min(120, Math.min((width - margin * 2) / Math.max(1, maxX - minX), (height - margin * 2) / Math.max(1, maxZ - minZ))));
    transformRef.current = {
      scale,
      offsetX: cover.left + margin + (width - margin * 2 - (maxX - minX) * scale) / 2 - minX * scale,
      offsetY: cover.top + margin + (height - margin * 2 - (maxZ - minZ) * scale) / 2 - minZ * scale,
    };
    redraw();
  }, [plan.rooms, walls, redraw, layers.dimensions, canvasRef, transformRef, callbacks]);

  const fitView = useCallback(() => frame(), [frame]);

  /**
   * The points of what is selected, for `focus`; null when nothing is. Read through a ref, so the
   * API handed to the page stays the same object between renders.
   */
  const selectionPoints = useRef<() => Vec2[] | null>(() => null);
  useEffect(() => {
    selectionPoints.current = (): Vec2[] | null => {
      const sel = selection;
      if (sel?.kind === 'wall') {
        const wall = walls.find((w) => w.id === sel.id);
        return wall ? [wall.a, wall.b] : null;
      }
      if (sel?.kind === 'opening') {
        const room = plan.rooms.find((r) => r.id === sel.roomId);
        const opening = room?.openings.find((o) => o.id === sel.id);
        const at = room && opening ? openingWorldPoint(room, opening) : null;
        return at ? [at] : null;
      }
      if (sel?.kind === 'column') {
        const column = columns.find((c) => c.id === sel.id);
        return column ? [column.position] : null;
      }
      if (sel?.kind === 'beam') {
        const beam = beams.find((b) => b.id === sel.id);
        return beam ? [beam.a, beam.b] : null;
      }
      if (sel?.kind === 'technical') {
        const point = technical.find((p) => p.id === sel.id);
        return point ? [point.position] : null;
      }
      if (sel?.kind === 'electrical') {
        const point = electrical.find((p) => p.id === sel.id);
        return point ? [point.position] : null;
      }
      const roomId = sel?.kind === 'room' || sel?.kind === 'zone' ? (sel.kind === 'room' ? sel.id : sel.roomId) : selectedRoomId;
      if (selectedItemId) {
        const item = items.find((i) => i.id === selectedItemId);
        if (item) return [item.position];
      }
      const room = roomId ? plan.rooms.find((r) => r.id === roomId) : undefined;
      return room ? room.polygon : null;
    };
  });

  const focusView = useCallback(() => {
    const points = selectionPoints.current();
    userAdjustedRef.current = true;
    frame(points ?? undefined);
  }, [frame, userAdjustedRef]);

  useEffect(() => {
    if (fittedRef.current === fitKey && fittedRef.current !== undefined) return;
    fittedRef.current = fitKey ?? null;
    userAdjustedRef.current = false;
    fitView();
  }, [fitKey, fitView, fittedRef, userAdjustedRef]);

  return { fitView, focusView };
}

interface BoardApiOptions {
  fitView: () => void;
  focusView: () => void;
  worldOfClient: (clientX: number, clientY: number) => Vec2 | null;
  dropCarriedAt: (world: Vec2) => boolean;
  setCarryAt: (at: { id: string; world: Vec2 }) => void;
  carryPoseRef: RefObject<CarryPose | null>;
  refs: BoardRefs;
  redraw: () => void;
}

/** Hands the page its `PlanEditorApi`: the view controls and the carried piece. */
export function useBoardApi({ fitView, focusView, worldOfClient, dropCarriedAt, setCarryAt, carryPoseRef, refs, redraw }: BoardApiOptions): void {
  const { canvasRef, transformRef, callbacks, userAdjustedRef } = refs;
  useEffect(() => {
    const onApi = callbacks.current.onApi;
    if (!onApi) return;
    onApi({
      fit: fitView,
      focus: focusView,
      zoom: (factor) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        // About the middle of what can be seen, which is not the middle of a canvas that runs
        // under the page's panels.
        const cover = callbacks.current.fitInsets?.() ?? NO_INSETS;
        const cx = cover.left + (canvas.clientWidth - cover.left - cover.right) / 2;
        const cy = cover.top + (canvas.clientHeight - cover.top - cover.bottom) / 2;
        const tr = transformRef.current;
        const scale = Math.max(6, Math.min(240, tr.scale * factor));
        const k = scale / tr.scale;
        transformRef.current = { scale, offsetX: cx - (cx - tr.offsetX) * k, offsetY: cy - (cy - tr.offsetY) * k };
        userAdjustedRef.current = true;
        redraw();
      },
      moveCarriedTo: (clientX, clientY) => {
        const id = callbacks.current.carryingItemId;
        const world = worldOfClient(clientX, clientY);
        if (id && world) setCarryAt({ id, world });
      },
      dropCarriedAt: (clientX, clientY) => {
        const world = worldOfClient(clientX, clientY);
        return world ? dropCarriedAt(world) : false;
      },
      carryPose: () => {
        const pose = carryPoseRef.current;
        return pose ? { position: pose.position, rotation: pose.rotation, roomId: pose.roomId } : null;
      },
    });
    return () => onApi(null);
  }, [fitView, focusView, redraw, worldOfClient, dropCarriedAt, setCarryAt, carryPoseRef, canvasRef, transformRef, callbacks, userAdjustedRef]);
}

/** Wheel: zoom around the pointer. Registered natively so the page does not scroll too. */
export function useWheelZoom({ canvasRef, transformRef, userAdjustedRef }: BoardRefs, redraw: () => void): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const tr = transformRef.current;
      const factor = Math.exp(-e.deltaY * 0.0016);
      const scale = Math.max(6, Math.min(240, tr.scale * factor));
      const k = scale / tr.scale;
      transformRef.current = { scale, offsetX: x - (x - tr.offsetX) * k, offsetY: y - (y - tr.offsetY) * k };
      userAdjustedRef.current = true;
      redraw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [redraw, canvasRef, transformRef, userAdjustedRef]);
}

/** What a resize of the canvas does to the view; called after the drawing's own effect. */
export function useBoardResize(draw: () => void, fitView: () => void, fitKey: unknown, fittedRef: RefObject<unknown>, { canvasRef, transformRef, userAdjustedRef, editedRef }: BoardRefs): void {
  const lastSize = useRef<{ width: number; height: number } | null>(null);

  // The canvas takes its final size a beat after mounting (the page's grid settles, a panel
  // opens); until the person has touched the board, every resize refits the plan. Once they
  // have drawn, moved or zoomed anything, a resize — the toolbar wrapping onto a second row
  // when a tool's options appear, a panel opening — keeps what was in the middle of the
  // sheet in the middle, and the plan stays exactly as large as it was.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      const size = { width: canvas.clientWidth, height: canvas.clientHeight };
      const previous = lastSize.current;
      lastSize.current = size;
      // Observing again (the tool changed, and with it `draw`) reports the size it already had:
      // that is no resize, and refitting on it would move the plan the moment a tool is picked
      // — a full-screen board's floating bars change what they cover as the tool changes.
      if (previous && previous.width === size.width && previous.height === size.height) {
        draw();
        return;
      }
      if (userAdjustedRef.current || editedRef.current) {
        if (previous) {
          const tr = transformRef.current;
          transformRef.current = { ...tr, offsetX: tr.offsetX + (size.width - previous.width) / 2, offsetY: tr.offsetY + (size.height - previous.height) / 2 };
        }
        draw();
      } else fitView();
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [draw, fitView, canvasRef, transformRef, userAdjustedRef, editedRef]);

  // Anything the person adds or moves pins the view: from then on the sheet never jumps.
  useEffect(() => {
    if (fittedRef.current !== undefined && fittedRef.current === fitKey) return;
    editedRef.current = false;
  }, [fitKey, fittedRef, editedRef]);
}
