'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { applyOutline, disposeOutline, makeOutline } from '@/lib/design3d/outline';
import { tightSpotsByItem } from '@/lib/design/layout/clearance';
import { isPlacementValid } from '@/lib/design/layout/manipulate';
import { withJoinery } from '@/lib/design/decor/housing';
import type { DesignScene, FloorPlan } from '@/lib/design/types';
import type { SceneGroups } from './useSceneGroups';

export interface Outlines {
  hover: THREE.LineSegments;
  active: THREE.LineSegments;
}

interface OutlinesInput {
  plan: FloorPlan;
  scene: DesignScene;
  groups: SceneGroups;
  walking: boolean;
  selectedItemId: string | null;
  hoveredId: string | null;
  dragging: boolean;
  carryingItemId: string | null;
  invalidate: () => void;
}

/** The boxes round the selected and the hovered piece, and the amber ones round tight passages. */
export function useOutlines({ plan, scene, groups, walking, selectedItemId, hoveredId, dragging, carryingItemId, invalidate }: OutlinesInput): { outlines: Outlines; warnings: THREE.Group } {
  const { roomFilter, itemsById, joinery } = groups;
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

  return { outlines, warnings };
}
