'use client';

import { useCallback, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { wallForEdge, wallHeightFor } from '@/lib/design/plan/walls';
import { roomEdges } from '@/lib/design/plan/planGeometry';
import { cellPolygon, patchSpansOnWall, type PaintTarget } from '@/lib/design/finishes/paint';
import type { FloorPlan } from '@/lib/design/types';
import type { EditMode, Viewer3DProps } from './types';

/** The tile or strip under the pointer, lit up while painting. */
export function usePaintGlow(plan: FloorPlan, paintScope: Viewer3DProps['paintScope'], editMode: EditMode, invalidate: () => void) {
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
      if (drawGlow(paintGlow, plan, target)) invalidate();
    },
    [paintGlow, plan, invalidate]
  );
  // Leaving the paint scope, or a plan that changed under the glow, puts it out.
  useEffect(() => {
    if (!paintScope || editMode !== 'finishes') showPaintGlow(null);
  }, [paintScope, editMode, showPaintGlow, plan]);

  return { paintGlow, showPaintGlow };
}

/** Puts the glow on `target`, or out; false when it is there already and nothing has to be drawn. */
function drawGlow(mesh: THREE.Mesh, plan: FloorPlan, target: PaintTarget | null): boolean {
  const key = !target ? '' : target.surface === 'floor' ? `${target.roomId}|f|${target.cell[0]}|${target.cell[1]}` : `${target.roomId}|w|${target.wallIndex}|${target.patch ? target.patch.join(',') : target.span.from}`;
  if (mesh.userData.key === key) return false;
  mesh.userData.key = key;
  const room = target ? plan.rooms.find((r) => r.id === target.roomId) : null;
  if (!target || !room) {
    mesh.visible = false;
    return true;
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
  mesh.geometry.dispose();
  mesh.geometry = new THREE.BufferGeometry();
  mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mesh.visible = positions.length > 0;
  return true;
}
