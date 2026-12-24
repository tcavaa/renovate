/** Where the journey stands: its mode and start, the project it belongs to, opening a saved one, the step, the scene that is saved. */

import { pruneQuantities, pruneTicks } from '@/lib/design/budget/ticks';
import { emptyHistory } from '@/lib/design/history';
import { ensureWalls } from '@/lib/design/plan/walls';
import type { StudioStep } from '@/lib/design/steps';
import { withoutCarry } from './carryState';
import { initial } from './state';
import type { JourneyActions } from './actions';
import type { DesignContext } from './context';

export const journeyActions = ({ set, get }: DesignContext): JourneyActions => ({
  setSaveState: (saveState) => set({ saveState }),
  holdAutosave: (autosaveHeld) => set({ autosaveHeld }),

  // Renovation needs a starting state to price from; white frame is the common case.
  // A renovation's home state is the person's to choose (step 1 asks before going on): none
  // is picked for them.
  setMode: (mode) => set({ mode, modeChosen: true, emptyStart: false }),
  chooseEmptyStart: () => set({ mode: 'design_only', modeChosen: true, emptyStart: true }),
  setHandedOver: (handedOver) => set((s) => (s.handedOver === handedOver ? s : { handedOver })),

  setHomeState: (homeState) => set({ homeState }),
  setProjectId: (projectId) => set({ projectId }),
  setAt: (at) => set((s) => (s.at === at ? s : { at })),
  setCalculatorPicks: (calculatorPicks) => set({ calculatorPicks }),
  openBoard: ({ projectId, plan, floorPlanUrl, finishes, electrical = [] }) =>
    set((s) => ({
      ...initial,
      projectId,
      plan: plan ? ensureWalls(plan) : null,
      floorPlanUrl,
      finishes,
      electrical,
      loadSerial: s.loadSerial + 1,
      planSerial: s.planSerial + 1,
      history: emptyHistory(),
    })),

  openSaved: ({ projectId = null, plan, scene, floorPlanUrl, homeState }) =>
    set((s) => ({
      loadSerial: s.loadSerial + 1,
      planSerial: s.planSerial + 1,
      projectId,
      pendingPicks: false,
      plan: ensureWalls(plan),
      floorPlanUrl,
      homeState,
      mode: scene.mode,
      modeChosen: scene.progress?.modeChosen ?? false,
      emptyStart: scene.progress?.emptyStart ?? false,
      handedOver: scene.progress?.handedOver ?? false,
      styleId: scene.styleId,
      styleProfile: scene.styleProfile ?? null,
      excluded: scene.excluded ?? [],
      quantities: scene.quantities ?? {},
      budgetGel: scene.budgetGel,
      items: scene.items,
      finishes: scene.finishes,
      electrical: scene.electrical ?? [],
      decor: scene.decor ?? [],
      generation: scene.generation ?? null,
      // The kept versions come on their own (`loadDesignVersions`), when the studio opens.
      versions: [],
      versionsLoaded: false,
      calculatorPicks: null,
      focusRoomId: null,
      selectedItemId: null,
      selectedElement: null,
      // Where the journey was when it was saved (every save records it).
      generated: scene.progress?.generated ?? false,
      planFromCalculator: scene.progress?.planFromCalculator ?? false,
      step: (scene.progress?.step ?? 1) as StudioStep,
      at: scene.progress?.at != null ? (Math.min(8, Math.max(1, Math.round(scene.progress.at))) as StudioStep) : null,
      history: emptyHistory(),
    })),

  setStep: (step) => set({ step }),
  reset: () => set((s) => ({ ...initial, history: emptyHistory(), planSerial: s.planSerial + 1 })),

  scene: () => {
    const { styleId, mode, budgetGel, finishes, electrical, decor, generation, styleProfile, excluded, quantities, step, generated, planFromCalculator, at, modeChosen, emptyStart, handedOver } = get();
    // What rides on the pointer has not been put anywhere yet: the scene that is saved
    // and priced is the one Escape would leave.
    const items = withoutCarry(get());
    // An edit outlives nothing: one left by a piece since deleted is not saved.
    const ids = items.map((i) => i.id);
    return { styleId, mode, budgetGel, items, finishes, electrical, decor, generation, styleProfile, excluded: pruneTicks(excluded, ids), quantities: pruneQuantities(quantities, ids), progress: { step, generated, planFromCalculator, at, modeChosen, emptyStart, handedOver } };
  },
});
