/**
 * Where a matched piece stands or hangs at its product's real size: measured again off the piece it was
 * placed off, its back kept on its wall (`settledPosition`), at the height it takes (`settledElevation`),
 * clear of what is under it.
 */

import { footprintOf, footprintsOverlap } from '@/lib/design/layout/manipulate';
import { axes, wallBehind } from '@/lib/design/layout/pieceGeometry';
import { measuredRule } from '@/lib/design/layout/relations';
import { roomEdges } from '@/lib/design/plan/planGeometry';
import { getArchetype, type Archetype } from '@/lib/design/products/catalog';
import { BASIN_TOP_M, MATCHED_ABOVE_GAP_M, PENDANT_BOTTOM_M, PENDANT_OVER_TABLE_BOTTOM_M } from '@/lib/design/rules/rules';
import { round2 } from '@/lib/round';
import type { CatalogProduct } from './types';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';

/** The lowest a hanging lamp may come: 1.45 m over a table or an island, else 1.9 m. */
export function lowestPendant(item: PlacedItem, settled: PlacedItem[]): number {
  const overTable = settled.some((p) => p.roomId === item.roomId && (p.slot === 'dining_table' || p.slot === 'kitchen_island') && Math.hypot(p.position.x - item.position.x, p.position.z - item.position.z) < 0.4);
  return overTable ? PENDANT_OVER_TABLE_BOTTOM_M : PENDANT_BOTTOM_M;
}

/** Whether a piece's back stands on a wall of the room (within `slack` metres either side of its line, within 2 % of its length past an end), facing into it as the wall does. */
export function backOnWall(item: PlacedItem, room: PlanRoom, slack: number): boolean {
  return wallBehind(item, roomEdges(room.polygon), { facing: Math.cos(0.05), by: 'gap', min: -slack, max: slack, past: { share: 0.02 } }) != null;
}

/**
 * Where a product of `size` stands in a slot laid out for the archetype's size: a piece placed
 * off another is re-measured from that piece as it was matched (a nightstand beside the real
 * bed, its back on the bed's wall; the coffee table 42 cm off the real sofa; the fridge against
 * the end of the run); a piece with its
 * back on a wall keeps it there (a deeper wardrobe does not poke into the wall, a shallower one
 * does not stand off it); anything else stays centred where the slot was.
 */
export function settledPosition(item: PlacedItem, size: PlacedItem['size'], room: PlanRoom, settled: PlacedItem[]): Vec2 {
  const rule: Archetype['placement'] | undefined = getArchetype(item.kind)?.placement;
  const measured = measuredRule(item.kind);
  if (measured) {
    const anchors = settled.filter((p) => p.roomId === item.roomId && p.slot === measured.to);
    const anchor = anchors.sort((a, b) => Math.hypot(a.position.x - item.position.x, a.position.z - item.position.z) - Math.hypot(b.position.x - item.position.x, b.position.z - item.position.z))[0];
    if (anchor) {
      const { forward, right } = axes(anchor.rotation);
      const off = { x: item.position.x - anchor.position.x, z: item.position.z - anchor.position.z };
      const across = off.x * right.x + off.z * right.z;
      const ahead = measured.beside != null ? -anchor.size.depth / 2 + size.depth / 2 : anchor.size.depth / 2 + measured.gapM! + size.depth / 2;
      const lateral = measured.beside != null ? Math.sign(across || 1) * (anchor.size.width / 2 + size.width / 2 + measured.beside) : across;
      return { x: anchor.position.x + forward.x * ahead + right.x * lateral, z: anchor.position.z + forward.z * ahead + right.z * lateral };
    }
  }
  // A piece the engine stood hard against an end of another (the fridge at the end of the run)
  // stays against that end at its real width, its back in line with the other's.
  if (rule?.type === 'wall' && rule.beside) {
    const piece = settled.find((p) => p.roomId === item.roomId && p.slot === rule.beside && Math.abs(Math.atan2(Math.sin(p.rotation - item.rotation), Math.cos(p.rotation - item.rotation))) < 0.05);
    if (piece) {
      const { forward, right } = axes(piece.rotation);
      const across = (item.position.x - piece.position.x) * right.x + (item.position.z - piece.position.z) * right.z;
      const ahead = (item.position.x - piece.position.x) * forward.x + (item.position.z - piece.position.z) * forward.z;
      const gap = Math.abs(across) - piece.size.width / 2 - item.size.width / 2;
      const inLine = Math.abs(ahead - (item.size.depth - piece.size.depth) / 2) < 0.1;
      if (inLine && gap > -0.05 && gap < 0.15) {
        const lateral = Math.sign(across) * (piece.size.width / 2 + 0.02 + size.width / 2);
        const depthOff = (size.depth - piece.size.depth) / 2;
        return { x: piece.position.x + right.x * lateral + forward.x * depthOff, z: piece.position.z + right.z * lateral + forward.z * depthOff };
      }
    }
  }
  // A corner piece turned its back to the nearer wall when it stood within 30 cm of it.
  if (backOnWall(item, room, rule?.type === 'corner' ? 0.35 : 0.06)) {
    const { forward } = axes(item.rotation);
    const back = rule?.type === 'corner' ? backGap(item, room) : 0;
    const shift = (size.depth - item.size.depth) / 2 - back;
    return { x: item.position.x + forward.x * shift, z: item.position.z + forward.z * shift };
  }
  return item.position;
}

