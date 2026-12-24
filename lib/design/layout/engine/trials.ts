/**
 * Laying a room out several ways: a copy of what stands, the same draws read again, and how two layouts
 * are compared.
 */

import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import type { Quad } from '@/lib/design/rules/rules';
import type { Rng } from '../random';
import type { LayoutOptions, LayoutState, RuleContext } from './types';

export function ranksAbove(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] > b[i];
  return false;
}

/** Whether a layout has at least as many of every kind as another: a fallback takes no piece the room had. */
export function keepsEveryPiece(had: readonly PlacedItem[], items: readonly PlacedItem[]): boolean {
  const count = (list: readonly PlacedItem[]) => list.reduce((m, i) => m.set(i.kind, (m.get(i.kind) ?? 0) + 1), new Map<string, number>());
  const now = count(items);
  return [...count(had)].every(([kind, n]) => (now.get(kind) ?? 0) >= n);
}

/** How many pieces of each slot a room was laid. */
export function slotCounts(items: readonly PlacedItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[item.slot] = (counts[item.slot] ?? 0) + 1;
  return counts;
}

/**
 * A stream's numbers kept as they are drawn, so the same numbers can be read again: `tape(at)` reads
 * from the `at`-th on (drawing more from the stream when it runs past), and says where it is.
 */
export function rngTape(source: Rng): (at: number) => Rng & { position: () => number } {
  const drawn: number[] = [];
  return (at) => {
    let i = at;
    const read = () => {
      while (i >= drawn.length) drawn.push(source());
      return drawn[i++];
    };
    return Object.assign(read, { position: () => i });
  };
}

/** A copy of what stands so far, for a try that may not be kept. */
export function copyState(from: LayoutState): LayoutState {
  return { placed: [...from.placed], occupied: [...from.occupied], passages: [...from.passages] };
}

/** What the design rules ask of a spot in a room with `from` standing in it. */
export function rulesFrom(from: LayoutState, room: PlanRoom, options: LayoutOptions, doorBands: Quad[]): RuleContext {
  return { doorBands, entranceBands: options.entranceSight?.[room.id] ?? [], placed: from.placed, passages: from.passages };
}
