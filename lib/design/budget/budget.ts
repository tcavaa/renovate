/**
 * The furniture budget as the matcher holds a flat to it (`matchProducts`): how far down the price
 * list each slot is drawn from, which decor is given up when the cheapest is still too dear, and
 * what the AI designer may be offered inside it.
 *
 * Pure and isomorphic. It knows prices, not places: the matcher tests what fits.
 */

import { itemCostGel } from '@/lib/design/layout/kitchen';
import type { Rng, RoomRng } from '@/lib/design/layout/random';
import type { PlacedItem } from '@/lib/design/types';

/** How a flat is matched when its first draw is over the budget. */
export interface Frugality {
  /** Each slot is drawn from this share of its products, the cheapest: 1 all of them, 0 the cheapest alone. */
  share: number;
  /** Another style's product takes a slot where it saves at least this much, GEL (the style fallback); null: only where none of the style's fits. */
  saving: number | null;
}

/**
 * The decor a room gives up for the budget, the least missed first — never what a room is for, a
 * window's curtain or a room's lamp. What is given up is taken back where the money still reaches.
 */
const GIVEN_UP = ['artwork', 'stool', 'plant', 'rug_bed', 'floor_lamp', 'armchair', 'rug', 'dresser', 'bookshelf'];

/** What the flat's furniture costs, GEL. */
export function furnitureCost(items: readonly PlacedItem[]): number {
  return items.reduce((sum, item) => sum + (item.product ? itemCostGel(item) : 0), 0);
}

/** The cheapest `share` of a list, one at least. */
export function cheapest<T extends { pricePerUnit: number }>(list: readonly T[], share: number): T[] {
  const byPrice = [...list].sort((a, b) => a.pricePerUnit - b.pricePerUnit);
  return byPrice.slice(0, Math.max(1, Math.ceil(share * list.length)));
}

/** The share a kind is drawn from: decor from less of its list than the room's own pieces, so the money goes to those first. */
export function shareOf(kind: string, share: number): number {
  return GIVEN_UP.includes(kind) ? share * share : share;
}

/** The flat with decor given up, the least missed and dearest first, until it is within the budget; then what still fits it taken back. */
export function withoutDecor(items: PlacedItem[], budgetGel: number, isBalcony: (roomId: string) => boolean): PlacedItem[] {
  const decor = items
    .filter((i) => i.product && !i.pinned && !i.locked && GIVEN_UP.includes(i.kind) && !isBalcony(i.roomId))
    .sort((a, b) => GIVEN_UP.indexOf(a.kind) - GIVEN_UP.indexOf(b.kind) || itemCostGel(b) - itemCostGel(a));
  let cost = furnitureCost(items);
  const gone = new Set<string>();
  for (const item of decor) {
    if (cost <= budgetGel) break;
    gone.add(item.id);
    cost -= itemCostGel(item);
  }
  for (const item of [...decor].reverse()) {
    if (!gone.has(item.id) || cost + itemCostGel(item) > budgetGel) continue;
    gone.delete(item.id);
    cost += itemCostGel(item);
  }
  return gone.size === 0 ? items : items.map((i) => (gone.has(i.id) ? { ...i, product: null } : i));
}

/**
 * The same draws again and again: each call gives streams that begin where the given ones stood,
 * so a flat matched a second time under a tighter cap draws the numbers it drew the first time.
 */
export function replayed(options: { rng?: Rng; roomRng?: RoomRng }): () => { rng?: Rng; roomRng?: RoomRng } {
  const tapes = new Map<string, number[]>();
  const from = (key: string, source: Rng): Rng => {
    let tape = tapes.get(key);
    if (!tape) tapes.set(key, (tape = []));
    const drawn = tape;
    let at = 0;
    return () => {
      if (at === drawn.length) drawn.push(source());
      return drawn[at++];
    };
  };
  return () => {
    const { rng, roomRng } = options;
    const made = new Map<string, Rng>();
    return {
      ...(rng ? { rng: from('', rng) } : {}),
      ...(roomRng
        ? {
            roomRng: (roomId: string, part?: string) => {
              const key = `${roomId}\n${part ?? ''}`;
              let stream = made.get(key);
              if (!stream) made.set(key, (stream = from(key, roomRng(roomId, part))));
              return stream;
            },
          }
        : {}),
    };
  };
}

/**
 * The products a piece may be swapped for with `spareGel` of the budget left to it: none dearer
 * than what it is now and that — or, so there is something to choose from, one of the `choices` cheapest.
 */
export function withinBudget<T extends { pricePerUnit: number }>(pool: readonly T[], currentGel: number, spareGel: number, choices = 0): T[] {
  const chosenFrom = choices > 0 ? (cheapest(pool, 1).slice(0, choices).pop()?.pricePerUnit ?? 0) : 0;
  const most = Math.max(currentGel + Math.max(0, spareGel), chosenFrom);
  return pool.filter((p) => p.pricePerUnit <= most);
}
