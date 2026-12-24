/**
 * The kitchen's own slots — the run and the cabinets over it — filled before any other test: made to
 * measure in a kitchen maker's material, or a shop's unit (`fillKitchenSlot`).
 */

import { cheapest, type Frugality } from '@/lib/design/budget/budget';
import { asPlacedKitchen, itemCostGel, kitchenMaterialCandidates } from '@/lib/design/layout/kitchen';
import { blocksWindow } from '@/lib/design/layout/manipulate';
import { weightedPick, type Rng } from '@/lib/design/layout/random';
import { styleAffinity } from '@/lib/design/styles';
import { quantityFor, sizeFromProduct, toSceneProduct } from './sceneProduct';
import { generationWeight, STYLE_WEIGHT } from './scoring';
import { settledPosition } from './settle';
import type { BudgetLevel, CatalogProduct } from './types';
import type { PlacedItem, PlanRoom, StyleId } from '@/lib/design/types';

/** How often a generated kitchen run is a shop's kitchen unit (that fits the wall) rather than made to measure. */
const STORE_KITCHEN_SHARE = 0.35;

/** The kitchen maker's materials of the style when it has any, else them all (K-15). */
function styleMaterials(materials: CatalogProduct[], styleId: StyleId): CatalogProduct[] {
  const own = materials.filter((m) => styleAffinity(styleId, m.styleTags, m.tags) === 2);
  return own.length > 0 ? own : materials;
}

/** What a kitchen's slot is filled from: the products of its kind, the flat's catalogue, style and level, its room and what is settled, and — generating — its draw. */
interface KitchenSlotContext {
  products: CatalogProduct[];
  catalog: CatalogProduct[];
  styleId: StyleId;
  level: BudgetLevel;
  room: PlanRoom | undefined;
  settled: PlacedItem[];
  frugal: Frugality | null;
  rng: Rng | undefined;
}

/**
 * A kitchen run along its wall is made to measure ("ავეჯის დამზადება"): stretched to the
 * run the engine laid, in one of the kitchen maker's materials (the style's, or drawn), bought
 * by its façade. Generating, now and then a shop's kitchen unit that fits the run takes it
 * instead, at its own size and price — so the shops' units turn up too.
 *
 * Wall cabinets over the run: over a shop's unit, none (the shop's run is its own design);
 * over a run made to measure, made to measure in the same material's wall version (the
 * grey-oak run under grey-oak cabinets), else one drawn like the run's; with no wall-cabinet
 * material, a shop's wall cabinet that fits.
 *
 * Null for any other slot, and for one neither fills: it is matched like any piece.
 */
export function fillKitchenSlot(item: PlacedItem, { products, catalog, styleId, level, room, settled, frugal, rng }: KitchenSlotContext): PlacedItem | null {
  if (item.slot === 'kitchen_wall') {
    const run = settled.find((i) => i.roomId === item.roomId && i.slot === 'kitchen_run');
    if (run && run.custom === false) return { ...item, product: null };
    const materials = styleMaterials(kitchenMaterialCandidates(catalog, styleId, item.slot).filter((m) => m.model3dKind === item.slot), styleId);
    if (materials.length > 0) {
      const runFinish = run?.kitchenMaterial?.slug?.split('-').pop();
      const material = materials.find((m) => runFinish && m.slug.endsWith(`-${runFinish}`)) ?? (rng ? weightedPick(materials, (m) => STYLE_WEIGHT[styleAffinity(styleId, m.styleTags, m.tags)] ?? 1, rng) : null) ?? materials[0];
      return asPlacedKitchen({ ...item, product: toSceneProduct(material, quantityFor(item)), origin: 'style' as const }, material);
    }
  }

  if (item.slot === 'kitchen_run') {
    const all = styleMaterials(kitchenMaterialCandidates(catalog, styleId, item.slot).filter((m) => !m.model3dKind || m.model3dKind === item.slot), styleId);
    const materials = frugal ? all.filter((m) => cheapest(all, frugal.share).includes(m)) : all;
    const madeFor = (m: CatalogProduct) => itemCostGel(asPlacedKitchen({ ...item, product: toSceneProduct(m, quantityFor(item)) }, m));
    // Held to a budget, a shop's unit costs no more than the run made in the dearest material it allows.
    const affords = (p: CatalogProduct) => !frugal || materials.length === 0 || p.pricePerUnit * quantityFor(item) <= Math.max(...materials.map(madeFor));
    // Only what is a run — floor-standing, worktop-high or more, wider than deep: the library files
    // hobs, coffee machines and a wall cabinet under the same kind.
    // …and not one whose wall cabinets would stand across the window over the run.
    // A shop's run is taken by its kind, not its name (the owner's decision 9: no shop names its
    // sink and hob, so a name test kept every one out): what is filed as a run and has a run's
    // shape — at least 1.8 m long, a cabinet's depth, worktop-high, not tall units alone
    // (`KIND_BOUNDS`, already held by the pool: a range cooker of 166 × 67 × 80 cm was once taken
    // for the whole kitchen) — and is 90–100 % of the run's length.
    const units = products.filter((p) => affords(p) && !!p.widthCm && !!p.depthCm && !!p.heightCm && p.widthCm / 100 <= item.size.width + 0.01 && p.widthCm / 100 >= item.size.width * 0.9 && !(room && blocksWindow({ ...item, size: sizeFromProduct(p, item) }, room)));
    if (materials.length > 0 && !(rng && units.length > 0 && rng() < STORE_KITCHEN_SHARE)) {
      const material = rng ? (weightedPick(materials, (m) => STYLE_WEIGHT[styleAffinity(styleId, m.styleTags, m.tags)] ?? 1, rng) ?? materials[0]) : materials[0];
      return asPlacedKitchen({ ...item, product: toSceneProduct(material, quantityFor(item)), origin: 'style' as const }, material);
    }
    if (materials.length > 0 && rng) {
      const unit = weightedPick(units, (p) => generationWeight(p, styleId, level, item, false), rng) ?? units[0];
      const size = sizeFromProduct(unit, item);
      // Its back on the wall the run's was on, at its own depth.
      const position = room ? settledPosition(item, size, room, settled) : item.position;
      return asPlacedKitchen({ ...item, product: toSceneProduct(unit, quantityFor(item)), size, position, origin: 'style' as const }, unit);
    }
  }
  return null;
}
