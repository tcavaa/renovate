'use client';

import { useEffect, useMemo } from 'react';
import { useDesignCatalog } from '@/hooks/useDesignCatalog';
import { useCalculatorPlanStore } from '@/store/designStore';
import { useCalculatorStore } from '@/store/calculatorStore';
import { useProjectMeta } from '@/components/projects/ProjectGate';
import { carriedQuantities, carriedTicks } from '@/lib/design/budget/carryTicks';
import { boardWithPicks } from '@/lib/summary/calculatorSheet';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import { equipmentSignature } from '@/lib/design/technical/equipment';
import { openingProductKind } from '@/lib/design/plan/openings';

/**
 * The calculator's board dressed as a design is: once the design catalogue is in, every door,
 * window, radiator, piece of equipment and fitting on it without a product is given the catalogue's best
 * (`ensureBoardProducts`) — the products a design of the same flat starts with — and a
 * radiator's sections are counted again when its room changes. In the style of the project's design
 * once it was laid out: the doors and windows nobody chose are then the design's own, and one ticked
 * off the sheet stays off it whichever product it is now (`carriedTicks`), as its quantity does
 * (`carriedQuantities`). Priced from those, the
 * calculation and the design of one flat are the same sheet. Returns the catalogue, for the
 * pages that place things on the board.
 */
export function useCalculatorBoardProducts(): CatalogProduct[] {
  const { products } = useDesignCatalog();
  const plan = useCalculatorPlanStore((s) => s.plan);
  const electrical = useCalculatorPlanStore((s) => s.electrical);
  const ensure = useCalculatorPlanStore((s) => s.ensureBoardProducts);
  // What would change what the board needs: an opening, a radiator or a fitting without a
  // product, and the rooms a radiator's sections are counted from.
  // An ordered project's calculation stays as it was ordered.
  const { snapshot, status } = useProjectMeta();
  const styleId = status !== 'submitted' && snapshot.hasDesign && !snapshot.designPending ? snapshot.scene?.styleId : undefined;
  const signature = useMemo(() => {
    if (!plan) return '';
    const bare = plan.rooms.reduce((n, r) => n + r.openings.filter((o) => !!openingProductKind(o) && !o.product).length, 0);
    const radiators = (plan.technical?.points ?? []).filter((p) => p.kind === 'radiator').map((p) => `${p.id}:${p.product?.productId ?? ''}:${p.product?.qty ?? ''}:${p.roomId ?? ''}`).join('|');
    const fittings = electrical.filter((p) => !p.product).length;
    return `${bare}#${radiators}#${fittings}#${plan.rooms.map((r) => `${r.id}:${r.areaM2}`).join(',')}#${equipmentSignature(plan)}`;
  }, [plan, electrical]);
  useEffect(() => {
    if (products.length === 0 || !signature) return;
    const board = () => {
      const { plan, electrical } = useCalculatorPlanStore.getState();
      return plan ? boardWithPicks(plan, electrical, useCalculatorStore.getState().selectedProducts) : null;
    };
    const { excluded, quantities } = useCalculatorStore.getState();
    const before = excluded.length > 0 || Object.keys(quantities).length > 0 ? board() : null;
    ensure(products, styleId);
    const after = before ? board() : null;
    if (!before || !after) return;
    const carried = { excluded: carriedTicks(excluded, before, after), quantities: carriedQuantities(quantities, before, after) };
    if (carried.excluded !== excluded || carried.quantities !== quantities) useCalculatorStore.setState(carried);
    // The signature says when there is something to give a product to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, signature, styleId]);
  return products;
}
