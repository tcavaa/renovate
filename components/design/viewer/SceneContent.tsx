'use client';

/**
 * What stands inside the canvas. The parts are hooks, one file each, called in the order their
 * effects have to run in — React runs effects in the order they are declared, across the hooks too.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type * as THREE from 'three';
import { useLatest } from '@/hooks/useLatest';
import { getStyle } from '@/lib/design/styles';
import type { Daylight } from '@/lib/design3d/daylight';
import { setExposure } from '@/lib/design3d/live';
import { subscribeLoadProgress } from '@/lib/design3d/loadProgress';
import { DEFAULT_WALL_MODE } from '@/lib/design3d/wallMode';
import { WalkControls } from '../WalkControls';
import { useCarry } from './drag/carry';
import { useDragRefs } from './drag/state';
import { RoomLights, SceneLights, useGround } from './environment';
import { useDragLoop } from './useDragLoop';
import { useKeyboardPan } from './useKeyboardPan';
import { useOutlines } from './useOutlines';
import { usePaintGlow } from './usePaintGlow';
import { usePointerHandlers } from './usePointerHandlers';
import { usePointerTargets } from './usePointerTargets';
import { useResizeArrows } from './useResizeArrows';
import { useSceneGroups } from './useSceneGroups';
import { useCameraFraming, useElectricalPreview, useViewerApi } from './useViewerApi';
import { useWallCutaway } from './useWallCutaway';
import type { Callbacks, EditModes, SceneView, Viewer3DProps } from './types';

/** The next frame draws the shadow map again (it is not redrawn by itself: `autoUpdate` is off). */
function redrawShadows(renderer: THREE.WebGLRenderer): void {
  renderer.shadowMap.needsUpdate = true;
}

export function SceneContent({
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
  const view: SceneView = { gl, camera, threeScene, orbitRef, invalidate, moveFrame };
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const walking = viewMode === 'walk';

  const { ground, groundCentre } = useGround(plan.rooms);

  // Exposure follows the hour: a touch over 1 by day, well under at night.
  useEffect(() => {
    setExposure(gl, daylight.exposure);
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

  useKeyboardPan(view, walking);

  /**
   * The parent's callbacks, always current, without being dependencies. The drag listeners
   * below are expensive to re-subscribe, and a parent that passes a fresh arrow function on
   * every render would otherwise re-subscribe them on every render.
   */
  const callbacks = useLatest<Callbacks>({ onHoverItem, onSelectItem, onSelectSurface, onPlaceItem, onMoveOpening, onResizeDecor, onResizeShower, onMoveDecor, onCarryPlaced, onSelectElement, onOffsetWall, onMoveColumn, onMoveElectrical, onPaint, onLockedDrag, lockItems });
  // Doors and windows are grabbed in openings mode, and in build mode once unlocked.
  // Doors and windows are grabbed in build mode once the structure is unlocked.
  const editingOpenings = editMode === 'build' && !structureLocked;
  const building = editMode === 'build';
  const wiring = editMode === 'electrical';
  const finishing = editMode === 'finishes';
  const modes: EditModes = { walking, editingOpenings, building, wiring, finishing, structureLocked };
  const drags = useDragRefs();

  const groups = useSceneGroups({ plan, scene, style, electrical, walking, focusRoomId, editingOpenings, selectedOpeningId, invalidate, onBuilt });
  const { outlines, warnings } = useOutlines({ plan, scene, groups, walking, selectedItemId, hoveredId, dragging, carryingItemId, invalidate });
  useCarry({ view, groups, drags, outlines, plan, scene, carryingItemId });

  const targets = usePointerTargets({ view, groups, plan, paintScope });
  const { paintGlow, showPaintGlow } = usePaintGlow(plan, paintScope, editMode, invalidate);
  const preview = useElectricalPreview(view);
  const planRef = useCameraFraming({ view, plan, frameKey, focusRoomId, walking });
  useViewerApi({ onApi, view, targets, drags, preview, callbacks, plan, planRef, scene, focusRoomId, materials: groups.materials });
  useWallCutaway({ view, groups, wallMode, modes });

  const { handleMove, handleOut, handleDown } = usePointerHandlers({ view, groups, targets, drags, modes, callbacks, plan, scene, electrical, paintScope, readOnly, selectedElement, hoveredId, setHoveredId, onHoverItem });
  useDragLoop({ view, groups, targets, drags, modes, callbacks, setDragging, outlines, showPaintGlow, plan, scene, electrical, paintScope });
  useResizeArrows({ view, groups, drags, modes, plan, scene, selectedElement, selectedItemId, carryingItemId, dragging, lockItems, readOnly });

  // Leaving openings mode drops any preview offset a cancelled drag may have left behind.
  const { openingDragRef } = drags;
  useEffect(() => {
    if (editingOpenings) return;
    openingDragRef.current = null;
  }, [editingOpenings, openingDragRef]);

  return (
    <>
      <SceneLights daylight={daylight} lamp={style.lighting.lamp} walking={walking} />

      {/*
        The handlers live on a group React itself created, not on the <primitive>s. R3F only
        registers objects it constructed in its interaction list, so events put directly on a
        <primitive> wrapping a foreign object never fire.
      */}
      <group onPointerMove={handleMove} onPointerOut={handleOut} onPointerDown={handleDown}>
        <primitive object={groups.shell} />
        <primitive object={groups.decorGroup} />
        <primitive object={groups.decorHandles} />
        <primitive object={groups.showerHandles} />
        <primitive object={groups.itemsGroup} />
        <primitive object={groups.showerGlassGroup} />
        <primitive object={groups.electricalGroup} />
        <primitive object={groups.radiatorGroup} />
        <primitive object={groups.equipmentGroup} />
      </group>
      <RoomLights lights={groups.roomLights} daylight={daylight} lamp={style.lighting.lamp} />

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
