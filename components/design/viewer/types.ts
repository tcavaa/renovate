import type * as THREE from 'three';
import type { OrbitControls } from '@react-three/drei';
import type { ElementSelection } from '@/store/designStore';
import type { PaintTarget } from '@/lib/design/finishes/paint';
import type { ShowerChange } from '@/lib/design/layout/shower';
import type { DecorExtent, DecorPlace } from '@/lib/design/decor/resize';
import type { WallMode } from '@/lib/design3d/wallMode';
import type { DesignScene, ElectricalKind, ElectricalPoint, FloorPlan, PlacedItem, Vec2 } from '@/lib/design/types';

export type ViewMode = 'orbit' | 'walk';
/**
 * What the pointer edits: furniture (the default), the doors and windows, the structure
 * (walls, columns, beams — moved only when unlocked), the sockets and lights, or the
 * finishes (a click on a floor or a wall opens its picker).
 */
export type EditMode = 'furniture' | 'build' | 'electrical' | 'finishes';

/** Camera actions the studio's overlay buttons call. */
export interface ViewerApi {
  /** Multiplies the camera's distance to its target; < 1 zooms in. */
  zoom: (factor: number) => void;
  /** Frames the whole flat (or the focused room) again. */
  reset: () => void;
  /** Where the item riding on the pointer would land right now, or null when nothing is carried. A wall-hung piece says its height too. */
  carryPose: () => { position: Vec2; rotation: number; roomId: string; elevationM?: number } | null;
  /** The floor point under a screen position and the room it is in, or null off the plane. */
  floorPointAt: (clientX: number, clientY: number) => { position: Vec2; roomId: string | null } | null;
  /**
   * Where a fitting of `kind` would go for a screen position: on the wall the pointer touches
   * (a wall kind) — pointing at the plaster is the natural gesture, and the floor behind it
   * is usually outside the room — else the floor point. Null off the plan.
   */
  fixtureSpotAt: (kind: ElectricalKind, clientX: number, clientY: number) => { position: Vec2; roomId: string } | null;
  /** The id of the fitting already under a screen position, so a click on one is not a new one. */
  electricalAt: (clientX: number, clientY: number) => string | null;
  /**
   * Moves the carried item to a screen position and sets it down there when it fits.
   * Returns false when nothing is carried or the spot does not fit (the item stays on the
   * pointer so the person can move it somewhere it does).
   */
  dropCarriedAt: (clientX: number, clientY: number) => boolean;
  /** Moves the carried item under a screen position without setting it down (a drag from the shelf). */
  moveCarriedTo: (clientX: number, clientY: number) => void;
  /**
   * Shows a ghost of an electrical fitting where it would land under a screen position —
   * snapped to the nearest wall at its usual height — while a tile is dragged over the view.
   * Returns false when the position is off the plan.
   */
  previewElectricalAt: (kind: ElectricalKind, clientX: number, clientY: number) => boolean;
  clearElectricalPreview: () => void;
  /** The current frame as a PNG data URL, or null when the canvas cannot be read. */
  screenshot: () => string | null;
  /** Where the camera is, for keeping with a photo. */
  cameraPose: () => { position: [number, number, number]; target: [number, number, number] };
}

