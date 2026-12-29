'use client';

/**
 * The 2D plan editor — the build mode's drawing board.
 *
 * One canvas, one tool in hand. Walls are drawn as lines (click, click, click; Escape ends
 * the run), rooms as rectangles, doors, windows and archways dropped on the nearest wall, a
 * balcony's railing drawn along its wall from end to end, columns and beams, technical and
 * electrical points placed with a click. The select tool picks any of
 * them; a selected wall drags sideways and its ends drag as handles, a door slides along its
 * wall or onto another, points and columns move freely, a room drags the rooms joined to it.
 * A drag from the empty sheet — or from anything that cannot move on this board, once the
 * press has picked it — slides the view, as Space, the middle button and W/A/S/D do; there is
 * no pan tool. Everything snaps (`lib/design/drawing`) and every snap shows its guide. A piece
 * of furniture picked off the studio's shelf rides on the pointer (`carryingItemId`) the way it
 * does in 3D — green where it fits, red where it does not — and a click sets it down; the
 * page's Escape gives it up.
 *
 * The editor owns only the view (pan, zoom) and the gesture in progress; the plan itself is
 * the store's, edited through the callbacks. It redraws from the props on every change, so
 * the drawing can never disagree with the data.
 *
 * Shared by the design flow's steps 2 and 3, the studio's 2D view and the calculator's plan
 * step, each with a different set of tools switched on, and — `readOnly` — by the project
 * page's viewer.
 *
 * This file is the component and what the pages hand it; the rest is in `editor/`: the pointer
 * (`useBoardPointer` and a file per tool), the view (`useBoardView`), the keys, the carried
 * piece, hit testing, and the drawing of the sheet (`drawBoard`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n/client';
import { useLatest } from '@/hooks/useLatest';
import { cn } from '@/lib/utils';
import type { BoardMoves } from '@/lib/design/plan/drawing';
import type { WallTarget } from '@/lib/design/plan/openings';
import { wallsToBuild } from '@/lib/design/plan/partitions';
import type { RoomSplit } from '@/lib/calculator/types';
import type { ElementSelection } from '@/store/designStore';
import type { ElectricalKind, ElectricalPoint, FloorPlan, PlacedItem, SurfaceFinish, TechnicalKind, Vec2 } from '@/lib/design/types';
import type { PaintTarget } from '@/lib/design/finishes/paint';
import { outerDimensionChains, wallEndExtensions, type Transform } from './draw';
import type { Board, BoardElements, BoardRefs } from './editor/board';
import { drawBoard } from './editor/drawBoard';
import { clientToWorld } from './editor/geometry';
import { boardCursor } from './editor/hitTest';
import { useBoardKeys } from './editor/useBoardKeys';
import { useBoardPointer } from './editor/useBoardPointer';
import { useBoardApi, useBoardResize, useBoardView, useWheelZoom } from './editor/useBoardView';
import { useCarriedPiece } from './editor/useCarriedPiece';
import { useDropSketchOnToolChange, useSketch } from './editor/useSketch';

/**
 * The tool in hand. `select` is every board's default and also what slides the view: a drag
 * from the empty sheet, or from anything that cannot move on the board, pans.
 */
export type EditorTool = 'select' | 'wall' | 'room' | 'divider' | 'door' | 'window' | 'archway' | 'railing' | 'openings' | 'column' | 'beam' | 'technical' | 'electrical' | 'zone' | 'paint';

/**
 * The tools that put an opening in a wall — one tile on the rail, with the kinds under it. The
 * tile opens with none of them in hand (`openings`: the kinds shown, the sheet only selects)
 * until one is picked.
 */
export const OPENING_TOOLS = ['door', 'window', 'archway', 'railing'] as const satisfies readonly EditorTool[];
export type OpeningTool = (typeof OPENING_TOOLS)[number];

export function isOpeningTool(tool: EditorTool): tool is OpeningTool {
  return (OPENING_TOOLS as readonly EditorTool[]).includes(tool);
}

export interface EditorLayers {
  rooms: boolean;
  walls: boolean;
  openings: boolean;
  structure: boolean;
  technical: boolean;
  /** Sockets, switches, the TV and data points. */
  electrical: boolean;
  /** The lights — the lighting plan (განათება), a layer of its own. */
  lighting: boolean;
  furniture: boolean;
  zones: boolean;
  dimensions: boolean;
  labels: boolean;
  /** Colour walls by origin (existing / changed / generated) instead of plain ink. */
  origins: boolean;
}

