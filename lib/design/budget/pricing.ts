/**
 * Costs a design scene.
 *
 * In `design_only` mode this is the furniture, every floor and wall the flat is shown in (the
 * style's own products as much as the ones the person chose) and the delivery charges — plus
 * anything they added to a finished home themselves (a socket, a door). In `full` mode it also
 * folds in the calculator engine's bulk materials and labour, gated by the works ticked on the
 * technical step (or the home state when none were), and every technical and electrical point
 * the plan carries, so a user who arrived via the 3D studio gets the same numbers a user who
 * arrived via the calculator would.
 *
 * Everything comes back twice: as totals per section for the cost bar, and as `lines` — one
 * row per material, product, point and work with its quantity, unit and price — for the
 * budget page's "Materials + Products + Labour = Estimated project cost".
 *
 * The lines are also the only account of what is being *bought*. Which door is new work,
 * which socket the flat already had, which half of an interior door counts, how many
 * sections a radiator comes to — all of that is decided here and nowhere else, so the
 * baskets per store (and with them the delivery), the checkout dialogue and the orders the
 * stores are sent are read off the product lines (`orderedLines`) rather than worked out
 * again from the scene. They used to be: three loops over furniture and finishes, written
 * before a door or a socket was a product, which priced those on the budget and then sent
 * nobody an order for them.
 */

import { round2 } from '@/lib/round';
import type { RateBook } from '@/lib/calculator/rates';
import { calculateMaterials, calculateWorkerCosts, type EstimateCounts, type EstimateOptions } from '@/lib/calculator/materials';
import type { HomeState, MaterialItem, Room, SelectedProduct, WorkChoices, WorkerCost } from '@/lib/calculator/types';
import { CONTINGENCY_PCT } from '@/lib/calculator/constants';
import { finishPickQuantity } from '@/lib/calculator/quantities';
import { isLampOutlet } from '@/lib/design/technical/electrical';
import { countDoors, frontDoor } from '@/lib/design/plan/openings';
import { partitionArea } from '@/lib/design/plan/partitions';
import { planToCalculatorRooms } from '@/lib/design/plan/planGeometry';
import { effectivePhases } from '@/lib/design/technical/technical';
import { alreadyHave, defaultExistingForHomeState, EXISTING_KEYS, type AlreadyHave, type ExistingKey } from '@/lib/design/plan/existing';
import { ELECTRICAL_LABOUR, electricPointsOf, ELECTRICAL_MATERIAL_GEL, ENTRANCE_DOOR_GEL, OPENING_ESTIMATE_GEL, OPENING_MATERIAL_FACTOR, TECHNICAL_LABOUR_DEFAULT_GEL, TECHNICAL_RATES, TRIM_INSTALL_DEFAULT_GEL, type TechnicalLabourKey } from '@/lib/design/technical/technicalRates';
import { isTrimSurface } from '@/lib/design/finishes/trims';
import { radiatorSections } from '@/lib/design/technical/radiators';
import { isEquipmentKind, pointProductKind, type EquipmentProductKind } from '@/lib/design/technical/equipment';
import { kitchenMaterialOf, measureKitchens } from '@/lib/design/layout/kitchen';
import { namesWithVariant } from '@/lib/design/products/variants';
import { finishCoverage, isBaseFinish, type FinishCoverage } from '@/lib/design/finishes/zones';
import { visibleFinishes } from '@/lib/design/finishes/finishQuantity';
import { decorPurchases } from '@/lib/design/decor/quantities';
import { tickFor, tickedOff, validQuantity, type Quantities } from './ticks';
import type {
  DesignCost,
  DesignScene,
  ElectricalPoint,
  FloorPlan,
  Opening,
  SceneProduct,
  SceneStore,
  StoreBasket,
  SurfaceFinish,
  TechnicalPoint,
} from '@/lib/design/types';
import { archetypeLabel } from '@/lib/design/products/catalog';
import { underCeiling } from '@/lib/design/rules/rules';

export interface PriceOptions {
  /** Only used in `full` mode; ignored for design-only projects. */
  homeState?: HomeState;
  /** Rate book for the `full`-mode materials and labour; the shipped defaults when omitted. */
  book?: RateBook;
  /** Basket line labels for finishes, in the user's language. Georgian for any that are omitted. */
  surfaceLabels?: Partial<SurfaceLabels>;
  /** The same for doors, windows, fittings and radiators. Georgian for any that are omitted. */
  productLabels?: Partial<ProductLabels>;
  /** Language for the furniture line labels (archetype names). Georgian when omitted. */
  locale?: 'ka' | 'en' | 'ru';
  /** The works ticked on the technical step; the plan's own list when omitted. */
  works?: string[] | null;
  /**
   * What the flat already has and must not be charged for (`lib/design/existing`). The
   * plan's own list when omitted, which in turn falls back to the home state's default —
   * so a green frame is not billed for the floor it is standing on.
   */
  existing?: readonly string[] | null;
  /** Laminate or parquet, plasterboard or a stretch ceiling; the plan's own when omitted. */
  choices?: Partial<WorkChoices> | null;
  /**
   * Product lines of the caller's own, priced with everything else — ticked, basketed and
   * charged delivery with the rest (`bucket` 'products' or 'furniture'): the calculator's picks
   * that are neither a room's floor or walls nor a door, a window, a fitting or a radiator on
   * its board (sanitary ware, a pendant), and its furniture, which is picked, not placed.
   */
  extraLines?: BudgetLine[];
  /**
   * Counts that replace what the plan says, where the caller knows the plan says nothing: the
   * calculator estimates the doors, the partitions and the points from its rooms when its board
   * has none drawn (`lib/calculator/boardCounts`). The design passes none.
   */
  counts?: Partial<EstimateCounts> | null;
  /**
   * The calculation's own sheet (`calculationCost`): the floor's laying labour by the rooms' types,
   * as the calculator's engine always prices it. Unset — a design's budget — it follows what the
   * design lays (`tiledShares`): a kitchen floored in laminate is laid as laminate.
   */
  floorLabourByRoomType?: boolean;
}

/** The categories laid as tiles (a wall tile laid on a floor too): tiling labour, not laying. */
const TILE_CATEGORIES: ReadonlySet<string> = new Set(['floor-tiles', 'wall-tiles']);

/**
 * Of each room's floor, the part the design lays in tiles, read off its whole-floor products (a
 * floor two products share by their shares); a room whose floor has no product is left out — laid
 * by its type (`EstimateOptions.tiledShare`).
 */
function tiledShares(finishes: SurfaceFinish[]): Record<string, number> {
  const parts = new Map<string, { tiled: number; all: number }>();
  for (const finish of finishes) {
    if (finish.surface !== 'floor' || !finish.product || !isBaseFinish(finish)) continue;
    const part = Math.max(0, finish.share ?? 1);
    const entry = parts.get(finish.roomId) ?? { tiled: 0, all: 0 };
    entry.all += part;
    if (TILE_CATEGORIES.has(finish.product.categorySlug ?? '')) entry.tiled += part;
    parts.set(finish.roomId, entry);
  }
  return Object.fromEntries([...parts].filter(([, e]) => e.all > 0).map(([roomId, e]) => [roomId, e.tiled / e.all]));
}

