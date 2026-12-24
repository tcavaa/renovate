'use client';

/**
 * Design Studio state.
 *
 * Persisted to localStorage like the calculator store, so a visitor can upload a plan, wander
 * off, and come back to their room still furnished. The catalogue is deliberately *not*
 * persisted — it is refetched per session so prices are never stale.
 *
 * Version 2 of the store carries the whole flat: walls (rooms are derived from them),
 * columns and beams, the technical points, the electrical layer, finishes on single walls
 * and floor zones, the kept versions of the flat, and an undo/redo history of everything
 * that changes the plan or the scene. Every mutating action goes through `commit`, which
 * records the present before applying the change, so Ctrl+Z always has somewhere to go.
 *
 * This file puts the store together: `commit`, persistence, the ceiling kept in step, the two
 * boards and their hooks. What it holds is `design/state`, what it does `design/actions`, and
 * each group of actions is a slice of its own beside them (`design/plan`, `design/items`, …).
 * Import from here, not from `design/`.
 */

import { pushHistory } from '@/lib/design/history';
import { historyGroup } from '@/lib/design/historyGroup';
import { toCounterClockwise } from '@/lib/design/plan/planGeometry';
import { ensureWalls } from '@/lib/design/plan/walls';
import { withCeiling } from '@/lib/design/technical/ceiling';
import { debouncedStorage } from '@/lib/flow/storage';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { StateCreator, StoreApi, UseBoundStore } from 'zustand';
import { budgetActions } from './design/budget';
import { carryActions } from './design/carry';
import { beforeCarry, withoutCarry } from './design/carryState';
import { decorActions } from './design/decor';
import { electricalActions } from './design/electrical';
import { finishActions } from './design/finishes';
import { generationActions } from './design/generation';
import { itemActions } from './design/items';
import { journeyActions } from './design/journey';
import { kitchenActions } from './design/kitchen';
import { openingActions } from './design/openings';
import { PERSIST_VERSION, persistedSchema } from './design/persisted';
import { planActions } from './design/plan';
import { roomActions } from './design/rooms';
import { selectionActions } from './design/selection';
import { initial } from './design/state';
import { technicalActions } from './design/technical';
import { capVersions, versionActions } from './design/versions';
import { projectScopedStore } from './projectScope';
import type { DesignActions, DesignStore } from './design/actions';
import type { DesignContext } from './design/context';
import type { DesignSnapshot, DesignState, ElementSelection } from './design/state';

/**
 * One drawing board, made per project, twice.
 *
 * The Design Studio and the calculator each edit a plan, and they are not the same plan: the
 * calculator's board is the flat it prices, the studio's the flat being furnished, and work
 * crosses between them only when the person asks for it — "see it in 3D" from the
 * calculator's summary, "open in the calculator" from a design. So the store is a factory
 * over its localStorage key, and each project has two of them (`store/projectScope`):
 * `useDesignStore` for the studio, `useCalculatorPlanStore` for the calculator's board.
 * `storageName` null makes one kept in memory only.
 */
type DesignStoreBound = UseBoundStore<StoreApi<DesignStore>>;

