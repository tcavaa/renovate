'use client';

/**
 * The 3D studio viewport.
 *
 * The scene graph itself is built imperatively by `lib/design3d/buildScene` and mounted here
 * as `<primitive>`s, rather than being expressed as React components. That is on purpose: a
 * furnished flat is several hundred meshes, and rebuilding a React tree of that size on every
 * product swap would be far slower than reconciling a plain Three.js group.
 *
 * React's job here is the camera, the lights, and turning pointer input into selections and
 * drags.
 *
 * Two camera modes share the scene:
 *   - `orbit` — the doll's-house view, with walls facing the camera cut away
 *   - `walk`  — standing inside at eye height, walls and ceilings intact
 */

import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  HIDDEN_LAYER,
  OPENING_SLAB_NAME,
  buildElectrical,
  buildEquipment,
  buildRadiators,
  buildRoomShells,
  disposeOwnedGeometry,
  frameFor,
  releaseGhostMaterials,
  releaseVariantMaterials,
  syncPlacedItems,
  visibleRoomIds,
  type SceneUserData,
  type WallCut,
} from '@/lib/design3d/buildScene';
import { buildFitting, hangingLampsKey, nightLights, type HangingLamp } from '@/lib/design3d/buildStructure';
import { releaseCachedModels } from '@/lib/design3d/modelLoader';
import { ELECTRICAL_KINDS, placeElectrical, wallSpotNear } from '@/lib/design/technical/electrical';
import { wallForEdge, wallLength, wallNormal, wallHeightFor } from '@/lib/design/plan/walls';
import { cellAt, cellPolygon, patchAt, patchSpansOnWall, stripAt, type PaintTarget } from '@/lib/design/finishes/paint';
import { roomEdges, wallEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { ElementSelection } from '@/store/designStore';
import { cornerMargin, edgeOf, projectToEdge, railingClash } from '@/lib/design/plan/openings';
import { pointOnEdge } from '@/lib/design/plan/planGeometry';
import { applyOutline, disposeOutline, makeOutline } from '@/lib/design3d/outline';
import { tightSpotsByItem } from '@/lib/design/layout/clearance';
import { StyleMaterials } from '@/lib/design3d/materials';
import { wallSideAt, type WallSide } from '@/lib/design3d/wallSide';
import { getStyle } from '@/lib/design/styles';
import { hangOnWall, isPlacementValid, isWallHung, roomAtPoint, snapPlacement, type SnapResult } from '@/lib/design/layout/manipulate';
import { lightingForHour, type Daylight } from '@/lib/design3d/daylight';
import { cameraFacesWall, DEFAULT_WALL_MODE, wallPartVisible, type WallMode } from '@/lib/design3d/wallMode';
import { buildGround, FOG_FAR_M, FOG_NEAR_M, skyTexture } from '@/lib/design3d/environment';
import { buildDecor, releaseDecorMaterials } from '@/lib/design3d/decor';
import { buildShowerGlass, releaseShowerGlassMaterials } from '@/lib/design3d/showerGlass';
import { hideShowerHandles, makeShowerHandles, placeShowerHandles, scaleShowerHandles } from '@/lib/design3d/showerHandles';
import { dragShowerHandle, resizedShower, type ShowerChange, type ShowerHandle } from '@/lib/design/layout/shower';
import { decorDepth, hideDecorHandles, makeDecorHandles, placeDecorHandles, scaleDecorHandles } from '@/lib/design3d/decorHandles';
import { decorExtent, dragDecorHandle, isMovable, isResizable, moveDecor, standsOnFloor, type DecorExtent, type DecorHandle, type DecorPlace } from '@/lib/design/decor/resize';
import { adoptHoused, freeExtent, joineryObstacles, withJoinery } from '@/lib/design/decor/housing';
import type { DecorPiece, DesignScene, ElectricalKind, ElectricalPoint, FloorPlan, PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import { loadProgress, subscribeLoadProgress } from '@/lib/design3d/loadProgress';
import { ViewerGuard } from './ViewerGuard';
import { cn } from '@/lib/utils';
import { Headlamp, WalkControls } from './WalkControls';
import { SceneLoading } from './SceneLoading';
import { underCeiling } from '@/lib/design/rules/rules';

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

/** The next frame draws the shadow map again (it is not redrawn by itself: `autoUpdate` is off). */
function redrawShadows(renderer: THREE.WebGLRenderer): void {
  renderer.shadowMap.needsUpdate = true;
}

/**
 * Memoised: the studio re-renders for many things the view does not show (a tray, a dialogue,
 * the save status), and under demand rendering every re-render of the canvas's children drew a
 * frame. Its props are stable (the page's callbacks are `useCallback`s over stable actions).
 */
export const Viewer3D = memo(function Viewer3D(props: Viewer3DProps) {
  const style = getStyle(props.scene.styleId);
  const daylight = useMemo(() => lightingForHour(props.daylightHour ?? 13, style), [props.daylightHour, style]);
  // The camera is born where the framing will put it — the whole flat, or the room in focus —
  // so the view never opens for a beat at three.js's default spot, at floor level beside the
  // flat, before the framing catches up.
  const [initial] = useState(() => frameFor(props.plan, props.focusRoomId ?? null));
  const loading = useSceneLoading(props.sceneKey ?? 'flat');

  return (
    <div className={cn('relative', props.className)}>
      <ViewerGuard>
      <Canvas
        shadows
        // A frame is drawn when something changes, not sixty times a second while nothing does
        // (gotcha 24): R3F draws on a React change, drei's orbit on a camera move and its easing,
        // and `SceneContent` asks for one wherever it changes the scene itself — a file landing,
        // a drag, an outline, the keyboard pan. The walk-through moves the camera every frame.
        frameloop={props.viewMode === 'walk' ? 'always' : 'demand'}
        dpr={[1, 1.75]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ fov: 48, near: 0.05, far: 200, position: initial.position }}
        onCreated={({ gl, camera, invalidate }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = daylight.exposure;
          gl.shadowMap.autoUpdate = false;
          gl.shadowMap.needsUpdate = true;
          camera.lookAt(...initial.target);
          // three takes the context back after the GPU dropped it (a driver reset, a tab long in
          // the background), but frames are drawn on demand: nothing asked for one, and the view
          // stayed black until the next touch.
          gl.domElement.addEventListener('webglcontextrestored', () => {
            gl.shadowMap.needsUpdate = true;
            invalidate();
          });
        }}
        onPointerMissed={() => {
          props.onSelectItem?.(null);
          props.onSelectSurface?.(null);
        }}
      >
        {/* The flat stands on a ruled ground under the hour's sky; the fog is the horizon's haze. */}
        <SkyBackground top={daylight.skyTop} horizon={daylight.skyHorizon} />
        <fog attach="fog" args={[daylight.background, FOG_NEAR_M, FOG_FAR_M]} />
        <Suspense fallback={null}>
          <SceneContent {...props} daylight={daylight} onBuilt={loading.built} />
        </Suspense>
      </Canvas>
      {loading.phase !== 'ready' && <SceneLoading done={loading.done} total={loading.total} leaving={loading.phase === 'leaving'} />}
      </ViewerGuard>
    </div>
  );
});

/**
 * The flats shown whole on this page (by `sceneKey`): a view of one opened again (from 2D, say)
 * finds its models cached and skips the screen. It was one flag for the page, so a second
 * project opened in the same tab skipped its loading screen and showed its flat half-built.
 */
const sceneShownWhole = new Set<unknown>();
/** Nothing more asked for in this long after the last file came in: the flat is all there. */
const SETTLE_MS = 300;
/** However slow the connection, the studio is not held behind the screen longer than this. */
const MAX_WAIT_MS = 45_000;
/**
 * Once the scene is built, the screen waits this long at most for the rest of the files: then
 * the flat is shown with the pieces still on their way as faint boxes (`buildPlacedItem`), each
 * dropping in as it lands. A first visit to a furnished flat is 5–15 MB of models; behind the
 * screen that was 25–30 s on a 1 MB/s line before anything could be done.
 */
const REVEAL_AFTER_BUILT_MS = 5_000;
const FADE_MS = 300;

/**
 * The loading screen's state: up from the moment the view mounts, through the first build of
 * the scene (`built`, called by `SceneContent` once everything in it has asked for its files)
 * and until every file asked for since has come in (or failed) and nothing new has been asked
 * for in `SETTLE_MS` — a bare door leaf asks for its casing only once it is in — or
 * `REVEAL_AFTER_BUILT_MS` has passed since the build. Then it fades.
 */
function useSceneLoading(sceneKey: string | number): { phase: 'loading' | 'leaving' | 'ready'; done: number; total: number; built: () => void } {
  const [phase, setPhase] = useState<'loading' | 'leaving' | 'ready'>(() => (sceneShownWhole.has(sceneKey) ? 'ready' : 'loading'));
  const [isBuilt, setBuilt] = useState(false);
  const progress = useSyncExternalStore(subscribeLoadProgress, loadProgress, loadProgress);
  const [baseline] = useState(() => loadProgress().started);
  const built = useCallback(() => setBuilt(true), []);

  useEffect(() => {
    if (phase !== 'loading' || !isBuilt || progress.pending > 0) return;
    const settle = window.setTimeout(() => {
      sceneShownWhole.add(sceneKey);
      setPhase('leaving');
    }, SETTLE_MS);
    return () => window.clearTimeout(settle);
  }, [phase, isBuilt, progress.pending, progress.started, sceneKey]);

  useEffect(() => {
    if (phase !== 'loading' || !isBuilt) return;
    // Not marked as shown whole: a view of this flat opened again waits for what is still missing.
    const reveal = window.setTimeout(() => setPhase('leaving'), REVEAL_AFTER_BUILT_MS);
    return () => window.clearTimeout(reveal);
  }, [phase, isBuilt]);

  useEffect(() => {
    if (phase === 'leaving') {
      const fade = window.setTimeout(() => setPhase('ready'), FADE_MS);
      return () => window.clearTimeout(fade);
    }
    if (phase !== 'loading') return;
    const cap = window.setTimeout(() => setPhase('leaving'), MAX_WAIT_MS);
    return () => window.clearTimeout(cap);
  }, [phase]);

  const total = Math.max(0, progress.started - baseline);
  return { phase, done: Math.max(0, total - progress.pending), total, built };
}

/** The sky behind everything (`lib/design3d/environment`), remade when the hour changes its colours. */
function SkyBackground({ top, horizon }: { top: string; horizon: string }) {
  const texture = useMemo(() => skyTexture(top, horizon), [top, horizon]);
  useEffect(() => () => texture.dispose(), [texture]);
  return <primitive attach="background" object={texture} />;
}

// Physical keys, so W is W on a Georgian layout too (it types წ there).
const PAN_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
/** Metres per second the view slides at; shift doubles it. */
const PAN_SPEED = 3.2;

// Scratch objects, so the per-frame work allocates nothing.
const tempVector = new THREE.Vector3();
const tempVector2 = new THREE.Vector3();
const tempVector3 = new THREE.Vector3();
/**
 * The arrows a decor piece has no use for: joinery and boxes stand on the floor (no bottom arrow),
 * and a kitchen's corner leg is its worktop's height and fixed at its corner end — only its free
 * end moves.
 */
function hiddenHandles(piece: Pick<DecorPiece, 'family' | 'params'>): DecorHandle[] {
  if (piece.params.corner) return ['bottom', 'top', piece.params.corner === 'right' ? 'left' : 'right'];
  return standsOnFloor(piece) ? ['bottom'] : [];
}

const dragFloorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const dragWallPlane = new THREE.Plane();
const dragWallNormal = new THREE.Vector3();
const dragWallPoint = new THREE.Vector3();
const dragRaycaster = new THREE.Raycaster();
const dragNdc = new THREE.Vector2();
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const dragHit = new THREE.Vector3();

/** Distance the pointer must travel before a press becomes a drag rather than a tap. */
const DRAG_THRESHOLD_PX = 5;

interface OpeningDragState {
  room: PlanRoom;
  opening: PlanRoom['openings'][number];
  edge: NonNullable<ReturnType<typeof edgeOf>>;
  trim: THREE.Object3D;
  startX: number;
  startY: number;
  moved: boolean;
  t: number;
}

interface WallDragState {
  wallId: string;
  normal: Vec2;
  start: Vec2;
  distance: number;
  moved: boolean;
  ghost: THREE.Mesh;
}

interface PointDragState {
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

interface DragState {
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

type Callbacks = Pick<Viewer3DProps, 'onHoverItem' | 'onSelectItem' | 'onSelectSurface' | 'onPlaceItem' | 'onMoveOpening' | 'onResizeDecor' | 'onResizeShower' | 'onMoveDecor' | 'onCarryPlaced' | 'onSelectElement' | 'onOffsetWall' | 'onMoveColumn' | 'onMoveElectrical' | 'onPaint' | 'onLockedDrag'> & { lockItems?: boolean };

function SceneContent({
  plan,
  scene,
  focusRoomId = null,
  selectedItemId = null,
  wallMode = DEFAULT_WALL_MODE,
  viewMode = 'orbit',
  editMode = 'furniture',
  carryingItemId = null,
  onCarryPlaced,
  selectedOpeningId = null,
  electrical = [],
  structureLocked = true,
  onSelectElement,
  onOffsetWall,
  onMoveColumn,
  onMoveElectrical,
  onHoverItem,
  onSelectItem,
  onSelectSurface,
  paintScope = null,
  onPaint,
  onPlaceItem,
  lockItems = false,
  onLockedDrag,
  onMoveOpening,
  onResizeDecor,
  onResizeShower,
  onMoveDecor,
  selectedElement = null,
  frameKey,
  onApi,
  readOnly = false,
  daylight,
  onBuilt,
}: Viewer3DProps & { daylight: Daylight; /** Called once, after the first build has asked for every file it needs. */ onBuilt?: () => void }) {
  const style = getStyle(scene.styleId);
  const { camera, gl, scene: threeScene, invalidate: requestFrame } = useThree();
  // The shadow map is drawn only when the scene changed (gotcha 26): every frame asked for from
  // here — a file landing, a drag, a light — flags it, and so does every render of this
  // component (below). The frames drei's orbit asks for, and the walk-through's, only move the
  // camera: they draw the picture with the shadows as they were, not the 2048² map again.
  const invalidate = useCallback(() => {
    redrawShadows(gl);
    requestFrame();
  }, [gl, requestFrame]);
  useEffect(() => redrawShadows(gl));
  // A frame of a live move — a carried or dragged piece, a wall, a fitting, an opening sliding
  // under the pointer — draws the picture but not the shadow map: every mesh casts a shadow, so
  // redrawing the map doubled each frame's draw calls and a drag ran at half the frame rate.
  // The moved thing's shadow waits at its old spot until the release, whose store change (or
  // `invalidate`) redraws the map once.
  const moveFrame = requestFrame;
  const orbitRef = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const walking = viewMode === 'walk';

  // The ground the flat stands on, centred under it (its grid is ruled in world coordinates,
  // so it lines up with the plan wherever the plane is). Scenery: nothing can pick it.
  const ground = useMemo(() => buildGround(), []);
  useEffect(
    () => () => {
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
    },
    [ground]
  );
  const groundCentre = useMemo(() => {
    const points = plan.rooms.flatMap((room) => room.polygon);
    if (points.length === 0) return { x: 0, z: 0 };
    const xs = points.map((p) => p.x);
    const zs = points.map((p) => p.z);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
  }, [plan.rooms]);

  // Exposure follows the hour: a touch over 1 by day, well under at night.
  useEffect(() => {
    gl.toneMappingExposure = daylight.exposure;
    invalidate();
  }, [gl, daylight.exposure, invalidate]);

  // A model, a fixture or a texture landing is put into the scene as it arrives, outside React:
  // every first load is counted (`loadProgress`), and the frame asked for here is drawn after
  // the handlers that put it in place have run. A file already in a cache is put in place while
  // the change that asked for it is drawn.
  useEffect(() => {
    const unsubscribe = subscribeLoadProgress(() => invalidate());
    return () => {
      unsubscribe();
    };
  }, [invalidate]);

  // -------------------------------------------------------------------------
  // Keyboard panning (orbit view)
  // -------------------------------------------------------------------------

  /**
   * WASD and the arrows slide the view across the flat. The camera and its orbit target move
   * together along the camera's own forward and right, projected onto the floor, so "W"
   * always means "up the screen" whichever way the view has been turned.
   */
  const panKeys = useRef(new Set<string>());
  useEffect(() => {
    if (walking) return;
    const pressed = panKeys.current;
    // The mouse: drag turns the view (either button), the wheel zooms, the middle button
    // pans. While Space is held a drag pans instead, while Shift is held it moves through
    // the space (dolly) — the scheme the studio's help card describes.
    const setButtons = (left: number) => {
      const orbit = orbitRef.current;
      if (orbit) orbit.mouseButtons = { LEFT: left, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    };
    setButtons(THREE.MOUSE.ROTATE);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable)) return;
      if (event.code === 'Space') {
        setButtons(THREE.MOUSE.PAN);
        event.preventDefault();
        return;
      }
      if (event.key === 'Shift') {
        setButtons(THREE.MOUSE.DOLLY);
        return;
      }
      if (!PAN_KEYS.has(event.code)) return;
      pressed.add(event.code);
      event.preventDefault();
      // The slide runs in the frame loop below, which asks for the next frame while a key is held.
      invalidate();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === 'Shift') setButtons(THREE.MOUSE.ROTATE);
      pressed.delete(event.code);
    };
    const onBlur = () => {
      pressed.clear();
      setButtons(THREE.MOUSE.ROTATE);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      pressed.clear();
    };
  }, [walking, invalidate]);

  useFrame((_, delta) => {
    if (walking) return;
    const pressed = panKeys.current;
    if (pressed.size === 0) return;
    const forward = (pressed.has('KeyW') || pressed.has('ArrowUp') ? 1 : 0) - (pressed.has('KeyS') || pressed.has('ArrowDown') ? 1 : 0);
    const right = (pressed.has('KeyD') || pressed.has('ArrowRight') ? 1 : 0) - (pressed.has('KeyA') || pressed.has('ArrowLeft') ? 1 : 0);
    if (forward === 0 && right === 0) return;
    const fast = pressed.has('ShiftLeft') || pressed.has('ShiftRight');
    const step = PAN_SPEED * (fast ? 2 : 1) * Math.min(delta, 0.05);
    // Camera forward on the floor plane; right is perpendicular to it.
    camera.getWorldDirection(tempVector);
    tempVector.y = 0;
    if (tempVector.lengthSq() < 1e-6) tempVector.set(0, 0, -1);
    tempVector.normalize();
    tempVector2.set(-tempVector.z, 0, tempVector.x);
    tempVector3.set(0, 0, 0).addScaledVector(tempVector, forward * step).addScaledVector(tempVector2, right * step);
    camera.position.add(tempVector3);
    const orbit = orbitRef.current;
    if (orbit) {
      orbit.target.add(tempVector3);
      orbit.update();
    }
    invalidate();
  });

  /**
   * The parent's callbacks, always current, without being dependencies. The drag listeners
   * below are expensive to re-subscribe, and a parent that passes a fresh arrow function on
   * every render would otherwise re-subscribe them on every render.
   */
  const callbacks = useRef<Callbacks>({});
  callbacks.current = { onHoverItem, onSelectItem, onSelectSurface, onPlaceItem, onMoveOpening, onResizeDecor, onResizeShower, onMoveDecor, onCarryPlaced, onSelectElement, onOffsetWall, onMoveColumn, onMoveElectrical, onPaint, onLockedDrag, lockItems };
  // Doors and windows are grabbed in openings mode, and in build mode once unlocked.
  // Doors and windows are grabbed in build mode once the structure is unlocked.
  const editingOpenings = editMode === 'build' && !structureLocked;
  const building = editMode === 'build';
  const wiring = editMode === 'electrical';
  const finishing = editMode === 'finishes';

  // One material factory per style; disposed when the style changes or the viewer unmounts.
  const materials = useMemo(() => new StyleMaterials(style), [style]);
  useEffect(() => () => materials.dispose(), [materials]);
  // The page-wide caches let go of this renderer as the view goes (`gpuRelease.ts`): they hold a
  // dispose listener of every renderer that drew them, and through it the whole old flat.
  useEffect(
    () => () => {
      releaseCachedModels();
      releaseGhostMaterials();
      releaseDecorMaterials();
      releaseVariantMaterials();
      releaseShowerGlassMaterials();
    },
    []
  );

  // The electrical layer's fittings, rebuilt when the layer or the plan changes; the lights
  // that are switched on become point lights below.
  const shellOptions = useMemo(
    () => ({
      // Inside the flat you want the ceiling; from outside you want to see in.
      showCeiling: walking,
      onlyRoomId: walking ? null : focusRoomId,
    }),
    [walking, focusRoomId]
  );
  // With one room in focus the others are gone — their fittings, lights and warnings too.
  const roomFilter = useMemo(() => visibleRoomIds(plan, shellOptions), [plan, shellOptions]);
  // The fittings read only where the hanging lamps hang, so moving the rest of the furniture
  // leaves them as they are.
  const lampsKey = hangingLampsKey(scene.items);
  const hangingLamps = useMemo(() => JSON.parse(lampsKey) as HangingLamp[], [lampsKey]);
  const electricalGroup = useMemo(() => buildElectrical(plan, electrical, materials, { rooms: roomFilter, hangingLamps, decor: scene.decor }), [plan, electrical, materials, roomFilter, hangingLamps, scene.decor]);
  useEffect(() => () => disposeOwnedGeometry(electricalGroup), [electricalGroup]);
  // After dusk: a light per room, its switched-on fittings merged (`nightLights`, gotcha 25).
  const roomLights = useMemo(() => nightLights(plan, electrical, roomFilter), [plan, electrical, roomFilter]);
  // The radiators hang on the plan's technical points; they change with the plan alone.
  const radiatorGroup = useMemo(() => buildRadiators(plan, style, roomFilter), [plan, style, roomFilter]);
  // Its sections are instanced runs, whose per-section buffers go with the group.
  useEffect(() => () => disposeOwnedGeometry(radiatorGroup), [radiatorGroup]);
  // So does the equipment bought for them: the panel, the boiler, the air conditioners, hoods and fans, the drains.
  const equipmentGroup = useMemo(() => buildEquipment(plan, roomFilter), [plan, roomFilter]);
  // A boiler's cupboard is built in code, its boxes its own.
  useEffect(() => () => disposeOwnedGeometry(equipmentGroup), [equipmentGroup]);

  // The joinery and boxes as floor the furniture keeps out of when it is moved (`joineryObstacles`).
  // Read with each housing naming its furniture (`adoptHoused`), so a design saved before they did lets a WC stand at its box.
  const joinery = useMemo(() => joineryObstacles(adoptHoused(scene.decor ?? [], scene.items, plan.rooms), plan.rooms), [scene.decor, scene.items, plan.rooms]);
  // The custom wall decor, rebuilt when it, the plan or the rooms in view change — not with the furniture.
  const decorGroup = useMemo(() => buildDecor(plan, scene.decor, roomFilter), [plan, scene.decor, roomFilter]);
  useEffect(() => () => disposeOwnedGeometry(decorGroup), [decorGroup]);
  // The showers' trays and glass, rebuilt with the furniture (a few boxes a shower).
  const showerGlassGroup = useMemo(() => buildShowerGlass(plan, scene.items, roomFilter), [plan, scene.items, roomFilter]);
  useEffect(() => () => disposeOwnedGeometry(showerGlassGroup), [showerGlassGroup]);
  // The selected wall decor piece's arrows, to resize it (`decorHandles`): one group for the viewer's life.
  const decorHandles = useMemo(() => makeDecorHandles(), []);
  useEffect(() => () => disposeOwnedGeometry(decorHandles), [decorHandles]);
  // The selected shower's arrows, to resize its tray and glass (`showerHandles`).
  const showerHandles = useMemo(() => makeShowerHandles(), []);
  useEffect(() => () => disposeOwnedGeometry(showerHandles), [showerHandles]);

  // The room shells change only with the plan, the finishes or the style — not with furniture.
  const shell = useMemo(
    () => buildRoomShells(plan, scene.finishes, style, materials, shellOptions),
    [plan, scene.finishes, style, materials, shellOptions]
  );
  useEffect(() => () => disposeOwnedGeometry(shell), [shell]);
  // The finishes the new shells no longer wear — a tile painted over, a room out of focus a
  // while — are let go with their maps; every tile tried used to stay on the GPU all session.
  useEffect(() => {
    const worn = new Set<THREE.Material>();
    shell.traverse((child) => {
      if (child instanceof THREE.Mesh) for (const material of Array.isArray(child.material) ? child.material : [child.material]) worn.add(material);
    });
    materials.releaseUnused(worn);
  }, [shell, materials]);

  // In openings mode every door and window wears its translucent slab — the handle to
  // grab — and the selected one is a shade stronger. Off the mode they leave the raycast
  // layer entirely, so they can never sit between the pointer and a sofa.
  useEffect(() => {
    shell.traverse((child) => {
      if (child.name !== OPENING_SLAB_NAME || !(child instanceof THREE.Mesh)) return;
      const data = child.parent?.userData as SceneUserData | undefined;
      const selected = !!selectedOpeningId && data?.openingId === selectedOpeningId;
      child.layers.set(editingOpenings ? 0 : HIDDEN_LAYER);
      (child.material as THREE.MeshBasicMaterial).opacity = selected ? 0.55 : 0.28;
    });
    invalidate();
  }, [shell, editingOpenings, selectedOpeningId, invalidate]);

  // The furniture lives in one long-lived group that is reconciled against the item list.
  const itemsGroup = useMemo(() => {
    const group = new THREE.Group();
    group.name = 'items';
    return group;
  }, []);
  useLayoutEffect(() => {
    syncPlacedItems(itemsGroup, scene.items, visibleRoomIds(plan, shellOptions));
    invalidate();
  }, [itemsGroup, scene.items, plan, shellOptions, invalidate]);

  // The shells, fittings and radiators were built while rendering, the furniture in the layout
  // effect above: by now the first scene has asked for every model and texture it needs.
  const builtRef = useRef(onBuilt);
  useEffect(() => {
    builtRef.current?.();
  }, []);

  const itemsById = useMemo(
    () => new Map(scene.items.map((item) => [item.id, item])),
    [scene.items]
  );

  // -------------------------------------------------------------------------
  // Selection outlines
  // -------------------------------------------------------------------------

  const outlines = useMemo(() => ({ hover: makeOutline(), active: makeOutline() }), []);

  // Tight passages: an amber box around every piece a person could not get past. One outline
  // per flagged item, rebuilt when the furniture changes; the pool is disposed with the scene.
  const warnings = useMemo(() => new THREE.Group(), []);
  useEffect(() => {
    for (const child of [...warnings.children]) {
      warnings.remove(child);
      disposeOutline(child as THREE.LineSegments);
    }
    if (walking) {
      invalidate();
      return;
    }
    const flagged = tightSpotsByItem(plan.rooms, scene.items);
    for (const item of scene.items) {
      if (!flagged.has(item.id) || !item.product) continue;
      if (roomFilter && !roomFilter.has(item.roomId)) continue;
      const line = makeOutline();
      applyOutline(line, item, 0xf59e0b);
      warnings.add(line);
    }
    invalidate();
  }, [warnings, plan.rooms, scene.items, walking, roomFilter, invalidate]);
  useEffect(() => () => warnings.children.forEach((c) => disposeOutline(c as THREE.LineSegments)), [warnings]);

  useEffect(() => {
    const { hover, active } = outlines;
    return () => {
      disposeOutline(hover);
      disposeOutline(active);
    };
  }, [outlines]);

  useEffect(() => {
    if (dragging || carryingItemId) return; // the drag and carry loops drive the outline themselves
    const selected = selectedItemId ? itemsById.get(selectedItemId) : null;
    // A turn that left the piece overlapping something is shown in red until it is dragged
    // somewhere it fits — the same colour a refused drop uses, so it reads as one rule.
    const room = selected ? plan.rooms.find((r) => r.id === selected.roomId) : undefined;
    const fits = !selected || !room || isPlacementValid(room, selected, withJoinery(scene.items, joinery, selected.id), plan.rooms);
    applyOutline(outlines.active, selected ?? null, fits ? 0x6c47ff : 0xef4444);
    applyOutline(
      outlines.hover,
      hoveredId && hoveredId !== selectedItemId ? itemsById.get(hoveredId) : null,
      0xb9a6ff
    );
    invalidate();
  }, [outlines, selectedItemId, hoveredId, itemsById, dragging, carryingItemId, plan.rooms, scene.items, joinery, invalidate]);

  /**
   * Carrying: an item just added rides on the pointer. The camera stays put (orbit off), the
   * outline says whether the spot under the pointer fits, and a click sets it down only when
   * it does. Starts by showing where the item is now, so a click without moving still lands.
   */
  useEffect(() => {
    const canvas = gl.domElement;
    if (!carryingItemId) {
      carryRef.current = null;
      return;
    }
    const item = itemsById.get(carryingItemId);
    const room = plan.rooms.find((r) => r.id === item?.roomId);
    if (!item || !room) {
      carryRef.current = null;
      return;
    }
    const initial = snapPlacement(room, item, { position: item.position, rotation: item.rotation }, withJoinery(scene.items, joinery, item.id), plan.rooms);
    carryRef.current = { itemId: carryingItemId, room, result: initial };
    applyOutline(outlines.active, { ...item, position: initial.position, rotation: initial.rotation }, initial.valid ? 0x22c55e : 0xef4444);
    outlines.hover.visible = false;
    invalidate();
    const orbit = orbitRef.current;
    if (orbit) orbit.enabled = false;
    canvas.style.cursor = 'crosshair';
    return () => {
      if (orbit) orbit.enabled = true;
      canvas.style.cursor = 'default';
    };
  }, [carryingItemId, itemsById, plan.rooms, scene.items, joinery, outlines, gl, invalidate]);

  /** Converts a screen position into a point on the horizontal plane at `planeY`. */
  const floorPoint = useCallback(
    (clientX: number, clientY: number, planeY: number): Vec2 | null => {
      const rect = gl.domElement.getBoundingClientRect();
      dragNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      dragRaycaster.setFromCamera(dragNdc, camera);
      dragPlane.constant = -planeY;
      const hit = dragRaycaster.ray.intersectPlane(dragPlane, dragHit);
      return hit ? { x: hit.x, z: hit.z } : null;
    },
    [camera, gl]
  );

  /** The room surface — floor or wall — under a screen position, with the point hit and the face's normal. */
  const surfaceAt = useCallback(
    (clientX: number, clientY: number): { data: SceneUserData; point: THREE.Vector3; normal: THREE.Vector3 | null } | null => {
      const rect = gl.domElement.getBoundingClientRect();
      dragNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      dragRaycaster.setFromCamera(dragNdc, camera);
      // The cut-away walls live on the hidden layer, which the raycaster does not test.
      for (const hit of dragRaycaster.intersectObject(shell, true)) {
        const data = hit.object.userData as SceneUserData | undefined;
        if (data?.pickKind === 'surface' && data.roomId && (data.surface === 'wall' || data.surface === 'floor')) return { data, point: hit.point, normal: hit.face?.normal ?? null };
      }
      return null;
    },
    [camera, gl, shell]
  );

  /**
   * What of the room itself lies under a screen position — a floor, a wall, a zone — seen
   * straight through the furniture, the fittings and the doors. The finishes mode picks with
   * this and nothing else, so while walls and floors are being painted nothing else in the
   * flat can be clicked or selected.
   */
  const shellHitAt = useCallback(
    (clientX: number, clientY: number): { data: SceneUserData; point: THREE.Vector3; normal: THREE.Vector3 | null } | null => {
      const rect = gl.domElement.getBoundingClientRect();
      dragNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      dragRaycaster.setFromCamera(dragNdc, camera);
      for (const hit of dragRaycaster.intersectObject(shell, true)) {
        const data = hit.object.userData as SceneUserData | undefined;
        if (!data?.roomId) continue;
        if (data.pickKind === 'zone' || (data.pickKind === 'surface' && (data.surface === 'wall' || data.surface === 'floor'))) return { data, point: hit.point, normal: hit.face?.normal ?? null };
      }
      return null;
    },
    [camera, gl, shell]
  );

  /**
   * The fitting already standing under a screen position, if any. The page asks before it
   * puts an armed one down: a click on a socket that is already on the wall means "this
   * one", not "another one on top of it".
   */
  const electricalAt = useCallback(
    (clientX: number, clientY: number): string | null => {
      const rect = gl.domElement.getBoundingClientRect();
      dragNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      dragRaycaster.setFromCamera(dragNdc, camera);
      for (const hit of dragRaycaster.intersectObject(electricalGroup, true)) {
        // `tag` stamps the subtree as it stands, and a fitting's model is added to it a
        // beat later when its file arrives — so the meshes actually hit are usually
        // untagged. The id is on one of their forebears; walk up until it turns up.
        for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) {
          const id = (node.userData as SceneUserData | undefined)?.electricalId;
          if (id) return id;
          if (node === electricalGroup) break;
        }
      }
      return null;
    },
    [camera, gl, electricalGroup]
  );

  /**
   * Whose wall a hit on a wall is (`lib/design3d/wallSide`): the room face is the room's own,
   * a far face the room's behind it, and the outside of the flat nobody's (null) — a brush
   * there paints nothing, where it used to paint the room inside.
   */
  const wallSideOf = useCallback((data: SceneUserData, point: THREE.Vector3, normal: THREE.Vector3 | null): WallSide | null => wallSideAt(data, point, normal), []);

  /**
   * The wall face under a screen position, for hanging a piece on: the room it belongs to
   * (its own side, or the room behind a far face — `wallSideOf`), the wall, the spot and the
   * height the pointer met it at. Null over the floor, the furniture or nothing at all.
   */
  const hangTargetAt = useCallback(
    (clientX: number, clientY: number): { room: PlanRoom; wallIndex: number; at: Vec2; y: number } | null => {
      const hit = surfaceAt(clientX, clientY);
      if (!hit || hit.data.surface !== 'wall') return null;
      const side = wallSideOf(hit.data, hit.point, hit.normal);
      const room = side ? plan.rooms.find((r) => r.id === side.roomId) : undefined;
      if (!side || !room || side.wallIndex == null) return null;
      return { room, wallIndex: side.wallIndex, at: { x: hit.point.x, z: hit.point.z }, y: hit.point.y };
    },
    [surfaceAt, wallSideOf, plan.rooms]
  );

  /** The floor tile or wall strip a screen position would paint, for the scope in hand. */
  const paintTargetAt = useCallback(
    (clientX: number, clientY: number): PaintTarget | null => {
      if (!paintScope) return null;
      const hit = shellHitAt(clientX, clientY);
      if (!hit) return null;
      // A drawn zone lies on the floor: a tile is painted over it like anywhere else.
      if (hit.data.pickKind === 'zone' && paintScope !== 'cell') return null;
      const spot = { x: hit.point.x, z: hit.point.z };
      if (paintScope === 'cell') {
        if (hit.data.surface === 'wall') return null;
        const room = plan.rooms.find((r) => r.id === hit.data.roomId);
        const cell = room ? cellAt(room, spot) : null;
        return room && cell ? { roomId: room.id, surface: 'floor', cell } : null;
      }
      if (hit.data.surface !== 'wall') return null;
      const side = wallSideOf(hit.data, hit.point, hit.normal);
      const room = side ? plan.rooms.find((r) => r.id === side.roomId) : undefined;
      const edge = side && room && side.wallIndex != null ? roomEdges(room.polygon).find((e) => e.index === side.wallIndex) : null;
      if (!room || !edge) return null;
      const s = Math.max(0, Math.min(edge.length, (spot.x - edge.a.x) * edge.dir.x + (spot.z - edge.a.z) * edge.dir.z));
      const span = stripAt(edge, s);
      // The one scope that reads the height of the click: a square metre of wall, not a
      // strip of it floor to ceiling.
      if (paintScope === 'patch') {
        const y = Math.max(0, Math.min(room.heightM, hit.point.y));
        return { roomId: room.id, surface: 'wall', wallIndex: edge.index, span, patch: patchAt(edge, room.heightM, s, y) };
      }
      return { roomId: room.id, surface: 'wall', wallIndex: edge.index, span };
    },
    [paintScope, shellHitAt, wallSideOf, plan.rooms]
  );

  /** The tile or strip under the pointer, lit up while painting. */
  const paintGlow = useMemo(() => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x6c47ff, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }));
    mesh.visible = false;
    mesh.renderOrder = 7;
    mesh.userData.key = '';
    return mesh;
  }, []);
  useEffect(
    () => () => {
      paintGlow.geometry.dispose();
      (paintGlow.material as THREE.Material).dispose();
    },
    [paintGlow]
  );
  const showPaintGlow = useCallback(
    (target: PaintTarget | null) => {
      const key = !target ? '' : target.surface === 'floor' ? `${target.roomId}|f|${target.cell[0]}|${target.cell[1]}` : `${target.roomId}|w|${target.wallIndex}|${target.patch ? target.patch.join(',') : target.span.from}`;
      if (paintGlow.userData.key === key) return;
      paintGlow.userData.key = key;
      invalidate();
      const room = target ? plan.rooms.find((r) => r.id === target.roomId) : null;
      if (!target || !room) {
        paintGlow.visible = false;
        return;
      }
      const positions: number[] = [];
      if (target.surface === 'floor') {
        // A fan over the tile's outline (a square clipped to the room is convex, or near enough).
        const outline = cellPolygon(room, target.cell);
        for (let i = 1; i + 1 < outline.length; i++) for (const p of [outline[0], outline[i], outline[i + 1]]) positions.push(p.x, 0.02, p.z);
      } else {
        const edge = roomEdges(room.polygon).find((e) => e.index === target.wallIndex);
        if (edge) {
          const at = (along: number, y: number) => [edge.a.x + edge.dir.x * along + edge.inward.x * 0.012, y, edge.a.z + edge.dir.z * along + edge.inward.z * 0.012];
          // A strip is the whole height of the wall — this wall's, which may have been given
          // one of its own — and a patch is one square metre of it.
          const wallTop = wallHeightFor(plan, wallForEdge(plan, room, edge), room);
          const box = target.patch ? patchSpansOnWall(edge, room.heightM, wallTop, target.patch) : { along: target.span, up: { from: 0, to: wallTop } };
          if (box) {
            const { from, to } = box.along;
            const [low, high] = [box.up.from, box.up.to];
            positions.push(...at(from, low), ...at(to, low), ...at(to, high), ...at(from, low), ...at(to, high), ...at(from, high));
          }
        }
      }
      paintGlow.geometry.dispose();
      paintGlow.geometry = new THREE.BufferGeometry();
      paintGlow.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      paintGlow.visible = positions.length > 0;
    },
    [paintGlow, plan, invalidate]
  );
  // Leaving the paint scope, or a plan that changed under the glow, puts it out.
  useEffect(() => {
    if (!paintScope || editMode !== 'finishes') showPaintGlow(null);
  }, [paintScope, editMode, showPaintGlow, plan]);

  /** Where a fitting of `kind` goes for a screen position: the wall under the pointer, else the floor. */
  const fixtureSpotAt = useCallback(
    (kind: ElectricalKind, clientX: number, clientY: number): { position: Vec2; roomId: string } | null => {
      if (ELECTRICAL_KINDS[kind].placement === 'wall') {
        const hit = surfaceAt(clientX, clientY);
        if (hit?.data.surface === 'wall') return { position: { x: hit.point.x, z: hit.point.z }, roomId: hit.data.roomId };
      }
      const point = floorPoint(clientX, clientY, 0);
      const room = point ? roomAtPoint(plan.rooms, point) : null;
      if (point && room) return { position: point, roomId: room.id };
      // Pointing at a wall from outside the room's floor: the wall still says which room.
      const hit = surfaceAt(clientX, clientY);
      return hit ? { position: { x: hit.point.x, z: hit.point.z }, roomId: hit.data.roomId } : null;
    },
    [surfaceAt, floorPoint, plan.rooms]
  );

  /** The ghost fitting shown while an electrical tile is dragged over the view. */
  const previewRef = useRef<THREE.Group | null>(null);
  /** Where the ghost stands (kind, room and spot to the centimetre): built again only when that changes. */
  const previewSpot = useRef<string | null>(null);
  // Frames of a move, as a dragged piece's: the shadow map waits for the drop.
  const clearPreview = useCallback(() => {
    const ghost = previewRef.current;
    previewSpot.current = null;
    if (!ghost) return;
    previewRef.current = null;
    threeScene.remove(ghost);
    disposeOwnedGeometry(ghost);
    moveFrame();
  }, [threeScene, moveFrame]);
  useEffect(() => () => clearPreview(), [clearPreview]);

  // -------------------------------------------------------------------------
  // Camera framing
  // -------------------------------------------------------------------------

  // The plan, readable by the framing effect without being a dependency of it: editing the
  // flat must not move the camera (see `frameKey`).
  const planRef = useRef(plan);
  planRef.current = plan;
  // Before the frame is drawn (a layout effect), so a new framing is never seen arriving.
  useLayoutEffect(() => {
    if (walking) return;
    const { position, target } = frameFor(planRef.current, focusRoomId);
    camera.position.set(...position);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = 48;
      camera.updateProjectionMatrix();
    }
    const orbit = orbitRef.current;
    if (orbit) {
      orbit.target.set(...target);
      orbit.update();
    } else {
      camera.lookAt(...target);
    }
    invalidate();
    // A new flat, a different room in focus, or stepping out of the walk-through.
  }, [frameKey, focusRoomId, camera, walking, invalidate]);

  // The overlay's zoom and frame buttons drive the camera through this.
  useEffect(() => {
    if (!onApi) return;
    const api: ViewerApi = {
      zoom: (factor) => {
        const orbit = orbitRef.current;
        if (!orbit) return;
        const target = orbit.target;
        camera.position.sub(target).multiplyScalar(factor).add(target);
        orbit.update();
        invalidate();
      },
      reset: () => {
        const { position, target } = frameFor(planRef.current, focusRoomId);
        camera.position.set(...position);
        const orbit = orbitRef.current;
        if (orbit) {
          orbit.target.set(...target);
          orbit.update();
        }
        invalidate();
      },
      carryPose: () => {
        const carry = carryRef.current;
        return carry?.result ? { position: carry.result.position, rotation: carry.result.rotation, roomId: carry.room.id, elevationM: carry.result.elevationM } : null;
      },
      floorPointAt: (clientX, clientY) => {
        const point = floorPoint(clientX, clientY, 0);
        if (!point) return null;
        return { position: point, roomId: roomAtPoint(plan.rooms, point)?.id ?? null };
      },
      dropCarriedAt: (clientX, clientY) => {
        const carry = carryRef.current;
        if (!carry) return false;
        carryUpdateRef.current?.(clientX, clientY);
        if (!carry.result?.valid) return false;
        callbacks.current.onPlaceItem?.(carry.itemId, carry.result.position, carry.result.rotation, carry.room.id, carry.result.elevationM);
        callbacks.current.onCarryPlaced?.(carry.itemId);
        return true;
      },
      moveCarriedTo: (clientX, clientY) => carryUpdateRef.current?.(clientX, clientY),
      fixtureSpotAt,
      electricalAt,
      previewElectricalAt: (kind, clientX, clientY) => {
        const spot = fixtureSpotAt(kind, clientX, clientY);
        const room = spot ? plan.rooms.find((r) => r.id === spot.roomId) : null;
        if (!spot || !room) {
          clearPreview();
          return false;
        }
        const at = `${kind}:${room.id}:${Math.round(spot.position.x * 100)}:${Math.round(spot.position.z * 100)}`;
        if (previewRef.current && previewSpot.current === at) return true;
        const placed = placeElectrical(underCeiling(room, plan), kind, spot.position, 'preview');
        const ghost = buildFitting(underCeiling(room, plan), placed, materials, { preview: true, decor: scene.decor });
        clearPreview();
        if (!ghost) return false;
        ghost.renderOrder = 6;
        threeScene.add(ghost);
        previewRef.current = ghost;
        previewSpot.current = at;
        moveFrame();
        return true;
      },
      clearElectricalPreview: clearPreview,
      screenshot: () => {
        try {
          // Render first: without `preserveDrawingBuffer` the canvas is blank between frames.
          gl.render(threeScene, camera);
          return gl.domElement.toDataURL('image/png');
        } catch {
          return null;
        }
      },
      cameraPose: () => {
        const target = orbitRef.current?.target ?? new THREE.Vector3();
        return { position: [camera.position.x, camera.position.y, camera.position.z], target: [target.x, target.y, target.z] };
      },
    };
    onApi(api);
    return () => onApi(null);
  }, [onApi, camera, gl, threeScene, plan, focusRoomId, floorPoint, fixtureSpotAt, electricalAt, materials, clearPreview, invalidate]);

  // -------------------------------------------------------------------------
  // Doll's-house cutaway
  // -------------------------------------------------------------------------

  /**
   * Hide any wall the camera is on the outward side of.
   *
   * From outside this is the doll's-house cutaway. From *inside* it does something equally
   * necessary: adjacent rooms each extrude their own wall into the gap between them, so the
   * partition exists twice and the two coplanar faces z-fight into black patches. The room
   * you are standing in is on the inward side of its own wall and on the outward side of its
   * neighbour's, so the same rule keeps exactly one of them.
   */
  // Everything that stands with a wall — the wall and its low stub, its skirting board and
  // cornice, the doors and windows in it, a beam — found once per shell rather than by walking
  // the whole graph every frame.
  const wallParts = useMemo(() => {
    const parts: Array<{ object: THREE.Object3D; cut: WallCut }> = [];
    for (const root of [shell, decorGroup]) {
      root.traverse((child) => {
        const cut = child.userData.wallCut as WallCut | undefined;
        if (cut) parts.push({ object: child, cut });
      });
    }
    return parts;
  }, [shell, decorGroup]);

  // Inside the flat the walk-through keeps the cutaway: it takes away the neighbour's half of
  // a shared wall, which is behind the one you see.
  const shownWallMode: WallMode = walking ? 'cutaway' : wallMode;
  const editingOpeningsRef = useRef(editingOpenings);
  useEffect(() => {
    editingOpeningsRef.current = editingOpenings;
  }, [editingOpenings]);
  useEffect(() => invalidate(), [shownWallMode, invalidate]);
  /** Whether each part was shown last frame, so its layers are walked only when that changes. */
  const partShown = useRef(new WeakMap<THREE.Object3D, boolean>());

  useFrame(() => {
    for (const part of wallParts) {
      // Whether this wall is between the camera and its room. Measured from the wall — its mesh
      // sits at the origin with the geometry in world coordinates, and measuring from *there*
      // hid whichever half of a shared wall faced away from the plan's corner, so up close
      // the camera saw the back of the other room's half, and a click painted that room.
      const { cut } = part;
      const facing = !!cut.outward && !!cut.mid && cameraFacesWall(cut.outward, cut.mid, camera.position);
      const visible = wallPartVisible(shownWallMode, cut.kind, facing, cut.exterior);
      part.object.visible = visible;
      // A part taken away must not catch the pointer either: the raycaster ignores this layer,
      // so the furniture behind it stays clickable. A door's or window's model arrives after
      // the shell is built, so a hidden one is put on the layer again every frame.
      if (partShown.current.get(part.object) !== visible || !visible) {
        // The opening's slab answers only in openings mode (the effect above).
        part.object.traverse((child) => child.layers.set(visible && (child.name !== OPENING_SLAB_NAME || editingOpeningsRef.current) ? 0 : HIDDEN_LAYER));
        partShown.current.set(part.object, visible);
      }
    }
  });

  // -------------------------------------------------------------------------
  // Pointer picking
  // -------------------------------------------------------------------------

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

  const dragRef = useRef<DragState | null>(null);
  /** The item riding on the pointer, where it would land, and the press that may set it down. */
  const carryRef = useRef<{ itemId: string; room: PlanRoom; result: SnapResult | null; pressX?: number; pressY?: number } | null>(null);
  /** Moves the carried item to a screen point; set by the pointer effect, called from R3F handlers too. */
  const carryUpdateRef = useRef<((clientX: number, clientY: number) => void) | null>(null);
  const openingDragRef = useRef<OpeningDragState | null>(null);
  /**
   * A decor piece being dragged: by one of its arrows (the size it would take) or by its body
   * (`handle: 'move'` — the place it would stand at, where on it the press took hold, and the
   * built piece, which slides with the pointer).
   */
  const decorDragRef = useRef<{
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
  } | null>(null);
  /** A shower being resized by one of its arrows: the plane the pointer is read on, and what the drag asks so far. */
  const showerDragRef = useRef<{ item: PlacedItem; room: PlanRoom; handle: ShowerHandle; plane: THREE.Plane; startX: number; startY: number; moved: boolean; change: ShowerChange | null } | null>(null);
  /** A press on a floor or wall; becomes a surface selection if the pointer does not travel. */
  const surfacePressRef = useRef<{ roomId: string; surface: 'floor' | 'wall'; wallIndex?: number; x: number; y: number; paint?: PaintTarget | null } | null>(null);
  const wallDragRef = useRef<WallDragState | null>(null);
  const pointDragRef = useRef<PointDragState | null>(null);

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
      dragRef.current = null;
      openingDragRef.current = null;
      surfacePressRef.current = null;
      const item = scene.items.find((i) => i.id === data.itemId);
      const room = item ? plan.rooms.find((r) => r.id === item.roomId) : undefined;
      if (item && room) {
        // A side or the front is read on the floor's level through the arrow; the top on an
        // upright plane through it that faces the camera.
        const normal = data.showerHandle === 'top' ? new THREE.Vector3(camera.position.x - event.point.x, 0, camera.position.z - event.point.z).normalize() : new THREE.Vector3(0, 1, 0);
        if (normal.lengthSq() < 0.5) normal.set(0, 0, 1);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, event.point);
        showerDragRef.current = { item, room, handle: data.showerHandle, plane, startX: event.clientX, startY: event.clientY, moved: false, change: null };
      }
      return;
    }

    // A selected decor piece's arrow: a press starts resizing it, along its wall or up it.
    if (data?.pickKind === 'decor-handle' && data.decorId && data.handle) {
      dragRef.current = null;
      openingDragRef.current = null;
      surfacePressRef.current = null;
      const piece = scene.decor?.find((d) => d.id === data.decorId);
      const raw = piece ? plan.rooms.find((r) => r.id === piece.roomId) : undefined;
      const room = raw ? underCeiling(raw, plan) : undefined;
      const edge = piece && room ? roomEdges(room.polygon).find((e) => e.index === piece.wallIndex) : undefined;
      if (piece && room && edge) {
        const depth = decorDepth(decorGroup.getObjectByName(`decor-${piece.id}`), edge);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(edge.inward.x, 0, edge.inward.z), new THREE.Vector3(edge.a.x + edge.inward.x * depth, 0, edge.a.z + edge.inward.z * depth));
        decorDragRef.current = { piece, room, edge, handle: data.handle, depth, plane, startX: event.clientX, startY: event.clientY, moved: false, extent: null };
      }
      return;
    }

    // Finishes: the pointer sees floors, walls and zones and nothing else — not the sofa in
    // front of the wall, not a socket on it, not a door. A tap paints (in a paint scope) or
    // chooses the surface; which of the two is decided on release.
    if (finishing) {
      dragRef.current = null;
      openingDragRef.current = null;
      surfacePressRef.current = null;
      const hit = shellHitAt(event.clientX, event.clientY);
      if (!hit) return;
      const paint = paintScope ? paintTargetAt(event.clientX, event.clientY) : null;
      if (paintScope) {
        // With the brush in hand a tap paints or does nothing: a tap that lands on a wall
        // while the floor is being painted must not drop the brush and select the wall.
        if (paint) surfacePressRef.current = { roomId: paint.roomId, surface: paint.surface, x: event.clientX, y: event.clientY, paint };
        return;
      }
      if (hit.data.pickKind === 'zone' && !paint) {
        if (hit.data.zoneId) callbacks.current.onSelectElement?.({ kind: 'zone', id: hit.data.zoneId, roomId: hit.data.roomId });
        return;
      }
      if (hit.data.surface !== 'floor' && hit.data.surface !== 'wall') return;
      const side = hit.data.surface === 'wall' ? wallSideOf(hit.data, hit.point, hit.normal) : { roomId: hit.data.roomId, wallIndex: undefined };
      // The outside of the flat is nobody's wall: nothing to choose there.
      if (!side) return;
      surfacePressRef.current = { roomId: side.roomId, surface: hit.data.surface, wallIndex: side.wallIndex, x: event.clientX, y: event.clientY, paint };
      return;
    }

    // Build mode: walls, columns and beams are picked, and dragged when unlocked.
    if (building && data && (data.pickKind === 'wall' || data.pickKind === 'column' || data.pickKind === 'beam' || (data.pickKind === 'surface' && data.surface === 'wall' && data.wallId))) {
      dragRef.current = null;
      surfacePressRef.current = null;
      openingDragRef.current = null;
      if (data.pickKind === 'beam' && data.beamId) {
        callbacks.current.onSelectElement?.({ kind: 'beam', id: data.beamId });
        return;
      }
      if (data.pickKind === 'column' && data.columnId) {
        callbacks.current.onSelectElement?.({ kind: 'column', id: data.columnId });
        const column = plan.columns?.find((c) => c.id === data.columnId);
        const object = event.object;
        if (!structureLocked && column && !column.locked) {
          pointDragRef.current = { what: 'column', id: column.id, object, origin: object.position.clone(), originYaw: object.rotation.y, start: floorPoint(event.clientX, event.clientY, 0) ?? column.position, position: column.position, moved: false, absolute: false };
        }
        return;
      }
      const wallId = data.wallId;
      if (!wallId) return;
      callbacks.current.onSelectElement?.({ kind: 'wall', id: wallId });
      const wall = plan.walls?.find((w) => w.id === wallId);
      if (!structureLocked && wall && !wall.locked) {
        const start = floorPoint(event.clientX, event.clientY, 0);
        if (!start) return;
        // A translucent slab the wall's size, shown where the wall would land.
        const length = wallLength(wall);
        const height = wallHeightFor(plan, wall);
        const ghost = new THREE.Mesh(new THREE.BoxGeometry(length, height, wall.thicknessM), new THREE.MeshBasicMaterial({ color: 0x6c47ff, transparent: true, opacity: 0.35, depthWrite: false }));
        ghost.position.set((wall.a.x + wall.b.x) / 2, height / 2, (wall.a.z + wall.b.z) / 2);
        ghost.rotation.y = -Math.atan2(wall.b.z - wall.a.z, wall.b.x - wall.a.x);
        ghost.visible = false;
        ghost.renderOrder = 6;
        threeScene.add(ghost);
        wallDragRef.current = { wallId, normal: wallNormal(wall), start, distance: 0, moved: false, ghost };
      }
      return;
    }

    // Sockets and lights: picked in any mode, dragged in electrical mode.
    if (data?.pickKind === 'electrical' && data.electricalId) {
      dragRef.current = null;
      surfacePressRef.current = null;
      openingDragRef.current = null;
      callbacks.current.onSelectElement?.({ kind: 'electrical', id: data.electricalId });
      const point = electrical.find((p) => p.id === data.electricalId);
      if ((wiring || !building) && point && !point.locked) {
        const object = electricalGroup.getObjectByName(`electrical-${point.id}`);
        const start = floorPoint(event.clientX, event.clientY, 0);
        if (object && start) pointDragRef.current = { what: 'electrical', id: point.id, object, origin: object.position.clone(), originYaw: object.rotation.y, start, position: point.position, moved: false, absolute: false };
      }
      return;
    }

    // A custom decor piece: picked to open its card (materials, colours, its light line).
    if (data?.pickKind === 'decor' && data.decorId && !building && !wiring && !finishing) {
      dragRef.current = null;
      surfacePressRef.current = null;
      openingDragRef.current = null;
      callbacks.current.onSelectElement?.({ kind: 'decor', id: data.decorId });
      // And held, it is moved: along its wall, up it, onto another wall of its room.
      const piece = scene.decor?.find((d) => d.id === data.decorId);
      const raw = piece ? plan.rooms.find((r) => r.id === piece.roomId) : undefined;
      const room = raw ? underCeiling(raw, plan) : undefined;
      const edge = piece && room ? roomEdges(room.polygon).find((e) => e.index === piece.wallIndex) : undefined;
      const stands = piece && room ? decorExtent(piece, room) : null;
      const built = piece ? decorGroup.getObjectByName(`decor-${piece.id}`) : undefined;
      if (piece && room && edge && stands && built && isMovable(piece) && !walking) {
        const depth = decorDepth(built, edge);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(edge.inward.x, 0, edge.inward.z), new THREE.Vector3(edge.a.x + edge.inward.x * depth, 0, edge.a.z + edge.inward.z * depth));
        // Where on the piece the press took hold, so it does not jump to the pointer.
        const held = standsOnFloor(piece) ? (event.ray.intersectPlane(dragFloorPlane, dragHit) ?? event.point) : event.point;
        const along = (held.x - edge.a.x) * edge.dir.x + (held.z - edge.a.z) * edge.dir.z;
        decorDragRef.current = { piece, room, edge, handle: 'move', depth, plane, startX: event.clientX, startY: event.clientY, moved: false, extent: null, place: null, grab: { along: along - stands.span.from, up: event.point.y - stands.height.from }, object: built };
      }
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
        const room = plan.rooms.find((r) => r.id === data.roomId);
        const opening = room?.openings.find((o) => o.id === data.openingId);
        const trim = shell.getObjectByName(`opening-${data.openingId}`);
        if (!room || !opening || !trim) return;
        callbacks.current.onSelectElement?.({ kind: 'opening', id: opening.id, roomId: room.id });
        const edge = edgeOf(room, opening.wallIndex);
        if (!edge || opening.locked) return;
        openingDragRef.current = { room, opening, edge, trim, startX: event.clientX, startY: event.clientY, moved: false, t: opening.t };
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
    surfacePressRef.current = null;

    const item = itemsById.get(itemId);
    const wrapper = itemsGroup.getObjectByName(`item-${itemId}`);
    const room = plan.rooms.find((r) => r.id === item?.roomId);
    if (!item || !wrapper || !room) {
      dragRef.current = null;
      return;
    }

    const ground = floorPoint(event.clientX, event.clientY, item.elevationM);
    // A wall-hung piece is grabbed where the pointer is on it; behind that spot is its wall,
    // and the piece keeps its distance from the pointer along that wall and up it.
    let hang: DragState['hang'];
    if (isWallHung(item)) {
      const target = hangTargetAt(event.clientX, event.clientY);
      const edge = target && target.room.id === item.roomId ? roomEdges(target.room.polygon).find((e) => e.index === target.wallIndex) : null;
      if (target && edge) {
        const along = (item.position.x - target.at.x) * edge.dir.x + (item.position.z - target.at.z) * edge.dir.z;
        hang = { roomId: target.room.id, wallIndex: target.wallIndex, along, up: item.elevationM + item.size.height / 2 - target.y };
      }
    }
    dragRef.current = {
      itemId,
      item,
      wrapper,
      room,
      grab: ground ? { x: item.position.x - ground.x, z: item.position.z - ground.z } : { x: 0, z: 0 },
      hang,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      result: null,
    };
  };

  /**
   * The drag itself runs on native listeners rather than R3F events.
   *
   * The moment you drag faster than the object follows, the pointer leaves its geometry and
   * R3F stops delivering moves for it. Listening on the canvas keeps the drag alive wherever
   * the pointer goes.
   */
  useEffect(() => {
    const canvas = gl.domElement;

    carryUpdateRef.current = (clientX, clientY) => {
      const carry = carryRef.current;
      if (!carry) return;
      const item = scene.items.find((i) => i.id === carry.itemId);
      const wrapper = itemsGroup.getObjectByName(`item-${carry.itemId}`);
      if (!item || !wrapper) return;
      const hung = isWallHung(item);
      // A wall-hung piece goes on the wall face under the pointer, at the height the pointer
      // is at; over the floor it snaps to the nearest wall from the floor point like anything
      // else. Everything else follows the plane of its own base.
      const target = hung ? hangTargetAt(clientX, clientY) : null;
      let room = target?.room ?? carry.room;
      let result = target ? hangOnWall(target.room, item, target.wallIndex, target.at, target.y, scene.items) : null;
      if (!result) {
        const ground = floorPoint(clientX, clientY, hung ? 0 : item.elevationM);
        if (!ground) return;
        // Carrying into a neighbouring room re-homes the item there, like a drag does.
        room = roomAtPoint(plan.rooms, ground) ?? carry.room;
        result = snapPlacement(room, item, { position: ground, rotation: item.rotation }, withJoinery(scene.items, joinery, item.id), plan.rooms);
      }
      carry.room = room;
      carry.result = result;
      const elevationM = result.elevationM ?? item.elevationM;
      wrapper.position.set(result.position.x, elevationM, result.position.z);
      wrapper.rotation.y = result.rotation;
      applyOutline(outlines.active, { ...item, position: result.position, rotation: result.rotation, elevationM }, result.valid ? 0x22c55e : 0xef4444);
      outlines.hover.visible = false;
      moveFrame();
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
        if (walking) return;
        const ground = floorPoint(event.clientX, event.clientY, 0);
        if (!ground) return;
        const raw = (ground.x - wd.start.x) * wd.normal.x + (ground.z - wd.start.z) * wd.normal.z;
        wd.distance = Math.round(raw * 100) / 100;
        if (!wd.moved && Math.abs(raw) < 0.03) return;
        if (!wd.moved) {
          wd.moved = true;
          const orbit = orbitRef.current;
          if (orbit) orbit.enabled = false;
          canvas.style.cursor = 'move';
        }
        const wall = plan.walls?.find((w) => w.id === wd.wallId);
        if (!wall) return;
        wd.ghost.visible = true;
        wd.ghost.position.x = (wall.a.x + wall.b.x) / 2 + wd.normal.x * wd.distance;
        wd.ghost.position.z = (wall.a.z + wall.b.z) / 2 + wd.normal.z * wd.distance;
        moveFrame();
        return;
      }
      const pd = pointDragRef.current;
      if (pd) {
        if (walking) return;
        const ground = floorPoint(event.clientX, event.clientY, 0);
        if (!ground) return;
        const dx = ground.x - pd.start.x;
        const dz = ground.z - pd.start.z;
        if (!pd.moved && Math.hypot(dx, dz) < 0.03) return;
        if (!pd.moved) {
          pd.moved = true;
          const orbit = orbitRef.current;
          if (orbit) orbit.enabled = false;
          canvas.style.cursor = 'move';
        }
        // A wall fitting sticks to the walls: it slides along the one it is on and hops
        // onto the nearest wall of its room when the pointer crosses the floor to another.
        // Ceiling lights and strips move freely; columns too.
        const fitting = pd.what === 'electrical' ? electrical.find((p) => p.id === pd.id) : null;
        const fittingRoom = fitting ? plan.rooms.find((r) => r.id === fitting.roomId) : null;
        if (fitting && fittingRoom && ELECTRICAL_KINDS[fitting.kind].placement === 'wall') {
          const spot = wallSpotNear(fittingRoom, ground);
          if (!spot) return;
          pd.absolute = true;
          pd.position = { x: Math.round(spot.position.x * 100) / 100, z: Math.round(spot.position.z * 100) / 100 };
          pd.object.position.set(spot.position.x + spot.edge.inward.x * 0.006, pd.origin.y, spot.position.z + spot.edge.inward.z * 0.006);
          pd.object.rotation.y = spot.edge.facing;
          moveFrame();
          return;
        }
        pd.position = { x: Math.round((pd.start.x + dx) * 100) / 100, z: Math.round((pd.start.z + dz) * 100) / 100 };
        // Slide the piece live; the store re-projects it on release.
        pd.object.position.set(pd.origin.x + dx, pd.origin.y, pd.origin.z + dz);
        moveFrame();
        return;
      }
      const sd = showerDragRef.current;
      if (sd) {
        if (walking) return;
        if (!sd.moved) {
          if (Math.abs(event.clientX - sd.startX) + Math.abs(event.clientY - sd.startY) < DRAG_THRESHOLD_PX) return;
          sd.moved = true;
          const orbit = orbitRef.current;
          if (orbit) orbit.enabled = false;
          canvas.style.cursor = sd.handle === 'top' ? 'ns-resize' : 'ew-resize';
        }
        const rect = canvas.getBoundingClientRect();
        dragNdc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        dragRaycaster.setFromCamera(dragNdc, camera);
        const hit = dragRaycaster.ray.intersectPlane(sd.plane, dragHit);
        if (!hit) return;
        const change = dragShowerHandle(sd.item, sd.room, sd.handle, { x: hit.x, z: hit.z }, hit.y);
        const next = change ? resizedShower(sd.item, sd.room, change) : null;
        if (!change || !next) return;
        sd.change = change;
        // The arrows and the frame follow live; the tray and the glass are rebuilt on release.
        placeShowerHandles(showerHandles, { ...sd.item, ...next }, sd.room);
        moveFrame();
        return;
      }
      const dd = decorDragRef.current;
      if (dd) {
        if (walking) return;
        if (!dd.moved) {
          if (Math.abs(event.clientX - dd.startX) + Math.abs(event.clientY - dd.startY) < DRAG_THRESHOLD_PX) return;
          dd.moved = true;
          const orbit = orbitRef.current;
          if (orbit) orbit.enabled = false;
          canvas.style.cursor = dd.handle === 'move' ? 'move' : dd.handle === 'top' || dd.handle === 'bottom' ? 'ns-resize' : 'ew-resize';
        }
        // The pointer on the plane of the piece's face: metres along its wall, and up it.
        const rect = canvas.getBoundingClientRect();
        dragNdc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        dragRaycaster.setFromCamera(dragNdc, camera);
        if (dd.handle === 'move') {
          // The wall under the pointer: the piece's own while the pointer is on it, else the wall
          // of its room the pointer looks at from inside — the piece hops onto it.
          const ray = dragRaycaster.ray;
          const onWall = (edge: PlanEdge) => {
            const hit = ray.intersectPlane(dragWallPlane.setFromNormalAndCoplanarPoint(dragWallNormal.set(edge.inward.x, 0, edge.inward.z), dragWallPoint.set(edge.a.x + edge.inward.x * dd.depth, 0, edge.a.z + edge.inward.z * dd.depth)), dragHit);
            return hit ? { edge, along: (hit.x - edge.a.x) * edge.dir.x + (hit.z - edge.a.z) * edge.dir.z, up: hit.y, distance: hit.distanceTo(ray.origin) } : null;
          };
          const own = onWall(dd.edge);
          const floorPiece = standsOnFloor(dd.piece);
          const grab = dd.grab ?? { along: 0, up: 0 };
          const stood = decorExtent(dd.piece, dd.room);
          // Flat decor slides on its own wall while the pointer is on that wall. Off it — and for
          // joinery and boxes always — the piece moves as furniture does: the pointer's spot on
          // the floor picks the room it is over, any room of the flat, and the nearest wall of it.
          let target: { edge: PlanEdge; along: number; up: number; room: PlanRoom } | null =
            !floorPiece && own && own.along > -0.15 && own.along < dd.edge.length + 0.15 && own.up > 0.02 && own.up < dd.room.heightM + 0.3 ? { edge: own.edge, along: own.along, up: own.up, room: dd.room } : null;
          if (!target) {
            const ground = ray.intersectPlane(dragFloorPlane, dragHit);
            const spot = ground ? { x: ground.x, z: ground.z } : null;
            const over = spot ? (roomAtPoint(plan.rooms, spot) ?? plan.rooms.find((r) => r.id === dd.room.id) ?? null) : null;
            if (spot && over) {
              const room = over.id === dd.room.id ? dd.room : underCeiling(over, plan);
              let nearest = Infinity;
              for (const edge of wallEdges(room)) {
                const along = (spot.x - edge.a.x) * edge.dir.x + (spot.z - edge.a.z) * edge.dir.z;
                const off = (spot.x - edge.a.x) * edge.inward.x + (spot.z - edge.a.z) * edge.inward.z;
                const past = Math.max(0, -along, along - edge.length);
                // Its own wall holds on a little, so a slide along it does not flicker onto the next at a corner.
                const distance = Math.hypot(Math.abs(off), past) - (room.id === dd.room.id && edge.index === dd.edge.index ? 0.25 : 0);
                if (distance < nearest) {
                  nearest = distance;
                  // Onto another wall it keeps the height it hangs at.
                  target = { edge, along, up: (stood?.height.from ?? 0) + grab.up, room };
                }
              }
            }
          }
          if (!target && own) target = { edge: own.edge, along: own.along, up: own.up, room: dd.room };
          const sameWall = !!target && target.room.id === dd.room.id && target.edge.index === dd.edge.index;
          // On another wall the piece comes under the pointer by its middle.
          const held = target && !sameWall ? Math.abs(dd.piece.span.to - dd.piece.span.from) / 2 : grab.along;
          const wanted = target ? moveDecor(dd.piece, target.room, target.edge.index, target.along - held, target.up - grab.up) : null;
          // Joinery goes only where it fits: the frame stays at the last place it did.
          const free = wanted && target ? freeExtent(dd.piece, wanted, wanted.wallIndex, target.room, scene.items, scene.decor ?? [], true) : null;
          if (!free || !wanted || !target) return;
          dd.place = { roomId: target.room.id, wallIndex: wanted.wallIndex, ...free };
          placeDecorHandles(decorHandles, dd.piece, target.edge, free, dd.depth, hiddenHandles(dd.piece));
          // The built piece slides with it: its content is in its wall's frame, from the wall's start.
          const stands = decorExtent(dd.piece, dd.room);
          if (dd.object && stands) {
            const shift = free.span.from - stands.span.from;
            dd.object.position.set(target.edge.a.x + target.edge.dir.x * shift, free.height.from - stands.height.from, target.edge.a.z + target.edge.dir.z * shift);
            dd.object.rotation.y = Math.atan2(target.edge.inward.x, target.edge.inward.z);
          }
          moveFrame();
          return;
        }
        const hit = dragRaycaster.ray.intersectPlane(dd.plane, dragHit);
        if (!hit) return;
        const along = (hit.x - dd.edge.a.x) * dd.edge.dir.x + (hit.z - dd.edge.a.z) * dd.edge.dir.z;
        const dragged = dragDecorHandle(dd.piece, dd.room, dd.handle, along, hit.y);
        // Joinery grows as far as the wall is clear beside it.
        const extent = dragged ? freeExtent(dd.piece, dragged, dd.edge.index, dd.room, scene.items, scene.decor ?? [], false) : null;
        if (!extent) return;
        dd.extent = extent;
        // The arrows and the frame follow live; the piece is rebuilt at its new size on release.
        placeDecorHandles(decorHandles, dd.piece, dd.edge, extent, dd.depth, hiddenHandles(dd.piece));
        moveFrame();
        return;
      }
      const od = openingDragRef.current;
      if (od) {
        if (walking) return;
        const travel = Math.abs(event.clientX - od.startX) + Math.abs(event.clientY - od.startY);
        if (!od.moved) {
          if (travel < DRAG_THRESHOLD_PX) return;
          od.moved = true;
          const orbit = orbitRef.current;
          if (orbit) orbit.enabled = false;
          canvas.style.cursor = 'ew-resize';
        }
        const ground = floorPoint(event.clientX, event.clientY, 0);
        if (!ground) return;
        const t = projectToEdge(od.edge, ground, od.opening.widthM, cornerMargin(od.opening.kind));
        od.t = t;
        // Slide the whole trim (frame, leaf, slab) along the wall as a live preview; the
        // wall's hole follows when the plan commits on release.
        const from = pointOnEdge(od.edge, od.opening.t);
        const to = pointOnEdge(od.edge, t);
        od.trim.position.set(to.x - from.x, 0, to.z - from.z);
        moveFrame();
        return;
      }
      const drag = dragRef.current;
      if (!drag) return;
      // Inside the flat, dragging the view takes priority over dragging furniture.
      if (walking) return;
      // A locked piece is selected by a click and never lifted: the drag orbits the view.
      if (drag.item.locked) return;

      const travel = Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY);
      // The plan moves no furniture: the drag orbits, as over a locked piece, and the page is
      // told once that it was a piece the person tried to move. Past that it is no drag at all
      // (the release must not select the piece the orbit started on).
      if (callbacks.current.lockItems) {
        if (travel >= DRAG_THRESHOLD_PX) {
          dragRef.current = null;
          callbacks.current.onLockedDrag?.();
        }
        return;
      }
      if (!drag.moved) {
        if (travel < DRAG_THRESHOLD_PX) return;
        drag.moved = true;
        setDragging(true);
        // Stop the camera orbiting while a piece of furniture is in hand.
        const orbit = orbitRef.current;
        if (orbit) orbit.enabled = false;
        canvas.style.cursor = 'grabbing';
        callbacks.current.onHoverItem?.(null, null);
      }

      const hung = isWallHung(drag.item);
      // A wall-hung piece is dragged along the wall face under the pointer, up and down it
      // and onto another wall, keeping the offset it was grabbed at while it stays on its own
      // wall; see the carry above.
      const target = hung ? hangTargetAt(event.clientX, event.clientY) : null;
      let room = target?.room ?? drag.room;
      let result: SnapResult | null = null;
      if (target) {
        const held = drag.hang && drag.hang.roomId === target.room.id && drag.hang.wallIndex === target.wallIndex ? drag.hang : undefined;
        result = hangOnWall(target.room, drag.item, target.wallIndex, target.at, target.y, scene.items, held);
      }
      if (!result) {
        const ground = floorPoint(event.clientX, event.clientY, hung ? 0 : drag.item.elevationM);
        if (!ground) return;
        const desired = hung ? ground : { x: ground.x + drag.grab.x, z: ground.z + drag.grab.z };
        // Dragging into a neighbouring room re-homes the item there.
        room = roomAtPoint(plan.rooms, desired) ?? drag.room;
        result = snapPlacement(room, drag.item, { position: desired, rotation: drag.item.rotation }, withJoinery(scene.items, joinery, drag.item.id), plan.rooms);
      }
      drag.room = room;
      drag.result = result;

      const elevationM = result.elevationM ?? drag.item.elevationM;
      drag.wrapper.position.set(result.position.x, elevationM, result.position.z);
      drag.wrapper.rotation.y = result.rotation;

      applyOutline(
        outlines.active,
        { ...drag.item, position: result.position, rotation: result.rotation, elevationM },
        result.valid ? 0x22c55e : 0xef4444
      );
      outlines.hover.visible = false;
      moveFrame();
    };

    const onPointerUp = (event: PointerEvent) => {
      const { onSelectSurface, onSelectItem, onPlaceItem, onMoveOpening, onCarryPlaced, onOffsetWall, onMoveColumn, onMoveElectrical } = callbacks.current;

      const sd = showerDragRef.current;
      if (sd) {
        showerDragRef.current = null;
        const orbit = orbitRef.current;
        if (orbit) orbit.enabled = true;
        canvas.style.cursor = 'default';
        // Back on the shower as it stands; the store's new size (if it takes it) moves them again.
        placeShowerHandles(showerHandles, sd.item, sd.room);
        invalidate();
        if (sd.moved && sd.change) callbacks.current.onResizeShower?.(sd.item.id, sd.change);
        return;
      }
      const dd = decorDragRef.current;
      if (dd) {
        decorDragRef.current = null;
        const orbit = orbitRef.current;
        if (orbit) orbit.enabled = true;
        canvas.style.cursor = 'default';
        // Back where the piece stands; the store's new size or place (if it takes it) moves them again.
        const stands = decorExtent(dd.piece, dd.room);
        if (stands) placeDecorHandles(decorHandles, dd.piece, dd.edge, stands, dd.depth, hiddenHandles(dd.piece));
        if (dd.object) {
          dd.object.position.set(dd.edge.a.x, 0, dd.edge.a.z);
          dd.object.rotation.y = Math.atan2(dd.edge.inward.x, dd.edge.inward.z);
        }
        invalidate();
        if (dd.moved && dd.handle === 'move' && dd.place) callbacks.current.onMoveDecor?.(dd.piece.id, dd.place);
        else if (dd.moved && dd.extent) callbacks.current.onResizeDecor?.(dd.piece.id, dd.extent);
        return;
      }
      const wd = wallDragRef.current;
      if (wd) {
        wallDragRef.current = null;
        threeScene.remove(wd.ghost);
        wd.ghost.geometry.dispose();
        (wd.ghost.material as THREE.Material).dispose();
        invalidate();
        const orbit = orbitRef.current;
        if (orbit) orbit.enabled = true;
        canvas.style.cursor = 'default';
        if (wd.moved && Math.abs(wd.distance) >= 0.01) onOffsetWall?.(wd.wallId, wd.distance);
        return;
      }
      const pd = pointDragRef.current;
      if (pd) {
        pointDragRef.current = null;
        const orbit = orbitRef.current;
        if (orbit) orbit.enabled = true;
        canvas.style.cursor = 'default';
        if (pd.moved) {
          const target = pd.absolute ? pd.position : { x: pd.origin.x + (pd.position.x - pd.start.x), z: pd.origin.z + (pd.position.z - pd.start.z) };
          if (pd.what === 'column') onMoveColumn?.(pd.id, target);
          else onMoveElectrical?.(pd.id, target);
        } else {
          pd.object.position.copy(pd.origin);
          pd.object.rotation.y = pd.originYaw;
          invalidate();
        }
        return;
      }

      const carry = carryRef.current;
      if (carry) {
        const tapped = carry.pressX != null && carry.pressY != null && Math.hypot(event.clientX - carry.pressX, event.clientY - carry.pressY) < 6;
        carry.pressX = undefined;
        carry.pressY = undefined;
        // Only a tap sets the item down, and only where it fits; anywhere else it stays on the pointer.
        if (tapped && carry.result?.valid) {
          onPlaceItem?.(carry.itemId, carry.result.position, carry.result.rotation, carry.room.id, carry.result.elevationM);
          onCarryPlaced?.(carry.itemId);
        }
        return;
      }

      const od = openingDragRef.current;
      openingDragRef.current = null;
      if (od) {
        const orbit = orbitRef.current;
        if (orbit) orbit.enabled = true;
        canvas.style.cursor = 'default';
        // Onto a railing's stretch (or a railing onto a door's) it does not go: back to its place.
        if (od.moved && Math.abs(od.t - od.opening.t) > 1e-4 && !railingClash(od.room, od.opening, od.t, od.edge.length)) onMoveOpening?.(od.room.id, od.opening.id, od.t);
        else {
          od.trim.position.set(0, 0, 0);
          invalidate();
        }
        return;
      }

      // A tap on a floor or wall with no travel is a selection; a drag is orbiting.
      const press = surfacePressRef.current;
      surfacePressRef.current = null;
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 6) {
        if (press.paint) callbacks.current.onPaint?.(press.paint);
        else onSelectSurface?.({ roomId: press.roomId, surface: press.surface, wallIndex: press.wallIndex });
      }

      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;

      const orbit = orbitRef.current;
      if (orbit) orbit.enabled = true;
      canvas.style.cursor = 'default';

      if (!drag.moved) {
        onSelectItem?.(drag.itemId);
        return;
      }

      setDragging(false);

      if (drag.result?.valid) {
        onPlaceItem?.(drag.itemId, drag.result.position, drag.result.rotation, drag.room.id, drag.result.elevationM);
        onSelectItem?.(drag.itemId);
      } else {
        // Refused: put it back where it came from rather than leave it overlapping.
        drag.wrapper.position.set(drag.item.position.x, drag.item.elevationM, drag.item.position.z);
        drag.wrapper.rotation.y = drag.item.rotation;
        invalidate();
      }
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
  }, [gl, camera, walking, plan, scene.items, scene.decor, joinery, electrical, floorPoint, hangTargetAt, outlines, itemsGroup, threeScene, paintScope, finishing, paintTargetAt, showPaintGlow, invalidate, moveFrame, decorHandles, showerHandles]);

  // The arrows go on the selected wall decor piece, where the flat can be changed — not in a view
  // that only looks, nor while the walls are built, wired or painted. A drag moves them itself.
  useEffect(() => {
    if (decorDragRef.current) return;
    const piece = selectedElement?.kind === 'decor' ? scene.decor?.find((d) => d.id === selectedElement.id) : undefined;
    const raw = piece ? plan.rooms.find((r) => r.id === piece.roomId) : undefined;
    const room = raw ? underCeiling(raw, plan) : undefined;
    const edge = piece && room ? roomEdges(room.polygon).find((e) => e.index === piece.wallIndex) : undefined;
    const extent = piece && room && isResizable(piece) ? decorExtent(piece, room) : null;
    // Only on a piece that is drawn: one in a room out of view (a room focused) has none.
    const built = piece ? decorGroup.getObjectByName(`decor-${piece.id}`) : undefined;
    if (!piece || !edge || !extent || !built || readOnly || walking || building || wiring || finishing) {
      if (hideDecorHandles(decorHandles)) invalidate();
      return;
    }
    placeDecorHandles(decorHandles, piece, edge, extent, decorDepth(built, edge), hiddenHandles(piece));
    invalidate();
  }, [selectedElement, scene.decor, plan, decorGroup, decorHandles, readOnly, walking, building, wiring, finishing, invalidate]);

  // The arrows go on the selected shower the same way: its tray's free sides, its front and the
  // top of its glass. Not on a locked one, nor while it is dragged or carried.
  useEffect(() => {
    if (showerDragRef.current) return;
    const item = selectedItemId ? scene.items.find((i) => i.id === selectedItemId) : undefined;
    const room = item ? plan.rooms.find((r) => r.id === item.roomId) : undefined;
    const shown = !!item && !!room && !item.locked && !lockItems && !dragging && !carryingItemId && !readOnly && !walking && !building && !wiring && !finishing && (!roomFilter || roomFilter.has(item.roomId)) && placeShowerHandles(showerHandles, item, room);
    if (!shown && !hideShowerHandles(showerHandles)) return;
    invalidate();
  }, [selectedItemId, scene.items, plan, showerHandles, lockItems, dragging, carryingItemId, readOnly, walking, building, wiring, finishing, roomFilter, invalidate]);

  // The arrows keep their size on screen however far the camera is: a 9 cm grip is a few pixels
  // across a whole room.
  useFrame(() => {
    if (decorHandles.visible) scaleDecorHandles(decorHandles, camera.position);
    if (showerHandles.visible) scaleShowerHandles(showerHandles, camera.position);
  });

  // Leaving openings mode drops any preview offset a cancelled drag may have left behind.
  useEffect(() => {
    if (editingOpenings) return;
    openingDragRef.current = null;
  }, [editingOpenings]);

  return (
    <>
      <hemisphereLight args={[daylight.skyColor, daylight.groundColor, daylight.hemisphereIntensity]} />
      <ambientLight intensity={daylight.ambientIntensity} color={daylight.skyColor} />
      <directionalLight
        castShadow
        position={daylight.sunPosition}
        intensity={daylight.sunIntensity}
        color={daylight.sunColor}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-24}
        shadow-camera-right={24}
        shadow-camera-top={24}
        shadow-camera-bottom={-24}
        shadow-camera-far={70}
        shadow-bias={-0.0005}
      />
      {/* A soft fill from the opposite side keeps interiors from going flat black by day. */}
      <directionalLight position={[-daylight.sunPosition[0], 9, -daylight.sunPosition[2]]} intensity={0.35 * (0.3 + 0.7 * daylight.daylight)} color={style.lighting.lamp} />
      {/*
        Standing inside, sunlight through the windows alone leaves the far side of a room
        black, so walk mode adds flat fill plus a soft light that travels with the viewer.
      */}
      {walking && (
        <>
          <ambientLight intensity={0.6 * (0.35 + 0.65 * daylight.daylight)} color={daylight.skyColor} />
          <Headlamp color={style.lighting.lamp} />
        </>
      )}

      {/*
        The handlers live on a group React itself created, not on the <primitive>s. R3F only
        registers objects it constructed in its interaction list, so events put directly on a
        <primitive> wrapping a foreign object never fire.
      */}
      <group onPointerMove={handleMove} onPointerOut={handleOut} onPointerDown={handleDown}>
        <primitive object={shell} />
        <primitive object={decorGroup} />
        <primitive object={decorHandles} />
        <primitive object={showerHandles} />
        <primitive object={itemsGroup} />
        <primitive object={showerGlassGroup} />
        <primitive object={electricalGroup} />
        <primitive object={radiatorGroup} />
        <primitive object={equipmentGroup} />
      </group>
      {/*
        The lights that are switched on light the rooms from dusk — a light per room, keyed by the
        room so a switch changes an intensity and not the number of lights (`nightLights`). By day
        a lamp that is on only glows — its shade's lit material (`litModel`) — and is no light at
        all: every point light is paid for on every lit pixel, for a glow the sun drowns anyway.
        A lamp lent to a room because nothing is on dims with the evening; a fitting's light holds.
      */}
      {daylight.interiorLightsOn &&
        roomLights.map((light) => (
          <pointLight
            key={light.id}
            position={light.position}
            intensity={light.intensity * (light.standIn ? daylight.interiorIntensity : Math.max(0.6, daylight.interiorIntensity))}
            distance={light.distance}
            decay={1.5}
            color={light.color ?? style.lighting.lamp}
          />
        ))}

      <primitive object={ground} position={[groundCentre.x, ground.position.y, groundCentre.z]} />
      <primitive object={warnings} />
      <primitive object={paintGlow} />
      <primitive object={outlines.active} />
      <primitive object={outlines.hover} />

      {walking ? (
        <WalkControls plan={plan} focusRoomId={focusRoomId} items={scene.items} />
      ) : (
        <OrbitControls
          ref={orbitRef}
          makeDefault
          enableDamping
          dampingFactor={0.08}
          minDistance={1.6}
          maxDistance={60}
          // Stop the camera dropping below the floor.
          maxPolarAngle={Math.PI / 2 - 0.04}
          panSpeed={0.8}
        />
      )}
    </>
  );
}
