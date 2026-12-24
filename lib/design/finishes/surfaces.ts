/**
 * Floor and wall finishes a room can be given.
 *
 * A finish is an ordinary catalogue product — a laminate, a tile, a paint — that carries a
 * `textureUrl` and, in `specs`, which surfaces it is for, how many metres one tile of the
 * texture covers, and optional normal/roughness maps. `pnpm textures:stock` writes those
 * products; this module reads them. Everything here is pure and isomorphic.
 *
 * A style's own floors and walls are such products too (`styleFinish`): the textures the
 * styles lay are the textures of partner products, so the flat the studio generates is
 * floored, tiled and painted in things that can be bought — and are, in the budget.
 */

import type { RoomType } from '@/lib/calculator/types';
import { usualFinishCategory } from '@/lib/design/finishes/roomFinishes';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import { toSceneProduct } from '@/lib/design/products/matcher';
import { getStyle, styleAffinity } from '@/lib/design/styles';
import { isBaseFinish } from './zones';
import { roomWallAreaM2 } from '@/lib/design/plan/planGeometry';
import { hasTrims, isTrimSurface, styleTrim } from './trims';
import { WET_ROOM_TYPES } from '@/lib/design/rules/rules';
import { weightedPick, type Rng } from '@/lib/design/layout/random';
import type { ItemOrigin, PlanRoom, StyleDefinition, StyleId, StyleSurface, SurfaceFinish } from '@/lib/design/types';

export type Surface = 'floor' | 'wall';

export interface SurfaceSpecs {
  surfaces?: Surface[];
  /** Made for bathrooms — tiles: the only finishes a wet room takes; preferred there, listed last elsewhere (and laid elsewhere too). */
  wet?: boolean;
  /** Metres of real surface one texture tile covers. */
  textureScaleM?: number;
  normalUrl?: string;
  roughnessUrl?: string;
}

/** The categories whose products can be finishes; the catalogue route serves these too. */
export const SURFACE_CATEGORY_SLUGS = ['laminate', 'carpet', 'floor-tiles', 'wall-tiles', 'paint'];

/**
 * A room of the design's wet types (`WET_ROOM_TYPES`, a bathroom or a toilet): only wet finishes go
 * in. Not a calculator room's `isWetRoom` flag, which is the rooms with water, the kitchen among them.
 */
export function isWetRoomType(type: RoomType): boolean {
  return WET_ROOM_TYPES.includes(type);
}

export function surfaceSpecs(product: CatalogProduct): SurfaceSpecs {
  const specs = product.specs;
  return specs && typeof specs === 'object' && !Array.isArray(specs) ? (specs as SurfaceSpecs) : {};
}

export function isSurfaceProduct(product: CatalogProduct, surface: Surface): boolean {
  return !!product.textureUrl && (surfaceSpecs(product).surfaces ?? []).includes(surface);
}

/**
 * Everything the room could have on this surface, best first: what suits a wet room (or
 * does not) ahead, then the current style, then price.
 */
export function surfaceOptions(
  catalog: CatalogProduct[],
  surface: Surface,
  room: PlanRoom | null,
  styleId: StyleId
): CatalogProduct[] {
  const wet = room ? isWetRoomType(room.type) : false;
  return catalog
    .filter((p) => isSurfaceProduct(p, surface))
    .sort((a, b) => {
      const wetA = !!surfaceSpecs(a).wet === wet ? 0 : 1;
      const wetB = !!surfaceSpecs(b).wet === wet ? 0 : 1;
      if (wetA !== wetB) return wetA - wetB;
      const byStyle = styleAffinity(styleId, b.styleTags, b.tags) - styleAffinity(styleId, a.styleTags, a.tags);
      if (byStyle !== 0) return byStyle;
      return pricePerM2(a) - pricePerM2(b);
    });
}

/** Paint is sold by the litre and tiles by the square metre; the room is priced per m². */
export function pricePerM2(product: CatalogProduct): number {
  if (product.unit === 'm2') return product.pricePerUnit;
  const coverage = product.coveragePerUnit ?? (product.unit === 'liter' ? 8 : 1);
  return product.pricePerUnit / Math.max(coverage, 0.01);
}

