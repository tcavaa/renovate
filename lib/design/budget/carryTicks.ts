/**
 * What the person made of a sheet — lines ticked off, quantities of their own — kept when the flat under it changes its products.
 *
 * A door, a socket or a radiator is ticked by its product (`tickFor.opening(id)`…), and the product
 * is not the element's for good: the calculation's board and the design lay their own style's door in
 * the same hole, and generating in another style lays another. The tick then named a product no longer
 * on the sheet, and the doors somebody had taken out were charged again. So a tick is carried by the
 * elements it stood for: the same door, whichever product it is now — or, for an element the other
 * plan does not have, its kind, where every one of that kind was off.
 *
 * A quantity follows the same elements, as the *difference* the person made: two sockets fewer than
 * the board has are still two fewer once the design has wired the bedside too (`carriedQuantities`).
 *
 * Every other line — a material, a trade's labour, a finish — keeps its key in both halves of a
 * project, and the figure set on it. The calculation's own lines (its furniture, its other picks) are
 * pieces in the design: their edits travel with the picks (`picksFromCalculator`, `pickEdits`).
 */

import { frontDoor, openingProductKind, twinOf } from '@/lib/design/plan/openings';
import { isEquipmentKind } from '@/lib/design/technical/equipment';
import type { ElectricalPoint, FloorPlan } from '@/lib/design/types';
import { radiatorSections } from '@/lib/design/technical/radiators';
import { groupBy } from '@/lib/groupBy';
import { round2 } from '@/lib/round';
import { openingEstimate, openingEstimateKey } from './pricing';
import { tickedOff, tickFor, type Quantities, type Tick } from './ticks';

/** A plan and the fittings on it. */
export interface TickedBoard {
  plan: FloorPlan | null;
  electrical: readonly ElectricalPoint[];
}

interface Element {
  id: string;
  kind: string;
  tick: string;
  productId: number | null;
  /** What it adds to its line, and the unit that line is counted in. */
  qty: number;
  unit: string;
}

/** Every element of the flat that is sold, with the key of the line it is on (`priceOpenings`, `technicalWork`). */
function elementsOf({ plan, electrical }: TickedBoard): Element[] {
  const out: Element[] = [];
  if (!plan) return out;
  const front = frontDoor(plan.rooms)?.opening.id ?? null;
  const seen = new Set<string>();
  for (const opening of plan.rooms.flatMap((r) => r.openings)) {
    const kind = openingProductKind(opening) ? openingEstimateKey(opening, opening.id === front) : null;
    if (!kind || seen.has(opening.id)) continue;
    // The two halves of an interior door are one door, on one line.
    const twin = twinOf(plan.rooms, opening);
    if (twin) seen.add(twin.opening.id);
    const productId = opening.product?.productId ?? null;
    const estimate = productId == null ? openingEstimate(opening, opening.id === front) : null;
    const counted = { qty: estimate?.qty ?? 1, unit: estimate?.unit ?? 'piece' };
    out.push({ id: opening.id, kind, tick: productId != null ? tickFor.opening(productId) : tickFor.openingEstimate(opening.id), productId, ...counted });
  }
  for (const point of electrical) {
    // A hanging lamp's outlet is on no line of its own: the lamp is the furniture's.
    if (point.lampOutlet && !point.product) continue;
    const productId = point.product?.productId ?? null;
    const perMetre = point.kind === 'light_strip' || point.kind === 'light_furniture';
    out.push({ id: point.id, kind: `electrical_${point.kind}`, tick: productId != null ? tickFor.fixture(productId) : tickFor.estimate(`electrical_${point.kind}`), productId, qty: point.product?.qty ?? (perMetre ? point.lengthM ?? 1.5 : 1), unit: point.product?.unit ?? (perMetre ? 'm' : 'piece') });
  }
  for (const point of plan.technical?.points ?? []) {
    const productId = point.product?.productId ?? null;
    const bought = productId == null ? null : point.kind === 'radiator' ? tickFor.radiator(productId) : isEquipmentKind(point.kind) ? tickFor.equipment(productId) : null;
    out.push({ id: point.id, kind: `technical_${point.kind}`, tick: bought ?? tickFor.estimate(`technical_${point.kind}`), productId, ...(bought && point.kind === 'radiator' ? { qty: radiatorSections(plan, point), unit: 'section' } : { qty: 1, unit: 'piece' }) });
    if (point.cabinet) out.push({ id: `${point.id}:cabinet`, kind: 'boiler_cabinet', tick: tickFor.cabinet(point.cabinet.productId), productId: point.cabinet.productId, qty: point.cabinet.qty, unit: 'm2' });
  }
  return out;
}

/** The calculation's own lines: they mean nothing on a design's sheet. */
const isOwnLine = (tick: Tick): boolean => typeof tick === 'string' && (tick.startsWith('furniture:') || tick.startsWith('pick:'));

