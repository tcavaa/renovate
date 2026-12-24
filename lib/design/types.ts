/**
 * Design Studio domain types.
 *
 * Everything here is plain data — it round-trips through JSON into `projects.plan` /
 * `projects.scene`, and is shared by the parser, the layout engine, the 3D scene builder
 * and the pricing code. No React, no THREE, no `window`.
 *
 * Units: all geometry is in **metres**, all money in **GEL**. Angles are radians.
 * The plan lives in the XZ ground plane (x = east, z = south), Y is up — same as Three.js.
 */

import type { RoomSplit, RoomType, WorkChoices } from '@/lib/calculator/types';
import type { SceneVariant } from '@/lib/design/products/variants';

export type DesignMode = 'full' | 'design_only';

export interface Vec2 {
  x: number;
  z: number;
}

// ---------------------------------------------------------------------------
// Floor plan
// ---------------------------------------------------------------------------

/**
 * What stands in a gap in a wall. A `railing` (მოაჯირი) is a balcony's open side: the wall is
 * gone there floor to ceiling and a railing stands in the gap — drawn along an outer wall of a
 * balcony, never sold, and taken off the wall's area like any opening (`openingWallArea`).
 */
export type OpeningKind = 'door' | 'window' | 'archway' | 'railing';

/**
 * Who put an element there. `existing` came with the flat (the uploaded plan, or what the
 * person drew as the existing house), `user` was added or changed by the person later, and
 * `generated` was placed by the app — the 3D view and the layers panel colour-code the three.
 */
export type ElementOrigin = 'existing' | 'user' | 'generated';

/** What a door, a window, a column or a beam is made of. */
export type BuildMaterial = 'concrete' | 'brick' | 'block' | 'drywall' | 'wood' | 'metal' | 'aluminium' | 'pvc' | 'glass';

export interface Opening {
  id: string;
  kind: OpeningKind;
  /** Index of the polygon edge (from `roomId`'s outline) this opening sits on. */
  wallIndex: number;
  /** Position along that edge, 0..1, measured at the opening's centre. */
  t: number;
  widthM: number;
  /** The opening's height; a railing's is the railing's own, its gap in the wall runs to the ceiling. */
  heightM: number;
  /** Height of the opening's sill above the floor. 0 for doors. */
  sillM: number;
  /** Room this opening was authored against. */
  roomId: string;
  /** For interior doors: the room on the other side, when known. */
  connectsToRoomId?: string | null;
  /** True when the wall it sits on faces outside the flat. */
  exterior: boolean;
  /** What the frame and leaf are made of. */
  material?: BuildMaterial;
  /** Doors: which jamb the leaf hangs from, seen from inside the room, and which way it swings. */
  hinge?: 'left' | 'right';
  swing?: 'in' | 'out';
  /** Doors: how far the leaf stands open in the 3D view, degrees. 0 = closed. */
  openAngleDeg?: number;
  /**
   * The catalogue product this door or window is — a real one with a price, a photo and a
   * model the 3D view draws in the hole; null (or absent) while it is only an estimate. The
   * two halves of an interior door carry the same product.
   */
  product?: SceneProduct | null;
  /**
   * The product the style laid on this door or window (`withOpeningProducts`): while `product` is
   * still that one, nobody chose it, and a generation or a load in another style lays that style's
   * instead. Any other product — chosen in the studio (`setOpeningProduct`), by the calculation, or
   * from a plan saved before the mark — is somebody's choice and stays.
   */
  styleProductId?: number | null;
  origin?: ElementOrigin;
  locked?: boolean;
  /**
   * Never stored — only on a studio's half as a room of its own (`partRoom`): the stretch of an
   * opening whose middle is in the other half that reaches across the line onto this half's wall.
   * In the way of what stands or hangs there; the opening itself is the other half's (dressed,
   * counted and walked through there).
   */
  reachesIn?: boolean;
}

// ---------------------------------------------------------------------------
// Structure: walls, columns, beams
// ---------------------------------------------------------------------------

/**
 * A wall drawn as a line — its centreline from `a` to `b` — with a real thickness. Rooms are
 * the closed loops the walls make (`lib/design/plan/walls.ts`); a wall that closes nothing is
 * still a wall and is drawn as one.
 */
export interface Wall {
  id: string;
  a: Vec2;
  b: Vec2;
  thicknessM: number;
  /** Height when it differs from the flat's `wallHeightM`. */
  heightM?: number;
  material?: BuildMaterial;
  origin: ElementOrigin;
  locked?: boolean;
  /**
   * A partition that already stands. A black frame has its partition walls built as part of
   * the renovation (phase 1, `partitionArea`), and some of them are often up already: those
   * are marked here and left out of the price. Unset: the wall is built, and paid for, when
   * the renovation builds walls at all. Says nothing about a wall with a room on one side
   * only (the building's own), which is never priced.
   */
  built?: boolean;
  /**
   * A room separator (ოთახის გამყოფი), not a wall: a line drawn with the wall tool, and edited
   * like one, that divides an open space into rooms — a kitchen from the living room it opens
   * onto — the way an architect's room separation line does. It bounds rooms in the wall graph
   * like any wall (`roomsFromWalls`), but nothing stands along it: it has no thickness, is
   * never built, priced, finished or drawn in 3D, carries no doors or windows, and the edges it
   * gives a room are open (`PlanRoom.open`). One the app drew on from a partial wall
   * (`lib/design/separators`) is `origin: 'generated'` until the person touches it.
   */
  separator?: boolean;
}

