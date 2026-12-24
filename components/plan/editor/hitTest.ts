/** What the pointer is over on the plan editor's sheet, whether a press takes hold of it, and the cursor that says so. */

import { beamAt, columnAt, pointElementAt, pressMoves, wallAt } from '@/lib/design/plan/drawing';
import { isLight } from '@/lib/design/technical/electrical';
import { distanceToSegment } from '@/lib/design/layout/pieceGeometry';
import { roomAtPoint } from '@/lib/design/layout/manipulate';
import { pointInPolygon, pointOnEdge, roomEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import { dividerSegments, effectiveSplit, isStudio } from '@/lib/design/plan/studio';
import type { FloorPlan, Opening, PlacedItem, PlanRoom, SurfaceFinish, Vec2 } from '@/lib/design/types';
import type { EditorTool } from '../PlanEditor';
import { HIT_PX, type Board, type Gesture, type Hover } from './board';

export function openingAt(plan: FloorPlan, world: Vec2, perPx: number): { room: PlanRoom; opening: Opening; edge: PlanEdge } | null {
  const reach = HIT_PX * perPx + plan.wallThicknessM / 2;
  let best: { room: PlanRoom; opening: Opening; edge: PlanEdge; d: number } | null = null;
  for (const room of plan.rooms) {
    const edges = roomEdges(room.polygon);
    for (const opening of room.openings) {
      const edge = edges.find((e) => e.index === opening.wallIndex);
      if (!edge) continue;
      const halfT = opening.widthM / 2 / edge.length;
      const a = pointOnEdge(edge, Math.max(0, opening.t - halfT));
      const b = pointOnEdge(edge, Math.min(1, opening.t + halfT));
      const d = distanceToSegment(world, a, b);
      if (d <= reach && (!best || d < best.d)) best = { room, opening, edge, d };
    }
  }
  return best;
}

export function itemAt(items: PlacedItem[], world: Vec2): PlacedItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const dx = world.x - item.position.x;
    const dz = world.z - item.position.z;
    const c = Math.cos(item.rotation);
    const s = Math.sin(item.rotation);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) <= item.size.width / 2 && Math.abs(lz) <= item.size.depth / 2) return item;
  }
  return null;
}

function zoneAt(finishes: SurfaceFinish[], world: Vec2): SurfaceFinish | null {
  return finishes.find((f) => f.zone && pointInPolygon(world, f.zone.polygon)) ?? null;
}

/** What of the board is under a point, topmost first; `splits` when a studio's line can be picked up. */
export function hitTest(board: Pick<Board, 'elements' | 'moves'>, world: Vec2, perPx: number, splits: boolean): Hover {
  const { plan, walls, columns, beams, technical, electrical, items, finishes, layers, selection } = board.elements;
  const { locked, roomsOnly } = board.moves;
  const slack = HIT_PX * perPx;
  if (roomsOnly) {
    const zone = layers.zones ? zoneAt(finishes, world) : null;
    if (zone?.zone) return { kind: 'zone', id: zone.zone.id, roomId: zone.roomId };
    const inside = roomAtPoint(plan.rooms, world);
    return inside ? { kind: 'room', id: inside.id } : { kind: null };
  }
  if (layers.electrical || layers.lighting) {
    const p = pointElementAt(electrical.filter((e) => (isLight(e.kind) ? layers.lighting : layers.electrical)), world, 12 * perPx);
    if (p) return { kind: 'electrical', id: p.id };
  }
  if (layers.technical) {
    const p = pointElementAt(technical, world, 14 * perPx);
    if (p) return { kind: 'technical', id: p.id };
  }
  if (layers.openings) {
    const o = openingAt(plan, world, perPx);
    if (o) return { kind: 'opening', id: o.opening.id, roomId: o.room.id };
  }
  if (layers.structure) {
    const c = columnAt(columns, world, slack);
    if (c) return { kind: 'column', id: c.id };
    const b = beamAt(beams, world, slack);
    if (b) return { kind: 'beam', id: b.id };
  }
  if (layers.walls) {
    if (selection?.kind === 'wall' && !locked) {
      const wall = walls.find((w) => w.id === selection.id);
      if (wall && [wall.a, wall.b].some((p) => Math.hypot(p.x - world.x, p.z - world.z) <= slack * 1.2)) return { kind: 'node' };
    }
    const w = wallAt(walls, world, slack);
    if (w) return { kind: 'wall', id: w.wall.id };
  }
  // A studio's dividing line comes before the furniture standing on it: it is the thing
  // a person reaches for there.
  if (splits && layers.rooms) {
    const room = plan.rooms.find((r) => isStudio(r) && dividerSegments(r).some(([a, b]) => distanceToSegment(world, a, b) <= slack));
    if (room) return { kind: 'divider', id: room.id };
  }
  if (layers.furniture) {
    const item = itemAt(items, world);
    if (item) return { kind: 'item', id: item.id };
  }
  if (layers.zones) {
    const z = zoneAt(finishes, world);
    if (z?.zone) return { kind: 'zone', id: z.zone.id, roomId: z.roomId };
  }
  const room = roomAtPoint(plan.rooms, world);
  return room ? { kind: 'room', id: room.id } : { kind: null };
}

