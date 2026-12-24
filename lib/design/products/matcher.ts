/**
 * Picks a real product for every furniture slot the layout engine produced.
 *
 * This runs on the **client**, against the full design catalogue fetched once from
 * `/api/design/catalog`. That is a deliberate choice: the catalogue is a few dozen kilobytes,
 * and holding it locally makes changing style, budget or a single product instantaneous
 * instead of a round trip each time.
 *
 * Selection is a transparent score, not a black box — the user can see why a piece was chosen
 * and swap it, and the same inputs always give the same room.
 */

import { cheapest, furnitureCost, replayed, shareOf, withoutDecor, type Frugality } from '@/lib/design/budget/budget';
import { asPlacedKitchen } from '@/lib/design/layout/kitchen';
import { seededRng, weightedOrder, weightedPick, type Rng } from '@/lib/design/layout/random';
import { isStudio, partAt, partName, partOfId } from '@/lib/design/plan/studio';
import { FRONT_FLOOR_M } from '@/lib/design/rules/rules';
import { styleAffinity } from '@/lib/design/styles';
import { hangPendants, isLampClone, pendantRehung } from '@/lib/design/technical/ceilingLights';
import { getArchetype } from './catalog';
import { kindPool, slotSteps, type KindPool } from './matching/candidates';
import { fitPasses, frontMatters, placedWith, placeFitting, SPARED, studioHalf } from './matching/fit';
import { fillKitchenSlot } from './matching/kitchenSlots';
import { completePairs, pairsAlike } from './matching/pairs';
import { quantityFor, sizeFromProduct, toSceneProduct } from './matching/sceneProduct';
import { generationWeight, inferLevel, scoreProduct } from './matching/scoring';
import { seatsAtTable, type Seating } from './matching/seats';
import { compactTable, slotPool, tvsForDistance } from './matching/slotPool';
import type { CatalogProduct, MatchOptions } from './matching/types';
import type { PlacedItem } from '@/lib/design/types';

export type { BudgetLevel, CatalogProduct, MatchOptions } from './matching/types';
export { quantityFor, sizeFromProduct, toSceneProduct } from './matching/sceneProduct';
export { candidatesFor, kindPool, type KindPool } from './matching/candidates';
export { budgetLevel, generationWeight } from './matching/scoring';
export { isFullHeightMirror, slotPool, tvInches } from './matching/slotPool';
export { onStand, rehung, rehungClear, settledElevation, settledPosition } from './matching/settle';
export { builtFloor, isKitchenFurniture, workingFloor } from './matching/floors';
export { fitMatters, placeFitting } from './matching/fit';
export { PAIRED_SLOTS, pairsAlike } from './matching/pairs';
export { MATCHED_ABOVE_GAP_M } from '@/lib/design/rules/rules';

/** How many times the cap on prices is halved towards the budget: within a thirty-second of its range. */
const BUDGET_STEPS = 5;

/**
 * Fills every unpinned slot in `items` with a product.
 *
 * Pinned items — anything the user has chosen by hand — are left exactly as they are, so
 * re-running the matcher after a budget change never undoes someone's decision.
 *
 * With a budget (`budgetGel`) the flat is held to it as a whole. Matched as it would be without
 * one, it stays so when it costs no more. Over it, every slot is drawn from the cheaper part of its
 * products — the largest part the budget allows (`Frugality.share`), decor from less of it; when the
 * style's cheapest are still too dear, another style's product takes the slots where it saves the
 * most, as few as it takes; and, generating (`giveUpDecor`), decor is given up last
 * (`withoutDecor`). No budget reaches further: the flat is then as cheap as it can be. Every try
 * draws the same numbers (`replayed`).
 */