export type SurfaceLabels = Record<'floor' | 'wall' | 'ceiling' | 'skirting' | 'cornice', string>;

const DEFAULT_SURFACE_LABELS: SurfaceLabels = {
  floor: 'იატაკის საფარი',
  wall: 'კედლის საფარი',
  ceiling: 'ჭერის საფარი',
  skirting: 'იატაკის პლინტუსი',
  cornice: 'ჭერის პლინტუსი',
};

/**
 * What a basket line is when it is neither furniture (its archetype says) nor a finish (its
 * surface does): the kind of opening, the radiator, the equipment, the kind of fitting — the
 * four sockets as one, since one socket product serves them all — or a kitchen made to measure.
 */
export type ProductLabelKey = 'door' | 'entrance_door' | 'window' | 'radiator' | EquipmentProductKind | 'kitchen_run' | 'kitchen_wall' | 'kitchen_island' | 'decor' | 'boiler_cabinet' | 'socket' | Exclude<ElectricalPoint['kind'], `socket${string}`>;
export type ProductLabels = Record<ProductLabelKey, string>;

const DEFAULT_PRODUCT_LABELS: ProductLabels = {
  door: 'შიდა კარი',
  entrance_door: 'შესასვლელი კარი',
  window: 'ფანჯარა',
  radiator: 'რადიატორი',
  socket: 'როზეტი',
  switch: 'ჩამრთველი',
  switch_two_way: 'გამავალი ჩამრთველი',
  tv: 'ტელევიზორი',
  internet: 'ინტერნეტი',
  light_ceiling: 'ჭერის განათება',
  light_wall: 'კედლის სანათი',
  light_spot: 'სპოტი',
  light_strip: 'LED ლენტი',
  light_furniture: 'ავეჯის განათება',
  electrical_panel: 'ელექტრო ფარი',
  boiler: 'ბოილერი',
  ac_unit: 'კონდიციონერი',
  cooker_hood: 'სამზარეულოს გამწოვი',
  bathroom_fan: 'გამწოვი ვენტილატორი',
  floor_drain: 'იატაკის ტრაპი',
  kitchen_run: 'სამზარეულოს ავეჯი — ინდივიდუალური დამზადება',
  kitchen_island: 'სამზარეულოს კუნძული — ინდივიდუალური დამზადება',
  kitchen_wall: 'სამზარეულოს ზედა კარადები — ინდივიდუალური დამზადება',
  decor: 'კედლის დეკორი — დამზადება ზომაზე',
  boiler_cabinet: 'ქვაბის ვენტილირებადი კარადა — დამზადება ზომაზე',
};

const fittingLabelKey = (kind: ElectricalPoint['kind']): ProductLabelKey => (kind.startsWith('socket') ? 'socket' : (kind as ProductLabelKey));

/** `products` is the calculator's own: whatever was picked from its catalogue that no shop card holds. */
export type BudgetSection = 'furniture' | 'lighting' | 'finishes' | 'products' | 'openings' | 'electrical' | 'plumbing' | 'heating' | 'climate' | 'materials' | 'labour' | 'delivery';

/** One row of the budget: what, how much, at what price. */
export interface BudgetLine {
  section: BudgetSection;
  /** A stable key: a product id, a material or labour key, or a `budget.lines` dictionary key. */
  key: string;
  /** What the row is, when it is a product or a room; keys the UI translates otherwise. */
  name?: string;
  roomName?: string;
  qty: number;
  unit: 'piece' | 'm2' | 'm' | 'unit' | string;
  unitPrice: number;
  total: number;
  /** A rate-book or catalogue-free estimate rather than a real product's price. */
  estimated: boolean;
  /**
   * The line's own key (`lib/design/ticks`): what a tick and a changed quantity are kept
   * under. Every line has one — a product, but also a bag of plaster and an hour of the
   * electrician: the person decides what of the estimate they are taking, all of it. Only
   * delivery has none, because it is not chosen; it follows from what the stores bring.
   */
  tick?: string;
  /**
   * Ticked off: the line stays on the sheet, where it was, so it can be put back — but it
   * counts for nothing. Every total, section and basket leaves it out.
   */
  excluded?: boolean;
  /**
   * What the sheet worked the quantity out to be, when the person has set their own
   * (`scene.quantities`): `qty` and `total` are then theirs, and this is shown beside them so
   * the original is never lost from view.
   */
  originalQty?: number;
  /** Which of the cost's totals the line counts towards. */
  bucket?: CostBucket;
  /**
   * The catalogue product a product line is: its names in three languages, its category and
   * the shop that sells it, carrying the *line's* quantity and total — a folded line is every
   * instance together, not the first of them. A line that has one is something a store is
   * asked for; the baskets, the checkout dialogue and the orders are read off these and
   * nothing else (`orderedLines`).
   */
  product?: SceneProduct;
  /** What that product is here — "Sofa", "Wall covering", "Interior door" — in the caller's language, for the basket. */
  item?: string;
}

/** The totals of `DesignCost`, by the lines that make each one up. */
export type CostBucket = 'furniture' | 'finishes' | 'products' | 'materials' | 'labour' | 'openings' | 'technical' | 'delivery';

/** A budget line that is a product somebody sells. */
export type ProductLine = BudgetLine & { product: SceneProduct };

/**
 * What is being bought: every product line still ticked, in the order the budget lists them.
 * The one list the baskets, the checkout dialogue (`designCheckoutPart`) and the orders
 * (`sceneLinesByStore`) are made from, so none of them can disagree with the sheet the
 * person was looking at when they pressed the button.
 */
export function orderedLines(cost: Pick<DesignCost, 'lines'>): ProductLine[] {
  return cost.lines.filter((line): line is ProductLine => !!line.product && !line.excluded);
}

/** A line's product as the line counts it: the snapshot with the folded quantity and total. */
function lineProduct(product: SceneProduct, qty: number, total: number): SceneProduct {
  return { ...product, qty, totalPrice: total };
}

/**
 * A line as the person left it: ticked off or not, at the quantity they set. The edits are
 * applied in one place, after every section has worked out what *it* thinks the line is —
 * which is what keeps the original on the sheet beside the edit, and why a ticked-off line
 * still stands exactly where it stood.
 */
export function withEdits(line: BudgetLine, isOut: (tick: string, productId?: number | null) => boolean, quantities: Quantities): BudgetLine {
  if (!line.tick) return line;
  let next = line;
  const wanted = quantities[line.tick];
  if (validQuantity(wanted) && Math.abs(wanted - line.qty) > 1e-9) {
    const total = round2(wanted * line.unitPrice);
    next = { ...next, originalQty: line.qty, qty: wanted, total, ...(line.product ? { product: lineProduct(line.product, wanted, total) } : {}) };
  }
  if (isOut(line.tick, line.product?.productId)) next = { ...next, excluded: true };
  return next;
}