/** A structural column: a box standing on the floor, `widthM` along x and `depthM` along z. */
export interface Column {
  id: string;
  position: Vec2;
  widthM: number;
  depthM: number;
  /** Full height unless set. */
  heightM?: number;
  material?: BuildMaterial;
  origin: ElementOrigin;
  locked?: boolean;
}

/** A beam under the ceiling from `a` to `b`: `widthM` across, `depthM` tall, its underside `elevationM` above the floor. */
export interface Beam {
  id: string;
  a: Vec2;
  b: Vec2;
  widthM: number;
  depthM: number;
  elevationM: number;
  material?: BuildMaterial;
  origin: ElementOrigin;
  locked?: boolean;
}

// ---------------------------------------------------------------------------
// Technical setup: what the building already provides, before anything is designed
// ---------------------------------------------------------------------------

export type TechnicalKind =
  /** Cold water (blue on the plan). */
  | 'water_supply'
  /** Hot water (red on the plan). */
  | 'water_hot'
  | 'sewer'
  | 'floor_drain'
  | 'electrical_panel'
  | 'gas'
  | 'radiator'
  | 'ac_unit'
  | 'extractor'
  | 'boiler'
  | 'heating_pipe';

/**
 * A pipe, a drain, a panel, a radiator — where it is (or will be). The layout engine keeps
 * the toilet near the sewer and the sink near the water; the budget counts them.
 */
export interface TechnicalPoint {
  id: string;
  kind: TechnicalKind;
  roomId: string | null;
  position: Vec2;
  /** Height of the point above the floor, where it matters (a radiator, a panel). */
  elevationM?: number;
  note?: string;
  /**
   * A radiator: the catalogue product it is — sold by the section, so `product.qty` is its
   * sections — what one section of it gives and measures, and the sections the person set
   * by hand (absent: counted from the room, see `lib/design/technical/radiators.ts`). The equipment
   * points (panel, boiler, air conditioner, extractor, floor drain) carry theirs too, one piece
   * each (`lib/design/technical/equipment.ts`).
   */
  product?: SceneProduct | null;
  radiator?: { wattsPerSection: number; sectionWidthM: number; heightM: number; depthM: number };
  sections?: number | null;
  /**
   * A radiator that is a bathroom's heated towel rail: one piece, hung higher (`TOWEL_RAIL_*` in
   * `lib/design/rules/rules.ts`), drawn from its own model and never given a radiator product.
   */
  towelRail?: boolean;
  /**
   * A boiler's ventilated cabinet, made to measure in one of the joiner's materials and bought by
   * its façade (`lib/design/boilerCabinet`): absent until the catalogue gives it one, null when the
   * person took it off.
   */
  cabinet?: SceneProduct | null;
  /** A boiler's cabinet as the person sized it on the boiler's card: its width, its height and how high its bottom is off the floor (unset: `boilerCabinetSize`). */
  cabinetSize?: { widthM?: number; heightM?: number; bottomM?: number };
  /** The person picked the cabinet's material themselves: it is not changed for the room's (a thermal one on a balcony). */
  cabinetChosen?: boolean;
  /**
   * The boiler hangs in the hall wardrobe's ventilated section (`fitHall`, `housedBoilerSpot`): the
   * wardrobe is its cupboard, so its own `cabinet` is null — set by the app, not taken off by the
   * person, and given back when a later generation builds no section round it (`withHousedBoiler`).
   */
  housed?: boolean;
  /** A piece of equipment: its product's size, what the 3D view draws its model at (absent: the model's own). */
  sizeM?: { width: number; depth: number; height: number } | null;
  origin: ElementOrigin;
}

/** Keys of the works the renovation needs — see `WORK_ITEMS` in `lib/design/technical/technical.ts`. */
export type WorkKey = string;

export interface TechnicalSetup {
  points: TechnicalPoint[];
  /** The works ticked on the technical step; when set they replace the home state's phases. */
  works?: WorkKey[];
  /**
   * What the flat already has and must not be charged for again (`lib/design/existing`).
   * Absent until the person ticks something: the home state then decides.
   */
  existing?: string[];
  /** Laminate or parquet, plasterboard or a stretch ceiling (`WorkChoices`); the defaults when absent. */
  choices?: Partial<WorkChoices>;
  /**
   * The technical step's checks the person has looked at (`TECHNICAL_CHECKS`): until each one
   * they are asked is here, going on from the step opens them one by one first.
   */
  checked?: string[];
  /**
   * How far the new ceiling hangs under the slab, metres: a plasterboard one 10 cm, a stretch one
   * 3 cm, none when the ceiling is not being done (`lib/design/technical/ceiling.ts`, kept by the store from
   * the mode, the home state, the works and the choice). Every height that hangs from the ceiling
   * reads `ceilingHeightM`.
   */
  ceilingDropM?: number;
}

