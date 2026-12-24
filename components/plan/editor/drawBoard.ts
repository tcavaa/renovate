/**
 * The plan editor's sheet, drawn: every layer in the order it lies, then what the tool in hand is
 * about to do. It reads one snapshot of the board (`BoardScene`) and keeps nothing; the
 * strokes themselves are `../draw`'s, shared with the PDF.
 */

import type { useLocale, useT } from '@/lib/i18n/client';
import { roomTypeLabel } from '@/lib/i18n/labels';
import { archetypeLabel } from '@/lib/design/products/catalog';
import type { SnapGuide } from '@/lib/design/plan/drawing';
import { DEFAULT_SECTION_WIDTH_M, radiatorSections, radiatorWallSpot } from '@/lib/design/technical/radiators';
import { isLight } from '@/lib/design/technical/electrical';
import { railingClash } from '@/lib/design/plan/openings';
import { pointOnEdge, roomEdges } from '@/lib/design/plan/planGeometry';
import { wallNormal } from '@/lib/design/plan/walls';
import { cellPolygon, patchSpans, type PaintTarget } from '@/lib/design/finishes/paint';
import type { Opening, PlacedItem, SurfaceFinish, TechnicalKind, Vec2, Wall } from '@/lib/design/types';
import { drawBaseFinishes, drawBeam, drawColumn, drawDraftRect, drawDraftWall, drawElectrical, drawFurniture, drawGhostPoint, drawGrid, drawGuides, drawMeasure, drawNodeHandles, drawOpening, drawOpeningOffsets, drawOuterDimensions, drawPaintedCell, drawRadiatorBody, drawRoom, drawRoomGhost, drawShowerGlass, drawTechnical, drawWall, drawWallBand, drawWallGhost, drawWallLength, drawZone, isInteriorWall, LabelSpace, roomLabelBoxes, toScreen, wallLengthPlace, type DimensionChains, type LabelBox, type Transform } from '../draw';
import { EDITOR, ELECTRICAL_COLOR, TECHNICAL_COLOR } from '../palette';
import type { EditorTool } from '../PlanEditor';
import type { BoardElements, DraftRailing, DraftRun, Gesture, GhostOpening, Hover } from './board';
import { normaliseRect, type CarryPose } from './geometry';

/** Everything one frame of the board is drawn from. */
export interface BoardScene extends BoardElements {
  selectedRoomId: string | null;
  selectedItemId: string | null;
  selectedRoomPart: 0 | 1 | null;
  locked: boolean;
  /** How far each wall's body runs past its ends to close its corners. */
  wallExtensions: Map<string, { a: number; b: number }>;
  /** A black frame's partitions still to build; null on a board that does not tell them apart. */
  toBuildWalls: Set<string> | null;
  dimensionChains: DimensionChains | null;
  tool: EditorTool;
  wallThicknessM: number;
  technicalKind: TechnicalKind;
  /** The piece on the pointer, and where it would land. */
  carried: PlacedItem | null;
  carryPose: CarryPose | null;
  gesture: Gesture | null;
  hover: Hover;
  pointerWorld: Vec2 | null;
  guides: SnapGuide[];
  draftWall: DraftRun | null;
  draftBeam: DraftRun | null;
  draftRailing: DraftRailing | null;
  ghostOpening: GhostOpening | null;
  paintHover: PaintTarget | null;
  t: ReturnType<typeof useT>;
  locale: ReturnType<typeof useLocale>;
}

