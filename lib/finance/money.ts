import type { HomeState, ProjectSummary, Room, SelectedProduct } from '@/lib/calculator/types';
import type { DesignCost, DesignScene, FloorPlan } from '@/lib/design/types';
import { FREE_DELIVERY_THRESHOLD_GEL, orderedLines, priceScene } from '@/lib/design/pricing';
import { totalFloorAreaM2 } from '@/lib/design/planGeometry';
import { namesWithVariant } from '@/lib/design/variants';
import { calculationCost, type CalculationInput } from '@/lib/summary/calculatorSheet';

/**
 * The marketplace arithmetic, with no database and no React.
 *
 * The platform owns nothing and sells nothing. It earns twice on every project: a fee per
 * square metre for a calculation or a 3D design, paid before the half's hinge ("start the
 * calculation", the generation — `lib/finance/payments.ts`; a test card until a payment
 * provider is wired in), and a commission on every partner order the project turns into — a
 * store's basket, a worker's booking. Everything here is the arithmetic of those two lines;
 * `lib/finance/orders.ts` and `payments.ts` are where rows get written.
 */

export interface PlatformSettings {
  /** GEL per m² the customer is charged for a calculator project. */
  calculatorFeePerM2: number;
  /** GEL per m² for a 3D design. */
  designFeePerM2: number;
  /** Default commission on partner stores, percent — a store's own rate wins. */
  storeCommissionPct: number;
  /** Default commission on workers, percent — a worker's own rate wins. */
  workerCommissionPct: number;
  /** GEL for adding a piece of one's own furniture as a 3D model; 0 = free. */
  ownItemPrice: number;
  /** The bank's commission on a card payment, percent — added on top and shown as its own line. */
  bankFeePct: number;
  /** The plans' prices, GEL before the bank's commission (docs/subscriptions.md). */
  premiumMonthPrice: number;
  premiumYearPrice: number;
  professionalMonthPrice: number;
  professionalYearPrice: number;
  /** GEL for one render past a Professional month's free ones; 0 = free. */
  renderPrice: number;
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  calculatorFeePerM2: 2,
  designFeePerM2: 12,
  storeCommissionPct: 5,
  workerCommissionPct: 5,
  ownItemPrice: 10,
  bankFeePct: 2.2,
  premiumMonthPrice: 15,
  premiumYearPrice: 120,
  professionalMonthPrice: 39,
  professionalYearPrice: 320,
  renderPrice: 7,
};

export type CheckoutKind = 'calculator' | 'design';
export type OrderStatus = 'new' | 'confirmed' | 'in_progress' | 'done' | 'cancelled';
export const ORDER_STATUSES: readonly OrderStatus[] = ['new', 'confirmed', 'in_progress', 'done', 'cancelled'];

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function feePerM2For(kind: CheckoutKind, settings: PlatformSettings): number {
  return kind === 'design' ? settings.designFeePerM2 : settings.calculatorFeePerM2;
}

/** What the customer is shown for the project itself. */
export function platformFee(totalM2: number, feePerM2: number): number {
  if (!Number.isFinite(totalM2) || totalM2 <= 0) return 0;
  return round2(totalM2 * Math.max(0, feePerM2));
}

/**
 * The floor area a half's fee is charged on: the calculation's rooms (their floors) or the
 * design's plan (its rooms' floors) — the browser's copy in the payment dialogue, the saved
 * row on the server, so the two agree once the half is saved.
 */
export function feeAreaM2(kind: CheckoutKind, source: { rooms?: ReadonlyArray<Pick<Room, 'floorM2'>> | null; plan?: FloorPlan | null }): number {
  if (kind === 'design') return source.plan ? round2(totalFloorAreaM2(source.plan)) : 0;
  return round2((source.rooms ?? []).reduce((sum, room) => sum + (Number(room.floorM2) || 0), 0));
}

/** A price as the card is charged for it: the price, the bank's commission on top, the total. */
export interface CardCharge {
  amount: number;
  bankFeePct: number;
  bankFee: number;
  total: number;
}