/** How far a piece's back stands off the wall behind it — the nearest it faces as, anywhere along its line (0 when on it). */
function backGap(item: PlacedItem, room: PlanRoom): number {
  const wall = wallBehind(item, roomEdges(room.polygon), { facing: Math.cos(0.05), by: 'gap', min: -0.01, max: Infinity });
  return wall ? Math.max(0, wall.gap) : 0;
}

/**
 * A piece on a wall keeps its back on the wall at the product's depth (a print flat on it, a
 * floor mirror on its stand standing out from it); null for anything else.
 */
export function hungPosition(item: PlacedItem, size: PlacedItem['size'], elevationM: number, settled: PlacedItem[] = []): Vec2 | null {
  const rule = getArchetype(item.kind)?.placement;
  if (rule?.type !== 'wall-mounted' || rule.stretch || item.elevationM < 0.05) return null;
  const { forward } = axes(item.rotation);
  // A TV on its stand stands in the middle of the unit's top, front to back; a flat one hangs
  // with its back where the unit's back is, on the wall — measured from the unit, so a flat TV
  // swapped in for one standing on it goes back onto the wall.
  const unit = tvUnitUnder(item, settled);
  if (unit) {
    const ahead = (unit.position.x - item.position.x) * forward.x + (unit.position.z - item.position.z) * forward.z;
    const off = Math.abs(elevationM - unit.size.height) < 0.01 ? ahead : ahead - unit.size.depth / 2 + size.depth / 2 - 0.01;
    return { x: item.position.x + forward.x * off, z: item.position.z + forward.z * off };
  }
  const shift = (size.depth - item.size.depth) / 2 + (elevationM === 0 ? 0.01 : 0);
  return { x: item.position.x + forward.x * shift, z: item.position.z + forward.z * shift };
}

/**
 * The height a matched piece stands or hangs at. Floor pieces stay on the floor — a basin too
 * short to stand (countertop, wall-hung) is lifted to wash at, its top at `BASIN_TOP_M`. A piece on a
 * wall keeps its middle where the slot's was, and clear of anything standing below it by 12 cm
 * (a print over the bed's headboard); a mirror as tall as a person and deep enough to stand
 * (a floor mirror on its stand) stands on the floor, a flat one hangs 30 cm off it.
 */
export function settledElevation(item: PlacedItem, size: PlacedItem['size'], product: CatalogProduct, settled: PlacedItem[]): number {
  if (item.slot === 'sink' && size.height < 0.45) return round2(BASIN_TOP_M - size.height);
  const rule = getArchetype(item.kind)?.placement;
  // A hanging lamp hangs from the ceiling by its own length, not through it: its top where the
  // slot's was, its bottom no lower than 1.9 m (1.45 m over a table).
  if (rule?.type === 'ceiling' && item.elevationM >= 0.05) return round2(Math.max(lowestPendant(item, settled), item.elevationM + item.size.height - size.height));
  if (rule?.type !== 'wall-mounted' || rule.stretch) return item.elevationM;
  // From the product and the rule, never from the piece it replaces: a wall mirror swapped in for
  // a floor mirror stood on the floor with it.
  if (item.slot === 'mirror' && size.height >= 1.4) return (product.depthCm ?? 0) >= 12 ? 0 : 0.3;
  // A TV on its stand stands on the TV unit under it; a flat one hangs on the wall over it.
  const unit = onStand(product) ? tvUnitUnder(item, settled) : undefined;
  if (unit) return round2(unit.size.height);
  const below = standingBelow(item, size, settled);
  const middle = item.slot === 'mirror' ? 1.5 : below.length > 0 ? (rule.aboveHeightM ?? rule.heightM) : rule.heightM;
  let elevation = middle - size.height / 2;
  for (const piece of below) elevation = Math.max(elevation, piece.size.height + (rule.aboveGapM ?? MATCHED_ABOVE_GAP_M));
  return round2(Math.max(0.05, elevation));
}

