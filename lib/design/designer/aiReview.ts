/**
 * The AI designer's second look: after the engine has laid the flat out and every slot has its
 * product, one Claude call checks each room as furnished — what is in it, how big, against which
 * wall, what the measurements found wrong (pieces in each other or in a wall, a nightstand away
 * from the bed, a mirror hung into the washing machine, a cabinet deeper than it is wide) — and
 * answers what to replace and what to take out. Server only (it holds the API key).
 *
 * As with the proposal (`aiDesign.ts`) the model hands over no coordinates: it names an item by
 * its id and a replacement by a product id from that item's alternatives, every one of them checked
 * (`validateReview`); the server's generation job puts a replacement where the old piece stood only
 * if it fits there (`reviewedScene` in `generateScene.ts`, `lib/api/designJob`). Any failure → no
 * review, and the flat stays as the engine laid it.
 */

import { ARCHETYPES, getArchetype, kindsOfSlot } from '@/lib/design/products/catalog';
import { CUSTOM_KITCHEN_KINDS, LAID_TO_ANOTHER } from '@/lib/design/products/kinds';
import { furnitureCost, withinBudget } from '@/lib/design/budget/budget';
import { generationWeight, type CatalogProduct } from '@/lib/design/products/matcher';
import { fitsRoom, pickPool, productLine, side, DESIGN_MODEL, type AiDesignUsage } from './aiDesign';
import { blocksWindow, floorFootprint, footprintInRoom, footprintOf, footprintsOverlap, pieceWall, PIECE_TOUCH_M } from '@/lib/design/layout/manipulate';
import { decorDepth } from '@/lib/design/decor/layout';
import { adoptHoused, housedIds } from '@/lib/design/decor/housing';
import { COMPANION_KINDS, companionsOf, tucksUnder } from '@/lib/design/layout/relations';
import { wallEdges } from '@/lib/design/plan/planGeometry';
import { round2 } from '@/lib/round';
import { tightSpotsByItem } from '@/lib/design/layout/clearance';
import { randomSeed, seededRng, weightedOrder } from '@/lib/design/layout/random';
import type { DecorPiece, FloorPlan, PlacedItem, PlanRoom, StyleId } from '@/lib/design/types';
import { askClaude } from '@/lib/ai/claude';
import { heldByMove, isPersonsPick } from './aiProposal';
import { ruleProblem, ruleViolations } from '@/lib/design/rules/ruleChecks';
import { KITCHEN_CIRCULATION_M } from '@/lib/design/rules/rules';
import { ESSENTIALS } from '@/lib/design/layout/sceneAudit';
import { STYLE_GUIDES } from './styleGuide';

export type AiReviewAction = 'replace' | 'remove' | 'to_wall' | 'move_to_wall' | 'remove_decor' | 'decor_to_wall';

export interface AiReviewFix {
  /** The piece's id, or for the decor actions the decor piece's id. */
  target: string;
  action: AiReviewAction;
  /** The replacement (one of the item's alternatives); null for anything but `replace`. */
  productId: number | null;
  /** The wall a piece or a decor piece moves to (`move_to_wall`, `decor_to_wall`); null otherwise. */
  wallIndex: number | null;
  /** Why, in the person's language. */
  reason: string;
}

export interface AiReview {
  model: string;
  fixes: AiReviewFix[];
  /** A sentence per room on how it reads now, in the person's language. */
  notes: Record<string, string>;
}

export interface AiReviewRequest {
  plan: FloorPlan;
  items: PlacedItem[];
  decor?: DecorPiece[];
  styleId: StyleId;
  /** The flat's furniture budget, GEL; the alternatives keep within it. */
  budgetGel?: number | null;
  locale: 'ka' | 'en' | 'ru';
  catalog: CatalogProduct[];
  seed?: number;
  apiKey?: string;
  model?: string;
  /** Lets the call go — the server's generation job gives it a deadline inside its function's 300 s. */
  signal?: AbortSignal;
}

/** The pieces a room is for: replaced when wrong, never taken out. */
const KEEP_KINDS = new Set(['bed_double', 'bed_single', 'sofa_3seat', 'sofa_corner', 'toilet', 'sink', 'kitchen_run', 'desk', 'dining_table']);
/**
 * Replaced, never taken out: what dresses every window and the room's main light (the rulebook:
 * every window dressed, one main light), and the pieces of a slot a room is for (`ESSENTIALS`) —
 * the wardrobe, the TV and its unit, the fridge and the wall cabinets, the shower and the bath, a mirror.
 */
