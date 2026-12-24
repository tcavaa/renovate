/** What a design store holds, and what it starts as. The actions are in `./actions`. */

import { emptyHistory } from '@/lib/design/history';
import type { HomeState } from '@/lib/calculator/types';
import type { Quantities, Tick } from '@/lib/design/budget/ticks';
import type { CalculatorPicks } from '@/lib/design/fromCalculator';
import type { History } from '@/lib/design/history';
import type { StudioStep } from '@/lib/design/steps';
import type { DecorPiece, DesignMode, DesignVersion, ElectricalPoint, FloorPlan, GenerationRecord, PlacedItem, StyleId, StyleProfile, SurfaceFinish } from '@/lib/design/types';

/** What the undo history remembers: everything that draws or costs. */
export interface DesignSnapshot {
  plan: FloorPlan | null;
  items: PlacedItem[];
  finishes: SurfaceFinish[];
  electrical: ElectricalPoint[];
  /** The custom wall decor (`lib/design/decor`). */
  decor: DecorPiece[];
  /** A restored version or a style switch changes it; undo puts it back with the rest. */
  styleId: StyleId;
}

/** Something picked in the plan or the 3D view that is not a piece of furniture. */
export type ElementSelection =
  /** `ids`: several walls gathered with Shift-click (`id` among them), changed together. */
  | { kind: 'wall'; id: string; ids?: string[] }
  | { kind: 'opening'; id: string; roomId: string }
  | { kind: 'column'; id: string }
  | { kind: 'beam'; id: string }
  | { kind: 'technical'; id: string }
  | { kind: 'electrical'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'zone'; id: string; roomId: string }
  | { kind: 'decor'; id: string }
  | null;

