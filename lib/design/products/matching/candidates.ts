/**
 * Which products a slot may be given, before any is tried in the room: the catalogue's products of a
 * kind, the pool a style draws from (`kindPool`) and what else may take the slot, step by step
 * (`slotSteps`: a smaller piece, another style's).
 */

import { styleRejects } from '@/lib/design/designer/styleGuide';
import { getArchetype, isKitchenMaterial } from '@/lib/design/products/catalog';
import { isPlausibleForGeneration } from '@/lib/design/products/plausibility';
import { styleAffinity } from '@/lib/design/styles';
import type { CatalogProduct } from './types';
import type { StyleId } from '@/lib/design/types';

/**
 * The kinds a flat takes in its own style when the catalogue has any (K-15, Y-7) — and, when none of
 * the style's own fits the slot, in the nearest other style's that does (`slotSteps`).
 */
const STRICT_STYLE_KINDS = new Set(['kitchen_run', 'kitchen_wall', 'kitchen_island', 'sofa_3seat', 'sofa_corner', 'bed_double', 'bed_single', 'bathtub', 'wardrobe', 'dining_table']);

/**
 * The smaller piece a slot takes when none of its own kind fits it: a three-seat sofa where the
 * corner sofa was laid; a single bed where no double fits (Nini, decision 3.2's last fallback — the
 * single beds generation takes are ones a grown-up sleeps in, `KIND_BOUNDS`).
 */
const SMALLER_KIND: Readonly<Record<string, string>> = { sofa_corner: 'sofa_3seat', bed_double: 'bed_single' };

/** The kinds whose smaller piece is the last resort, after the other styles' own (`slotSteps`): a double of another style before a single. */
const SMALLER_LAST: ReadonlySet<string> = new Set(['bed_double']);

/**
 * A kind that is another kind's product laid in a place of its own: the bedroom's rug is laid as
 * `rug_bed` — the rug under the bed — and the catalogue's rugs are all `rug`. With no product of
 * its own, its slot takes the other kind's (`slotSteps`). Named one by one: what merely fills the
 * same slot is not the same thing — a curtain would be squeezed to a blind's size, a double bed
 * stand where the single was laid, an open shelf for a bookcase.
 */
const FILED_AS: Readonly<Record<string, string>> = { rug_bed: 'rug' };

/** Every catalogue row that could fill this slot, best first. */
export function candidatesFor(
  kind: string,
  catalog: CatalogProduct[],
  styleId: StyleId
): CatalogProduct[] {
  const archetype = getArchetype(kind);
  if (!archetype) return [];

  // Only products modelled as exactly this archetype, and only those with a model to draw.
  // There used to be a fallback to the whole category; with every product carrying a kind it
  // did nothing but stretch a picture frame to curtain size when no curtain existed. An
  // empty slot is the honest answer.
  // A kitchen maker's material with a model is drawn through the kitchen it is chosen for, not placed or swapped in as a piece.
  const pool = catalog.filter((c) => !!c.model3dUrl && c.model3dKind === kind && !isKitchenMaterial(c));

  return [...pool].sort(
    (a, b) => styleAffinity(styleId, b.styleTags, b.tags) - styleAffinity(styleId, a.styleTags, a.tags)
  );
}

/** A kind's products for a flat of a style: what its slot is drawn from, and what else may take it. */
export interface KindPool {
  /**
   * What the slot is drawn from: for a kind the flat takes in its own style (`STRICT_STYLE_KINDS`)
   * the style's own products when the catalogue has any, else every product of the kind.
   */
  first: CatalogProduct[];
  /** The style's own, when the slot is drawn from them alone. */
  own: CatalogProduct[];
  /** The other styles' products, the nearest style first (`styleAffinity` 1, then 0). */
  others: CatalogProduct[][];
}

/**
 * The products of a kind a flat of this style may be given: every one with a model that can be its
 * kind (`isPlausibleForGeneration`), less what the style keeps out of a flat it lays out
 * (Scandinavian: nothing black) — unless that would leave the kind with nothing at all.
 */
export function kindPool(kind: string, catalog: CatalogProduct[], styleId: StyleId): KindPool {
  // Never a product that cannot be its kind (`KIND_BOUNDS`: a 30 cm floor lamp, a 2 m door mat); the swap list still offers it.
  const all = candidatesFor(kind, catalog, styleId).filter(isPlausibleForGeneration);
  const kept = all.filter((p) => !styleRejects(p, styleId));
  const pool = kept.length > 0 ? kept : all;
  const tier = (affinity: number) => pool.filter((p) => styleAffinity(styleId, p.styleTags, p.tags) === affinity);
  // The big pieces are strictly the style's own when the catalogue has any (the rulebook, K-15 and
  // Y-7: a Scandinavian flat's kitchen, sofa and bed are Scandinavian).
  const own = STRICT_STYLE_KINDS.has(kind) ? tier(2) : [];
  return { first: own.length > 0 ? own : pool, own, others: [tier(1), tier(0)] };
}

/**
 * What a slot is offered, in order — the first product that fits it takes it (the owner's decision
 * of 16 Nov 2026: strict style has a way out, never an empty slot with the room arranged round it):
 * the slot's own products (the style's own for the big pieces); a smaller piece of the style where
 * the kind has one (`SMALLER_KIND`: a three-seat for a corner sofa); the other styles' products of
 * the slot's kind, the nearest style first; the other styles' smaller pieces. A single bed comes only
 * after every style's doubles (`SMALLER_LAST`): a double of another style before a single.
 *
 * A kind the catalogue has no product of at all, and which is another kind's product laid in a
 * place of its own (`FILED_AS`: the bedroom's rug, laid as `rug_bed`, is a `rug`), takes that
 * kind's. Any other kind with no product stays empty, whatever else fills its slot: a blind's slot
 * takes no curtain, a single bed's no double, the hall's shoe cabinet nothing.
 */
export function slotSteps(kind: string, poolOf: (kind: string) => KindPool): Array<{ kind: string; pool: CatalogProduct[] }> {
  const main = poolOf(kind);
  const smallerKind = SMALLER_KIND[kind];
  const smaller = smallerKind ? poolOf(smallerKind) : null;
  const filedAs = main.first.length === 0 ? FILED_AS[kind] : undefined;
  const filed = filedAs ? poolOf(filedAs) : null;
  const last = SMALLER_LAST.has(kind);
  return [
    { kind, pool: main.first },
    ...(smaller && !last ? [{ kind: smallerKind, pool: smaller.own }] : []),
    // Drawn from the style's own alone: the others have not been tried yet.
    ...(main.own.length > 0 ? main.others.map((pool) => ({ kind, pool })) : []),
    ...(smaller && last ? [{ kind: smallerKind, pool: smaller.first }] : []),
    ...(smaller && (!last || smaller.own.length > 0) ? smaller.others.map((pool) => ({ kind: smallerKind, pool })) : []),
    ...(filed && filedAs ? [{ kind: filedAs, pool: filed.first }, ...(filed.own.length > 0 ? filed.others.map((pool) => ({ kind: filedAs, pool })) : [])] : []),
  ];
}
