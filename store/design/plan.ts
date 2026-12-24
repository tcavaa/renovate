/** The drawing: a plan taken in or edited, its walls, columns and beams. */

import { defaultFinishes } from '@/lib/design/designer/generateScene';
import { emptyHistory } from '@/lib/design/history';
import { withPartialWallSeparators, withSplitRoomTypes, withoutWall } from '@/lib/design/plan/separators';
import { addWalls, ensureWalls, moveNode as moveWallNodeIn, moveWallEnd as moveWallEndIn, offsetWall as offsetWallIn, offsetWallAlone as offsetWallAloneIn, resizeWall as resizeWallIn, updateWall as updateWallIn, withBounds } from '@/lib/design/plan/walls';
import type { Wall } from '@/lib/design/types';
import { uid } from './context';
import { reconcile, withWalls } from './reconcile';
import type { PlanActions } from './actions';
import type { DesignContext } from './context';

export const planActions = ({ set, commit }: DesignContext): PlanActions => ({
  setPlan: (incoming, floorPlanUrl) =>
    set((s) => {
      // A plan just read (or drawn from the calculator's rooms) has its partial walls read too.
      const ensured = ensureWalls(incoming);
      const plan = withSplitRoomTypes(ensured.rooms, withPartialWallSeparators(ensured));
      return {
        plan,
        floorPlanUrl: floorPlanUrl ?? s.floorPlanUrl,
        finishes: defaultFinishes(plan, s.styleId),
        // A new plan is a new flat: the furniture laid out against the old one, the
        // calculator's picks for it, the wiring and the kept versions are gone with it.
        items: [],
        decor: [],
        electrical: [],
        versions: [],
        versionsLoaded: true,
        versionsSerial: s.versionsSerial + 1,
        calculatorPicks: null,
        focusRoomId: null,
        selectedItemId: null,
        selectedElement: null,
        // A new flat has not been laid out, whatever the last one had.
        generated: false,
        planFromCalculator: false,
        // The project stays: a new plan inside a project is still that project.
        history: emptyHistory(),
        planSerial: s.planSerial + 1,
      };
    }),

  updatePlan: (plan) => commit((s) => reconcile(s, withBounds(plan))),

  setPlanDefaults: (patch) =>
    commit((s) => (s.plan ? { plan: { ...s.plan, ...patch } } : null)),

  setWalls: (walls) => commit((s) => withWalls(s, walls)),
  addWall: (wall) => {
    const id = uid('w');
    commit((s) => {
      if (!s.plan) return null;
      const walls = addWalls(s.plan.walls ?? [], [{ ...wall, id, origin: wall.origin ?? 'user' }]);
      return withWalls(s, walls);
    });
    return id;
  },
  offsetWall: (wallId, distance, alone = false) => commit((s) => (s.plan?.walls ? withWalls(s, markUser((alone ? offsetWallAloneIn : offsetWallIn)(s.plan.walls, wallId, distance), wallId)) : null)),
  moveWallNode: (from, to, onlyWallId = null) =>
    commit((s) => (s.plan?.walls ? withWalls(s, onlyWallId ? markUser(moveWallEndIn(s.plan.walls, onlyWallId, from, to), onlyWallId) : moveWallNodeIn(s.plan.walls, from, to)) : null)),
  updateWall: (wallId, patch) => commit((s) => (s.plan?.walls ? withWalls(s, updateWallIn(s.plan.walls, wallId, patch)) : null)),
  updateWalls: (wallIds, patch) => commit((s) => (s.plan?.walls ? withWalls(s, wallIds.reduce((walls, id) => updateWallIn(walls, id, patch), s.plan.walls)) : null)),
  resizeWall: (wallId, lengthM) => commit((s) => (s.plan?.walls ? withWalls(s, markUser(resizeWallIn(s.plan.walls, wallId, lengthM), wallId)) : null)),
  // A separator taken away keeps the room it divided whole against its partial wall (`withoutWall`).
  removeWall: (wallId) => commit((s) => (s.plan?.walls ? reconcile(s, withoutWall(s.plan, wallId)) : null)),
  removeWalls: (wallIds) => commit((s) => (s.plan?.walls ? reconcile(s, wallIds.reduce((plan, id) => withoutWall(plan, id), s.plan)) : null)),

  addColumn: (position, size = {}) => {
    const id = uid('c');
    commit((s) => (s.plan ? { plan: { ...s.plan, columns: [...(s.plan.columns ?? []), { id, position, widthM: size.widthM ?? 0.3, depthM: size.depthM ?? 0.3, ...(size.heightM ? { heightM: size.heightM } : {}), material: size.material ?? 'concrete', origin: 'user' }] } } : null));
    return id;
  },
  updateColumn: (id, patch) => commit((s) => (s.plan ? { plan: { ...s.plan, columns: (s.plan.columns ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)) } } : null)),
  removeColumn: (id) => commit((s) => (s.plan ? { plan: { ...s.plan, columns: (s.plan.columns ?? []).filter((c) => c.id !== id) } } : null)),
  addBeam: (a, b, size = {}) => {
    const id = uid('b');
    commit((s) => (s.plan ? { plan: { ...s.plan, beams: [...(s.plan.beams ?? []), { id, a, b, widthM: size.widthM ?? 0.25, depthM: size.depthM ?? 0.35, elevationM: size.elevationM ?? Math.max(1.8, (s.plan.wallHeightM ?? 2.8) - 0.35), material: size.material ?? 'concrete', origin: 'user' }] } } : null));
    return id;
  },
  updateBeam: (id, patch) => commit((s) => (s.plan ? { plan: { ...s.plan, beams: (s.plan.beams ?? []).map((b) => (b.id === id ? { ...b, ...patch } : b)) } } : null)),
  removeBeam: (id) => commit((s) => (s.plan ? { plan: { ...s.plan, beams: (s.plan.beams ?? []).filter((b) => b.id !== id) } } : null)),
});

/** A wall a person moved is theirs from then on. */
function markUser(walls: Wall[], wallId: string): Wall[] {
  // A separator the app drew on from a partial wall is the person's once they move it: it no longer follows the wall.
  return walls.map((w) => (w.id === wallId && w.origin !== 'user' ? { ...w, origin: 'user' } : w));
}