export function priceScene(
  plan: FloorPlan,
  scene: DesignScene,
  options: PriceOptions = {}
): DesignCost {
  const roomName = new Map(plan.rooms.map((r) => [r.id, r.name]));
  const locale = options.locale ?? 'ka';
  // Every section first says what it works the flat out to be — `raw`, the original sheet.
  // The person's own edits come after, in one pass: lines ticked off (`scene.excluded`) and
  // quantities they set themselves (`scene.quantities`). A ticked-off line stays in `lines`,
  // flagged, exactly where it would otherwise be — a sheet that reshuffles itself under the
  // pointer every time a box is ticked cannot be read — and out of every total and basket.
  // What a tick takes out is *that line*: unticking a socket leaves the electrician's point,
  // because a socket somebody already owns still has to be wired — and the point has a tick
  // of its own for the person who is wiring it themselves.
  const raw: BudgetLine[] = [];
  /** Which room an item or kitchen line belongs to, for the per-room totals. */
  const roomOf = new Map<string, string>();

  // --- furniture ---
  // A made-to-measure kitchen is quoted by its façade, not by the model's price — the model
  // is only what is drawn. Its lines come below, with the measurement on them: in a chosen
  // material, the kitchen maker's product (their shop is sent the order); with none, a
  // joiner's estimate that no store is sent.
  const kitchens = measureKitchens(scene.items, plan.rooms);
  const measured = new Set(kitchens.map((k) => k.itemId));

  for (const item of scene.items) {
    const product = item.product;
    if (!product || measured.has(item.id)) continue;
    const isLight = item.slot === 'pendant' || item.slot === 'floor_lamp';
    // One line per placed piece, ticked on its own: the same bed in four bedrooms is four
    // lines, and unticking one of them is not unticking the other three.
    const tick = tickFor.item(item.id);
    roomOf.set(tick, item.roomId);
    raw.push({
      section: isLight ? 'lighting' : 'furniture',
      bucket: 'furniture',
      key: `product-${product.productId}`,
      tick,
      // In a material variant, its name after the product's: "Sofa Lund — black leather".
      name: localizedName(namesWithVariant(product), locale),
      roomName: roomName.get(item.roomId),
      qty: product.qty,
      unit: product.unit,
      unitPrice: product.pricePerUnit,
      total: product.totalPrice,
      estimated: false,
      product,
      item: archetypeLabel(item.kind, locale),
    });
  }

  // The kitchens, one line each, measured by the façade: in the material chosen for it, the
  // kitchen maker's product at its price per m² — a real line their shop is sent — else what a
  // joiner measures (the façade in m², the worktop by the metre) at the market rates, marked as
  // the estimate it is until a joiner quotes.
  for (const kitchen of kitchens) {
    const tick = tickFor.kitchen(kitchen.itemId);
    roomOf.set(tick, kitchen.roomId);
    const placed = scene.items.find((i) => i.id === kitchen.itemId);
    const material = placed ? kitchenMaterialOf(placed) : null;
    if (material) {
      const label = kitchen.slot;
      raw.push({
        section: 'furniture',
        bucket: 'furniture',
        key: `product-${material.productId}`,
        tick,
        name: localizedName(material, locale),
        roomName: kitchen.roomName,
        qty: kitchen.totalM2,
        unit: 'm2',
        unitPrice: material.pricePerUnit,
        total: kitchen.totalGel,
        estimated: false,
        product: lineProduct(material, kitchen.totalM2, kitchen.totalGel),
        item: options.productLabels?.[label] ?? DEFAULT_PRODUCT_LABELS[label],
      });
      continue;
    }
    raw.push({
      section: 'furniture',
      bucket: 'furniture',
      key: `${kitchen.slot}_custom`,
      tick,
      roomName: kitchen.roomName,
      qty: kitchen.totalM2,
      unit: 'm2',
      unitPrice: kitchen.totalM2 > 0 ? round2(kitchen.totalGel / kitchen.totalM2) : 0,
      total: kitchen.totalGel,
      estimated: true,
    });
  }

  // --- surface finishes ---
  // Every floor and wall the flat is shown in is a product, in either mode and whatever
  // condition the home is in: the style's own (`styleFinish` — the bathroom's tiles, the
  // bedroom's laminate and paint) or one somebody chose. The design shows the flat in partner
  // products, and those are what it buys; a surface the person means to keep is ticked off on
  // the summary. Each is bought only where it shows: the paint under a tiled strip, the laminate
  // under painted floor tiles, the first colour of a strip painted twice are not bought as well
  // (`visibleFinishes`). A finish with no product (the style's look where the catalogue had
  // nothing) costs nothing. What the flat already has is left out altogether, line, basket
  // and total.
  const full = scene.mode === 'full';
  const have = alreadyHave(options.existing ?? plan.technical?.existing ?? defaultExistingForHomeState(full ? options.homeState : null));
  const priced = visibleFinishes(scene.finishes, plan.rooms).filter((f) => !have.surface(f.surface));
  // Which surfaces each product lies on, for the basket's label: one tile on a bathroom's
  // floor and its walls is one line, and says both.
  const surfacesOf = new Map<number, SurfaceFinish['surface'][]>();
  for (const finish of priced) {
    if (!finish.product) continue;
    const surfaces = surfacesOf.get(finish.product.productId) ?? [];
    if (!surfaces.includes(finish.surface)) surfaces.push(finish.surface);
    surfacesOf.set(finish.product.productId, surfaces);
  }
  // Bought the way a shop sells it (`finishPurchase`): tiles and laminate with the cutting waste,
  // paint in whole tins by what one covers — over every room a product is on, so a paint over
  // five rooms is its tins rounded up once. The calculator buys its picks the same way.
  const finishArea = new Map<number, number>();
  for (const entry of finishCoverage(priced)) {
    finishArea.set(entry.product.productId, entry.areaM2);
    const bought = finishPurchase(entry);
    raw.push({
      section: 'finishes',
      bucket: 'finishes',
      key: `product-${entry.product.productId}`,
      tick: tickFor.finish(entry.product.productId),
      name: localizedName(entry.product, locale),
      roomName: entry.rooms.map((id) => roomName.get(id) ?? id).join(', '),
      qty: bought.qty,
      unit: bought.unit,
      unitPrice: bought.unitPrice,
      total: bought.total,
      estimated: false,
      product: { ...lineProduct(entry.product, bought.qty, bought.total), unit: bought.productUnit, pricePerUnit: bought.unitPrice },
      item: (surfacesOf.get(entry.product.productId) ?? []).map((surface) => options.surfaceLabels?.[surface] ?? DEFAULT_SURFACE_LABELS[surface]).join(', '),
    });
  }
  // --- custom decor ---
  // The wall decor built in code (slats, slabs, mouldings, niches, light lines…) is bought by its
  // materials, each measured from the pieces' geometry (`decorPurchases`) at the catalogue's price
  // per m², metre or piece: one line per material across the flat — its workshop is sent one order.
  // An LED line is lighting; the rest is finishing.
  for (const purchase of decorPurchases(scene.decor, plan.rooms.map((r) => underCeiling(r, plan)))) {
    const tick = tickFor.decor(purchase.product.productId);
    raw.push({
      section: purchase.product.categorySlug === 'decor-led' ? 'lighting' : 'finishes',
      bucket: 'finishes',
      key: `decor-${purchase.product.productId}`,
      tick,
      name: localizedName(purchase.product, locale),
      qty: purchase.qty,
      unit: purchase.unit,
      unitPrice: purchase.product.pricePerUnit,
      total: purchase.total,
      estimated: false,
      product: lineProduct(purchase.product, purchase.qty, purchase.total),
      item: options.productLabels?.decor ?? DEFAULT_PRODUCT_LABELS.decor,
    });
  }

  // A skirting board or cornice somebody chose is fitted by the metre, in either mode:
  // choosing it is asking for it — and one ticked off the order is fitted all the same. The
  // style's own mouldings (`styleTrim`, `origin: 'style'`) are fitted only in a renovation: in a
  // design-only project nobody chose them, and the style's floors and walls get no fitting either.
  const fitted = (f: SurfaceFinish) => f.product != null && isTrimSurface(f.surface) && (full || f.origin !== 'style');
  const trimMetres = round2(priced.reduce((sum, f) => sum + (fitted(f) ? f.product!.qty : 0), 0));
  if (trimMetres > 0) {
    // A rate the admin switched off is not in the book, and is not charged.
    const price = options.book ? options.book.labour.trim_install?.price : TRIM_INSTALL_DEFAULT_GEL;
    if (price != null) raw.push({ section: 'labour', bucket: 'labour', key: 'trim_install', tick: tickFor.labour('trim_install'), qty: trimMetres, unit: 'm', unitPrice: price, total: round2(trimMetres * price), estimated: true });
  }

  // --- renovation work, when this is not a design-only project ---
  // The phases the estimate runs: the ticked works (or the home state), less whatever the
  // flat already has — a flat that is already wired is not wired again.
  const homeState = options.homeState ?? 'white_frame';
  const phases = full ? withoutExisting(effectivePhases(homeState, options.works ?? plan.technical?.works ?? null), have) : [];
  const productLabels: ProductLabels = { ...DEFAULT_PRODUCT_LABELS, ...options.productLabels };
  // The points the plan holds are what the phases count: the electrician's points, the
  // plumber's, the radiators — so the estimate's lines and the points' own are one and the same.
  // A hanging lamp's outlet is wired like any point, but the lamp is the furniture's: no second one is bought for it.
  const outlets = new Set((scene.electrical ?? []).filter((p) => isLampOutlet(p, scene.items)).map((p) => p.id));
  const technical = technicalWork(plan, scene.electrical ?? [], full, phases, options.book, roomName, locale, have, productLabels, outlets);
  if (full && phases.length > 0) {
    const { materials, workerCosts } = engineEstimate(plan, homeState, phases, technical.counts, options, options.floorLabourByRoomType ? null : tiledShares(scene.finishes));
    for (const m of materials) {
      raw.push({ section: 'materials', bucket: 'materials', key: m.key, tick: tickFor.material(m.key), name: m.labelKa, qty: m.qty, unit: m.unit, unitPrice: m.estimatedPriceGEL ?? 0, total: round2(m.qty * (m.estimatedPriceGEL ?? 0)), estimated: true });
    }
    for (const w of workerCosts) {
      raw.push({ section: 'labour', bucket: 'labour', key: w.key, tick: tickFor.labour(w.key), name: w.labelKa, qty: w.qty, unit: w.qtyUnit, unitPrice: w.pricePerQty, total: w.totalGEL, estimated: true });
    }
  }

  // --- doors and windows, sockets, lights, pipes ---
  if (!have.has('openings')) raw.push(...priceOpenings(plan, full, phases, roomName, locale, productLabels));
  raw.push(...technical.lines);
  // --- the caller's own products: the calculator's other picks, its furniture ---
  raw.push(...(options.extraLines ?? []));

  // --- the person's edits, and everything that is counted, counted off the result ---
  const isOut = tickedOff(scene.excluded);
  const quantities = scene.quantities ?? {};
  const lines = raw.map((line) => withEdits(line, isOut, quantities));
  const counted = lines.filter((line) => !line.excluded);
  const sumOf = (bucket: CostBucket, only?: (line: BudgetLine) => boolean) => round2(counted.reduce((s, l) => s + (l.bucket === bucket && (!only || only(l)) ? l.total : 0), 0));
  const furnitureTotal = sumOf('furniture');
  const lightingTotal = sumOf('furniture', (l) => l.section === 'lighting');
  const finishesTotal = sumOf('finishes');
  const materialsTotal = sumOf('materials');
  const labourTotal = sumOf('labour');
  const openingsTotal = sumOf('openings');
  const technicalTotal = sumOf('technical');
  const productsTotal = sumOf('products');
  // Unforeseen costs belong to the renovation, not to what is bought: a share of the bulk
  // materials and the labour, in a renovation only — never of the furniture or the products.
  const renovationWork = full ? counted.reduce((s, l) => s + (l.section === 'materials' || l.section === 'labour' ? l.total : 0), 0) : 0;
  const contingencyTotal = round2((renovationWork * CONTINGENCY_PCT) / 100);
  // What is being bought, for the "m² per material" list: the finishes still ticked.
  const finishOut = new Set(lines.filter((l) => l.bucket === 'finishes' && l.excluded).map((l) => l.product?.productId));
  const coverage = finishCoverage(priced.filter((f) => !f.product || !finishOut.has(f.product.productId)));

  // Per room: a piece and a kitchen in their own room, a finish in each room it lies in (in
  // the proportion the line was changed by), an estimate where it names exactly one room.
  const perRoom = new Map<string, number>();
  const credit = (roomId: string | undefined, amount: number) => {
    if (roomId) perRoom.set(roomId, (perRoom.get(roomId) ?? 0) + amount);
  };
  const byName = new Map([...roomName.entries()].map(([id, name]) => [name, id]));
  for (const line of counted) {
    if (line.bucket === 'furniture') credit(roomOf.get(line.tick ?? '') ?? (line.roomName ? byName.get(line.roomName) : undefined), line.total);
    else if (line.bucket === 'openings' || line.bucket === 'technical' || line.bucket === 'products') credit(line.roomName ? byName.get(line.roomName) : undefined, line.total);
  }
  // A finish's line is shared by the rooms it lies in, by the area it covers in each.
  for (const finish of priced) {
    if (!finish.product) continue;
    const line = counted.find((l) => l.bucket === 'finishes' && l.product?.productId === finish.product!.productId);
    const area = finishArea.get(finish.product.productId) ?? 0;
    if (!line || area <= 0) continue;
    credit(finish.roomId, (line.total * finish.product.qty) / area);
  }

  // --- the baskets: what each store is asked for ---
  // Read off the lines once every section has had its say, not gathered along the way: they
  // were filled in the furniture loop and the finishes loop and nowhere else, so a door from
  // one shop and a socket from another were priced above and belonged to no basket — and a
  // shop that sold the flat nothing but its doors charged no delivery for bringing them.
  const basketsByStore = new Map<number | 'none', StoreBasket>();
  for (const line of orderedLines({ lines })) {
    const key = line.product.store?.id ?? 'none';
    let basket = basketsByStore.get(key);
    if (!basket) {
      basket = { store: line.product.store, lines: [], subtotal: 0, deliveryFee: 0 };
      basketsByStore.set(key, basket);
    }
    basket.lines.push({ item: line.item ?? '', roomName: line.roomName ?? '', product: line.product });
    basket.subtotal = round2(basket.subtotal + line.total);
  }

  // --- delivery, once per store, on everything that store is bringing ---
  const baskets = [...basketsByStore.values()].sort((a, b) => b.subtotal - a.subtotal);
  let deliveryTotal = 0;
  for (const basket of baskets) {
    basket.deliveryFee = deliveryFeeFor(basket.store, basket.subtotal);
    deliveryTotal += basket.deliveryFee;
    if (basket.deliveryFee > 0) {
      lines.push({ section: 'delivery', bucket: 'delivery', key: `delivery-${basket.store?.id ?? 'none'}`, name: basket.store ? localizedName(basket.store, locale) : undefined, qty: 1, unit: 'piece', unitPrice: basket.deliveryFee, total: basket.deliveryFee, estimated: false });
    }
  }

  const grandTotal = round2(furnitureTotal + finishesTotal + materialsTotal + labourTotal + deliveryTotal + openingsTotal + technicalTotal + productsTotal);

  return {
    furnitureTotal,
    lightingTotal,
    finishesTotal,
    materialsTotal,
    labourTotal,
    deliveryTotal: round2(deliveryTotal),
    openingsTotal,
    technicalTotal,
    productsTotal,
    grandTotal,
    contingencyTotal,
    perRoom: plan.rooms.map((room) => ({
      roomId: room.id,
      roomName: room.name,
      total: round2(perRoom.get(room.id) ?? 0),
    })),
    baskets,
    lines,
    coverage,
    kitchens,
  };
}

