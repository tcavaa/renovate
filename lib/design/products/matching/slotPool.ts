/**
 * What a slot can hold as the engine laid it out (`slotPool`), applied before the draw: a basin by its
 * height, a bath by its style, a compact table, a TV by the unit and the sofa, a lamp by the ceiling and
 * what stands under it, a mirror by its wall.
 */

import { getArchetype } from '@/lib/design/products/catalog';
import { isBidet, isBuiltInBath, isRectangularBath, isShowerDoor } from '@/lib/design/products/productRoles';
import { BALCONY_CHAIR_MAX_M, COMPACT_TABLE_SIDES_M, COMPACT_TABLE_SLACK_M, MATCHED_ABOVE_GAP_M, TV_WIDTH_PER_INCH_M, tvInchesFor } from '@/lib/design/rules/rules';
import { pendantSizing } from '@/lib/design/technical/ceilingLights';
import { sizeFromProduct } from './sceneProduct';
import { backOnWall, lowestPendant, onStand, settledElevation, standingBelow, tvUnitUnder } from './settle';
import type { BudgetLevel, CatalogProduct } from './types';
import type { PlacedItem, PlanRoom, StyleId } from '@/lib/design/types';

/**
 * Products a slot can hold as the engine laid it out (`slotPool` is applied before the draw).
 * `around`: every piece of the flat as it stands, settled or still a slot — what a pendant lights is
 * read off it (a living room's dining table is laid out, and matched, after its pendant).
 */