export interface PlanRoom {
  id: string;
  type: RoomType;
  /** User-editable label. Free text, not translated. */
  name: string;
  /**
   * Closed, counter-clockwise, axis-aligned polygon in metres. First point is NOT repeated.
   * Rectangular rooms have 4 points; L-shaped rooms have 6 or 8.
   */
  polygon: Vec2[];
  heightM: number;
  /** Derived — kept on the object so the UI doesn't recompute constantly. */
  areaM2: number;
  perimeterM: number;
  openings: Opening[];
  /** Set by the parser when it is unsure; drives the "please check this" hint in the editor. */
  lowConfidence?: boolean;
  /** For a plan built from walls: the wall each polygon edge lies on, same order as `polygon`. */
  wallIds?: string[];
  origin?: ElementOrigin;
  /** A studio's dividing line (`lib/design/studio`); only read when `type` is `studio`. */
  split?: RoomSplit;
  /**
   * The edges of the outline (by index) that lie on a room separator: open onto the next room,
   * not walls — no wall area, finish, skirting, door or socket goes on them. Derived with the
   * room (`roomsFromWalls`); absent when the room is walled all round.
   */
  open?: number[];
  /**
   * The person keeps the room one room although a partial wall stands in it: the app does not
   * draw a room separator on from the wall again (`lib/design/separators`).
   */
  keepWhole?: boolean;
  /**
   * Set only on a studio's half as the engines furnish it (`partRoom`), never saved: which half it
   * is. A half is furnished as its own type, a studio's all the same — its sofa never a corner one
   * (Nini, decision 3.4; `programPiece`).
   */
  studioPart?: 0 | 1;
}

