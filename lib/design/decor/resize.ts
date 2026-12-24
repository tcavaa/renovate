/**
 * A wall decor piece made bigger or smaller by hand (the owner's notes of 29 Oct 2026: arrows on
 * its sides, top and bottom to resize it, and its width and height typed on its card). Its span
 * along the wall and its height stay on the wall and under the ceiling, and never smaller than a
 * piece can be built at. A piece centred on a piece of furniture (the slats behind the bed) grows
 * both ways from its middle, so it stays centred when the furniture moves (`reanchorDecor`); any
 * other moves the side that was dragged.
 *
 * And moved by hand (the owner's notes of 13 Nov 2026: "draggable, its position changed, not only
 * its height and width"): dragged by its body it slides along its wall and up it, and onto another
 * wall of its room (`moveDecor`); its card takes its distance from the wall's start. Joinery and
 * boxes stand on the floor, so they only slide.
 *
 * Pure: no React, no three.js.
 */

import { roomEdges } from '@/lib/design/plan/planGeometry';
import type { DecorPiece, PlanRoom } from '../types';
import { decorWall } from './layout';

/** The smallest a piece is resized to: narrower or lower than this it is not decor any more. */
export const DECOR_MIN_WIDTH_M = 0.2;
export const DECOR_MIN_HEIGHT_M = 0.1;

/** The arrow being dragged: a side, the top or the bottom. */
export type DecorHandle = 'left' | 'right' | 'top' | 'bottom';

export type DecorExtent = Pick<DecorPiece, 'span' | 'height'>;

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Whether a piece's sides move together: one centred on a piece of furniture grows from its middle. */
export function resizesFromMiddle(piece: Pick<DecorPiece, 'anchor'>): boolean {
  return !!piece.anchor && piece.anchor !== 'wall' && piece.anchor !== 'room';
}

/** Whether a piece can be resized by hand: one on a wall (not a cove round the ceiling). */
export function isResizable(piece: Pick<DecorPiece, 'wallIndex' | 'family'>): boolean {
  return piece.wallIndex != null && piece.family !== 'light';
}

/** A place on a wall: the wall and the extent on it. */
export interface DecorPlace extends DecorExtent {
  wallIndex: number;
  /** The room whose wall it is, when the piece was carried into another room of the flat. */
  roomId?: string;
}

/** Families that stand on the floor: they slide along the wall and are never lifted off it. */
export function standsOnFloor(piece: Pick<DecorPiece, 'family'>): boolean {
  return piece.family === 'cabinet' || piece.family === 'box';
}

/** Whether a piece can be moved by hand: one on a wall, but a kitchen's corner leg — that stays at its corner. */
export function isMovable(piece: Pick<DecorPiece, 'wallIndex' | 'family' | 'params'>): boolean {
  return isResizable(piece) && !piece.params?.corner;
}

/**
 * The piece put with its near bottom corner at `along` metres along wall `wallIndex` of its room
 * and `up` metres off the floor — its size kept (a wall shorter than it takes what fits), on the
 * wall and under the ceiling; joinery and boxes stay on the floor. Null when the room has no such wall.
 */
export function moveDecor(piece: DecorPiece, room: Pick<PlanRoom, 'polygon' | 'heightM'>, wallIndex: number, along: number, up: number): DecorPlace | null {
  const edge = roomEdges(room.polygon).find((e) => e.index === wallIndex);
  if (!edge || piece.wallIndex == null) return null;
  const width = Math.abs(piece.span.to - piece.span.from);
  const tall = Math.abs(piece.height.to - piece.height.from);
  const bottom = standsOnFloor(piece) ? Math.min(piece.height.from, piece.height.to) : up;
  return { wallIndex, ...settle({ span: { from: along, to: along + width }, height: { from: bottom, to: bottom + tall } }, edge.length, Math.max(room.heightM, 0.1)) };
}

/** The piece's extent as it stands — on its wall, under the ceiling — or null when it is not on a wall. */
export function decorExtent(piece: DecorPiece, room: Pick<PlanRoom, 'polygon' | 'heightM'>): DecorExtent | null {
  const wall = decorWall(piece, room);
  return wall ? { span: { from: wall.x0, to: wall.x1 }, height: { from: wall.y0, to: wall.y1 } } : null;
}

