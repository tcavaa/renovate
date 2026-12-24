/**
 * Whether a product fits its slot, and where (`placeFitting`): the room's outline, the doors, the windows,
 * the other pieces and the floor kept clear; the passes that ask for less in turn (`fitPasses`); and the
 * slot with the product that fitted it (`placedWith`).
 */

import { doorStillWorks, frontFloor } from '@/lib/design/layout/composition';
import { blockingItems, blocksWindow, clampInsideRoom, clearsUnder, footprintInRoom, footprintOf, footprintsOverlap, inDoorway, PIECE_TOUCH_M, type KeepClear } from '@/lib/design/layout/manipulate';
import { followsWhenMatched, isTuckingChair, seatedTogether, tucksUnder } from '@/lib/design/layout/relations';
import { isStudio, partAt, partOfId, partRoom, studioParts } from '@/lib/design/plan/studio';
import { getArchetype } from '@/lib/design/products/catalog';
import { SIZED_BY_LAYOUT } from '@/lib/design/products/kinds';
import { BASIN_TOP_M, BASIN_TOP_TOLERANCE_M, DOOR_FLOOR_LAST_RESORT, FRONT_FLOOR_M } from '@/lib/design/rules/rules';
import { boxPose, builtFloor, isKitchenFurniture, keptRound, standsBefore, workingFloor } from './floors';
import { hangFitting, hangsOnWall } from './hangFitting';
import { quantityFor, sizeFromProduct, toSceneProduct } from './sceneProduct';
import { hungClearOfHung, hungPosition, settledElevation, settledPosition } from './settle';
import type { CatalogProduct } from './types';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';

/** What a product is asked besides fitting, on the first passes: `front`, the share of the floor before a piece kept free (`FRONT_SHARES`); `offScreens`, off the TV hung beside it. */
interface FitWishes {
  front?: number;
  offScreens?: boolean;
}

/** How much of the floor before a basin, a fridge or a wardrobe (`FRONT_FLOOR_M`) a product is asked to keep, in turn, before the passes that ask none: where nothing keeps it all, what keeps most of it. */
const FRONT_SHARES = [1, 0.75, 0.5];

/**
 * The tests a slot's products are put through, in turn (`placeFitting`): each piece as built
 * (`builtFloor`) with what the layout kept clear and what it keeps round a piece (`keptRound`), first
 * off the TV hung beside it too, then
 * as built alone; then the matcher's two passes as they were — each piece its own box, with what
 * the layout kept clear, then alone — so a slot none of whose products keeps clear of a shower's
 * tray or a WC's box is fitted as it was before, keeping a door's way where it did.
 */
export function fitPasses(keepClear: readonly KeepClear[], front = false): Array<{ keepClear: readonly KeepClear[] | null; asBuilt: boolean } & FitWishes> {
  return [
    ...(front ? FRONT_SHARES.map((share) => ({ keepClear, asBuilt: true, offScreens: true, front: share })) : []),
    { keepClear, asBuilt: true, offScreens: true },
    { keepClear, asBuilt: true },
    { keepClear: null, asBuilt: true },
    { keepClear, asBuilt: false },
    { keepClear: null, asBuilt: false },
  ];
}

/** Slots the layout engine sizes itself, or that float above the floor — size is not a fit question there. */
export function fitMatters(item: PlacedItem): boolean {
  if (SIZED_BY_LAYOUT.has(item.slot)) return false;
  if (getArchetype(item.kind)?.ghost) return false;
  return item.elevationM < 0.05;
}

/**
 * What is in no piece's way and no piece in its (`fitMatters`), but has a size of its own that must
 * be in the room all the same: the door mat on the floor, a lamp hanging from the ceiling. (A rug
 * and a curtain are sized to the room by the layout.)
 */
function liesWithinRoom(item: PlacedItem): boolean {
  return item.slot === 'door_mat' || getArchetype(item.kind)?.placement.type === 'ceiling';
}