export function slotPool(item: PlacedItem, candidates: CatalogProduct[], room: PlanRoom | undefined, settled: PlacedItem[] = [], styleId?: StyleId, level?: BudgetLevel, around: readonly PlacedItem[] = settled): CatalogProduct[] {
  const wetRoom = room?.type === 'bathroom' || room?.type === 'toilet';
  if (item.slot === 'sink') {
    // A bathroom's basin sits on a vanity made to measure in every style but Vintage (the rulebook,
    // BA-7: `lib/design/bathroom`), so it is a countertop or vessel basin; Vintage's — and any room
    // with no countertop basin to offer — stands on the floor (pedestal or a vanity product).
    const standing = candidates.filter((p) => (p.heightCm ?? 0) >= 60);
    if (wetRoom && styleId && styleId !== 'vintage') {
      const counter = candidates.filter((p) => (p.heightCm ?? 0) > 5 && (p.heightCm ?? 0) < 45 && (p.widthCm ?? 0) >= 30 && (p.widthCm ?? 0) / 100 <= item.size.width + 0.3);
      if (counter.length > 0) return counter;
    }
    return standing;
  }
  // A WC's slot takes a WC, not a bidet the library filed beside them — a small bathroom's shorter
  // WC (`WC_COMPACT_DEPTH_M`) drew the shortest of the two.
  if (item.slot === 'toilet') {
    const wcs = candidates.filter((p) => !isBidet(p));
    return wcs.length > 0 ? wcs : candidates;
  }
  // The bath by style (BA-16, BA-18): Modern a freestanding one; Vintage a rectangular one standing
  // in its tiled enclosure; Scandinavian and Industrial a built-in one, boxed and tiled.
  if (item.slot === 'bathtub' && styleId) {
    const builtIn = candidates.filter((p) => isBuiltInBath(p));
    const free = candidates.filter((p) => !isBuiltInBath(p));
    const wanted = styleId === 'modern' ? free : styleId === 'vintage' ? free.filter((p) => isRectangularBath(p)) : builtIn;
    if (wanted.length > 0) return wanted;
    return styleId === 'vintage' && free.length > 0 ? free : candidates;
  }
  // Showers are built — a column or panel in a glass enclosure the studio draws — never a shower-door product (BA-24).
  if (item.slot === 'shower') {
    // Nor a bath's mixer the library filed under showers.
    const columns = candidates.filter((p) => !isShowerDoor(p) && !/\bbath\b[^|]*\b(mixer|tap|spout)\b/i.test(`${p.nameEn ?? ''} ${p.nameKa}`));
    return columns.length > 0 ? columns : candidates;
  }
  // An island is a worktop to stand round: not one with its own hob, oven or sink beside a run that
  // has them (the rulebook, K-8 — a second hob and oven in the kitchen).
  if (item.slot === 'kitchen_island') {
    const runHere = settled.some((p) => p.roomId === item.roomId && p.slot === 'kitchen_run');
    if (runHere) return candidates.filter((p) => !/\b(hob|oven|cooker|range|sink|burner)\b/i.test(`${p.nameEn ?? ''} ${p.nameKa}`));
  }
  // A balcony's table is a compact one, and its chairs café chairs (Nini, decision 3.6): not a table
  // for six, a lounge chair, a bench or a bar stool. So is a kitchen's two-seat table (decision 3.5).
  if (compactTable(item, room)) {
    const most = Math.min(Math.max(item.size.width, item.size.depth), Math.max(...COMPACT_TABLE_SIDES_M)) + COMPACT_TABLE_SLACK_M;
    return candidates.filter((p) => Math.max(p.widthCm ?? 0, p.depthCm ?? 0) / 100 <= most + 1e-6);
  }
  if (room?.type === 'balcony' && item.slot === 'dining_chair') {
    const fits = candidates.filter((p) => (p.widthCm ?? 0) / 100 <= BALCONY_CHAIR_MAX_M.width && (p.depthCm ?? 0) / 100 <= BALCONY_CHAIR_MAX_M.depth && (p.heightCm ?? 0) / 100 <= BALCONY_CHAIR_MAX_M.height);
    return fits.length > 0 ? fits : candidates;
  }
  // A towel shelf only at the highest budget; else the towels hang on the heated rail (BA-19).
  if (item.slot === 'towel_rack' && level && level !== 'premium') return [];
  // A TV no wider than its slot — the layout slid or shrank it off a window beside the unit — and
  // one on its stand only where it fits on the unit's top; a flat one on the wall over any.
  // Over a unit standing free in the room there is no wall to hang one on: a TV on a stand only.
  if (item.slot === 'tv') {
    const unit = tvUnitUnder(item, settled);
    const walled = room ? backOnWall(item, room, 0.15) : true;
    const fitsUnit = (p: CatalogProduct) => unit != null && (p.widthCm ?? 0) / 100 <= unit.size.width && (p.depthCm ?? 0) / 100 <= unit.size.depth + 0.02;
    return candidates.filter((p) => (p.widthCm ?? 0) / 100 <= item.size.width + 0.02 && (onStand(p) ? fitsUnit(p) : walled));
  }
  // A pendant short enough to hang from the ceiling and clear a head (or the table under it) —
  // and, where any does, clear of what stands under it by the gap a hung piece keeps over a piece
  // (`MATCHED_ABOVE_GAP_M`): a lamp hung into a canopy bed or a tall bookcase. It hangs from where
  // the slot's top is (`settledElevation`), so a shorter lamp hangs higher and never through the
  // ceiling; with none that clears, the shortest of the lamps that hang.
  if (getArchetype(item.kind)?.placement.type === 'ceiling') {
    const top = item.elevationM + item.size.height;
    const drop = top - lowestPendant(item, settled);
    const hanging = candidates.filter((p) => (p.heightCm ?? 0) > 0 && (p.heightCm ?? 0) / 100 <= drop);
    const clear = hanging.filter((p) => {
      const size = sizeFromProduct(p, item);
      return standingBelow(item, size, settled).every((piece) => top - size.height >= piece.size.height + MATCHED_ABOVE_GAP_M);
    });
    // With none that clears, the shortest that hang: the least into what stands under the lamp.
    if (clear.length === 0) {
      const shortest = Math.min(...hanging.map((p) => p.heightCm ?? 0));
      return hanging.filter((p) => (p.heightCm ?? 0) <= shortest + 5);
    }
    // Of those that clear, a large lamp where one hangs over what the slot lights, small ones where
    // two or three will (Nini, decision 10b: `pendantSizing`, by the surface under the slot among
    // `around`) — where the offer has any. Where none clears (a four-poster under the middle of a
    // small room), no large lamp is pressed into it.
    const sized = pendantSizing(clear, room, item, around);
    return sized.length > 0 ? sized : clear;
  }
  // A hall's mirror is full height (the rulebook, E-8) on a wall free from the floor up: a tall flat
  // one when there is any. Over the console, or anything else standing under the slot, one that
  // hangs clear of it and under the ceiling (`settledElevation`) — a hung piece never runs into
  // what stands below it; the hall pass hangs the full-height one across from the wardrobe it
  // builds (`fitHall`). With none that fits over the piece, the mirror it would have had.
  if (item.slot === 'mirror' && room?.type === 'hallway') {
    const below = standingBelow(item, item.size, settled);
    if (below.length > 0) {
      const over = candidates.filter((p) => {
        const size = sizeFromProduct(p, item);
        const bottom = settledElevation(item, size, p, settled);
        return below.every((piece) => bottom >= piece.size.height) && bottom + size.height <= room.heightM;
      });
      if (over.length > 0) return over;
    }
    const tall = candidates.filter(isFullHeightMirror);
    if (tall.length > 0) return tall;
  }
  if (item.slot === 'mirror' && (room?.type === 'bathroom' || room?.type === 'toilet')) {
    return candidates.filter((p) => (p.heightCm ?? 0) > 0 && (p.heightCm ?? 0) <= 120 && (p.depthCm ?? 0) <= 12);
  }
  return candidates;
}

