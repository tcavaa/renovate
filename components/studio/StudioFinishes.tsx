'use client';

/** The finishes shelf and the finishes catalogue in the studio, both on the one state of `useStudioFinishes`. */

import { useT } from '@/lib/i18n/client';
import { hasTrims } from '@/lib/design/finishes/trims';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { StudioView } from '@/components/design/StudioControls';
import type { useDesignCatalog } from '@/hooks/useDesignCatalog';
import type { usePlanGate } from '@/hooks/usePlan';
import { useDesignActions, type DesignStore } from '@/store/designStore';
import { FinishCatalog } from './FinishCatalog';
import { FinishesTray } from './Trays';
import type { useStudioFinishes } from './useStudioFinishes';

type Shared = { finishing: ReturnType<typeof useStudioFinishes>; styleId: DesignStore['styleId']; view: StudioView };

export function StudioFinishesTray({ finishing, styleId, view, gate, needs }: Shared & Pick<ReturnType<typeof usePlanGate>, 'gate' | 'needs'>) {
  const t = useT();
  const store = useDesignActions();
  const { finishSurface, finishScope, setFinishScope, chooseFinishSurface, hasSelectedWall, finishRoom, finishArea, finishShelfOptions, currentFinishId, canClearPartial, trimSurface, pickFinish, setFinishCatalog } = finishing;
  return (
    <FinishesTray
      surface={finishSurface}
      onSurface={chooseFinishSurface}
      scope={finishScope}
      onScope={setFinishScope}
      hasWall={hasSelectedWall}
      roomName={finishRoom?.name ?? null}
      areaLabel={finishArea}
      options={finishShelfOptions}
      currentId={currentFinishId}
      onPick={(product) => pickFinish(finishSurface, product)}
      canClear={canClearPartial}
      onClear={() => finishRoom && !trimSurface && gate('catalog') && store.clearPartialFinishes(finishRoom.id, finishSurface === 'wall' ? 'wall' : 'floor')}
      flat={view === '2d'}
      styleId={styleId}
      onOpenCatalog={() => setFinishCatalog('open')}
      emptyHint={trimSurface && finishRoom && !hasTrims(finishRoom) ? t.design.trimNoneOnBalcony : null}
      locked={needs('catalog')}
    />
  );
}

export function StudioFinishCatalog({ finishing, products, shelf, styleId, view }: Shared & { products: CatalogProduct[]; shelf: ReturnType<typeof useDesignCatalog>['shelf'] }) {
  const { finishSurface, finishScope, setFinishScope, chooseFinishSurface, hasSelectedWall, finishRoom, finishArea, currentFinishId, finishCatalogState, setFinishCatalogState, setFinishCatalog, finishCatalog, pickFromFinishCatalog } = finishing;
  return (
    <FinishCatalog
      open={finishCatalog === 'open'}
      onOpenChange={(next) => setFinishCatalog(next ? 'open' : 'closed')}
      catalog={products}
      shelf={shelf}
      styleId={styleId}
      surface={finishSurface}
      onSurface={chooseFinishSurface}
      scope={finishScope}
      onScope={setFinishScope}
      hasWall={hasSelectedWall}
      flat={view === '2d'}
      room={finishRoom}
      areaLabel={finishArea}
      currentId={currentFinishId}
      state={finishCatalogState}
      onState={setFinishCatalogState}
      onPick={pickFromFinishCatalog}
    />
  );
}