export function drawBoard(canvas: HTMLCanvasElement, tr: Transform, scene: BoardScene): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // The view transform, readable from outside (tests, devtools): metres → CSS pixels.
  canvas.dataset.scale = String(tr.scale);
  canvas.dataset.offsetX = String(tr.offsetX);
  canvas.dataset.offsetY = String(tr.offsetY);
  drawGrid(ctx, tr, width, height);

  const { space, innerLengths } = placeLabels(ctx, tr, scene);
  drawRooms(ctx, tr, scene, space);
  drawFloorFinishes(ctx, tr, scene);
  drawItems(ctx, tr, scene);
  drawWalls(ctx, tr, scene, innerLengths);
  drawWallFinishes(ctx, tr, scene);
  drawOpenings(ctx, tr, scene);
  drawDraftRailing(ctx, tr, scene);
  drawStructure(ctx, tr, scene);
  drawPoints(ctx, tr, scene);
  drawToolPreview(ctx, tr, scene);
  drawRoomDrag(ctx, tr, scene);
  if (scene.guides.length > 0) drawGuides(ctx, tr, scene.guides, width, height);
  // The sizes of the flat, chained along each side outside the walls.
  if (scene.dimensionChains) drawOuterDimensions(ctx, tr, scene.dimensionChains, scene.t.units.m);
}

/**
 * Where the labels go, decided before anything is drawn: the rooms' names keep their middles,
 * the inner walls' lengths keep off them, and the rooms' edges keep off both.
 */
function placeLabels(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): { space: LabelSpace; innerLengths: Map<string, LabelBox | null> } {
  const { plan, walls, layers, gesture, t } = scene;
  const space = new LabelSpace();
  if (layers.rooms && layers.labels) for (const room of plan.rooms) for (const box of roomLabelBoxes(ctx, tr, room, { unitM2: t.units.m2, typeLabel: (type) => roomTypeLabel(t, type) })) space.take(box);
  const innerLengths = new Map<string, LabelBox | null>();
  if (layers.walls && layers.dimensions && !gesture) for (const wall of walls) if (!wall.separator && isInteriorWall(wall, plan.rooms)) innerLengths.set(wall.id, wallLengthPlace(ctx, tr, wall, t.units.m, space));
  return { space, innerLengths };
}

/** The rooms: floors, names, sizes. */
function drawRooms(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene, space: LabelSpace): void {
  const { plan, layers, selection, selectedRoomId, selectedRoomPart, hover, gesture, t } = scene;
  if (layers.rooms) {
    for (const planRoom of plan.rooms) {
      // A studio whose line is being dragged is drawn where the line is now, areas and all.
      const room = gesture?.kind === 'divider-drag' && gesture.room.id === planRoom.id ? { ...planRoom, split: gesture.split } : planRoom;
      const selected = room.id === selectedRoomId || (selection?.kind === 'room' && selection.id === room.id);
      drawRoom(ctx, tr, room, {
        selected,
        hovered: (hover.kind === 'room' || hover.kind === 'divider') && hover.id === room.id,
        labels: layers.labels,
        dimensions: layers.dimensions,
        unitM: t.units.m,
        space,
        unitM2: t.units.m2,
        activePart: selected ? selectedRoomPart : null,
        typeLabel: (type) => roomTypeLabel(t, type),
      });
    }
  }
}

/** Everything laid on the floors, under the furniture and the walls. */
function drawFloorFinishes(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { plan, finishes, layers, selection, hover, paintHover } = scene;
  // The finishes chosen for whole rooms — a floor in its product's colour, the walls as a
  // band — under the zones, tiles and strips painted on top of them.
  if (layers.zones) drawBaseFinishes(ctx, tr, plan, finishes);

  // Zones, drawn over the floor and under the walls.
  if (layers.zones) {
    for (const finish of finishes) {
      if (!finish.zone) continue;
      drawZone(ctx, tr, finish.zone, finish.product?.colorHex ?? finish.colorHex ?? null, {
        selected: selection?.kind === 'zone' && selection.id === finish.zone.id,
        hovered: hover.kind === 'zone' && hover.id === finish.zone.id,
      });
    }
  }

  // Floor tiles painted one at a time, and the one under the brush.
  if (layers.zones) {
    for (const finish of finishes) {
      if (!finish.cells || finish.surface !== 'floor') continue;
      const room = plan.rooms.find((r) => r.id === finish.roomId);
      if (!room) continue;
      for (const cell of finish.cells) drawPaintedCell(ctx, tr, cellPolygon(room, cell), finish.product?.colorHex ?? finish.colorHex ?? null);
    }
  }
  if (paintHover?.surface === 'floor') {
    const room = plan.rooms.find((r) => r.id === paintHover.roomId);
    if (room) drawPaintedCell(ctx, tr, cellPolygon(room, paintHover.cell), null, { preview: true });
  }
}

