/**
 * The curtains and blinds fitted to what is free beside their windows. The layout hangs a curtain
 * 22 cm past each side of its window before a product stands beside it, and nothing tests what is
 * laid to a window against the furniture: curtains hung through wardrobes, bookcases and side walls.
 * Once everything stands, each side reaches as far as it can and no further — the window itself is
 * always covered, and a curtain is never given up (the owner's rule: every window has one). Pure.
 */

import { decorFootprint } from '@/lib/design/decor/joinery';
import { LIES_FLAT } from '@/lib/design/products/kinds';
import { getArchetype } from '@/lib/design/products/catalog';
import { blocksWindow, clearsUnder, footprintInRoom, footprintOf, footprintsOverlap, inDoorway, isPlacementValid, pieceWall, type Footprint, type KeepClear } from './manipulate';
import { quantityFor } from '@/lib/design/products/matcher';
import { round2 } from '@/lib/round';
import { arrangedOff } from './relations';
import { ONTO_WINDOW_M, roomEdges, wallRun, type PlanEdge } from '@/lib/design/plan/planGeometry';
import { BLIND_OVERLAP_M, CURTAIN_OVERLAP_M, footprintQuad } from '@/lib/design/rules/rules';
import type { DecorPiece, Opening, PlacedItem, PlanRoom, SlotKind, Vec2 } from '@/lib/design/types';

/** What stands or hangs beside a window: its stretch along the window's wall. */
interface Beside {
  id: string;
  kind: string;
  from: number;
  to: number;
  /** How far off the wall its nearest side is. */
  off: number;
  top: number;
}

/** A curtain's window: the wall, the window's stretch of it, and the wall's two ends. */
interface Dressed {
  edge: PlanEdge;
  window: Opening;
  from: number;
  to: number;
  wallFrom: number;
  wallTo: number;
}

/** A bed's side, metres: a bed standing along a window's wall is as low there as its mattress, its tall headboard at one end. */
const BED_SIDE_M = 0.6;
/** A bed this tall is a bunk, a house frame or a four-poster: as tall along its side as at its head, metres. */
const BUNK_M = 1.4;
const sideOn = (item: PlacedItem, edge: PlanEdge) => Math.abs(Math.sin(item.rotation) * edge.inward.x + Math.cos(item.rotation) * edge.inward.z) < 0.1;

/** The window a curtain or a blind dresses: the one on its wall its middle is in front of. */
function dressedWindow(item: PlacedItem, room: PlanRoom): Dressed | null {
  const wall = pieceWall(item, room, 0.15);
  if (!wall) return null;
  const { edge } = wall;
  const window = room.openings
    .filter((o) => o.kind === 'window' && o.wallIndex === edge.index)
    .sort((a, b) => Math.abs(a.t * edge.length - wall.along) - Math.abs(b.t * edge.length - wall.along))[0];
  if (!window) return null;
  const middle = window.t * edge.length;
  if (Math.abs(middle - wall.along) > window.widthM / 2) return null;
  const run = wallRun(edge, roomEdges(room.polygon));
  return { edge, window, from: middle - window.widthM / 2, to: middle + window.widthM / 2, wallFrom: run.from, wallTo: run.to };
}

/** What reaches into the strip along the wall a curtain hangs in, `depth` metres deep, between its bottom and its top. */
function inStrip(item: PlacedItem, room: PlanRoom, edge: PlanEdge, items: readonly PlacedItem[], decor: readonly DecorPiece[]): Beside[] {
  const depth = item.size.depth + 0.03;
  const stretch = (corners: readonly Vec2[]) => {
    const along = corners.map((c) => (c.x - edge.a.x) * edge.dir.x + (c.z - edge.a.z) * edge.dir.z);
    const off = corners.map((c) => (c.x - edge.a.x) * edge.inward.x + (c.z - edge.a.z) * edge.inward.z);
    return Math.min(...off) < depth - ONTO_WINDOW_M && Math.max(...off) > 0 ? { from: Math.min(...along), to: Math.max(...along), off: Math.min(...off) } : null;
  };
  const out: Beside[] = [];
  const add = (id: string, kind: string, corners: readonly Vec2[], bottom: number, top: number) => {
    if (top <= item.elevationM + 0.02 || bottom >= item.elevationM + item.size.height - 0.02) return;
    const span = stretch(corners);
    if (span) out.push({ id, kind, ...span, top });
  };
  for (const other of items) {
    if (other.roomId !== item.roomId || other.id === item.id || LIES_FLAT.has(other.slot) || getArchetype(other.kind)?.placement.type === 'ceiling') continue;
    add(other.id, other.kind, footprintQuad(other), other.elevationM, other.elevationM + (other.slot === 'bed' && other.size.height < BUNK_M && sideOn(other, edge) ? BED_SIDE_M : other.size.height));
  }
  for (const piece of decor) {
    const corners = piece.roomId === item.roomId ? decorFootprint(piece, room) : null;
    if (corners) add(piece.id, piece.family, corners, piece.height.from, piece.height.to);
  }
  return out;
}

