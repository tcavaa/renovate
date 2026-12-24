/**
 * The fit test of what hangs on a wall at its own size — a print, a mirror: in the slot's place, or moved
 * along its wall to where it fits.
 */

import { hangFault, hangingWall } from '@/lib/design/layout/hanging';
import { footprintOf, footprintsOverlap } from '@/lib/design/layout/manipulate';
import { getArchetype } from '@/lib/design/products/catalog';
import { LAID_TO_ANOTHER } from '@/lib/design/products/kinds';
import { sizeFromProduct } from './sceneProduct';
import { hungClearOfHung, hungPosition, settledElevation, standingBelow } from './settle';
import type { CatalogProduct } from './types';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';

/** A piece hung on a wall at its product's own size — a print, a mirror: not the TV over its unit nor the cabinets over a run, which the layout and `slotPool` size. */
export function hangsOnWall(item: PlacedItem): boolean {
  const rule = getArchetype(item.kind)?.placement;
  return rule?.type === 'wall-mounted' && !rule.stretch && !rule.onlyAbove && item.elevationM >= 0.05;
}

/** How far a hung piece is moved along its wall at a time to find where it fits, metres. */
const HANG_STEP_M = 0.05;

/** How far off the middle of what it hangs over a piece may be moved, metres: a print still over its bed, a mirror over its basin. */
const HANG_OFF_ANCHOR_M = 0.3;

/**
 * The first of `products` that hangs right in a wall slot, and where: between its wall's ends,
 * under the ceiling and across no door, window or archway (`hangFault`), in nothing that hangs or
 * stands there. Over a piece (a print over the bed, a mirror over the basin) every product is tried
 * in the slot's place first and only then moved along, up to `HANG_OFF_ANCHOR_M`, and a print none of
 * which hangs there (over a four-poster) goes to the nearest free place on that wall; on a free wall
 * each is moved along to the nearest place it fits before the next is tried. Moved, it keeps clear of
 * the room's slots still to be matched as well. Null when none fits anywhere: nothing hangs there —
 * but a mirror over a piece none clears stays, where the wall itself takes it.
 */
export function hangFitting(item: PlacedItem, products: CatalogProduct[], room: PlanRoom, others: PlacedItem[], settled: PlacedItem[]): { product: CatalogProduct; position: Vec2 } | null {
  const wall = hangingWall(item, room);
  const inRoom = others.filter((other) => other.roomId === room.id && other.id !== item.id && !LAID_TO_ANOTHER.has(other.slot) && !getArchetype(other.kind)?.ghost);
  const standing = inRoom.filter((other) => settled.includes(other));
  const hangsAt = (product: CatalogProduct, off: number): Vec2 | null => {
    const position = off === 0 || !wall ? item.position : { x: item.position.x + wall.edge.dir.x * off, z: item.position.z + wall.edge.dir.z * off };
    const size = sizeFromProduct(product, item);
    const at = { ...item, position };
    const elevationM = hungClearOfHung(at, size, settledElevation(at, size, product, settled), settled, room);
    const hung = { ...at, size, elevationM, position: hungPosition(at, size, elevationM, settled) ?? position };
    // Slid past the wall's end it is on no wall at all.
    if (hangFault(hung, room) || (off !== 0 && !hangingWall(hung, room))) return null;
    const box = footprintOf(hung.position, { ...size, depth: Math.max(size.depth, 0.05) }, hung.rotation);
    const into = (off === 0 ? standing : inRoom).some(
      (other) => other.elevationM + other.size.height > elevationM + 0.02 && other.elevationM < elevationM + size.height - 0.02 && footprintsOverlap(box, footprintOf(other.position, { ...other.size, depth: Math.max(other.size.depth, 0.05) }, other.rotation), 0.01)
    );
    return into ? null : position;
  };
  const rule = getArchetype(item.kind)?.placement;
  const over = rule?.type === 'wall-mounted' && rule.above ? (Array.isArray(rule.above) ? rule.above : [rule.above]) : [];
  const anchored = standingBelow(item, item.size, settled).some((piece) => over.includes(piece.slot));
  if (anchored || !wall) for (const product of products) if (hangsAt(product, 0)) return { product, position: item.position };
  if (!wall) return null;
  const along = wall.to - wall.from;
  // A mirror over a basin or a console is that piece's: it hangs over it or not at all.
  const reaches = !anchored ? [along] : item.slot === 'mirror' ? [HANG_OFF_ANCHOR_M] : [HANG_OFF_ANCHOR_M, along];
  for (const reach of reaches) for (const product of products) {
    for (let step = anchored ? 1 : 0; step * HANG_STEP_M <= reach; step++) {
      for (const off of step === 0 ? [0] : [step * HANG_STEP_M, -step * HANG_STEP_M]) {
        const position = hangsAt(product, off);
        if (position) return { product, position };
      }
    }
  }
  // A catalogue with no mirror that clears the console keeps the one it has, as long as the wall takes it.
  const kept = anchored && item.slot === 'mirror' ? products.find((p) => !hangFault({ ...item, size: sizeFromProduct(p, item), elevationM: settledElevation(item, sizeFromProduct(p, item), p, settled) }, room)) : undefined;
  return kept ? { product: kept, position: item.position } : null;
}