const NEVER_REMOVED_SLOTS: ReadonlySet<string> = new Set(['curtain', 'pendant', 'wardrobe', 'tv', 'tv_unit', 'fridge', 'kitchen_wall', 'shower', 'bathtub', 'mirror']);

/** Whether taking a piece out would leave its room without one of the things it is furnished for (`ESSENTIALS`): the last nightstand, the only table. */
function lastEssential(item: PlacedItem, room: PlanRoom, items: Iterable<PlacedItem>, removed: ReadonlySet<string>): boolean {
  const group = ESSENTIALS[room.type]?.find((slots) => slots.includes(item.slot));
  if (!group) return false;
  return ![...items].some((i) => i.id !== item.id && i.roomId === room.id && group.includes(i.slot) && !removed.has(i.id));
}
/** Kinds made to measure or sized to the room: nothing to swap them for here, and not moved. */
const NOT_REVIEWED: ReadonlySet<string> = new Set([...CUSTOM_KITCHEN_KINDS, ...kindsOfSlot('rug'), ...COMPANION_KINDS, 'door_mat']);
/**
 * Placements that put a piece somewhere other than against a wall (catalog.ts): at a window, from
 * the ceiling, under another piece, free in the room, inside the front door. Moved to a wall, the
 * window is left bare, the room without its light, the table out of its ring of chairs.
 */
const NOT_ON_A_WALL = new Set(['window', 'ceiling', 'under', 'center', 'entrance']);

/** Whether the check may stand a piece against another wall at all: not made to its place, not placed off the walls. */
function movable(item: PlacedItem): boolean {
  const type = getArchetype(item.kind)?.placement.type;
  return !NOT_REVIEWED.has(item.kind) && !(type && NOT_ON_A_WALL.has(type));
}
/**
 * Pieces the engine fitted into its joinery or onto another piece (the rulebook's bathroom and hall
 * passes): a basin on its vanity, the washer and dryer in their column, the taps, the bath's mixer,
 * the door mat. The check neither moves nor removes them — moved, they would leave their cabinet.
 */
const FITTED_KINDS: ReadonlySet<string> = new Set([...COMPANION_KINDS, 'washer', 'door_mat']);
/** Decor the engine built (a WC's box, a bath's enclosure, the joinery): shown, never the check's to change. */
const ENGINE_DECOR = (d: Pick<DecorPiece, 'family' | 'anchor'>) => d.family === 'cabinet' || d.family === 'box' || d.anchor === 'joinery' || d.anchor === 'bath' || d.anchor === 'wc';
/** Kinds wider than deep by nature: one deeper than wide is a model turned sideways or a wrong product. */
const WIDE_KINDS = new Set(['wardrobe', 'dresser', 'sofa_3seat', 'tv_unit', 'console_table', 'bookshelf', 'storage_shelf', 'shoe_cabinet', 'desk', 'bathtub', 'kitchen_run']);
const ALTERNATIVES = 5;

const cm = (m: number) => Math.round(m * 100);

function axes(rotation: number) {
  const forward = { x: Math.sin(rotation), z: Math.cos(rotation) };
  return { forward, right: { x: forward.z, z: -forward.x } };
}

/**
 * What measuring each furnished room finds wrong, per room and item, in words the reviewer reads:
 * pieces in each other or through a wall, a piece standing off the wall it backs onto, one
 * deeper than wide where that kind never is, a piece hung into what stands under it, a mirror
 * not over the basin, a nightstand away from the bed's head, a passage too tight to get through.
 */