/** Furniture footprints; the piece on the pointer where it would land, over everything. */
function drawItems(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { plan, items, layers, selectedItemId, hover, gesture, carried, carryPose, locale } = scene;
  if (layers.furniture) {
    for (const item of items) {
      if (carried && item.id === carried.id) continue;
      const dragging = gesture?.kind === 'item-drag' && gesture.item.id === item.id;
      const live = dragging ? { ...item, position: gesture.position } : item;
      drawFurniture(ctx, tr, live, archetypeLabel(item.kind, locale), {
        selected: item.id === selectedItemId,
        hovered: hover.kind === 'item' && hover.id === item.id,
        invalid: dragging && !gesture.valid,
      });
      // A shower's tray and glass, round the column that stands in it.
      const itemRoom = live.areaM ? plan.rooms.find((r) => r.id === live.roomId) : undefined;
      if (itemRoom) drawShowerGlass(ctx, tr, live, itemRoom, { selected: item.id === selectedItemId });
    }
    if (carried && carryPose) {
      drawFurniture(ctx, tr, { ...carried, position: carryPose.position, rotation: carryPose.rotation }, archetypeLabel(carried.kind, locale), { carried: true, invalid: !carryPose.valid });
    }
  }
}

/**
 * Walls, with the one being dragged shown where it would land. The one in hand —
 * selected, hovered, dragged sideways or stretched by an end — carries its length on a
 * plate, live, so the number changes under the pointer instead of after the fact.
 */
function drawWalls(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene, innerLengths: Map<string, LabelBox | null>): void {
  const { walls, layers, selection, locked, hover, gesture, wallExtensions, toBuildWalls, t } = scene;
  if (layers.walls) {
    const measured: Array<{ wall: Pick<Wall, 'a' | 'b'>; extra?: string }> = [];
    const inner: Wall[] = [];
    // Room separators first: where one meets a wall, the wall is drawn over its end.
    for (const wall of [...walls.filter((w) => w.separator), ...walls.filter((w) => !w.separator)]) {
      let live = wall;
      if (gesture?.kind === 'wall-drag' && gesture.wall.id === wall.id) {
        const n = wallNormal(wall);
        live = { ...wall, a: { x: wall.a.x + n.x * gesture.distance, z: wall.a.z + n.z * gesture.distance }, b: { x: wall.b.x + n.x * gesture.distance, z: wall.b.z + n.z * gesture.distance } };
      }
      if (gesture?.kind === 'node-drag' && (!gesture.alone || gesture.wallId === wall.id)) {
        const near = (p: Vec2) => Math.hypot(p.x - gesture.from.x, p.z - gesture.from.z) < 0.02;
        // Only the walls with an end on the corner being dragged move — and only they carry a length plate.
        if (near(wall.a) || near(wall.b)) live = { ...live, a: near(wall.a) ? gesture.to : live.a, b: near(wall.b) ? gesture.to : live.b };
      }
      const isSelected = selection?.kind === 'wall' && (selection.id === wall.id || !!selection.ids?.includes(wall.id));
      const extension = live === wall ? wallExtensions.get(wall.id) : undefined;
      drawWall(ctx, tr, live, {
        selected: isSelected,
        hovered: hover.kind === 'wall' && hover.id === wall.id,
        locked: locked || wall.locked,
        byOrigin: layers.origins,
        toBuild: !!toBuildWalls?.has(wall.id),
        extendA: extension?.a,
        extendB: extension?.b,
      });
      if (gesture?.kind === 'wall-drag' && gesture.wall.id === wall.id) measured.push({ wall: live, extra: `${gesture.distance >= 0 ? '+' : ''}${gesture.distance.toFixed(2)} ${t.units.m}` });
      else if (gesture?.kind === 'node-drag' && live !== wall) measured.push({ wall: live });
      else if (!gesture && layers.dimensions && (isSelected || (hover.kind === 'wall' && hover.id === wall.id))) measured.push({ wall: live });
      // A wall inside the flat always shows its length — the outside chains measure only the outline (the rulebook, P-1).
      else if (innerLengths.get(wall.id)) inner.push(wall);
    }
    for (const wall of inner) {
      const at = innerLengths.get(wall.id)!;
      drawMeasure(ctx, at.x, at.y, `${Math.hypot(wall.b.x - wall.a.x, wall.b.z - wall.a.z).toFixed(2)} ${t.units.m}`, EDITOR.label);
    }
    if (selection?.kind === 'wall' && !locked) {
      const wall = walls.find((w) => w.id === selection.id);
      if (wall) drawNodeHandles(ctx, tr, wall);
    }
    for (const m of measured) drawWallLength(ctx, tr, m.wall, t.units.m, m.extra);
  }
}

