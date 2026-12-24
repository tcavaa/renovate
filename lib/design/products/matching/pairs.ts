/**
 * Pieces that stand as a pair either side of another (`PAIRED_SLOTS`: two nightstands): the one that
 * found no product tried again once the room stands, and one product for both.
 */

import { blocksWindow, clampInsideRoom, isPlacementValid, type KeepClear } from '@/lib/design/layout/manipulate';
import type { KindPool } from './candidates';
import { fitPasses, placedWith, placeFitting, studioHalf } from './fit';
import { quantityFor, sizeFromProduct, toSceneProduct } from './sceneProduct';
import { settledPosition } from './settle';
import type { CatalogProduct } from './types';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';

/** Slots placed as a pair either side of a piece, which must match: two nightstands, not one of each. */
export const PAIRED_SLOTS: ReadonlySet<string> = new Set(['nightstand']);

/**
 * A piece of a pair (`PAIRED_SLOTS`: a nightstand) that found no product beside its piece as the
 * room was being matched, tried again once every piece of the room stands as matched: matched
 * before the pieces laid after it, it was refused by their slots at the archetypes' sizes — a
 * floor lamp's slot laid in the corner beyond the nightstand's, the real bed wider than its slot
 * standing the nightstand into it — where the lamp drawn is 11 cm wide and leaves it room. The
 * pair's product first, then the slot's others from the narrowest, through the matcher's passes
 * (`placeFitting`); the first that fits takes it (`pairsAlike` then makes the two alike where one
 * product fits both). With none, it stays without, as before. Draws nothing: no other piece moves.
 */
export function completePairs(
  items: PlacedItem[],
  slots: ReadonlyMap<string, PlacedItem>,
  poolOf: (kind: string) => KindPool,
  rooms: ReadonlyMap<string, PlanRoom>,
  keepClear: Record<string, KeepClear[]> | undefined
): PlacedItem[] {
  let out = items;
  for (const item of items) {
    const room = rooms.get(item.roomId);
    if (!room || item.product || item.pinned || !PAIRED_SLOTS.has(item.slot)) continue;
    const standing = out.filter((other) => other.product && other.id !== item.id);
    const pair = standing.find((other) => other.roomId === item.roomId && other.slot === item.slot)?.product?.productId;
    const pool = poolOf(item.kind).first;
    const order = [...pool.filter((p) => p.id === pair), ...pool.filter((p) => p.id !== pair).sort((a, b) => (a.widthCm ?? 0) - (b.widthCm ?? 0))];
    if (order.length === 0) continue;
    const passes = fitPasses(keepClear?.[room.id] ?? []);
    const half = studioHalf(room, item);
    let placed: { product: CatalogProduct; position: Vec2 } | null = null;
    for (const within of half ? [half, room] : [room]) for (const pass of passes) placed ??= placeFitting(item, order[0], order, room, standing, slots, standing, pass.keepClear, pass.asBuilt, within);
    if (!placed) continue;
    const filled = placedWith(item, placed, standing, room);
    out = out.map((other) => (other.id === item.id ? filled : other));
  }
  return out;
}

/**
 * One product for both of a pair (`PAIRED_SLOTS`). When the room's product did not fit one side —
 * a bed 45 cm off its wall left a sliver there — that side got the next that did, and the bed stood
 * between two different nightstands. Each product the pair got is tried on every one of it, the
 * one most of it has first, then the narrowest, and the first that fits all takes the pair; when
 * none does, the pair stays as matched. Pinned pieces are left. Pure.
 */
export function pairsAlike(items: PlacedItem[], catalog: CatalogProduct[], rooms: ReadonlyMap<string, PlanRoom>): PlacedItem[] {
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const groups = new Map<string, PlacedItem[]>();
  for (const item of items) {
    if (!PAIRED_SLOTS.has(item.slot) || !item.product || item.pinned || item.locked) continue;
    const key = `${item.roomId}|${item.slot}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  let out = items;
  for (const group of groups.values()) {
    const room = rooms.get(group[0].roomId);
    const counts = new Map<number, number>();
    for (const item of group) counts.set(item.product!.productId, (counts.get(item.product!.productId) ?? 0) + 1);
    if (!room || counts.size < 2) continue;
    const products = [...counts.keys()]
      .map((id) => byId.get(id))
      .filter((p): p is CatalogProduct => p != null)
      .sort((a, b) => counts.get(b.id)! - counts.get(a.id)! || (a.widthCm ?? 0) - (b.widthCm ?? 0));
    const ids = new Set(group.map((item) => item.id));
    const rest = out.filter((item) => !ids.has(item.id));
    for (const product of products) {
      const moved = group.map((item) => {
        const size = sizeFromProduct(product, item);
        const position = clampInsideRoom(room, settledPosition(item, size, room, rest), size, item.rotation);
        return { ...item, size, position, product: toSceneProduct(product, quantityFor(item)) };
      });
      const fit = moved.every((piece) => !blocksWindow(piece, room) && isPlacementValid(room, piece, [...rest, ...moved.filter((other) => other !== piece)]));
      if (!fit) continue;
      out = out.map((item) => moved.find((piece) => piece.id === item.id) ?? item);
      break;
    }
  }
  return out;
}
