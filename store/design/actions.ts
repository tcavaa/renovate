/**
 * What a design store does, one interface per slice: each is implemented by the file of its
 * concern beside this one (`PlanActions` by `./plan`, …) and `store/designStore.ts` puts them together.
 */

import type { HomeState, Room, RoomSplit, RoomType, SelectedProduct, WorkChoices } from '@/lib/calculator/types';
import type { Quantities, Tick } from '@/lib/design/budget/ticks';
import type { DecorPlace } from '@/lib/design/decor/resize';
import type { AiProposal } from '@/lib/design/designer/aiProposal';
import type { PaintTarget } from '@/lib/design/finishes/paint';
import type { CalculatorPicks } from '@/lib/design/fromCalculator';
import type { KitchenCorner } from '@/lib/design/layout/kitchenCorner';
import type { WallTarget } from '@/lib/design/plan/openings';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { StudioStep } from '@/lib/design/steps';
import type { TechnicalCheck } from '@/lib/design/technical/technical';
import type { Beam, Column, DecorParams, DecorPiece, DecorPlacement, DecorSlot, DesignMode, DesignScene, DesignVersion, ElectricalKind, ElectricalPoint, FinishZone, FloorPlan, Opening, OpeningKind, PlanRoom, StyleId, StyleProfile, SurfaceFinish, TechnicalKind, TechnicalPoint, Vec2, Wall } from '@/lib/design/types';
import type { DesignState, ElementSelection } from './state';

/** Where the journey stands: its mode and start, the project it belongs to, opening a saved one, the step, the scene that is saved. */
export interface JourneyActions {
  setSaveState: (state: DesignState['saveState']) => void;
  /** Holds the autosave while the server generates the flat (`autosaveHeld`), or lets it go. */
  holdAutosave: (held: boolean) => void;
  setMode: (mode: DesignMode) => void;
  /** Chooses the empty start (see `emptyStart`): design only, and the studio opened on empty rooms. */
  chooseEmptyStart: () => void;
  setHandedOver: (handedOver: boolean) => void;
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
  /** Reopens a saved design project in the studio exactly as it was saved. */
  openSaved: (input: { projectId?: number | null; plan: FloorPlan; scene: DesignScene; floorPlanUrl: string | null; homeState: HomeState | null }) => void;
  setStep: (step: StudioStep) => void;
  reset: () => void;
  scene: () => DesignScene;
}

/** The budget page's edits: lines ticked off, quantities changed, the sum to keep to. */
export interface BudgetActions {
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
}

/** The style and the whole flat at once: laid out, emptied, started from nothing, or carried in from the calculator. */
export interface GenerationActions {
  /**
   * Opens the studio on the flat as drawn with nothing in it: no furniture, no fittings, the
   * style's ordinary finishes, no versions and an empty history — the journey's hinge, like
   * `generate`, so the steps before the studio close behind it.
   */
  startEmpty: () => void;
  setStyle: (styleId: StyleId, catalog: CatalogProduct[]) => void;
  setStyleProfile: (profile: StyleProfile | null) => void;
  /**
   * Runs the layout engine and fills every slot from the catalogue (`generateScene`, from `seed`,
   * a fresh one by default). With the AI designer's proposal (`lib/design/aiProposal`), its product
   * picks, finishes and decor are taken where they fit; without one — no key, an error, a bad
   * answer — the engine's own draw, as always. The designer's flat is laid out on the server
   * (`lib/api/designJob`), by the same function.
   */
  generate: (catalog: CatalogProduct[], proposal?: AiProposal | null, seed?: number) => void;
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
    /** What was ticked off the calculation's sheet (`ticksFromCalculator`). */
    excluded?: readonly Tick[];
    /** The quantities changed on it (`quantitiesFromCalculator`). */
    quantities?: Quantities;
    /** Laminate or parquet, plasterboard or a stretch ceiling, as the calculator priced them. */
    choices?: Partial<WorkChoices>;
  }) => 'studio' | 'style' | 'resume';
  /** Puts pending calculator picks into the existing design without re-laying it out. */
  applyPendingPicks: (catalog: CatalogProduct[]) => void;
}