/**
 * The bank's commission is the person's to pay, so it goes on top of the price and is shown as
 * a line of its own: 120 ₾ at 2.2 % is 2.64 ₾ more, 122.64 ₾ charged. Rounded to the tetri;
 * a negative or broken rate charges nothing extra.
 */
export function withBankFee(amount: number, pct: number): CardCharge {
  const price = Number.isFinite(amount) && amount > 0 ? round2(amount) : 0;
  const rate = Number.isFinite(pct) && pct > 0 ? pct : 0;
  const bankFee = round2((price * rate) / 100);
  return { amount: price, bankFeePct: rate, bankFee, total: round2(price + bankFee) };
}

/** GEL as the whole tetri a payment provider takes (`amount` 1020 = 10.20 ₾). */
export function toTetri(gel: number): number {
  return Math.round(gel * 100);
}

export function commissionFor(subtotal: number, pct: number): number {
  if (!Number.isFinite(subtotal) || subtotal <= 0) return 0;
  return round2((subtotal * Math.max(0, pct)) / 100);
}

/**
 * A partner's own rate when it has one, the platform default otherwise. Decimals arrive
 * from Drizzle as strings, so this also does the conversion.
 */
export function effectiveCommissionPct(partnerRate: number | string | null | undefined, defaultPct: number): number {
  if (partnerRate == null || partnerRate === '') return defaultPct;
  const n = Number(partnerRate);
  return Number.isFinite(n) && n >= 0 ? n : defaultPct;
}

// ---------------------------------------------------------------------------
// Order lines
// ---------------------------------------------------------------------------

export interface OrderLineDraft {
  productId: number | null;
  nameKa: string;
  nameEn: string | null;
  nameRu: string | null;
  categorySlug: string | null;
  roomName: string | null;
  unit: string;
  qty: number;
  unitPrice: number;
  total: number;
}

export interface ItemLike {
  qty: number | string;
  unitPrice: number | string;
  removed?: boolean | null;
}

export function lineTotal(qty: number | string, unitPrice: number | string): number {
  const q = Number(qty);
  const p = Number(unitPrice);
  if (!Number.isFinite(q) || !Number.isFinite(p)) return 0;
  return round2(Math.max(0, q) * Math.max(0, p));
}

/** Struck-out lines stay on the order for the customer to see but count for nothing. */
export function orderSubtotal(items: ItemLike[]): number {
  return round2(items.filter((i) => !i.removed).reduce((s, i) => s + lineTotal(i.qty, i.unitPrice), 0));
}

export function orderTotals(items: ItemLike[], commissionPct: number): { subtotal: number; commissionAmount: number } {
  const subtotal = orderSubtotal(items);
  return { subtotal, commissionAmount: commissionFor(subtotal, commissionPct) };
}

/** `order_items.room_name` is 255 characters, and a folded line names every room it covers. */
const ROOM_NAME_MAX = 255;

