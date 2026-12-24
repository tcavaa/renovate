/**
 * What the matcher takes: a catalogue row as the client receives it, the budget level and the options
 * a flat is matched with. Types only — nothing here runs.
 */

import type { KeepClear } from '@/lib/design/layout/manipulate';
import type { Rng, RoomRng } from '@/lib/design/layout/random';
import type { PlanRoom, SceneProduct, StyleId } from '@/lib/design/types';

/** A catalogue row as the client receives it. */
export interface CatalogProduct {
  id: number;
  nameKa: string;
  nameEn?: string | null;
  nameRu?: string | null;
  slug: string;
  brand: string | null;
  /**
   * The category the studio's code knows the product by — its own, or the nearest one up the
   * tree the code names ("sanitary" for a toilet in "Toilets"; `nearestSlug`).
   */
  categorySlug: string;
  /** The product's own category, where the shelf's rooms find it (`lib/design/products/shelf.ts`). */
  categoryId?: number | null;
  pricePerUnit: number;
  unit: string;
  imageUrl: string | null;
  colorHex: string | null;
  textureUrl: string | null;
  model3dKind: string | null;
  model3dUrl: string | null;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  styleTags: unknown;
  tags: unknown;
  isFeatured: boolean;
  /** Free-form product data; surface finishes keep their texture scale and maps here. */
  specs: unknown;
  /** m² one unit covers — how a tin of paint becomes a price per square metre. */
  coveragePerUnit: number | null;
  store: SceneProduct['store'];
  /** Uploaded by the person themself, for their own flats; nobody else sees it and it costs nothing. */
  own?: boolean;
  /** An own photo waiting to be made into a model: listed under "my items", not placeable yet. */
  pending?: boolean;
}

export type BudgetLevel = 'value' | 'balanced' | 'premium';

export interface MatchOptions {
  /** The rooms the items stand in; with them, a product that does not fit its slot is not placed at that size. */
  rooms?: PlanRoom[];
  /**
   * The floor the layout was told to keep clear, per room (`LayoutOptions.obstacles`: the strip
   * before each radiator, the columns, the floor behind a partition): a slot takes a product that
   * keeps it clear — and a door's way, and a kitchen run's working floor — wherever one does.
   */
  keepClear?: Record<string, KeepClear[]>;
  /**
   * A designer's choices (`lib/design/aiProposal`): `${kind}|${roomId}` → product id. A pick that is
   * a candidate of the kind is taken for the room in place of the draw — and, like any choice,
   * only where it fits the slot; otherwise the matcher's own next-best takes it. A pick is held to
   * what the draw is held to: one that fits only by standing in a door's way, on `keepClear` floor
   * or on a kitchen run's working floor gives way to a product that keeps them clear (the room's
   * other candidates, then the slot's ways out), and takes the slot only when no product does.
   */
  picks?: Record<string, number>;
  styleId: StyleId;
  /** Total furniture budget in GEL, or null for "no limit". */
  budgetGel?: number | null;
  /** Generating: decor may be given up when the cheapest flat is still over the budget (`withoutDecor`). */
  giveUpDecor?: boolean;
  /** Bias towards cheaper or dearer options within the matching set. */
  level?: BudgetLevel;
  /**
   * Seeded randomness (`lib/design/random`), when generating: each slot's product is drawn from
   * every candidate of its kind (`generationWeight`) instead of taken off the top, so any product
   * with a model can turn up and the same plan furnishes differently each time. None: the best.
   */
  rng?: Rng;
  /**
   * Per room, a stream of its own (`roomStreams`), in place of `rng`: a room's slots draw from
   * their room's, each slot's way out from one of its own (`roomRng(roomId, 'way-out:<slot id>')`),
   * so what one room draws never moves another room's products.
   */
  roomRng?: RoomRng;
}
