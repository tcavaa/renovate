/**
 * Whether a piece on a wall is on that wall: inside its two ends, under the ceiling and across no
 * door, window or archway. What hangs has no floor to fit on, so the tests of what stands
 * (`placeFitting`'s, `out_of_room`) never read it: a print 1.5 m wide was hung on a 60 cm pier, half
 * of it through the next room's wall. Pure.
 */

import { getArchetype } from '@/lib/design/products/catalog';
import { pieceWall } from './manipulate';
import { roomEdges, wallRun, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';

/** What is wrong with where a piece hangs. */
export type HangFault = 'past_wall' | 'through_ceiling' | 'across_opening';

/** How far a hung piece may reach past an end, the ceiling or an opening's edge and still only touch it, metres. */
const HANG_TOUCH_M = 0.01;
/** A piece with its back this close to a wall is on it: a tap on a vanity's deck, further off, is not. */
const ON_WALL_M = 0.05;

type Hung = Pick<PlacedItem, 'kind' | 'position' | 'rotation' | 'size' | 'elevationM'>;

/** The wall a piece hangs on, where its middle is along it, and the wall's two ends — the edges in line with it counted as one wall (`wallRun`). Null on no wall. */
export function hangingWall(item: Hung, room: PlanRoom): { edge: PlanEdge; along: number; from: number; to: number } | null {
  const wall = pieceWall(item, room, ON_WALL_M);
  if (!wall) return null;
  const run = wallRun(wall.edge, roomEdges(room.polygon));
  return { edge: wall.edge, along: wall.along, from: run.from, to: run.to };
}

/** What is wrong with where a piece on a wall hangs; null for one that hangs right, or on no wall. */
export function hangFault(item: Hung, room: PlanRoom): HangFault | null {
  // A bath's mixer is placed off the bath, and hangs on the wall all the same when it is a wall mixer.
  if (getArchetype(item.kind)?.placement.type !== 'wall-mounted' && !(item.kind === 'bath_mixer' && item.elevationM >= 0.05)) return null;
  const wall = hangingWall(item, room);
  if (!wall) return null;
  const from = wall.along - item.size.width / 2;
  const to = wall.along + item.size.width / 2;
  if (from < wall.from - HANG_TOUCH_M || to > wall.to + HANG_TOUCH_M) return 'past_wall';
  const top = item.elevationM + item.size.height;
  if (top > room.heightM + HANG_TOUCH_M) return 'through_ceiling';
  const edges = roomEdges(room.polygon);
  const run = new Set(wallRun(wall.edge, edges).edges.map((e) => e.index));
  const across = room.openings.some((o) => {
    if (!run.has(o.wallIndex) || top <= o.sillM + HANG_TOUCH_M || item.elevationM >= o.sillM + o.heightM - HANG_TOUCH_M) return false;
    const edge = edges.find((e) => e.index === o.wallIndex)!;
    const start = (edge.a.x - wall.edge.a.x) * wall.edge.dir.x + (edge.a.z - wall.edge.a.z) * wall.edge.dir.z;
    const middle = start + o.t * edge.length;
    return from < middle + o.widthM / 2 - HANG_TOUCH_M && to > middle - o.widthM / 2 + HANG_TOUCH_M;
  });
  return across ? 'across_opening' : null;
}