/**
 * What a finish's area is bought as: whole units of what the product is sold by, with the
 * cutting waste — the calculator's rule (`finishPickQuantity`), so both buy a product the same
 * way. A moulding is bought by the metre as it is; a snapshot from before `sale` by the m².
 */
export function finishPurchase(entry: Pick<FinishCoverage, 'product' | 'areaM2' | 'unit' | 'total'>): { qty: number; unit: string; productUnit: string; unitPrice: number; total: number } {
  const product = entry.product;
  if (entry.unit === 'linear_m') return { qty: entry.areaM2, unit: 'm', productUnit: product.unit, unitPrice: product.pricePerUnit, total: entry.total };
  const sale = product.sale;
  if (!sale) return { qty: entry.areaM2, unit: 'm2', productUnit: product.unit, unitPrice: product.pricePerUnit, total: entry.total };
  const qty = finishPickQuantity({ unit: sale.unit as SelectedProduct['unit'], categorySlug: product.categorySlug ?? undefined, coveragePerUnit: sale.coveragePerUnit }, entry.areaM2);
  return { qty, unit: sale.unit === 'linear_m' ? 'm' : sale.unit, productUnit: sale.unit, unitPrice: sale.pricePerUnit, total: round2(qty * sale.pricePerUnit) };
}

