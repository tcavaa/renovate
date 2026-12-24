import { blockingItems, floorFootprint, type Footprint } from './manipulate';
import { floorTaken } from './shower';
import { doorFloor } from './pieceGeometry';
import { isPassage, openFloor, polygonBounds, roomEdges } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';

/**
 * Passages a person would not get through.
 *
 * Only the cases that bite on delivery day: a big piece (a bed, a sofa, a wardrobe) that
 * leaves less than a shoulder between its long side and a wall, two big pieces with a
 * sliver between them, or anything standing in a doorway. Small things — chairs at a table,
 * a nightstand, a plant — are never in the way, and pieces that touch or all but touch
 * (`NO_PASSAGE_M`) are not a passage at all. Rugs, lamps and anything floating do not count.
 */
export const MIN_WALL_PASSAGE_M = 0.6;
export const MIN_ITEM_PASSAGE_M = 0.35;
export const DOOR_CLEARANCE_M = 0.3;
/**
 * Under this, a gap is no passage at all: nobody tries to walk through it. A piece stood a few
 * centimetres off its wall — in front of a wall panel or slats, or the depth of its own
 * skirting — was flagged as leaving 6 cm to walk past.
 */
const NO_PASSAGE_M = 0.15;
/** A piece counts as big when it is at least this large and this long. */
const LARGE_AREA_M2 = 0.8;
const LARGE_SIDE_M = 1.2;

export interface TightSpot {
  itemId: string;
  /** The narrowest passage found for this item, metres. */
  gapM: number;
  /** `wall`, `door`, or the id of the other item. */
  against: string;
}

/**
 * The tight spots of a room — given the plan's `rooms`, of the whole floor it opens onto across
 * room separators (`openFloor`): a separator is no wall to be squeezed against, and a sofa over
 * the line, or facing a wardrobe across it, is judged with everything on that floor.
 */
export function tightSpots(room: PlanRoom, items: PlacedItem[], rooms?: readonly PlanRoom[]): TightSpot[] {
  const floor = rooms ? openFloor(room, rooms) : [room];
  const floorItems = blockingItems(items, floor.map((r) => r.id), '');
  // A shower is the floor it takes — its tray and glass (`floorTaken`), not the column at its back.
  const boxes = floorItems.map((item) => ({ item, box: floorFootprint(item), large: isLarge(item) }));
  const roomBounds = floor.map((r) => polygonBounds(r.polygon));
  const bounds = {
    minX: Math.min(...roomBounds.map((b) => b.minX)),
    maxX: Math.max(...roomBounds.map((b) => b.maxX)),
    minZ: Math.min(...roomBounds.map((b) => b.minZ)),
    maxZ: Math.max(...roomBounds.map((b) => b.maxZ)),
  };
  const worst = new Map<string, TightSpot>();
  const note = (itemId: string, gapM: number, against: string) => {
    const current = worst.get(itemId);
    if (!current || gapM < current.gapM) worst.set(itemId, { itemId, gapM, against });
  };

  // Doorways: a person just inside the door needs the floor there.
  const doorPoints = floor.flatMap((r) => {
    const edges = roomEdges(r.polygon);
    return r.openings
      .filter(isPassage)
      .map((o) => {
        const edge = edges.find((e) => e.index === o.wallIndex);
        if (!edge) return null;
        // A point 45 cm in front of the opening's middle (`doorFloor`), with `DOOR_CLEARANCE_M` round it.
        return doorFloor(edge, o.t, o.widthM, 0, 0).ahead(0.45);
      })
      .filter((p): p is { x: number; z: number } => p != null);
  });
  for (const { item, box } of boxes) {
    for (const p of doorPoints) {
      const dx = Math.max(box.minX - p.x, 0, p.x - box.maxX);
      const dz = Math.max(box.minZ - p.z, 0, p.z - box.maxZ);
      const distance = Math.hypot(dx, dz);
      if (distance < DOOR_CLEARANCE_M) note(item.id, distance, 'door');
    }
  }

  // Big pieces: the passage along their long side.
  for (const { item, box, large } of boxes) {
    if (!large) continue;
    for (const gap of longSideGaps(box, bounds)) if (isTightPassage(gap)) note(item.id, gap, 'wall');
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (!boxes[i].large || !boxes[j].large) continue;
      const gap = gapBetween(boxes[i].box, boxes[j].box);
      if (gap != null && gap >= NO_PASSAGE_M && gap < MIN_ITEM_PASSAGE_M) {
        note(boxes[i].item.id, gap, boxes[j].item.id);
        note(boxes[j].item.id, gap, boxes[i].item.id);
      }
    }
  }
  return [...worst.values()].map((t) => ({ ...t, gapM: Math.round(t.gapM * 100) / 100 }));
}

function isLarge(item: PlacedItem): boolean {
  return isLargeSize(floorTaken(item).size);
}

/** A piece big enough for the passage past it to matter (a bed, a sofa, a wardrobe). */
export function isLargeSize({ width, depth }: { width: number; depth: number }): boolean {
  return width * depth >= LARGE_AREA_M2 && Math.max(width, depth) >= LARGE_SIDE_M;
}

/** The two gaps between a box's long sides and the bounds round it. */
export function longSideGaps(box: Footprint, bounds: Footprint): [number, number] {
  const alongX = box.maxX - box.minX >= box.maxZ - box.minZ;
  return alongX ? [box.minZ - bounds.minZ, bounds.maxZ - box.maxZ] : [box.minX - bounds.minX, bounds.maxX - box.maxX];
}

/** A gap to a wall a person would have to squeeze through: some, but less than a shoulder. */
export function isTightPassage(gap: number): boolean {
  return gap >= NO_PASSAGE_M && gap < MIN_WALL_PASSAGE_M;
}

/** The passage between two boxes that face each other — null when they overlap or are diagonal to each other. */
export function gapBetween(a: Footprint, b: Footprint): number | null {
  const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (overlapX > 0 && overlapZ > 0) return null; // overlapping, not a passage
  if (overlapX > 0) return Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ);
  if (overlapZ > 0) return Math.max(a.minX - b.maxX, b.minX - a.maxX);
  return null;
}

/** Every tight spot in the flat, keyed by item — a floor joined across room separators judged once, as one. */
export function tightSpotsByItem(rooms: PlanRoom[], items: PlacedItem[]): Map<string, TightSpot> {
  const map = new Map<string, TightSpot>();
  const judged = new Set<string>();
  for (const room of rooms) {
    if (judged.has(room.id)) continue;
    for (const r of openFloor(room, rooms)) judged.add(r.id);
    for (const spot of tightSpots(room, items, rooms)) map.set(spot.itemId, spot);
  }
  return map;
}
