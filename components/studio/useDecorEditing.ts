'use client';

import { useCallback, useMemo } from 'react';
import { adoptHoused } from '@/lib/design/decor/housing';
import type { DecorExtent, DecorPlace } from '@/lib/design/decor/resize';
import { underCeiling } from '@/lib/design/rules/rules';
import type { DecorPiece, PlanRoom } from '@/lib/design/types';
import type { usePlanGate } from '@/hooks/usePlan';
import type { DesignActions, DesignStore } from '@/store/designStore';

type Inputs = Pick<DesignStore, 'plan' | 'decor' | 'items'> & { gate: ReturnType<typeof usePlanGate>['gate']; store: DesignActions };

/** Wall decor resized and moved, by its arrows and its body in 3D or by its card's sizes. */
export function useDecorEditing({ plan, decor, items, gate, store }: Inputs) {
  // A decor piece resized — by its arrows in 3D or its card's sizes — measured on its room as the
  // card shows it (under a lowered ceiling) and kept on its wall (`lib/design/decor/resize`).
  const onResizeDecor = useCallback(
    (id: string, resize: (piece: DecorPiece, room: PlanRoom) => DecorExtent | null) => {
      if (!plan || !gate('catalog')) return;
      const piece = decor.find((d) => d.id === id);
      const room = piece ? plan.rooms.find((r) => r.id === piece.roomId) : undefined;
      const extent = piece && room ? resize(piece, underCeiling(room, plan)) : null;
      if (extent) store.setDecorExtent(id, extent);
    },
    [plan, decor, gate, store]
  );
  const onDecorDragged = useCallback((id: string, extent: DecorExtent) => onResizeDecor(id, () => extent), [onResizeDecor]);
  // A decor piece dragged by its body: along its wall, up it, or onto another wall of its room.
  const onMoveDecor = useCallback(
    (id: string, place: DecorPlace) => {
      if (plan && gate('catalog')) store.moveDecor(id, place);
    },
    [plan, gate, store]
  );
  // The joinery and boxes with the furniture they were built for named (`adoptHoused`), for the cards.
  const housedDecor = useMemo(() => (plan ? adoptHoused(decor, items, plan.rooms) : decor), [decor, items, plan]);

  return { onResizeDecor, onDecorDragged, onMoveDecor, housedDecor };
}
