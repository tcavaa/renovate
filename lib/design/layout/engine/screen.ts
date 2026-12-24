/**
 * The TV and what is before it: how high it reaches, how wide it is, the floor between it and the sofa, and
 * whether its unit stands on a real wall.
 */

import { ON_LINE_M, wallRun, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import { TV_WIDTH_PER_INCH_M, tvInchesFor, type Quad } from '@/lib/design/rules/rules';
import { pieceWall } from '../manipulate';

/** How high a TV over its unit reaches, metres: the band of the unit's wall that is kept clear of windows. */
export const TV_TOP_M = 1.5;

/** The floor between a sofa (its middle at `centre`, facing `facing`) and the wall `ahead` metres in front of its back, as wide as the sofa. */
export function viewingQuad(centre: Vec2, facing: number, width: number, depth: number, ahead: number): Quad {
  const f = { x: Math.sin(facing), z: Math.cos(facing) };
  const r = { x: f.z, z: -f.x };
  const near = depth / 2 + 0.05;
  const far = Math.max(near + 0.1, ahead - 0.45);
  const at = (u: number, v: number): Vec2 => ({ x: centre.x + r.x * u + f.x * v, z: centre.z + r.z * u + f.z * v });
  return [at(-width / 2, near), at(width / 2, near), at(width / 2, far), at(-width / 2, far)];
}

/** The ways through a room: a strip 70 cm wide from each doorway's inside point to every other's. */
export function passagePaths(doorPoints: Vec2[]): Quad[] {
  const out: Quad[] = [];
  for (let i = 0; i < doorPoints.length; i++) {
    for (let j = i + 1; j < doorPoints.length; j++) {
      const a = doorPoints[i];
      const b = doorPoints[j];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.3) continue;
      const n = { x: -(b.z - a.z) / len * 0.35, z: (b.x - a.x) / len * 0.35 };
      out.push([{ x: a.x + n.x, z: a.z + n.z }, { x: b.x + n.x, z: b.z + n.z }, { x: b.x - n.x, z: b.z - n.z }, { x: a.x - n.x, z: a.z - n.z }]);
    }
  }
  return out;
}

/** The width of a TV as large as its distance from the sofa asks (`tvInchesFor`) over this unit; the unit's own width from 4.2 m. */
export function tvWidthFor(unit: PlacedItem, placed: PlacedItem[]): number {
  const sofa = placed.find((p) => p.roomId === unit.roomId && p.slot === 'sofa');
  if (!sofa) return 0;
  const inches = tvInchesFor(Math.hypot(unit.position.x - sofa.position.x, unit.position.z - sofa.position.z));
  return Number.isFinite(inches) ? inches * TV_WIDTH_PER_INCH_M : unit.size.width;
}

/**
 * The wall a piece stands on with the whole of its back: the wall it has its back to (`pieceWall`)
 * — one of `walls`, never a room separator's open line — with its back inside that wall's length,
 * the edges that run on from it in line counted as the same wall (`wallRun`). Null for a piece
 * standing free, on a separator, or across the end of its wall.
 */
export function standingWall(piece: Pick<PlacedItem, 'position' | 'rotation' | 'size'>, room: PlanRoom, walls: PlanEdge[]): { edge: PlanEdge; gap: number } | null {
  const wall = pieceWall(piece, room);
  if (!wall || !walls.some((e) => e.index === wall.edge.index)) return null;
  const run = wallRun(wall.edge, walls);
  if (wall.along - piece.size.width / 2 < run.from - ON_LINE_M || wall.along + piece.size.width / 2 > run.to + ON_LINE_M) return null;
  return wall;
}