/**
 * A piece hung on a wall raised clear of what already hangs under it on that wall — a TV on its
 * stand on the unit's top, under the print laid over it (`settledElevation` reads only what stands on
 * the floor, and hung the print 25 cm over the unit, inside the TV) — by the gap the piece keeps
 * over what is under it. "Under": what hangs there with its middle below the slot's, as laid. Never
 * lowered, and left where it is when clearing it would take it through the ceiling. Pure.
 */
export function hungClearOfHung(item: PlacedItem, size: PlacedItem['size'], elevationM: number, settled: readonly PlacedItem[], room: PlanRoom | undefined): number {
  const rule = getArchetype(item.kind)?.placement;
  if (rule?.type !== 'wall-mounted' || rule.stretch || elevationM < 0.05) return elevationM;
  const box = footprintOf(item.position, { ...size, depth: Math.max(size.depth, 0.05) }, item.rotation);
  const middle = item.elevationM + item.size.height / 2;
  const under = settled.filter((p) => p.roomId === item.roomId && p.id !== item.id && p.elevationM >= 0.05 && p.elevationM + p.size.height / 2 < middle && footprintsOverlap(box, footprintOf(p.position, { ...p.size, depth: Math.max(p.size.depth, 0.05) }, p.rotation), 0));
  const clashing = under.filter((p) => p.elevationM + p.size.height > elevationM + 0.02 && p.elevationM < elevationM + size.height - 0.02);
  if (clashing.length === 0) return elevationM;
  const bottom = round2(Math.max(...clashing.map((p) => p.elevationM + p.size.height)) + (rule.aboveGapM ?? MATCHED_ABOVE_GAP_M));
  return room && bottom + size.height > room.heightM ? elevationM : Math.max(elevationM, bottom);
}

/** What stands on the floor under a piece hung on a wall, at the size it would have there. */
export function standingBelow(item: PlacedItem, size: PlacedItem['size'], settled: PlacedItem[]): PlacedItem[] {
  const box = footprintOf(item.position, { ...size, depth: Math.max(size.depth, 0.05) }, item.rotation);
  return settled.filter((p) => p.roomId === item.roomId && p.elevationM < 0.05 && p.id !== item.id && !getArchetype(p.kind)?.ghost && footprintsOverlap(box, footprintOf(p.position, p.size, p.rotation), 0));
}

/** A TV on its own stand (deeper than 12 cm), made to stand on furniture rather than hang. */
export function onStand(product: Pick<CatalogProduct, 'depthCm'>): boolean {
  return (product.depthCm ?? 0) >= 12;
}

/** The TV unit a TV slot hangs over — standing on the floor under it, in its room. */
export function tvUnitUnder(item: PlacedItem, settled: PlacedItem[]): PlacedItem | undefined {
  if (item.slot !== 'tv') return undefined;
  const box = footprintOf(item.position, { ...item.size, depth: Math.max(item.size.depth, 0.05) }, item.rotation);
  return settled.find((p) => p.roomId === item.roomId && p.slot === 'tv_unit' && p.elevationM < 0.05 && footprintsOverlap(box, footprintOf(p.position, p.size, p.rotation), 0));
}

/**
 * A piece hung on a wall, hung or stood again for the product it now has (`settledElevation`,
 * `hungPosition`) — the studio's swap of a TV: one on its stand onto the unit's top, a flat one
 * onto the wall over it.
 */
export function rehung(original: PlacedItem, swapped: PlacedItem, product: CatalogProduct, settled: PlacedItem[]): PlacedItem {
  const elevationM = settledElevation(original, swapped.size, product, settled);
  return { ...swapped, elevationM, position: hungPosition(original, swapped.size, elevationM, settled) ?? swapped.position };
}

/**
 * `rehung` as the matcher hangs a piece when it generates: clear, too, of what already hangs under
 * it on its wall (`hungClearOfHung` — a print swapped in over a TV on its unit). The AI check's
 * swap; the studio's own swap keeps `rehung`.
 */
export function rehungClear(original: PlacedItem, swapped: PlacedItem, product: CatalogProduct, settled: PlacedItem[], room: PlanRoom | undefined): PlacedItem {
  const elevationM = hungClearOfHung(original, swapped.size, settledElevation(original, swapped.size, product, settled), settled, room);
  return { ...swapped, elevationM, position: hungPosition(original, swapped.size, elevationM, settled) ?? swapped.position };
}