/**
 * Wall area to cover: the walled perimeter (not the edges on a room separator) at the room's
 * height, less the doors, windows and openings — the one figure the renovation's plaster and
 * paint are counted by too, in the design and in the calculator (`roomWallAreaM2`).
 */
export function wallAreaM2(room: PlanRoom): number {
  return roomWallAreaM2(room);
}

/**
 * How the style lays this surface in a room of this kind: tiles in a bathroom; elsewhere the
 * room's own look (`StyleDefinition.rooms` — the bedroom's paint, the kitchen's tiles), else
 * the style's floor and wall. With `generic`, the style's floor and wall whatever the room —
 * what a catalogue without the room's own product falls back to. The ceiling is the style's.
 */
export function roomLook(style: StyleDefinition, type: PlanRoom['type'], surface: 'floor' | 'wall' | 'ceiling', generic = false): StyleSurface {
  if (surface === 'ceiling') return style.surfaces.ceiling;
  if (isWetRoomType(type)) return surface === 'floor' ? style.surfaces.wetFloor : style.surfaces.wetWall;
  const own = generic ? undefined : style.rooms[type]?.[surface];
  return own ?? (surface === 'floor' ? style.surfaces.floor : style.surfaces.wall);
}

/** The style's own finish for this surface in this room — tiles in a bathroom, the bedroom's paint. */
export function defaultFinish(room: PlanRoom, surface: SurfaceFinish['surface'], styleId: StyleId): SurfaceFinish {
  const style = getStyle(styleId);
  const spec = roomLook(style, room.type, surface === 'ceiling' ? 'ceiling' : surface === 'floor' ? 'floor' : 'wall');
  return {
    roomId: room.id,
    surface,
    colorHex: spec.colorHex,
    textureUrl: spec.textureUrl ?? null,
    textureScaleM: spec.textureScaleM ?? 2,
    normalUrl: spec.normalUrl ?? null,
    roughnessUrl: spec.roughnessUrl ?? null,
    product: null,
    origin: 'style',
  };
}

/**
 * The finish a chosen product gives this room, priced by the area it covers — per square metre,
 * with what the product is sold by kept beside it (`SceneProduct.sale`) for the budget, which
 * buys whole tins and the cutting waste.
 */
export function finishFromProduct(
  room: PlanRoom,
  surface: Surface,
  product: CatalogProduct,
  origin: ItemOrigin = 'studio'
): SurfaceFinish {
  const specs = surfaceSpecs(product);
  const qty = surface === 'floor' ? Math.round(room.areaM2 * 100) / 100 : wallAreaM2(room);
  return {
    roomId: room.id,
    surface,
    colorHex: product.colorHex ?? '#FFFFFF',
    textureUrl: product.textureUrl,
    textureScaleM: specs.textureScaleM ?? 1.5,
    normalUrl: specs.normalUrl ?? null,
    roughnessUrl: specs.roughnessUrl ?? null,
    product: { ...toSceneProduct({ ...product, pricePerUnit: pricePerM2(product), unit: 'm2' }, qty), sale: { unit: product.unit, pricePerUnit: product.pricePerUnit, coveragePerUnit: product.coveragePerUnit ?? null } },
    origin,
  };
}

