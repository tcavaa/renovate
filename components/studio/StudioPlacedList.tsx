'use client';

import type { usePlanGate } from '@/hooks/usePlan';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import { useDesignActions } from '@/store/designStore';
import { FurnitureDrawer } from './FurnitureDrawer';
import { PicksPanel, type PickRow } from './PicksPanel';

/**
 * The furniture shelf keeps a list of what is already standing beside it: the room's own
 * when one is in focus, the whole flat grouped by room otherwise.
 * Above it, the calculation's picks and where each stands.
 */
export function StudioPlacedList({ pickRows, items, rooms, products, focusRoomId, selectedItemId, roomLabel, gate }: { pickRows: PickRow[]; items: PlacedItem[]; rooms: PlanRoom[]; products: CatalogProduct[]; focusRoomId: string | null; selectedItemId: string | null; roomLabel: string; gate: ReturnType<typeof usePlanGate>['gate'] }) {
  const store = useDesignActions();
  const selectPiece = (id: string) => {
    store.selectItem(id);
    const room = items.find((i) => i.id === id)?.roomId;
    if (room && focusRoomId && room !== focusRoomId) store.setFocusRoom(room);
  };
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <PicksPanel
        rows={pickRows}
        rooms={rooms}
        products={products}
        onSelect={selectPiece}
        // On the pointer as from the shelf, in the room it was picked for — still the calculation's pick.
        onPlace={(row, product) => {
          store.beginAdd(product, row.roomId ?? focusRoomId, row.roomId);
        }}
      />
      <FurnitureDrawer
        items={items}
        rooms={rooms}
        focusRoomId={focusRoomId}
        selectedItemId={selectedItemId}
        roomLabel={roomLabel}
        onSelect={selectPiece}
        onRemove={(id) => gate('catalog') && store.removeItem(id)}
      />
    </div>
  );
}