export function reviewFindings(plan: FloorPlan, items: PlacedItem[], decor: DecorPiece[] = []): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const say = (id: string, text: string) => out.set(id, [...(out.get(id) ?? []), text]);
  const tight = tightSpotsByItem(plan.rooms, items);
  // A piece standing in or in front of what was built for it is no problem: the washer in its
  // column, the bath and its mixer in its box, the WC in front of its box (`builtFor`).
  const own = builtFor(items, decor, plan.rooms);
  for (const room of plan.rooms) {
    const inRoom = items.filter((i) => i.roomId === room.id && i.product);
    const floor = inRoom.filter((i) => i.elevationM < 0.05 && !ARCHETYPES[i.kind]?.ghost);
    const roomDecor = decor.filter((d) => d.roomId === room.id && d.wallIndex != null);
    for (const piece of roomDecor) {
      // What stands in decor on its wall (deeper than the gap it was left), and tiles away from the run.
      for (const item of floor) {
        if (LAID_TO_ANOTHER.has(item.slot) || own.get(item.id)?.some((d) => d.id === piece.id)) continue;
        const wall = pieceWall(item, room, 0.5);
        if (!wall || wall.edge.index !== piece.wallIndex) continue;
        if (wall.along + item.size.width / 2 <= piece.span.from + 0.02 || wall.along - item.size.width / 2 >= piece.span.to - 0.02) continue;
        if (piece.height.from >= item.size.height - 0.02) continue;
        if (wall.gap + 0.005 >= decorDepth(piece)) continue;
        say(piece.id, `the ${item.kind.replace(/_/g, ' ')} (${item.id}) stands in it`);
        say(item.id, `stands in the ${piece.family} decor on its wall (${piece.id})`);
      }
      if (piece.family === 'tile' && room.type === 'kitchen') {
        const run = floor.find((i) => i.slot === 'kitchen_run');
        const runWall = run ? pieceWall(run, room, 0.3) : null;
        if (runWall && runWall.edge.index !== piece.wallIndex) say(piece.id, `a backsplash on wall ${piece.wallIndex}, but the kitchen run is on wall ${runWall.edge.index}`);
      }
    }
    for (const item of inRoom) {
      if (item.elevationM < 0.05 && blocksWindow(item, room)) say(item.id, 'stands in front of a window');
      const rule = getArchetype(item.kind)?.placement;
      const footprint = footprintOf(item.position, item.size, item.rotation);
      if (item.elevationM < 0.05 && !ARCHETYPES[item.kind]?.ghost && !footprintInRoom(footprint, room.polygon)) say(item.id, 'stands through a wall');
      if (WIDE_KINDS.has(item.kind) && item.size.depth > item.size.width * 1.1) say(item.id, `is deeper (${cm(item.size.depth)} cm) than wide (${cm(item.size.width)} cm) — turned sideways or not this kind of piece`);
      const off = offItsWall(item, room, own);
      if (off != null) say(item.id, `stands ${cm(off)} cm off the wall behind it`);
      if (item.elevationM >= 0.05 && rule?.type === 'wall-mounted') {
        for (const below of floor) {
          if (below.size.height <= item.elevationM) continue;
          if (footprintsOverlap(footprint, footprintOf(below.position, below.size, below.rotation), 0)) say(item.id, `hangs into the ${below.kind.replace(/_/g, ' ')} below it (${below.id})`);
        }
        if (item.slot === 'mirror' && (room.type === 'bathroom' || room.type === 'toilet')) {
          const sink = floor.find((i) => i.slot === 'sink');
          if (sink && Math.hypot(sink.position.x - item.position.x, sink.position.z - item.position.z) > 0.6) say(item.id, 'is not over the basin');
        }
      }
      if (item.slot === 'mirror' && item.elevationM < 0.05 && (room.type === 'bathroom' || room.type === 'toilet')) say(item.id, 'is a standing floor mirror in a bathroom, not a mirror over the basin');
      if (item.slot === 'nightstand') {
        const bed = floor.find((i) => i.slot === 'bed');
        if (bed) {
          const { forward, right } = axes(bed.rotation);
          const off = { x: item.position.x - bed.position.x, z: item.position.z - bed.position.z };
          const across = Math.abs(off.x * right.x + off.z * right.z) - bed.size.width / 2 - item.size.width / 2;
          const head = off.x * forward.x + off.z * forward.z - (-bed.size.depth / 2 + item.size.depth / 2);
          if (across > 0.25 || Math.abs(head) > 0.3) say(item.id, `is not beside the head of the bed (${cm(Math.max(0, across))} cm off its side, ${cm(Math.abs(head))} cm from its head)`);
        }
      }
      const spot = tight.get(item.id);
      // Its back against its own wall is no passage (a bed wider than long has its long side there).
      const backGap = item.elevationM < 0.05 ? pieceWall(item, room, 0.3)?.gap : undefined;
      const atBack = spot?.against === 'wall' && backGap != null && Math.abs(spot.gapM - backGap) < 0.1;
      if (spot && !atBack) say(item.id, spot.against === 'door' ? `stands in a doorway's way (${cm(spot.gapM)} cm)` : `leaves only ${cm(spot.gapM)} cm to walk past (${spot.against})`);
    }
    for (let i = 0; i < floor.length; i++) {
      for (let j = i + 1; j < floor.length; j++) {
        const a = floor[i];
        const b = floor[j];
        if (tucksUnder(a, b)) continue;
        // A shower is the floor it takes — its tray and glass (`floorTaken`), not the column at its back.
        if (footprintsOverlap(floorFootprint(a), floorFootprint(b), PIECE_TOUCH_M)) {
          say(a.id, `overlaps the ${b.kind.replace(/_/g, ' ')} (${b.id})`);
          say(b.id, `overlaps the ${a.kind.replace(/_/g, ' ')} (${a.id})`);
        }
      }
    }
  }
  // What the owner's design rules say about each piece (a WC facing the door, a squeezed bed…).
  for (const violation of ruleViolations(plan, items)) {
    const text = violation.itemId ? ruleProblem(violation) : null;
    if (text && violation.itemId) say(violation.itemId, text);
  }
  return out;
}

