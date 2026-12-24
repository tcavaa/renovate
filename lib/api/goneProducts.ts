import type { ProjectRow } from '@/lib/db/projectRow';
import type { KnownPrice } from '@/lib/api/productPrices';
import type { GoneProduct } from '@/lib/projects/goneProducts';
import type { SceneVariant } from '@/lib/design/products/variants';

/**
 * Products a save names that the catalogue has deleted. They do not refuse the save (one deleted
 * sofa used to hold up every later change to its project): the piece stays, at the price the
 * project's own row last had for it — written by the server from the catalogue at the time, never
 * the figure just sent — and with no shop, so nothing orders it (`costLinesByStore` leaves a line
 * no store sells out of every order). One the row never had is kept at 0. The save's answer names
 * them, and the browser tells the person.
 */

type Snapshot = {
  productId: number;
  nameKa?: string;
  nameEn?: string | null;
  nameRu?: string | null;
  pricePerUnit: number;
  unit?: string;
  coveragePerUnit?: number | null;
  model3dKind?: string | null;
  imageUrl?: string | null;
  textureUrl?: string | null;
  model3dUrl?: string | null;
  sale?: { unit: string; pricePerUnit: number; coveragePerUnit: number | null } | null;
  variant?: SceneVariant | null;
};

/** Every product snapshot anywhere in a plan, a scene, a board or the picks. */
function snapshotsIn(value: unknown, out: Snapshot[] = []): Snapshot[] {
  if (Array.isArray(value)) for (const entry of value) snapshotsIn(entry, out);
  else if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    if (typeof object.productId === 'number' && typeof object.pricePerUnit === 'number') out.push(object as unknown as Snapshot);
    else for (const entry of Object.values(object)) snapshotsIn(entry, out);
  }
  return out;
}

/** What the row last knew of a product. A finish's snapshot is per m²; what it was sold by is beside it (`sale`). */
function lastKnown(stored: Snapshot[]): KnownPrice {
  const first = stored.find((s) => !s.variant) ?? stored[0];
  const sold = first.sale ?? { unit: first.unit ?? 'piece', pricePerUnit: first.pricePerUnit, coveragePerUnit: first.coveragePerUnit ?? null };
  return {
    pricePerUnit: sold.pricePerUnit,
    nameKa: first.nameKa ?? '',
    unit: sold.unit,
    coveragePerUnit: sold.coveragePerUnit,
    model3dKind: stored.find((s) => s.model3dKind)?.model3dKind ?? null,
    assets: { imageUrl: first.imageUrl ?? null, textureUrl: first.textureUrl ?? null, model3dUrl: stored.find((s) => s.model3dUrl)?.model3dUrl ?? null },
    variants: stored.flatMap((s) => (s.variant ? [{ ...s.variant, pricePerUnit: s.pricePerUnit, imageUrl: s.imageUrl ?? null }] : [])),
    gone: true,
  };
}

type StoredHalves = Pick<ProjectRow, 'plan' | 'scene' | 'calculatorBoard' | 'selectedProducts' | 'selectedFurniture'>;

/**
 * `known` with every product `sent` names and the catalogue has not, as the project's row last had
 * it — and which those are. The kept versions are not read: they are stored as the browser sent them.
 */
export function withGoneProducts(known: Map<number, KnownPrice>, sent: unknown, row: Partial<StoredHalves>): { known: Map<number, KnownPrice>; gone: GoneProduct[] } {
  const missing = new Map<number, Snapshot>();
  for (const snapshot of snapshotsIn(sent)) if (!known.has(snapshot.productId) && !missing.has(snapshot.productId)) missing.set(snapshot.productId, snapshot);
  if (missing.size === 0) return { known, gone: [] };

  const stored = new Map<number, Snapshot[]>();
  // The board's own finishes are a drawing aid, stored as sent: only what was repriced is read.
  const board = row.calculatorBoard as { plan?: unknown; electrical?: unknown } | null | undefined;
  for (const snapshot of snapshotsIn([row.plan, row.scene, board?.plan, board?.electrical, row.selectedProducts, row.selectedFurniture])) {
    if (missing.has(snapshot.productId)) stored.set(snapshot.productId, [...(stored.get(snapshot.productId) ?? []), snapshot]);
  }
  const all = new Map(known);
  for (const id of missing.keys()) {
    const found = stored.get(id);
    all.set(id, found ? lastKnown(found) : { pricePerUnit: 0, nameKa: '', unit: 'piece', coveragePerUnit: null, model3dKind: null, assets: { imageUrl: null, textureUrl: null, model3dUrl: null }, gone: true });
  }
  return { known: all, gone: [...missing.values()].map((s) => ({ productId: s.productId, nameKa: s.nameKa ?? '', nameEn: s.nameEn ?? null, nameRu: s.nameRu ?? null })) };
}
