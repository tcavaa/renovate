/**
 * Products chosen for the whole flat, put on the flat: a door on every door but the front door
 * (an entrance door on that one — `frontDoor`), a window on every window, a radiator on every radiator —
 * its sections counted from its room — a panel, boiler, air conditioner, hood, fan or drain on
 * every technical point it is bought for, a socket, switch or light on every fitting of its
 * kind, a skirting board or cornice round every room.
 *
 * One rule for both halves of a project. The calculator prices its board dressed this way
 * from its picks (`boardWithPicks`); the design puts the same picks on its plan, as the
 * catalogue's products (`applyBoardPicks`). Both count the same doors, radiators and fittings,
 * in the same products — and, the catalogue's products carrying their shops, both send each
 * one to the same shop, which is what its basket and its delivery are made of.
 */

import { FIXTURE_PRODUCT_KIND, wallLampFits, withFixtureProduct } from '@/lib/design/technical/electrical';
import { isEquipmentProductKind, pointProductKind, withEquipmentProduct, type EquipmentProductKind } from '@/lib/design/technical/equipment';
import { toSceneProduct, type CatalogProduct } from '@/lib/design/products/matcher';
import type { ExistingKey } from './existing';
import { frontDoor } from './openings';
import { TECHNICAL_RATES } from '@/lib/design/technical/technicalRates';
import { withRadiatorProduct } from '@/lib/design/technical/radiators';
import { hasTrims, trimFromProduct } from '@/lib/design/finishes/trims';
import type { ElectricalPoint, FloorPlan, SurfaceFinish, TechnicalPoint } from '@/lib/design/types';

/**
 * What a product chosen for the whole flat is put on: its kind of door, window, radiator,
 * equipment or fitting, or a moulding round every room. Null for what the plan has no place
 * for — sanitary ware, a pendant — which stays a line of its own.
 */
export type PickTarget = 'door' | 'entrance_door' | 'window' | 'radiator' | 'skirting' | 'cornice' | { fixture: string } | { equipment: EquipmentProductKind };

/** A fitting the catalogue gives no kind, by what its name calls it: without this it was charged beside the board's own. */
const FITTING_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/\bswitch|ამომრთველ|ჩამრთველ|выключател/i, 'switch'],
  [/\bsocket|როზეტ|розетк/i, 'socket'],
];

/** What the flat would already have for a product to be left out of the estimate (`plan.technical.existing`), or null. */
export function existingKeyOf(target: PickTarget | null): ExistingKey | null {
  if (!target) return null;
  if (target === 'door' || target === 'entrance_door' || target === 'window') return 'openings';
  if (target === 'radiator') return 'heating';
  if (target === 'skirting' || target === 'cornice') return 'trim';
  if ('fixture' in target) return target.fixture.startsWith('light_') ? 'lighting' : 'electrical';
  // A hood and a fan are the two products of an extractor's point; the rest are named as their points are.
  return TECHNICAL_RATES[target.equipment === 'cooker_hood' || target.equipment === 'bathroom_fan' ? 'extractor' : target.equipment].section;
}

export function pickTarget(product: { model3dKind?: string | null; categorySlug?: string | null; nameKa?: string | null; nameEn?: string | null }): PickTarget | null {
  const kind = product.model3dKind ?? null;
  if (kind === 'door' || kind === 'entrance_door' || kind === 'window' || kind === 'radiator') return kind;
  if (kind && Object.values(FIXTURE_PRODUCT_KIND).includes(kind)) return { fixture: kind };
  if (isEquipmentProductKind(kind)) return { equipment: kind };
  if (product.categorySlug === 'skirting' || product.categorySlug === 'cornice') return product.categorySlug;
  // A product with no model of its own, chosen in the tab that says what it is.
  if (!kind && product.categorySlug === 'doors') return 'door';
  if (!kind && product.categorySlug === 'windows') return 'window';
  if (!kind && product.categorySlug === 'radiators') return 'radiator';
  if (!kind && product.categorySlug === 'sockets-switches') {
    const fixture = FITTING_WORDS.find(([words]) => words.test(`${product.nameKa ?? ''} ${product.nameEn ?? ''}`))?.[1];
    if (fixture) return { fixture };
  }
  return null;
}