/**
 * Walls with a finish of their own — the whole wall, or metre-wide strips of it — as a
 * band of that finish along the inside of the room.
 */
function drawWallFinishes(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { plan, finishes, layers, paintHover } = scene;
  if (layers.zones) {
    // In the order they lie on the wall — the whole wall, then strips, then the square
    // metres painted over them — not the order they happen to be stored in: a square joins
    // its product's finish wherever that sits in the list, which can be before the strip
    // it was painted on.
    const layer = (f: SurfaceFinish) => (f.cells ? 2 : f.span ? 1 : 0);
    for (const finish of [...finishes].sort((a, b) => layer(a) - layer(b))) {
      if (finish.surface !== 'wall' || finish.wallIndex == null) continue;
      const room = plan.rooms.find((r) => r.id === finish.roomId);
      const edge = room ? roomEdges(room.polygon).find((e) => e.index === finish.wallIndex) : null;
      if (!edge || !room) continue;
      const color = finish.product?.colorHex ?? finish.colorHex ?? null;
      // A patch is a square metre at some height; a plan has no height, so the band shows
      // which stretch of the wall has been painted and the 3D view shows how much of it.
      if (finish.cells) {
        for (const patch of finish.cells) {
          const { along } = patchSpans(edge, room.heightM, patch);
          drawWallBand(ctx, tr, edge, along.from, Math.min(edge.length, along.to), color);
        }
        continue;
      }
      drawWallBand(ctx, tr, edge, finish.span?.from ?? 0, Math.min(edge.length, finish.span?.to ?? edge.length), color);
    }
  }
  if (paintHover?.surface === 'wall') {
    const room = plan.rooms.find((r) => r.id === paintHover.roomId);
    const edge = room ? roomEdges(room.polygon).find((e) => e.index === paintHover.wallIndex) : null;
    if (edge) drawWallBand(ctx, tr, edge, paintHover.span.from, paintHover.span.to, null, { preview: true });
  }
}