/**
 * The preferred product when it fits at the slot (nudged inside the room if it only just
 * pokes out), otherwise the best-scoring candidate that does; null when none does.
 *
 * Given `keepClear` — the floor the layout was told to keep clear in this room (the strip before a
 * radiator, a column, a partition's floor) — a product fits only where it also keeps clear what
 * the layout engine kept clear for the slot: that floor, a door's way (`inDoorway`), for what is
 * not the kitchen's own furniture the working floor in front of a kitchen run, and what the layout
 * keeps clear round a piece, measured as built (`keptRound`: a WC's 40 cm either side of its
 * centre, an island's 1.2 m all round) — a product neither stands in another's nor has another in
 * its own, and its own is inside the room. With null, the room, the windows and the other pieces alone.
 *
 * `within`: the floor the product stands on — a studio's half (`studioHalf`) — when it is not the
 * whole room: its outline in place of the room's; the room's doors, windows and walls as they are.
 *
 * `asBuilt`: every piece is the floor it takes once generation has built round it (`builtFloor`) —
 * a shower its tray and glass, a WC on a wall the box of its cistern behind it — both what is in the
 * product's way and the product tested; false, each its own box and nothing kept round a piece —
 * the matcher's test as it was, its last resort (a WC that fits only into a shower's tray stands
 * there rather than not at all) and a calculator pick's test (`fitPick`).
 */
