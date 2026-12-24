'use client';

import { useCallback } from 'react';
import * as THREE from 'three';
import type { SceneUserData } from '@/lib/design3d/buildScene';
import { wallSideAt, type WallSide } from '@/lib/design3d/wallSide';
import { ELECTRICAL_KINDS } from '@/lib/design/technical/electrical';
import { cellAt, patchAt, stripAt, type PaintTarget } from '@/lib/design/finishes/paint';
import { roomEdges } from '@/lib/design/plan/planGeometry';
import { roomAtPoint } from '@/lib/design/layout/manipulate';
import type { ElectricalKind, FloorPlan, PlanRoom, Vec2 } from '@/lib/design/types';
import { dragHit, dragNdc, dragPlane, dragRaycaster } from './scratch';
import type { SceneGroups } from './useSceneGroups';
import type { SceneView, Viewer3DProps } from './types';

interface PointerTargetsInput {
  view: Pick<SceneView, 'camera' | 'gl'>;
  groups: Pick<SceneGroups, 'shell' | 'electricalGroup'>;
  plan: FloorPlan;
  paintScope: NonNullable<Viewer3DProps['paintScope']> | null;
}

/** What of the flat lies under a screen position, asked by the drags, the brush and the `ViewerApi`. */
export function usePointerTargets({ view, groups, plan, paintScope }: PointerTargetsInput) {
  const { camera, gl } = view;
  const { shell, electricalGroup } = groups;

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

  return { floorPoint, surfaceAt, shellHitAt, electricalAt, wallSideOf, hangTargetAt, paintTargetAt, fixtureSpotAt };
}

export type PointerTargets = ReturnType<typeof usePointerTargets>;
