/**
 * What the pieces of the plan editor hand each other: the gesture in progress, what is on the
 * sheet, and the refs the component makes once. Types and the board's constants only.
 */

import type { RefObject } from 'react';
import type { BoardMoves, BoardTarget } from '@/lib/design/plan/drawing';
import type { PlanEdge } from '@/lib/design/plan/planGeometry';
import type { RoomSplit } from '@/lib/calculator/types';
import type { ElementSelection } from '@/store/designStore';
import type { Beam, Column, ElectricalKind, ElectricalPoint, FloorPlan, Opening, OpeningKind, PlacedItem, PlanRoom, SurfaceFinish, TechnicalKind, TechnicalPoint, Vec2, Wall } from '@/lib/design/types';
import type { Transform } from '../draw';
import type { EditorLayers, EditorTool, PlanEditorProps } from '../PlanEditor';
import type { Sketch } from './useSketch';

export const SNAP_PX = 12;
export const HIT_PX = 8;
export const DRAG_THRESHOLD_PX = 4;
/** Rooms are dragged to the centimetre, like every other size on the board. */
export const MOVE_STEP_M = 0.01;

export type Gesture =
  | {
      kind: 'pan';
      startX: number;
      startY: number;
      offsetX: number;
      offsetY: number;
      /**
       * The view follows the pointer: from the first pixel for a pan asked for (Space, the middle
       * button, a board only looked at), past the drag threshold for one the select tool falls
       * back on — until then the press may still be a click.
       */
      moved: boolean;
      /** Pressed on the empty sheet: let go without moving, it was a click, and that clears the selection. */
      onSheet: boolean;
    }
  | { kind: 'rect'; start: Vec2; current: Vec2; roomId: string | null; /** Where a room rectangle will land after snapping onto neighbouring walls. */ snapped?: { x: number; z: number; width: number; depth: number }; /** It would be drawn over a room that is already there. */ overlaps?: boolean }
  | { kind: 'wall-drag'; wall: Wall; startWorld: Vec2; distance: number; moved: boolean; /** Shift held: the wall goes alone, what meets it stays. */ alone: boolean }
  | { kind: 'node-drag'; wallId: string; from: Vec2; to: Vec2; moved: boolean; /** Shift held: only this wall's end goes, the rest of the junction stays. */ alone: boolean }
  | { kind: 'opening-drag'; room: PlanRoom; opening: Opening; edge: PlanEdge; target: { room: PlanRoom; edge: PlanEdge; t: number }; moved: boolean }
  | { kind: 'point-drag'; what: 'column' | 'technical' | 'electrical'; id: string; position: Vec2; moved: boolean }
  | { kind: 'item-drag'; item: PlacedItem; grab: Vec2; position: Vec2; roomId: string; valid: boolean; moved: boolean }
  | { kind: 'paint'; last: string }
  | { kind: 'divider-drag'; room: PlanRoom; split: RoomSplit; moved: boolean }
  | {
      kind: 'room-drag';
      /** The rooms that travel: the one grabbed and every room joined to it (`roomCluster`). */
      roomIds: string[];
      /** Their walls and everyone else's, worked out once when the drag began. */
      moving: Wall[];
      staying: Wall[];
      startWorld: Vec2;
      delta: Vec2;
      moved: boolean;
      /** Where it would land it would lie on a room staying put, or stand half inside one of its walls. */
      overlaps: boolean;
    };

export interface Hover {
  kind: BoardTarget;
  id?: string;
  roomId?: string;
}

/** A wall, separator or beam being drawn: its first point, and the point the pointer is snapped to. */
export interface DraftRun {
  anchor: Vec2;
  current: Vec2;
}

/** The door, window, archway or railing shown where it would go; `openingId` when it is one being dragged. */
export interface GhostOpening {
  room: PlanRoom;
  edge: PlanEdge;
  t: number;
  widthM: number;
  kind: OpeningKind;
  openingId: string | null;
  faded: boolean;
}

/**
 * The railing being drawn along a wall: where it starts and where the pointer has it end,
 * metres along the edge, and whether a railing may stand there. Before the first press, the
 * spot under the pointer (`from === to`). `pressed` is the press still held — let go after a
 * drag, the railing is drawn; let go where it went down, the next click ends it.
 */
export interface DraftRailing {
  room: PlanRoom;
  edge: PlanEdge;
  from: number;
  to: number;
  valid: boolean;
  started: boolean;
  pressed: boolean;
  startX: number;
  startY: number;
}

/** Everything on the sheet, which layers of it are shown, and what of it is selected. */
export interface BoardElements {
  plan: FloorPlan;
  walls: Wall[];
  columns: Column[];
  beams: Beam[];
  technical: TechnicalPoint[];
  electrical: ElectricalPoint[];
  items: PlacedItem[];
  finishes: SurfaceFinish[];
  layers: EditorLayers;
  selection: ElementSelection;
}

/** The refs the component makes once: the same objects on every render. */
export interface BoardRefs {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  transformRef: RefObject<Transform>;
  /** The latest props, for handlers and effects that outlive a render. */
  callbacks: RefObject<PlanEditorProps>;
  spaceHeld: RefObject<boolean>;
  shiftHeld: RefObject<boolean>;
  /** Once the person has panned or zoomed, a resize no longer refits the view under them. */
  userAdjustedRef: RefObject<boolean>;
  /** Once the person has drawn or moved something, a resize keeps the view's centre instead of refitting. */
  editedRef: RefObject<boolean>;
}

/** The tool in hand and what it draws with. */
export interface ToolInHand {
  tool: EditorTool;
  wallThicknessM: number;
  technicalKind: TechnicalKind;
  electricalKind: ElectricalKind;
  paintScope: 'cell' | 'strip' | 'patch' | null;
}

/** One render's board, as the pointer's handlers see it: made afresh on every render, never kept. */
export interface Board {
  elements: BoardElements;
  /** What this board lets be moved (`pressMoves`). */
  moves: BoardMoves;
  hand: ToolInHand;
  sketch: Sketch;
  refs: BoardRefs;
  redraw: () => void;
}