export interface Viewer3DProps {
  plan: FloorPlan;
  scene: DesignScene;
  focusRoomId?: string | null;
  selectedItemId?: string | null;
  /** How the walls show from outside (`lib/design3d/wallMode`); the walk-through always has the cutaway. */
  wallMode?: WallMode;
  viewMode?: ViewMode;
  editMode?: EditMode;
  /** Hour on a 24-hour clock that sets the sun, the sky and whether the lamps are on. */
  daylightHour?: number;
  /** An item that follows the pointer until it is clicked down — see `designStore.beginAdd`. */
  carryingItemId?: string | null;
  /** The carried item was clicked down somewhere it fits and is placed. */
  onCarryPlaced?: (itemId: string) => void;
  selectedOpeningId?: string | null;
  /** An opening was dragged along its wall to a new `t`. */
  onMoveOpening?: (roomId: string, openingId: string, t: number) => void;
  /** A selected wall decor piece resized by its arrows (`lib/design/decor/resize`), on release. */
  onResizeDecor?: (id: string, extent: DecorExtent) => void;
  /** A selected shower resized by its arrows (`lib/design/shower`), on release: its tray's width or depth, or its glass's height. */
  onResizeShower?: (itemId: string, change: ShowerChange) => void;
  /** A wall decor piece dragged by its body to another place on its wall, or onto another wall of its room, on release. */
  onMoveDecor?: (id: string, place: DecorPlace) => void;
  /** Sockets, switches and lights; drawn as fittings, and the lights that are on light the rooms. */
  electrical?: ElectricalPoint[];
  /** Walls, doors, windows, columns and beams stay where they are until unlocked. */
  structureLocked?: boolean;
  selectedElement?: ElementSelection;
  /** A wall, column, beam, socket or zone was picked (or the selection cleared). */
  onSelectElement?: (selection: ElementSelection) => void;
  /** A wall was dragged sideways by `distance` metres along its normal (see `wallNormal`). */
  onOffsetWall?: (wallId: string, distance: number) => void;
  onMoveColumn?: (columnId: string, position: Vec2) => void;
  onMoveElectrical?: (electricalId: string, position: Vec2) => void;
  onHoverItem?: (item: PlacedItem | null, screen: { x: number; y: number } | null) => void;
  onSelectItem?: (itemId: string | null) => void;
  /** A click on a room's floor or wall — the studio opens the finish picker for it. */
  onSelectSurface?: (selection: { roomId: string; surface: 'floor' | 'wall'; wallIndex?: number } | null) => void;
  /**
   * Painting a piece at a time (finishes mode): `cell` lights up the square metre of floor
   * under the pointer, `strip` the metre of wall, and a click hands it to `onPaint` instead
   * of selecting the surface.
   */
  paintScope?: 'cell' | 'strip' | 'patch' | null;
  onPaint?: (target: PaintTarget) => void;
  /** Commits a drag. `roomId` is set when the item was dragged into a different room; `elevationM` when a wall-hung piece was hung at a height. */
  onPlaceItem?: (itemId: string, position: Vec2, rotation: number, roomId: string, elevationM?: number) => void;
  /**
   * Every piece stays where it stands, as a locked piece does: a click selects it and a drag
   * orbits the view — the plan does not move furniture (docs/subscriptions.md). `onLockedDrag`
   * is told once per drag that started on a piece, so the page can say why it did not move.
   */
  lockItems?: boolean;
  onLockedDrag?: () => void;
  /**
   * When this changes the camera frames the flat again. It is the *plan's identity*
   * (`designStore.planSerial`), not the plan object: a door slid along its wall, a wall
   * dragged or a technical point moved makes a new plan object every time, and framing on
   * that threw the person's view away mid-edit — they lined the camera up on a door, moved
   * it a centimetre, and were back at the doll's-house view.
   */
  frameKey?: unknown;
  /** Receives the camera API once the scene is up; `null` on unmount. */
  onApi?: (api: ViewerApi | null) => void;
  /**
   * Look, do not touch: the camera turns, zooms, pans and walks, but nothing in the flat can be
   * picked, hovered or dragged — a brigade looking at the flat it is hired for.
   */
  readOnly?: boolean;
  /** Which flat this is (the project id): the loading screen is skipped only for one shown whole before. */
  sceneKey?: string | number;
  className?: string;
}

/** The parent's callbacks the pointer code calls, read through a ref (see `SceneContent`). */
export type Callbacks = Pick<Viewer3DProps, 'onHoverItem' | 'onSelectItem' | 'onSelectSurface' | 'onPlaceItem' | 'onMoveOpening' | 'onResizeDecor' | 'onResizeShower' | 'onMoveDecor' | 'onCarryPlaced' | 'onSelectElement' | 'onOffsetWall' | 'onMoveColumn' | 'onMoveElectrical' | 'onPaint' | 'onLockedDrag'> & { lockItems?: boolean };

/** The canvas the hooks work on: what R3F gives, the orbit controls, and the two ways to ask for a frame. */
export interface SceneView {
  gl: THREE.WebGLRenderer;
  camera: THREE.Camera;
  threeScene: THREE.Scene;
  orbitRef: React.RefObject<React.ComponentRef<typeof OrbitControls> | null>;
  /** Asks for a frame with the shadow map drawn again. */
  invalidate: () => void;
  /** Asks for a frame of a live move: the shadow map stays as it was. */
  moveFrame: () => void;
}

/** `EditMode` and `ViewMode` as the questions the pointer code asks of them. */
export interface EditModes {
  walking: boolean;
  /** Build mode with the structure unlocked: doors and windows are grabbed. */
  editingOpenings: boolean;
  building: boolean;
  wiring: boolean;
  finishing: boolean;
  structureLocked: boolean;
}