/** Doors and windows, and the one being placed or dragged. */
function drawOpenings(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { plan, layers, selection, hover, ghostOpening, t } = scene;
  if (layers.openings) {
    for (const room of plan.rooms) {
      for (const opening of room.openings) {
        if (ghostOpening?.openingId === opening.id) continue;
        drawOpening(ctx, tr, room, opening, plan.wallThicknessM, {
          selected: selection?.kind === 'opening' && selection.id === opening.id,
          hovered: hover.kind === 'opening' && hover.id === opening.id,
        });
      }
    }
    // The selected window's or door's distances to its wall's ends, or the one being placed (P-3).
    const offsetsOf = ghostOpening
      ? { edge: ghostOpening.edge, t: ghostOpening.t, widthM: ghostOpening.widthM }
      : selection?.kind === 'opening'
        ? (() => {
            const room = plan.rooms.find((r) => r.openings.some((o) => o.id === selection.id));
            const opening = room?.openings.find((o) => o.id === selection.id);
            const edge = room && opening ? roomEdges(room.polygon).find((e) => e.index === opening.wallIndex) : undefined;
            return edge && opening ? { edge, t: opening.t, widthM: opening.widthM } : null;
          })()
        : null;
    if (offsetsOf && layers.dimensions) drawOpeningOffsets(ctx, tr, offsetsOf.edge, offsetsOf.t, offsetsOf.widthM, t.units.m);
    if (ghostOpening) {
      const preview: Opening = { id: 'ghost', kind: ghostOpening.kind, wallIndex: ghostOpening.edge.index, t: ghostOpening.t, widthM: ghostOpening.widthM, heightM: 2, sillM: 0, roomId: ghostOpening.room.id, exterior: false };
      // Red over a railing's stretch (or, a railing dragged, over a door or window): it will not go there.
      const clash = railingClash(ghostOpening.room, { ...preview, id: ghostOpening.openingId ?? undefined }, ghostOpening.t, ghostOpening.edge.length);
      drawOpening(ctx, tr, ghostOpening.room, preview, plan.wallThicknessM, { selected: !clash, invalid: clash, alpha: ghostOpening.faded ? 0.3 : 0.85, dashed: !ghostOpening.openingId });
    }
  }
}

/**
 * The railing being drawn: from where it was started to the pointer, with its length on a
 * plate; before the first press, the spot on the wall it would start from. Red where no
 * railing may stand.
 */
function drawDraftRailing(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { plan, draftRailing, t } = scene;
  if (draftRailing) {
    const { room, edge, from, to, valid } = draftRailing;
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    if (hi - lo > 0.01) {
      const preview: Opening = { id: 'ghost-railing', kind: 'railing', wallIndex: edge.index, t: (lo + hi) / 2 / edge.length, widthM: hi - lo, heightM: 1, sillM: 0, roomId: room.id, exterior: true };
      drawOpening(ctx, tr, room, preview, plan.wallThicknessM, { selected: valid, invalid: !valid, alpha: 0.9, dashed: true });
      const mid = pointOnEdge(edge, (lo + hi) / 2 / edge.length);
      const at = toScreen(tr, { x: mid.x + edge.inward.x * 0.35, z: mid.z + edge.inward.z * 0.35 });
      drawMeasure(ctx, at.x, at.y, `${(hi - lo).toFixed(2)} ${t.units.m}`, valid ? EDITOR.railing : EDITOR.invalid);
    }
    drawGhostPoint(ctx, tr, pointOnEdge(edge, from / edge.length), valid ? EDITOR.railing : EDITOR.invalid);
  }
}

/** Columns and beams. */
function drawStructure(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { columns, beams, layers, selection, hover, gesture } = scene;
  if (layers.structure) {
    for (const column of columns) {
      const live = gesture?.kind === 'point-drag' && gesture.what === 'column' && gesture.id === column.id ? { ...column, position: gesture.position } : column;
      drawColumn(ctx, tr, live, { selected: selection?.kind === 'column' && selection.id === column.id, hovered: hover.kind === 'column' && hover.id === column.id });
    }
    for (const beam of beams) drawBeam(ctx, tr, beam, { selected: selection?.kind === 'beam' && selection.id === beam.id, hovered: hover.kind === 'beam' && hover.id === beam.id });
  }
}