export function placeFitting(
  item: PlacedItem,
  preferred: CatalogProduct,
  ranked: CatalogProduct[],
  room: PlanRoom,
  others: PlacedItem[],
  slots: ReadonlyMap<string, PlacedItem>,
  settled: PlacedItem[] = [],
  keepClear: readonly KeepClear[] | null = null,
  asBuilt = true,
  within: PlanRoom = room,
  { front = 0, offScreens = false }: FitWishes = {}
): { product: CatalogProduct; position: Vec2 } | null {
  if (!fitMatters(item)) {
    if (hangsOnWall(item)) return hangFitting(item, [preferred, ...ranked.filter((other) => other.id !== preferred.id)], room, others, settled);
    if (!liesWithinRoom(item)) return { product: preferred, position: item.position };
    // A door mat lies inside its room — its edge by the door, eased in like any piece — and a
    // hanging lamp hangs within it, where it was hung: the first product that does takes the slot.
    // With none that does, the one drawn, as before.
    for (const product of [preferred, ...ranked.filter((other) => other.id !== preferred.id)]) {
      const size = sizeFromProduct(product, item);
      const position = item.elevationM < 0.05 ? clampInsideRoom(room, settledPosition(item, size, room, settled), size, item.rotation) : item.position;
      if (footprintInRoom(footprintOf(position, size, item.rotation), room.polygon)) return { product, position };
    }
    return { product: preferred, position: item.position };
  }
  const clear = keepClear && [...keepClear, ...(isKitchenFurniture(item) ? [] : others.filter((other) => other.roomId === room.id && other.slot === 'kitchen_run').map(workingFloor))];
  // Pieces still to be matched that are placed off this one (the nightstands off the bed) move to
  // it once it is matched: they do not stand in its way.
  // The chairs round a table are seated again round the table as matched (`seatsAtTable`): the
  // ones still to come are in neither the table's way nor one another's.
  const followers = (other: PlacedItem) => !settled.includes(other) && (seatedTogether(item, other) || followsWhenMatched(other, item.slot));
  // A basin the engine laid on the floor and this matcher lifted to washing height (`settledElevation`)
  // still takes its floor — its vanity is built under it (`fitBathrooms`): a shower cabin matched
  // after it stood under it, and the vanity could not be built.
  const lifted = others.filter((other) => other.roomId === room.id && other.id !== item.id && other.elevationM >= 0.05 && (slots.get(other.id)?.elevationM ?? 1) < 0.05 && !getArchetype(other.kind)?.ghost);
  const blockers = [...blockingItems(others, room.id, item.id), ...lifted].filter((other) => !followers(other)).map((other) => ({
    other,
    box: asBuilt ? builtFloor(other, room) : footprintOf(other.position, other.size, other.rotation),
    round: clear && asBuilt ? keptRound(other) : null,
    chair: tuckedChair(item, other, slots),
  }));
  // A WC or a bed the layout laid on a door's clear floor — its room had no other floor for it
  // (`DOOR_FLOOR_LAST_RESORT`) — is held to what the door needs instead, by every test: its swing,
  // the way in and the way on (`doorStillWorks`).
  const atDoor = DOOR_FLOOR_LAST_RESORT.has(item.slot) && inDoorway({ ...boxPose(builtFloor(item, room)), elevationM: item.elevationM }, room);
  const screens = settled.filter((other) => other.roomId === room.id && other.slot === 'tv' && other.elevationM >= 0.05);
  const fits = (position: Vec2, size: PlacedItem['size']): boolean => {
    const footprint = footprintOf(position, size, item.rotation);
    if (!footprintInRoom(footprint, within.polygon)) return false;
    // A product taller than the slot's piece stands across no window (a wardrobe for a dresser).
    if (blocksWindow({ ...item, position, size }, room)) return false;
    const floor = asBuilt ? builtFloor({ ...item, position, size }, room) : footprint;
    for (const { other, box, chair } of blockers) {
      // Pieces may touch; a chair the engine tucked under its table may stand under it by up
      // to half its depth besides — its seat under the top, its back clear of it.
      const depth = chair === item ? size.depth : chair === other ? other.size.depth : 0;
      if (footprintsOverlap(floor, box, Math.max(PIECE_TOUCH_M, depth / 2))) return false;
    }
    const own = floor.minX === footprint.minX && floor.maxX === footprint.maxX && floor.minZ === footprint.minZ && floor.maxZ === footprint.maxZ;
    if (atDoor && !doorStillWorks({ ...item, position, size }, room, blockers.map(({ other }) => other), builtFloor({ ...item, position, size }, room))) return false;
    if (clear && ((!atDoor && inDoorway({ ...(own ? { position, rotation: item.rotation, size } : boxPose(floor)), elevationM: item.elevationM }, room)) || clear.some((box) => !clearsUnder(box, size.height) && footprintsOverlap(floor, box)))) return false;
    if (clear && asBuilt) {
      const round = keptRound({ ...item, position, size });
      if (round && (!footprintInRoom(round, within.polygon) || blockers.some(({ box }) => footprintsOverlap(round, box, 0)))) return false;
      if (blockers.some(({ round }) => round && footprintsOverlap(floor, round, 0))) return false;
      // Nor, on the first pass, up into the TV on the wall beside it: a lamp's real shade reached in front of the screen.
      if (offScreens && screens.some((tv) => size.height > tv.elevationM + 0.02 && footprintsOverlap(footprint, footprintOf(tv.position, tv.size, tv.rotation), 0))) return false;
    }
    if (front) {
      const ahead = frontFloor({ ...item, position, size }, front);
      if (ahead && (!footprintInRoom(ahead, within.polygon) || blockers.some(({ other, box }) => standsBefore(other) && footprintsOverlap(ahead, box)))) return false;
      if (standsBefore(item) && blockers.some(({ other }) => { const theirs = frontFloor(other, front); return !!theirs && footprintsOverlap(floor, theirs); })) return false;
    }
    return true;
  };
  const tryProduct = (product: CatalogProduct): Vec2 | null => {
    const size = sizeFromProduct(product, item);
    // Not for a basin at the wrong height (`basin_height`): the floor before it is not worth that.
    if (front && item.slot === 'sink' && Math.abs(settledElevation(item, size, product, settled) + size.height - BASIN_TOP_M) > BASIN_TOP_TOLERANCE_M) return null;
    // Nor for a WC wider than its slot, which was laid out of the door's sight as wide as it is.
    if (front && item.slot === 'toilet' && size.width > item.size.width + 0.005) return null;
    // Where the real product belongs (its back on the wall the slot's back was on, a nightstand
    // beside the real bed), then where the slot was — each kept inside the room.
    for (const spot of [settledPosition(item, size, room, settled), item.position]) {
      const position = clampInsideRoom(within, spot, size, item.rotation);
      if (fits(position, size)) return position;
    }
    return null;
  };
  const first = tryProduct(preferred);
  if (first) return { product: preferred, position: first };
  for (const product of ranked) {
    if (product.id === preferred.id) continue;
    const position = tryProduct(product);
    if (position) return { product, position };
  }
  return null;
}