function localizedName(row: { nameKa: string; nameEn?: string | null; nameRu?: string | null }, locale: 'ka' | 'en' | 'ru'): string {
  if (locale === 'en') return row.nameEn || row.nameKa;
  if (locale === 'ru') return row.nameRu || row.nameEn || row.nameKa;
  return row.nameKa;
}

/**
 * Doors and windows: the product each one is, or an estimate where none is chosen. An
 * interior door exists twice in the plan (once per room), so a pair counts once. In a
 * renovation with the doors-and-windows phase ticked every opening is new; otherwise only
 * the ones the person added themselves are priced — the rest are already in the wall.
 */
export function priceOpenings(plan: FloorPlan, full: boolean, phases: number[], roomName: Map<string, string>, locale: 'ka' | 'en' | 'ru' = 'ka', labels: ProductLabels = DEFAULT_PRODUCT_LABELS): BudgetLine[] {
  const all = full && phases.includes(DOORS_PHASE);
  const seen = new Set<string>();
  const lines: BudgetLine[] = [];
  const byProduct = new Map<number, { product: SceneProduct; label: ProductLabelKey; qty: number; total: number; rooms: Set<string> }>();
  // The flat has one front door (`frontDoor`, as `withOpeningProducts` buys it): a line is the
  // entrance door when it holds that one, whichever of its doors comes first; any other door on an
  // outside wall is a door when bought, a balcony door when estimated (`openingEstimateKey`).
  const front = frontDoor(plan.rooms)?.opening.id ?? null;
  for (const room of plan.rooms) {
    // The two halves of an interior door are listed in the same order on both sides of the
    // wall, so the n-th door between rooms A and B is one door however its halves sit.
    const ordinal = new Map<string, number>();
    for (const opening of room.openings) {
      if (opening.connectsToRoomId) {
        const pairKey = [room.id, opening.connectsToRoomId].sort().join('|') + `|${opening.kind}`;
        const n = ordinal.get(pairKey) ?? 0;
        ordinal.set(pairKey, n + 1);
        const key = `${pairKey}|${n}`;
        if (seen.has(key)) continue;
        seen.add(key);
      }
      if (!all && opening.origin !== 'user') continue;
      // A balcony's railing is not sold and not fitted: it stands in the price nowhere.
      if (opening.kind === 'railing') continue;
      if (opening.product && opening.kind !== 'archway') {
        const label: ProductLabelKey = opening.kind === 'window' ? 'window' : opening.id === front ? 'entrance_door' : 'door';
        const bought = byProduct.get(opening.product.productId) ?? { product: opening.product, label, qty: 0, total: 0, rooms: new Set<string>() };
        if (label === 'entrance_door') bought.label = label;
        bought.qty += 1;
        bought.total = round2(bought.total + opening.product.pricePerUnit);
        bought.rooms.add(room.id);
        byProduct.set(opening.product.productId, bought);
        continue;
      }
      const line = openingLine(opening, opening.id === front, roomName.get(room.id));
      if (line) lines.push(line);
    }
  }
  for (const bought of byProduct.values()) {
    lines.push({ section: 'openings', bucket: 'openings', key: `product-${bought.product.productId}`, tick: tickFor.opening(bought.product.productId), name: localizedName(bought.product, locale), roomName: [...bought.rooms].map((id) => roomName.get(id) ?? id).join(', ') || undefined, qty: bought.qty, unit: 'piece', unitPrice: bought.product.pricePerUnit, total: bought.total, estimated: false, product: lineProduct(bought.product, bought.qty, bought.total), item: labels[bought.label] });
  }
  return lines;
}

/**
 * What a door or window without a product is priced as: a window; an interior door; the flat's
 * front door (`frontDoor`) an entrance door; any other door on an outside wall — a balcony's door
 * out — a balcony door, a glazed door in the windows' category (the owner's decision 7, 23 Nov
 * 2026: metal-plastic, aluminium or wood, as the windows are), never an entrance door. Null for an
 * archway or a railing.
 */