/**
 * How far a piece the engine stands against a wall (its rule `wall` or `wall-run`) stands off the
 * wall behind it, in metres — from its box's face for a WC in front of its box (`own`: `builtFor`)
 * — when that is more than 8 cm; null for a piece on its wall, hung or not stood against a wall.
 */
function offItsWall(item: PlacedItem, room: PlanRoom, own: Map<string, DecorPiece[]>): number | null {
  const rule = getArchetype(item.kind)?.placement;
  if ((rule?.type !== 'wall' && rule?.type !== 'wall-run') || item.elevationM >= 0.05) return null;
  const wall = pieceWall(item, room, 1);
  if (!wall) return null;
  // A WC stands with its back on its box's face: how far off the wall it stands is measured from there.
  const face = Math.max(0, ...(own.get(item.id) ?? []).filter((d) => d.family === 'box' && d.wallIndex === wall.edge.index && wall.gap >= decorDepth(d) - 0.01).map(decorDepth));
  return wall.gap - face > 0.08 ? wall.gap - face : null;
}

/**
 * What was built for each piece, by its id: the joinery or the box that houses it (`housedIds` —
 * linked by id, or by where it stands for a piece from before the link, `adoptHoused`), and the
 * same for what rides on it (its tap, its dryer, the bath's mixer: `companionsOf`).
 */
export function builtFor(items: PlacedItem[], decor: DecorPiece[], rooms: readonly PlanRoom[]): Map<string, DecorPiece[]> {
  const out = new Map<string, DecorPiece[]>();
  const add = (id: string, piece: DecorPiece) => out.set(id, [...(out.get(id) ?? []), piece]);
  for (const piece of adoptHoused(decor, items, rooms)) {
    for (const id of housedIds(piece)) {
      add(id, piece);
      for (const companion of companionsOf(id, items)) add(companion.id, piece);
    }
  }
  return out;
}

/** How a piece stands, in words: against which wall and where, or free in the room; at what height if hung. */
function whereItStands(item: PlacedItem, room: PlanRoom): string {
  const wall = pieceWall(item, room, 0.35);
  if (wall) {
    const at = `back to wall ${wall.edge.index} (${side(wall.edge)}), its middle ${round2(wall.along)} m along ${round2(wall.edge.length)} m`;
    return item.elevationM >= 0.05 ? `${at}, hung ${round2(item.elevationM)}–${round2(item.elevationM + item.size.height)} m up` : at;
  }
  return `free-standing, facing ${['bottom', 'right', 'top', 'left'][((Math.round(item.rotation / (Math.PI / 2)) % 4) + 4) % 4]}`;
}

export interface ReviewOffer {
  /** Per item: the product ids it may be replaced with. */
  alternatives: Map<string, Set<number>>;
  itemsById: Map<string, PlacedItem>;
  /** The decor pieces shown, by id → their room. */
  decorIds?: Map<string, string>;
  /** The pieces measured standing off their wall (`offItsWall`): the only ones `to_wall` may push back. */
  offWall?: Set<string>;
}

