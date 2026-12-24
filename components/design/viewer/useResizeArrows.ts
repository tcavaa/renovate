'use client';

import { useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { decorDepth, hideDecorHandles, placeDecorHandles, scaleDecorHandles } from '@/lib/design3d/decorHandles';
import { hideShowerHandles, placeShowerHandles, scaleShowerHandles } from '@/lib/design3d/showerHandles';
import { decorExtent, isResizable } from '@/lib/design/decor/resize';
import { roomEdges } from '@/lib/design/plan/planGeometry';
import { underCeiling } from '@/lib/design/rules/rules';
import type { DesignScene, FloorPlan } from '@/lib/design/types';
import { hiddenHandles } from './drag/decor';
import type { DragRefs } from './drag/state';
import type { SceneGroups } from './useSceneGroups';
import type { EditModes, SceneView, Viewer3DProps } from './types';

interface ResizeArrowsInput {
  view: Pick<SceneView, 'camera' | 'invalidate'>;
  groups: Pick<SceneGroups, 'decorGroup' | 'decorHandles' | 'showerHandles' | 'roomFilter'>;
  drags: Pick<DragRefs, 'decorDragRef' | 'showerDragRef'>;
  modes: EditModes;
  plan: FloorPlan;
  scene: DesignScene;
  selectedElement: Viewer3DProps['selectedElement'];
  selectedItemId: string | null;
  carryingItemId: string | null;
  dragging: boolean;
  lockItems: boolean;
  readOnly: boolean;
}

/** The arrows that resize the selected wall decor piece or the selected shower. */
export function useResizeArrows({ view, groups, drags, modes, plan, scene, selectedElement, selectedItemId, carryingItemId, dragging, lockItems, readOnly }: ResizeArrowsInput): void {
  const { camera, invalidate } = view;
  const { decorGroup, decorHandles, showerHandles, roomFilter } = groups;
  const { decorDragRef, showerDragRef } = drags;
  const { walking, building, wiring, finishing } = modes;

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
  }, [selectedElement, scene.decor, plan, decorGroup, decorHandles, readOnly, walking, building, wiring, finishing, invalidate, decorDragRef]);

  // The arrows go on the selected shower the same way: its tray's free sides, its front and the
  // top of its glass. Not on a locked one, nor while it is dragged or carried.
  useEffect(() => {
    if (showerDragRef.current) return;
    const item = selectedItemId ? scene.items.find((i) => i.id === selectedItemId) : undefined;
    const room = item ? plan.rooms.find((r) => r.id === item.roomId) : undefined;
    const shown = !!item && !!room && !item.locked && !lockItems && !dragging && !carryingItemId && !readOnly && !walking && !building && !wiring && !finishing && (!roomFilter || roomFilter.has(item.roomId)) && placeShowerHandles(showerHandles, item, room);
    if (!shown && !hideShowerHandles(showerHandles)) return;
    invalidate();
  }, [selectedItemId, scene.items, plan, showerHandles, lockItems, dragging, carryingItemId, readOnly, walking, building, wiring, finishing, roomFilter, invalidate, showerDragRef]);

  // The arrows keep their size on screen however far the camera is: a 9 cm grip is a few pixels
  // across a whole room.
  useFrame(() => {
    if (decorHandles.visible) scaleDecorHandles(decorHandles, camera.position);
    if (showerHandles.visible) scaleShowerHandles(showerHandles, camera.position);
  });
}