function clip(text: string | null, max: number): string | null {
  return text && text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function line(p: Pick<SelectedProduct, 'productId' | 'nameKa' | 'nameEn' | 'nameRu' | 'pricePerUnit' | 'qty'> & { unit: string; categorySlug?: string | null }, roomName: string | null): OrderLineDraft {
  const qty = Number(p.qty) || 0;
  const unitPrice = Number(p.pricePerUnit) || 0;
  return {
    productId: p.productId,
    nameKa: p.nameKa,
    nameEn: p.nameEn ?? null,
    nameRu: p.nameRu ?? null,
    categorySlug: p.categorySlug ?? null,
    roomName: clip(roomName, ROOM_NAME_MAX),
    unit: String(p.unit ?? 'piece'),
    qty,
    unitPrice,
    total: lineTotal(qty, unitPrice),
  };
}

/** Where a product is sold; `null`/`undefined` means nobody sells it right now. */
export type StoreOf = (productId: number) => number | null | undefined;

export interface LinesByStore {
  groups: Map<number, OrderLineDraft[]>;
  /** Lines whose product has no store — nothing to order, but the customer should know. */
  unassigned: OrderLineDraft[];
}

function push(result: LinesByStore, storeId: number | null | undefined, draft: OrderLineDraft): void {
  if (draft.qty <= 0) return;
  if (storeId == null) {
    result.unassigned.push(draft);
    return;
  }
  const list = result.groups.get(storeId) ?? [];
  list.push(draft);
  result.groups.set(storeId, list);
}

/**
 * A calculation's products by the store that sells each one: every product line of its priced
 * sheet still ticked (`calculationCost`) — the finishes, the doors and windows, the fittings and
 * radiators on its board, its other picks and its furniture — at the sheet's quantity. The same
 * reading of the same lines as a design's (`costLinesByStore`), so the two order alike.
 */
export function calculationLinesByStore(input: CalculationInput, storeOf: StoreOf = () => null): LinesByStore {
  return costLinesByStore(calculationCost(input), storeOf);
}

/**
 * A priced design by store: one order line per product line of the budget that is still
 * ticked (`orderedLines`). The line's own store snapshot is used first; `storeOf` (the
 * catalogue today) fills in when a snapshot has none. The quantity and the price are the
 * budget line's, the unit the product's own — the one the store sells it by — and the total
 * is worked out the way every later edit of the order works it out, quantity × price.
 */
export function costLinesByStore(cost: Pick<DesignCost, 'lines'>, storeOf: StoreOf = () => null): LinesByStore {
  const result: LinesByStore = { groups: new Map(), unassigned: [] };
  for (const bought of orderedLines(cost)) {
    const storeId = bought.product.store?.id ?? storeOf(bought.product.productId);
    // A piece in a material variant is ordered by both names, so the store knows which look to send.
    push(result, storeId, line({ ...bought.product, ...namesWithVariant(bought.product), qty: bought.qty, pricePerUnit: bought.unitPrice }, bought.roomName ?? null));
  }
  return result;
}

/**
 * What a design sends to the stores — everything the budget lists as a product and nothing
 * it does not: furniture, finishes, doors and windows, sockets, switches, lamps, radiators.
 *
 * It prices the scene rather than walking it. Only `priceScene` knows which door is new work
 * and which was already in the wall, what the flat already has, that the two halves of an
 * interior door are one door, how many sections a radiator comes to and what was ticked off;
 * a second reading of the scene here is how doors and fittings came to have a price on the
 * budget and no order behind it. `homeState` must be the project's own, as the budget page
 * prices with it: in a renovation it decides which phases — and so which openings and
 * points — are being paid for.
 */
export function sceneLinesByStore(plan: FloorPlan, scene: DesignScene, storeOf: StoreOf = () => null, options: { homeState?: HomeState | null } = {}): LinesByStore {
  return costLinesByStore(priceScene(plan, scene, { homeState: options.homeState ?? undefined }), storeOf);
}

/** Units of each product an earlier checkout of the project already sent to a store. */
export type OrderedQuantities = Record<number, number>;

/**
 * The lines of one checkout when a project has both halves.
 *
 * The studio inherits the calculator's picks (a sofa picked in the calculator is placed in
 * the scene), so the design's lines are the fuller list and a calculator line for a product
 * the design already has is a copy, not another unit. Six identical chairs in the design are
 * six chairs. Units an earlier checkout of this project already sent to a store are taken
 * off the top, product by product: one chair ordered last week and six in the design today
 * means five more chairs.
 */
export function mergeLines(design: LinesByStore | null, calculator: LinesByStore | null, orderedQty: OrderedQuantities = {}): LinesByStore & { skipped: number } {
  const merged: LinesByStore & { skipped: number } = { groups: new Map(), unassigned: [], skipped: 0 };
  const entriesOf = (source: LinesByStore): Array<[number | null, OrderLineDraft]> => [
    ...[...source.groups.entries()].flatMap(([storeId, lines]) => lines.map((l): [number | null, OrderLineDraft] => [storeId, l])),
    ...source.unassigned.map((l): [number | null, OrderLineDraft] => [null, l]),
  ];
  const designProducts = new Set<number>();
  const sequence: Array<[number | null, OrderLineDraft]> = [];
  if (design) {
    for (const entry of entriesOf(design)) {
      if (entry[1].productId != null) designProducts.add(entry[1].productId);
      sequence.push(entry);
    }
  }
  if (calculator) {
    for (const entry of entriesOf(calculator)) {
      if (entry[1].productId != null && designProducts.has(entry[1].productId)) {
        merged.skipped++;
        continue;
      }
      sequence.push(entry);
    }
  }
  const covered: OrderedQuantities = { ...orderedQty };
  for (const [storeId, line] of sequence) {
    if (line.productId == null) {
      push(merged, storeId, line);
      continue;
    }
    const remaining = covered[line.productId] ?? 0;
    if (remaining >= line.qty) {
      covered[line.productId] = remaining - line.qty;
      merged.skipped++;
      continue;
    }
    if (remaining > 0) {
      covered[line.productId] = 0;
      const qty = round2(line.qty - remaining);
      push(merged, storeId, { ...line, qty, total: lineTotal(qty, line.unitPrice) });
      continue;
    }
    push(merged, storeId, line);
  }
  return merged;
}

/** The category slug an order line of a rate-book material carries: `material:<rate key>`. */
export const MATERIAL_SLUG_PREFIX = 'material:';

/** Units of each rate-book material an earlier checkout already sent, keyed by its line's slug. */
export type OrderedMaterials = Record<string, number>;

/**
 * The construction materials of a checkout (blocks, plaster, putty, pipes, cable — the rate
 * book's `material` lines as the sheet left them), sent to the one store that supplies them
 * (`platform_settings.materialsStoreId`). Units an earlier checkout of the project already sent
 * come off the top, material by material, as they do for products; with no supplier the lines
 * are reported as unassigned rather than dropped silently.
 */
export function materialLinesByStore(lines: OrderLineDraft[], storeId: number | null | undefined, ordered: OrderedMaterials = {}): LinesByStore & { skipped: number } {
  const result: LinesByStore & { skipped: number } = { groups: new Map(), unassigned: [], skipped: 0 };
  const covered: OrderedMaterials = { ...ordered };
  for (const line of lines) {
    const key = line.categorySlug ?? '';
    const remaining = covered[key] ?? 0;
    if (remaining >= line.qty) {
      covered[key] = remaining - line.qty;
      result.skipped++;
      continue;
    }
    covered[key] = 0;
    const qty = round2(line.qty - remaining);
    push(result, storeId ?? null, remaining > 0 ? { ...line, qty, total: lineTotal(qty, line.unitPrice) } : line);
  }
  return result;
}

/** Two groupings as one: the materials' store orders join the products' (same store, same order). */
export function joinLines(a: LinesByStore, b: LinesByStore): LinesByStore {
  const groups = new Map(a.groups);
  for (const [storeId, lines] of b.groups) groups.set(storeId, [...(groups.get(storeId) ?? []), ...lines]);
  return { groups, unassigned: [...a.unassigned, ...b.unassigned] };
}

export interface StoreLike {
  id: number;
  commissionRate: number | string | null;
  deliveryFeeGel: number | string | null;
}

export interface StoreOrderDraft {
  storeId: number;
  lines: OrderLineDraft[];
  subtotal: number;
  deliveryFee: number;
  commissionPct: number;
  commissionAmount: number;
}

/** Same rule as the design summary: one fee per store, waived above the threshold. */
export function deliveryFeeFor(store: Pick<StoreLike, 'deliveryFeeGel'> | null | undefined, subtotal: number): number {
  if (!store || subtotal <= 0) return 0;
  if (subtotal >= FREE_DELIVERY_THRESHOLD_GEL) return 0;
  const fee = store.deliveryFeeGel == null ? 50 : Number(store.deliveryFeeGel);
  return Number.isFinite(fee) ? fee : 50;
}

/** One order per store: subtotal, delivery and the commission at that store's rate. */
export function buildStoreOrders(groups: Map<number, OrderLineDraft[]>, stores: Map<number, StoreLike>, defaultPct: number): StoreOrderDraft[] {
  const drafts: StoreOrderDraft[] = [];
  for (const [storeId, lines] of groups) {
    const store = stores.get(storeId) ?? null;
    const subtotal = round2(lines.reduce((s, l) => s + l.total, 0));
    const commissionPct = effectiveCommissionPct(store?.commissionRate, defaultPct);
    drafts.push({
      storeId,
      lines,
      subtotal,
      deliveryFee: deliveryFeeFor(store, subtotal),
      commissionPct,
      commissionAmount: commissionFor(subtotal, commissionPct),
    });
  }
  return drafts.sort((a, b) => b.subtotal - a.subtotal);
}

/** A worker's booking for a project: one line per labour phase the calculator priced. */
export function labourLines(summary: Pick<ProjectSummary, 'workerCosts'>, label: (key: string) => { en: string | null; ru: string | null } = () => ({ en: null, ru: null })): OrderLineDraft[] {
  return summary.workerCosts
    .filter((w) => w.totalGEL > 0)
    .map((w) => {
      const names = label(w.key);
      return {
        productId: null,
        nameKa: w.labelKa,
        nameEn: names.en,
        nameRu: names.ru,
        categorySlug: `labour:${w.key}`,
        roomName: null,
        unit: w.qtyUnit,
        qty: round2(w.qty),
        unitPrice: round2(w.pricePerQty),
        total: round2(w.totalGEL),
      };
    });
}

// ---------------------------------------------------------------------------
// Report periods
// ---------------------------------------------------------------------------

export type ReportPeriod = 'today' | '7d' | '30d' | 'month' | 'year' | 'custom';
export const REPORT_PERIODS: readonly ReportPeriod[] = ['today', '7d', '30d', 'month', 'year', 'custom'];

export interface DateRange {
  from: Date;
  /** Exclusive. */
  to: Date;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function parseDay(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The half-open window a report covers. `custom` reads `from`/`to` as calendar days
 * (inclusive on both ends); a missing or malformed bound falls back to the last 30 days.
 */
export function periodRange(period: ReportPeriod, opts: { from?: string; to?: string; now?: Date } = {}): DateRange {
  const now = opts.now ?? new Date();
  const today = startOfDay(now);
  switch (period) {
    case 'today':
      return { from: today, to: addDays(today, 1) };
    case '7d':
      return { from: addDays(today, -6), to: addDays(today, 1) };
    case 'month':
      return { from: new Date(today.getFullYear(), today.getMonth(), 1), to: new Date(today.getFullYear(), today.getMonth() + 1, 1) };
    case 'year':
      return { from: new Date(today.getFullYear(), 0, 1), to: new Date(today.getFullYear() + 1, 0, 1) };
    case 'custom': {
      const from = parseDay(opts.from);
      const to = parseDay(opts.to);
      if (from && to && to >= from) return { from, to: addDays(to, 1) };
      if (from && !to) return { from, to: addDays(today, 1) };
      return { from: addDays(today, -29), to: addDays(today, 1) };
    }
    case '30d':
    default:
      return { from: addDays(today, -29), to: addDays(today, 1) };
  }
}

/** `YYYY-MM-DD` in local time — the key every daily series is bucketed on. */
export function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Every day of a range, so a chart has a bar for the days nothing happened. */
export function eachDay(range: DateRange): string[] {
  const days: string[] = [];
  for (let d = startOfDay(range.from); d < range.to && days.length < 400; d = addDays(d, 1)) days.push(dayKey(d));
  return days;
}