/** The furnished flat as the reviewer reads it, and what each piece may be replaced with. */
export function buildReviewBrief(request: AiReviewRequest): { text: string; offer: ReviewOffer; seed: number } {
  const { plan, items, catalog, styleId } = request;
  const seed = request.seed ?? randomSeed();
  const rng = seededRng(seed);
  const byId = new Map(catalog.map((p) => [p.id, p]));
  // What the flat leaves of its budget: an alternative is no dearer than the piece it replaces and that.
  const cost = Math.round(furnitureCost(items));
  const spare = request.budgetGel ? request.budgetGel - cost : null;
  const afford = (set: PlacedItem[]) => (pool: CatalogProduct[]) => (spare == null ? pool : withinBudget(pool, set[0].product!.pricePerUnit, spare / set.length));
  const findings = reviewFindings(plan, items, request.decor ?? []);
  const built = builtFor(items, request.decor ?? [], plan.rooms);
  const alternatives = new Map<string, Set<number>>();
  const itemsById = new Map(items.map((i) => [i.id, i]));
  const decorIds = new Map<string, string>();
  const offWall = new Set<string>();
  const lines: string[] = [];
  const offered = new Map<number, CatalogProduct>();
  const roomName = new Map(plan.rooms.map((r) => [r.id, r.name]));

  for (const room of plan.rooms) {
    const inRoom = items.filter((i) => i.roomId === room.id && i.product);
    if (inRoom.length === 0) continue;
    lines.push(`\n## Room ${room.id} — "${room.name}" (${room.type}), ${round2(room.areaM2)} m², ceiling ${round2(room.heightM)} m`);
    wallEdges(room).forEach((edge) => {
      const openings = room.openings
        .filter((o) => o.wallIndex === edge.index)
        .map((o) => {
          const at = o.t * edge.length;
          const span = `${round2(at - o.widthM / 2)}–${round2(at + o.widthM / 2)} m`;
          const to = o.connectsToRoomId ? ` to "${roomName.get(o.connectsToRoomId) ?? 'another room'}"` : o.exterior && o.kind === 'door' ? ' (entrance)' : '';
          return `${o.kind} ${span}${to}`;
        });
      lines.push(`- wall ${edge.index} (${side(edge)}), ${round2(edge.length)} m${openings.length ? `: ${openings.join('; ')}` : ''}`);
    });
    // Pieces of one kind in a room are one set (two nightstands): offered once, replaced together.
    const sets = new Map<string, PlacedItem[]>();
    for (const item of inRoom) sets.set(item.kind, [...(sets.get(item.kind) ?? []), item]);
    for (const [kind, set] of sets) {
      const first = set[0];
      const product = byId.get(first.product!.productId);
      const name = product?.nameEn ?? first.product!.nameEn ?? first.product!.nameKa;
      const head = `- ${set.map((i) => i.id).join(', ')}: ${kind.replace(/_/g, ' ')}${set.length > 1 ? ` ×${set.length}` : ''} — ${first.product!.productId} "${name}" ${cm(first.size.width)}×${cm(first.size.depth)}×${cm(first.size.height)} cm, ${Math.round(first.product!.pricePerUnit)}₾`;
      lines.push(head);
      for (const item of set) {
        const problems = findings.get(item.id) ?? [];
        const housing = built.get(item.id) ?? [];
        const held = movable(item) ? heldByMove(item, items, plan.rooms) : [];
        const stays = !movable(item) ? ', stays where it is (made to its place)' : held.length ? `, stays on its wall (laid out with ${held.map((i) => i.id).join(', ')})` : '';
        if (movable(item) && offItsWall(item, room, built) != null) offWall.add(item.id);
        lines.push(`  · ${item.id}: ${whereItStands(item, room)}${housing.length ? `, in what was built for it (${housing.map((d) => d.id).join(', ')})` : ''}${stays}${isPersonsPick(item) ? ', chosen by the person (keep it: never replace or remove it)' : ''}${problems.length ? ` — PROBLEMS: ${problems.join('; ')}` : ''}`);
      }
      // The calculation's own picks are the person's choice: no other product is offered for one, nor for the set it is in.
      if (NOT_REVIEWED.has(kind) || set.some(isPersonsPick)) continue;
      const troubled = set.some((i) => (findings.get(i.id) ?? []).length > 0);
      const current = first.product!.productId;
      // Another product the matcher would take for the slot as laid out (`pickPool`: the style's own for
      // the big pieces, a countertop basin on a vanity, a flat bathroom mirror, a pendant that clears a
      // head) that fits the room: the style's own likelier; when the piece is in trouble, the ones no
      // bigger than it far likelier — the fix for a piece that does not fit.
      const pool = afford(set)(pickPool(first, room, catalog, styleId, items.filter((i) => i.id !== first.id)).filter((p) => p.id !== current && fitsRoom(p, room)));
      const smaller = (p: CatalogProduct) => !!p.widthCm && !!p.depthCm && p.widthCm / 100 <= first.size.width + 0.02 && p.depthCm / 100 <= first.size.depth + 0.02;
      const picks = weightedOrder(pool, (p) => generationWeight(p, styleId, spare != null && spare <= 0 ? 'value' : 'balanced', first, false) * (troubled && smaller(p) ? 6 : 1), rng).slice(0, ALTERNATIVES);
      if (picks.length === 0) continue;
      for (const item of set) alternatives.set(item.id, new Set(picks.map((p) => p.id)));
      for (const p of picks) offered.set(p.id, p);
      lines.push(`  alternatives: ${picks.map((p) => p.id).join(', ')}`);
    }
    const decor = (request.decor ?? []).filter((d) => d.roomId === room.id);
    for (const d of decor) {
      const problems = findings.get(d.id) ?? [];
      // The engine's own (a WC's box, a bath's enclosure, the joinery) is listed for the room's sake, fixed.
      if (ENGINE_DECOR(d)) {
        lines.push(`- ${d.id}: made-to-measure ${d.family === 'cabinet' ? 'joinery' : d.anchor === 'bath' ? "bath's tiled enclosure" : "WC's installation box"} on wall ${d.wallIndex ?? '-'} (fixed — not to be moved or removed)`);
        continue;
      }
      decorIds.set(d.id, room.id);
      // Over low joinery it stands as the designer placed it (decision 8): behind, above or beside it — by design, no problem.
      const over = d.placement ? `, placed ${d.placement === 'full' ? 'full height behind' : d.placement === 'partial' ? 'partly behind' : d.placement} the low joinery on its wall` : '';
      lines.push(`- ${d.id}: built-in decor, ${d.family}${d.wallIndex == null ? ' — a lowered ceiling panel with a light cove' : ` on wall ${d.wallIndex}, ${round2(d.span.from)}–${round2(d.span.to)} m along, ${round2(d.height.from)}–${round2(d.height.to)} m high, ${Math.round(decorDepth(d) * 100)} cm deep${over}`}${problems.length ? ` — PROBLEMS: ${problems.join('; ')}` : ''}`);
    }
  }

  const text = [
    `Style: ${styleId} — ${STYLE_GUIDES[styleId].look}; palette ${STYLE_GUIDES[styleId].palette}; materials ${STYLE_GUIDES[styleId].materials}. Write every reason and note in ${request.locale === 'ka' ? 'Georgian' : request.locale === 'ru' ? 'Russian' : 'English'}.`,
    ...(request.budgetGel ? [`Furniture budget: ${request.budgetGel} GEL for the whole flat; the pieces now come to ${cost} GEL. Do not replace a piece with a dearer one that takes the total over it.`] : []),
    `\n# The furnished flat${lines.join('\n')}`,
    `\n# Alternative products (id | name | width×depth×height | price | style tags | colour)\n${[...offered.values()].map(productLine).join('\n')}`,
  ].join('\n');
  return { text, offer: { alternatives, itemsById, decorIds, offWall }, seed };
}