export interface FloorPlan {
  rooms: PlanRoom[];
  /** Metres per source-image pixel. Null until the user confirms a scale. */
  metresPerPixel: number | null;
  /** Bounding size of the whole flat, metres. */
  bounds: { width: number; depth: number };
  /** Where the plan came from — shown in the UI, and drives the "please check" nudge. */
  source: 'parsed' | 'manual' | 'calculator' | 'sample';
  imageUrl?: string | null;
  /** Wall thickness used when extruding, metres — the default for walls without their own. */
  wallThicknessM: number;
  /** Default height of the walls, metres; rooms and walls may carry their own. */
  wallHeightM?: number;
  /** The walls as drawn. When present the rooms are derived from them (`roomsFromWalls`). */
  walls?: Wall[];
  columns?: Column[];
  beams?: Beam[];
  technical?: TechnicalSetup;
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

export interface ParsedRegion {
  /** Axis-aligned rectilinear outline in **pixels** of the source image. */
  polygonPx: Array<{ x: number; y: number }>;
  areaPx: number;
  bboxPx: { x: number; y: number; w: number; h: number };
  /** areaPx / bbox area — 1.0 means a perfect rectangle. */
  rectangularity: number;
}

export interface ParseResult {
  regions: ParsedRegion[];
  imageWidth: number;
  imageHeight: number;
  /** Fraction of pixels classified as wall. Sanity signal for the UI. */
  wallRatio: number;
  /** Human-readable reason when nothing usable was found. */
  warning?: string;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

/** Where a piece of furniture belongs in a room — produced by the layout engine. */
export type SlotKind =
  | 'bed'
  | 'nightstand'
  | 'wardrobe'
  | 'dresser'
  | 'sofa'
  | 'armchair'
  | 'coffee_table'
  | 'tv_unit'
  | 'tv'
  | 'bookshelf'
  | 'dining_table'
  | 'dining_chair'
  | 'kitchen_run'
  | 'kitchen_wall'
  | 'kitchen_island'
  | 'fridge'
  | 'desk'
  | 'office_chair'
  | 'toilet'
  | 'sink'
  | 'shower'
  | 'bathtub'
  | 'washer'
  | 'console'
  | 'shoe_cabinet'
  | 'mirror'
  | 'rug'
  | 'floor_lamp'
  | 'pendant'
  | 'plant'
  | 'artwork'
  | 'curtain'
  // The third round's pieces (the rulebook, 6 Nov 2026): found in the catalogue by name among the
  // kinds they were filed under (`refinedKind`, lib/design/products/productRoles.ts).
  | 'tap'
  | 'bath_mixer'
  | 'dryer'
  | 'door_mat'
  | 'coat_rack'
  | 'stool'
  | 'towel_rack';

/** A single object placed in the 3D scene. */
/** Who put this product here: the style matcher, the user in the calculator, or the user in the studio. */
export type ItemOrigin = 'style' | 'calculator' | 'studio';

export interface PlacedItem {
  id: string;
  roomId: string;
  slot: SlotKind;
  /** Centre of the item's footprint, metres, in world space. */
  position: Vec2;
  /** Y offset of the item's base. 0 = on the floor; used for wall- and ceiling-mounted items. */
  elevationM: number;
  /** Yaw around Y, radians. 0 = the item faces +Z. */
  rotation: number;
  /** Footprint and height actually used, metres — from the product when known. */
  size: { width: number; depth: number; height: number };
  /** Archetype this slot was laid out as. See ARCHETYPES in lib/design/products/catalog.ts. */
  kind: string;
  /** Resolved product, or null while the slot is still unfilled. */
  product: SceneProduct | null;
  /** True when the user moved/replaced this item, so re-suggesting must not clobber it. */
  pinned?: boolean;
  origin?: ItemOrigin;
  /** Mirrored across its own facing axis (a left-hand corner sofa from a right-hand model). */
  mirrored?: boolean;
  /** Locked pieces do not move on drag; the inspector unlocks them. */
  locked?: boolean;
  /**
   * Kitchen units are made to measure, so they are priced by the façade they come to
   * (`lib/design/layout/kitchen.ts`) rather than at the model's own price. `false` keeps the
   * catalogue price for a person who would rather buy a stock kitchen.
   */
  custom?: boolean;
  /**
   * A made-to-measure kitchen: the material it is made in — a product of the kitchen maker's,
   * priced per square metre of façade, `qty` the façade it comes to (`withKitchenMaterial`).
   * Absent: priced at `KITCHEN_RATES`, an estimate.
   */
  kitchenMaterial?: SceneProduct | null;
  /**
   * The person chose `kitchenMaterial` themselves (the swap panel), so its model, when it has
   * one, is what is drawn. A material the studio assigned on its own only prices the piece: the
   * kitchen model they placed stays.
   */
  kitchenMaterialChosen?: boolean;
  /**
   * A shower: the floor it takes — its tray and the glass round it — which the product (a shower
   * column or panel, about 50 cm across) stands at the back of. At least 80 × 80 cm, larger where
   * the bathroom allows (`SHOWER_SIZES_M`); the size check measures it, not the column.
   */
  areaM?: { width: number; depth: number };
  /**
   * A corner kitchen's piece — the leg, or the wall cabinets over it: the made-to-measure run it
   * turns the corner of, and at which of the run's ends (`lib/design/kitchenCorner`).
   */
  legOf?: string | null;
  legCorner?: 'left' | 'right';
  /** A shower's glass, as the person set it (`lib/design/shower`): unset, 3 cm thick and 2 m tall. */
  glass?: { thicknessM: number; heightM: number };
  /**
   * A calculator pick standing in another room than the one it was picked for: that room's id. It
   * fitted nowhere there and was moved to another room of the same type (Nini's decision 13,
   * `lib/design/pickFit`); the studio says so. Absent for a pick in its own room and any other piece.
   */
  pickedFor?: string;
}

/** The product data the 3D scene and its hover card need. Denormalised on purpose. */
export interface SceneProduct {
  productId: number;
  nameKa: string;
  nameEn?: string | null;
  nameRu?: string | null;
  slug: string;
  brand: string | null;
  pricePerUnit: number;
  unit: string;
  qty: number;
  totalPrice: number;
  imageUrl: string | null;
  colorHex: string | null;
  textureUrl: string | null;
  model3dUrl: string | null;
  categorySlug: string | null;
  store: SceneStore | null;
  /**
   * A finish only: what it is sold by — the catalogue's own unit and price, and a paint's
   * coverage. A finish's `pricePerUnit` and `qty` are per square metre of what it covers; the
   * budget buys whole units of it with the cutting waste (`finishPickQuantity`), the way the
   * calculator buys the same product. Absent on snapshots from before: bought by the m² then.
   */
  sale?: { unit: string; pricePerUnit: number; coveragePerUnit: number | null } | null;
  /**
   * A placed piece in one of its product's material variants (`lib/design/products/variants.ts`): the
   * look the 3D view gives the model and the name the budget adds. `pricePerUnit` and `imageUrl`
   * are already the variant's. Absent: the product's own look.
   */
  variant?: SceneVariant | null;
}

export interface SceneStore {
  id: number;
  nameKa: string;
  nameEn?: string | null;
  nameRu?: string | null;
  logoUrl: string | null;
  websiteUrl: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  rating: number | null;
  deliveryDays: number | null;
  deliveryFeeGel: number | null;
}

/** A part of a floor that gets its own finish — half a bathroom in tile, a rug-sized parquet inlay. */
export interface FinishZone {
  id: string;
  /** Closed polygon in metres, inside the room. */
  polygon: Vec2[];
  name?: string;
}

/** The mouldings a room wears: a skirting board along the floor, a cornice under the ceiling. */
export type TrimKind = 'skirting' | 'cornice';
/** The cross-section of a moulding — see `trimOutline` in lib/design/finishes/trims.ts. */
export type TrimProfile = 'flat' | 'rounded' | 'stepped' | 'ogee' | 'cove';

export interface TrimSpec {
  profile: TrimProfile;
  /** How tall the moulding stands on the wall, and how far it stands out from it. */
  heightM: number;
  depthM: number;
}

/**
 * A finish applied to a room surface (floor / walls / ceiling), or one of its mouldings.
 * Without `wallIndex`, `zone` or `cells` it is the room's base finish for that surface. The
 * rest sit on top of the base: `wallIndex` covers one wall, `wallIndex` + `span` one
 * stretch of that wall (a painted one-metre strip), `zone` a drawn patch of the floor,
 * `cells` the floor tiles painted one square metre at a time. For `skirting` and `cornice`
 * the finish is the moulding itself (`trim`), priced by the running metre.
 */
export interface SurfaceFinish {
  roomId: string;
  surface: 'floor' | 'wall' | 'ceiling' | TrimKind;
  /** One wall of the room (its polygon edge index) instead of all of them. */
  wallIndex?: number | null;
  /** A stretch of that wall — metres along the edge from its first corner — instead of all of it. */
  span?: { from: number; to: number } | null;
  /** One patch of the floor instead of all of it. */
  zone?: FinishZone | null;
  /**
   * Floor tiles painted one at a time: grid squares `PAINT_CELL_M` on a side, counted from
   * the top-left corner of the room's bounding box, each clipped to the room. One finish
   * holds every tile of one product in one room.
   */
  cells?: Array<[number, number]> | null;
  /**
   * A floor two products share (the calculator's split): this one's part of it, 0..1. Both
   * are the room's floor; neither hides the other, and each is bought for its part. The board
   * and 3D draw the one with the larger part over the whole floor.
   */
  share?: number | null;
  /** Skirting and cornice: the moulding's shape; null where a style has none. */
  trim?: TrimSpec | null;
  /** Fallback colour when no product/texture is chosen. */
  colorHex: string;
  textureUrl: string | null;
  /** How many metres of real surface one texture tile covers. */
  textureScaleM: number;
  /** Maps that belong to the chosen texture; null means none, even if the style has one. */
  normalUrl?: string | null;
  roughnessUrl?: string | null;
  product: SceneProduct | null;
  origin?: ItemOrigin;
  /**
   * A finish the style laid (`origin: 'style'`): the kind of room it was laid for. A generated
   * design draws each room's finish (`generatedFinish`), and `withStyleFinishes` keeps one while
   * the room is still that kind — a room retyped is laid in its new look.
   */
  laidFor?: RoomType | null;
}

// ---------------------------------------------------------------------------
// Electrical and lighting
// ---------------------------------------------------------------------------

export type ElectricalKind =
  | 'socket'
  | 'socket_double'
  | 'socket_high'
  | 'socket_kitchen'
  | 'switch'
  /** A two-way (pass-through) switch: one of a pair switching the same light from two places. */
  | 'switch_two_way'
  | 'tv'
  | 'internet'
  | 'light_ceiling'
  | 'light_wall'
  | 'light_spot'
  | 'light_strip'
  | 'light_furniture';

/** The lighting categories the plan distinguishes: primary, secondary, furniture, bedside, indirect, decorative. */
export type LightCategory = 'primary' | 'secondary' | 'furniture' | 'bedside' | 'indirect' | 'decorative';

/**
 * A socket, a switch, a light — on a wall (`wallIndex` + `t`, at `elevationM`), on the
 * ceiling (`light_ceiling`, no wall) or on the floor plan (a strip under a bed). Heights
 * default to the usual practice and are always editable.
 */
export interface ElectricalPoint {
  id: string;
  roomId: string;
  kind: ElectricalKind;
  category?: LightCategory;
  position: Vec2;
  /** Height of the point above the finished floor. Ceiling lights use the room height. */
  elevationM: number;
  /** For wall-mounted points: the room's polygon edge and the spot along it. */
  wallIndex?: number | null;
  t?: number | null;
  /** How many outlets in one plate (a double socket). */
  count?: number;
  /** Lights only: switched on in the 3D view. */
  on?: boolean;
  /** Width along the wall for strips and long fixtures, metres. */
  lengthM?: number;
  /** The catalogue product this fitting is — a real socket, switch or lamp with a price and a model; null while it is only an estimate. */
  product?: SceneProduct | null;
  /** The product's real size, metres, for drawing a model that is not framed as a fixture. */
  sizeM?: { width: number; depth: number; height: number };
  /**
   * A ceiling point made the outlet of a hanging lamp — a furniture item of slot `pendant` — when
   * the room was wired: the lamp is the room's light and is bought as the item, so the point carries
   * no product of its own. It is the outlet while a lamp of its room hangs at it, whichever lamp
   * that is (`isLampOutlet` in `lib/design/technical/electrical.ts`); given a lamp of its own it is not.
   */
  lampOutlet?: boolean;
  origin?: ElementOrigin;
  locked?: boolean;
}

// ---------------------------------------------------------------------------
// Decor: wall treatments built in code (lib/design/decor)
// ---------------------------------------------------------------------------

/**
 * The families of custom wall decor (the reference library's primitives): slatted fields,
 * picture-frame mouldings, built-out niches, stone slabs, light lines, upholstered or relief
 * panels, brick or concrete cladding, murals and tiled fields. None of them is a model: each is
 * fitted to its wall by code and bought by the material it uses.
 */
export type DecorFamily = 'slats' | 'moulding' | 'niche' | 'slab' | 'light' | 'panel' | 'cladding' | 'mural' | 'tile' | 'box' | 'cabinet';

/**
 * One section of a made-to-measure cabinet (`cabinet` family, lib/design/decor/joinery.ts), left to
 * right as one faces the wall: a basin's vanity, a washing machine's (and a dryer's) column, the
 * boiler's ventilated cupboard, coats, shoes, plain doors or open shelves. Each its own width,
 * height and depth.
 */
export type CabinetSectionKind = 'basin' | 'washer' | 'boiler' | 'coats' | 'shoes' | 'doors' | 'open' | 'kitchen';
export interface CabinetSection {
  kind: CabinetSectionKind;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  /** A washer's column with a dryer stacked on the machine. */
  dryer?: boolean;
  /** The piece of furniture standing in it — the basin on a vanity, the machine in its column: the two travel together (`lib/design/decor/housing`). */
  itemId?: string;
}

/** The parts of a piece that wear a material of their own (`DECOR_FAMILIES` says which a family has). */
export type DecorSlot = 'face' | 'backing' | 'led' | 'profile' | 'body' | 'shelf' | 'surround' | 'border' | 'trim';

/** What a slot is made of: a catalogue material and, where it can be painted or tinted, a colour. */
export interface DecorMaterial {
  /** The decor material bought for it (unit and price from the catalogue); null while it is only a colour. */
  product: SceneProduct | null;
  /** A colour over the material — paint on a moulding, a lacquer on a slat — where the material takes one. */
  colorHex?: string | null;
  /** How the material draws, copied from the catalogue with it (`DecorMaterialSpecs`): texture scale, whether it takes a colour, an LED's colour temperature. */
  specs?: { textureScaleM?: number; tintable?: boolean; cct?: number; profileMm?: number; roughness?: number } | null;
}

/** The knobs of a family; each builder reads its own and takes the family's defaults for the rest. */
export interface DecorParams {
  /** Slats: the section and the gap, millimetres. */
  slatWidthMm?: number;
  gapMm?: number;
  depthMm?: number;
  /** A board behind the slats, or none (a see-through screen). */
  backing?: boolean;
  /** Where its light line runs: under the field, over it, round it from behind (a halo), inside a niche. */
  led?: 'none' | 'bottom' | 'top' | 'halo' | 'inside';
  /** Moulding: the chair rail's height, the target width of a bay, and which rows are framed. */
  dadoMm?: number;
  bayWidthMm?: number;
  upper?: boolean;
  lower?: boolean;
  rail?: boolean;
  /** Niche: arched or square-headed, how many, each one's size, the build-out's depth, shelves, a mantel between two. */
  shape?: 'arch' | 'rect';
  count?: number;
  nicheWidthMm?: number;
  nicheHeightMm?: number;
  shelves?: number;
  mantel?: boolean;
  /** Slab, panel, cladding, tile, mural: the module and its joint, the thickness, and a stand-off from the wall. */
  moduleWidthMm?: number;
  moduleHeightMm?: number;
  jointMm?: number;
  thicknessMm?: number;
  standoffMm?: number;
  /** Panel: upholstered channels, a fluted relief, or flat boards with joints. */
  style?: 'upholstered' | 'fluted' | 'flat';
  /** Tile: a band of the border material along the top. */
  border?: boolean;
  /** Light: round the ceiling (a cove), or a line set into the wall. */
  path?: 'cove' | 'line';
  /** Box (a wall-hung WC's gypsum box): to the ceiling, or half height with a shelf on top. */
  full?: boolean;
  /** Cabinet (made-to-measure joinery): its sections, left to right along the wall. */
  sections?: CabinetSection[];
  /** A kitchen run's corner leg (an L-shaped kitchen): the end of the run it turns the corner at. */
  corner?: 'left' | 'right';
  /** A wall of wardrobe whose doors slide (60 cm clear before it instead of hinged doors' 75 cm): drawn as sliding leaves, priced by the same façade. */
  sliding?: boolean;
  /** A corner leg's wall cabinets, when its run has them: the stretch of the wall they hang on (clear of windows), their bottom, height and depth. */
  wallUnits?: { from: number; to: number; bottomMm: number; heightMm: number; depthMm: number };
}

/**
 * One wall treatment: on one wall of one room (`wallIndex`), over a stretch of it (`span`, metres
 * along the edge from its first corner, as a finish's span) and a band of its height. A light cove
 * runs round the room and has no wall.
 */
/** How wall decor stands against the low joinery on its wall (`lib/design/decor/overBuilt`, Nini's decision 8). */
export type DecorPlacement = 'full' | 'above' | 'partial' | 'beside';

export interface DecorPiece {
  id: string;
  roomId: string;
  family: DecorFamily;
  wallIndex: number | null;
  span: { from: number; to: number };
  height: { from: number; to: number };
  params: DecorParams;
  materials: Partial<Record<DecorSlot, DecorMaterial>>;
  /** The reference library entry and concept it realises (`lib/design/decor/library`). */
  reference?: { entryId: string; concept: string } | null;
  /** Why it is there, in the person's language (the designer's note). */
  note?: string | null;
  origin?: 'ai' | 'studio';
  /** What it was centred on (the bed, the kitchen run…): it follows that piece to its wall (`reanchorDecor`). */
  anchor?: 'bed' | 'tv' | 'sofa' | 'desk' | 'dining' | 'kitchen' | 'toilet' | 'wall' | 'room' | 'wc' | 'joinery' | 'bath' | null;
  /**
   * How it stands against the low joinery on its wall — a WC's box, a vanity, a machine's column, a
   * bath's box (`lib/design/decor/overBuilt`): floor to ceiling behind it, above it, at the height
   * asked, or beside it. Set where its wall has low joinery when it was fitted; absent elsewhere.
   */
  placement?: DecorPlacement | null;
  /**
   * The piece of furniture it is built for — a box's WC, an enclosure's bath, a corner leg's
   * kitchen run: it goes where that piece goes (`lib/design/decor/housing`). A cabinet's sections
   * name theirs themselves (`CabinetSection.itemId`).
   */
  itemId?: string | null;
}

/** How the flat was generated: by the rule engine or by the AI designer — kept so a flat can be explained. */
export interface GenerationRecord {
  by: 'engine' | 'ai';
  model?: string | null;
  at: string;
  /** The designer's notes per room id, in the person's language. */
  notes?: Record<string, string>;
  /** How many AI generations this design has had — they are capped per design. */
  aiCount?: number;
  /** The designer checked the flat after laying it out (`lib/design/aiReview`): how many fixes went in. */
  reviewed?: number;
  /**
   * The seed `generateScene` drew the flat from (`lib/design/random`): with the same plan, catalogue,
   * style, budget, picks and proposal it lays the same flat out again. Absent on flats generated before it was kept.
   */
  seed?: number;
  /**
   * The calculator's picks that fitted nowhere when the flat was laid out — not in their room, not
   * after the room's own pieces made way, not in another room of the same type — and were left out
   * of the 3D (Nini's decision 13, `lib/design/pickFit`). Still in the person's calculator list and
   * its summary; the studio lists them as not placed. `roomId` null: a pick for the whole flat.
   */
  unplacedPicks?: Array<{ roomId: string | null; productId: number }>;
}

export interface DesignScene {
  styleId: StyleId;
  mode: DesignMode;
  budgetGel: number | null;
  items: PlacedItem[];
  finishes: SurfaceFinish[];
  /** Custom wall decor built in code (`lib/design/decor`). Absent on scenes saved before it existed. */
  decor?: DecorPiece[];
  /** How this flat was generated (absent before it was recorded). */
  generation?: GenerationRecord | null;
  /** Sockets, switches and lights. Absent on scenes saved before the layer existed. */
  electrical?: ElectricalPoint[];
  /** How the style was chosen: the five answers of the style test, when it was taken. */
  styleProfile?: StyleProfile | null;
  /**
   * The budget lines the person ticked off: still in the design, still in the room, but not
   * being bought. One key per *line* (`lib/design/ticks`) — a placed piece on its own, a
   * folded line per product within its kind; a bare number is a product id from a scene saved
   * when ticks were per product. The budget keeps the line, struck through, and counts it
   * nowhere; the checkout does not order it.
   */
  excluded?: Array<string | number>;
  /**
   * Quantities the person set themselves on the budget, by line key (`lib/design/ticks`).
   * What the sheet works out stays the original and is shown beside each; this is what is
   * counted, put in the baskets and ordered instead.
   */
  quantities?: Record<string, number>;
  /**
   * How far the journey got, so a draft reopened from "my projects" lands where it was left
   * rather than in a studio that was never generated. Absent on scenes saved before it existed:
   * those were read as laid out, which is what they almost always were.
   */
  progress?: DesignProgress;
}

export interface DesignProgress {
  /** The step number (not its position) the journey had reached. */
  step: number;
  generated: boolean;
  /** The flat was drawn in the calculator: its plan steps stay shut. */
  planFromCalculator?: boolean;
  /** The step whose page was open last — where the project reopens (`lib/flow/resume`). */
  at?: number | null;
  /** Step 1's "what do you need" was answered; absent on scenes from before it was saved, which had answered it. */
  modeChosen?: boolean;
  /** The third way in on step 1 (`designStore.emptyStart`). */
  emptyStart?: boolean;
  /** Gone on from the budget to the brigade: the studio is a view, not an editor (`designStore.handedOver`). */
  handedOver?: boolean;
}

/** The result of the style test: one answer per question, and how each style scored. */
export interface StyleProfile {
  answers: Record<string, string>;
  scores: Record<StyleId, number>;
  /** Chosen directly from the four plates instead of through the questions. */
  direct?: boolean;
}

/**
 * A snapshot of the flat the person can always return to. Version 01 is the existing house
 * as it was defined; a new one is kept the first time the walls, doors or windows change,
 * and whenever the person asks for one.
 */
export interface DesignVersion {
  id: string;
  name: string;
  kind: 'existing' | 'auto' | 'manual';
  createdAt: string;
  plan: FloorPlan;
  scene: DesignScene;
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

export type StyleId = 'modern' | 'scandinavian' | 'industrial' | 'vintage';

export interface StyleSurface {
  colorHex: string;
  textureUrl?: string;
  normalUrl?: string;
  roughnessUrl?: string;
  /** Metres covered by one tile of the texture. */
  textureScaleM?: number;
  roughness?: number;
  metalness?: number;
}

export interface StyleDefinition {
  id: StyleId;
  /** Matches the folder names in the partner asset drop. */
  assetFolder: 'MODERN' | 'SCANDINAVIAN' | 'INDUSTRIAL' | 'VINTAGE';
  /** Product tags that count as "this style" when scoring the catalogue. */
  tags: string[];
  swatches: string[];
  palette: {
    /** Frames, legs, structure. */
    frame: string;
    /** Upholstery and soft goods. */
    upholstery: string;
    /** Wood surfaces. */
    wood: string;
    /** Metal fittings. */
    metal: string;
    /** The one colour allowed to shout. */
    accent: string;
    /** Rugs, curtains, cushions. */
    textile: string;
  };
  surfaces: {
    floor: StyleSurface;
    wall: StyleSurface;
    /**
     * The style's accent (industrial's brick), shown on its cards. No wall wears it by itself: a
     * wall wears what was chosen for it, or `wall` (see `wallMaterialFor` in buildScene).
     */
    featureWall: StyleSurface;
    ceiling: StyleSurface;
    wetFloor: StyleSurface;
    wetWall: StyleSurface;
  };
  /**
   * What each kind of dry room is floored and painted in, over `floor` / `wall`: the bedroom a
   * calmer colour than the living room, the kitchen and the hall in tiles (`roomLook`). Every
   * look is a catalogue product's texture, which is how `styleFinishProduct` finds the product
   * to buy. A type not listed keeps the style's own; a bathroom always takes `wetFloor` / `wetWall`.
   */
  rooms: Partial<Record<RoomType, { floor?: StyleSurface; wall?: StyleSurface }>>;
  lighting: {
    /** Ambient light colour and intensity. */
    ambient: string;
    ambientIntensity: number;
    /** Colour of the artificial lights in the room. */
    lamp: string;
    /** Sun colour through the windows. */
    sun: string;
    sunIntensity: number;
  };
}

// ---------------------------------------------------------------------------
// Cost
// ---------------------------------------------------------------------------

/**
 * What one store is being asked for: every product line of the budget that is its own and
 * is still ticked — furniture, finishes, doors and windows, fittings, radiators alike. A
 * line the budget folds (one paint over five rooms, twelve sockets of one model) is one
 * line here, and its `product` carries the folded quantity and total, not one instance's.
 */
export interface StoreBasket {
  store: SceneStore | null;
  lines: Array<{
    /** What the product is here — "Sofa", "Wall covering", "Interior door" — in the caller's language. */
    item: string;
    /** The room, or every room a folded line covers; empty when the line has none. */
    roomName: string;
    product: SceneProduct;
  }>;
  subtotal: number;
  deliveryFee: number;
}

export interface DesignCost {
  /** Every placed product — furniture, decor and the lamps (see `lightingTotal` for those alone). */
  furnitureTotal: number;
  /** The part of `furnitureTotal` that is lighting products. */
  lightingTotal: number;
  /** Floor/wall/ceiling finish products the person chose, in either mode. */
  finishesTotal: number;
  /** Labour from the existing calculator engine. Zero in design_only mode. */
  labourTotal: number;
  /** Bulk renovation materials from the existing engine. Zero in design_only mode. */
  materialsTotal: number;
  deliveryTotal: number;
  /** Doors and windows, estimated. */
  openingsTotal: number;
  /** Sockets, switches, lights, pipes, radiators, air conditioning — materials and their labour. */
  technicalTotal: number;
  /** The caller's own product lines (`PriceOptions.extraLines`): the calculator's picks that are neither a surface nor a fitting. */
  productsTotal: number;
  /** Everything on the sheet that is counted: what is bought and what is paid for. */
  grandTotal: number;
  /**
   * Unforeseen costs, in a renovation only: `CONTINGENCY_PCT` of the renovation work — the bulk
   * materials and the labour — never of the products or the furniture. Not a line: nothing is
   * bought or ordered for it; `grandTotal + contingencyTotal` is the budget to plan with.
   */
  contingencyTotal: number;
  perRoom: Array<{ roomId: string; roomName: string; total: number }>;
  baskets: StoreBasket[];
  /** Every row of the budget with its quantity — see `BudgetLine` in lib/design/budget/pricing.ts. */
  lines: Array<{
    section: 'furniture' | 'lighting' | 'finishes' | 'products' | 'openings' | 'electrical' | 'plumbing' | 'heating' | 'climate' | 'materials' | 'labour' | 'delivery';
    key: string;
    name?: string;
    roomName?: string;
    qty: number;
    unit: string;
    unitPrice: number;
    total: number;
    estimated: boolean;
    /** The line's own key (`lib/design/ticks`): what a tick and a changed quantity are kept under. */
    tick?: string;
    /** Ticked off: on the sheet where it was, counted nowhere. */
    excluded?: boolean;
    /** What the sheet worked the quantity out to be, when the person has set their own. */
    originalQty?: number;
    /** Which of the totals above the line counts towards. */
    bucket?: 'furniture' | 'finishes' | 'products' | 'materials' | 'labour' | 'openings' | 'technical' | 'delivery';
    /** The product a product line is, with the line's own quantity and total — what the baskets, the checkout and the orders are built from. */
    product?: SceneProduct;
    /** What that product is here ("Sofa", "Wall covering", "Interior door"), for the basket. */
    item?: string;
  }>;
  /** The made-to-measure kitchens, measured — see `lib/design/layout/kitchen.ts`. */
  kitchens: Array<{ itemId: string; roomId: string; roomName?: string; slot: string; lengthM: number; lowerM2: number; upperM2: number; worktopM: number; totalM2: number; totalGel: number }>;
  /** Square metres (running metres for a moulding) per finish product across the flat. */
  coverage: Array<{ product: SceneProduct; areaM2: number; unit?: 'm2' | 'linear_m'; total: number; rooms: string[] }>;
}