export type OpeningEstimateKey = 'window' | 'door' | 'entrance_door' | 'balcony_door';
export function openingEstimateKey(opening: Pick<Opening, 'kind' | 'exterior'>, front: boolean): OpeningEstimateKey | null {
  if (opening.kind === 'window') return 'window';
  if (opening.kind !== 'door') return null;
  if (!opening.exterior) return 'door';
  return front ? 'entrance_door' : 'balcony_door';
}

/**
 * What a door or window without a product is estimated at (`openingEstimateKey`): a window and a
 * balcony door by their area at the window's rate, an interior or entrance door apiece, the
 * material weighing in. `front` says the opening is the flat's front door. Nothing for an archway
 * or a railing.
 */
export function openingEstimate(opening: Pick<Opening, 'kind' | 'exterior' | 'material' | 'widthM' | 'heightM'>, front: boolean): { qty: number; unit: 'piece' | 'm2'; unitPrice: number; total: number } | null {
  const key = openingEstimateKey(opening, front);
  if (!key) return null;
  if (key === 'window' || key === 'balcony_door') {
    const factor = OPENING_MATERIAL_FACTOR[opening.material ?? 'pvc'] ?? 1;
    const area = Math.max(0.5, round2(opening.widthM * opening.heightM));
    const unitPrice = round2(OPENING_ESTIMATE_GEL.window * factor);
    return { qty: area, unit: 'm2', unitPrice, total: round2(area * unitPrice) };
  }
  const base = key === 'entrance_door' ? ENTRANCE_DOOR_GEL : OPENING_ESTIMATE_GEL.door;
  const unitPrice = round2(base * (opening.material ? OPENING_MATERIAL_FACTOR[opening.material] ?? 1 : 1));
  return { qty: 1, unit: 'piece', unitPrice, total: unitPrice };
}

function openingLine(opening: Opening, front: boolean, roomName?: string): BudgetLine | null {
  const key = openingEstimateKey(opening, front);
  const estimate = openingEstimate(opening, front);
  if (!key || !estimate) return null;
  return { section: 'openings', bucket: 'openings', key, tick: tickFor.openingEstimate(opening.id), roomName, ...estimate, estimated: true };
}

/** The phases of the estimate (`lib/calculator/constants`) the studio's own lines key on. */
const HEATING_PHASE = 2;
const ELECTRICAL_PHASE = 4;
const PLUMBING_PHASE = 7;
const DOORS_PHASE = 13;

/** Which labour lines the renovation's phases price from the plan's points, by the phase that does. */
const PHASE_OF_LABOUR: Partial<Record<TechnicalLabourKey, number>> = {
  electric_point: ELECTRICAL_PHASE,
  plumbing_install: PLUMBING_PHASE,
  radiator_mount: HEATING_PHASE,
  heating_piping: HEATING_PHASE,
};

/** The phases that would redo what the flat already has (`lib/design/existing`). */
const PHASES_ALREADY_DONE: Partial<Record<ExistingKey, number[]>> = {
  electrical: [ELECTRICAL_PHASE],
  plumbing: [PLUMBING_PHASE],
  heating: [HEATING_PHASE],
  openings: [DOORS_PHASE],
  floor: [10, 11],
  wall: [6],
  ceiling: [12],
};

function withoutExisting(phases: number[], have: AlreadyHave): number[] {
  const done = new Set(EXISTING_KEYS.flatMap((key) => (have.has(key) ? PHASES_ALREADY_DONE[key] ?? [] : [])));
  return phases.filter((phase) => !done.has(phase));
}

/** The technical works a renovation's budget can be missing without a word (`missingTechnical`). */
export type TechnicalGap = 'heating' | 'plumbing' | 'electrical_panel' | 'boiler';

/**
 * What a renovation does but its plan holds no point of, so the budget has no line for it. The
 * technical points are set in the studio, not on a step of a renovation's own walk
 * (`designStepOrder`), and nothing asked for them: the budget says what it leaves out. Nothing in
 * a design-only project, for what the flat already has, or for a phase that does not run.
 */
export function missingTechnical(plan: FloorPlan, options: Pick<PriceOptions, 'homeState' | 'works' | 'existing'> & { mode: DesignScene['mode'] }): TechnicalGap[] {
  if (options.mode !== 'full') return [];
  const homeState = options.homeState ?? 'white_frame';
  const have = alreadyHave(options.existing ?? plan.technical?.existing ?? defaultExistingForHomeState(homeState));
  const phases = withoutExisting(effectivePhases(homeState, options.works ?? plan.technical?.works ?? null), have);
  const kinds = new Set((plan.technical?.points ?? []).map((p) => p.kind));
  const gaps: TechnicalGap[] = [];
  if (phases.includes(HEATING_PHASE) && !kinds.has('radiator')) gaps.push('heating');
  if (phases.includes(PLUMBING_PHASE) && !['water_supply', 'water_hot', 'sewer'].some((k) => kinds.has(k as never))) gaps.push('plumbing');
  if (phases.includes(ELECTRICAL_PHASE) && !kinds.has('electrical_panel')) gaps.push('electrical_panel');
  if (phases.includes(HEATING_PHASE) && !kinds.has('boiler')) gaps.push('boiler');
  return gaps;
}

/**
 * The points' own lines, and the points the renovation's phases count instead. A point's
 * labour — and the pipes of a plumbing point — belong to exactly one of the two: to the phase
 * when that phase is being done (it prices every point the plan holds, `counts`), to the
 * point's own line when it is not (a socket added to a flat nobody is rewiring). The fitting
 * or the equipment itself (the socket plate, the radiator, the boiler) is always the point's.
 */
