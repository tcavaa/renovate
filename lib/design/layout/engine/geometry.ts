/**
 * The layout engine's plane geometry: the box a pose takes, the floor before it, what overlaps, and the
 * spots along a wall that are tried.
 */

import { closestOnSegment } from '@/lib/design/plan/walls';
import type { Size3 } from '@/lib/design/products/catalog';
import { boxInPolygon, polygonBounds, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import { footprintQuad, quadsOverlap, type Quad } from '@/lib/design/rules/rules';
import { clearsUnder, OUTLINE_NOISE_M } from '../manipulate';
import { axisBox, boxesOverlap, QUAD_TOUCH_M } from '../pieceGeometry';
import { frontFloor } from '../composition';
import type { Box, Pose } from './types';

/** How much of the floor before a wardrobe its slot keeps: 40 of the 50 cm, a shop's wardrobe being often 10 cm shallower than its slot (the matcher looks for one that keeps it all). */
export const LAID_FRONT_SHARE = 0.8;

/** The floor before the fridges among `placed` that their doors open onto (`frontFloor`). */
export function fridgeFronts(placed: readonly PlacedItem[]): Box[] {
  return placed.flatMap((p) => (p.slot === 'fridge' ? (frontFloor(p) ?? []) : []));
}

/** How far a box's nearest side is from the room's walls (the outline's edges), metres. */
export function toWalls(box: Box, polygon: Vec2[]): number {
  const corners = [{ x: box.minX, z: box.minZ }, { x: box.maxX, z: box.minZ }, { x: box.maxX, z: box.maxZ }, { x: box.minX, z: box.maxZ }];
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    for (const c of corners) best = Math.min(best, closestOnSegment(c, a, b).distance);
  }
  return best;
}

/** 0.8 when a piece turned `rotation` has its width along the room's longer side, else 0. */
export function alongLength(rotation: number, room: PlanRoom): number {
  const b = polygonBounds(room.polygon);
  const wide = b.maxX - b.minX >= b.maxZ - b.minZ;
  // A piece's width runs along its right: across x when it faces ±z.
  const widthAlongX = Math.abs(Math.cos(rotation)) > 0.7;
  return widthAlongX === wide ? 0.8 : 0;
}

/** Whether a pose stands in one of these bands (what is seen straight through a doorway). */
export function inSight(pose: Pose, bands: Quad[]): boolean {
  if (bands.length === 0) return false;
  const quad = footprintQuad(pose);
  return bands.some((band) => quadsOverlap(quad, band, QUAD_TOUCH_M));
}

/** Whether a wall faces this way (within a few degrees). */
export function facesWay(facing: number, way: number): boolean {
  const turn = facing - way;
  return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.1;
}

/** How far a pose's footprint overlaps a piece's width, across the piece's facing — whether it stands in front of it. */
export function acrossOverlap(pose: Pose, piece: PlacedItem): number {
  const right = { x: Math.cos(piece.rotation), z: -Math.sin(piece.rotation) };
  const along = (p: Vec2) => (p.x - piece.position.x) * right.x + (p.z - piece.position.z) * right.z;
  const centre = along(pose.position);
  const half = (Math.abs(Math.cos(pose.rotation - piece.rotation)) * pose.size.width + Math.abs(Math.sin(pose.rotation - piece.rotation)) * pose.size.depth) / 2;
  return Math.min(centre + half, piece.size.width / 2) - Math.max(centre - half, -piece.size.width / 2);
}

/**
 * Sample positions along a wall, centre first so centred placements win ties.
 * The range runs corner to corner — pushing a wardrobe into the corner of a busy wall is a
 * perfectly good answer, and often the only one.
 */
export function sampleAlong(edge: PlanEdge, itemWidth: number): number[] {
  const margin = itemWidth / 2 / edge.length;
  if (margin >= 0.5) return [0.5];

  const lo = margin;
  const hi = 1 - margin;
  const steps = 13;
  const out = [0.5];
  for (let i = 0; i < steps; i++) {
    const t = lo + ((hi - lo) * i) / (steps - 1);
    if (Math.abs(t - 0.5) > 0.015) out.push(t);
  }
  return out.filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9);
}

/**
 * Where a piece stands hard against an end of what takes a wall's floor — a door's clear floor, a
 * piece — as positions along the wall: a stretch between two doors exactly as wide as the unit falls
 * between the evenly spaced ones (`sampleAlong`).
 */
export function flushSpots(edge: PlanEdge, width: number, depth: number, occupied: Box[]): number[] {
  const out: number[] = [];
  for (const box of occupied) {
    const corners = [{ x: box.minX, z: box.minZ }, { x: box.maxX, z: box.minZ }, { x: box.maxX, z: box.maxZ }, { x: box.minX, z: box.maxZ }];
    if (Math.min(...corners.map((c) => (c.x - edge.a.x) * edge.inward.x + (c.z - edge.a.z) * edge.inward.z)) > depth + 0.02) continue;
    const along = corners.map((c) => (c.x - edge.a.x) * edge.dir.x + (c.z - edge.a.z) * edge.dir.z);
    // Half a millimetre off it, clear of the arithmetic's own noise.
    out.push(Math.min(...along) - width / 2 - 0.0005, Math.max(...along) + width / 2 + 0.0005);
  }
  return out.map((a) => a / edge.length).filter((t) => t * edge.length >= width / 2 && (1 - t) * edge.length >= width / 2);
}

