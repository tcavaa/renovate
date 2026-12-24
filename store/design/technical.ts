/** The technical setup on the plan: points, radiators, equipment, the works and what the flat already has. */

import { pointInPolygon } from '@/lib/design/plan/planGeometry';
import { underCeiling } from '@/lib/design/rules/rules';
import { suggestTechnical as suggestTechnicalIn } from '@/lib/design/technical/autoTechnical';
import { boilerRoom, withBoilerCabinet } from '@/lib/design/technical/boilerCabinet';
import { withEquipmentProduct, withEquipmentProducts } from '@/lib/design/technical/equipment';
import { suggestRadiators, withRadiatorProduct, withRadiatorProducts } from '@/lib/design/technical/radiators';
import { technicalElevation } from '@/lib/design/technical/technical';
import type { FloorPlan, TechnicalPoint } from '@/lib/design/types';
import { uid } from './context';
import type { TechnicalActions } from './actions';
import type { DesignContext } from './context';

export const technicalActions = ({ set, get, commit }: DesignContext): TechnicalActions => ({
  addTechnicalPoint: (kind, position, roomId) => {
    const id = uid('t');
    commit((s) => {
      if (!s.plan) return null;
      const room = roomId ? s.plan.rooms.find((r) => r.id === roomId) : s.plan.rooms.find((r) => pointInPolygon(position, r.polygon));
      // An air conditioner hangs from the ceiling down, so its height is the room's.
      const point: TechnicalPoint = { id, kind, roomId: room?.id ?? null, position, elevationM: technicalElevation(kind, room && underCeiling(room, s.plan)), origin: 'user' };
      // The rest of the setup — the works, what the flat already has, the choices — stays.
      return { plan: { ...s.plan, technical: { ...s.plan.technical, points: [...(s.plan.technical?.points ?? []), point] } } };
    });
    return id;
  },
  updateTechnicalPoint: (id, patch) =>
    commit((s) => {
      if (!s.plan?.technical) return null;
      const plan = s.plan;
      return {
        plan: {
          ...plan,
          technical: {
            ...plan.technical!,
            points: plan.technical!.points.map((p) => {
              if (p.id !== id) return p;
              const next = { ...p, ...patch };
              // Re-kinding takes the new kind's usual height unless one was asked for
              // in the same breath — otherwise a socket turned into an air
              // conditioner stayed at 45 cm off the floor.
              if (patch.kind && patch.kind !== p.kind && patch.elevationM === undefined) {
                const at = plan.rooms.find((r) => r.id === p.roomId);
                next.elevationM = technicalElevation(patch.kind, at && underCeiling(at, plan));
              }
              // A boiler made an air conditioner is not bought as the boiler any more:
              // the product goes, and the new kind takes the catalogue's (`ensureEquipmentProducts`).
              if (patch.kind && patch.kind !== p.kind && patch.product === undefined) {
                delete next.product;
                delete next.sizeM;
              }
              return next;
            }),
          },
        },
      };
    }),
  removeTechnicalPoint: (id) =>
    commit((s) => (s.plan?.technical ? { plan: { ...s.plan, technical: { ...s.plan.technical, points: s.plan.technical.points.filter((p) => p.id !== id) } } } : null)),
  setRadiatorProduct: (id, product) =>
    commit((s) => {
      if (!s.plan?.technical) return null;
      const plan = s.plan;
      return { plan: { ...plan, technical: { ...plan.technical!, points: plan.technical!.points.map((p) => (p.id === id ? { ...withRadiatorProduct(plan, p, product), origin: p.origin } : p)) } } };
    }),
  ensureRadiatorProducts: (catalog) => {
    const { plan, styleId } = get();
    if (!plan || catalog.length === 0) return;
    const next = withRadiatorProducts(plan, catalog, styleId);
    if (next !== plan) set({ plan: next });
  },
  setEquipmentProduct: (id, product) =>
    commit((s) => {
      if (!s.plan?.technical) return null;
      const plan = s.plan;
      return { plan: { ...plan, technical: { ...plan.technical!, points: plan.technical!.points.map((p) => (p.id === id ? withEquipmentProduct(p, product) : p)) } } };
    }),
  setBoilerCabinet: (id, material) =>
    commit((s) => {
      if (!s.plan?.technical) return null;
      const plan = s.plan;
      return { plan: { ...plan, technical: { ...plan.technical!, points: plan.technical!.points.map((p) => (p.id === id && p.kind === 'boiler' ? withBoilerCabinet(p, material, boilerRoom(plan, p), true) : p)) } } };
    }),
  ensureEquipmentProducts: (catalog) => {
    const { plan, styleId } = get();
    if (!plan || catalog.length === 0) return;
    const next = withEquipmentProducts(plan, catalog, styleId);
    if (next !== plan) set({ plan: next });
  },
  placeTechnical: (catalog = []) => {
    const placed = { points: 0, radiators: 0 };
    commit((s) => {
      if (!s.plan) return null;
      let n = 0;
      const nextId = () => `${uid('t')}${n++}`;
      const points = suggestTechnicalIn(s.plan, s.items, nextId, s.decor, catalog, s.styleId).points;
      const withPoints: FloorPlan = { ...s.plan, technical: { ...s.plan.technical, points: [...(s.plan.technical?.points ?? []), ...points] } };
      const radiators = suggestRadiators(withPoints, nextId, catalog, s.items, s.decor, s.styleId);
      if (points.length === 0 && radiators.length === 0) return null;
      placed.points = points.length;
      placed.radiators = radiators.length;
      if (radiators.length === 0) return { plan: withPoints };
      const plan: FloorPlan = { ...withPoints, technical: { ...withPoints.technical!, points: [...withPoints.technical!.points, ...radiators] } };
      return { plan: withRadiatorProducts(plan, catalog, s.styleId) };
    });
    return placed;
  },
  setWorks: (works) => set((s) => (s.plan ? { plan: { ...s.plan, technical: { ...s.plan.technical, points: s.plan.technical?.points ?? [], works } } } : s)),
  setExisting: (existing) => set((s) => (s.plan ? { plan: { ...s.plan, technical: { ...s.plan.technical, points: s.plan.technical?.points ?? [], existing } } } : s)),
  setWorkChoices: (choices) => set((s) => (s.plan ? { plan: { ...s.plan, technical: { ...s.plan.technical, points: s.plan.technical?.points ?? [], choices: { ...s.plan.technical?.choices, ...choices } } } } : s)),
  markTechnicalChecked: (keys) =>
    set((s) => {
      if (!s.plan) return s;
      const before = s.plan.technical?.checked ?? [];
      const checked = [...new Set([...before, ...keys])];
      if (checked.length === before.length) return s;
      return { plan: { ...s.plan, technical: { ...s.plan.technical, points: s.plan.technical?.points ?? [], checked } } };
    }),
});