export function matchProducts(items: PlacedItem[], catalog: CatalogProduct[], options: MatchOptions): PlacedItem[] {
  const pools = new Map<string, KindPool>();
  const budget = options.budgetGel;
  if (!budget || budget <= 0) return matchOnce(items, catalog, options, null, pools);
  const level = options.level ?? inferLevel(items, catalog, options);
  const streams = replayed(options);
  const run = (frugal: Frugality | null) => matchOnce(items, catalog, { ...options, level, ...streams() }, frugal, pools);
  const within = (flat: PlacedItem[]) => furnitureCost(flat) <= budget;
  // The dearest flat within the budget between one that is (at 0) and one that is not (at 1).
  const closest = (least: PlacedItem[], at: (t: number) => Frugality) => {
    let best = least;
    let [low, high] = [0, 1];
    for (let step = 0; step < BUDGET_STEPS; step++) {
      const mid = (low + high) / 2;
      const flat = run(at(mid));
      if (within(flat)) {
        low = mid;
        if (furnitureCost(flat) >= furnitureCost(best)) best = flat;
      } else high = mid;
    }
    return best;
  };
  const asDrawn = run(null);
  if (within(asDrawn)) return asDrawn;
  const own = run({ share: 0, saving: null });
  if (within(own)) return closest(own, (share) => ({ share, saving: null }));
  const any = run({ share: 0, saving: 0 });
  if (within(any)) return closest(any, (t) => ({ share: 0, saving: t * MOST_SAVED_GEL }));
  const least = furnitureCost(any) < furnitureCost(own) ? any : own;
  const roomsById = new Map((options.rooms ?? []).map((r) => [r.id, r]));
  return options.giveUpDecor ? withoutDecor(least, budget, (id) => roomsById.get(id)?.type === 'balcony') : least;
}

/** The most another style's product is asked to save before it takes a slot, GEL (`Frugality.saving`). */
const MOST_SAVED_GEL = 4000;

/** What one step of `slotSteps` offers a slot: the piece as it would be, the product drawn for it and the order the others are tried in. */
interface SlotOffer {
  piece: PlacedItem;
  chosen: CatalogProduct;
  ranked: CatalogProduct[];
  roomKey: string;
  used: Set<number>;
}

