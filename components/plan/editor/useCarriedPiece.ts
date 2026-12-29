'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FloorPlan, PlacedItem, Vec2 } from '@/lib/design/types';
import type { BoardRefs } from './board';
import { carryPoseAt } from './geometry';

/**
 * The piece on the pointer, and where it stands: under the pointer once it has come onto
 * the board, else where the store stood it (a free spot in its room, or the middle).
 */
export function useCarriedPiece(plan: FloorPlan, items: PlacedItem[], carryingItemId: string | null, { callbacks, editedRef }: Pick<BoardRefs, 'callbacks' | 'editedRef'>) {
  /**
   * Where the pointer last was while carrying a piece — kept with the piece's id, so a
   * different carry starts afresh from wherever the store stood the piece.
   */
  const [carryAt, setCarryAt] = useState<{ id: string; world: Vec2 } | null>(null);
  const carried = useMemo(() => (carryingItemId ? (items.find((i) => i.id === carryingItemId) ?? null) : null), [carryingItemId, items]);
  const carryWorld = carried && carryAt?.id === carried.id ? carryAt.world : null;
  const carryPose = useMemo(() => (carried ? carryPoseAt(plan.rooms, items, carried, carryWorld ?? carried.position) : null), [carried, items, plan.rooms, carryWorld]);
  const carryPoseRef = useRef(carryPose);
  useEffect(() => {
    carryPoseRef.current = carryPose;
  }, [carryPose]);

  /** Sets the carried piece down at a point when it fits there; otherwise it stays on the pointer, there. */
  const dropCarriedAt = useCallback(
    (world: Vec2): boolean => {
      const { plan: currentPlan, items: currentItems = [], carryingItemId: id } = callbacks.current;
      const item = id ? currentItems.find((i) => i.id === id) : null;
      if (!id || !item) return false;
      const pose = carryPoseAt(currentPlan.rooms, currentItems, item, world);
      if (!pose?.valid) {
        setCarryAt({ id, world });
        return false;
      }
      editedRef.current = true;
      callbacks.current.onMoveItem?.(id, pose.position, pose.rotation, pose.roomId);
      callbacks.current.onCarryPlaced?.(id);
      setCarryAt(null);
      return true;
    },
    [callbacks, editedRef]
  );

  return { carried, carryPose, carryPoseRef, setCarryAt, dropCarriedAt };
}