const union = (...lists: ReadonlyArray<readonly Tick[]>): Tick[] => [...new Set(lists.flat())];

/**
 * `excluded`, made on `from`, as it reads on `to`. A line of `to` is off only when everything on it
 * was: a product that is on one door taken out and on another still wanted stays in the order. The
 * same list comes back when nothing changes.
 */
export function carriedTicks(excluded: readonly Tick[], from: TickedBoard, to: TickedBoard): Tick[] {
  const list = excluded as Tick[];
  if (list.length === 0) return list;
  const isOut = tickedOff(excluded);
  const before = elementsOf(from);
  const wasOut = new Map<string, boolean>();
  const kindOut = new Map<string, boolean>();
  for (const e of before) {
    const out = isOut(e.tick, e.productId);
    wasOut.set(`${e.kind}|${e.id}`, out);
    kindOut.set(e.kind, (kindOut.get(e.kind) ?? true) && out);
  }
  const lineOut = new Map<string, boolean>();
  for (const e of elementsOf(to)) {
    const out = wasOut.get(`${e.kind}|${e.id}`) ?? kindOut.get(e.kind) ?? false;
    lineOut.set(e.tick, (lineOut.get(e.tick) ?? true) && out);
  }
  const elementTicks = new Set<Tick>(before.map((e) => e.tick));
  const next = union(
    list.filter((t) => !elementTicks.has(t) || lineOut.get(t as string)),
    [...lineOut].flatMap(([tick, out]) => (out ? [tick] : []))
  );
  return next.length === list.length && next.every((t) => list.includes(t)) ? list : next;
}

/**
 * The calculation's ticks laid on a design: what was off there is off here, and what the design had
 * off stays off. Its own lines are left to the picks (`pickEdits`).
 */
export function ticksFromCalculator(excluded: readonly Tick[], calculation: TickedBoard, design: TickedBoard, kept: readonly Tick[] = []): Tick[] {
  return union(kept, carriedTicks(excluded, calculation, design).filter((t) => !isOwnLine(t)));
}

/**
 * `quantities`, set on `from`, as they read on `to`. On a line of doors, fittings or radiators what
 * the person changed is the difference from what was worked out, and it goes to the line that now
 * holds most of those elements — with the same elements, the very figure that was set. A difference
 * that would leave nothing of a shorter line gives the figure itself, or the whole line where that is
 * less. Counted in another unit now (an estimate by the m², a window by the piece), or with none of
 * them left, it means nothing and is let go. The same map comes back when nothing changes.
 */
export function carriedQuantities(quantities: Quantities, from: TickedBoard, to: TickedBoard): Quantities {
  if (Object.keys(quantities).length === 0) return quantities;
  const before = groupBy(elementsOf(from), (e) => e.tick);
  const after = elementsOf(to);
  const lines = groupBy(after, (e) => e.tick);
  const total = (list: readonly Element[]) => round2(list.reduce((sum, e) => sum + e.qty, 0));
  const next: Quantities = {};
  const changes = new Map<string, { by: number; figure: number }>();
  for (const [tick, wanted] of Object.entries(quantities)) {
    const elements = before.get(tick);
    if (!elements) {
      next[tick] = wanted;
      continue;
    }
    const ids = new Set(elements.map((e) => `${e.kind}|${e.id}`));
    const kinds = new Set(elements.map((e) => e.kind));
    const same = after.filter((e) => ids.has(`${e.kind}|${e.id}`));
    const now = [...groupBy(same.length > 0 ? same : after.filter((e) => kinds.has(e.kind)), (e) => e.tick)].sort((a, b) => b[1].length - a[1].length)[0];
    if (!now || now[1][0].unit !== elements[0].unit) continue;
    const change = changes.get(now[0]) ?? { by: 0, figure: 0 };
    changes.set(now[0], { by: change.by + wanted - total(elements), figure: change.figure + wanted });
  }
  for (const [tick, { by, figure }] of changes) {
    const worked = total(lines.get(tick)!);
    const qty = round2(worked + by);
    const carried = qty > 0 ? qty : Math.min(figure, worked);
    if (Math.abs(carried - worked) > 1e-9) next[tick] = carried;
  }
  const keys = Object.keys(next);
  return keys.length === Object.keys(quantities).length && keys.every((k) => next[k] === quantities[k]) ? quantities : next;
}

/**
 * The calculation's quantities laid on a design: a figure set there is the design's too, over one the
 * design had on that line; every other figure of the design stays. Its own lines are left to the picks.
 */
export function quantitiesFromCalculator(quantities: Quantities, calculation: TickedBoard, design: TickedBoard, kept: Quantities = {}): Quantities {
  const carried = Object.entries(carriedQuantities(quantities, calculation, design)).filter(([tick]) => !isOwnLine(tick));
  return { ...kept, ...Object.fromEntries(carried) };
}
