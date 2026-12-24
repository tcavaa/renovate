'use client';

import { SwapPanel } from '@/components/design/SwapPanel';
import type { StudioView } from '@/components/design/StudioControls';
import { lacksHousing } from '@/lib/design/layout/fitted';
import { isCustomKitchenItem } from '@/lib/design/layout/kitchen';
import { kitchenLegLength, kitchenLegOf } from '@/lib/design/layout/kitchenCorner';
import { isWallHung } from '@/lib/design/layout/manipulate';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { DecorPiece, PlacedItem } from '@/lib/design/types';
import type { usePlanGate } from '@/hooks/usePlan';
import { useDesignActions, type DesignStore } from '@/store/designStore';
import type { useItemTurning } from './useItemTurning';

/** The selected piece's card (`SwapPanel`) on the design store, every change behind the plan that allows it. */
export function SelectedItemPanel({ item, items, housedDecor, catalog, styleId, view, turning, gate, needs }: { item: PlacedItem; items: PlacedItem[]; /** The joinery, each named for the piece it was built for (`useDecorEditing`). */ housedDecor: DecorPiece[]; catalog: CatalogProduct[]; styleId: DesignStore['styleId']; view: StudioView; turning: ReturnType<typeof useItemTurning> } & Pick<ReturnType<typeof usePlanGate>, 'gate' | 'needs'>) {
  const store = useDesignActions();
  const { rotateSelected, rotateSelectedTo, rotateBlocked } = turning;
  return (
    <SwapPanel
      item={item}
      catalog={catalog}
      styleId={styleId}
      // A bigger piece that finds no room where the old one stood rides on the pointer;
      // Escape brings the old one back.
      onSwap={(product) => gate('catalog') && store.swapProduct(item.id, product, { carry: view === '3d' })}
      onRotate={rotateSelected}
      // A hung piece faces out of its wall: no angle but its walls' (the turn buttons go round them).
      onRotateTo={isWallHung(item) ? undefined : rotateSelectedTo}
      rotateBlocked={rotateBlocked}
      onRemove={() => gate('catalog') && store.removeItem(item.id)}
      onMirror={() => gate('moveFurniture') && store.mirrorItem(item.id)}
      // The copy is in the hand until it is set down, as a piece off the shelf is.
      onDuplicate={() => gate('catalog') && store.duplicateItem(item.id, { carry: view === '3d' })}
      onLock={(locked) => store.lockItem(item.id, locked)}
      onKitchenMaterial={isCustomKitchenItem(item) ? (product) => gate('catalog') && store.setKitchenMaterial(item.id, product) : undefined}
      onVariant={(product, variantId) => gate('catalog') && store.setItemVariant(item.id, product, variantId)}
      onKitchenLength={isCustomKitchenItem(item) ? (widthM) => gate('catalog') && store.setKitchenLength(item.id, widthM) : undefined}
      onKitchenToWall={isCustomKitchenItem(item) ? () => gate('catalog') && store.stretchKitchenToWall(item.id) : undefined}
      onShower={item.areaM ? (change) => gate('moveFurniture') && store.setShowerSize(item.id, change) : undefined}
      // What is built for it and is missing: its column, vanity, box, surround or glass.
      onAddFitted={lacksHousing(item, housedDecor) ? () => !!gate('catalog') && store.addFitted(item.id, catalog) : undefined}
      kitchenCorner={
        item.slot === 'kitchen_run' && isCustomKitchenItem(item) && !item.legOf
          ? {
              corner: kitchenLegOf(item.id, items)?.legCorner ?? null,
              legM: kitchenLegOf(item.id, items) ? kitchenLegLength(kitchenLegOf(item.id, items)!) : null,
              onCorner: (corner) => !!gate('catalog') && store.setKitchenCorner(item.id, corner),
              onLeg: (lengthM) => !!gate('catalog') && store.setKitchenLegLength(item.id, lengthM),
            }
          : undefined
      }
      swapLock={needs('catalog')}
      moveLock={needs('moveFurniture')}
      onLockedSwap={() => gate('catalog')}
    />
  );
}