export function boxFor(pose: Pose): Box {
  // The bounding box of the turned footprint (`axisBox`, the cosine and sine as they come): exact
  // at right angles (rooms are rectilinear), and the whole of an armchair turned 45° towards the TV.
  return axisBox(pose.position, pose.size, pose.rotation, false);
}

/** The walking space an item needs in front of it. */
export function clearanceBox(pose: Pose, clearanceM: number): Box {
  const forward = { x: Math.sin(pose.rotation), z: Math.cos(pose.rotation) };
  const own = boxFor(pose);
  const centre = {
    x: pose.position.x + forward.x * (pose.size.depth / 2 + clearanceM / 2),
    z: pose.position.z + forward.z * (pose.size.depth / 2 + clearanceM / 2),
  };
  const halfX = Math.abs(forward.x) > 0.5 ? clearanceM / 2 : (own.maxX - own.minX) / 2;
  const halfZ = Math.abs(forward.z) > 0.5 ? clearanceM / 2 : (own.maxZ - own.minZ) / 2;
  return {
    minX: centre.x - halfX,
    maxX: centre.x + halfX,
    minZ: centre.z - halfZ,
    maxZ: centre.z + halfZ,
  };
}

export function boxCentre(box: Box): Vec2 {
  return { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 };
}

export function boxSize(box: Box, height: number): Size3 {
  return { width: box.maxX - box.minX, depth: box.maxZ - box.minZ, height };
}

export function inflate(box: Box, by: number): Box {
  return {
    minX: box.minX - by,
    maxX: box.maxX + by,
    minZ: box.minZ - by,
    maxZ: box.maxZ + by,
  };
}

/** The floor in the way of a piece `height` tall: all of it but what it stands under (`clearsUnder` — the strip before a towel rail hung higher than the piece). */
export function inTheWay(boxes: Box[], height: number): Box[] {
  return boxes.some((box) => box.bottom != null) ? boxes.filter((box) => !clearsUnder(box, height)) : boxes;
}

/** Two boxes reaching into each other at all (`boxesOverlap`, no tolerance: touching is none). */
export function overlaps(a: Box, b: Box): boolean {
  return boxesOverlap(a, b, 0);
}

export function overlapsAny(box: Box, boxes: Box[]): boolean {
  return boxes.some((other) => overlaps(box, other));
}

/**
 * Every corner of the footprint inside the room, not just its centre, and no wall running
 * through it (`boxInPolygon`). The corners alone stood a TV unit on the tip of a diagonal
 * partial wall, and a rug under it: all four corners were on the floor.
 */
export function fitsInRoom(pose: Pose, polygon: Vec2[]): boolean {
  return boxInPolygon(boxFor(pose), polygon);
}

/**
 * `fitsInRoom` less the outline's rounding noise (`OUTLINE_NOISE_M`, as the studio's own test takes
 * it): a piece hard in a corner comes out a hair past two of a room's four walls, so without it half
 * the corners take nothing. For the bathroom's fixtures and the wall a TV unit stands on, which need
 * those corners; the other pieces taking them too put more of them into curtains and doors' ways.
 */
export function fitsToCorner(pose: Pose, polygon: Vec2[]): boolean {
  const e = OUTLINE_NOISE_M;
  const b = boxFor(pose);
  return boxInPolygon({ minX: b.minX + e, maxX: b.maxX - e, minZ: b.minZ + e, maxZ: b.maxZ - e }, polygon);
}

export function minDistance(point: Vec2, others: Vec2[]): number {
  if (others.length === 0) return 0;
  return Math.min(...others.map((o) => Math.hypot(o.x - point.x, o.z - point.z)));
}

/** How far a point is from a box; 0 inside it. */
export function distanceToBox(point: Vec2, box: Box): number {
  const dx = Math.max(box.minX - point.x, 0, point.x - box.maxX);
  const dz = Math.max(box.minZ - point.z, 0, point.z - box.maxZ);
  return Math.hypot(dx, dz);
}

export function normalise(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.z) || 1;
  return { x: v.x / len, z: v.z / len };
}

/** Offsets spiralling out from the origin — used to nudge a blocked centre placement. */
export function spiralOffsets(maxRadius: number, step: number): Vec2[] {
  const out: Vec2[] = [{ x: 0, z: 0 }];
  for (let r = step; r <= maxRadius; r += step) {
    const points = Math.max(4, Math.round((2 * Math.PI * r) / step / 2));
    for (let i = 0; i < points; i++) {
      const angle = (i / points) * Math.PI * 2;
      out.push({ x: Math.cos(angle) * r, z: Math.sin(angle) * r });
    }
  }
  return out;
}
