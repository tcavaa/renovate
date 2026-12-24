/**
 * A catalogue product as the scene holds it on a piece: its snapshot (`toSceneProduct`), how many units
 * a slot takes (`quantityFor`) and the size the piece gets from it (`sizeFromProduct`). Imports nothing
 * of the layout, so what the layout itself runs on (the kitchen, the openings, the radiators, the decor)
 * can take it from here without a cycle through the matcher.
 */

import { isKitchenMaterial } from '@/lib/design/products/catalog';
import { isCustomKitchenSlot, LAID_TO_ANOTHER } from '@/lib/design/products/kinds';
import { round2 } from '@/lib/round';
import type { CatalogProduct } from './types';
import type { PlacedItem, SceneProduct } from '@/lib/design/types';

/**
 * How many units of a product a slot consumes.
 *
 * Rugs and kitchen counters are sold by area or by the metre, so a 4.8 m run of units costs
 * more than the 3 m the catalogue price quotes.
 */
export function quantityFor(item: PlacedItem): number {
  if (item.slot === 'kitchen_run') {
    return round2(Math.max(1, item.size.width / 3));
  }
  // A roller blind is made to its window: one a window.
  if (item.slot === 'curtain') {
    return item.kind === 'blind' ? 1 : Math.max(1, Math.ceil(item.size.width / 2 - 1e-6));
  }
  return 1;
}

export function sizeFromProduct(product: CatalogProduct, item: PlacedItem): PlacedItem['size'] {
  // Rugs and curtains are sized to the room by the layout engine, not by the SKU, and so is a
  // kitchen made to measure (its product a kitchen maker's material). A shop's kitchen unit is its own size.
  if (LAID_TO_ANOTHER.has(item.slot) || (isCustomKitchenSlot(item.slot) && isKitchenMaterial(product))) {
    return item.size;
  }
  if (!product.widthCm || !product.depthCm || !product.heightCm) return item.size;

  return {
    width: product.widthCm / 100,
    depth: product.depthCm / 100,
    height: product.heightCm / 100,
  };
}

export function toSceneProduct(product: CatalogProduct, qty: number): SceneProduct {
  return {
    productId: product.id,
    nameKa: product.nameKa,
    nameEn: product.nameEn ?? null,
    nameRu: product.nameRu ?? null,
    slug: product.slug,
    brand: product.brand,
    pricePerUnit: product.pricePerUnit,
    unit: product.unit,
    qty,
    totalPrice: round2(product.pricePerUnit * qty),
    imageUrl: product.imageUrl,
    colorHex: product.colorHex,
    textureUrl: product.textureUrl,
    model3dUrl: product.model3dUrl,
    categorySlug: product.categorySlug,
    store: product.store,
  };
}
