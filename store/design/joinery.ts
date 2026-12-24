/** The joinery built for the furniture, as the actions that move and add pieces read it. */

import { adoptHoused } from '@/lib/design/decor/housing';
import { joineryFace, joineryMaterial } from '@/lib/design/decor/joinery';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { DecorMaterial, DecorPiece, DecorSlot } from '@/lib/design/types';
import { withoutCarry } from './carryState';
import type { DesignState } from './state';

/**
 * The face new joinery is made in: the joiner's material for the flat when the catalogue is to
 * hand (the kitchen run's own, else the style's), else the kitchen run's as the scene has it.
 * Joinery the flat already has goes before either (`lib/design/decor/housing`).
 */
export function joinerFace(s: Pick<DesignState, 'items' | 'styleId'>, catalog: CatalogProduct[]): Partial<Record<DecorSlot, DecorMaterial>> {
  if (catalog.length > 0) return joineryFace(joineryMaterial(catalog, s.styleId, s.items));
  const material = s.items.find((i) => i.slot === 'kitchen_run' && i.kitchenMaterial)?.kitchenMaterial;
  return material ? { face: { product: { ...material, qty: 1, totalPrice: material.pricePerUnit } } } : {};
}

/**
 * The decor with every housing naming its furniture, read off the flat as it stood before the
 * change in hand (`adoptHoused`): a design saved before joinery named what stands in it would lose
 * a box the moment its WC was dragged away from it. A piece riding on the pointer is read where it
 * was picked up.
 */
export function linkedDecor(s: Pick<DesignState, 'plan' | 'decor' | 'items' | 'carryingItemId' | 'carryRestore'>): DecorPiece[] {
  return s.plan ? adoptHoused(s.decor, withoutCarry(s), s.plan.rooms) : s.decor;
}
