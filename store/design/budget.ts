/** The budget page's edits: lines ticked off, quantities changed, the sum to keep to. */

import { tickedOff, toggleTick, withQuantity } from '@/lib/design/budget/ticks';
import { placeableOnly } from '@/lib/design/designer/generateScene';
import { matchProducts } from '@/lib/design/products/matcher';
import type { Tick } from '@/lib/design/budget/ticks';
import type { BudgetActions } from './actions';
import type { DesignContext } from './context';

export const budgetActions = ({ set, get }: DesignContext): BudgetActions => ({
  toggleExcluded: (tick, productId) => set((s) => ({ excluded: toggleTick(s.excluded, tick, productId) })),
  setExcluded: (excluded) => set({ excluded: [...new Set(excluded)] }),
  setLinesExcluded: (lines, excluded) =>
    set((s) => {
      // Out: add each line's own key. In: take it out, and any product-wide entry from
      // an older scene that was holding it out too.
      const isOut = tickedOff(s.excluded);
      if (excluded) return { excluded: [...s.excluded, ...lines.filter((l) => !isOut(l.tick, l.productId)).map((l) => l.tick)] };
      const ticks = new Set<Tick>(lines.map((l) => l.tick));
      for (const l of lines) if (l.productId != null) ticks.add(l.productId);
      return { excluded: s.excluded.filter((t) => !ticks.has(t)) };
    }),
  setQuantity: (tick, qty, original) => set((s) => ({ quantities: withQuantity(s.quantities, tick, qty, original) })),
  clearBudgetEdits: () => set({ excluded: [], quantities: {} }),

  setBudget: (budgetGel, catalog) => {
    const { items, styleId, plan } = get();
    set({ budgetGel });
    if (items.length === 0 || catalog.length === 0) return;
    set({ items: placeableOnly(matchProducts(items, catalog, { styleId, budgetGel, rooms: plan?.rooms })) });
  },
});
