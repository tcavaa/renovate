'use client';

/** What each kind of drag remembers between the press and the release, and what its code is handed. */

import { useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { PaintTarget } from '@/lib/design/finishes/paint';
import type { PlanEdge } from '@/lib/design/plan/planGeometry';
import type { edgeOf } from '@/lib/design/plan/openings';
import type { SnapResult } from '@/lib/design/layout/manipulate';
import type { ShowerChange, ShowerHandle } from '@/lib/design/layout/shower';
import type { DecorExtent, DecorHandle, DecorPlace } from '@/lib/design/decor/resize';
import type { JoineryObstacle } from '@/lib/design/decor/housing';
import type { DecorPiece, DesignScene, ElectricalPoint, FloorPlan, PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import type { Callbacks, EditModes, SceneView, Viewer3DProps } from '../types';
import type { Outlines } from '../useOutlines';
import type { PointerTargets } from '../usePointerTargets';
import type { SceneGroups } from '../useSceneGroups';

export interface OpeningDragState {
  room: PlanRoom;
  opening: PlanRoom['openings'][number];
  edge: NonNullable<ReturnType<typeof edgeOf>>;
  trim: THREE.Object3D;
  startX: number;
  startY: number;
  moved: boolean;
  t: number;
}

export interface WallDragState {
  wallId: string;
  normal: Vec2;
  start: Vec2;
  distance: number;
  moved: boolean;
  ghost: THREE.Mesh;
}

export interface PointDragState {
  what: 'column' | 'electrical';
  id: string;
  object: THREE.Object3D;
  origin: THREE.Vector3;
  originYaw: number;
  start: Vec2;
  position: Vec2;
  moved: boolean;
  /** A fitting sliding along its walls: `position` is where it is, not an offset. */
  absolute: boolean;
}

export interface DragState {
  itemId: string;
  item: PlacedItem;
  wrapper: THREE.Object3D;
  /** Offset from the pointer's floor position to the item's origin, so it doesn't jump. */
  grab: Vec2;
  /** A wall-hung piece grabbed off its centre: how far its centre stands from the pointer along its wall and up it, so it does not jump into the hand. */
  hang?: { roomId: string; wallIndex: number; along: number; up: number };
  startX: number;
  startY: number;
  moved: boolean;
  result: SnapResult | null;
  room: PlanRoom;
}

/**
 * A decor piece being dragged: by one of its arrows (the size it would take) or by its body
 * (`handle: 'move'` — the place it would stand at, where on it the press took hold, and the
 * built piece, which slides with the pointer).
 */
export interface DecorDragState {
  piece: DecorPiece;
  room: PlanRoom;
  edge: PlanEdge;
  handle: DecorHandle | 'move';
  depth: number;
  plane: THREE.Plane;
  startX: number;
  startY: number;
  moved: boolean;
  extent: DecorExtent | null;
  place?: DecorPlace | null;
  grab?: { along: number; up: number };
  object?: THREE.Object3D;
}

/** A shower being resized by one of its arrows: the plane the pointer is read on, and what the drag asks so far. */
export interface ShowerDragState {
  item: PlacedItem;
  room: PlanRoom;
  handle: ShowerHandle;
  plane: THREE.Plane;
  startX: number;
  startY: number;
  moved: boolean;
  change: ShowerChange | null;
}

/** The item riding on the pointer, where it would land, and the press that may set it down. */
export interface CarryState {
  itemId: string;
  room: PlanRoom;
  result: SnapResult | null;
  pressX?: number;
  pressY?: number;
}

/** A press on a floor or wall; becomes a surface selection if the pointer does not travel. */
export interface SurfacePress {
  roomId: string;
  surface: 'floor' | 'wall';
  wallIndex?: number;
  x: number;
  y: number;
  paint?: PaintTarget | null;
}

/** The drag in hand, one ref a kind. The object keeps its identity for the viewer's life. */
export function useDragRefs() {
  const dragRef = useRef<DragState | null>(null);
  const carryRef = useRef<CarryState | null>(null);
  /** Moves the carried item to a screen point; set by the pointer effect, called from R3F handlers too. */
  const carryUpdateRef = useRef<((clientX: number, clientY: number) => void) | null>(null);
  const openingDragRef = useRef<OpeningDragState | null>(null);
  const decorDragRef = useRef<DecorDragState | null>(null);
  const showerDragRef = useRef<ShowerDragState | null>(null);
  const surfacePressRef = useRef<SurfacePress | null>(null);
  const wallDragRef = useRef<WallDragState | null>(null);
  const pointDragRef = useRef<PointDragState | null>(null);
  return useMemo(() => ({ dragRef, carryRef, carryUpdateRef, openingDragRef, decorDragRef, showerDragRef, surfacePressRef, wallDragRef, pointDragRef }), []);
}

export type DragRefs = ReturnType<typeof useDragRefs>;

/** What a press reads: the flat as it was last rendered. */
export interface PressContext {
  view: SceneView;
  groups: SceneGroups;
  targets: PointerTargets;
  drags: DragRefs;
  modes: EditModes;
  callbacks: React.RefObject<Callbacks>;
  plan: FloorPlan;
  scene: DesignScene;
  electrical: ElectricalPoint[];
  paintScope: NonNullable<Viewer3DProps['paintScope']> | null;
}

/** What the moves and the releases read: the flat as it was when the listeners were subscribed (`useDragLoop`). */
export interface DragContext extends Omit<SceneView, 'gl'>, Pick<PointerTargets, 'floorPoint' | 'hangTargetAt'>, Pick<SceneGroups, 'itemsGroup' | 'decorHandles' | 'showerHandles'> {
  canvas: HTMLCanvasElement;
  drags: DragRefs;
  callbacks: React.RefObject<Callbacks>;
  setDragging: (dragging: boolean) => void;
  outlines: Outlines;
  plan: FloorPlan;
  items: PlacedItem[];
  decor: DesignScene['decor'];
  joinery: JoineryObstacle[];
  electrical: ElectricalPoint[];
}
