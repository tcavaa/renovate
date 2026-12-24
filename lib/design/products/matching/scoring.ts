/**
 * How well a product suits a style and a budget: its chance in a generated flat's draw
 * (`generationWeight`), its score when the best is taken (`scoreProduct`), and the budget level a flat
 * is matched at.
 */

import { guideFit } from '@/lib/design/designer/styleGuide';
import { SIZED_BY_LAYOUT } from '@/lib/design/products/kinds';
import { styleAffinity } from '@/lib/design/styles';
import { candidatesFor } from './candidates';
import { quantityFor } from './sceneProduct';
import type { BudgetLevel, CatalogProduct, MatchOptions } from './types';
import type { PlacedItem, StyleId } from '@/lib/design/types';

/** How strongly a style tag counts in the draw (`generationWeight`): its own style, a kindred tag, none. */
export const STYLE_WEIGHT = [1, 3, 10];

/**
 * A product's chance in a generated design's draw, relative to the slot's other candidates:
 * its own style ten times another's, a price that suits the budget level up to half again as
 * likely, much wider than the slot it would fill a seventh as likely, and a product already
 * placed in another room a third — never zero, so every product with a model can appear.
 */
export function generationWeight(product: CatalogProduct, styleId: StyleId, level: BudgetLevel, slot: PlacedItem | undefined, usedElsewhere: boolean): number {
  // The style's tags first, then how well its colours and materials fit the style's guide (`guideFit`).
  let weight = (STYLE_WEIGHT[styleAffinity(styleId, product.styleTags, product.tags)] ?? 1) * guideFit(product, styleId);
  const price = product.pricePerUnit;
  const suits = level === 'value' ? 1 / (1 + price / 1500) : level === 'premium' ? Math.min(1, price / 3000) : 1 / (1 + Math.abs(price - 1200) / 1200);
  weight *= 0.5 + suits;
  if (slot && product.widthCm && !SIZED_BY_LAYOUT.has(slot.slot) && product.widthCm / 100 / slot.size.width > 1.12) weight *= 0.15;
  if (usedElsewhere) weight *= 0.35;
  return weight;
}

export function scoreProduct(product: CatalogProduct, styleId: StyleId, level: BudgetLevel, slot?: PlacedItem): number {
  // Style match dominates: a Scandinavian room should not be furnished from the loft range
  // just because something there is cheaper.
  let score = styleAffinity(styleId, product.styleTags, product.tags) * 100;

  // The layout engine may have found only a narrow wall for this slot. A product that is
  // much wider than the slot would overlap the door the slot was squeezed beside, so it drops
  // below anything that fits — but stays available in the swap panel.
  if (slot && product.widthCm && !SIZED_BY_LAYOUT.has(slot.slot)) {
    const over = product.widthCm / 100 / slot.size.width;
    if (over > 1.12) score -= 60 + Math.min(60, (over - 1.12) * 100);
  }

  // Within the matching set, price preference decides.
  const price = product.pricePerUnit;
  if (level === 'value') score += Math.max(0, 40 - price / 100);
  if (level === 'premium') score += Math.min(40, price / 150);
  if (level === 'balanced') score += 20 - Math.abs(price - 1200) / 120;

  if (product.isFeatured) score += 6;
  // Real dimensions mean the piece will sit correctly in the room.
  if (product.widthCm && product.depthCm && product.heightCm) score += 8;
  if (product.imageUrl) score += 4;
  if (product.model3dUrl) score += 10;

  return score;
}

/** The budget level a flat is matched at (`inferLevel`), for passes after the matcher (the bathroom's dryer). */
export function budgetLevel(items: PlacedItem[], catalog: CatalogProduct[], options: MatchOptions): BudgetLevel {
  return options.level ?? inferLevel(items, catalog, options);
}

/**
 * Chooses a price tier that lands near the user's budget.
 *
 * Rather than dropping items when money runs short — which produces a half-empty room — the
 * whole scheme shifts down a tier, which is what a designer working to a number would do.
 */
export function inferLevel(
  items: PlacedItem[],
  catalog: CatalogProduct[],
  options: MatchOptions
): BudgetLevel {
  const budget = options.budgetGel;
  if (!budget || budget <= 0) return 'balanced';

  const estimate = (level: BudgetLevel) =>
    items.reduce((sum, item) => {
      const candidates = candidatesFor(item.kind, catalog, options.styleId);
      if (candidates.length === 0) return sum;
      const best = candidates
        .map((product) => ({ product, score: scoreProduct(product, options.styleId, level) }))
        .sort((a, b) => b.score - a.score)[0].product;
      return sum + best.pricePerUnit * quantityFor(item);
    }, 0);

  const balanced = estimate('balanced');
  if (balanced <= budget) {
    return estimate('premium') <= budget ? 'premium' : 'balanced';
  }
  return 'value';
}
