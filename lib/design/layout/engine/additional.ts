/**
 * One more piece in a room that is already laid out.
 */

import { ARCHETYPES, getArchetype, type Archetype } from '@/lib/design/products/catalog';
import { polygonBounds, roomEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import type { TechnicalAnchor } from '@/lib/design/technical/technical';
import { LAID_TO_ANOTHER } from '@/lib/design/products/kinds';
import type { Box, Pose } from './types';
import { boxFor, fitsInRoom, inTheWay, overlapsAny } from './geometry';
import { doorKeepouts } from './openings';
import { resolvePose } from './resolve';

/**
 * Finds room for one more item of `kind` among what is already placed — the user's own bed
 * for a room whose program had no bed. Same rules, same keepouts; null when it will not fit.
 */
export function placeAdditional(room: PlanRoom, kind: string, existing: PlacedItem[], size?: PlacedItem['size'], obstacles: Box[] = []): PlacedItem | null {
  return additionalPiece(room, kind, existing, size, obstacles, true);
}

/** `placeAdditional`; with `anywhere` off, only a spot the piece's own rule gives it — never the last resort of any free floor; by `anchors`, the pipes it wants, where given. */
export function additionalPiece(room: PlanRoom, kind: string, existing: PlacedItem[], size: PlacedItem['size'] | undefined, obstacles: Box[], anywhere: boolean, anchors: TechnicalAnchor[] = []): PlacedItem | null {
  const registered = getArchetype(kind);
  if (!registered) return null;
  // The spot is found for the real product when its size is known, not for the archetype's
  // typical one: a 1.9 m cabinet dropped where a 1 m one fits overlapped its neighbours and
  // came up red the moment it landed. Runs and rugs keep being sized to the room.
  const exact = !!size && registered.placement.type !== 'wall-run' && !LAID_TO_ANOTHER.has(registered.slot);
  const archetype = exact ? { ...registered, size: size! } : registered;
  const edges = roomEdges(room.polygon);
  if (edges.length === 0) return null;

  const placed = existing.filter((i) => i.roomId === room.id);
  const occupied: Box[] = [
    ...doorKeepouts(room, edges),
    ...inTheWay(obstacles, archetype.size.height),
    ...placed
      .filter((i) => !ARCHETYPES[i.kind]?.ghost)
      .map((i) => boxFor({ position: i.position, rotation: i.rotation, size: i.size, elevationM: i.elevationM })),
  ];
  const index = placed.filter((i) => i.kind === kind).length;
  const pose = resolvePose(archetype, index, room, edges, placed, occupied, { exact, anchors }) ?? (anywhere ? placeAnywhere(archetype, room, edges, occupied) : null);
  if (!pose) return null;
  return {
    id: `${room.id}-${kind}-extra-${index}`,
    roomId: room.id,
    slot: archetype.slot,
    kind,
    position: pose.position,
    rotation: pose.rotation,
    elevationM: pose.elevationM,
    size: pose.size,
    product: null,
  };
}

/**
 * Any free floor at all, for a piece the wall rules could not seat. A grid over the room in
 * both orientations; the spot nearest a wall wins and turns to face into the room, the middle
 * of the floor is the last resort. Explicit adds only — the initial layout has taste, this
 * has patience — and it never returns a spot that overlaps anything, so an add that does land
 * is a valid placement, not a red one.
 */
function placeAnywhere(archetype: Archetype, room: PlanRoom, edges: PlanEdge[], occupied: Box[]): Pose | null {
  const { width, depth } = archetype.size;
  const bounds = polygonBounds(room.polygon);
  const step = 0.1;
  const margin = 0.02;
  let best: { pose: Pose; score: number } | null = null;

  for (const rotation of [0, Math.PI / 2]) {
    const sideways = rotation !== 0;
    const halfX = (sideways ? depth : width) / 2;
    const halfZ = (sideways ? width : depth) / 2;
    for (let x = bounds.minX + halfX + margin; x <= bounds.maxX - halfX - margin + 1e-9; x += step) {
      for (let z = bounds.minZ + halfZ + margin; z <= bounds.maxZ - halfZ - margin + 1e-9; z += step) {
        const pose: Pose = { position: { x, z }, rotation, size: archetype.size, elevationM: 0 };
        if (!fitsInRoom(pose, room.polygon)) continue;
        if (overlapsAny(boxFor(pose), occupied)) continue;

        // Distance from the item's back to the nearest wall it is parallel to.
        let nearest: { edge: PlanEdge; gap: number } | null = null;
        for (const edge of edges) {
          const parallel = Math.abs(Math.abs(Math.sin(edge.facing)) - Math.abs(Math.sin(rotation))) < 1e-6;
          if (!parallel) continue;
          const toItem = { x: pose.position.x - edge.a.x, z: pose.position.z - edge.a.z };
          const gap = toItem.x * edge.inward.x + toItem.z * edge.inward.z - depth / 2;
          if (gap < -1e-6) continue;
          if (!nearest || gap < nearest.gap) nearest = { edge, gap };
        }
        const score = -(nearest?.gap ?? 100);
        if (!best || score > best.score) {
          // Against a wall the piece turns its back to it, like everything the layout places.
          const facing = nearest && nearest.gap < 0.3 ? nearest.edge.facing : rotation;
          best = { pose: { ...pose, rotation: facing }, score };
        }
      }
    }
  }

  return best?.pose ?? null;
}