/** Every curtain and blind as wide as what is free beside its window lets it be, its window covered, bought at that width. */
export function fitCurtains(items: PlacedItem[], rooms: readonly PlanRoom[], decor: readonly DecorPiece[] = []): PlacedItem[] {
  const byId = new Map(rooms.map((r) => [r.id, r]));
  return items.map((item) => {
    const room = item.slot === 'curtain' && !item.locked ? byId.get(item.roomId) : undefined;
    const dressed = room && dressedWindow(item, room);
    if (!room || !dressed) return item;
    const { edge, window, from, to, wallFrom, wallTo } = dressed;
    const overlap = item.kind === 'blind' ? BLIND_OVERLAP_M : CURTAIN_OVERLAP_M;
    let left = Math.max(wallFrom, from - overlap);
    let right = Math.min(wallTo, to + overlap);
    for (const beside of inStrip(item, room, edge, items, decor)) {
      // A low piece reaching in front of the window stands before its curtain; a tall one still stops it at the window's edge.
      const low = beside.top <= window.sillM + 0.05;
      const middle = (beside.from + beside.to) / 2;
      if (low ? beside.to <= from + ONTO_WINDOW_M : middle <= from) left = Math.max(left, Math.min(from, beside.to));
      else if (low ? beside.from >= to - ONTO_WINDOW_M : middle >= to) right = Math.min(right, Math.max(to, beside.from));
    }
    const width = Math.round((right - left) * 1000) / 1000;
    if (Math.abs(width - item.size.width) < 0.002) return item;
    const middle = (left + right) / 2;
    const off = (item.position.x - edge.a.x) * edge.inward.x + (item.position.z - edge.a.z) * edge.inward.z;
    const fitted: PlacedItem = {
      ...item,
      size: { ...item.size, width },
      position: { x: edge.a.x + edge.dir.x * middle + edge.inward.x * off, z: edge.a.z + edge.dir.z * middle + edge.inward.z * off },
    };
    if (!fitted.product) return fitted;
    const qty = quantityFor(fitted);
    return { ...fitted, product: { ...fitted.product, qty, totalPrice: round2(fitted.product.pricePerUnit * qty) } };
  });
}

/** What may be stood a hand's width further off the window's wall, so that the curtain falls behind it. */
const STANDS_BEFORE_CURTAIN: ReadonlySet<SlotKind> = new Set<SlotKind>(['floor_lamp', 'plant', 'stool', 'armchair', 'bookshelf', 'dresser', 'wardrobe', 'bed']);

/**
 * Every window dressed clear of the furniture: the curtains fitted (`fitCurtains`), then what still
 * stands in one — a lamp in the corner reaching in front of the window, a bed's tall headboard under
 * it, its nightstands and rug with it — moved out from the window's wall until the curtain falls behind it (15 cm), else to the nearest
 * place along its own wall (a lamp or a plant: along any), where it stands well: inside its room, in no
 * other piece and no joinery, on no floor newly in a door's way or in `keepClear`. One with no such
 * place stays. A calculation's pick and a locked piece never move.
 */
export function dressWindows(items: PlacedItem[], rooms: readonly PlanRoom[], decor: readonly DecorPiece[] = [], keepClear: Readonly<Record<string, readonly KeepClear[]>> = {}): PlacedItem[] {
  const fitted = fitCurtains(items, rooms, decor);
  let out = fitted;
  for (const curtain of fitted.filter((i) => i.slot === 'curtain')) {
    const room = rooms.find((r) => r.id === curtain.roomId);
    const edge = room && dressedWindow(curtain, room)?.edge;
    if (!room || !edge) continue;
    for (const beside of runsInto(curtain, room, out, decor)) {
      const piece = out.find((i) => i.id === beside.id);
      if (!piece || piece.locked || piece.origin === 'calculator' || !STANDS_BEFORE_CURTAIN.has(piece.slot)) continue;
      // A headboard built for the bed stands where the bed does.
      if (piece.slot === 'bed' && decor.some((d) => d.roomId === room.id && d.anchor === 'bed')) continue;
      // A bed takes its nightstands and its rug along.
      const group = [piece, ...(piece.slot === 'bed' ? out.filter((i) => i.roomId === room.id && !i.locked && arrangedOff(i.kind, room.type)?.slots.includes('bed') && arrangedOff(i.kind, room.type)?.only && i.elevationM < 0.05) : [])];
      const others = out.filter((i) => !group.includes(i));
      const joinery = decor.flatMap((d) => (d.roomId === room.id ? [decorFootprint(d, room)] : [])).filter((q): q is Vec2[] => q != null).map(bounds);
      const stands = (moved: PlacedItem, piece: PlacedItem) => {
        const was = footprintOf(piece.position, piece.size, piece.rotation);
        const box = footprintOf(moved.position, moved.size, moved.rotation);
        const onto = (clear: Footprint) => footprintsOverlap(box, clear, 0.02) && !footprintsOverlap(was, clear, 0.02);
        if (!footprintInRoom(box, room.polygon) || !isPlacementValid(room, moved, others, rooms, true)) return false;
        if ((inDoorway(moved, room) && !inDoorway(piece, room)) || (blocksWindow(moved, room) && !blocksWindow(piece, room))) return false;
        // Nor up into a print or a TV on the wall.
        if (others.some((o) => o.roomId === room.id && o.elevationM >= 0.05 && o.slot !== 'curtain' && o.elevationM < moved.size.height - 0.02 && getArchetype(o.kind)?.placement.type === 'wall-mounted' && onto(footprintOf(o.position, { ...o.size, depth: Math.max(o.size.depth, 0.05) }, o.rotation)))) return false;
        return !joinery.some(onto) && !(keepClear[room.id] ?? []).some((clear) => !clearsUnder(clear, moved.size.height) && onto(clear));
      };
      const face = (curtain.position.x - edge.a.x) * edge.inward.x + (curtain.position.z - edge.a.z) * edge.inward.z + curtain.size.depth / 2;
      const step = face - beside.off;
      const before = group.map((i) => ({ ...i, position: { x: i.position.x + edge.inward.x * step, z: i.position.z + edge.inward.z * step } }));
      const clearOfAll = (moved: PlacedItem) => stands(moved, piece) && !out.some((c) => c.slot === 'curtain' && c.roomId === room.id && runsInto(c, room, [moved], []).length > 0);
      const along = () => (group.length > 1 || piece.slot === 'bed' ? undefined : alongWalls(piece, room).find(clearOfAll));
      const moved = before.every((m, k) => stands(m, group[k])) ? before : [along()].flatMap((m) => m ?? []);
      if (moved.length > 0) out = out.map((i) => moved.find((m) => m.id === i.id) ?? i);
    }
  }
  return out === fitted ? fitted : fitCurtains(out, rooms, decor);
}

