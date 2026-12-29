/** The style and the whole flat at once: laid out, emptied, started from nothing, or carried in from the calculator. */

import { carriedEdits, defaultFinishes, generateScene, keptClear, placeableOnly } from '@/lib/design/designer/generateScene';
import { applyBoardPicks, applyFinishPicks, picksFromCalculator, placeFurniturePicks } from '@/lib/design/fromCalculator';
import { quantitiesFromCalculator, ticksFromCalculator } from '@/lib/design/budget/carryTicks';
import { worksWithReplaced } from '@/lib/design/technical/technical';
import { emptyHistory } from '@/lib/design/history';
import { unplacedPicksOf } from '@/lib/design/layout/pickFit';
import { randomSeed } from '@/lib/design/layout/random';
import { deriveOpenings, planFromCalculatorRooms } from '@/lib/design/plan/planGeometry';
import { ensureWalls } from '@/lib/design/plan/walls';
import { matchProducts } from '@/lib/design/products/matcher';
import type { FloorPlan } from '@/lib/design/types';
import type { GenerationActions } from './actions';
import type { DesignContext } from './context';

export const generationActions = ({ set, get, commit }: DesignContext): GenerationActions => ({
  // One undo step: the style and what it re-dressed. Undo put the old finishes and
  // furniture back under the new style's name before the style was in the snapshot.
  setStyle: (styleId, catalog) =>
    commit((s) => {
      const finishes = defaultFinishes(s.plan, styleId, catalog);
      if (s.items.length === 0 || catalog.length === 0) return { styleId, finishes };
      // Keep the layout, re-pick the products: switching style should redress the room,
      // not rearrange it.
      const items = placeableOnly(
        matchProducts(
          s.items.map((i) => ({ ...i, pinned: false })),
          catalog,
          { styleId, budgetGel: s.budgetGel, rooms: s.plan?.rooms }
        )
      );
      return { styleId, finishes, items };
    }),
  setStyleProfile: (styleProfile) => set({ styleProfile }),

  startEmpty: () =>
    set((s) => ({
      items: [],
      decor: [],
      electrical: [],
      finishes: defaultFinishes(s.plan, s.styleId),
      calculatorPicks: null,
      pendingPicks: false,
      focusRoomId: null,
      selectedItemId: null,
      selectedElement: null,
      carryingItemId: null,
      carryRestore: null,
      generated: true,
      step: 5,
      versions: [],
      versionsLoaded: true,
      versionsSerial: s.versionsSerial + 1,
      history: emptyHistory(),
    })),

  // A fresh seed for every generation, kept in the generation record (`generateScene` writes
  // it there): the flat can be drawn again from it to be explained.
  generate: (catalog, proposal, seed = randomSeed()) => {
    const { plan, styleId, budgetGel, calculatorPicks, generation } = get();
    if (!plan) return;
    // Laying the flat out is the journey's hinge, so it is not an undoable edit: the
    // versions kept for an earlier layout describe a flat that no longer exists and go
    // with it, and the history starts empty. One Ctrl+Z in the studio used to undo the
    // whole generation and leave every room bare — and, coming from the calculator,
    // carry on into the walls that were drawn there.
    set((s) => {
      // The same layout the server's generation job makes (`lib/design/generateScene`).
      const laid = generateScene({
        plan,
        styleId,
        budgetGel,
        catalog,
        proposal,
        finishes: s.finishes,
        electrical: s.electrical,
        calculatorPicks,
        seed,
        at: new Date().toISOString(),
        aiCount: (generation?.aiCount ?? 0) + (proposal ? 1 : 0),
      });
      return {
        items: laid.items,
        finishes: laid.finishes,
        decor: laid.decor,
        generation: laid.generation,
        electrical: laid.electrical,
        ...carriedEdits(s, { plan, electrical: s.electrical }, laid, calculatorPicks),
        // The studio opens on the whole flat. A room picked out on the plan or the
        // technical board is that board's selection; kept, it showed the new layout one
        // room at a time.
        focusRoomId: null,
        selectedItemId: null,
        selectedElement: null,
        carryingItemId: null,
        carryRestore: null,
        ...(laid.plan !== plan ? { plan: laid.plan } : {}),
        generated: true,
        versions: [],
        versionsLoaded: true,
        versionsSerial: s.versionsSerial + 1,
        history: emptyHistory(),
      };
    });
  },

  clearDesign: () =>
    commit((s) => ({
      items: [],
      decor: [],
      electrical: [],
      finishes: defaultFinishes(s.plan, s.styleId),
      selectedItemId: null,
      selectedElement: null,
      carryingItemId: null,
      carryRestore: null,
    })),

  startFromCalculator: ({ rooms, homeState, selectedProducts, selectedFurniture, projectId, plan: fromCalculator = null, electrical: fromCalculatorElectrical = [], floorPlanUrl = null, choices, excluded = [], quantities = {} }) => {
    let landing: 'studio' | 'style' | 'resume' = 'style';
    set((s) => {
      // A plan uploaded or drawn in the calculator keeps its real walls; rooms typed by
      // hand become a row of rectangles. Either way the calculator's types, names and
      // heights win.
      const ids = new Set(rooms.map((r) => r.id));
      // A design the project already has is kept (below) — except the calculation's own copy,
      // carried in and never laid out: it is rebuilt from the calculation as it is now (its
      // plan steps are shut, so a room added in the calculator since could never reach it
      // otherwise), keeping the technical setup made on it.
      const onlyCalculatorCopy = s.planFromCalculator && !s.generated && s.items.length === 0;
      /** A drawing of this same flat — same rooms, drawn rather than derived. */
      const describesFlat = (p: FloorPlan | null | undefined): p is FloorPlan =>
        !!p && p.source !== 'calculator' && p.rooms.length === rooms.length && p.rooms.every((r) => ids.has(r.id));
      // The calculator's own board is the drawing just left behind; the studio's is
      // what an earlier design of the same flat kept. The first wins.
      const current = describesFlat(fromCalculator) ? fromCalculator : describesFlat(s.plan) ? s.plan : null;
      const reusable = current !== null;
      let plan: FloorPlan;
      if (reusable && current) {
        const synced = current.rooms.map((pr) => {
          const cr = rooms.find((r) => r.id === pr.id)!;
          return { ...pr, type: cr.type, name: cr.nameKa, heightM: cr.height, openings: [...pr.openings] };
        });
        if (!synced.some((r) => r.openings.length > 0)) deriveOpenings(synced, current.wallThicknessM);
        plan = { ...current, rooms: synced };
      } else {
        plan = ensureWalls(planFromCalculatorRooms(rooms));
      }
      // The technical setup made on the copy being rebuilt stays, in the rooms that stay.
      if (onlyCalculatorCopy && s.plan?.technical) {
        const kept = new Set(plan.rooms.map((r) => r.id));
        plan = { ...plan, technical: { ...s.plan.technical, points: (s.plan.technical.points ?? []).filter((p) => p.roomId == null || kept.has(p.roomId)) } };
      }
      // The calculator's floor and ceiling choices, and what it was told the flat already has, price
      // the same works in the studio.
      const existing = fromCalculator?.technical?.existing;
      const withAnswers = (p: FloorPlan): FloorPlan => {
        const chosen = choices && Object.keys(choices).length > 0;
        if (!chosen && !existing) return p;
        const works = homeState ? worksWithReplaced(homeState, p.technical?.works, existing) : null;
        return { ...p, technical: { ...p.technical, points: p.technical?.points ?? [], ...(works ? { works } : {}), ...(chosen ? { choices: { ...p.technical?.choices, ...choices } } : {}), ...(existing ? { existing } : {}) } };
      };
      plan = withAnswers(plan);
      // What was ticked off the calculation's sheet is off the design's, and a quantity changed there is changed here.
      const calculation = { plan: fromCalculator, electrical: fromCalculatorElectrical };
      // Each room's floor and walls travel as that room's picks (`roomProducts`), with the
      // surface each was chosen for.
      const calculatorPicks = picksFromCalculator(selectedProducts, selectedFurniture, { excluded, quantities });
      // The project already has a design: keep it — its own plan, whatever the studio did
      // to the walls and the rooms since, its furniture, fittings, finishes and versions —
      // and let the calculator's picks into it rather than laying the flat out again. A
      // design is there once it has been laid out, has rooms, or has anything in it.
      const designExists = !onlyCalculatorCopy && s.projectId === projectId && !!s.plan && (s.generated || s.plan.rooms.length > 0 || (s.plan.walls?.length ?? 0) > 0 || s.items.length > 0);
      if (designExists && s.plan) {
        landing = s.generated ? 'studio' : 'resume';
        const keptPlan = withAnswers(s.plan);
        // Renovation + design now, priced against the calculation's home state; the picks
        // wait for the studio's catalogue, or for the generation when there is none yet.
        const design = { plan: keptPlan, electrical: s.electrical };
        return { plan: keptPlan, mode: 'full', modeChosen: true, emptyStart: false, homeState, calculatorPicks, pendingPicks: s.generated, excluded: ticksFromCalculator(excluded, calculation, design, s.excluded), quantities: quantitiesFromCalculator(quantities, calculation, design, s.quantities) };
      }
      const electrical = current === fromCalculator ? fromCalculatorElectrical : [];
      return {
        plan,
        floorPlanUrl: floorPlanUrl ?? s.floorPlanUrl,
        planSerial: reusable && current === s.plan ? s.planSerial : s.planSerial + 1,
        projectId,
        mode: 'full',
        modeChosen: true,
        emptyStart: false,
        homeState,
        calculatorPicks,
        pendingPicks: false,
        items: [],
        decor: [],
        // The calculation's fittings on its own drawing; generating re-wires the flat for its furniture.
        electrical,
        excluded: ticksFromCalculator(excluded, calculation, { plan, electrical }),
        quantities: quantitiesFromCalculator(quantities, calculation, { plan, electrical }),
        finishes: defaultFinishes(plan, s.styleId),
        focusRoomId: null,
        selectedItemId: null,
        // A calculation carried into 3D has not been laid out yet. The versions stay: they
        // are this project's (a design started over keeps what it replaced as one).
        generated: false,
        planFromCalculator: true,
        versions: s.versions,
        step: 4,
        history: emptyHistory(),
      };
    });
    return landing;
  },

  applyPendingPicks: (catalog) => {
    const { plan, styleId, items, finishes, electrical, decor, generation, calculatorPicks, pendingPicks, excluded, quantities } = get();
    if (!pendingPicks) return;
    if (!plan || !calculatorPicks) {
      set({ pendingPicks: false });
      return;
    }
    // The doors, windows, radiators and fittings too, as the calculation priced them.
    const dressed = applyBoardPicks(plan, electrical, calculatorPicks, catalog);
    // Into the flat as it stands (Nini's decision 13): its own pieces stay where the person has
    // them — only what was arranged off a piece a pick replaced makes way — and a pick with no
    // place in its room, nor in another of its type, is left out and listed as such.
    const picked = placeFurniturePicks(items, plan, calculatorPicks, catalog, { keepClear: keptClear(plan, styleId), built: decor, rearrange: false });
    const unplacedPicks = unplacedPicksOf(picked.outcomes);
    const placed = placeableOnly(picked.items);
    set({
      items: placed,
      ...carriedEdits({ excluded, quantities }, { plan, electrical }, { ...dressed, items: placed }, calculatorPicks),
      ...(generation ? { generation: { ...generation, unplacedPicks } } : {}),
      finishes: applyFinishPicks(finishes, plan, calculatorPicks, catalog),
      ...(dressed.plan !== plan ? { plan: dressed.plan } : {}),
      ...(dressed.electrical !== electrical ? { electrical: dressed.electrical } : {}),
      pendingPicks: false,
    });
  },
});