/**
 * A TV's screen, inches of diagonal: as its name says (`55"`, `65″`), else from its width
 * (`TV_WIDTH_PER_INCH_M`) — a retro TV 60 cm wide is a 27″.
 */
export function tvInches(product: Pick<CatalogProduct, 'nameEn' | 'nameKa' | 'widthCm'>): number {
  const named = /(\d{2,3}(?:\.\d)?)\s*(?:"|″|''|-?inch)/i.exec(`${product.nameEn ?? ''} ${product.nameKa}`);
  if (named) return Number(named[1]);
  return Math.round((product.widthCm ?? 0) / 100 / TV_WIDTH_PER_INCH_M);
}

/**
 * The TVs of the size the sofa's distance asks for (Nini, decision 1 — `tvInchesFor`: about 55″ at
 * 2.5 m, 65″ at 3 m, 75″ at 3.5 m, the largest from 4.2 m): the smallest size at least as large as it
 * asks, where the slot takes one; else the largest it takes. The distance from the sofa's middle to
 * the TV's; with no sofa in the room, every TV the slot takes.
 */
export function tvsForDistance(products: CatalogProduct[], item: PlacedItem, settled: PlacedItem[]): CatalogProduct[] {
  const sofa = settled.find((p) => p.roomId === item.roomId && p.slot === 'sofa');
  if (!sofa || products.length === 0) return products;
  const wanted = tvInchesFor(Math.hypot(item.position.x - sofa.position.x, item.position.z - sofa.position.z));
  const sized = products.map((product) => ({ product, inches: tvInches(product) }));
  const large = sized.filter((s) => s.inches >= wanted - 1);
  const size = large.length > 0 ? Math.min(...large.map((s) => s.inches)) : Math.max(...sized.map((s) => s.inches));
  return sized.filter((s) => Math.abs(s.inches - size) < 0.5).map((s) => s.product);
}

/** A mirror as tall as a person, flat on the wall and no wider than a door: the hall's full-height mirror (E-8). */
export function isFullHeightMirror(product: Pick<CatalogProduct, 'widthCm' | 'depthCm' | 'heightCm'>): boolean {
  return (product.heightCm ?? 0) >= 140 && (product.depthCm ?? 0) <= 12 && (product.widthCm ?? 0) <= 90;
}

/**
 * A compact table's slot — a balcony's, a kitchen's two-seat one (`COMPACT_TABLE_SIDES_M`), well under
 * a table for four's 1.2 m: `slotPool` holds it to a table no larger than the slot
 * (`COMPACT_TABLE_SLACK_M`), and a step none of whose products is one offers none.
 */
export function compactTable(item: PlacedItem, room: PlanRoom | undefined): boolean {
  return item.slot === 'dining_table' && (room?.type === 'balcony' || Math.max(item.size.width, item.size.depth) <= Math.max(...COMPACT_TABLE_SIDES_M) + COMPACT_TABLE_SLACK_M);
}