/** The most fixes the check may make in a room (what its prompt says; `validateReview` holds it). */
export const MAX_FIXES_PER_ROOM = 6;
const inWords = (n: number) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);

/** The check's rules, the numbers in them read from `lib/design/rules/rules.ts` and the check's own limits. */
export const REVIEW_PROMPT = `You are the interior designer of a Georgian home renovation platform, checking a flat the layout engine has just furnished from real shop products. You see each room as built: its walls with doors and windows, every piece with its product, real size and where it stands, the built-in decor with its wall, size and depth, and what measuring the room found wrong (PROBLEMS).

Walk through every room as a designer would and fix what is wrong:
- a product that is not the piece it stands for (a room divider hung as curtains, a toy or a wall hook as the bedroom's art, a step stool as a dining chair, a floor mirror over a basin);
- a piece too big for its place, in another's way, in front of a window, in decor, or standing off its wall — the PROBLEMS say which;
- a piece on the wrong wall (a wardrobe blocking a passage) — move it to a better wall, unless it "stays on its wall";
- a piece that clashes with the style or the room's other pieces, or a set that does not belong together;
- a piece the room is better without (a second storage piece blocking a passage, a plant crowding a small bathroom);
- what breaks the owner's design rules — the PROBLEMS name the rule (a WC the door opens onto, a kitchen facing the entrance, a squeezed bed, the TV too near or too far): move the piece to a better wall where it may move, or swap it for one of its alternatives that fits. A sofa and a TV that "stay on their wall" are never moved: a TV too far or too near is swapped for one of a size for the distance, and with no such alternative it is left as it is;
- built-in decor in the wrong place: a niche wall behind a bath or a washing machine, a backsplash away from the kitchen run, decor a piece stands in — move it to another wall or take it out;
- the owner's layout rules: in a bathroom every fixture keeps free floor in front of it (never a basin facing the WC across a narrow room), the basin is what the door opens onto and the mirror hangs over the basin only; a wardrobe stands beside the bed, never facing it from its foot; the sofa faces the TV, not a window; a bookcase stands beside or behind the sofa, not on the TV's wall; the kitchen's fridge stands at the end of the run and ${KITCHEN_CIRCULATION_M} m in front of the run stays clear of the table and chairs.

Actions (one per fix; "target" is the piece's or the decor's id as listed):
- "replace": the piece with one of its own alternatives (product = that id). Pieces of one kind in a room are a set (two nightstands): replacing one replaces them all.
- "remove": take a piece out — only decor pieces and extras, never the bed, the wardrobe, the last nightstand, the sofa, the TV or its unit, the desk, the dining table, the kitchen, its wall cabinets or fridge, the toilet, the basin, the shower, the bath, a mirror, a window's curtains or blind or the ceiling lamp. What is laid out off a piece goes with it (the TV with its unit).
- "to_wall": push the piece back against the wall behind it — only for a piece whose PROBLEMS say it stands off the wall behind it.
- "move_to_wall": stand the piece against wall "wall" (a wall number of its room), as near the middle as it fits, clear of windows, doors and radiators — never a piece that "stays on its wall" (others are laid out with it) or "stays where it is" (curtains, blinds, the ceiling lamp, a rug, the dining table).
- "remove_decor": take a built-in decor piece out.
- "decor_to_wall": fit a built-in decor piece on wall "wall" instead.
product is 0 and wall is -1 where an action does not use them.

Rules:
- Fix only what is wrong; most pieces should stay. A room with nothing wrong gets no fixes. At most ${inWords(MAX_FIXES_PER_ROOM)} fixes a room.
- A problem you cannot fix with these actions: leave it, and say nothing of it in the note — never tell the person to move, swap or fix anything themselves.
- reason: one short sentence the person reads, saying what was wrong. note: one sentence per room on how it reads now.`;

