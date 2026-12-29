'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HIDDEN_LAYER, OPENING_SLAB_NAME, type WallCut } from '@/lib/design3d/buildScene';
import { cameraFacesWall, wallPartVisible, type WallMode } from '@/lib/design3d/wallMode';
import type { SceneGroups } from './useSceneGroups';
import type { EditModes, SceneView } from './types';

interface WallPart {
  object: THREE.Object3D;
  cut: WallCut;
}

interface WallCutawayInput {
  view: Pick<SceneView, 'camera' | 'invalidate'>;
  groups: Pick<SceneGroups, 'shell' | 'decorGroup'>;
  wallMode: WallMode;
  modes: Pick<EditModes, 'walking' | 'editingOpenings'>;
}

/**
 * Hide any wall the camera is on the outward side of.
 *
 * From outside this is the doll's-house cutaway. From *inside* it does something equally
 * necessary: adjacent rooms each extrude their own wall into the gap between them, so the
 * partition exists twice and the two coplanar faces z-fight into black patches. The room
 * you are standing in is on the inward side of its own wall and on the outward side of its
 * neighbour's, so the same rule keeps exactly one of them.
 */
export function useWallCutaway({ view, groups, wallMode, modes }: WallCutawayInput): void {
  const { camera, invalidate } = view;
  const { shell, decorGroup } = groups;
  const { walking, editingOpenings } = modes;

  // Everything that stands with a wall — the wall and its low stub, its skirting board and
  // cornice, the doors and windows in it, a beam — found once per shell rather than by walking
  // the whole graph every frame.
  const wallParts = useMemo(() => {
    const parts: WallPart[] = [];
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
    showWallParts(wallParts, camera.position, shownWallMode, editingOpeningsRef.current, partShown.current);
  });
}

/** Shows and hides every part for where the camera is; `shown` is what the last frame left. */
function showWallParts(parts: WallPart[], eye: THREE.Vector3, mode: WallMode, editingOpenings: boolean, shown: WeakMap<THREE.Object3D, boolean>): void {
  for (const part of parts) {
    // Whether this wall is between the camera and its room. Measured from the wall — its mesh
    // sits at the origin with the geometry in world coordinates, and measuring from *there*
    // hid whichever half of a shared wall faced away from the plan's corner, so up close
    // the camera saw the back of the other room's half, and a click painted that room.
    const { cut } = part;
    const facing = !!cut.outward && !!cut.mid && cameraFacesWall(cut.outward, cut.mid, eye);
    const visible = wallPartVisible(mode, cut.kind, facing, cut.exterior);
    part.object.visible = visible;
    // A part taken away must not catch the pointer either: the raycaster ignores this layer,
    // so the furniture behind it stays clickable. A door's or window's model arrives after
    // the shell is built, so a hidden one is put on the layer again every frame.
    if (shown.get(part.object) !== visible || !visible) {
      // The opening's slab answers only in openings mode (`useSceneGroups`).
      part.object.traverse((child) => child.layers.set(visible && (child.name !== OPENING_SLAB_NAME || editingOpenings) ? 0 : HIDDEN_LAYER));
      shown.set(part.object, visible);
    }
  }
}