/** Where a piece may stand with its back to its own wall — a lamp or a plant to any — every 10 cm, the nearest to where it stands first. */
function alongWalls(piece: PlacedItem, room: PlanRoom): PlacedItem[] {
  const own = pieceWall(piece, room, 0.1)?.edge.index;
  const anywhere = piece.slot === 'floor_lamp' || piece.slot === 'plant';
  const out: PlacedItem[] = [];
  for (const edge of roomEdges(room.polygon)) {
    if ((!anywhere && edge.index !== own) || room.open?.includes(edge.index)) continue;
    for (let s = piece.size.width / 2 + 0.02; s <= edge.length - piece.size.width / 2; s += 0.1) {
      const off = piece.size.depth / 2 + 0.02;
      out.push({ ...piece, rotation: edge.facing, position: { x: edge.a.x + edge.dir.x * s + edge.inward.x * off, z: edge.a.z + edge.dir.z * s + edge.inward.z * off } });
    }
  }
  const far = (p: PlacedItem) => Math.hypot(p.position.x - piece.position.x, p.position.z - piece.position.z);
  return out.sort((a, b) => far(a) - far(b));
}

const bounds = (corners: readonly Vec2[]): Footprint => ({ minX: Math.min(...corners.map((c) => c.x)), maxX: Math.max(...corners.map((c) => c.x)), minZ: Math.min(...corners.map((c) => c.z)), maxZ: Math.max(...corners.map((c) => c.z)) });

/** What a curtain hangs into: more than `ONTO_WINDOW_M` of it, beside the window or — taller than the sill — in front of it. */
function runsInto(item: PlacedItem, room: PlanRoom, items: readonly PlacedItem[], decor: readonly DecorPiece[]): Beside[] {
  const dressed = dressedWindow(item, room);
  if (!dressed) return [];
  const { edge, window, from, to } = dressed;
  const middle = (item.position.x - edge.a.x) * edge.dir.x + (item.position.z - edge.a.z) * edge.dir.z;
  const left = middle - item.size.width / 2;
  const right = middle + item.size.width / 2;
  return inStrip(item, room, edge, items, decor).filter((b) => {
    if (Math.min(b.to, right) - Math.max(b.from, left) <= ONTO_WINDOW_M) return false;
    const inFront = b.to > from + ONTO_WINDOW_M && b.from < to - ONTO_WINDOW_M;
    return !inFront || b.top > window.sillM + 0.05;
  });
}

/**
 * What a curtain or a blind hangs into (the whole-flat check): a piece or joinery beside the window,
 * or one taller than the sill in front of it — a low chest or a sofa under a window stands before
 * its curtain, as people furnish — or the wall's end.
 */
export function curtainRunsInto(item: PlacedItem, room: PlanRoom, items: readonly PlacedItem[], decor: readonly DecorPiece[] = []): string | null {
  const dressed = item.slot === 'curtain' ? dressedWindow(item, room) : null;
  if (!dressed) return null;
  const { edge, wallFrom, wallTo } = dressed;
  const middle = (item.position.x - edge.a.x) * edge.dir.x + (item.position.z - edge.a.z) * edge.dir.z;
  const left = middle - item.size.width / 2;
  const right = middle + item.size.width / 2;
  if (left < wallFrom - ONTO_WINDOW_M || right > wallTo + ONTO_WINDOW_M) return 'the wall beside it';
  return runsInto(item, room, items, decor)[0]?.kind ?? null;
}