export interface DesignState {
  mode: DesignMode;
  /**
   * Whether the person has actually chosen a mode. `mode` always holds a value because
   * everything downstream prices against it, but the first step must not look pre-answered:
   * the choice between "design only" and "renovation too" is theirs to make.
   */
  modeChosen: boolean;
  /**
   * The third way in on step 1: no layout, no style test, no technical step — the studio
   * opens on the flat as drawn with every room empty and nothing painted, and the person
   * furnishes it from the catalogue themselves. Priced as `design_only`.
   */
  emptyStart: boolean;
  /**
   * The person went on from the budget to the brigade: from then on the studio shows the flat to
   * look at — where the radiators, sockets, switches and air conditioners ended up — and changes
   * are made back on the budget step, which lets go of it.
   */
  handedOver: boolean;
  /** Set when the journey started in the calculator; the summary prices against it. */
  homeState: HomeState | null;
  /** The project this design belongs to — the row its autosave writes into, shared with the calculation. */
  projectId: number | null;
  /**
   * The design's revision on the server this copy was made from (`projects.design_rev`): what a
   * save names, so one made from an older copy than the row's is refused. It lives with the
   * content — a tab, a reload, another tab writing the same cache all carry the revision their
   * own copy was made from (`store/projectSync`).
   */
  baseRev: number | null;
  /** A save sent and not yet confirmed: if it landed, the next save is not a conflict with itself. */
  pendingSaveId: string | null;
  /** Counts the loads of a saved project into this store; the autosave does not write back what was just loaded (`useAutosave`). Not persisted. */
  loadSerial: number;
  /** What the user picked in the calculator, applied on top of every layout. */
  calculatorPicks: CalculatorPicks | null;
  styleId: StyleId;
  /** The five answers of the style test, when it was taken. */
  styleProfile: StyleProfile | null;
  /** The budget lines the person is not ordering — ticked off on the budget page (`lib/design/ticks`). */
  excluded: Tick[];
  /** Quantities the person set themselves on the budget, by line key; the sheet's own stay the original. */
  quantities: Quantities;
  budgetGel: number | null;
  plan: FloorPlan | null;
  floorPlanUrl: string | null;
  items: PlacedItem[];
  finishes: SurfaceFinish[];
  /** Sockets, switches and lights. */
  electrical: ElectricalPoint[];
  /** The custom wall decor, built in code and bought by its materials (`lib/design/decor`). */
  decor: DecorPiece[];
  /** How the flat was generated — the engine or the AI designer, with its notes and how many AI runs it has had. */
  generation: GenerationRecord | null;
  /** The kept versions of the flat, oldest first; the first is the existing house. */
  versions: DesignVersion[];
  /**
   * Whether `versions` holds the project's kept versions. They are megabytes at scale, so neither
   * the step page's payload nor the browser's copy carries them: the studio fetches them
   * (`loadDesignVersions`). Until they arrive the version actions do nothing and a save never
   * sends the empty placeholder over the saved ones. A new flat (generation, a new plan, the
   * empty start) has none to wait for.
   */
  versionsLoaded: boolean;
  /** Bumped by every change a person makes to the versions — what the autosave watches, not their arrival. */
  versionsSerial: number;
  /**
   * Room the camera is focused on — and the one room picked out on the 2D board, a click at a
   * time — or null for the whole flat.
   */
  focusRoomId: string | null;
  selectedItemId: string | null;
  selectedElement: ElementSelection;
  /** The half of a studio clicked on the board, so the inspector offers that half's type. Not persisted. */
  selectedRoomPart: { roomId: string; part: 0 | 1 } | null;
  /** An item just added from the catalogue, riding on the pointer until it is clicked down. */
  carryingItemId: string | null;
  /**
   * What Escape puts back, when the piece on the pointer is a *swap* that found no room where
   * the old one stood: the old piece, exactly as it was. Absent for a piece that was simply
   * added — giving that one up removes it.
   */
  carryRestore: PlacedItem | null;
  /** Walls, doors and windows are locked until the person unlocks them in the toolbar. */
  structureLocked: boolean;
  /** A piece copied with Ctrl+C, waiting for Ctrl+V. */
  clipboard: PlacedItem | null;
  /** Calculator picks arrived for a design that already exists; the studio applies them on entry. */
  pendingPicks: boolean;
  /**
   * The flat has been laid out: the journey is past the point of no return.
   *
   * Everything from the studio on stays editable, but the steps *before* it are closed —
   * the plan, the technical setup and the style all fed the layout, and going back to change
   * one of them would mean generating again over a flat somebody has since furnished by
   * hand. Starting over is a deliberate act (`resetFlow`), not a click on the step strip.
   */
  generated: boolean;
  /**
   * The flat was drawn in the calculator and carried into 3D (`startFromCalculator`): its plan
   * steps — the upload and the 2D board — are done there, so they are shut here.
   */
  planFromCalculator: boolean;
  /**
   * The eight steps of the journey: upload · draw the existing house · technical setup ·
   * style test · 3D design · materials & finishes · budget · find the team. Steps 5 and 6
   * are the same studio page with a different tool in hand.
   */
  step: StudioStep;
  /**
   * The step whose page was open last — where the project reopens (`lib/flow/resume`). `step`
   * is how far the journey got; this is where the person was. Saved with the project.
   */
  at: StudioStep | null;
  /** What the autosave is doing right now. Not persisted. */
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  /**
   * The server is laying the flat out (a generation job — `lib/api/designJob`): the autosave
   * writes nothing meanwhile, not even on leaving, because the job writes the design itself and
   * only over the revision it started from. Not persisted.
   */
  autosaveHeld: boolean;
  /** Undo/redo. Not persisted. */
  history: History<DesignSnapshot>;
  /**
   * Counts the times a *different* plan was taken in (upload, saved project, calculator);
   * edits to the same plan leave it alone. The 2D board refits its view when this changes
   * and nowhere else, so drawing a wall never recentres the drawing. Not persisted.
   */
  planSerial: number;
}

/** A store as it is made, and what `reset` goes back to. */
export const initial: DesignState = {
  mode: 'design_only',
  modeChosen: false,
  emptyStart: false,
  handedOver: false,
  homeState: null,
  projectId: null,
  baseRev: null,
  pendingSaveId: null,
  loadSerial: 0,
  calculatorPicks: null,
  styleId: 'scandinavian',
  styleProfile: null,
  excluded: [],
  quantities: {},
  budgetGel: null,
  plan: null,
  floorPlanUrl: null,
  items: [],
  finishes: [],
  electrical: [],
  decor: [],
  generation: null,
  versions: [],
  versionsLoaded: false,
  versionsSerial: 0,
  focusRoomId: null,
  selectedItemId: null,
  selectedElement: null,
  selectedRoomPart: null,
  carryingItemId: null,
  carryRestore: null,
  generated: false,
  planFromCalculator: false,
  structureLocked: true,
  clipboard: null,
  pendingPicks: false,
  step: 1,
  at: null,
  saveState: 'idle',
  autosaveHeld: false,
  history: emptyHistory(),
  planSerial: 0,
};