function technicalWork(plan: FloorPlan, electrical: ElectricalPoint[], full: boolean, phases: number[], book: RateBook | undefined, roomName: Map<string, string>, locale: 'ka' | 'en' | 'ru', have: AlreadyHave, labels: ProductLabels, lampOutlets: ReadonlySet<string> = new Set()): { lines: BudgetLine[]; counts: Pick<EstimateCounts, 'electricPoints' | 'plumbingPoints' | 'radiators'> } {
  const lines: BudgetLine[] = [];
  const counts = { electricPoints: 0, plumbingPoints: 0, radiators: 0 };
  // Null for a rate the admin switched off: it is not in the book, and its work is not charged.
  const labourPrice = (key: TechnicalLabourKey): number | null => (book ? (book.labour[key]?.price ?? null) : TECHNICAL_LABOUR_DEFAULT_GEL[key]);
  const electricalOn = full && phases.includes(ELECTRICAL_PHASE);
  const plumbingOn = full && phases.includes(PLUMBING_PHASE);
  const heatingOn = full && phases.includes(HEATING_PHASE);
  const owned = (key: TechnicalLabourKey): boolean => full && PHASE_OF_LABOUR[key] != null && phases.includes(PHASE_OF_LABOUR[key]!);
  const count = (key: TechnicalLabourKey, units: number) => {
    if (key === 'electric_point') counts.electricPoints = round2(counts.electricPoints + units);
    else if (key === 'plumbing_install') counts.plumbingPoints = round2(counts.plumbingPoints + units);
    else if (key === 'radiator_mount') counts.radiators = round2(counts.radiators + units);
  };

  // Electrical points. A point that is a real product is a product line at its price — the
  // same product across points folds into one row — and the rest are estimates grouped by
  // kind, so the budget reads "12 × socket" not twelve rows. The labour is per point either way.
  const byKind = new Map<string, { point: ElectricalPoint; units: number; labourUnits: number }>();
  const byProduct = new Map<number, { product: NonNullable<ElectricalPoint['product']>; label: ProductLabelKey; qty: number; total: number; light: boolean; rooms: Set<string> }>();
  for (const point of electrical) {
    if (!(electricalOn || point.origin === 'user')) continue;
    // Already wired, or already lit: the flat came with it.
    if (have.has(point.kind.startsWith('light_') ? 'lighting' : 'electrical')) continue;
    const perMetre = point.kind === 'light_strip' || point.kind === 'light_furniture';
    const units = perMetre ? (point.lengthM ?? 1.5) : 1;
    const labour = ELECTRICAL_LABOUR[point.kind];
    const labourUnits = electricPointsOf(point);
    const entry = byKind.get(point.kind) ?? { point, units: 0, labourUnits: 0 };
    if (point.product) {
      const bought = byProduct.get(point.product.productId) ?? { product: point.product, label: fittingLabelKey(point.kind), qty: 0, total: 0, light: point.kind.startsWith('light_'), rooms: new Set<string>() };
      bought.qty = round2(bought.qty + point.product.qty);
      bought.total = round2(bought.total + point.product.totalPrice);
      bought.rooms.add(point.roomId);
      byProduct.set(point.product.productId, bought);
    } else if (!lampOutlets.has(point.id)) {
      entry.units = round2(entry.units + units);
    }
    if (owned(labour.key)) count(labour.key, labourUnits);
    else entry.labourUnits = round2(entry.labourUnits + labourUnits);
    byKind.set(point.kind, entry);
  }
  for (const bought of byProduct.values()) {
    lines.push({ section: bought.light ? 'lighting' : 'electrical', bucket: 'technical', key: `product-${bought.product.productId}`, tick: tickFor.fixture(bought.product.productId), name: localizedName(bought.product, locale), roomName: [...bought.rooms].map((id) => roomName.get(id) ?? id).join(', ') || undefined, qty: bought.qty, unit: bought.product.unit, unitPrice: bought.product.pricePerUnit, total: bought.total, estimated: false, product: lineProduct(bought.product, bought.qty, bought.total), item: labels[bought.label] });
  }
  for (const [kind, entry] of byKind) {
    const material = ELECTRICAL_MATERIAL_GEL[kind as ElectricalPoint['kind']];
    const perMetre = kind === 'light_strip' || kind === 'light_furniture';
    const isLight = kind.startsWith('light_');
    if (entry.units > 0) lines.push({ section: isLight ? 'lighting' : 'electrical', bucket: 'technical', key: `electrical_${kind}`, tick: tickFor.estimate(`electrical_${kind}`), qty: entry.units, unit: perMetre ? 'm' : 'piece', unitPrice: material, total: round2(entry.units * material), estimated: true });
    if (entry.labourUnits <= 0) continue;
    const labour = ELECTRICAL_LABOUR[kind as ElectricalPoint['kind']];
    const price = labourPrice(labour.key);
    if (price == null) continue;
    lines.push({ section: 'labour', bucket: 'technical', key: labour.key, tick: tickFor.labour(labour.key), qty: entry.labourUnits, unit: 'unit', unitPrice: price, total: round2(entry.labourUnits * price), estimated: true });
  }

  // Technical points, one row per kind. A radiator that is a real product is bought by the
  // section — as many as its room's heat calls for (`radiatorSections`) — and the same
  // product across radiators folds into one row; hanging it is a unit of labour either way.
  // A panel, a boiler, an air conditioner, a hood or fan and a drain that are products are one
  // piece per point, folded the same way.
  const techByKind = new Map<string, { units: number; labourUnits: number; rooms: Set<string> }>();
  const radiatorsBought = new Map<number, { product: SceneProduct; sections: number; rooms: Set<string> }>();
  // The equipment — panel, boiler, air conditioner, hood or fan, drain — one piece per point,
  // the same product across points folded into one row (`lib/design/equipment`).
  const equipmentBought = new Map<number, { product: SceneProduct; label: EquipmentProductKind | null; section: BudgetSection; qty: number; rooms: Set<string> }>();
  // A boiler's ventilated cabinet, the joiner's, by the m² of its façade (`lib/design/boilerCabinet`).
  const cabinetsBought = new Map<number, { product: SceneProduct; qty: number; rooms: Set<string> }>();
  for (const point of plan.technical?.points ?? []) {
    const rate = TECHNICAL_RATES[point.kind];
    const on = rate.section === 'electrical' || rate.section === 'climate' ? electricalOn : rate.section === 'heating' ? heatingOn : plumbingOn;
    if (!(on || point.origin === 'user')) continue;
    if (have.has(rate.section === 'heating' ? 'heating' : rate.section === 'climate' ? 'climate' : rate.section === 'electrical' ? 'electrical' : 'plumbing')) continue;
    if (point.cabinet) {
      const bought = cabinetsBought.get(point.cabinet.productId) ?? { product: point.cabinet, qty: 0, rooms: new Set<string>() };
      bought.qty = round2(bought.qty + point.cabinet.qty);
      if (point.roomId) bought.rooms.add(point.roomId);
      cabinetsBought.set(point.cabinet.productId, bought);
    }
    const phaseOwns = owned(rate.labour);
    // A heating pipe is the heating phase's pipework, which it counts per radiator.
    if (rate.covered && phaseOwns) continue;
    const entry = techByKind.get(point.kind) ?? { units: 0, labourUnits: 0, rooms: new Set<string>() };
    if (phaseOwns) count(rate.labour, rate.labourUnits);
    else entry.labourUnits += rate.labourUnits;
    if (point.kind === 'radiator' && point.product) {
      const bought = radiatorsBought.get(point.product.productId) ?? { product: point.product, sections: 0, rooms: new Set<string>() };
      bought.sections += radiatorSections(plan, point);
      if (point.roomId) bought.rooms.add(point.roomId);
      radiatorsBought.set(point.product.productId, bought);
    } else if (point.product && isEquipmentKind(point.kind)) {
      // Bought equipment replaces the point's estimate (a drain's was the pipes, which the
      // plumbing phase buys anyway); fitting it is the trade's point either way.
      const bought = equipmentBought.get(point.product.productId) ?? { product: point.product, label: pointProductKind(plan, point), section: rate.section, qty: 0, rooms: new Set<string>() };
      bought.qty += 1;
      if (point.roomId) bought.rooms.add(point.roomId);
      equipmentBought.set(point.product.productId, bought);
    } else if (!(rate.pipes && phaseOwns)) {
      // A plumbing point's material is its pipes, which the plumbing phase buys for every point.
      entry.units += 1;
      if (point.roomId) entry.rooms.add(point.roomId);
    }
    techByKind.set(point.kind, entry);
  }
  for (const bought of radiatorsBought.values()) {
    const total = round2(bought.sections * bought.product.pricePerUnit);
    lines.push({ section: 'heating', bucket: 'technical', key: `product-${bought.product.productId}`, tick: tickFor.radiator(bought.product.productId), name: localizedName(bought.product, locale), roomName: [...bought.rooms].map((id) => roomName.get(id) ?? id).join(', ') || undefined, qty: bought.sections, unit: 'section', unitPrice: bought.product.pricePerUnit, total, estimated: false, product: lineProduct(bought.product, bought.sections, total), item: labels.radiator });
  }
  for (const [id, bought] of equipmentBought) {
    const total = round2(bought.qty * bought.product.pricePerUnit);
    lines.push({ section: bought.section, bucket: 'technical', key: `product-${id}`, tick: tickFor.equipment(id), name: localizedName(bought.product, locale), roomName: [...bought.rooms].map((r) => roomName.get(r) ?? r).join(', ') || undefined, qty: bought.qty, unit: 'piece', unitPrice: bought.product.pricePerUnit, total, estimated: false, product: lineProduct(bought.product, bought.qty, total), item: bought.label ? labels[bought.label] : undefined });
  }
  for (const [id, bought] of cabinetsBought) {
    const total = round2(bought.qty * bought.product.pricePerUnit);
    lines.push({ section: 'heating', bucket: 'technical', key: `product-${id}`, tick: tickFor.cabinet(id), name: localizedName(bought.product, locale), roomName: [...bought.rooms].map((r) => roomName.get(r) ?? r).join(', ') || undefined, qty: bought.qty, unit: 'm2', unitPrice: bought.product.pricePerUnit, total, estimated: false, product: lineProduct(bought.product, bought.qty, total), item: labels.boiler_cabinet });
  }
  for (const [kind, entry] of techByKind) {
    const rate = TECHNICAL_RATES[kind as TechnicalPoint['kind']];
    if (entry.units > 0) lines.push({ section: rate.section, bucket: 'technical', key: `technical_${kind}`, tick: tickFor.estimate(`technical_${kind}`), roomName: [...entry.rooms].map((id) => roomName.get(id) ?? id).join(', ') || undefined, qty: entry.units, unit: 'piece', unitPrice: rate.materialGel, total: round2(entry.units * rate.materialGel), estimated: true });
    if (entry.labourUnits <= 0) continue;
    const price = labourPrice(rate.labour);
    if (price == null) continue;
    lines.push({ section: 'labour', bucket: 'technical', key: rate.labour, tick: tickFor.labour(rate.labour), qty: entry.labourUnits, unit: 'unit', unitPrice: price, total: round2(entry.labourUnits * price), estimated: true });
  }

  // Labour rows of the same key merge into one.
  const merged: BudgetLine[] = [];
  for (const line of lines) {
    const twin = line.section === 'labour' ? merged.find((m) => m.section === 'labour' && m.key === line.key) : undefined;
    if (twin) {
      twin.qty = round2(twin.qty + line.qty);
      twin.total = round2(twin.total + line.total);
    } else merged.push({ ...line });
  }
  return { lines: merged, counts };
}