export interface DressedBoard {
  plan: FloorPlan;
  electrical: ElectricalPoint[];
  /** The mouldings chosen for the whole flat, one per room. */
  trims: SurfaceFinish[];
  /** How many of the plan's elements each product was put on, by the key it came with; one missing here found none. */
  placed: Record<string, number>;
}

/** The plan and its fittings with each product on everything of its kind (see the module's note). */
export function dressBoard(board: FloorPlan, electrical: ElectricalPoint[], products: Array<{ key: string; product: CatalogProduct }>): DressedBoard {
  let plan = board;
  let fittings = electrical;
  const trims: SurfaceFinish[] = [];
  const placed: Record<string, number> = {};
  for (const { key, product } of products) {
    const target = pickTarget(product);
    if (!target) continue;
    let n = 0;
    if (target === 'door' || target === 'entrance_door' || target === 'window') {
      // The flat has one front door (`frontDoor`, as `withOpeningProducts` lays it): an entrance door
      // goes on it alone, and a door on every other — a balcony's door to the outside among them.
      const front = frontDoor(plan.rooms)?.opening.id ?? null;
      const wanted = (o: { id: string; kind: string }) => (target === 'window' ? o.kind === 'window' : o.kind === 'door' && (o.id === front) === (target === 'entrance_door'));
      const bought = toSceneProduct(product, 1);
      plan = {
        ...plan,
        rooms: plan.rooms.map((room) =>
          room.openings.some(wanted)
            ? {
                ...room,
                openings: room.openings.map((o) => {
                  if (!wanted(o)) return o;
                  // An interior door is two halves; it is one door.
                  if (!o.connectsToRoomId || room.id < o.connectsToRoomId) n += 1;
                  return { ...o, product: bought };
                }),
              }
            : room
        ),
      };
    } else if (target === 'radiator') {
      const points = plan.technical?.points ?? [];
      // A bathroom's towel rail is not one of the flat's radiators: the pick leaves it alone.
      const hung = points.filter((p) => p.kind === 'radiator' && !p.towelRail).length;
      if (hung > 0) {
        const staged = plan;
        plan = { ...plan, technical: { ...plan.technical, points: points.map((p) => (p.kind === 'radiator' && !p.towelRail ? withRadiatorProduct(staged, p, product) : p)) } };
        n = hung;
      }
    } else if (target === 'skirting' || target === 'cornice') {
      for (const room of plan.rooms.filter(hasTrims)) {
        trims.push(trimFromProduct(room, target, product, 'calculator'));
        n += 1;
      }
    } else if ('equipment' in target) {
      // One piece per point it is bought for: a hood on a kitchen's extractor, a fan on a bathroom's.
      const staged = plan;
      const points = plan.technical?.points ?? [];
      const wanted = (p: TechnicalPoint) => pointProductKind(staged, p) === target.equipment;
      n = points.filter(wanted).length;
      if (n > 0) plan = { ...plan, technical: { ...plan.technical, points: points.map((p) => (wanted(p) ? withEquipmentProduct(p, product) : p)) } };
    } else {
      // Not a hanging lamp's outlet: its lamp is the furniture's, bought as the item, and the flat's
      // ceiling light is not hung at it as well (nor counted as put there).
      // Nor a wall lamp where it would reach across the room (`wallLampFits`): that point keeps the style's.
      const roomOf = new Map(plan.rooms.map((r) => [r.id, r]));
      const ofKind = (p: ElectricalPoint) => FIXTURE_PRODUCT_KIND[p.kind] === target.fixture && !(p.lampOutlet && !p.product) && wallLampFits(product, roomOf.get(p.roomId));
      n = fittings.filter(ofKind).length;
      if (n > 0) fittings = fittings.map((p) => (ofKind(p) ? withFixtureProduct(p, product) : p));
    }
    if (n > 0) placed[key] = n;
  }
  return { plan, electrical: fittings, trims, placed };
}