/** Every slot filled once (`matchProducts`): as drawn, or — `frugal` — from the cheaper part of its products. */
function matchOnce(
  items: PlacedItem[],
  catalog: CatalogProduct[],
  options: MatchOptions,
  frugal: Frugality | null,
  pools: Map<string, KindPool>
): PlacedItem[] {
  const level = options.level ?? inferLevel(items, catalog, options);
  const poolOf = (kind: string): KindPool => {
    let pool = pools.get(kind);
    if (!pool) {
      pool = kindPool(kind, catalog, options.styleId);
      pools.set(kind, pool);
    }
    return pool;
  };
  const roomsById = new Map((options.rooms ?? []).map((r) => [r.id, r]));
  // Sizes settle as items are matched: earlier items count with the size they got, later
  // ones with the archetype's until their turn. A slot that got no product is not there: it is in
  // nothing's way, nothing is measured off it and nothing hangs clear of it.
  const settled: PlacedItem[] = [];
  // Where every piece stood as laid out, before a product took its slot: which chairs the
  // engine tucked under their table is read off these (`tuckedChair`), and which seat it gave
  // each chair (`seatingAt`).
  const slots = new Map(items.map((item) => [item.id, item]));
  // Each matched table's seats, which is which chair's and which are taken, by the table's id.
  const seatings = new Map<string, Seating>();

  // Same kind in the same room → the same product (six matching dining chairs). Same kind in
  // another room → the next-best product of the same style tier, so a flat with five
  // pendants does not hang the same lamp five times. Rooms are taken in order of appearance.
  const chosenByRoom = new Map<string, CatalogProduct>();
  const rotation = new Map<string, number>();
  // Generating: the products of each kind already placed, drawn less often in the next room.
  const usedByKind = new Map<string, Set<number>>();
  // The flat's draw, its last number kept: what a slot's way out is drawn from (below). Given a
  // stream per room (`roomRng`), each slot draws from its room's, and a way out from one of its own.
  let lastDraw = 0;
  const flatRng: Rng | undefined = options.rng && (() => (lastDraw = options.rng!()));
  // A studio's half draws from a stream of its own (`partName`), as it is laid out from one: the
  // half that laid the piece (its id, `partOfId`), else — a piece with no half in its id — the half it stands in.
  const rngOf = (slot: PlacedItem): Rng | undefined => {
    if (!options.roomRng) return flatRng;
    const room = roomsById.get(slot.roomId);
    return options.roomRng(slot.roomId, room && isStudio(room) ? partName({ index: partOfId(slot.roomId, slot.id) ?? partAt(room, slot.position) }) : undefined);
  };
  const wayOutOf = (slot: PlacedItem): Rng => (options.roomRng ? options.roomRng(slot.roomId, `way-out:${slot.id}`) : seededRng(lastDraw * 2 ** 32));
  // The rooms whose set of dining chairs has its first chair.
  const setStarted = new Set<string>();

  // What hangs from the ceiling is matched last, once what stands under it has its product: a
  // pendant is a large lamp or small ones by the table it hangs over as bought (`pendantSizing`) —
  // a living room's dining table is laid out after its pendant. The flat comes back in its order.
  const hangs = (item: PlacedItem) => getArchetype(item.kind)?.placement.type === 'ceiling';
  const sequence = [...items.filter((i) => !hangs(i)), ...items.filter(hangs)];
  const inSequence = sequence.map((slotItem, index) => {
    const rng = rngOf(slotItem);
    const finish = (matched: PlacedItem) => {
      if (matched.product) settled.push(matched);
      return matched;
    };
    if (slotItem.pinned && slotItem.product) return finish(slotItem);
    // A dining chair sits round the table as matched, not the archetype's: as many as the real
    // table seats, each at its place — six chairs used to stand round a 0.8 m round table. Its
    // own seat first, then the seats that are no chair's (`seatsAtTable`).
    const seating = seatsAtTable(slotItem, items, settled, slots, seatings);
    if (seating && seating.seats.length === 0) return finish({ ...slotItem, product: null });
    const seated = seating ? { ...slotItem, position: seating.seats[0].position, rotation: seating.seats[0].rotation } : slotItem;
    // A pendant over what it lights as bought (`pendantRehung`): the table as matched, never a
    // four-poster bed. The lamps hung beside it in its line are hung again with it, below.
    const hungIn = hangs(seated) && !isLampClone(seated.id) ? roomsById.get(seated.roomId) : undefined;
    const item = hungIn ? { ...seated, position: pendantRehung(hungIn, [...settled, ...sequence.slice(index + 1)], seated) } : seated;

    const room = roomsById.get(item.roomId);
    // The kitchen's run and the cabinets over it: made to measure, or a shop's unit (`fillKitchenSlot`).
    const kitchen = fillKitchenSlot(item, { products: poolOf(item.kind).first, catalog, styleId: options.styleId, level, room, settled, frugal, rng });
    if (kitchen) return finish(kitchen);

    const others = [...settled, ...sequence.slice(index + 1)];
    // The slot's own products first, as drawn; then, where none of them fits it, what else may
    // take it (`slotSteps`: a smaller piece of the style, the nearest other style's) — the first
    // that fits. A product of another kind makes the piece that kind: a three-seat in a corner
    // sofa's slot is a three-seat, in the sofa's slot.
    // A way out is drawn with a draw of its own (`wayOutOf`: its own stream, or one begun from the
    // flat's last number): the pieces matched after it get the products they would have had.
    let wayOut: Rng | undefined;
    const steps = slotSteps(item.kind, poolOf);
    // What each step offers the slot — drawn once, when it is first come to.
    const offers = new Map<number, SlotOffer | null>();
    const offerAt = (step: number): SlotOffer | null => {
      const drawn = offers.get(step);
      if (drawn !== undefined) return drawn;
      const { kind, pool } = steps[step];
      const piece = kind === item.kind ? item : { ...item, kind };
      const candidates = [...pool];
      // What the slot can hold as laid out: a basin that stands on the floor (pedestal or vanity —
      // a countertop basin needs a counter the flat has not got), a mirror over a basin that hangs
      // flat and no taller than 1.2 m. The swap list still offers the rest.
      const fitting = candidates.length > 0 ? slotPool(piece, candidates, room, settled, options.styleId, level, others) : [];
      // No TV is better than one across the window beside its unit.
      // Nor a table for six in a compact table's slot (`compactTable`): the next style's small table
      // rather than the style's own large one.
      if (candidates.length === 0 || ((piece.slot === 'tv' || piece.slot === 'towel_rack' || piece.slot === 'kitchen_island' || compactTable(piece, room)) && fitting.length === 0)) {
        offers.set(step, null);
        return null;
      }
      if (fitting.length > 0 && fitting.length < candidates.length) {
        candidates.splice(0, candidates.length, ...fitting);
      }
      // A TV of the size the sofa's distance asks for (decision 1, `tvsForDistance`) first — weighted,
      // not filtered, so the others are still tried after it where it does not fit, and the draw
      // takes as many numbers as it always did.
      const sized = piece.slot === 'tv' ? new Set(tvsForDistance(candidates, piece, settled).map((p) => p.id)) : null;
      const offSize = (product: CatalogProduct) => !!sized && !sized.has(product.id);
      const scored = candidates
        .map((product) => ({ product, score: scoreProduct(product, options.styleId, level, piece) - (offSize(product) ? 1000 : 0) }))
        .sort((a, b) => b.score - a.score);

      const roomKey = `${piece.kind}|${piece.roomId}`;
      const used = usedByKind.get(piece.kind) ?? new Set<number>();
      const weigh = (product: CatalogProduct) => generationWeight(product, options.styleId, level, piece, used.has(product.id)) * (offSize(product) ? 1e-6 : 1);
      let chosen: CatalogProduct | undefined;
      let ranked: CatalogProduct[];
      if (step === 0) {
        chosen = chosenByRoom.get(roomKey);
        // A studio's two pendants are one kind in one room, but the kitchen half's small lamps over a
        // long table are not the living half's one large lamp: the room's lamp only where it is offered.
        if (chosen && getArchetype(piece.kind)?.placement.type === 'ceiling' && !candidates.includes(chosen)) chosen = undefined;
        if (!chosen && options.picks?.[roomKey] != null) {
          const picked = candidates.find((p) => p.id === options.picks![roomKey]);
          if (picked) {
            chosen = picked;
            chosenByRoom.set(roomKey, chosen);
          }
        }
        if (!chosen && rng) {
          chosen = weightedPick(candidates, weigh, rng) ?? scored[0].product;
          chosenByRoom.set(roomKey, chosen);
        }
        if (!chosen) {
          const topAffinity = styleAffinity(options.styleId, scored[0].product.styleTags, scored[0].product.tags);
          const tier = scored.filter(
            (s) => styleAffinity(options.styleId, s.product.styleTags, s.product.tags) === topAffinity && offSize(s.product) === offSize(scored[0].product)
          );
          const turn = rotation.get(piece.kind) ?? 0;
          chosen = tier[turn % tier.length].product;
          rotation.set(piece.kind, turn + 1);
          chosenByRoom.set(roomKey, chosen);
        }
        // The next to try when the chosen does not fit: the best first, or — generating — another draw.
        // The chairs round a table are one set: once the room has one, a seat its chair does not fit is
        // left empty rather than given another chair — a step stool stood among six dining chairs.
        const inSet = piece.slot === 'dining_chair' && setStarted.has(roomKey);
        ranked = inSet ? [] : rng ? weightedOrder(candidates, weigh, rng) : scored.map((s) => s.product);
      } else {
        // A way out is drawn like the slot's own: the best first, or — generating — a draw.
        if (rng) wayOut ??= wayOutOf(item);
        ranked = wayOut ? weightedOrder(candidates, weigh, wayOut) : scored.map((s) => s.product);
        chosen = ranked[0];
      }
      // Over the budget: the cheaper part of the style's own products first, as drawn, then the rest by
      // price — a set of chairs keeps to its chair — and, before them, another style's that saves enough.
      if (frugal && !(piece.slot === 'dining_chair' && setStarted.has(roomKey))) {
        const { saving } = frugal;
        const ofStyle = (p: CatalogProduct) => styleAffinity(options.styleId, p.styleTags, p.tags) === 2;
        const right = saving == null ? candidates.filter((p) => !offSize(p)) : [];
        const sizes = right.length > 0 ? right : candidates;
        const own = sizes.some(ofStyle) ? sizes.filter(ofStyle) : sizes;
        const inReach = new Set(cheapest(own, shareOf(piece.kind, frugal.share)));
        const least = Math.min(...own.map((p) => p.pricePerUnit));
        const otherStyles = saving != null && step === 0 ? poolOf(piece.kind).others.flat() : [];
        const elsewhere = new Set(otherStyles.length > 0 ? slotPool(piece, otherStyles, room, settled, options.styleId, level, others).filter((p) => p.pricePerUnit < least && p.pricePerUnit <= least - saving!) : []);
        const byPrice = (list: CatalogProduct[]) => [...list].sort((a, b) => (saving == null ? Number(offSize(a)) - Number(offSize(b)) : 0) || a.pricePerUnit - b.pricePerUnit);
        const drawn = [chosen, ...ranked.filter((p) => p !== chosen)].filter((p) => !elsewhere.has(p));
        ranked = [...byPrice([...elsewhere]), ...drawn.filter((p) => inReach.has(p)), ...byPrice(drawn.filter((p) => !inReach.has(p)))];
        chosen = ranked[0];
      }
      const offer = { piece, chosen, ranked, roomKey, used };
      offers.set(step, offer);
      return offer;
    };

    // The product's real size has to fit where the slot is. A sofa wider than the wall it was
    // laid against, or a cabinet that would stand in the doorway, is not placed at that size:
    // the next-best product that fits takes the slot, and when nothing fits — of the slot's own
    // products, then of its ways out — the slot stays empty rather than poke through the wall.
    // Pass by pass (`fitPasses`): first only a product that also keeps clear what the layout
    // kept clear — a door's way, the floor before a radiator, a column, the working floor of a
    // kitchen run, what it keeps round a WC or an island — through every step, each piece as the
    // floor it takes once generation has built round it (`builtFloor`: a shower its tray, a WC its
    // cistern's box); when none does, by the room, the windows and the other pieces alone, as
    // built; and when none does either, the two as they were, each piece its own box, so the room
    // keeps the piece it would have had where it would have had it.
    const passes = fitPasses(room ? (options.keepClear?.[room.id] ?? []) : [], !!room && frontMatters(item, others));
    // A dining chair goes through all of that at each seat it may take in turn — its own, and only
    // when it does not fit there the ones that are no chair's; anything else, where it was laid.
    const spots = seating && room ? seating.seats : [null];
    // A studio's piece stands in the half that laid it (`partRoom`, as the layout lays it) — the
    // line between the halves is open floor, but what stands across it is in the other half's
    // furniture; only where nothing of it fits there at all, anywhere in the studio, as before.
    const halves = room ? [...(studioHalf(room, item) ? [studioHalf(room, item)!] : []), room] : [undefined];
    for (const within of halves) for (const spot of spots) {
      for (const pass of passes) for (let step = 0; step < steps.length; step++) {
        // The floor before a piece never changes what the piece is, nor — for the piece in another's
        // way — whose style it is.
        if (pass.front && (steps[step].kind !== item.kind || (step > 0 && !FRONT_FLOOR_M[item.slot]))) continue;
        const offer = offerAt(step);
        if (!offer) continue;
        const { chosen, ranked, roomKey, used } = offer;
        // The designer's pick gives way to what must be kept clear, not to a preference.
        if (pass.front && options.picks?.[roomKey] != null) continue;
        // A room does without a lamp or a plant sooner than have one stand in its door.
        if (!pass.keepClear && SPARED.has(item.slot)) continue;
        const piece = spot ? { ...offer.piece, position: spot.position, rotation: spot.rotation } : offer.piece;
        const placed = room ? placeFitting(piece, chosen, ranked, room, others, slots, settled, pass.keepClear, pass.asBuilt, within, { front: pass.front, offScreens: pass.offScreens }) : { product: chosen, position: piece.position };
        if (!placed) continue;
        if (spot) seating!.taken.add(spot.index);
        if (piece.slot === 'dining_chair') setStarted.add(roomKey);
        // The room's next piece of the kind tries the one that fitted: a set of chairs, two wardrobes alike.
        if (piece.slot === 'dining_chair' || step > 0) chosenByRoom.set(roomKey, placed.product);
        // What a balcony takes (its café table and chairs, its planters) is not counted against the
        // flat's rooms: their tables, chairs and plants are drawn as they would be with no balcony.
        if (room?.type !== 'balcony') {
          used.add(placed.product.id);
          usedByKind.set(piece.kind, used);
        }
        return finish(placedWith(piece, placed, settled, room));
      }
    }
    return finish({ ...item, product: null });
  });
  const matched = items.map((item) => inSequence[sequence.indexOf(item)]);
  const paired = pairsAlike(completePairs(matched, slots, poolOf, roomsById, options.keepClear), catalog, roomsById);
  // Each room's lamps hung over what they light as their product asks — one large, or two or three
  // small (`hangPendants`) — so the studio's re-dressing (a new style, a new budget) keeps the rule.
  return options.rooms ? hangPendants(paired, options.rooms) : paired;
}

/** Swaps one item's product, marking it pinned so re-matching leaves it alone. */
export function applySwap(
  items: PlacedItem[],
  itemId: string,
  product: CatalogProduct
): PlacedItem[] {
  return items.map((item) => {
    if (item.id !== itemId) return item;
    // A kitchen maker's material makes a kitchen piece made to measure; a shop's unit, a unit (`asPlacedKitchen`).
    return asPlacedKitchen(
      {
        ...item,
        product: toSceneProduct(product, quantityFor(item)),
        size: sizeFromProduct(product, item),
        pinned: true,
        origin: 'studio' as const,
      },
      product
    );
  });
}