/**
 * Its slot with the product that fits it, where it fits (`placeFitting`): a product with real
 * dimensions overrides the archetype's defaults, so the room reflects the thing you would actually
 * receive; stood or hung at the height it takes (`settledElevation`, clear of what hangs under it).
 */
export function placedWith(piece: PlacedItem, placed: { product: CatalogProduct; position: Vec2 }, settled: PlacedItem[], room: PlanRoom | undefined): PlacedItem {
  const size = sizeFromProduct(placed.product, piece);
  // What hangs is hung from where it was found to fit: its slot's place, or along the wall from it (`hangFitting`).
  const at = hangsOnWall(piece) ? { ...piece, position: placed.position } : piece;
  const elevationM = hungClearOfHung(at, size, settledElevation(at, size, placed.product, settled), settled, room);
  return {
    ...piece,
    position: hungPosition(at, size, elevationM, settled) ?? placed.position,
    product: toSceneProduct(placed.product, quantityFor(piece)),
    size,
    elevationM,
    origin: 'style' as const,
    // A run with no kitchen maker's material in the catalogue is still made to measure — the joiner's estimate.
    ...(piece.slot === 'kitchen_run' ? { custom: true, size: piece.size } : {}),
  };
}

/** Whether the floor before a piece is a test of its slot: it has one, or another in its room does. */
export function frontMatters(item: PlacedItem, others: readonly PlacedItem[]): boolean {
  return fitMatters(item) && (!!FRONT_FLOOR_M[item.slot] || (standsBefore(item) && others.some((o) => o.roomId === item.roomId && !!FRONT_FLOOR_M[o.slot])));
}

/** What no room needs: given only where it keeps the doors and the kept-clear floor clear. */
export const SPARED: ReadonlySet<string> = new Set(['floor_lamp', 'plant']);

/**
 * The half of a studio a piece stands in as the layout laid it (`partRoom`): the half whose program
 * laid it (its id, `partOfId`), else the half it stands in. Null for any other room.
 */
export function studioHalf(room: PlanRoom, item: PlacedItem): PlanRoom | null {
  const parts = isStudio(room) ? studioParts(room) : null;
  return parts ? partRoom(room, parts[partOfId(room.id, item.id) ?? partAt(room, item.position)]) : null;
}

/**
 * The chair of a chair and the top the layout engine tucked it under (`tucksUnder`) — their
 * slots, as laid out, overlapping: `placeSeatAroundTable` pushes a seat in when the room is
 * tight, and a desk chair stands with its seat under the desk (`gapM` below zero) — or null for
 * any other pair, a chair the engine left clear of its top included.
 *
 * Only the engine's tucks, and only up to half the chair, where the studio lets a person put
 * any chair under any table: here a product of another size takes the engine's slot, and with
 * the pair free, table products bigger than their slots came to stand over the chairs round
 * them — some all but wholly — in rooms where the engine had tucked no chair at all.
 */
function tuckedChair(a: PlacedItem, b: PlacedItem, slots: ReadonlyMap<string, PlacedItem>): PlacedItem | null {
  if (!tucksUnder(a, b)) return null;
  const chair = isTuckingChair(a.kind) ? a : b;
  // A chair seated round the table as matched (`seatsAtTable`) is tucked in by its seat ring.
  const seated = slots.get(chair.id);
  if (seated && (seated.position.x !== chair.position.x || seated.position.z !== chair.position.z)) return chair;
  const p = slots.get(a.id);
  const q = slots.get(b.id);
  if (!p || !q || !footprintsOverlap(footprintOf(p.position, p.size, p.rotation), footprintOf(q.position, q.size, q.rotation), 0)) return null;
  return chair;
}
