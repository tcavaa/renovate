/** The flat without what is riding on the pointer: what is saved, priced and undone to. */

import type { PlacedItem } from '@/lib/design/types';
import type { DesignSnapshot, DesignState } from './state';

/**
 * The items with whatever is riding on the pointer given up, the way Escape gives it up: a
 * piece that was being added is gone, a swap that was looking for room is the old piece again.
 */
export function withoutCarry(state: Pick<DesignState, 'items' | 'carryingItemId' | 'carryRestore'>): PlacedItem[] {
  const { items, carryingItemId, carryRestore } = state;
  if (!carryingItemId) return items;
  if (carryRestore?.id === carryingItemId) return items.map((i) => (i.id === carryingItemId ? carryRestore : i));
  return items.filter((i) => i.id !== carryingItemId);
}

export function snapshotOf(s: DesignState): DesignSnapshot {
  return { plan: s.plan, items: s.items, finishes: s.finishes, electrical: s.electrical, decor: s.decor, styleId: s.styleId };
}

/**
 * What undo goes back to. A piece riding on the pointer has not been put anywhere yet, so
 * the flat that is remembered is the one Escape would leave: without the piece being added,
 * with the sofa a swap was about to replace.
 */
export function beforeCarry(s: DesignState): DesignSnapshot {
  return snapshotOf({ ...s, items: withoutCarry(s) });
}