/** The answer: per room, its note and fixes. No unions or nullables (structured outputs' limits): product 0 and wall -1 = none. */
export const REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['rooms'],
  properties: {
    rooms: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['room', 'note', 'fixes'],
        properties: {
          room: { type: 'string' },
          note: { type: 'string' },
          fixes: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['target', 'action', 'product', 'wall', 'reason'],
              properties: {
                target: { type: 'string' },
                action: { type: 'string', enum: ['replace', 'remove', 'to_wall', 'move_to_wall', 'remove_decor', 'decor_to_wall'] },
                product: { type: 'integer' },
                wall: { type: 'integer' },
                reason: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
} as const;

interface RawReview {
  rooms?: Array<{ room?: string; note?: string; fixes?: Array<{ target?: string; action?: string; product?: number; wall?: number; reason?: string }> }>;
}

/**
 * Keeps what the answer may do: a piece or a decor piece of that room; a replacement from that
 * piece's own alternatives (applied to every piece of its set); a removal only of what a room can
 * do without (never the bed, the sofa…, nor the last piece of a kind the room is for, nor a window's curtain or blind or the ceiling lamp); a
 * push back to its wall only of a piece measured standing off it (`offWall` — not a WC on its box's
 * face, not a lamp, a rug or a curtain, which no wall holds); a move to another wall only of a piece
 * that leaves nothing behind (`heldByMove`) and stands against a wall at all (`movable`: not made
 * to measure or sized to its place — the kitchen's cabinets, a rug — nor hung at a window or from
 * the ceiling, nor standing free); a wall that is one of the room's; at most `MAX_FIXES_PER_ROOM`
 * fixes a room.
 * Anything else is dropped.
 */
export function validateReview(raw: RawReview, plan: FloorPlan, offer: ReviewOffer, model: string): AiReview {
  const fixes: AiReviewFix[] = [];
  const notes: Record<string, string> = {};
  const seen = new Set<string>();
  const removed = new Set<string>();
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  for (const room of raw.rooms ?? []) {
    const planRoom = room.room ? rooms.get(room.room) : undefined;
    if (!planRoom) continue;
    if (typeof room.note === 'string' && room.note.trim()) notes[planRoom.id] = room.note.trim().slice(0, 400);
    const walls = new Set(wallEdges(planRoom).map((e) => e.index));
    let count = 0;
    for (const fix of room.fixes ?? []) {
      if (count >= MAX_FIXES_PER_ROOM || !fix.target || seen.has(fix.target)) continue;
      const reason = typeof fix.reason === 'string' ? fix.reason.trim().slice(0, 300) : '';
      const wall = typeof fix.wall === 'number' && walls.has(fix.wall) ? fix.wall : null;
      if (fix.action === 'remove_decor' || fix.action === 'decor_to_wall') {
        if (offer.decorIds?.get(fix.target) !== planRoom.id) continue;
        if (fix.action === 'decor_to_wall' && wall == null) continue;
        seen.add(fix.target);
        fixes.push({ target: fix.target, action: fix.action, productId: null, wallIndex: fix.action === 'decor_to_wall' ? wall : null, reason });
        count++;
        continue;
      }
      const item = offer.itemsById.get(fix.target);
      if (!item || item.roomId !== planRoom.id) continue;
      // Fitted into the joinery or onto another piece: not moved or removed (a basin on its vanity neither).
      const fitted = FITTED_KINDS.has(item.kind) || (item.slot === 'sink' && item.elevationM > 0.3);
      if (fitted && fix.action !== 'replace') continue;
      // The person's own choice is moved where it stands badly, never swapped or taken out.
      if (isPersonsPick(item) && (fix.action === 'replace' || fix.action === 'remove')) continue;
      if (fix.action === 'replace') {
        if (!fix.product || !offer.alternatives.get(item.id)?.has(fix.product)) continue;
        for (const piece of [...offer.itemsById.values()].filter((i) => i.roomId === item.roomId && i.kind === item.kind)) {
          seen.add(piece.id);
          fixes.push({ target: piece.id, action: 'replace', productId: fix.product, wallIndex: null, reason });
        }
        count++;
      } else if (fix.action === 'remove') {
        if (KEEP_KINDS.has(item.kind) || NEVER_REMOVED_SLOTS.has(item.slot) || lastEssential(item, planRoom, offer.itemsById.values(), removed)) continue;
        removed.add(item.id);
        seen.add(item.id);
        fixes.push({ target: item.id, action: 'remove', productId: null, wallIndex: null, reason });
        count++;
      } else if ((fix.action === 'to_wall' && movable(item) && !!offer.offWall?.has(item.id)) || (fix.action === 'move_to_wall' && wall != null && movable(item) && heldByMove(item, [...offer.itemsById.values()], plan.rooms).length === 0)) {
        seen.add(item.id);
        fixes.push({ target: item.id, action: fix.action, productId: null, wallIndex: fix.action === 'move_to_wall' ? wall : null, reason });
        count++;
      }
    }
  }
  return { model, fixes, notes };
}

export type AiReviewUsage = AiDesignUsage;

export async function reviewWithClaude(request: AiReviewRequest): Promise<{ review: AiReview; usage: AiReviewUsage }> {
  const { text, offer, seed } = buildReviewBrief(request);
  const { answer, usage } = await askClaude<RawReview>({
    who: 'The reviewer',
    model: request.model ?? DESIGN_MODEL,
    system: REVIEW_PROMPT,
    cacheSystem: true,
    schema: REVIEW_SCHEMA as unknown as Record<string, unknown>,
    effort: 'medium',
    maxTokens: 16000,
    content: [{ type: 'text', text: `Check this flat room by room.\n${text}` }],
    apiKey: request.apiKey,
    signal: request.signal,
  });
  return { review: validateReview(answer, request.plan, offer, usage.model), usage: { ...usage, seed } };
}
