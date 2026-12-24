'use client';

/** The camera's framing, and the `ViewerApi` the page drives the view through. */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { disposeOwnedGeometry, frameFor } from '@/lib/design3d/buildScene';
import { buildFitting } from '@/lib/design3d/buildStructure';
import type { StyleMaterials } from '@/lib/design3d/materials';
import { placeElectrical } from '@/lib/design/technical/electrical';
import { roomAtPoint } from '@/lib/design/layout/manipulate';
import { underCeiling } from '@/lib/design/rules/rules';
import type { DesignScene, FloorPlan } from '@/lib/design/types';
import type { DragRefs } from './drag/state';
import type { PointerTargets } from './usePointerTargets';
import type { Callbacks, SceneView, ViewerApi } from './types';

/** The ghost fitting shown while an electrical tile is dragged over the view. */
export function useElectricalPreview({ threeScene, moveFrame }: Pick<SceneView, 'threeScene' | 'moveFrame'>) {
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

  return { previewRef, previewSpot, clearPreview };
}

interface CameraFramingInput {
  view: Pick<SceneView, 'camera' | 'orbitRef' | 'invalidate'>;
  plan: FloorPlan;
  frameKey: unknown;
  focusRoomId: string | null;
  walking: boolean;
}

/** Frames the flat (or the room in focus); returns the plan as a ref, for `ViewerApi.reset`. */
export function useCameraFraming({ view, plan, frameKey, focusRoomId, walking }: CameraFramingInput): React.RefObject<FloorPlan> {
  const { camera, orbitRef, invalidate } = view;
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
  }, [frameKey, focusRoomId, camera, walking, invalidate, orbitRef]);

  return planRef;
}

interface ViewerApiInput {
  onApi?: (api: ViewerApi | null) => void;
  view: SceneView;
  targets: Pick<PointerTargets, 'floorPoint' | 'fixtureSpotAt' | 'electricalAt'>;
  drags: Pick<DragRefs, 'carryRef' | 'carryUpdateRef'>;
  preview: ReturnType<typeof useElectricalPreview>;
  callbacks: React.RefObject<Callbacks>;
  plan: FloorPlan;
  planRef: React.RefObject<FloorPlan>;
  scene: DesignScene;
  focusRoomId: string | null;
  materials: StyleMaterials;
}

export function useViewerApi({ onApi, view, targets, drags, preview, callbacks, plan, planRef, scene, focusRoomId, materials }: ViewerApiInput): void {
  const { camera, gl, threeScene, orbitRef, invalidate, moveFrame } = view;
  const { floorPoint, fixtureSpotAt, electricalAt } = targets;
  const { carryRef, carryUpdateRef } = drags;
  const { previewRef, previewSpot, clearPreview } = preview;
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
  }, [onApi, camera, gl, threeScene, plan, scene.decor, focusRoomId, floorPoint, fixtureSpotAt, electricalAt, materials, clearPreview, invalidate, moveFrame, orbitRef, planRef, callbacks, carryRef, carryUpdateRef, previewRef, previewSpot]);
}