/**
 * Whether a press on a hit takes hold of it — or only picks it, a drag from there sliding the
 * view (`pressMoves`). The cursor asks the same.
 */
export function movesOnPress(board: Pick<Board, 'elements' | 'moves'>, hit: Hover): boolean {
  const { plan, walls, items } = board.elements;
  const own =
    hit.kind === 'wall'
      ? walls.find((w) => w.id === hit.id)?.locked
      : hit.kind === 'opening'
        ? plan.rooms.find((r) => r.id === hit.roomId)?.openings.find((o) => o.id === hit.id)?.locked
        : hit.kind === 'item'
          ? items.find((i) => i.id === hit.id)?.locked
          : undefined;
  return pressMoves({ kind: hit.kind, locked: own }, board.moves);
}

export interface CursorState {
  tool: EditorTool;
  readOnly: boolean;
  /** The view is being slid by hand. */
  grabbing: boolean;
  /** A piece rides on the pointer. */
  carrying: boolean;
  hover: Hover;
  gesture: Gesture | null;
}

/** The canvas's CSS cursor. */
export function boardCursor(board: Pick<Board, 'elements' | 'moves'>, { tool, readOnly, grabbing, carrying, hover, gesture }: CursorState): string {
  const { plan } = board.elements;
  const dividerRoom = hover.kind === 'divider' ? plan.rooms.find((r) => r.id === hover.id) : undefined;
  const dividerAxis = dividerRoom ? effectiveSplit(dividerRoom).axis : null;
  // The select tool says what a press would do: slide the view over the empty sheet, move what
  // moves, only pick what this board keeps still. A board only looked at is all sheet.
  const selectCursor =
    hover.kind === null
      ? 'grab'
      : hover.kind === 'node'
        ? 'crosshair'
        : hover.kind === 'wall' || hover.kind === 'opening' || hover.kind === 'item' || hover.kind === 'column' || hover.kind === 'technical' || hover.kind === 'electrical'
          ? movesOnPress(board, hover)
            ? 'move'
            : 'pointer'
          : 'default';
  return grabbing
    ? 'grabbing'
    : gesture?.kind === 'divider-drag'
      ? gesture.split.axis === 'x'
        ? 'col-resize'
        : 'row-resize'
      : dividerAxis
        ? dividerAxis === 'x'
          ? 'col-resize'
          : 'row-resize'
        : carrying
          ? 'grabbing'
          : readOnly
            ? 'grab'
            : tool === 'select'
              ? selectCursor
              : 'crosshair';
}