export const ALL_LAYERS: EditorLayers = { rooms: true, walls: true, openings: true, structure: true, technical: true, electrical: true, lighting: true, furniture: true, zones: true, dimensions: true, labels: true, origins: false };

export interface PlanEditorProps {
  plan: FloorPlan;
  items?: PlacedItem[];
  electrical?: ElectricalPoint[];
  finishes?: SurfaceFinish[];
  tool: EditorTool;
  /** Thickness the wall and room tools draw with. */
  wallThicknessM: number;
  technicalKind?: TechnicalKind;
  electricalKind?: ElectricalKind;
  layers?: Partial<EditorLayers>;
  /**
   * The structure — walls, doors and windows, columns, rooms — can be picked but not moved: a
   * drag from it slides the view.
   */
  locked?: boolean;
  /**
   * A plan to look at, not to touch (the project page's viewer): nothing is hovered, picked or
   * moved, and every drag slides the view.
   */
  readOnly?: boolean;
  /**
   * The estimate builds the partition walls (a black frame): the ones still to build are drawn
   * grey (`wallsToBuild`); whatever stands — the outer walls, a balcony's, a partition marked
   * `built` — black.
   */
  builtWalls?: boolean;
  selection: ElementSelection;
  /** The room picked out (one at a time: a click on a room, or on the empty sheet to let go of it). */
  selectedRoomId?: string | null;
  selectedItemId?: string | null;
  onSelect: (selection: ElementSelection) => void;
  onSelectRoom?: (roomId: string | null) => void;
  /**
   * Rooms dragged bodily across the sheet: the one grabbed and every room joined to it. Without
   * it a room is picked, and a drag from it slides the view.
   */
  onMoveRooms?: (roomIds: string[], delta: Vec2) => void;
  onSelectItem?: (itemId: string | null) => void;
  /**
   * A studio's dividing line dragged to a new place (`lib/design/studio`). Without it the line
   * is drawn but cannot be picked up.
   */
  onSplitRoom?: (roomId: string, split: RoomSplit) => void;
  /** Which part of a studio a click landed in (null for any other room), so the inspector can offer that part's type. */
  onSelectRoomPart?: (roomId: string, part: 0 | 1 | null) => void;
  /**
   * A room separator drawn (the wall tool's third shape): a line that divides rooms like a wall
   * and is no wall (`Wall.separator`), drawn in runs exactly as walls are.
   */
  onAddSeparator?: (a: Vec2, b: Vec2) => void;
  /** The studio part picked out on the board. */
  selectedRoomPart?: 0 | 1 | null;
  onAddWall?: (a: Vec2, b: Vec2) => void;
  onAddRectangle?: (rect: { x: number; z: number; width: number; depth: number }) => void;
  /** A wall dragged sideways; `alone` (Shift held) asks for the wall and nothing that meets it. */
  onOffsetWall?: (wallId: string, distance: number, alone?: boolean) => void;
  /** A junction dragged; with `onlyWallId` (Shift held) only that wall's end goes, the rest of the junction stays. */
  onMoveNode?: (from: Vec2, to: Vec2, onlyWallId?: string | null) => void;
  onAddOpening?: (kind: 'door' | 'window' | 'archway', target: WallTarget) => string | null;
  /**
   * A railing drawn along a balcony's outer wall (the railing tool): centred at `target.t`,
   * `widthM` long. Returns its id, or null when refused.
   */
  onAddRailing?: (target: WallTarget, widthM: number) => string | null;
  onMoveOpening?: (roomId: string, openingId: string, t: number) => void;
  onMoveOpeningToWall?: (roomId: string, openingId: string, target: WallTarget) => string | null;
  onAddColumn?: (position: Vec2) => void;
  onMoveColumn?: (id: string, position: Vec2) => void;
  onAddBeam?: (a: Vec2, b: Vec2) => void;
  onAddTechnical?: (kind: TechnicalKind, position: Vec2, roomId: string | null) => void;
  onMoveTechnical?: (id: string, position: Vec2) => void;
  onAddElectrical?: (kind: ElectricalKind, position: Vec2, roomId: string) => void;
  onMoveElectrical?: (id: string, position: Vec2) => void;
  onAddZone?: (roomId: string, rect: { x: number; z: number; width: number; depth: number }) => void;
  /**
   * The paint tool: what a click paints — `cell`, the square metre of floor under the
   * pointer; `strip`, the metre of wall nearest to it (from inside the room), floor to
   * ceiling; or `patch`, one square metre of that wall. Dragging paints everything the
   * pointer passes over. A plan has no height, so a patch painted here is the bottom metre
   * of the wall; the rest of the wall is painted in the 3D view.
   */
  paintScope?: 'cell' | 'strip' | 'patch' | null;
  onPaint?: (target: PaintTarget) => void;
  /**
   * The select tool sees rooms and floor zones and nothing else: while the finishes are
   * being chosen, furniture, fittings, doors and walls can be neither picked nor moved.
   */
  roomsOnly?: boolean;
  onMoveItem?: (itemId: string, position: Vec2, rotation: number, roomId: string) => void;
  /**
   * The piece riding on the pointer (the store's `carryingItemId`): it follows the pointer
   * from room to room, snapped like a drag, and a click sets it down through `onMoveItem`
   * where it fits — nowhere else — then `onCarryPlaced`. Escape is the page's (`cancelCarry`).
   */
  carryingItemId?: string | null;
  onCarryPlaced?: (itemId: string) => void;
  /** Delete or Backspace with something selected. */
  onDelete?: () => void;
  /**
   * A drop the plan would not accept, and why: `opening` — a window on a shared wall or a room
   * separator, a door with no wall to go on; `overlap` — a room drawn on top of a room;
   * `railing` — a railing anywhere but along a balcony's outer wall; `onRailing` — a door,
   * window or opening on a railing (there is no wall there), or a railing over a door.
   */
  onRefused?: (reason: 'opening' | 'overlap' | 'railing' | 'onRailing') => void;
  /** A one-shot tool finished (a column placed): the page may go back to select. */
  onToolDone?: () => void;
  /** Ctrl+Z / Ctrl+Y (Cmd on a Mac) while the board has the keyboard; undone by the page. */
  onUndo?: () => void;
  onRedo?: () => void;
  /**
   * Escape with nothing of the board's own to end — no wall or beam run in progress, no piece
   * on the pointer: the page may put its tool down. A run in progress is ended first, and the
   * next Escape gets through, the way CAD does it.
   */
  onEscape?: () => void;
  className?: string;
  /** When this changes, the view refits to the plan. */
  fitKey?: unknown;
  /**
   * How much of each edge of the canvas is under the page's floating chrome, in px — asked
   * whenever the view is fitted or zoomed from a button, so a plan is framed in the part of
   * the sheet that can be seen rather than under a panel (a full-screen step's board runs
   * under everything). No insets when absent.
   */
  fitInsets?: () => BoardInsets | null;
  /** Receives the view controls once mounted; `null` on unmount. */
  onApi?: (api: PlanEditorApi | null) => void;
}

