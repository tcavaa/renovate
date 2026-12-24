/**
 * The dining chairs round the table as matched: which of its seats is each chair's, and which it may
 * take instead.
 */

import { seatSlots } from '@/lib/design/layout/autoLayout';
import { axes } from '@/lib/design/layout/pieceGeometry';
import type { PlacedItem, Vec2 } from '@/lib/design/types';

/**
 * Where a seat is round its table: the side it is on — read off the way it faces, a quarter turn a
 * side — and how far along that side, from −1 at one end of the table to 1 at the other.
 */
function seatPlace(seat: Pick<PlacedItem, 'position' | 'rotation'>, table: Pick<PlacedItem, 'position' | 'rotation' | 'size'>): { side: number; along: number } {
  const { right } = axes(table.rotation);
  const turn = seat.rotation - table.rotation;
  const side = ((Math.round(Math.atan2(Math.sin(turn), Math.cos(turn)) / (Math.PI / 2)) % 4) + 4) % 4;
  const across = (seat.position.x - table.position.x) * right.x + (seat.position.z - table.position.z) * right.z;
  return { side, along: across / (table.size.width / 2) };
}

/** A matched table's seats (`seatSlots` with its real size), which is which chair's own, and which are taken. */
export interface Seating {
  seats: Array<{ position: Vec2; rotation: number }>;
  /** A chair's id → its own seat's index; a chair the table has no seat for on its side has none. */
  own: Map<string, number>;
  taken: Set<number>;
}

/**
 * Which seat of the table as matched answers to the seat the engine gave each chair of its room
 * round the table as laid (`slots`): on the same side of the table, the nearest along it that is
 * no earlier chair's (of two as near, the one nearer the middle).
 */
function seatingAt(table: PlacedItem, chairDepth: number, items: PlacedItem[], slots: ReadonlyMap<string, PlacedItem>): Seating {
  const laid = slots.get(table.id) ?? table;
  const seats = seatSlots(table, chairDepth);
  const places = seats.map((seat) => seatPlace(seat, table));
  const own = new Map<string, number>();
  const held = new Set<number>();
  for (const chair of items) {
    if (chair.roomId !== table.roomId || chair.slot !== 'dining_chair' || (chair.pinned && chair.product)) continue;
    const given = seatPlace(chair, laid);
    let best = -1;
    let bestOff = Infinity;
    for (const [index, place] of places.entries()) {
      if (held.has(index) || place.side !== given.side) continue;
      const off = Math.abs(place.along - given.along);
      if (off < bestOff - 1e-6 || (off < bestOff + 1e-6 && Math.abs(place.along) < Math.abs(places[best].along))) {
        best = index;
        bestOff = off;
      }
    }
    if (best < 0) continue;
    own.set(chair.id, best);
    held.add(best);
  }
  return { seats, own, taken: new Set() };
}

/**
 * The seats a dining chair may take round the table as matched, in the order it tries them: its
 * own — the one that answers to the seat the engine gave it (`seatingAt`) — then the seats that
 * are no chair's, in the table's order. The engine seats no chair where a wall or a piece is
 * behind the seat, and the n-th chair used to take the n-th seat whatever the engine had skipped:
 * a table against a wall sent every other chair to the wall's side, where it did not fit, and the
 * room lost it. A chair whose own seat is not there (a real table with no seat at its ends, or
 * fewer along a side) or does not fit sits at a seat that is free where it fits. No seat to try:
 * the table seats fewer. Null when there is no matched table to sit at (the slot stays as laid out).
 */
export function seatsAtTable(
  item: PlacedItem,
  items: PlacedItem[],
  settled: PlacedItem[],
  slots: ReadonlyMap<string, PlacedItem>,
  seatings: Map<string, Seating>
): { seats: Array<{ index: number; position: Vec2; rotation: number }>; taken: Set<number> } | null {
  if (item.slot !== 'dining_chair') return null;
  const table = [...settled].reverse().find((p) => p.roomId === item.roomId && p.slot === 'dining_table' && p.product);
  if (!table) return null;
  const seating = seatings.get(table.id) ?? seatingAt(table, item.size.depth, items, slots);
  seatings.set(table.id, seating);
  const own = seating.own.get(item.id);
  const someones = new Set(seating.own.values());
  const order = [...(own != null ? [own] : []), ...seating.seats.map((_, index) => index).filter((index) => !someones.has(index))];
  return { seats: order.filter((index) => !seating.taken.has(index)).map((index) => ({ index, ...seating.seats[index] })), taken: seating.taken };
}