function createDesignStore(storageName: string | null): DesignStoreBound {
  const creator: StateCreator<DesignStore> = (set, get) => {
    /** The slider group (`lib/design/historyGroup`) whose first commit was recorded. */
    let recordedGroup: number | null = null;
    /** Applies a change after recording the present, so it can be undone. */
    const commit = (recipe: (s: DesignStore) => Partial<DesignState> | null) =>
      set((s) => {
        const next = recipe(s);
        if (!next) return s;
        // The rest of a slider drag applies without a step of its own: the drag is one undo.
        const group = historyGroup();
        if (group != null && group === recordedGroup) return next;
        recordedGroup = group;
        return { ...next, history: pushHistory(s.history, beforeCarry(s)) };
      });
    const context: DesignContext = { set, get, commit };

    return {
      ...initial,
      ...journeyActions(context),
      ...budgetActions(context),
      ...generationActions(context),
      ...planActions(context),
      ...roomActions(context),
      ...technicalActions(context),
      ...electricalActions(context),
      ...decorActions(context),
      ...kitchenActions(context),
      ...finishActions(context),
      ...openingActions(context),
      ...carryActions(context),
      ...itemActions(context),
      ...selectionActions(context),
      ...versionActions(context),
    };
  };
  if (!storageName) return keepCeiling(create<DesignStore>()(creator));
  return keepCeiling(create<DesignStore>()(
    persist(creator, {
      name: storageName,
      // Written once per burst of changes, and a full localStorage never breaks the page (`lib/flow/storage`).
      storage: debouncedStorage(),
      version: PERSIST_VERSION,
      // Another version's copy is not translated: the project opens from its row.
      migrate: () => ({ ...initial }),
      // `migrate` only runs when the version changed; a plan of the current version is
      // rehydrated as it was saved, so what `ensureWalls` normalises (door twins agreeing on
      // one leaf, walls for an old polygon plan) is put right here on every load.
      // A copy that does not read as one (edited by hand, cut short by a full storage) is
      // discarded and the project opens from its row; it used to be spread in unchecked.
      merge: (persisted, current) => {
        const parsed = persistedSchema.safeParse(persisted);
        if (!parsed.success) return current;
        const next = { ...current, ...(parsed.data as unknown as Partial<DesignState>) };
        return next.plan ? { ...next, plan: ensureWalls(next.plan) } : next;
      },
      // `scene` is a getter, not state; persisting the catalogue would go stale; the history
      // and the selection are facts about this session.
      partialize: (s) => ({
        mode: s.mode,
        modeChosen: s.modeChosen,
        emptyStart: s.emptyStart,
        homeState: s.homeState,
        projectId: s.projectId,
        baseRev: s.baseRev,
        pendingSaveId: s.pendingSaveId,
        calculatorPicks: s.calculatorPicks,
        // Picks waiting for the studio's catalogue survive a reload before it arrives.
        pendingPicks: s.pendingPicks,
        styleId: s.styleId,
        styleProfile: s.styleProfile,
        excluded: s.excluded,
        quantities: s.quantities,
        budgetGel: s.budgetGel,
        plan: s.plan,
        floorPlanUrl: s.floorPlanUrl,
        // A reload in the middle of a carry finds the flat as Escape would have left it: the
        // pointer that was carrying the piece is gone, and so is the way to put it back.
        items: withoutCarry(s),
        finishes: s.finishes,
        electrical: s.electrical,
        decor: s.decor,
        generation: s.generation,
        // Not the kept versions: megabytes, written on every change. They come from the server.
        step: s.step,
        generated: s.generated,
        planFromCalculator: s.planFromCalculator,
        at: s.at,
      }),
    })
  )) as unknown as DesignStoreBound;
}

/**
 * Keeps the flat's new ceiling in step with what decides it — the mode, the home state, the works
 * and the ceiling's material, all read off the plan and the state — whatever action changed them:
 * the drop is written on the plan and what hangs from the ceiling is hung again (`withCeiling`).
 * Once it is up to date `withCeiling` hands the same objects back, so this settles at once.
 */
function keepCeiling<T extends { getState: () => DesignStore; setState: (partial: Partial<DesignStore>) => void; subscribe: (listener: (state: DesignStore, previous: DesignStore) => void) => () => void }>(store: T): T {
  const sync = (s: DesignStore) => {
    const next = withCeiling(s, s.mode, s.homeState);
    if (next.plan !== s.plan) store.setState(next);
  };
  store.subscribe((s, previous) => {
    if (s.plan !== previous.plan || s.mode !== previous.mode || s.homeState !== previous.homeState) sync(s);
  });
  return store;
}

/** The Design Studio's board — the eight-step journey's plan, scene, versions and history — one per project. */
export const useDesignStore = projectScopedStore('renovate-design', createDesignStore);

/**
 * The calculator's own board, one per project, in its own localStorage. Same machine,
 * different flat: the calculator's plan step draws here and reads its rooms off it
 * (`hooks/useCalculatorPlan`), and nothing it does shows up in the studio.
 */
export const useCalculatorPlanStore = projectScopedStore('renovate-calculator-plan', createDesignStore);

/** Either board, for a component that can be pointed at one (`PlanWorkspace`). */
export type DesignStoreHook = typeof useDesignStore;

/** The actions of a design store: its function-valued members, which never change. */
export function actionsOf(s: DesignStore): DesignActions {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(s)) if (typeof value === 'function') out[key] = value;
  return out as unknown as DesignActions;
}

/**
 * The open project's design-store actions as one object that keeps its identity while the
 * store changes (`useShallow` over functions that never change). `useDesignStore()` with no
 * selector handed pages the whole state: every `[store]` dependency, every callback given to
 * the viewer, changed with every set — a hover, a save status — and each one drew a frame.
 */
export function useDesignActions(store: DesignStoreHook | typeof useCalculatorPlanStore = useDesignStore): DesignActions {
  return store(useShallow(actionsOf));
}

export type { DesignSnapshot, ElementSelection, DesignActions, DesignStore };
export type { CatalogProduct };
export { capVersions, toCounterClockwise };