/** The drawing: a plan taken in or edited, its walls, columns and beams. */
export interface PlanActions {
  /** A new plan — a new flat, a new project. Walls are derived when the plan has none. */
  setPlan: (plan: FloorPlan, floorPlanUrl?: string | null) => void;
  /** The same flat, edited: rooms that vanished lose their furniture, everything else stays. */
  updatePlan: (plan: FloorPlan) => void;
  setPlanDefaults: (patch: Partial<Pick<FloorPlan, 'wallThicknessM' | 'wallHeightM'>>) => void;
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
}

/** Rooms: added, resized, moved, taken away, divided and joined. */
export interface RoomActions {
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
  /** A studio's dividing line moved, turned, or its parts given other types (`lib/design/studio`). */
  splitRoom: (roomId: string, split: RoomSplit) => void;
  /**
   * A room joined with the rooms across its room separators and kept whole against a partial
   * wall standing in it (`true`), or divided in two along that partial wall by a separator
   * (`false`) — the choice on its card (`lib/design/separators`).
   */
  setRoomWhole: (roomId: string, whole: boolean) => void;
}

/** The technical setup on the plan: points, radiators, equipment, the works and what the flat already has. */
export interface TechnicalActions {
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
}

/** Sockets, switches and lights, and the calculator's placement by the standards. */
export interface ElectricalActions {
  /** Sockets, switches and lights from the furniture; with the catalogue, each becomes a product. */
  suggestElectrical: (catalog?: CatalogProduct[]) => void;
  /**
   * Everything the standards place on a plan with no furniture, as one step of history: the
   * technical points (`suggestTechnical`), a radiator under the windows of every heated room
   * (`suggestRadiators`) and each room's standard fittings (`standardElectrical`) — the
   * calculator's automatic placement. With the catalogue each is a product. Returns what went in.
   */
  placeByStandards: (catalog?: CatalogProduct[]) => { technical: number; radiators: number; electrical: number };
  /** Gives every door, window, radiator, piece of equipment and fitting without a product the catalogue's best — no history entry (the calculator's board, priced like a design). With a style, in that one from then on: the doors and windows another style laid are laid again. */
  ensureBoardProducts: (catalog: CatalogProduct[], styleId?: StyleId) => void;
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
}

/** The custom wall decor and the joinery built for a piece of furniture. */
export interface DecorActions {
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
}

/** The made-to-measure kitchen: its corner, its length, the material it is made in. */
export interface KitchenActions {
  /**
   * A made-to-measure kitchen run turned round a corner (an L-shaped kitchen) at one of its ends,
   * or made straight again (`null`) — `lib/design/kitchenCorner`. False when that corner has no room.
   */
  setKitchenCorner: (itemId: string, corner: KitchenCorner | null) => boolean;
  /** The length of a kitchen run's corner leg, metres; false when its wall has no room for it. */
  setKitchenLegLength: (itemId: string, lengthM: number) => boolean;
  /** The material a made-to-measure kitchen piece is made in, the kitchen maker's product priced per m² of façade (null: back to the estimate). */
  setKitchenMaterial: (itemId: string, product: CatalogProduct | null) => void;
  /** A made-to-measure kitchen made `widthM` long along its wall; false when at that length it would not fit (`stretchedKitchen`). */
  setKitchenLength: (itemId: string, widthM: number) => boolean;
  /** A made-to-measure kitchen stretched as far along its wall as the room and its neighbours let it; false when it cannot grow. */
  stretchKitchenToWall: (itemId: string) => boolean;
  /** Gives every made-to-measure piece without a material the style's, and buys the rest again for the façade they have now — no history entry. */
  ensureKitchenMaterials: (catalog: CatalogProduct[]) => void;
}

