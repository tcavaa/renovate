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
 */

import type { StudioStep } from '@/lib/design/steps';
import { round2 } from '@/lib/round';
import { projectScopedStore } from './projectScope';
import { create, type StateCreator, type StoreApi, type UseBoundStore } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { debouncedStorage } from '@/lib/flow/storage';
import { z } from 'zod';
import { historyGroup } from '@/lib/design/historyGroup';
import { decorPieceSchema, electricalPointSchema, floorPlanSchema, placedItemSchema, styleProfileSchema, surfaceFinishSchema, MAX_VERSIONS } from '@/lib/validations/design.schema';
import { decorContext, type AiProposal } from '@/lib/design/designer/aiProposal';
import { defaultFinishes, generateScene, keepChosen, keptClear, placeableOnly } from '@/lib/design/designer/generateScene';
import { reanchorDecor, withPlacement } from '@/lib/design/decor/resolve';
import { adoptHoused, carryCompanions, carryHoused, carryRiders, cabinetAtExtent, freeExtent, isKitchenLeg } from '@/lib/design/decor/housing';
import { joineryFace, joineryMaterial } from '@/lib/design/decor/joinery';
import type { DecorPlace } from '@/lib/design/decor/resize';
import { resizesFromMiddle } from '@/lib/design/decor/resize';
import { settleFitted, withFitted } from '@/lib/design/layout/fitted';
import { kitchenLeg, kitchenLegOf, radiatorObstacles, runFromCorner, runIntoCorner, KITCHEN_LEG_M, type KitchenCorner } from '@/lib/design/layout/kitchenCorner';
import { decorMaterialFrom } from '@/lib/design/decor/resolve';
import { slotTakes } from '@/lib/design/decor/families';
import { decorMaterialKind, isDecorMaterial } from '@/lib/design/decor/materials';
import { defaultFinish, finishFromProduct, styleFinish, withStyleFinishes } from '@/lib/design/finishes/surfaces';
import { randomSeed } from '@/lib/design/layout/random';
import { finishQuantity } from '@/lib/design/finishes/finishQuantity';
import { applyBoardPicks, applyFinishPicks, placeFurniturePicks, picksFromCalculator, type CalculatorPicks } from '@/lib/design/fromCalculator';
import { unplacedPicksOf } from '@/lib/design/layout/pickFit';
import type { HomeState, Room, RoomSplit, RoomType, SelectedProduct, WorkChoices } from '@/lib/calculator/types';
import { defaultSplit, personsSplit } from '@/lib/design/plan/studio';
import { divideAlongPartialWall, joinRoom, withPartialWallSeparators, withSplitRoomTypes, withoutWall } from '@/lib/design/plan/separators';
import { DEFAULT_CEILING_M } from '@/lib/calculator/constants';
import {
  DEFAULT_WALL_THICKNESS_M,
  deriveOpenings,
  pointInPolygon,
  polygonBounds,
  polygonCentroid,
  refreshRoom,
  toCounterClockwise,
  planFromCalculatorRooms,
} from '@/lib/design/plan/planGeometry';
import { applySwap, matchProducts, rehung, type CatalogProduct } from '@/lib/design/products/matcher';
import { isAutoRoomName, nextRoomName, withRoomNames } from '@/lib/design/plan/roomNames';
import { placeAdditional, roomsForPiece } from '@/lib/design/layout/autoLayout';
import { getArchetype } from '@/lib/design/products/catalog';
import { addOpening as addOpeningTo, mirrorHinge, mirrorSwing, moveOpening as moveOpeningIn, moveOpeningToWall as moveOpeningToWallIn, removeOpening as removeOpeningFrom, setOpeningProduct as setOpeningProductIn, setOpeningWall as setOpeningWallIn, twinOf, updateOpening as updateOpeningIn, withOpeningProducts, type WallTarget } from '@/lib/design/plan/openings';
import { addWalls, ensureWalls, moveNode as moveWallNodeIn, moveWallEnd as moveWallEndIn, offsetWall as offsetWallIn, offsetWallAlone as offsetWallAloneIn, planWallThickness, rebuildRooms, moveRooms as moveRoomsIn, roomCluster, resizeWall as resizeWallIn, updateWall as updateWallIn, wallsBoundingRoom, wallsForRectangle, withBounds } from '@/lib/design/plan/walls';
import { fittingClashes, fixtureCandidates, placeElectrical, reprojectElectrical, slideAlongWall, standardElectrical, suggestElectrical, withFixtureProduct, withFixtureProducts } from '@/lib/design/technical/electrical';
import { ELECTRICAL_KINDS, fixtureQuantity as fixtureQuantityOf } from '@/lib/design/technical/electrical';
import { technicalElevation, type TechnicalCheck } from '@/lib/design/technical/technical';
import { suggestTechnical as suggestTechnicalIn } from '@/lib/design/technical/autoTechnical';
import { suggestRadiators, withRadiatorProduct, withRadiatorProducts } from '@/lib/design/technical/radiators';
import { withEquipmentProduct, withEquipmentProducts } from '@/lib/design/technical/equipment';
import { KITCHEN_LENGTH_M, kitchenToWall, stretchedKitchen, withKitchenMaterial, withKitchenMaterials } from '@/lib/design/layout/kitchen';
import { withItemVariant } from '@/lib/design/products/variants';
import { emptyHistory, pushHistory, redoHistory, undoHistory, type History } from '@/lib/design/history';
import { fitSwapped, isPlacementValid } from '@/lib/design/layout/manipulate';
import { isBaseFinish } from '@/lib/design/finishes/zones';
import { cellPolygon, paintCell, paintPatch, paintSpan, patchInRange, type PaintTarget } from '@/lib/design/finishes/paint';
import { pruneQuantities, pruneTicks, tickedOff, toggleTick, withQuantity, type Quantities, type Tick } from '@/lib/design/budget/ticks';
import { defaultTrim, hasTrims, isTrimSurface, trimFromProduct } from '@/lib/design/finishes/trims';
import { openingWallArea, roomEdges } from '@/lib/design/plan/planGeometry';
import type {
  Beam,
  Column,
  DecorParams,
  DecorPlacement,
  DecorPiece,
  DecorMaterial,
  DecorSlot,
  DesignMode,
  DesignScene,
  DesignVersion,
  ElectricalKind,
  ElectricalPoint,
  FinishZone,
  FloorPlan,
  GenerationRecord,
  Opening,
  OpeningKind,
  PlacedItem,
  PlanRoom,
  StyleId,
  StyleProfile,
  SurfaceFinish,
  TechnicalKind,
  TechnicalPoint,
  Vec2,
  Wall,
} from '@/lib/design/types';
import { resizedShower } from '@/lib/design/layout/shower';
import { WC_BOX_HALF_M, underCeiling } from '@/lib/design/rules/rules';
import { withCeiling } from '@/lib/design/technical/ceiling';
import { boilerRoom, withBoilerCabinet } from '@/lib/design/technical/boilerCabinet';

/**
 * The eight steps of the journey: upload · draw the existing house · technical setup ·
 * style test · 3D design · materials & finishes · budget · find the team. Steps 5 and 6
 * are the same studio page with a different tool in hand.
 */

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