/** Two addresses of one texture file: the same path, whatever host or query came with it. */
function sameTexture(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const path = (url: string) => url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '').split(/[?#]/)[0];
  return path(a) === path(b);
}

/**
 * The catalogue product that is the style's own look for this surface of this room, of `options`
 * (what may be laid there): the room's own look (`roomLook` — the balcony's terracotta, the
 * kitchen's microcement), then the style's general floor or wall — except on a floor the app
 * tiles (`hasTiledFloor`), which never takes the living room's laminate. Null when the catalogue
 * has neither: the style has no floor of its own for the room.
 */
function styleOwnProduct(options: CatalogProduct[], room: PlanRoom, surface: Surface, styleId: StyleId): CatalogProduct | null {
  const style = getStyle(styleId);
  const tiled = surface === 'floor' && hasTiledFloor(room);
  const looks = tiled ? [roomLook(style, room.type, surface)] : [roomLook(style, room.type, surface), roomLook(style, room.type, surface, true)];
  for (const look of looks) {
    const own = look.textureUrl ? options.find((p) => sameTexture(p.textureUrl, look.textureUrl)) : undefined;
    if (own) return own;
  }
  return null;
}

/**
 * The product a style's own finish *is*: the catalogue finish whose texture the style lays on
 * this surface of this room (`roomLook` — tiles in a bathroom, the bedroom's paint, the
 * kitchen's tiles), so what the studio shows is what the budget buys. A catalogue without that
 * one gives the style's own floor or wall for any room (a database the room paints have not
 * reached yet), then the room's best finish (`surfaceOptions`) — but a floor the app tiles
 * (`hasTiledFloor`: a bathroom, a balcony, a closed kitchen) falls back only to the best floor
 * tile, never to the living room's laminate. Only what may be laid in the room is looked at
 * (`mayLay`: nothing but what is made for a wet room in a bathroom); a catalogue without any
 * leaves the look to stand unpriced (null).
 */
export function styleFinishProduct(catalog: CatalogProduct[], room: PlanRoom, surface: Surface, styleId: StyleId): CatalogProduct | null {
  const options = surfaceOptions(catalog, surface, room, styleId).filter((p) => mayLay(p, room));
  const own = styleOwnProduct(options, room, surface, styleId);
  if (own) return own;
  if (surface === 'floor' && hasTiledFloor(room)) {
    const tiles = usualFinishCategory(room.type, 'floor');
    return options.find((p) => p.categorySlug === tiles) ?? null;
  }
  return options[0] ?? null;
}

/**
 * Whether a finish may be laid in this room at all: a wet room (a bathroom, a toilet) takes only
 * what is made for one; any other room takes anything — "wet" says a tile may go in a bathroom,
 * not that it may go nowhere else (a terracotta balcony, a terrazzo kitchen).
 */
export function mayLay(product: CatalogProduct, room: Pick<PlanRoom, 'type'>): boolean {
  return !isWetRoomType(room.type) || !!surfaceSpecs(product).wet;
}

/**
 * A room whose floor the app tiles: a bathroom, a toilet, a balcony and a closed kitchen — every
 * room that does not share the flat's one floor (`sharesFlatFinish`).
 */
export function hasTiledFloor(room: Pick<PlanRoom, 'type' | 'open' | 'openings'>): boolean {
  return !sharesFlatFinish(room);
}

/**
 * The style's finish for a surface of a room: the product it is where the catalogue has one
 * (`styleFinishProduct`), still marked `origin: 'style'` — nobody chose it, the style did —
 * and the style's plain look where it has none. A ceiling is only ever the style's colour.
 */
export function styleFinish(room: PlanRoom, surface: 'floor' | 'wall' | 'ceiling', styleId: StyleId, catalog: CatalogProduct[] = []): SurfaceFinish {
  const look = defaultFinish(room, surface, styleId);
  if (surface === 'ceiling') return look;
  const product = styleFinishProduct(catalog, room, surface, styleId);
  if (!product) return look;
  // A texture product seldom has a colour of its own; the style's is the one its look was
  // picked to — what shows until the texture is in, and what the 2D sheet is tinted with: the
  // style's plain wall's colour when that is what stood in for the room's paint.
  const finish = { ...finishFromProduct(room, surface, product, 'style'), laidFor: room.type };
  if (product.colorHex) return finish;
  const generic = roomLook(getStyle(styleId), room.type, surface, true);
  return { ...finish, colorHex: !sameTexture(product.textureUrl, look.textureUrl) && sameTexture(product.textureUrl, generic.textureUrl) ? generic.colorHex : look.colorHex };
}

/**
 * A generated design's finish for a surface of a room, drawn rather than fixed: another of the
 * finishes like the style's own for the room — the same category (a paint for a painted wall, a
 * laminate for a laminate floor, a tile for a tiled kitchen), and in a wet room only what is made
 * for one (`mayLay`; a terracotta flagged wet still goes on the balcony the style names it for) — the
 * style's own three times as likely, then the style's tagged ones, any other least. Still
 * `origin: 'style'`: nobody chose it, so a change of style or a fresh generation replaces it, and
 * `withStyleFinishes` keeps it while it suits the room. Without an `rng`, or with nothing like
 * the style's own in the catalogue, the style's finish (`styleFinish`) — and the style's own floor
 * undrawn in a tiled room without water wherever the catalogue has it (`takesStyleOwnFloor`).
 */
export function generatedFinish(room: PlanRoom, surface: 'floor' | 'wall' | 'ceiling', styleId: StyleId, catalog: CatalogProduct[], rng?: Rng): SurfaceFinish {
  const styled = styleFinish(room, surface, styleId, catalog);
  if (!rng || surface === 'ceiling') return styled;
  const own = styleFinishProduct(catalog, room, surface, styleId);
  if (!own) return styled;
  if (takesStyleOwnFloor(room, surface) && styleOwnProduct([own], room, surface, styleId)) {
    // The draw is still taken, so the room's walls are drawn as they were.
    rng();
    return styled;
  }
  const pool = surfaceOptions(catalog, surface, room, styleId).filter((p) => p.categorySlug === own.categorySlug && mayLay(p, room));
  const weight = (p: CatalogProduct) => (p.id === own.id ? 30 : [1, 4, 10][styleAffinity(styleId, p.styleTags, p.tags)] ?? 1);
  const product = weightedPick(pool, weight, rng);
  if (!product || product.id === own.id) return styled;
  const finish = { ...finishFromProduct(room, surface, product, 'style'), laidFor: room.type };
  return product.colorHex ? finish : { ...finish, colorHex: styled.colorHex };
}

/**
 * A floor that is the style's own whenever the catalogue has it, never drawn (the owner's decision 6,
 * 23 Nov 2026): a tiled room without water — a balcony, a closed kitchen. The style's floor first,
 * so the flat reads as one design; another tile only where the style has none for the room (Modern's
 * porcelain is no catalogue product), drawn as before. A bathroom's floor is still drawn among the
 * wet tiles like the style's own.
 */
export function takesStyleOwnFloor(room: Pick<PlanRoom, 'type' | 'open' | 'openings'>, surface: Surface | 'ceiling'): boolean {
  return surface === 'floor' && hasTiledFloor(room) && !isWetRoomType(room.type);
}

/**
 * A kitchen that is a room of its own, not open to the living room (no room separator along it,
 * no archway out of it): its floor is tiled, where an open kitchen wears the flat's floor.
 */
export function isClosedKitchen(room: Pick<PlanRoom, 'type' | 'open' | 'openings'>): boolean {
  return room.type === 'kitchen' && !(room.open?.length) && !room.openings.some((o) => o.kind === 'archway');
}

/**
 * The rooms that share the flat's one floor and its walls (the owner's notes of 29 Oct 2026: the
 * same flooring through the house, except bathrooms and sometimes kitchens; walls the same or of
 * one tone): every room but a bathroom or a toilet, a balcony and a closed kitchen.
 */
export function sharesFlatFinish(room: Pick<PlanRoom, 'type' | 'open' | 'openings'>): boolean {
  return !isWetRoomType(room.type) && room.type !== 'balcony' && !isClosedKitchen(room);
}

/** The room the flat's floor and walls are drawn for: the largest living room or studio, else the largest room that shares them. */
export function flatFinishRoom(rooms: PlanRoom[]): PlanRoom | null {
  const sharing = rooms.filter(sharesFlatFinish);
  const living = sharing.filter((r) => r.type === 'living_room' || r.type === 'studio');
  return [...(living.length > 0 ? living : sharing)].sort((a, b) => b.areaM2 - a.areaM2)[0] ?? null;
}

/**
 * The flat's one floor and one wall finish laid in every room that shares them: the lead room's
 * product (`flatFinishRoom`), where it suits the room — a room someone finished by hand keeps its
 * own. The same array when there is nothing to change.
 */
export function withFlatFinish(finishes: SurfaceFinish[], rooms: PlanRoom[], catalog: CatalogProduct[]): SurfaceFinish[] {
  const lead = flatFinishRoom(rooms);
  if (!lead || catalog.length === 0) return finishes;
  const byId = new Map(catalog.map((p) => [p.id, p]));
  let next = finishes;
  for (const surface of ['floor', 'wall'] as const) {
    const leading = finishes.find((f) => f.roomId === lead.id && f.surface === surface && isBaseFinish(f));
    const product = leading?.product ? byId.get(leading.product.productId) : undefined;
    if (!product) continue;
    for (const room of rooms) {
      if (room.id === lead.id || !sharesFlatFinish(room) || !suitsRoom(product, room, surface)) continue;
      const index = next.findIndex((f) => f.roomId === room.id && f.surface === surface && isBaseFinish(f));
      const current = index >= 0 ? next[index] : undefined;
      if (current && !isStyleFinish(current)) continue;
      if (current?.product?.productId === product.id) continue;
      const laid: SurfaceFinish = { ...finishFromProduct(room, surface, product, 'style'), laidFor: room.type, ...(product.colorHex ? {} : { colorHex: leading!.colorHex }) };
      if (next === finishes) next = [...finishes];
      if (index >= 0) next[index] = laid;
      else next.push(laid);
    }
  }
  return next;
}

/** Whether a finish product suits this surface of this room as the style would lay it: the surface's, and made for a wet room in a bathroom (`mayLay`). */
function suitsRoom(product: CatalogProduct | undefined, room: PlanRoom, surface: Surface): boolean {
  return !!product && isSurfaceProduct(product, surface) && mayLay(product, room);
}

/** A whole-room finish the style laid rather than a person: marked so, or from before finishes had an origin and bare. */
export function isStyleFinish(finish: Pick<SurfaceFinish, 'origin' | 'product'>): boolean {
  return finish.origin === 'style' || (finish.origin == null && !finish.product);
}

/**
 * Every room's floor and walls as the products the studio shows. A whole-room finish that is
 * still the style's becomes — or stays — the style's product for the room as it is now (a
 * room retyped as a bathroom gets the style's tiles), a room with no floor or walls at all
 * gets the style's, and whatever somebody chose is left alone. For a design laid out before
 * the style's finishes were products, and after everything that lays finishes with no
 * catalogue to hand (a new plan, the empty start, an edit to the rooms). The same array when
 * there is nothing to change; a catalogue with no finish for a surface changes nothing there.
 */
export function withStyleFinishes(finishes: SurfaceFinish[], rooms: PlanRoom[], styleId: StyleId, catalog: CatalogProduct[]): SurfaceFinish[] {
  // A balcony wears no skirting or cornice: one laid before it was a balcony (or before the rule) goes.
  const bare = new Set(rooms.filter((r) => !hasTrims(r)).map((r) => r.id));
  let next = bare.size > 0 && finishes.some((f) => bare.has(f.roomId) && isTrimSurface(f.surface)) ? finishes.filter((f) => !(bare.has(f.roomId) && isTrimSurface(f.surface))) : finishes;
  if (catalog.length === 0) return next;
  const byId = new Map(catalog.map((p) => [p.id, p]));
  for (const room of rooms) {
    for (const surface of ['floor', 'wall'] as const) {
      const index = next.findIndex((f) => f.roomId === room.id && f.surface === surface && isBaseFinish(f));
      const current = index >= 0 ? next[index] : undefined;
      if (current && !isStyleFinish(current)) continue;
      // A product the style laid for this kind of room stays while it suits it — a generated design
      // draws its finishes (`generatedFinish`), and this pass must not put every room back to the
      // one look. A room retyped since (`laidFor`), or a finish from before it was recorded, is
      // laid in the style's look for what the room is now.
      if (current?.product && current.laidFor === room.type && suitsRoom(byId.get(current.product.productId), room, surface)) continue;
      const wanted = styleFinish(room, surface, styleId, catalog);
      if (!wanted.product || current?.product?.productId === wanted.product.productId) continue;
      if (next === finishes) next = [...finishes];
      if (current) next[index] = wanted;
      else next.push(wanted);
    }
  }
  // A skirting board and a cornice the style laid with no product become the style's moulding
  // where the catalogue has one (`styleTrim`), and a room with none gets it — bought as the floor is.
  for (const room of rooms) {
    if (!hasTrims(room)) continue;
    for (const kind of ['skirting', 'cornice'] as const) {
      const index = next.findIndex((f) => f.roomId === room.id && f.surface === kind);
      const current = index >= 0 ? next[index] : undefined;
      if (current && (current.product || !isStyleFinish(current))) continue;
      const wanted = styleTrim(room, kind, styleId, catalog);
      if (!wanted.product) continue;
      if (next === finishes) next = [...finishes];
      if (current) next[index] = wanted;
      else next.push(wanted);
    }
  }
  return next;
}