/** Floors, walls and trims: whole rooms, single walls, painted patches and floor zones. */
export interface FinishActions {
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
   * Every room's floor and walls as the products the studio shows, where the catalogue has
   * them (`withStyleFinishes`): a design laid out before the style's finishes were products,
   * a room drawn or retyped since, the empty start. Not a step of the history.
   */
  ensureFinishProducts: (catalog: CatalogProduct[]) => void;
}

/** Doors, windows, archways and railings. */
export interface OpeningActions {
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
  setOpeningWall: (roomId: string, openingId: string, wallIndex: number) => void;
  removeOpening: (roomId: string, openingId: string) => void;
}

/** A piece on the pointer: added from the catalogue or swapped, set down, given up. */
export interface CarryActions {
  /**
   * Gives a placed piece another product. When the new one fits where the old one stood — as
   * it is, or pushed back flush against its wall, which is all a deeper sofa usually needs —
   * it takes its place. When it does not, it is handed to the pointer (`carry`, the 3D view)
   * for the person to find it a place; Escape puts the old piece back. Returns which happened.
   */
  swapProduct: (itemId: string, product: CatalogProduct, options?: { carry?: boolean }) => 'swapped' | 'carrying' | null;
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
}

/** Furniture in place: added, moved, removed, locked, resized, copied. */
export interface ItemActions {
  /**
   * Puts one more product into a room: the layout engine finds it a spot among what is
   * already there. Returns the new item's id, or null when the room has no room for it.
   */
  addItem: (product: CatalogProduct, roomId: string, catalog?: CatalogProduct[]) => string | null;
  /** Commits a drag. The room may change if the item was dragged into a neighbour. */
  /** Moves a piece; `roomId` when it changed rooms, `elevationM` when a wall-hung piece was hung at a height. */
  placeItem: (itemId: string, position: Vec2, rotation: number, roomId?: string, elevationM?: number) => void;
  removeItem: (itemId: string) => void;
  /** Flips a piece across its own facing axis. */
  mirrorItem: (itemId: string) => void;
  lockItem: (itemId: string, locked: boolean) => void;
  /** A piece in one of its product's material variants, or in the product's own look (`null`) — `lib/design/variants`. */
  setItemVariant: (itemId: string, product: CatalogProduct, variantId: string | null) => void;
  /** A shower's tray (width, depth) and glass (thickness, height), resized on its card (`lib/design/shower`). */
  setShowerSize: (itemId: string, change: { widthM?: number; depthM?: number; glassThicknessM?: number; glassHeightM?: number }) => void;
  /**
   * A copy of the piece. With `carry` (the 3D view and the 2D board) it rides on the pointer
   * from the free spot beside the original until it is set down (`finishCarry`) or given up
   * (`cancelCarry`); without, it is put down beside the original. Returns the new id.
   */
  duplicateItem: (itemId: string, options?: { carry?: boolean }) => string | null;
  copyItem: (itemId: string) => void;
  /** Pastes the clipboard into the focused room (or the copy's own). Returns the new id. */
  pasteItem: (roomId?: string | null) => string | null;
}

/** What is picked out on the board and in the 3D view. */
export interface SelectionActions {
  setFocusRoom: (roomId: string | null) => void;
  selectItem: (itemId: string | null) => void;
  selectElement: (selection: ElementSelection) => void;
  selectRoomPart: (roomId: string, part: 0 | 1 | null) => void;
  setStructureLocked: (locked: boolean) => void;
}

/** Undo, redo and the kept versions of the flat. */
export interface VersionActions {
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
}

/** Every action of a design store. */
export interface DesignActions
  extends JourneyActions,
    BudgetActions,
    GenerationActions,
    PlanActions,
    RoomActions,
    TechnicalActions,
    ElectricalActions,
    DecorActions,
    KitchenActions,
    FinishActions,
    OpeningActions,
    CarryActions,
    ItemActions,
    SelectionActions,
    VersionActions {}

export type DesignStore = DesignState & DesignActions;