interface DesignState {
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

export interface DesignActions {
  setSaveState: (state: DesignState['saveState']) => void;
  /** Holds the autosave while the server generates the flat (`autosaveHeld`), or lets it go. */
  holdAutosave: (held: boolean) => void;
  setMode: (mode: DesignMode) => void;
  /** Chooses the empty start (see `emptyStart`): design only, and the studio opened on empty rooms. */
  chooseEmptyStart: () => void;
  setHandedOver: (handedOver: boolean) => void;
  /**
   * Opens the studio on the flat as drawn with nothing in it: no furniture, no fittings, the
   * style's ordinary finishes, no versions and an empty history — the journey's hinge, like
   * `generate`, so the steps before the studio close behind it.
   */
  startEmpty: () => void;
  setHomeState: (homeState: HomeState) => void;
  setProjectId: (id: number | null) => void;
  setAt: (step: StudioStep) => void;
  /** The calculator's picks this design applies (re-derived from the project's calculation when it is loaded). */
  setCalculatorPicks: (picks: CalculatorPicks | null) => void;
  /**
   * The calculator's drawing board as its project saved it (`projects.calculator_board`): the
   * plan, the image it was read from, and the finishes laid on it. Only used on the board
   * store; nothing else of a design is on a board.
   */
  openBoard: (input: { projectId: number; plan: FloorPlan | null; floorPlanUrl: string | null; finishes: SurfaceFinish[]; electrical?: ElectricalPoint[] }) => void;
  setStyle: (styleId: StyleId, catalog: CatalogProduct[]) => void;
  setStyleProfile: (profile: StyleProfile | null) => void;
  /** Puts one budget line in or out of the order; the budget and the checkout follow. */
  toggleExcluded: (tick: string, productId?: number | null) => void;
  /** Everything in, or a whole section out, in one go. */
  setExcluded: (ticks: Tick[]) => void;
  /** A whole store's lines (or a section's) in or out together — the "all" box at its head. */
  setLinesExcluded: (lines: Array<{ tick: string; productId?: number | null }>, excluded: boolean) => void;
  /** Sets one line's quantity; `null` — or the quantity the sheet worked out — lets go of the edit. */
  setQuantity: (tick: string, qty: number | null, original?: number) => void;
  /** Every tick and every quantity back to what the sheet worked out. */
  clearBudgetEdits: () => void;
  setBudget: (budgetGel: number | null, catalog: CatalogProduct[]) => void;
  /** A new plan — a new flat, a new project. Walls are derived when the plan has none. */
  setPlan: (plan: FloorPlan, floorPlanUrl?: string | null) => void;
  /** The same flat, edited: rooms that vanished lose their furniture, everything else stays. */
  updatePlan: (plan: FloorPlan) => void;
  setPlanDefaults: (patch: Partial<Pick<FloorPlan, 'wallThicknessM' | 'wallHeightM'>>) => void;
  updateRoom: (roomId: string, patch: Partial<PlanRoom>) => void;
  /** Rescales a room's outline to the given bounding size, keeping its shape and corner. */
  resizeRoom: (roomId: string, widthM: number, depthM: number) => void;
  /** Adds a plain rectangular room beside the flat — the manual fallback when parsing misses one. */
  addRoom: (name: string) => void;
  /** Four walls around a drawn rectangle; the room inside is exactly the rectangle. Returns its id. */
  addRectangleRoom: (rect: { x: number; z: number; width: number; depth: number }, type?: RoomType, name?: string) => string | null;
  removeRoom: (roomId: string) => void;
  /**
   * Moves rooms bodily — with every room joined to them by a wall (`roomCluster`), since
   * nothing is pulled apart — along with their walls, furniture, fittings, technical points and
   * painted zones. The board's room drag.
   */
  moveRooms: (roomIds: string[], delta: Vec2) => void;
  // --- walls, columns, beams ---
  setWalls: (walls: Wall[]) => void;
  addWall: (wall: Omit<Wall, 'id' | 'origin'> & { origin?: Wall['origin'] }) => string;
  /** Slides a wall sideways; the walls that meet it follow, unless `alone` (the Shift drag) leaves them where they are. */
  offsetWall: (wallId: string, distance: number, alone?: boolean) => void;
  /** Moves a junction and every wall end on it — or, with `onlyWallId` (the Shift drag), that one wall's end alone. */
  moveWallNode: (from: Vec2, to: Vec2, onlyWallId?: string | null) => void;
  updateWall: (wallId: string, patch: Partial<Pick<Wall, 'thicknessM' | 'heightM' | 'material' | 'locked' | 'built'>>) => void;
  /** The same change to several walls at once (a Shift-click selection), one step of history. */
  updateWalls: (wallIds: string[], patch: Partial<Pick<Wall, 'thicknessM' | 'heightM' | 'material' | 'locked' | 'built'>>) => void;
  /** Stretches a wall to a typed length, its far end (and whatever meets it) following. */
  resizeWall: (wallId: string, lengthM: number) => void;
  removeWall: (wallId: string) => void;
  removeWalls: (wallIds: string[]) => void;
  addColumn: (position: Vec2, size?: Partial<Pick<Column, 'widthM' | 'depthM' | 'heightM' | 'material'>>) => string;
  updateColumn: (id: string, patch: Partial<Omit<Column, 'id'>>) => void;
  removeColumn: (id: string) => void;
  addBeam: (a: Vec2, b: Vec2, size?: Partial<Pick<Beam, 'widthM' | 'depthM' | 'elevationM' | 'material'>>) => string;
  updateBeam: (id: string, patch: Partial<Omit<Beam, 'id'>>) => void;
  removeBeam: (id: string) => void;
  // --- technical ---
  addTechnicalPoint: (kind: TechnicalKind, position: Vec2, roomId?: string | null) => string;
  updateTechnicalPoint: (id: string, patch: Partial<Omit<TechnicalPoint, 'id'>>) => void;
  removeTechnicalPoint: (id: string) => void;
  /** The real product a radiator is (null: back to the estimate). */
  setRadiatorProduct: (id: string, product: CatalogProduct | null) => void;
  /** Gives every radiator without a product the catalogue's best, and re-counts the sections of the rest — no history entry. */
  ensureRadiatorProducts: (catalog: CatalogProduct[]) => void;
  /** The real product a panel, a boiler, an air conditioner, a hood or fan, a floor drain is (null: back to the estimate). */
  setEquipmentProduct: (id: string, product: CatalogProduct | null) => void;
  /** A boiler's ventilated cabinet in another of the joiner's materials, or none (`lib/design/boilerCabinet`). */
  setBoilerCabinet: (id: string, material: CatalogProduct | null) => void;
  /**
   * Gives every equipment point without a product — or with one of another kind than its room
   * calls for now, an extractor moved into the kitchen — the catalogue's best (`withEquipmentProducts`).
   * No history entry.
   */
  ensureEquipmentProducts: (catalog: CatalogProduct[]) => void;
  /**
   * The technical setup's one button, as one step of history: the points the plan implies —
   * water, waste, drains, gas, the panel, the extractors, the air conditioners, one boiler
   * (`suggestTechnical`) — then a radiator under the windows of every heated room that has none
   * (`suggestRadiators`), with the catalogue each a product at once. Returns how many of each went in.
   */
  placeTechnical: (catalog?: CatalogProduct[]) => { points: number; radiators: number };
  setWorks: (works: string[]) => void;
  /** What the flat already has, so the budget leaves it out (`lib/design/existing`). */
  setExisting: (keys: string[]) => void;
  /** Laminate or parquet, plasterboard or a stretch ceiling — how the budget prices those two works. */
  setWorkChoices: (choices: Partial<WorkChoices>) => void;
  /** The technical step's checks (`TECHNICAL_CHECKS`) the person has looked at; stored on the plan. */
  markTechnicalChecked: (keys: TechnicalCheck[]) => void;
  // --- electrical ---
  /** Sockets, switches and lights from the furniture; with the catalogue, each becomes a product. */
  suggestElectrical: (catalog?: CatalogProduct[]) => void;
  /**
   * Everything the standards place on a plan with no furniture, as one step of history: the
   * technical points (`suggestTechnical`), a radiator under the windows of every heated room
   * (`suggestRadiators`) and each room's standard fittings (`standardElectrical`) — the
   * calculator's automatic placement. With the catalogue each is a product. Returns what went in.
   */
  placeByStandards: (catalog?: CatalogProduct[]) => { technical: number; radiators: number; electrical: number };
  /** Gives every door, window, radiator, piece of equipment and fitting without a product the catalogue's best — no history entry (the calculator's board, priced like a design). */
  ensureBoardProducts: (catalog: CatalogProduct[]) => void;
  addElectricalPoint: (kind: ElectricalKind, position: Vec2, roomId: string, catalog?: CatalogProduct[]) => string | null;
  updateElectricalPoint: (id: string, patch: Partial<Omit<ElectricalPoint, 'id'>>) => void;
  /** Another kind of fitting: the usual height for it, and a product of that kind when the catalogue has one. */
  changeElectricalKind: (id: string, kind: ElectricalKind, catalog?: CatalogProduct[]) => void;
  /** The real product this fitting is (null: back to the estimate). */
  setElectricalProduct: (id: string, product: CatalogProduct | null) => void;
  /** Gives every fitting without a product the catalogue's best of its kind, and re-counts the rest (`withFixtureProducts`) — no history entry. */
  ensureFixtureProducts: (catalog: CatalogProduct[]) => void;
  moveElectricalPoint: (id: string, position: Vec2) => void;
  /** Slides a wall-mounted point along its wall to `t` (0..1 of the edge); the height stays. */
  slideElectricalPoint: (id: string, t: number) => void;
  removeElectricalPoint: (id: string) => void;
  clearElectrical: () => void;
  // --- furniture ---
  /**
   * Runs the layout engine and fills every slot from the catalogue (`generateScene`, from `seed`,
   * a fresh one by default). With the AI designer's proposal (`lib/design/aiProposal`), its product
   * picks, finishes and decor are taken where they fit; without one — no key, an error, a bad
   * answer — the engine's own draw, as always. The designer's flat is laid out on the server
   * (`lib/api/designJob`), by the same function.
   */
  generate: (catalog: CatalogProduct[], proposal?: AiProposal | null, seed?: number) => void;
  /** A decor slot's material (null takes an optional slot's material away); a colour where the material takes one. */
  setDecorMaterial: (id: string, slot: DecorSlot, product: CatalogProduct | null) => void;
  setDecorColor: (id: string, slot: DecorSlot, colorHex: string | null) => void;
  /** A decor piece's knobs: its light line, slat gap, niche count… */
  setDecorParams: (id: string, patch: DecorParams) => void;
  /**
   * A decor piece resized by hand — its arrows in 3D or its card's sizes (`lib/design/decor/resize`).
   * Joinery is resized section by section and stops at what stands beside it; what stands in it goes
   * with it (`lib/design/decor/housing`). False when it would not fit.
   */
  setDecorExtent: (id: string, extent: Pick<DecorPiece, 'span' | 'height'>) => boolean;
  /**
   * A decor piece fitted again over the low joinery on its wall — floor to ceiling behind it, above
   * it, at its own height or beside it (`withPlacement`, Nini's decision 8). False when it cannot be fitted so.
   */
  setDecorPlacement: (id: string, placement: DecorPlacement) => boolean;
  /** A decor piece moved by hand: slid along its wall, up it, or onto another wall of its room. False when joinery has no room there. */
  moveDecor: (id: string, place: DecorPlace) => boolean;
  removeDecor: (id: string) => void;
  /**
   * What is built for a piece of furniture, added from its card: a washing machine's column, a
   * basin's vanity, a WC's box, a bath's enclosure, a shower's glass (`lib/design/fitted`). With the
   * catalogue the joinery is made in the joiner's material. False when there is no wall or room for it.
   */
  addFitted: (itemId: string, catalog?: CatalogProduct[]) => boolean;
  /**
   * A made-to-measure kitchen run turned round a corner (an L-shaped kitchen) at one of its ends,
   * or made straight again (`null`) — `lib/design/kitchenCorner`. False when that corner has no room.
   */
  setKitchenCorner: (itemId: string, corner: KitchenCorner | null) => boolean;
  /** The length of a kitchen run's corner leg, metres; false when its wall has no room for it. */
  setKitchenLegLength: (itemId: string, lengthM: number) => boolean;
  /**
   * Empties the flat and leaves the flat: every piece of furniture, every fitting and every
   * chosen finish goes, the walls, doors, windows and technical points stay. The starting
   * point for designing a home from nothing rather than editing what the engine proposed.
   */
  clearDesign: () => void;
  /**
   * Carries a project's calculation into its 3D design: its rooms (its drawing when it has
   * one), its home state, and its product and furniture picks.
   *
   * A design the project already has is *kept* — its plan, its furniture, its fittings, its
   * versions, however its rooms have been changed since — and the calculation's picks are put
   * into it (`pendingPicks`, applied by the studio; a design not laid out yet applies them when
   * it is generated). Only an empty design is laid out from the calculation, landing on the
   * style step. Returns where to go: the studio, the style step, or wherever the design was left.
   */
  startFromCalculator: (input: {
    rooms: Room[];
    homeState: HomeState;
    selectedProducts: Record<string, SelectedProduct>;
    selectedFurniture: Record<string, SelectedProduct[]>;
    /** The project, whose design this is. */
    projectId: number;
    /** The calculator's own drawing, which is the one the person has just been editing — dressed in its picks (`boardWithPicks`). */
    plan?: FloorPlan | null;
    /** The fittings on that drawing, as the calculation priced them. */
    electrical?: ElectricalPoint[];
    floorPlanUrl?: string | null;
    /** Laminate or parquet, plasterboard or a stretch ceiling, as the calculator priced them. */
    choices?: Partial<WorkChoices>;
  }) => 'studio' | 'style' | 'resume';
  /** Puts pending calculator picks into the existing design without re-laying it out. */
  applyPendingPicks: (catalog: CatalogProduct[]) => void;
  /** Reopens a saved design project in the studio exactly as it was saved. */
  openSaved: (input: { projectId?: number | null; plan: FloorPlan; scene: DesignScene; floorPlanUrl: string | null; homeState: HomeState | null }) => void;
  /**
   * Gives rooms a floor or wall finish, a skirting board or a cornice; null returns them to
   * the style's own — for a floor or walls the product the style's look is, when `catalog`
   * has it (`styleFinish`).
   */
  setFinish: (roomIds: string[], surface: 'floor' | 'wall' | 'skirting' | 'cornice', product: CatalogProduct | null, catalog?: CatalogProduct[]) => void;
  /** Paints one floor tile or one strip of one wall (`lib/design/paint`); null is the eraser. */
  paintSurface: (target: PaintTarget, product: CatalogProduct | null) => void;
  /** Takes everything painted on part of a surface off again — single walls, strips, zones, tiles — so the room's base shows. */
  clearPartialFinishes: (roomId: string, surface: 'floor' | 'wall') => void;
  /** One wall of a room; null removes the wall's own finish so the room's base shows again. */
  setWallFinish: (roomId: string, wallIndex: number, product: CatalogProduct | null) => void;
  /** A patch of a room's floor with its own finish (or none yet, to be picked). Returns the zone id. */
  addFinishZone: (roomId: string, zone: FinishZone, product: CatalogProduct | null) => string;
  updateFinishZone: (roomId: string, zoneId: string, patch: { zone?: FinishZone; product?: CatalogProduct | null }) => void;
  removeFinishZone: (roomId: string, zoneId: string) => void;
  /**
   * Gives a placed piece another product. When the new one fits where the old one stood — as
   * it is, or pushed back flush against its wall, which is all a deeper sofa usually needs —
   * it takes its place. When it does not, it is handed to the pointer (`carry`, the 3D view)
   * for the person to find it a place; Escape puts the old piece back. Returns which happened.
   */
  swapProduct: (itemId: string, product: CatalogProduct, options?: { carry?: boolean }) => 'swapped' | 'carrying' | null;
  /**
   * Puts one more product into a room: the layout engine finds it a spot among what is
   * already there. Returns the new item's id, or null when the room has no room for it.
   */
  addItem: (product: CatalogProduct, roomId: string, catalog?: CatalogProduct[]) => string | null;
  /**
   * Adds a product and hands it to the pointer: the viewer moves it with the mouse, R turns
   * it, a click sets it down where it fits, Escape (`cancelCarry`) removes it again. With no
   * room (the whole flat) it starts in the first room that has space, largest first.
   */
  /** With `pickedFor`, a calculator pick placed by hand (the studio's picks list): it is the pick, for the room it was picked for (`PlacedItem.pickedFor`). */
  beginAdd: (product: CatalogProduct, roomId: string | null, pickedFor?: string | null) => string | null;
  /** The piece on the pointer was set down; with the catalogue, what is built for it is made in the joiner's material. */
  finishCarry: (catalog?: CatalogProduct[]) => void;
  cancelCarry: () => void;
  /** With the catalogue, the new door or window is the best product of its kind at once. */
  addOpening: (roomId: string, kind: OpeningKind, wallIndex?: number | null, catalog?: CatalogProduct[]) => string | null;
  /** A door or window dragged in from the palette onto a wall. Returns the new id, or null when refused. */
  dropOpening: (kind: OpeningKind, target: WallTarget, catalog?: CatalogProduct[]) => string | null;
  /**
   * A railing drawn along a balcony's outer wall, `widthM` long and centred at `target.t`.
   * Returns its id, or null when no railing may stand there (`railingFits`).
   */
  addRailing: (target: WallTarget, widthM: number) => string | null;
  moveOpening: (roomId: string, openingId: string, t: number) => void;
  /** Puts an opening down on any wall of any room. Returns its id afterwards (new when it changed wall), or null when refused. */
  moveOpeningToWall: (roomId: string, openingId: string, target: WallTarget) => string | null;
  /** A change of kind takes a product of the new kind from the catalogue, when given. */
  updateOpening: (roomId: string, openingId: string, patch: Partial<Pick<Opening, 'widthM' | 'heightM' | 'sillM' | 'kind' | 'material' | 'hinge' | 'swing' | 'openAngleDeg' | 'locked'>>, catalog?: CatalogProduct[]) => void;
  /** The real product this door or window is (null: back to the estimate); the twin half follows. */
  setOpeningProduct: (roomId: string, openingId: string, product: CatalogProduct | null) => void;
  /** Gives every door and window without a product the catalogue's best one — no history entry; the studio calls it once the catalogue is in. */
  ensureOpeningProducts: (catalog: CatalogProduct[]) => void;
  /**
   * Every room's floor and walls as the products the studio shows, where the catalogue has
   * them (`withStyleFinishes`): a design laid out before the style's finishes were products,
   * a room drawn or retyped since, the empty start. Not a step of the history.
   */
  ensureFinishProducts: (catalog: CatalogProduct[]) => void;
  setOpeningWall: (roomId: string, openingId: string, wallIndex: number) => void;
  removeOpening: (roomId: string, openingId: string) => void;
  /** Commits a drag. The room may change if the item was dragged into a neighbour. */
  /** Moves a piece; `roomId` when it changed rooms, `elevationM` when a wall-hung piece was hung at a height. */
  placeItem: (itemId: string, position: Vec2, rotation: number, roomId?: string, elevationM?: number) => void;
  removeItem: (itemId: string) => void;
  /** Flips a piece across its own facing axis. */
  mirrorItem: (itemId: string) => void;
  lockItem: (itemId: string, locked: boolean) => void;
  /** The material a made-to-measure kitchen piece is made in, the kitchen maker's product priced per m² of façade (null: back to the estimate). */
  setKitchenMaterial: (itemId: string, product: CatalogProduct | null) => void;
  /** A piece in one of its product's material variants, or in the product's own look (`null`) — `lib/design/variants`. */
  setItemVariant: (itemId: string, product: CatalogProduct, variantId: string | null) => void;
  /** A made-to-measure kitchen made `widthM` long along its wall; false when at that length it would not fit (`stretchedKitchen`). */
  setKitchenLength: (itemId: string, widthM: number) => boolean;
  /** A shower's tray (width, depth) and glass (thickness, height), resized on its card (`lib/design/shower`). */
  setShowerSize: (itemId: string, change: { widthM?: number; depthM?: number; glassThicknessM?: number; glassHeightM?: number }) => void;
  /** A made-to-measure kitchen stretched as far along its wall as the room and its neighbours let it; false when it cannot grow. */
  stretchKitchenToWall: (itemId: string) => boolean;
  /** Gives every made-to-measure piece without a material the style's, and buys the rest again for the façade they have now — no history entry. */
  ensureKitchenMaterials: (catalog: CatalogProduct[]) => void;
  /**
   * A copy of the piece. With `carry` (the 3D view and the 2D board) it rides on the pointer
   * from the free spot beside the original until it is set down (`finishCarry`) or given up
   * (`cancelCarry`); without, it is put down beside the original. Returns the new id.
   */
  duplicateItem: (itemId: string, options?: { carry?: boolean }) => string | null;
  copyItem: (itemId: string) => void;
  /** Pastes the clipboard into the focused room (or the copy's own). Returns the new id. */
  pasteItem: (roomId?: string | null) => string | null;
  setFocusRoom: (roomId: string | null) => void;
  selectItem: (itemId: string | null) => void;
  selectElement: (selection: ElementSelection) => void;
  selectRoomPart: (roomId: string, part: 0 | 1 | null) => void;
  /** A studio's dividing line moved, turned, or its parts given other types (`lib/design/studio`). */
  splitRoom: (roomId: string, split: RoomSplit) => void;
  /**
   * A room joined with the rooms across its room separators and kept whole against a partial
   * wall standing in it (`true`), or divided in two along that partial wall by a separator
   * (`false`) — the choice on its card (`lib/design/separators`).
   */
  setRoomWhole: (roomId: string, whole: boolean) => void;
  setStructureLocked: (locked: boolean) => void;
  // --- history and versions ---
  undo: () => void;
  redo: () => void;
  /**
   * The studio's baseline, kept once per project: version 01 is the flat as the studio
   * first found it, furniture and all, and the undo history starts from there.
   */
  ensureExistingVersion: (name: string) => void;
  /** Keeps the flat as it is now, under a name. */
  saveVersion: (name: string, kind?: DesignVersion['kind']) => string;
  /** Goes back to a kept version; the present is kept as a version first so nothing is lost. */
  restoreVersion: (versionId: string, keepCurrentAs: string) => void;
  renameVersion: (versionId: string, name: string) => void;
  deleteVersion: (versionId: string) => void;
  /** The project's kept versions arrived from the server (ignored once they are here, or after a reset made them new). */
  receiveVersions: (projectId: number, versions: DesignVersion[]) => void;
  setStep: (step: StudioStep) => void;
  reset: () => void;
  scene: () => DesignScene;
}

/** Bump when the persisted shape changes — see the Persistence section at the bottom. */
/**
 * The browser copy's format. A copy of another version is discarded — the server's row opens
 * instead (no compatibility with older app versions is kept: there is no real data yet). 3: the
 * kept versions left the copy.
 */
const PERSIST_VERSION = 3;

const initial: DesignState = {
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

const uid = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

export type DesignStore = DesignState & DesignActions;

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
      /** Applies a change after recording the present, so it can be undone. */
      /** The slider group (`lib/design/historyGroup`) whose first commit was recorded. */
      let recordedGroup: number | null = null;
      const commit = (recipe: (s: DesignState & DesignActions) => Partial<DesignState> | null) =>
        set((s) => {
          const next = recipe(s);
          if (!next) return s;
          // The rest of a slider drag applies without a step of its own: the drag is one undo.
          const group = historyGroup();
          if (group != null && group === recordedGroup) return next;
          recordedGroup = group;
          return { ...next, history: pushHistory(s.history, beforeCarry(s)) };
        });

      /** A plan edit that changed the rooms: prune what belonged to rooms that are gone, re-home the rest. */
      const reconcile = (s: DesignState, drawn: FloorPlan): Partial<DesignState> => {
        // A partial wall standing in a living room or a kitchen is carried on across it by a room
        // separator, which follows the wall and goes with it (`withPartialWallSeparators`); a
        // room a separator cuts off takes its type from the one it came out of.
        const edited = withSplitRoomTypes(s.plan?.rooms ?? [], withPartialWallSeparators(drawn));
        // Whatever the edit did to the rooms — one drawn, one taken away, two merged — the names
        // the app gave are dealt again: a kind with one room has no number, a kind with several
        // is numbered 1…n (`withRoomNames`). A plan already dealt comes back as it was.
        const named = withRoomNames(edited.rooms);
        const plan = named === edited.rooms ? edited : { ...edited, rooms: named };
        const rooms = new Set(plan.rooms.map((r) => r.id));
        const items = s.items.flatMap((item) => {
          if (rooms.has(item.roomId)) return [item];
          // Its room merged into a neighbour: the piece stays where it stands if a room is there.
          const home = plan.rooms.find((r) => pointInPolygon(item.position, r.polygon));
          return home ? [{ ...item, roomId: home.id }] : [];
        });
        const finishes = fitToPlan(keepChosen(defaultFinishes(plan, s.styleId), s.finishes.filter((f) => rooms.has(f.roomId))), plan);
        const electrical = reprojectElectrical(
          s.electrical.filter((p) => rooms.has(p.roomId)),
          plan
        );
        // A decor piece goes with its room; one on a wall that moved is fitted again where it is drawn.
        const decor = s.decor.some((d) => !rooms.has(d.roomId)) ? s.decor.filter((d) => rooms.has(d.roomId)) : s.decor;
        return {
          plan,
          items,
          finishes,
          electrical,
          decor,
          focusRoomId: s.focusRoomId && rooms.has(s.focusRoomId) ? s.focusRoomId : null,
          selectedItemId: s.selectedItemId && items.some((i) => i.id === s.selectedItemId) ? s.selectedItemId : null,
        };
      };

      const withWalls = (s: DesignState, walls: Wall[]): Partial<DesignState> | null => {
        if (!s.plan) return null;
        return reconcile(s, rebuildRooms(s.plan, walls));
      };

      return {
        ...initial,
        setSaveState: (saveState) => set({ saveState }),
        holdAutosave: (autosaveHeld) => set({ autosaveHeld }),

        // Renovation needs a starting state to price from; white frame is the common case.
        // A renovation's home state is the person's to choose (step 1 asks before going on): none
        // is picked for them.
        setMode: (mode) => set({ mode, modeChosen: true, emptyStart: false }),
        chooseEmptyStart: () => set({ mode: 'design_only', modeChosen: true, emptyStart: true }),
        setHandedOver: (handedOver) => set((s) => (s.handedOver === handedOver ? s : { handedOver })),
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
        toggleExcluded: (tick, productId) => set((s) => ({ excluded: toggleTick(s.excluded, tick, productId) })),
        setExcluded: (excluded) => set({ excluded: [...new Set(excluded)] }),
        setLinesExcluded: (lines, excluded) =>
          set((s) => {
            // Out: add each line's own key. In: take it out, and any product-wide entry from
            // an older scene that was holding it out too.
            const isOut = tickedOff(s.excluded);
            if (excluded) return { excluded: [...s.excluded, ...lines.filter((l) => !isOut(l.tick, l.productId)).map((l) => l.tick)] };
            const ticks = new Set<Tick>(lines.map((l) => l.tick));
            for (const l of lines) if (l.productId != null) ticks.add(l.productId);
            return { excluded: s.excluded.filter((t) => !ticks.has(t)) };
          }),
        setQuantity: (tick, qty, original) => set((s) => ({ quantities: withQuantity(s.quantities, tick, qty, original) })),
        clearBudgetEdits: () => set({ excluded: [], quantities: {} }),

        setBudget: (budgetGel, catalog) => {
          const { items, styleId, plan } = get();
          set({ budgetGel });
          if (items.length === 0 || catalog.length === 0) return;
          set({ items: placeableOnly(matchProducts(items, catalog, { styleId, budgetGel, rooms: plan?.rooms })) });
        },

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

        updateRoom: (roomId, patch) =>
          commit((s) => {
            if (!s.plan) return null;
            const room = s.plan.rooms.find((r) => r.id === roomId);
            const rooms = s.plan.rooms.map((r) => (r.id === roomId ? withStudioLine({ ...r, ...patch }) : r));
            // A room of another type now: the kind it left and the kind it joined are numbered
            // again. Only then — a name being typed must not be renumbered under the cursor.
            const retyped = !!room && patch.type !== undefined && patch.type !== room.type;
            return { plan: { ...s.plan, rooms: retyped ? withRoomNames(rooms) : rooms } };
          }),

        resizeRoom: (roomId, widthM, depthM) =>
          commit((s) => {
            if (!s.plan) return null;
            const room = s.plan.rooms.find((r) => r.id === roomId);
            if (!room) return null;
            const bounds = polygonBounds(room.polygon);

            // A plan built from walls resizes by moving the room's far walls, so the drawing
            // stays joined up; a plan without walls scales the outline as before.
            if (s.plan.walls && s.plan.walls.length > 0 && room.wallIds) {
              let walls = s.plan.walls;
              const dx = widthM - bounds.width;
              const dz = depthM - bounds.depth;
              const moveSide = (pick: (p: Vec2) => boolean, delta: number, axis: 'x' | 'z') => {
                const done = new Set<string>();
                room.polygon.forEach((p, i) => {
                  const q = room.polygon[(i + 1) % room.polygon.length];
                  if (!pick(p) || !pick(q)) return;
                  const wallId = room.wallIds?.[i];
                  if (!wallId || done.has(wallId)) return;
                  done.add(wallId);
                  const wall = walls.find((w) => w.id === wallId);
                  if (!wall) return;
                  // The wall's normal may point either way; move it along the axis asked for.
                  const dir = { x: wall.b.x - wall.a.x, z: wall.b.z - wall.a.z };
                  const normal = { x: -dir.z, z: dir.x };
                  const sign = axis === 'x' ? Math.sign(normal.x) || 1 : Math.sign(normal.z) || 1;
                  walls = offsetWallIn(walls, wallId, delta * sign);
                });
              };
              if (Math.abs(dx) > 0.001) moveSide((p) => Math.abs(p.x - bounds.maxX) < 1e-6, dx, 'x');
              if (Math.abs(dz) > 0.001) moveSide((p) => Math.abs(p.z - bounds.maxZ) < 1e-6, dz, 'z');
              // Its size is the person's now, not the reader's doubt.
              const rooms = s.plan.rooms.map((r) => (r.id === roomId ? { ...r, lowConfidence: undefined } : r));
              return withWalls({ ...s, plan: { ...s.plan, rooms } }, walls);
            }

            const scaleX = bounds.width > 0.01 ? widthM / bounds.width : 1;
            const scaleZ = bounds.depth > 0.01 ? depthM / bounds.depth : 1;
            const resized = refreshRoom({
              ...room,
              lowConfidence: undefined,
              polygon: room.polygon.map((p) => ({
                x: bounds.minX + (p.x - bounds.minX) * scaleX,
                z: bounds.minZ + (p.z - bounds.minZ) * scaleZ,
              })),
            });
            // Copies: `deriveOpenings` rewrites each room's openings in place, and the rooms as they
            // were are the undo history's.
            const rooms = s.plan.rooms.map((r) => (r.id === roomId ? resized : { ...r }));
            deriveOpenings(rooms, s.plan.wallThicknessM);
            return {
              plan: withBounds({ ...s.plan, rooms }),
              // The old layout was measured against the old outline.
              items: s.items.filter((i) => i.roomId !== roomId),
            };
          }),

        addRoom: (name) =>
          commit((s) => {
            const wallThicknessM = s.plan?.wallThicknessM ?? DEFAULT_WALL_THICKNESS_M;
            const existing = s.plan?.rooms ?? [];
            // Drop it just clear of everything else, so it never lands on top of a parsed room.
            const right = existing.length ? Math.max(...existing.flatMap((r) => r.polygon.map((p) => p.x))) + wallThicknessM + 0.4 : 0;
            const top = existing.length ? Math.min(...existing.flatMap((r) => r.polygon.map((p) => p.z))) : 0;
            const base: FloorPlan = s.plan ?? { rooms: [], metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', imageUrl: null, wallThicknessM, walls: [] };
            const walls = addWalls(base.walls ?? [], wallsForRectangle({ x: right, z: top, width: 4, depth: 3 }, wallThicknessM, 'user'));
            const plan = rebuildRooms(base, walls);
            const room = plan.rooms.find((r) => !existing.some((e) => e.id === r.id));
            const rooms = room ? plan.rooms.map((r) => (r.id === room.id ? { ...r, name, type: 'bedroom' as RoomType, origin: 'user' as const } : r)) : plan.rooms;
            return reconcile(s, { ...plan, rooms });
          }),

        addRectangleRoom: (rect, type, name) => {
          let created: string | null = null;
          commit((s) => {
            const wallThicknessM = s.plan?.wallThicknessM ?? DEFAULT_WALL_THICKNESS_M;
            const base: FloorPlan = s.plan ?? { rooms: [], metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', imageUrl: null, wallThicknessM, walls: [] };
            const before = new Set(base.rooms.map((r) => r.id));
            const walls = addWalls(base.walls ?? [], wallsForRectangle(rect, wallThicknessM, 'user'));
            const plan = rebuildRooms(base, walls);
            const centre = { x: rect.x + rect.width / 2, z: rect.z + rect.depth / 2 };
            const room = plan.rooms.find((r) => !before.has(r.id) && pointInPolygon(centre, r.polygon)) ?? plan.rooms.find((r) => !before.has(r.id));
            if (room) {
              created = room.id;
              const roomType = type ?? room.type;
              const roomName = name ?? (isAutoRoomName(room.name) ? nextRoomName(plan.rooms, roomType, room.id) : room.name);
              plan.rooms = plan.rooms.map((r) => (r.id === room.id ? { ...r, type: roomType, name: roomName, heightM: base.wallHeightM ?? base.rooms[0]?.heightM ?? DEFAULT_CEILING_M, origin: 'user' as const } : r));
            }
            return reconcile(s, plan);
          });
          return created;
        },

        moveRooms: (roomIds, delta) =>
          commit((s) => {
            if (!s.plan) return null;
            const plan = moveRoomsIn(s.plan, roomIds, delta);
            if (plan === s.plan) return null;
            // Rooms with a wall in common travel as one body, so what travels is the cluster —
            // the same one the walls were moved for — not just the rooms that were grabbed.
            const moving = new Set(roomCluster(s.plan, roomIds));
            // To the millimetre, like the walls: a room snapped onto its neighbour travels by
            // whatever closes the gap exactly, which is not always a whole centimetre, and a
            // sofa rounded differently from the wall it stands against ends up inside it.
            const shift = (p: Vec2): Vec2 => ({ x: Math.round((p.x + delta.x) * 1000) / 1000, z: Math.round((p.z + delta.z) * 1000) / 1000 });
            // Everything standing in a room travels with it: the furniture, the fittings on
            // its walls, the technical points, and whatever was painted on its floor.
            const withTechnical: FloorPlan = plan.technical
              ? { ...plan, technical: { ...plan.technical, points: plan.technical.points.map((p) => (p.roomId && moving.has(p.roomId) ? { ...p, position: shift(p.position) } : p)) } }
              : plan;
            const travelled: DesignState = {
              ...s,
              items: s.items.map((i) => (moving.has(i.roomId) ? { ...i, position: shift(i.position) } : i)),
              electrical: s.electrical.map((p) => (moving.has(p.roomId) ? { ...p, position: shift(p.position) } : p)),
              finishes: s.finishes.map((f) => (f.zone && moving.has(f.roomId) ? { ...f, zone: { ...f.zone, polygon: f.zone.polygon.map(shift) } } : f)),
            };
            return reconcile(travelled, withTechnical);
          }),

        removeRoom: (roomId) =>
          commit((s) => {
            if (!s.plan) return null;
            const room = s.plan.rooms.find((r) => r.id === roomId);
            if (!room) return null;
            // Take away the walls only this room used; a shared wall stays for its neighbour.
            // Asked of the geometry, like a move: `wallIds` names one wall per edge, and a side
            // a neighbour covers half of is two walls — the unnamed half used to be left
            // standing as a stub where the room had been.
            const walls = s.plan.walls ?? [];
            if (walls.length > 0 && room.wallIds) {
              const shared = new Set(s.plan.rooms.filter((r) => r.id !== roomId).flatMap((r) => [...wallsBoundingRoom(walls, r)]));
              const gone = new Set([...wallsBoundingRoom(walls, room)].filter((id) => !shared.has(id)));
              const kept = walls.filter((w) => !gone.has(w.id));
              const plan = rebuildRooms(s.plan, kept);
              // The room's area may now be a bounded face again (fully shared walls): drop it explicitly.
              plan.rooms = plan.rooms.filter((r) => r.id !== roomId);
              return reconcile(s, plan);
            }
            return reconcile(s, withBounds({ ...s.plan, rooms: s.plan.rooms.filter((r) => r.id !== roomId) }));
          }),

        // --- walls, columns, beams ---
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

        // --- technical ---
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

        // --- electrical ---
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
        ensureBoardProducts: (catalog) => {
          const { plan, electrical, styleId, items } = get();
          if (!plan || catalog.length === 0) return;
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

        // --- custom decor ---
        setDecorMaterial: (id, slot, product) =>
          commit((s) => {
            const piece = s.decor.find((d) => d.id === id);
            if (!piece) return null;
            if (product && !(isDecorMaterial(product) && slotTakes(piece.family, slot, decorMaterialKind(product)))) return null;
            const { [slot]: current, ...rest } = piece.materials;
            // A new material keeps the colour the person gave the slot when it takes one too.
            const materials = product ? { ...rest, [slot]: decorMaterialFrom(product, current?.colorHex ?? null) } : rest;
            return { decor: s.decor.map((d) => (d.id === id ? { ...d, materials, origin: 'studio' as const } : d)) };
          }),
        setDecorColor: (id, slot, colorHex) =>
          commit((s) => {
            const piece = s.decor.find((d) => d.id === id);
            const material = piece?.materials[slot];
            if (!piece || !material || (colorHex && !material.specs?.tintable)) return null;
            const next = { ...material, colorHex: colorHex ?? null };
            return { decor: s.decor.map((d) => (d.id === id ? { ...d, materials: { ...d.materials, [slot]: next }, origin: 'studio' as const } : d)) };
          }),
        setDecorParams: (id, patch) =>
          commit((s) => {
            if (!s.decor.some((d) => d.id === id)) return null;
            // A WC's box to the ceiling runs as high as the room lets it; half height, to its shelf.
            const height = (d: DecorPiece) => (d.family === 'box' && patch.full !== undefined ? { height: { from: 0, to: patch.full ? 20 : WC_BOX_HALF_M } } : {});
            return { decor: s.decor.map((d) => (d.id === id ? { ...d, params: { ...d.params, ...patch }, ...height(d), origin: 'studio' as const } : d)) };
          }),
        setDecorExtent: (id, extent) => {
          let ok = false;
          commit((s) => {
            const piece = s.decor.find((d) => d.id === id);
            const room = piece && s.plan?.rooms.find((r) => r.id === piece.roomId);
            if (!piece || !room || piece.wallIndex == null || (piece.span.from === extent.span.from && piece.span.to === extent.span.to && piece.height.from === extent.height.from && piece.height.to === extent.height.to)) return null;
            // Joinery stops at the doors, the furniture and the other joinery, and is resized section by section.
            const decor = linkedDecor(s);
            const linked = decor.find((d) => d.id === id) ?? piece;
            const free = freeExtent(linked, extent, piece.wallIndex, room, s.items, decor, false);
            if (!free) return null;
            const next: DecorPiece = { ...cabinetAtExtent(linked, free, s.items), origin: 'studio' };
            ok = true;
            return { decor: decor.map((d) => (d.id === id ? next : d)), items: carryHoused(linked, next, s.items, s.plan!.rooms) };
          });
          return ok;
        },
        setDecorPlacement: (id, placement) => {
          let ok = false;
          commit((s) => {
            const piece = s.decor.find((d) => d.id === id);
            const room = piece && s.plan?.rooms.find((r) => r.id === piece.roomId);
            if (!piece || !room || !s.plan) return null;
            const next = withPlacement(piece, placement, underCeiling(room, s.plan), s.items, decorContext(s.plan, s.decor));
            if (!next) return null;
            ok = true;
            return { decor: s.decor.map((d) => (d.id === id ? next : d)) };
          });
          return ok;
        },
        moveDecor: (id, place) => {
          let ok = false;
          commit((s) => {
            const piece = s.decor.find((d) => d.id === id);
            // Its own room, or the room of the flat it was carried into.
            const room = piece && s.plan?.rooms.find((r) => r.id === (place.roomId ?? piece.roomId));
            if (!piece || !room || piece.wallIndex == null || isKitchenLeg(piece)) return null;
            const decor = linkedDecor(s);
            const linked = decor.find((d) => d.id === id) ?? piece;
            const free = freeExtent(linked, place, place.wallIndex, room, s.items, decor, true);
            if (!free) return null;
            if (room.id === piece.roomId && place.wallIndex === piece.wallIndex && free.span.from === piece.span.from && free.span.to === piece.span.to && free.height.from === piece.height.from && free.height.to === piece.height.to) return null;
            // Put somewhere by hand, a piece no longer follows the furniture it was centred on.
            const next: DecorPiece = { ...linked, roomId: room.id, wallIndex: place.wallIndex, span: { ...free.span }, height: { ...free.height }, origin: 'studio', ...(resizesFromMiddle(piece) && piece.anchor !== 'wc' && piece.anchor !== 'bath' && piece.anchor !== 'joinery' ? { anchor: 'wall' as const } : {}) };
            ok = true;
            return { decor: decor.map((d) => (d.id === id ? next : d)), items: carryHoused(linked, next, s.items, s.plan!.rooms) };
          });
          return ok;
        },
        removeDecor: (id) =>
          commit((s) => ({ decor: s.decor.filter((d) => d.id !== id), selectedElement: s.selectedElement?.kind === 'decor' && s.selectedElement.id === id ? null : s.selectedElement })),
        addFitted: (itemId, catalog = []) => {
          let ok = false;
          commit((s) => {
            if (!s.plan) return null;
            const fitted = withFitted(itemId, s.plan.rooms, s.items, s.decor, s.styleId, joinerFace(s, catalog), true);
            if (!fitted) return null;
            ok = true;
            return fitted;
          });
          return ok;
        },
        setKitchenCorner: (itemId, corner) => {
          let ok = false;
          commit((s) => {
            const run = s.items.find((i) => i.id === itemId);
            const room = run && s.plan?.rooms.find((r) => r.id === run.roomId);
            if (!run || !room) return null;
            const was = kitchenLegOf(itemId, s.items);
            const without = s.items.filter((i) => i.legOf !== itemId);
            // A leg drawn as joinery (how a corner was first made) gives way to the furniture.
            const decor = s.decor.some((d) => d.params.corner) ? s.decor.filter((d) => !d.params.corner) : s.decor;
            if (!corner) {
              if (without.length === s.items.length && decor === s.decor) return null;
              ok = true;
              return { items: without, decor, selectedItemId: itemId };
            }
            // The run fills its corner first; the leg goes on from it along the next wall — neither over a radiator.
            const radiators = radiatorObstacles(s.plan);
            const inCorner = runIntoCorner(run, room, corner, [...without, ...radiators]);
            const items = inCorner ? without.map((i) => (i.id === itemId ? inCorner : i)) : without;
            const legs = inCorner ? kitchenLeg(inCorner, room, corner, [...items, ...radiators], decor, was ? was.size.width : KITCHEN_LEG_M.initial) : [];
            if (legs.length === 0) return null;
            ok = true;
            return { items: [...items, ...legs], decor };
          });
          return ok;
        },
        setKitchenLegLength: (itemId, lengthM) => {
          let ok = false;
          commit((s) => {
            const run = s.items.find((i) => i.id === itemId);
            const room = run && s.plan?.rooms.find((r) => r.id === run.roomId);
            const was = kitchenLegOf(itemId, s.items);
            if (!run || !room || !was?.legCorner) return null;
            // Built again from its corner at the new length: the leg, and the wall cabinets over it.
            const without = s.items.filter((i) => i.legOf !== itemId);
            const legs = kitchenLeg(run, room, was.legCorner, [...without, ...radiatorObstacles(s.plan)], s.decor, lengthM);
            if (legs.length === 0) return null;
            ok = true;
            return { items: [...without, ...legs] };
          });
          return ok;
        },

        // --- furniture ---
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

        startFromCalculator: ({ rooms, homeState, selectedProducts, selectedFurniture, projectId, plan: fromCalculator = null, electrical: fromCalculatorElectrical = [], floorPlanUrl = null, choices }) => {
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
            // The calculator's floor and ceiling choices price the same works in the studio.
            if (choices && Object.keys(choices).length > 0) plan = { ...plan, technical: { ...plan.technical, points: plan.technical?.points ?? [], choices: { ...plan.technical?.choices, ...choices } } };
            // Each room's floor and walls travel as that room's picks (`roomProducts`), with the
            // surface each was chosen for.
            const calculatorPicks = picksFromCalculator(selectedProducts, selectedFurniture);
            // The project already has a design: keep it — its own plan, whatever the studio did
            // to the walls and the rooms since, its furniture, fittings, finishes and versions —
            // and let the calculator's picks into it rather than laying the flat out again. A
            // design is there once it has been laid out, has rooms, or has anything in it.
            const designExists = !onlyCalculatorCopy && s.projectId === projectId && !!s.plan && (s.generated || s.plan.rooms.length > 0 || (s.plan.walls?.length ?? 0) > 0 || s.items.length > 0);
            if (designExists && s.plan) {
              landing = s.generated ? 'studio' : 'resume';
              const keptPlan = choices && Object.keys(choices).length > 0 ? { ...s.plan, technical: { ...s.plan.technical, points: s.plan.technical?.points ?? [], choices: { ...s.plan.technical?.choices, ...choices } } } : s.plan;
              // Renovation + design now, priced against the calculation's home state; the picks
              // wait for the studio's catalogue, or for the generation when there is none yet.
              return { plan: keptPlan, mode: 'full', modeChosen: true, emptyStart: false, homeState, calculatorPicks, pendingPicks: s.generated };
            }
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
              electrical: current === fromCalculator ? fromCalculatorElectrical : [],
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
          const { plan, styleId, items, finishes, electrical, decor, generation, calculatorPicks, pendingPicks } = get();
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
          set({
            items: placeableOnly(picked.items),
            ...(generation ? { generation: { ...generation, unplacedPicks } } : {}),
            finishes: applyFinishPicks(finishes, plan, calculatorPicks, catalog),
            ...(dressed.plan !== plan ? { plan: dressed.plan } : {}),
            ...(dressed.electrical !== electrical ? { electrical: dressed.electrical } : {}),
            pendingPicks: false,
          });
        },

        setFinish: (roomIds, surface, product, catalog = []) =>
          commit((s) => {
            if (!s.plan) return null;
            const rooms = s.plan.rooms.filter((r) => roomIds.includes(r.id));
            // "The whole room" is the whole room. Whatever was painted on this surface before —
            // one wall, a metre-wide strip, a square metre, a zone of the floor — is painted
            // over with the rest, the way a roller goes over an accent. They used to stay on
            // top, so a room painted white kept its old stripes and nothing said why; the one
            // who wants the accent back has Ctrl+Z, or paints it again over the new colour.
            const next = s.finishes.filter((f) => !(f.surface === surface && roomIds.includes(f.roomId)));
            for (const room of rooms) {
              if (isTrimSurface(surface)) {
                if (hasTrims(room)) next.push(product ? trimFromProduct(room, surface, product) : defaultTrim(room, surface, s.styleId));
              }
              else next.push(product ? finishFromProduct(room, surface, product) : styleFinish(room, surface, s.styleId, catalog));
            }
            // A zone that was selected may be one of those just painted over.
            const zoneGone = s.selectedElement?.kind === 'zone' && !next.some((f) => f.zone?.id === s.selectedElement?.id);
            return { finishes: next, ...(zoneGone ? { selectedElement: null } : {}) };
          }),

        paintSurface: (target, product) =>
          commit((s) => {
            const room = s.plan?.rooms.find((r) => r.id === target.roomId);
            if (!room) return null;
            const finishes =
              target.surface === 'floor'
                ? paintCell(s.finishes, room, target.cell, product)
                : target.patch
                  ? paintPatch(s.finishes, room, target.wallIndex, target.patch, product)
                  : paintSpan(s.finishes, room, target.wallIndex, target.span, product);
            return finishes === s.finishes ? null : { finishes };
          }),

        clearPartialFinishes: (roomId, surface) =>
          commit((s) => {
            const finishes = s.finishes.filter((f) => !(f.roomId === roomId && f.surface === surface && !isBaseFinish(f)));
            return finishes.length === s.finishes.length ? null : { finishes, selectedElement: s.selectedElement?.kind === 'zone' ? null : s.selectedElement };
          }),

        setWallFinish: (roomId, wallIndex, product) =>
          commit((s) => {
            const room = s.plan?.rooms.find((r) => r.id === roomId);
            if (!room) return null;
            const next = s.finishes.filter((f) => !(f.roomId === roomId && f.surface === 'wall' && f.wallIndex === wallIndex));
            if (product) next.push({ ...finishFromProduct(room, 'wall', product), wallIndex, product: repriceWall(room, wallIndex, finishFromProduct(room, 'wall', product)) });
            return { finishes: next };
          }),

        addFinishZone: (roomId, zone, product) => {
          commit((s) => {
            const room = s.plan?.rooms.find((r) => r.id === roomId);
            if (!room) return null;
            const finish = product ? zoneFinish(room, zone, product) : { ...defaultFinish(room, 'floor', s.styleId), zone, origin: 'studio' as const };
            return { finishes: [...s.finishes, finish], selectedElement: { kind: 'zone', id: zone.id, roomId } };
          });
          return zone.id;
        },
        updateFinishZone: (roomId, zoneId, patch) =>
          commit((s) => {
            const room = s.plan?.rooms.find((r) => r.id === roomId);
            if (!room) return null;
            const current = s.finishes.find((f) => f.roomId === roomId && f.zone?.id === zoneId);
            if (!current) return null;
            const zone = patch.zone ?? current.zone!;
            if (patch.product === null) return { finishes: s.finishes.filter((f) => f !== current) };
            const product = patch.product ?? null;
            const next = product ? zoneFinish(room, zone, product) : { ...current, zone, product: current.product ? { ...current.product, qty: zoneArea(zone), totalPrice: round2(current.product.pricePerUnit * zoneArea(zone)) } : null };
            return { finishes: s.finishes.map((f) => (f === current ? next : f)) };
          }),
        removeFinishZone: (roomId, zoneId) => commit((s) => ({ finishes: s.finishes.filter((f) => !(f.roomId === roomId && f.zone?.id === zoneId)), selectedElement: s.selectedElement?.kind === 'zone' && s.selectedElement.id === zoneId ? null : s.selectedElement })),

        addItem: (product, roomId, catalog = []) => {
          const { plan, items } = get();
          const room = plan?.rooms.find((r) => r.id === roomId);
          const kind = product.model3dKind;
          if (!plan || !room || !kind || !product.model3dUrl) return null;
          const size =
            product.widthCm && product.depthCm && product.heightCm
              ? { width: product.widthCm / 100, depth: product.depthCm / 100, height: product.heightCm / 100 }
              : undefined;
          const extra = placeAdditional(room, kind, items, size);
          if (!extra) return null;
          const id = `${extra.id}-${Date.now().toString(36)}`;
          const placed = applySwap([...items, { ...extra, id }], id, product);
          // What a generated piece is given, a piece added by hand is too: a WC its box, a washing
          // machine its column, a basin its vanity, a shower its glass (`lib/design/fitted`).
          commit((s) => ({ ...(withFitted(id, plan.rooms, placed, s.decor, s.styleId, joinerFace(s, catalog)) ?? { items: placed }), selectedItemId: id, focusRoomId: s.focusRoomId ?? null }));
          return id;
        },

        beginAdd: (product, roomId, pickedFor = null) => {
          const { plan } = get();
          // Whatever is still riding on the pointer goes back: choosing a second tile off the
          // shelf is changing your mind about the first, not asking for both. Without this
          // the abandoned piece stayed wherever the automatic spot had put it, which looked
          // exactly like the shelf placing furniture by itself.
          const items = withoutCarry(get());
          const kind = product.model3dKind;
          const archetype = kind ? getArchetype(kind) : undefined;
          if (!plan || !kind || !archetype || !product.model3dUrl) return null;
          const size =
            product.widthCm && product.depthCm && product.heightCm
              ? { width: product.widthCm / 100, depth: product.depthCm / 100, height: product.heightCm / 100 }
              : archetype.size;
          // A free spot when there is one, so a click without moving already lands; otherwise
          // the middle of the room, shown red until the pointer carries it somewhere it fits.
          // For the whole flat, the rooms the piece belongs in are tried first and the first with space wins.
          const candidates = roomId ? plan.rooms.filter((r) => r.id === roomId) : roomsForPiece(kind, plan.rooms);
          if (candidates.length === 0) return null;
          let room = candidates[0];
          let found: PlacedItem | null = null;
          for (const candidate of candidates) {
            found = placeAdditional(candidate, kind, items, size);
            if (found) {
              room = candidate;
              break;
            }
          }
          const centre = polygonCentroid(room.polygon);
          const index = items.filter((i) => i.roomId === room.id && i.kind === kind).length;
          const extra: PlacedItem = found ?? {
            id: `${room.id}-${kind}-extra-${index}`,
            roomId: room.id,
            slot: archetype.slot,
            kind,
            position: centre,
            rotation: 0,
            elevationM: archetype.placement.type === 'ceiling' ? Math.max(0, room.heightM - size.height) : 0,
            size,
            product: null,
          };
          const id = `${extra.id}-${Date.now().toString(36)}`;
          const swapped = applySwap([...items, { ...extra, id }], id, product);
          // A calculator pick the flat had no place for, placed by hand: still the calculation's pick.
          const placed = pickedFor ? swapped.map((item) => (item.id === id ? { ...item, origin: 'calculator' as const, pickedFor } : item)) : swapped;
          // Not a step of history yet: a carry is one step, recorded when the piece is set down
          // (`finishCarry`), and none at all when Escape gives it up.
          set({ items: placed, selectedItemId: id, carryingItemId: id, carryRestore: null, selectedElement: null });
          return id;
        },

        /**
         * The piece on the pointer was set down. This is where the carry becomes a step of
         * history — one step, back to the flat as it was before the piece was picked off the
         * shelf or the swap was asked for, however many times it was turned on the way.
         */
        finishCarry: (catalog = []) =>
          set((s) => {
            if (!s.carryingItemId) return s;
            const done = { carryingItemId: null, carryRestore: null, history: pushHistory(s.history, beforeCarry(s)) };
            if (!s.plan) return done;
            // Where it was set down: what was built for it comes to it (a swap that rode on the
            // pointer), and a new piece is given what a generated one has (`lib/design/fitted`).
            // A piece that was picked up and carried (a swap that found no room) takes what rides on it.
            const carried = s.carryRestore?.id === s.carryingItemId ? carryRiders(carryCompanions(s.items, s.carryRestore), s.carryRestore) : s.items;
            const settled = settleFitted(linkedDecor(s), carried, s.plan.rooms);
            const fitted = withFitted(s.carryingItemId, s.plan.rooms, settled.items, settled.decor, s.styleId, joinerFace(s, catalog)) ?? settled;
            return { ...done, items: fitted.items, decor: fitted.decor };
          }),

        cancelCarry: () => {
          const state = get();
          if (!state.carryingItemId) return;
          // A piece that was added goes; a swap that found no room gives way to the piece it
          // was replacing, which stays selected — the person is back where they started.
          const restored = state.carryRestore?.id === state.carryingItemId;
          set({
            items: withoutCarry(state),
            selectedItemId: restored ? state.carryingItemId : state.selectedItemId === state.carryingItemId ? null : state.selectedItemId,
            carryingItemId: null,
            carryRestore: null,
          });
        },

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
        ensureFinishProducts: (catalog) => {
          const { plan, styleId, finishes } = get();
          if (!plan || catalog.length === 0) return;
          const next = withStyleFinishes(finishes, plan.rooms, styleId, catalog);
          if (next !== finishes) set({ finishes: next });
        },
        setOpeningWall: (roomId, openingId, wallIndex) =>
          commit((s) => (s.plan ? { plan: { ...s.plan, rooms: setOpeningWallIn(s.plan.rooms, roomId, openingId, wallIndex, planWallThickness(s.plan)) } } : null)),
        removeOpening: (roomId, openingId) =>
          commit((s) => (s.plan ? { plan: { ...s.plan, rooms: removeOpeningFrom(s.plan.rooms, roomId, openingId) }, selectedElement: s.selectedElement?.kind === 'opening' && s.selectedElement.id === openingId ? null : s.selectedElement } : null)),

        swapProduct: (itemId, product, options = {}) => {
          const state = get();
          const original = state.items.find((i) => i.id === itemId);
          const room = original && state.plan?.rooms.find((r) => r.id === original.roomId);
          if (!original || !room) return null;
          const others = withoutCarry(state);
          // A TV changes how it is put up with its product: on its stand onto the unit, flat onto the wall.
          const bare = applySwap([original], itemId, product)[0];
          const swapped = original.slot === 'tv' ? rehung(original, bare, product, others) : bare;
          // Where the old one stood — its back kept on the wall it stood against — if the new
          // one fits there (`fitSwapped`).
          const placed = fitSwapped(room, swapped, others, state.plan?.rooms);
          if (placed || !options.carry) {
            // No room and nobody to carry it (the 2D board): it goes in as it is, outlined red,
            // for the person to drag — which is what a swap always did.
            const next = placed ?? swapped;
            const items = others.map((i) => (i.id === itemId ? next : i));
            // Decor centred on the piece (tiles behind the kitchen run) follows it to its wall, and
            // so does what is built for it (a column round a wider machine).
            const fitted = state.plan ? settleFitted(reanchorDecor(linkedDecor(state), items, state.plan.rooms), items, state.plan.rooms) : { items, decor: state.decor };
            commit(() => ({ items: fitted.items, decor: fitted.decor, carryingItemId: null, carryRestore: null }));
            return 'swapped';
          }
          // It does not fit here: it rides on the pointer until it is set down somewhere it
          // does, and Escape brings the old piece back (`cancelCarry`). Before this a sofa
          // twice the size was simply stood through the television.
          set({ items: others.map((i) => (i.id === itemId ? swapped : i)), selectedItemId: itemId, selectedElement: null, carryingItemId: itemId, carryRestore: original });
          return 'carrying';
        },

        placeItem: (itemId, position, rotation, roomId, elevationM) => {
          // A locked piece stays where it is, whoever asks (the 3D drag, a slider, a nudge).
          if (get().items.find((i) => i.id === itemId)?.locked) return;
          const place = (s: DesignState): Partial<DesignState> => ({
            items: s.items.map((item) => (item.id === itemId ? { ...item, position, rotation, roomId: roomId ?? item.roomId, elevationM: elevationM ?? item.elevationM } : item)),
          });
          // The piece on the pointer is turned and moved without a word to the history: the
          // whole carry is one step, recorded when it is set down (`finishCarry`).
          if (get().carryingItemId === itemId) set(place);
          // Set down, what is built for it goes with it: its column, its vanity, its box, its corner leg.
          else
            commit((s) => {
              const moved = place(s);
              const before = s.items.find((i) => i.id === itemId);
              // Its dryer, its tap, its mixer ride with it, and so does what stands on it (a TV on its unit).
              const items = moved.items && before ? carryRiders(carryCompanions(moved.items, before), before) : moved.items;
              return s.plan && items ? { ...moved, ...settleFitted(linkedDecor(s), items, s.plan.rooms) } : moved;
            });
        },

        removeItem: (itemId) =>
          commit((s) => {
            if (s.items.find((i) => i.id === itemId)?.locked) return null;
            const items = s.items.filter((i) => i.id !== itemId);
            // What was built for it goes with it: a column with no machine is nobody's cupboard.
            const fitted = s.plan ? settleFitted(linkedDecor(s), items, s.plan.rooms) : { items, decor: s.decor };
            return {
              items: fitted.items,
              decor: fitted.decor,
              selectedItemId: s.selectedItemId === itemId ? null : s.selectedItemId,
              selectedElement: s.selectedElement?.kind === 'decor' && !fitted.decor.some((d) => d.id === s.selectedElement!.id) ? null : s.selectedElement,
              // Deleting the piece on the pointer ends the carry; of a swap, neither sofa is left.
              ...(s.carryingItemId === itemId ? { carryingItemId: null, carryRestore: null } : {}),
            };
          }),

        mirrorItem: (itemId) => commit((s) => (s.items.find((i) => i.id === itemId)?.locked ? null : { items: s.items.map((i) => (i.id === itemId ? { ...i, mirrored: !i.mirrored, pinned: true } : i)) })),
        // Locking is an edit like any other: undo takes it back (it went around the history,
        // and an undo after it quietly unlocked the piece).
        lockItem: (itemId, locked) => commit((s) => ({ items: s.items.map((i) => (i.id === itemId ? { ...i, locked } : i)) })),
        setKitchenMaterial: (itemId, product) => commit((s) => ({ items: s.items.map((i) => (i.id === itemId ? withKitchenMaterial(i, product, true) : i)) })),
        setItemVariant: (itemId, product, variantId) => commit((s) => ({ items: s.items.map((i) => (i.id === itemId ? withItemVariant(i, product, variantId) : i)) })),
        // The material is bought again for the new façade by `ensureKitchenMaterials`, which the
        // studio runs whenever a kitchen's length changes (`kitchenMaterialSignature`).
        setKitchenLength: (itemId, widthM) => {
          const { items, plan } = get();
          const item = items.find((i) => i.id === itemId);
          const room = item && plan?.rooms.find((r) => r.id === item.roomId);
          // A corner kitchen grows from its corner: the end the leg is at stays there.
          const leg = item ? kitchenLegOf(item.id, items) : null;
          const length = Math.min(KITCHEN_LENGTH_M.max, Math.max(KITCHEN_LENGTH_M.min, widthM));
          const next = item && room ? (leg?.legCorner ? runFromCorner(item, room, leg.legCorner, length, items.filter((i) => i.legOf !== item.id)) : stretchedKitchen(item, widthM, room, items)) : null;
          if (!next) return false;
          commit((s) => {
            const moved = s.items.map((i) => (i.id === itemId ? next : i));
            return s.plan ? settleFitted(linkedDecor(s), moved, s.plan.rooms) : { items: moved };
          });
          return true;
        },
        setShowerSize: (itemId, change) => {
          const { items, plan } = get();
          const item = items.find((i) => i.id === itemId);
          const room = item && plan?.rooms.find((r) => r.id === item.roomId);
          const next = item && room ? resizedShower(item, room, change) : null;
          if (!next) return;
          commit((s) => ({ items: s.items.map((i) => (i.id === itemId ? { ...i, ...next } : i)) }));
        },
        stretchKitchenToWall: (itemId) => {
          const { items, plan } = get();
          const item = items.find((i) => i.id === itemId);
          const room = item && plan?.rooms.find((r) => r.id === item.roomId);
          const next = item && room ? kitchenToWall(item, room, items) : null;
          if (!next) return false;
          commit((s) => {
            const moved = s.items.map((i) => (i.id === itemId ? next : i));
            return s.plan ? settleFitted(linkedDecor(s), moved, s.plan.rooms) : { items: moved };
          });
          return true;
        },
        ensureKitchenMaterials: (catalog) => {
          const { items, styleId } = get();
          if (catalog.length === 0) return;
          const next = withKitchenMaterials(items, catalog, styleId);
          if (next !== items) set({ items: next });
        },

        duplicateItem: (itemId, options = {}) => {
          const state = get();
          const { plan } = state;
          // A piece still on the pointer goes back first, as a second pick off the shelf does.
          const items = withoutCarry(state);
          const source = items.find((i) => i.id === itemId);
          const room = source ? plan?.rooms.find((r) => r.id === source.roomId) : null;
          if (!source || !room) return null;
          const copy = besideCopy(room, source, items, plan?.rooms);
          if (!options.carry) {
            commit(() => ({ items: [...items, copy], selectedItemId: copy.id, carryingItemId: null, carryRestore: null }));
            return copy.id;
          }
          // In the hand, as a piece off the shelf is (`beginAdd`): the copy follows the pointer and
          // stays where it is set down. It used to be put down beside the original at once, which
          // looked like the studio placing furniture by itself. Not a step of history until it is
          // set down; Escape takes it away.
          set({ items: [...items, copy], selectedItemId: copy.id, selectedElement: null, carryingItemId: copy.id, carryRestore: null });
          return copy.id;
        },
        copyItem: (itemId) => set((s) => ({ clipboard: s.items.find((i) => i.id === itemId) ?? s.clipboard })),
        pasteItem: (roomId) => {
          const { clipboard, plan, items } = get();
          if (!clipboard || !plan) return null;
          const room = plan.rooms.find((r) => r.id === (roomId ?? clipboard.roomId)) ?? plan.rooms.find((r) => r.id === clipboard.roomId);
          if (!room) return null;
          const copy = besideCopy(room, { ...clipboard, roomId: room.id }, items, plan.rooms);
          commit(() => ({ items: [...items, copy], selectedItemId: copy.id }));
          return copy.id;
        },

        setFocusRoom: (focusRoomId) => set({ focusRoomId }),
        selectItem: (selectedItemId) => set((s) => ({ selectedItemId, selectedElement: selectedItemId ? null : s.selectedElement })),
        selectElement: (selectedElement) => set((s) => ({ selectedElement, selectedItemId: selectedElement ? null : s.selectedItemId })),
        selectRoomPart: (roomId, part) => set({ selectedRoomPart: part == null ? null : { roomId, part } }),
        splitRoom: (roomId, split) =>
          commit((s) => {
            if (!s.plan) return null;
            // The line dragged on the board is the person's: generation no longer places it (`personsSplit`).
            return { plan: { ...s.plan, rooms: s.plan.rooms.map((r) => (r.id === roomId ? { ...r, split: personsSplit(split) } : r)) } };
          }),
        setRoomWhole: (roomId, whole) =>
          commit((s) => {
            if (!s.plan) return null;
            const plan = whole ? joinRoom(s.plan, roomId) : divideAlongPartialWall(s.plan, roomId);
            return plan === s.plan ? null : reconcile(s, plan);
          }),
        setStructureLocked: (structureLocked) => set({ structureLocked }),

        // --- history and versions ---
        undo: () =>
          set((s) => {
            const result = undoHistory(s.history, beforeCarry(s));
            if (!result) return s;
            return { ...result.snapshot, history: result.history, selectedItemId: null, selectedElement: null, carryingItemId: null, carryRestore: null };
          }),
        redo: () =>
          set((s) => {
            const result = redoHistory(s.history, beforeCarry(s));
            if (!result) return s;
            return { ...result.snapshot, history: result.history, selectedItemId: null, selectedElement: null, carryingItemId: null, carryRestore: null };
          }),

        ensureExistingVersion: (name) =>
          set((s) => {
            if (!s.versionsLoaded || !s.plan || s.versions.some((v) => v.kind === 'existing')) return s;
            // The baseline is the flat as the studio first found it — furniture, fittings,
            // finishes and all. It used to be taken when step 2 was left, which is before
            // anything has been laid out, so restoring it emptied the rooms.
            //
            // The undo history starts here too. Drawing a flat on step 2 is a long run of
            // undoable edits, and carrying it into the studio meant one Ctrl+Z too many
            // walked the walls back to the blank sheet.
            return { versions: capVersions([versionOf(s, name, 'existing'), ...s.versions]), versionsSerial: s.versionsSerial + 1, history: emptyHistory() };
          }),
        saveVersion: (name, kind = 'manual') => {
          if (!get().versionsLoaded) return '';
          const version = versionOf(get(), name, kind);
          set((s) => ({ versions: capVersions([...s.versions, version]), versionsSerial: s.versionsSerial + 1 }));
          return version.id;
        },
        restoreVersion: (versionId, keepCurrentAs) =>
          set((s) => {
            const version = s.versionsLoaded ? s.versions.find((v) => v.id === versionId) : null;
            if (!version) return s;
            // The present is kept as a version, unless it is already identical to one.
            const current = versionOf(s, keepCurrentAs, 'auto');
            const unchanged = s.versions.some((v) => JSON.stringify(v.plan) === JSON.stringify(current.plan) && JSON.stringify(v.scene) === JSON.stringify(current.scene));
            const versions = unchanged ? s.versions : capVersions([...s.versions, current]);
            return {
              versions,
              versionsSerial: s.versionsSerial + 1,
              plan: version.plan,
              items: version.scene.items,
              finishes: version.scene.finishes,
              electrical: version.scene.electrical ?? [],
              decor: version.scene.decor ?? [],
              styleId: version.scene.styleId,
              selectedItemId: null,
              selectedElement: null,
              carryingItemId: null,
              carryRestore: null,
              history: pushHistory(s.history, snapshotOf(s)),
            };
          }),
        renameVersion: (versionId, name) => set((s) => (s.versionsLoaded ? { versions: s.versions.map((v) => (v.id === versionId ? { ...v, name } : v)), versionsSerial: s.versionsSerial + 1 } : s)),
        deleteVersion: (versionId) => set((s) => (s.versionsLoaded ? { versions: s.versions.filter((v) => v.id !== versionId), versionsSerial: s.versionsSerial + 1 } : s)),
        receiveVersions: (projectId, versions) =>
          set((s) => (s.projectId !== projectId || s.versionsLoaded ? s : { versions: capVersions(versions), versionsLoaded: true })),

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

function snapshotOf(s: DesignState): DesignSnapshot {
  return { plan: s.plan, items: s.items, finishes: s.finishes, electrical: s.electrical, decor: s.decor, styleId: s.styleId };
}

/**
 * The versions kept, at most `MAX_VERSIONS`: the newest — and always the baseline (`existing`,
 * version 01). Slicing the newest alone dropped the baseline at the thirteenth version, and
 * `ensureExistingVersion` then took a new one and wiped the undo history.
 */
export function capVersions(versions: DesignVersion[]): DesignVersion[] {
  if (versions.length <= MAX_VERSIONS) return versions;
  const baseline = versions.find((v) => v.kind === 'existing');
  if (!baseline) return versions.slice(-MAX_VERSIONS);
  return [baseline, ...versions.filter((v) => v !== baseline).slice(-(MAX_VERSIONS - 1))];
}

/**
 * What undo goes back to. A piece riding on the pointer has not been put anywhere yet, so
 * the flat that is remembered is the one Escape would leave: without the piece being added,
 * with the sofa a swap was about to replace.
 */
function beforeCarry(s: DesignState): DesignSnapshot {
  return snapshotOf({ ...s, items: withoutCarry(s) });
}

function versionOf(s: DesignState, name: string, kind: DesignVersion['kind']): DesignVersion {
  return {
    id: uid('v'),
    name,
    kind,
    createdAt: new Date().toISOString(),
    plan: s.plan as FloorPlan,
    scene: { styleId: s.styleId, mode: s.mode, budgetGel: s.budgetGel, items: s.items, finishes: s.finishes, electrical: s.electrical, decor: s.decor, styleProfile: s.styleProfile },
  };
}

/**
 * A room that has just become a studio is divided the default way (kitchen a third, across
 * the longer side); a room that stopped being one lets go of its line.
 */
function withStudioLine(room: PlanRoom): PlanRoom {
  if (room.type === 'studio') return room.split ? room : { ...room, split: defaultSplit(room) };
  if (!room.split) return room;
  const { split: _split, ...rest } = room;
  return rest;
}

/**
 * What was painted on part of a room has to still be on the room after its walls moved: a
 * strip past the end of a wall that got shorter, a wall the outline no longer has, a floor
 * tile the room no longer reaches are dropped rather than priced and drawn in thin air.
 *
 * And every finish left is measured again on its room as the room now stands, by the rule
 * the save route measures it with (`finishQuantity`): a room made bigger used to keep its
 * old floor area in the budget — a 12 m² floor on a 20 m² room — until the page was loaded
 * again from what the server had saved.
 */
function fitToPlan(finishes: SurfaceFinish[], plan: FloorPlan): SurfaceFinish[] {
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  return finishes.flatMap((finish) => {
    const room = rooms.get(finish.roomId);
    if (!room) return [];
    let fitted = finish;
    if (finish.wallIndex != null) {
      const edge = roomEdges(room.polygon).find((e) => e.index === finish.wallIndex);
      if (!edge) return [];
      if (finish.span) {
        const to = Math.min(finish.span.to, edge.length);
        if (to - finish.span.from < 0.05) return [];
        if (to !== finish.span.to) fitted = { ...finish, span: { from: finish.span.from, to } };
      }
    }
    if (finish.cells) {
      // Floor tiles are squares of the room's grid; on a wall the same list is patches of
      // that wall's own grid, so each is measured against the thing it was painted on.
      const kept =
        finish.surface === 'wall' && finish.wallIndex != null
          ? finish.cells.filter((cell) => patchInRange(room, finish.wallIndex!, cell))
          : finish.cells.filter((cell) => cellPolygon(room, cell).length > 0);
      if (kept.length === 0) return [];
      if (kept.length !== finish.cells.length) fitted = { ...fitted, cells: kept };
    }
    return [measured(room, fitted)];
  });
}

/** A finish's product counted over what the finish covers on its room now (`finishQuantity`). */
function measured(room: PlanRoom, finish: SurfaceFinish): SurfaceFinish {
  if (!finish.product) return finish;
  const qty = finishQuantity(room, finish);
  if (Math.abs(qty - finish.product.qty) < 1e-9) return finish;
  return { ...finish, product: { ...finish.product, qty, totalPrice: round2(finish.product.pricePerUnit * qty) } };
}

/** A wall a person moved is theirs from then on. */
function markUser(walls: Wall[], wallId: string): Wall[] {
  // A separator the app drew on from a partial wall is the person's once they move it: it no longer follows the wall.
  return walls.map((w) => (w.id === wallId && w.origin !== 'user' ? { ...w, origin: 'user' } : w));
}

/** An opening the person added is theirs — and so is its twin on the other side of the wall. */
function markOpeningUser(rooms: PlanRoom[], openingId: string): PlanRoom[] {
  const room = rooms.find((r) => r.openings.some((o) => o.id === openingId));
  const opening = room?.openings.find((o) => o.id === openingId);
  const twin = opening ? twinOf(rooms, opening) : null;
  const ids = new Set([openingId, ...(twin ? [twin.opening.id] : [])]);
  return rooms.map((r) => ({ ...r, openings: r.openings.map((o) => (ids.has(o.id) ? { ...o, origin: 'user' as const } : o)) }));
}

function zoneArea(zone: FinishZone): number {
  let sum = 0;
  for (let i = 0; i < zone.polygon.length; i++) {
    const a = zone.polygon[i];
    const b = zone.polygon[(i + 1) % zone.polygon.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return Math.round(Math.abs(sum / 2) * 100) / 100;
}

function zoneFinish(room: PlanRoom, zone: FinishZone, product: CatalogProduct): SurfaceFinish {
  const base = finishFromProduct(room, 'floor', product);
  const qty = zoneArea(zone);
  return { ...base, zone, product: base.product ? { ...base.product, qty, totalPrice: round2(base.product.pricePerUnit * qty) } : null };
}

function repriceWall(room: PlanRoom, wallIndex: number, finish: SurfaceFinish): SurfaceFinish['product'] {
  if (!finish.product) return null;
  const edge = room.polygon.length > wallIndex ? { a: room.polygon[wallIndex], b: room.polygon[(wallIndex + 1) % room.polygon.length] } : null;
  const length = edge ? Math.hypot(edge.b.x - edge.a.x, edge.b.z - edge.a.z) : 0;
  const openings = room.openings.filter((o) => o.wallIndex === wallIndex).reduce((s, o) => s + openingWallArea(o, room.heightM), 0);
  const qty = Math.max(0.1, Math.round((length * room.heightM - openings) * 10) / 10);
  return { ...finish.product, qty, totalPrice: round2(finish.product.pricePerUnit * qty) };
}

/** A copy of an item beside the original, on free floor, or half a metre over when there is none. */
function besideCopy(room: PlanRoom, source: PlacedItem, items: PlacedItem[], rooms?: readonly PlanRoom[]): PlacedItem {
  const id = `${source.id}-copy-${Date.now().toString(36)}`;
  const spot = placeAdditional(room, source.kind, items, source.size);
  const base: PlacedItem = { ...source, id, roomId: room.id, pinned: true, origin: 'studio', locked: false };
  if (spot) return { ...base, position: spot.position, rotation: spot.rotation };
  const forward = { x: Math.sin(source.rotation), z: Math.cos(source.rotation) };
  const right = { x: forward.z, z: -forward.x };
  for (const step of [source.size.width + 0.1, -(source.size.width + 0.1), source.size.depth + 0.4]) {
    const candidate = { ...base, position: { x: source.position.x + right.x * step, z: source.position.z + right.z * step } };
    if (isPlacementValid(room, candidate, items, rooms)) return candidate;
  }
  return { ...base, position: { x: source.position.x + 0.5, z: source.position.z + 0.5 } };
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

/**
 * Bump when the persisted shape changes. Anything that fails validation is dropped rather
 * than rehydrated: a stale plan from a previous release would otherwise reach the layout
 * engine and the viewer with fields missing and fail somewhere far from here. Version 1
 * (the five-step studio) is carried over: its steps are renumbered and its plan gets walls.
 */
const persistedSchema = z.object({
  mode: z.enum(['full', 'design_only']),
  modeChosen: z.boolean().optional(),
  homeState: z.enum(['old_renovation', 'black_frame', 'white_frame', 'green_frame']).nullable(),
  projectId: z.number().int().positive().nullable().optional(),
  calculatorPicks: z
    .object({
      furniture: z.array(z.object({ roomId: z.string(), productId: z.number().int() })),
      productIds: z.array(z.number().int()),
      roomProducts: z.array(z.object({ roomId: z.string(), productId: z.number().int(), surface: z.enum(['floor', 'wall']).optional(), share: z.number().min(0).max(1).optional(), walls: z.array(z.number().int().min(0)).optional() })).optional(),
    })
    .nullable(),
  styleId: z.enum(['modern', 'scandinavian', 'industrial', 'vintage']),
  styleProfile: styleProfileSchema.nullable().optional(),
  budgetGel: z.number().nullable(),
  plan: floorPlanSchema.nullable(),
  floorPlanUrl: z.string().nullable(),
  items: z.array(placedItemSchema),
  finishes: z.array(surfaceFinishSchema),
  electrical: z.array(electricalPointSchema).optional(),
  decor: z.array(decorPieceSchema).optional(),
  step: z.number().int().min(1).max(8),
  // The rest of what `partialize` keeps (save bookkeeping, ticks, the journey) rides along as it is.
}).passthrough();

/**
 * The items with whatever is riding on the pointer given up, the way Escape gives it up: a
 * piece that was being added is gone, a swap that was looking for room is the old piece again.
 */
/**
 * The face new joinery is made in: the joiner's material for the flat when the catalogue is to
 * hand (the kitchen run's own, else the style's), else the kitchen run's as the scene has it.
 * Joinery the flat already has goes before either (`lib/design/decor/housing`).
 */
function joinerFace(s: Pick<DesignState, 'items' | 'styleId'>, catalog: CatalogProduct[]): Partial<Record<DecorSlot, DecorMaterial>> {
  if (catalog.length > 0) return joineryFace(joineryMaterial(catalog, s.styleId, s.items));
  const material = s.items.find((i) => i.slot === 'kitchen_run' && i.kitchenMaterial)?.kitchenMaterial;
  return material ? { face: { product: { ...material, qty: 1, totalPrice: material.pricePerUnit } } } : {};
}

/**
 * The decor with every housing naming its furniture, read off the flat as it stood before the
 * change in hand (`adoptHoused`): a design saved before joinery named what stands in it would lose
 * a box the moment its WC was dragged away from it. A piece riding on the pointer is read where it
 * was picked up.
 */
function linkedDecor(s: Pick<DesignState, 'plan' | 'decor' | 'items' | 'carryingItemId' | 'carryRestore'>): DecorPiece[] {
  return s.plan ? adoptHoused(s.decor, withoutCarry(s), s.plan.rooms) : s.decor;
}

function withoutCarry(state: Pick<DesignState, 'items' | 'carryingItemId' | 'carryRestore'>): PlacedItem[] {
  const { items, carryingItemId, carryRestore } = state;
  if (!carryingItemId) return items;
  if (carryRestore?.id === carryingItemId) return items.map((i) => (i.id === carryingItemId ? carryRestore : i));
  return items.filter((i) => i.id !== carryingItemId);
}

export type { CatalogProduct };
export { toCounterClockwise };