/** Technical and electrical points. */
function drawPoints(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { plan, technical, electrical, layers, selection, hover, gesture } = scene;
  if (layers.technical) {
    for (const point of technical) {
      const live = gesture?.kind === 'point-drag' && gesture.what === 'technical' && gesture.id === point.id ? { ...point, position: gesture.position } : point;
      const selectedPoint = selection?.kind === 'technical' && selection.id === point.id;
      // A radiator is drawn as it hangs, along its wall, under its disc.
      if (live.kind === 'radiator') {
        const spot = radiatorWallSpot(plan, live);
        if (spot) {
          const length = radiatorSections(plan, live) * (live.radiator?.sectionWidthM ?? DEFAULT_SECTION_WIDTH_M);
          const from = Math.max(0, spot.s - length / 2);
          const to = Math.min(spot.edge.length, spot.s + length / 2);
          const at = (d: number) => ({ x: spot.edge.a.x + spot.edge.dir.x * d, z: spot.edge.a.z + spot.edge.dir.z * d });
          drawRadiatorBody(ctx, tr, { a: at(from), b: at(to), inward: spot.edge.inward, depthM: live.radiator?.depthM ?? 0.1 }, { selected: selectedPoint });
        }
      }
      drawTechnical(ctx, tr, live, { selected: selectedPoint, hovered: hover.kind === 'technical' && hover.id === point.id });
    }
  }
  if (layers.electrical || layers.lighting) {
    for (const point of electrical) {
      if (!(isLight(point.kind) ? layers.lighting : layers.electrical)) continue;
      const live = gesture?.kind === 'point-drag' && gesture.what === 'electrical' && gesture.id === point.id ? { ...point, position: gesture.position } : point;
      drawElectrical(ctx, tr, live, { selected: selection?.kind === 'electrical' && selection.id === point.id, hovered: hover.kind === 'electrical' && hover.id === point.id });
    }
  }
}

/** What the tool in hand is about to do. */
function drawToolPreview(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { tool, wallThicknessM, technicalKind, draftWall, draftBeam, pointerWorld, gesture, t } = scene;
  if (draftWall) drawDraftWall(ctx, tr, draftWall.anchor, draftWall.current, tool === 'divider' ? 0 : wallThicknessM, t.units.m, { dashed: tool === 'divider' });
  if (draftBeam) drawDraftWall(ctx, tr, draftBeam.anchor, draftBeam.current, 0.25, t.units.m);
  if (gesture?.kind === 'rect') {
    const rect = gesture.snapped ?? normaliseRect(gesture.start, gesture.current);
    drawDraftRect(ctx, tr, rect, t.units.m, t.units.m2, gesture.overlaps ? EDITOR.invalid : tool === 'zone' ? EDITOR.zone : EDITOR.selected);
  }
  if (pointerWorld && (tool === 'column' || tool === 'technical' || tool === 'electrical')) {
    const color = tool === 'column' ? EDITOR.column : tool === 'technical' ? TECHNICAL_COLOR[technicalKind] : ELECTRICAL_COLOR.socket;
    drawGhostPoint(ctx, tr, pointerWorld, color);
  }
}

/** The rooms being dragged as outlines at their new place, with how far they have travelled on a plate beside the pointer. */
function drawRoomDrag(ctx: CanvasRenderingContext2D, tr: Transform, scene: BoardScene): void {
  const { plan, pointerWorld, gesture, t } = scene;
  if (gesture?.kind === 'room-drag') {
    const tint = gesture.overlaps ? EDITOR.invalid : EDITOR.selected;
    for (const id of gesture.roomIds) {
      const room = plan.rooms.find((r) => r.id === id);
      if (room) drawRoomGhost(ctx, tr, room.polygon, gesture.delta, tint);
    }
    // The walls are what snaps, so the walls are what is shown arriving: the room's floor
    // stops half a thickness short of the line its wall lands on.
    if (gesture.moved) for (const wall of gesture.moving) drawWallGhost(ctx, tr, wall, gesture.delta, tint);
    if (pointerWorld) {
      const at = toScreen(tr, pointerWorld);
      drawMeasure(ctx, at.x, at.y - 22, `${gesture.delta.x >= 0 ? '+' : ''}${gesture.delta.x.toFixed(2)} · ${gesture.delta.z >= 0 ? '+' : ''}${gesture.delta.z.toFixed(2)} ${t.units.m}`, tint);
    }
  }
}
