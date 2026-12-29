'use client';

import { useCallback, useState } from 'react';
import { ROTATE_STEP_RAD, isPlacementValid, isWallHung, rotateItem as rotatePlacement } from '@/lib/design/layout/manipulate';
import type { PlacedItem } from '@/lib/design/types';
import type { StudioView } from '@/components/design/StudioControls';
import type { ViewerApi } from '@/components/design/Viewer3D';
import type { PlanEditorApi } from '@/components/plan/PlanEditor';
import type { usePlanGate } from '@/hooks/usePlan';
import type { DesignActions, DesignStore } from '@/store/designStore';

type Inputs = Pick<DesignStore, 'plan' | 'items' | 'selectedItemId' | 'carryingItemId'> & {
  selected: PlacedItem | null;
  view: StudioView;
  viewerApi: ViewerApi | null;
  planApi: PlanEditorApi | null;
  gate: ReturnType<typeof usePlanGate>['gate'];
  store: DesignActions;
};

/** Turning the selected piece: in steps (R, the card's buttons) or to an exact angle, on the pointer or where it stands. */
export function useItemTurning({ plan, items, selectedItemId, carryingItemId, selected, view, viewerApi, planApi, gate, store }: Inputs) {
  const [rotateBlocked, setRotateBlocked] = useState(false);

  const rotateSelected = useCallback(
    (steps: number) => {
      if (!selected || !plan || selected.locked) return;
      if (!gate('moveFurniture')) return;
      if (carryingItemId && selected.id === carryingItemId) {
        // A hung piece on the pointer faces out of whichever wall it is over; a turn means nothing.
        if (isWallHung(selected)) return;
        const pose = view === '2d' ? planApi?.carryPose() : viewerApi?.carryPose();
        store.placeItem(selected.id, pose?.position ?? selected.position, selected.rotation + steps * ROTATE_STEP_RAD, pose?.roomId ?? selected.roomId, pose?.elevationM);
        setRotateBlocked(false);
        return;
      }
      const room = plan.rooms.find((r) => r.id === selected.roomId);
      if (!room) return;
      const result = rotatePlacement(room, selected, steps, items, plan.rooms);
      setRotateBlocked(!result.valid);
      // A hung piece goes round to the next wall at the height it hung at (`turnOnWall`).
      store.placeItem(selected.id, result.position, result.rotation, room.id, result.elevationM);
    },
    [selected, plan, items, store, carryingItemId, viewerApi, planApi, view, gate]
  );

  // The refusal was about the piece selected then.
  const [turnedId, setTurnedId] = useState(selectedItemId);
  if (turnedId !== selectedItemId) {
    setTurnedId(selectedItemId);
    setRotateBlocked(false);
  }

  /**
   * An exact angle from the card's slider or number: the piece turns in place to it, any
   * angle at all, and the outline says whether it still fits there (a refused turn would
   * make a sofa impossible to turn in any room without spare floor — see `rotateItem`).
   */
  const rotateSelectedTo = useCallback(
    (radians: number) => {
      if (!selected || !plan || selected.locked) return;
      if (!gate('moveFurniture')) return;
      const room = plan.rooms.find((r) => r.id === selected.roomId);
      if (!room) return;
      store.placeItem(selected.id, selected.position, radians, room.id);
      setRotateBlocked(!isPlacementValid(room, { ...selected, rotation: radians }, items, plan.rooms));
    },
    [selected, plan, items, store, gate]
  );

  return { rotateSelected, rotateSelectedTo, rotateBlocked };
}