/** The part of each edge of the canvas that something floating over it covers, in px. */
export interface BoardInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Fit and zoom, for a page's own buttons — and the carried piece, for a drag from a tray. */
export interface PlanEditorApi {
  fit: () => void;
  /** Frames what is selected (a wall, a room, a piece, a point…), or the whole plan when nothing is. */
  focus: () => void;
  /** Multiplies the scale about the centre of the canvas (of what `fitInsets` leaves of it); > 1 zooms in. */
  zoom: (factor: number) => void;
  /** The carried piece follows a drag from a tray (client coordinates). */
  moveCarriedTo: (clientX: number, clientY: number) => void;
  /** Sets the carried piece down at a point (client coordinates); false when it does not fit there, and then it stays on the pointer. */
  dropCarriedAt: (clientX: number, clientY: number) => boolean;
  /** Where the carried piece stands right now, for the page to turn it there. */
  /** The board has no height: a wall-hung piece keeps the height it had (`elevationM` is never set here; the 3D view's pose has it). */
  carryPose: () => { position: Vec2; rotation: number; roomId: string; elevationM?: number } | null;
}

/** What a plan has none of: one list for every render, so nothing that depends on it runs again. */
const NONE: never[] = [];

export function PlanEditor(props: PlanEditorProps) {
  const {
    plan,
    items = [],
    electrical = [],
    finishes = [],
    tool,
    wallThicknessM,
    technicalKind = 'water_supply',
    electricalKind = 'socket',
    locked = false,
    readOnly = false,
    builtWalls = false,
    selection,
    selectedRoomId = null,
    selectedItemId = null,
    selectedRoomPart = null,
    paintScope = null,
    roomsOnly = false,
    carryingItemId = null,
    className,
    fitKey,
  } = props;
  const layers: EditorLayers = useMemo(() => ({ ...ALL_LAYERS, ...props.layers }), [props.layers]);
  const t = useT();
  const locale = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const transformRef = useRef<Transform>({ scale: 40, offsetX: 40, offsetY: 40 });
  const [, bump] = useState(0);
  const redraw = useCallback(() => bump((n) => n + 1), []);
  const spaceHeld = useRef(false);
  const shiftHeld = useRef(false);
  const fittedRef = useRef<unknown>(undefined);
  /** Once the person has panned or zoomed, a resize no longer refits the view under them. */
  const userAdjustedRef = useRef(false);
  /** Once the person has drawn or moved something, a resize keeps the view's centre instead of refitting. */
  const editedRef = useRef(false);

  const walls = plan.walls ?? NONE;
  const columns = plan.columns ?? NONE;
  const beams = plan.beams ?? NONE;
  const technical = plan.technical?.points ?? NONE;
  const callbacks = useLatest(props);
  // How far each wall's body runs past its ends to close its corners, and the chains of
  // dimensions outside the plan — both from the plan alone, worked out once per plan.
  const wallExtensions = useMemo(() => wallEndExtensions(plan.walls ?? []), [plan.walls]);
  // A black frame's partitions still to build are grey; what stands is black.
  const toBuildWalls = useMemo(() => (builtWalls ? wallsToBuild(plan) : null), [plan, builtWalls]);
  const dimensionChains = useMemo(() => (layers.dimensions ? outerDimensionChains(plan) : null), [plan, layers.dimensions]);

  const refs: BoardRefs = { canvasRef, transformRef, callbacks, spaceHeld, shiftHeld, userAdjustedRef, editedRef };
  const elements: BoardElements = { plan, walls, columns, beams, technical, electrical, items, finishes, layers, selection };
  const sketch = useSketch();
  const { gestureRef, grabbing, hover, pointerWorld, guides, draftWall, draftBeam, paintHover, ghostOpening, draftRailing } = sketch;

  // The hooks below stand in the order their effects must run in.
  const { carried, carryPose, carryPoseRef, setCarryAt, dropCarriedAt } = useCarriedPiece(plan, items, carryingItemId, refs);

  /** Client coordinates → metres on the sheet, from the refs alone, for the api's closures. */
  const worldOfClient = useCallback((clientX: number, clientY: number): Vec2 | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return clientToWorld(canvas, transformRef.current, clientX, clientY);
  }, []);

  const { fitView, focusView } = useBoardView({ elements, selectedRoomId, selectedItemId, fitKey, fittedRef, refs, redraw });
  useBoardApi({ fitView, focusView, worldOfClient, dropCarriedAt, setCarryAt, carryPoseRef, refs, redraw });
  useWheelZoom(refs, redraw);
  useBoardKeys(sketch, refs, redraw);
  useDropSketchOnToolChange(sketch, tool, paintScope);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawBoard(canvas, transformRef.current, {
      plan, walls, columns, beams, technical, electrical, items, finishes, layers, selection,
      selectedRoomId, selectedItemId, selectedRoomPart, locked, wallExtensions, toBuildWalls, dimensionChains,
      tool, wallThicknessM, technicalKind, carried, carryPose, t, locale,
      gesture: gestureRef.current, hover, pointerWorld, guides, draftWall, draftBeam, draftRailing, ghostOpening, paintHover,
    });
  }, [plan, items, electrical, finishes, walls, columns, beams, technical, layers, selection, selectedRoomId, selectedItemId, selectedRoomPart, hover, ghostOpening, draftRailing, paintHover, draftWall, draftBeam, guides, pointerWorld, tool, wallThicknessM, technicalKind, locked, toBuildWalls, t, locale, gestureRef, carried, carryPose, wallExtensions, dimensionChains]);

  useEffect(() => {
    draw();
  });

  useBoardResize(draw, fitView, fitKey, fittedRef, refs);

  // What this board lets be moved: a press on anything else only picks it (`pressMoves`).
  const moves: BoardMoves = { locked, roomsOnly, rooms: !!props.onMoveRooms, items: !!props.onMoveItem };
  const board: Board = { elements, moves, hand: { tool, wallThicknessM, technicalKind, electricalKind, paintScope }, sketch, refs, redraw };
  const pointer = useBoardPointer(board, { carried, setCarryAt, dropCarriedAt }, readOnly);
  // The cursor follows the gesture, which no render reads: set beside the drawing, after each one.
  useEffect(() => {
    if (canvasRef.current) canvasRef.current.style.cursor = boardCursor({ elements, moves }, { tool, readOnly, grabbing, carrying: !!carried, hover, gesture: gestureRef.current });
  });

  return <canvas ref={canvasRef} className={cn('block h-full w-full touch-none select-none', className)} {...pointer} />;
}
