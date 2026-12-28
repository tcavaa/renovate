/** Sockets, switches and lights, and the calculator's placement by the standards. */

import { withOpeningProducts } from '@/lib/design/plan/openings';
import { underCeiling } from '@/lib/design/rules/rules';
import { suggestTechnical as suggestTechnicalIn } from '@/lib/design/technical/autoTechnical';
import { ELECTRICAL_KINDS, fittingClashes, fixtureCandidates, fixtureQuantity as fixtureQuantityOf, placeElectrical, slideAlongWall, standardElectrical, suggestElectrical, withFixtureProduct, withFixtureProducts } from '@/lib/design/technical/electrical';
import { withEquipmentProducts } from '@/lib/design/technical/equipment';
import { suggestRadiators, withRadiatorProducts } from '@/lib/design/technical/radiators';
import { round2 } from '@/lib/round';
import type { ElectricalPoint, FloorPlan } from '@/lib/design/types';
import { uid } from './context';
import type { ElectricalActions } from './actions';
import type { DesignContext } from './context';

export const electricalActions = ({ set, get, commit }: DesignContext): ElectricalActions => ({
  suggestElectrical: (catalog = []) => commit((s) => (s.plan ? { electrical: withFixtureProducts(suggestElectrical(s.plan, s.items, s.electrical, s.styleId, s.decor), catalog, s.styleId, s.plan.rooms, s.items) } : null)),
  placeByStandards: (catalog = []) => {
    const placed = { technical: 0, radiators: 0, electrical: 0 };
    commit((s) => {
      if (!s.plan) return null;
      let n = 0;
      const nextId = () => `${uid('t')}${n++}`;
      const points = suggestTechnicalIn(s.plan, s.items, nextId, s.decor, catalog, s.styleId).points;
      let plan: FloorPlan = { ...s.plan, technical: { ...s.plan.technical, points: [...(s.plan.technical?.points ?? []), ...points] } };
      const radiators = suggestRadiators(plan, nextId, catalog, s.items, s.decor, s.styleId);
      plan = withRadiatorProducts({ ...plan, technical: { ...plan.technical!, points: [...(plan.technical?.points ?? []), ...radiators] } }, catalog, s.styleId);
      plan = withEquipmentProducts(plan, catalog, s.styleId);
      const before = s.electrical.filter((p) => p.origin !== 'generated').length;
      // The sockets and switches keep off the joinery and the tall furniture a furnished flat has.
      const electrical = withFixtureProducts(standardElectrical(plan, s.electrical, s.items, s.decor), catalog, s.styleId, plan.rooms, s.items);
      placed.technical = points.length;
      placed.radiators = radiators.length;
      placed.electrical = electrical.length - before;
      return { plan: { ...plan, rooms: catalog.length > 0 ? withOpeningProducts(plan.rooms, catalog, s.styleId) : plan.rooms }, electrical };
    });
    return placed;
  },
  ensureBoardProducts: (catalog, style) => {
    const { plan, electrical, items } = get();
    const styleId = style ?? get().styleId;
    if (!plan || catalog.length === 0) return;
    if (styleId !== get().styleId) set({ styleId });
    const withRadiators = withEquipmentProducts(withRadiatorProducts(plan, catalog, styleId), catalog, styleId);
    const rooms = withOpeningProducts(withRadiators.rooms, catalog, styleId);
    const nextPlan = rooms !== withRadiators.rooms ? { ...withRadiators, rooms } : withRadiators;
    const nextElectrical = withFixtureProducts(electrical, catalog, styleId, plan.rooms, items);
    const changedElectrical = nextElectrical.some((p, i) => p !== electrical[i]);
    if (nextPlan !== plan || changedElectrical) set({ ...(nextPlan !== plan ? { plan: nextPlan } : {}), ...(changedElectrical ? { electrical: nextElectrical } : {}) });
  },
  addElectricalPoint: (kind, position, roomId, catalog = []) => {
    const id = uid('e');
    let ok = false;
    commit((s) => {
      const room = s.plan?.rooms.find((r) => r.id === roomId);
      if (!room) return null;
      const point = withFixtureProduct(placeElectrical(underCeiling(room, s.plan), kind, position, id), fixtureCandidates(kind, catalog, s.styleId, room.type)[0] ?? null);
      // Two plates may not occupy the same piece of wall — one ends up buried inside
      // the other, and the budget quietly pays for both.
      if (fittingClashes(room, point, s.electrical)) return null;
      ok = true;
      return { electrical: [...s.electrical, point] };
    });
    return ok ? id : null;
  },
  updateElectricalPoint: (id, patch) =>
    commit((s) => ({
      electrical: s.electrical.map((p) => {
        if (p.id !== id) return p;
        const next: ElectricalPoint = { ...p, ...patch, origin: 'user' };
        // A double socket is two of the product; a longer strip more metres.
        return next.product && (patch.count != null || patch.lengthM != null) ? { ...next, product: { ...next.product, qty: fixtureQuantityOf(next), totalPrice: round2(next.product.pricePerUnit * fixtureQuantityOf(next)) } } : next;
      }),
    })),
  changeElectricalKind: (id, kind, catalog = []) =>
    commit((s) => {
      const point = s.electrical.find((p) => p.id === id);
      const room = point ? s.plan?.rooms.find((r) => r.id === point.roomId) : null;
      if (!point || !room || point.kind === kind) return null;
      const info = ELECTRICAL_KINDS[kind];
      const changed: ElectricalPoint = { ...point, kind, elevationM: info.placement === 'ceiling' ? room.heightM : info.defaultElevationM, ...(info.count ? { count: info.count } : {}), ...(info.light ? { on: point.on ?? true, category: info.category } : {}), origin: 'user' };
      const candidates = fixtureCandidates(kind, catalog, s.styleId);
      const keep = point.product ? candidates.find((c) => c.id === point.product?.productId) : undefined;
      return { electrical: s.electrical.map((p) => (p.id === id ? withFixtureProduct(changed, keep ?? candidates[0] ?? null) : p)) };
    }),
  setElectricalProduct: (id, product) => commit((s) => ({ electrical: s.electrical.map((p) => (p.id === id ? { ...withFixtureProduct(p, product), origin: 'user' } : p)) })),
  ensureFixtureProducts: (catalog) => {
    const { electrical, styleId, plan, items } = get();
    if (catalog.length === 0) return;
    const next = withFixtureProducts(electrical, catalog, styleId, plan?.rooms ?? [], items);
    if (next.some((p, i) => p !== electrical[i])) set({ electrical: next });
  },
  moveElectricalPoint: (id, position) =>
    commit((s) => {
      const point = s.electrical.find((p) => p.id === id);
      const room = point ? s.plan?.rooms.find((r) => r.id === point.roomId) : null;
      if (!point || !room) return null;
      const placed = placeElectrical(underCeiling(room, s.plan), point.kind, position, id);
      const moved = { ...point, position: placed.position, wallIndex: placed.wallIndex, t: placed.t, origin: 'user' as const };
      // Dragging one onto another is refused the same way placing one there is; the
      // viewer puts it back where it came from.
      if (fittingClashes(room, moved, s.electrical, id)) return null;
      return { electrical: s.electrical.map((p) => (p.id === id ? moved : p)) };
    }),
  slideElectricalPoint: (id, t) =>
    commit((s) => {
      const point = s.electrical.find((p) => p.id === id);
      const room = point ? s.plan?.rooms.find((r) => r.id === point.roomId) : null;
      if (!point || !room) return null;
      const moved = slideAlongWall(room, point, t);
      if (moved === point || fittingClashes(room, moved, s.electrical, id)) return null;
      return { electrical: s.electrical.map((p) => (p.id === id ? { ...moved, origin: 'user' } : p)) };
    }),
  removeElectricalPoint: (id) => commit((s) => ({ electrical: s.electrical.filter((p) => p.id !== id), selectedElement: s.selectedElement?.kind === 'electrical' && s.selectedElement.id === id ? null : s.selectedElement })),
  clearElectrical: () => commit(() => ({ electrical: [] })),
});
