/** Doors, windows, archways and railings. */

import { addOpening as addOpeningTo, mirrorHinge, mirrorSwing, moveOpening as moveOpeningIn, moveOpeningToWall as moveOpeningToWallIn, removeOpening as removeOpeningFrom, setOpeningProduct as setOpeningProductIn, setOpeningWall as setOpeningWallIn, twinOf, updateOpening as updateOpeningIn, withOpeningProducts } from '@/lib/design/plan/openings';
import { planWallThickness } from '@/lib/design/plan/walls';
import type { PlanRoom } from '@/lib/design/types';
import type { OpeningActions } from './actions';
import type { DesignContext } from './context';

export const openingActions = ({ set, get, commit }: DesignContext): OpeningActions => ({
  addOpening: (roomId, kind, wallIndex = null, catalog = []) => {
    const { plan, styleId } = get();
    if (!plan) return null;
    const result = addOpeningTo(plan.rooms, roomId, kind, wallIndex, planWallThickness(plan));
    if (!result.openingId) return null;
    commit(() => ({ plan: { ...plan, rooms: withOpeningProducts(markOpeningUser(result.rooms, result.openingId!), catalog, styleId) } }));
    return result.openingId;
  },
  dropOpening: (kind, target, catalog = []) => {
    const { plan, styleId } = get();
    if (!plan) return null;
    const result = addOpeningTo(plan.rooms, target.roomId, kind, target.wallIndex, planWallThickness(plan), { t: target.t });
    if (!result.openingId) return null;
    commit(() => ({ plan: { ...plan, rooms: withOpeningProducts(markOpeningUser(result.rooms, result.openingId!), catalog, styleId) } }));
    return result.openingId;
  },
  addRailing: (target, widthM) => {
    const { plan } = get();
    if (!plan) return null;
    const result = addOpeningTo(plan.rooms, target.roomId, 'railing', target.wallIndex, planWallThickness(plan), { t: target.t, widthM });
    if (!result.openingId) return null;
    commit(() => ({ plan: { ...plan, rooms: markOpeningUser(result.rooms, result.openingId!) } }));
    return result.openingId;
  },
  moveOpening: (roomId, openingId, t) =>
    commit((s) => (s.plan ? { plan: { ...s.plan, rooms: moveOpeningIn(s.plan.rooms, roomId, openingId, t) } } : null)),
  moveOpeningToWall: (roomId, openingId, target) => {
    const { plan } = get();
    if (!plan) return null;
    const result = moveOpeningToWallIn(plan.rooms, roomId, openingId, target, planWallThickness(plan));
    if (!result.openingId) return null;
    commit(() => ({ plan: { ...plan, rooms: result.rooms } }));
    return result.openingId;
  },
  updateOpening: (roomId, openingId, patch, catalog = []) =>
    commit((s) => {
      if (!s.plan) return null;
      const { widthM, heightM, sillM, kind, ...rest } = patch;
      let rooms = s.plan.rooms;
      if (widthM != null || heightM != null || sillM != null || kind != null) {
        rooms = updateOpeningIn(rooms, roomId, openingId, { ...(widthM != null ? { widthM } : {}), ...(heightM != null ? { heightM } : {}), ...(sillM != null ? { sillM } : {}), ...(kind != null ? { kind } : {}) });
        // A door that became a window (or the reverse) buys a product of its new kind.
        if (kind != null) rooms = withOpeningProducts(rooms, catalog, s.styleId);
      }
      if (Object.keys(rest).length > 0) {
        // Material, angle and lock apply to both halves of an interior door; the hinge
        // and the swing are mirrored on the twin, which sees the same leaf from the
        // other room (its edge runs the other way).
        const room = rooms.find((r) => r.id === roomId);
        const opening = room?.openings.find((o) => o.id === openingId);
        const twin = opening ? twinOf(rooms, opening) : null;
        const mirrored: typeof rest = { ...rest, ...(rest.hinge ? { hinge: mirrorHinge(rest.hinge) } : {}), ...(rest.swing ? { swing: mirrorSwing(rest.swing) } : {}) };
        const patchIn = (r: PlanRoom, id: string, patch: typeof rest) => ({ ...r, openings: r.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
        rooms = rooms.map((r) => {
          if (r.id === roomId) return patchIn(r, openingId, rest);
          if (twin && r.id === twin.room.id) return patchIn(r, twin.opening.id, mirrored);
          return r;
        });
      }
      return { plan: { ...s.plan, rooms } };
    }),
  setOpeningProduct: (roomId, openingId, product) =>
    commit((s) => (s.plan ? { plan: { ...s.plan, rooms: markOpeningUser(setOpeningProductIn(s.plan.rooms, roomId, openingId, product), openingId) } } : null)),
  ensureOpeningProducts: (catalog) => {
    const { plan, styleId } = get();
    if (!plan || catalog.length === 0) return;
    const rooms = withOpeningProducts(plan.rooms, catalog, styleId);
    if (rooms !== plan.rooms) set({ plan: { ...plan, rooms } });
  },

  setOpeningWall: (roomId, openingId, wallIndex) =>
    commit((s) => (s.plan ? { plan: { ...s.plan, rooms: setOpeningWallIn(s.plan.rooms, roomId, openingId, wallIndex, planWallThickness(s.plan)) } } : null)),
  removeOpening: (roomId, openingId) =>
    commit((s) => (s.plan ? { plan: { ...s.plan, rooms: removeOpeningFrom(s.plan.rooms, roomId, openingId) }, selectedElement: s.selectedElement?.kind === 'opening' && s.selectedElement.id === openingId ? null : s.selectedElement } : null)),
});

/** An opening the person added is theirs — and so is its twin on the other side of the wall. */
function markOpeningUser(rooms: PlanRoom[], openingId: string): PlanRoom[] {
  const room = rooms.find((r) => r.openings.some((o) => o.id === openingId));
  const opening = room?.openings.find((o) => o.id === openingId);
  const twin = opening ? twinOf(rooms, opening) : null;
  const ids = new Set([openingId, ...(twin ? [twin.opening.id] : [])]);
  return rooms.map((r) => ({ ...r, openings: r.openings.map((o) => (ids.has(o.id) ? { ...o, origin: 'user' as const } : o)) }));
}