/** An extent kept on its wall (`length` long) and under the ceiling, at least the smallest size. */
function settle(extent: DecorExtent, length: number, ceiling: number): DecorExtent {
  const width = clamp(extent.span.to - extent.span.from, Math.min(DECOR_MIN_WIDTH_M, length), length);
  const from = clamp(extent.span.from, 0, length - width);
  const height = clamp(extent.height.to - extent.height.from, Math.min(DECOR_MIN_HEIGHT_M, ceiling), ceiling);
  const bottom = clamp(extent.height.from, 0, ceiling - height);
  return { span: { from: round3(from), to: round3(from + width) }, height: { from: round3(bottom), to: round3(bottom + height) } };
}

/**
 * The piece dragged by one of its arrows to a point on its wall: `along` metres from the wall's
 * start, `up` metres from the floor. Null when the piece is not on a wall of this room.
 */
export function dragDecorHandle(piece: DecorPiece, room: Pick<PlanRoom, 'polygon' | 'heightM'>, handle: DecorHandle, along: number, up: number): DecorExtent | null {
  const now = decorExtent(piece, room);
  const edge = now && roomEdges(room.polygon).find((e) => e.index === piece.wallIndex);
  if (!now || !edge) return null;
  const { span, height } = now;
  const middle = (span.from + span.to) / 2;
  const ceiling = room.heightM;
  if (handle === 'top' || handle === 'bottom') {
    // The other edge stays; the dragged one stops short of it by the smallest height.
    const next = handle === 'top' ? { from: height.from, to: clamp(up, height.from + DECOR_MIN_HEIGHT_M, ceiling) } : { from: clamp(up, 0, height.to - DECOR_MIN_HEIGHT_M), to: height.to };
    return settle({ span, height: next }, edge.length, ceiling);
  }
  if (resizesFromMiddle(piece)) {
    // Both sides move from the middle; once the far side reaches the end of the wall, the dragged
    // side keeps following the pointer on its own — a piece near a corner still grows.
    const half = Math.max(DECOR_MIN_WIDTH_M / 2, Math.abs(along - middle));
    const reach = handle === 'left' ? clamp(along, 0, middle - DECOR_MIN_WIDTH_M / 2) : clamp(along, middle + DECOR_MIN_WIDTH_M / 2, edge.length);
    const other = handle === 'left' ? clamp(middle + half, middle + DECOR_MIN_WIDTH_M / 2, edge.length) : clamp(middle - half, 0, middle - DECOR_MIN_WIDTH_M / 2);
    const next = handle === 'left' ? { from: reach, to: other } : { from: other, to: reach };
    return settle({ span: next, height }, edge.length, ceiling);
  }
  const next = handle === 'left' ? { from: clamp(along, 0, span.to - DECOR_MIN_WIDTH_M), to: span.to } : { from: span.from, to: clamp(along, span.from + DECOR_MIN_WIDTH_M, edge.length) };
  return settle({ span: next, height }, edge.length, ceiling);
}

/**
 * The piece at a size typed on its card: a width (about its middle, kept on the wall), a height
 * (from its bottom up), how high its bottom is off the floor (its height kept) or how far its near
 * side is from the wall's start (its width kept). Null when the
 * piece is not on a wall of this room.
 */
export function resizeDecor(piece: DecorPiece, room: Pick<PlanRoom, 'polygon' | 'heightM'>, size: { widthM?: number; heightM?: number; bottomM?: number; leftM?: number }): DecorExtent | null {
  const now = decorExtent(piece, room);
  const edge = now && roomEdges(room.polygon).find((e) => e.index === piece.wallIndex);
  if (!now || !edge) return null;
  let { span, height } = now;
  // How far its near side is from the wall's start: the piece slides, its width kept.
  if (size.leftM != null) span = { from: size.leftM, to: size.leftM + (span.to - span.from) };
  if (size.widthM != null) {
    const width = clamp(size.widthM, DECOR_MIN_WIDTH_M, edge.length);
    const middle = clamp((span.from + span.to) / 2, width / 2, edge.length - width / 2);
    span = { from: middle - width / 2, to: middle + width / 2 };
  }
  if (size.bottomM != null) {
    const tall = height.to - height.from;
    height = { from: size.bottomM, to: size.bottomM + tall };
  }
  if (size.heightM != null) height = { from: height.from, to: height.from + clamp(size.heightM, DECOR_MIN_HEIGHT_M, room.heightM) };
  // A height that would run through the ceiling comes down from it rather than past it.
  if (height.to > room.heightM) height = { from: Math.max(0, height.from - (height.to - room.heightM)), to: room.heightM };
  return settle({ span, height }, edge.length, room.heightM);
}