/**
 * The renovation's bulk materials and labour for a plan, as a renovation budget has them: the
 * rate book's phases — the ticked works, else the home state's, less what the flat already has —
 * over the plan's rooms (`planToCalculatorRooms`), counted from what the plan holds (the points
 * its phases own, `countDoors`, `partitionArea`) or the caller's own counts where it knows the
 * plan says nothing. The part of `priceScene` the calculator's materials step shows on its own.
 */
export function renovationEstimate(plan: FloorPlan, electrical: ElectricalPoint[], options: Pick<PriceOptions, 'homeState' | 'book' | 'works' | 'existing' | 'choices' | 'counts'> = {}): { phases: number[]; materials: MaterialItem[]; workerCosts: WorkerCost[] } {
  const homeState = options.homeState ?? 'white_frame';
  const have = alreadyHave(options.existing ?? plan.technical?.existing ?? defaultExistingForHomeState(homeState));
  const phases = withoutExisting(effectivePhases(homeState, options.works ?? plan.technical?.works ?? null), have);
  if (phases.length === 0) return { phases, materials: [], workerCosts: [] };
  const { counts } = technicalWork(plan, electrical, true, phases, options.book, new Map(), 'ka', have, DEFAULT_PRODUCT_LABELS);
  return { phases, ...engineEstimate(plan, homeState, phases, counts, options) };
}

function engineEstimate(plan: FloorPlan, homeState: HomeState, phases: number[], pointCounts: Pick<EstimateCounts, 'electricPoints' | 'plumbingPoints' | 'radiators'>, options: Pick<PriceOptions, 'book' | 'choices' | 'counts'>, tiledShare: Record<string, number> | null = null): { materials: MaterialItem[]; workerCosts: WorkerCost[] } {
  const rooms: Room[] = planToCalculatorRooms(plan);
  const estimate: EstimateOptions = {
    phases,
    choices: options.choices ?? plan.technical?.choices ?? null,
    counts: { ...pointCounts, doors: countDoors(plan), ...partitionArea(plan), ...options.counts },
    tiledShare,
  };
  return { materials: calculateMaterials(rooms, homeState, options.book, estimate), workerCosts: calculateWorkerCosts(rooms, homeState, options.book, estimate) };
}

/**
 * Delivery is charged once per store, and waived above a threshold — which is both how
 * Georgian furniture retail actually works and a real reason for the summary to group the
 * basket by partner rather than showing one flat list.
 */
export const FREE_DELIVERY_THRESHOLD_GEL = 2000;

function deliveryFeeFor(store: SceneStore | null, subtotal: number): number {
  // Nothing to bring (a floor share of 0 %) is no delivery.
  if (!store || subtotal <= 0) return 0;
  if (subtotal >= FREE_DELIVERY_THRESHOLD_GEL) return 0;
  return store.deliveryFeeGel ?? 50;
}

/** Totals per section, for the budget page's header figures. */
export function budgetSections(cost: DesignCost): Record<BudgetSection, number> {
  const out: Record<BudgetSection, number> = { furniture: 0, lighting: 0, finishes: 0, products: 0, openings: 0, electrical: 0, plumbing: 0, heating: 0, climate: 0, materials: 0, labour: 0, delivery: 0 };
  for (const line of cost.lines) if (!line.excluded) out[line.section] = round2(out[line.section] + line.total);
  return out;
}

/** Materials (the bulk ones plus every estimated fitting) + products (from the catalogue) + labour = the estimate. */
export function budgetSummary(cost: DesignCost): { materials: number; products: number; labour: number; total: number } {
  let materials = 0;
  let products = 0;
  let labour = 0;
  for (const line of cost.lines) {
    if (line.excluded) continue;
    if (line.section === 'labour') labour += line.total;
    else if (line.estimated) materials += line.total;
    else products += line.total;
  }
  return { materials: round2(materials), products: round2(products), labour: round2(labour), total: round2(materials + products + labour) };
}

export type { FinishCoverage };
