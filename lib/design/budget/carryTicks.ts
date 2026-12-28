/**
 * What was ticked off a sheet, kept off it when the flat under it changes its products.
 *
 * A door, a socket or a radiator is ticked by its product (`tickFor.opening(id)`…), and the product
 * is not the element's for good: the calculation's board and the design lay their own style's door in
 * the same hole, and generating in another style lays another. The tick then named a product no longer
 * on the sheet, and the doors somebody had taken out were charged again. So a tick is carried by the
 * elements it stood for: the same door, whichever product it is now — or, for an element the other
 * plan does not have, its kind, where every one of that kind was off.
 *
 * Every other line — a material, a trade's labour, a finish — keeps its key in both halves of a
 * project. The calculation's own lines (its furniture, its other picks) are pieces in the design:
 * their ticks travel with the picks (`picksFromCalculator`, `pickTicks`).
 */

import { frontDoor, openingProductKind, twinOf } from '@/lib/design/plan/openings';
import { isEquipmentKind } from '@/lib/design/technical/equipment';
import type { ElectricalPoint, FloorPlan } from '@/lib/design/types';
import { openingEstimateKey } from './pricing';
import { tickedOff, tickFor, type Tick } from './ticks';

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
    out.push({ id: opening.id, kind, tick: productId != null ? tickFor.opening(productId) : tickFor.openingEstimate(opening.id), productId });
  }
  for (const point of electrical) {
    // A hanging lamp's outlet is on no line of its own: the lamp is the furniture's.
    if (point.lampOutlet && !point.product) continue;
    const productId = point.product?.productId ?? null;
    out.push({ id: point.id, kind: `electrical_${point.kind}`, tick: productId != null ? tickFor.fixture(productId) : tickFor.estimate(`electrical_${point.kind}`), productId });
  }
  for (const point of plan.technical?.points ?? []) {
    const productId = point.product?.productId ?? null;
    const bought = productId == null ? null : point.kind === 'radiator' ? tickFor.radiator(productId) : isEquipmentKind(point.kind) ? tickFor.equipment(productId) : null;
    out.push({ id: point.id, kind: `technical_${point.kind}`, tick: bought ?? tickFor.estimate(`technical_${point.kind}`), productId });
    if (point.cabinet) out.push({ id: `${point.id}:cabinet`, kind: 'boiler_cabinet', tick: tickFor.cabinet(point.cabinet.productId), productId: point.cabinet.productId });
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
 * off stays off. Its own lines are left to the picks (`pickTicks`).
 */
export function ticksFromCalculator(excluded: readonly Tick[], calculation: TickedBoard, design: TickedBoard, kept: readonly Tick[] = []): Tick[] {
  return union(kept, carriedTicks(excluded, calculation, design).filter((t) => !isOwnLine(t)));
}
