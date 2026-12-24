/**
 * Turns parsed pixel regions into a metric `FloorPlan`, and provides the geometry the
 * layout engine and the 3D scene builder work against: edges, inward normals, wall segments,
 * doors and windows.
 *
 * Convention: the plan lies in the XZ plane, Y is up (Three.js). Polygons are stored
 * **counter-clockwise** (positive shoelace area), so the room interior is always to the
 * *left* of each directed edge and the inward normal of edge (dx, dz) is (-dz, dx).
 */

import { OPENING_DEFAULTS } from './openingDefaults';
import { doorWidthFor } from '@/lib/design/rules/rules';
import { round2 } from '@/lib/round';
import type { Room, RoomPart, RoomType } from '@/lib/calculator/types';
import { DEFAULT_CEILING_M, WATER_ROOM_TYPES } from '@/lib/calculator/constants';
import { effectiveSplit, partAt, roomPartsFor } from './studio';
import { roomTypeName, withRoomNames } from './roomNames';
import type {
  FloorPlan,
  Opening,
  ParsedRegion,
  ParseResult,
  PlanRoom,
  Vec2,
} from '@/lib/design/types';

export const DEFAULT_WALL_THICKNESS_M = 0.12;

// ---------------------------------------------------------------------------
// Polygon basics
// ---------------------------------------------------------------------------

export function signedArea(polygon: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

export function polygonAreaM2(polygon: Vec2[]): number {
  return Math.abs(signedArea(polygon));
}

export function polygonPerimeterM(polygon: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    sum += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return sum;
}

/** Each edge's length, to the centimetre, in the polygon's own order: edge i runs from point i to the next — a room's walls by `wallIndex`. */
export function edgeLengthsM(polygon: Vec2[]): number[] {
  return polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    return round2(Math.hypot(b.x - a.x, b.z - a.z));
  });
}

/** Rewinds a polygon counter-clockwise so interior-is-left holds. */
export function toCounterClockwise(polygon: Vec2[]): Vec2[] {
  return signedArea(polygon) < 0 ? [...polygon].reverse() : [...polygon];
}

export function polygonBounds(polygon: Vec2[]) {
  const xs = polygon.map((p) => p.x);
  const zs = polygon.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  return { minX, maxX, minZ, maxZ, width: maxX - minX, depth: maxZ - minZ };
}

export function polygonCentroid(polygon: Vec2[]): Vec2 {
  const a = signedArea(polygon);
  if (Math.abs(a) < 1e-9) {
    const b = polygonBounds(polygon);
    return { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    const q = polygon[(i + 1) % polygon.length];
    const cross = p.x * q.z - q.x * p.z;
    cx += (p.x + q.x) * cross;
    cz += (p.z + q.z) * cross;
  }
  return { x: cx / (6 * a), z: cz / (6 * a) };
}

export function pointInPolygon(point: Vec2, polygon: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const intersects =
      a.z > point.z !== b.z > point.z &&
      point.x < ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------------------
// Edges
// ---------------------------------------------------------------------------

export interface PlanEdge {
  index: number;
  a: Vec2;
  b: Vec2;
  length: number;
  /** Unit vector along the edge, a → b. */
  dir: Vec2;
  /** Unit vector pointing into the room. */
  inward: Vec2;
  /** 'x' when the wall runs east-west, 'z' when it runs north-south. */
  axis: 'x' | 'z';
  /** Yaw for an object standing against this wall and facing into the room. */
  facing: number;
}

export function roomEdges(polygon: Vec2[]): PlanEdge[] {
  const edges: PlanEdge[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) continue;
    const dir = { x: dx / length, z: dz / length };
    const inward = { x: -dir.z, z: dir.x };
    edges.push({
      index: i,
      a,
      b,
      length,
      dir,
      inward,
      axis: Math.abs(dx) >= Math.abs(dz) ? 'x' : 'z',
      facing: Math.atan2(inward.x, inward.z),
    });
  }
  return edges;
}

/**
 * Whether a room's edge lies on a room separator (`PlanRoom.open`): open onto the next room,
 * no wall there — nothing measured, finished, fitted or hung on it.
 */
export function isOpenEdge(room: Pick<PlanRoom, 'open'>, index: number): boolean {
  return !!room.open?.includes(index);
}

/** A room's edges that are walls: all of them but the ones on a room separator. */
export function wallEdges(room: Pick<PlanRoom, 'polygon' | 'open'>): PlanEdge[] {
  const edges = roomEdges(room.polygon);
  return room.open?.length ? edges.filter((e) => !room.open!.includes(e.index)) : edges;
}

/** How far off a line a point may lie and still be on it, metres. */
export const ON_LINE_M = 1e-3;

/**
 * How far onto a window a piece may reach and not stand across it, metres (`blocksWindow`) — and so
 * the shortest stretch of an opening that is an opening at all to a room that has only that stretch
 * of it (a studio's half, `partRoom`).
 */
export const ONTO_WINDOW_M = 0.05;

/**
 * The wall an edge is part of: with it, the edges among `edges` that run on from it in line, end
 * to end. One wall may be drawn as two edges (a jog that was straightened, a corner of the next
 * room meeting it) and is still one wall to stand or hang a piece on. `from`…`to` is the whole
 * stretch in metres along `edge`'s own direction, 0 at its first corner. Hand it the walls only
 * (`wallEdges`) and a room separator's open line never carries a wall on.
 */
export function wallRun(edge: PlanEdge, edges: readonly PlanEdge[]): { from: number; to: number; edges: PlanEdge[] } {
  const at = (along: number): Vec2 => ({ x: edge.a.x + edge.dir.x * along, z: edge.a.z + edge.dir.z * along });
  const joins = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.z - q.z) < ON_LINE_M;
  const inLine = (e: PlanEdge) => e.dir.x * edge.dir.x + e.dir.z * edge.dir.z > 0 && offLine(edge, e.a) < ON_LINE_M && offLine(edge, e.b) < ON_LINE_M;
  const run = [edge];
  let from = 0;
  let to = edge.length;
  for (let grew = true; grew; ) {
    grew = false;
    for (const e of edges) {
      if (run.some((r) => r.index === e.index) || !inLine(e)) continue;
      if (joins(e.a, at(to))) {
        run.push(e);
        to += e.length;
        grew = true;
      } else if (joins(e.b, at(from))) {
        run.unshift(e);
        from -= e.length;
        grew = true;
      }
    }
  }
  return { from, to, edges: run };
}

/** An axis-aligned box in the ground plane: a piece's footprint, a layout slot. */
export interface GroundBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** How far into a wall a box may reach and still only touch it, metres: standing flush is not standing in it. */
const TOUCH_M = 0.005;

/** Whether any part of the segment a–b lies inside the box, its sides not counted (Liang–Barsky). */
function segmentEntersBox(a: Vec2, b: Vec2, box: GroundBox): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  let t0 = 0;
  let t1 = 1;
  // Each side of the box as p·t < q: where along the segment it is on the inside of that side.
  const sides: Array<[number, number]> = [
    [-dx, a.x - box.minX],
    [dx, box.maxX - a.x],
    [-dz, a.z - box.minZ],
    [dz, box.maxZ - a.z],
  ];
  for (const [p, q] of sides) {
    if (Math.abs(p) < 1e-12) {
      if (q <= 0) return false;
      continue;
    }
    if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
    if (t0 >= t1) return false;
  }
  return true;
}

/** Whether a wall — any of these segments — runs through the box; touching one is not. */
export function wallsEnterBox(walls: ReadonlyArray<{ a: Vec2; b: Vec2 }>, box: GroundBox): boolean {
  const inner = { minX: box.minX + TOUCH_M, maxX: box.maxX - TOUCH_M, minZ: box.minZ + TOUCH_M, maxZ: box.maxZ - TOUCH_M };
  if (inner.minX >= inner.maxX || inner.minZ >= inner.maxZ) return false;
  return walls.some((wall) => segmentEntersBox(wall.a, wall.b, inner));
}

/**
 * Whether a box stands inside a room's outline: every corner in it, and no edge of the outline
 * running through the box. The corners alone let a box stand across the end of a partial wall,
 * or span the gap of a U, with all four of them on the floor — the layout engine stood a TV unit
 * on the tip of a diagonal partial wall that way. What the layout engine, the matcher's fit and
 * a dragged piece are all judged by.
 *
 * The corners are tested exactly, as they always were; only the walls get `TOUCH_M` of slack
 * (a piece flush against one stands against it). Drawing the corners in too let pieces into
 * spots a hair past the outline that the layout engine never used to take, and moved the bed
 * and wardrobe in a hundred generated rooms for no reason of this kind.
 */
export function boxInPolygon(box: GroundBox, polygon: Vec2[]): boolean {
  const corners: Vec2[] = [
    { x: box.minX, z: box.minZ },
    { x: box.maxX, z: box.minZ },
    { x: box.maxX, z: box.maxZ },
    { x: box.minX, z: box.maxZ },
  ];
  if (!corners.every((corner) => pointInPolygon(corner, polygon))) return false;
  return !wallsEnterBox(polygon.map((a, i) => ({ a, b: polygon[(i + 1) % polygon.length] })), box);
}

/** How far past an open edge to look for the room on its other side, metres. */
const ACROSS_M = 0.05;

/** Whether some room of `rooms` other than `room` lies just past this edge of it. */
function roomAcross(room: PlanRoom, edge: PlanEdge, rooms: readonly PlanRoom[]): PlanRoom | null {
  // Three points along the edge, not one: a separator can end on another part-way along.
  for (const t of [0.25, 0.5, 0.75]) {
    const probe = { x: edge.a.x + (edge.b.x - edge.a.x) * t - edge.inward.x * ACROSS_M, z: edge.a.z + (edge.b.z - edge.a.z) * t - edge.inward.z * ACROSS_M };
    const other = rooms.find((r) => r !== room && pointInPolygon(probe, r.polygon));
    if (other) return other;
  }
  return null;
}

/**
 * A room and every room joined to it across room separators, however many in a row: one open
 * space the plan divides into rooms for their names, finishes and budgets. A separator is a line
 * on the floor, not a wall — furniture stands over it (`lib/design/manipulate`) and a passage
 * runs on across it (`lib/design/clearance`). Just the room when it has no open edge.
 */
export function openFloor(room: PlanRoom, rooms: readonly PlanRoom[]): PlanRoom[] {
  if (!room.open?.length) return [room];
  const floor = [room];
  for (let i = 0; i < floor.length; i++) {
    const current = floor[i];
    for (const edge of roomEdges(current.polygon)) {
      if (!isOpenEdge(current, edge.index)) continue;
      const other = roomAcross(current, edge, rooms);
      if (other && !floor.includes(other)) floor.push(other);
    }
  }
  return floor;
}

/**
 * The edges that hold a piece in on a floor (`openFloor`): every edge of its rooms but an open
 * one with more of the floor across it. The rooms' walls, a partial wall that a separator carries
 * on from included — only the separator's own line is open. `of` narrows it to some of the
 * floor's rooms (a piece squares up to the walls of the room it is in, not to the far face of a
 * partial wall it happens to be near the end of).
 */
export function floorWalls(floor: readonly PlanRoom[], of: readonly PlanRoom[] = floor): PlanEdge[] {
  return of.flatMap((room) => roomEdges(room.polygon).filter((edge) => !isOpenEdge(room, edge.index) || !roomAcross(room, edge, floor)));
}

/** Metres of a room's outline that are walls: its perimeter less the edges on a room separator. */
export function wallPerimeterM(room: Pick<PlanRoom, 'polygon' | 'open' | 'perimeterM'>): number {
  if (!room.open?.length) return room.perimeterM;
  return round2(wallEdges(room).reduce((sum, e) => sum + e.length, 0));
}

export function pointOnEdge(edge: PlanEdge, t: number): Vec2 {
  return {
    x: edge.a.x + (edge.b.x - edge.a.x) * t,
    z: edge.a.z + (edge.b.z - edge.a.z) * t,
  };
}

// ---------------------------------------------------------------------------
// Regions → plan
// ---------------------------------------------------------------------------

export interface BuildPlanOptions {
  metresPerPixel: number;
  ceilingHeightM?: number;
  wallThicknessM?: number;
  imageUrl?: string | null;
  source?: FloorPlan['source'];
}

export function buildPlanFromRegions(
  parse: ParseResult,
  options: BuildPlanOptions
): FloorPlan {
  const mpp = options.metresPerPixel;
  const wallThicknessM = options.wallThicknessM ?? DEFAULT_WALL_THICKNESS_M;

  // Anchor the flat at the origin so the camera framing is predictable.
  const originX = Math.min(...parse.regions.flatMap((r) => r.polygonPx.map((p) => p.x)), 0);
  const originY = Math.min(...parse.regions.flatMap((r) => r.polygonPx.map((p) => p.y)), 0);

  const raw = parse.regions.map((region, i) => {
    const polygon = toCounterClockwise(
      region.polygonPx.map((p) => ({
        x: (p.x - originX) * mpp,
        z: (p.y - originY) * mpp,
      }))
    );
    return { polygon, region, index: i };
  });

  const types = classifyRooms(raw.map((r) => ({ polygon: r.polygon })));

  // Each room is called what it is, and numbered only when the flat has several of its kind
  // (`withRoomNames`) — in the order the plan is read.
  const rooms: PlanRoom[] = withRoomNames(raw.map((r, i) => {
    const type = types[i];
    const areaM2 = polygonAreaM2(r.polygon);
    return {
      id: `r${i + 1}`,
      type,
      name: roomTypeName(type),
      polygon: r.polygon,
      heightM: options.ceilingHeightM ?? DEFAULT_CEILING_M,
      areaM2: round2(areaM2),
      perimeterM: round2(polygonPerimeterM(r.polygon)),
      openings: [],
      // A blobby region is usually a mis-trace; flag it so the editor nudges the user.
      lowConfidence: r.region.rectangularity < 0.72,
    };
  }));

  deriveOpenings(rooms, wallThicknessM);

  const allX = rooms.flatMap((r) => r.polygon.map((p) => p.x));
  const allZ = rooms.flatMap((r) => r.polygon.map((p) => p.z));

  return {
    rooms,
    metresPerPixel: mpp,
    bounds: {
      width: allX.length ? Math.max(...allX) - Math.min(...allX) : 0,
      depth: allZ.length ? Math.max(...allZ) - Math.min(...allZ) : 0,
    },
    source: options.source ?? 'parsed',
    imageUrl: options.imageUrl ?? null,
    wallThicknessM,
  };
}

/**
 * Derives the pixel→metre scale from a known total floor area.
 *
 * A drawing has no intrinsic units, so the user tells us one number they do know — the flat's
 * total m² — and everything else follows from it. `/design/plan` also lets them set the scale
 * by typing one room's real width instead.
 */
export function metresPerPixelFromArea(
  regions: ParsedRegion[],
  totalAreaM2: number
): number {
  // Scale against the *polygon* areas, not the raw pixel counts: the polygons are what the
  // rest of the app measures, and after rectilinearisation they differ from the pixel blobs
  // by a few percent. Using the same quantity on both sides makes the reported total land
  // exactly on the number the user typed.
  const totalPx = regions.reduce((sum, r) => sum + Math.abs(polygonAreaPx(r.polygonPx)), 0);
  if (totalPx <= 0 || totalAreaM2 <= 0) return 0.02;
  return Math.sqrt(totalAreaM2 / totalPx);
}

function polygonAreaPx(points: Array<{ x: number; y: number }>): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

// ---------------------------------------------------------------------------
// Room typing
// ---------------------------------------------------------------------------

/**
 * First-guess room types from geometry alone.
 *
 * There is no text recognition here, so this is heuristic by design: tiny rooms are wet
 * rooms, long thin ones are corridors, the biggest is the living room, and the rest are
 * bedrooms. The review step exists precisely because this guess is often only 70% right.
 */
export function classifyRooms(rooms: Array<{ polygon: Vec2[] }>): RoomType[] {
  const metrics = rooms.map((r) => {
    const area = polygonAreaM2(r.polygon);
    const b = polygonBounds(r.polygon);
    const long = Math.max(b.width, b.depth);
    const short = Math.min(b.width, b.depth) || 1;
    return { area, aspect: long / short };
  });

  const order = metrics.map((m, i) => i).sort((a, b) => metrics[b].area - metrics[a].area);

  const types: RoomType[] = new Array(rooms.length).fill('bedroom');
  let hasLiving = false;
  let hasKitchen = false;
  let hasBathroom = false;

  for (const i of order) {
    const { area, aspect } = metrics[i];

    if (area < 2.6) {
      types[i] = hasBathroom ? 'toilet' : 'bathroom';
      hasBathroom = true;
      continue;
    }
    if (area < 6 && aspect < 2.4) {
      types[i] = hasBathroom ? 'toilet' : 'bathroom';
      hasBathroom = true;
      continue;
    }
    if (aspect >= 2.6) {
      types[i] = 'hallway';
      continue;
    }
    if (!hasLiving) {
      types[i] = 'living_room';
      hasLiving = true;
      continue;
    }
    if (!hasKitchen && area >= 6 && area <= 18) {
      types[i] = 'kitchen';
      hasKitchen = true;
      continue;
    }
    types[i] = 'bedroom';
  }

  return types;
}

// ---------------------------------------------------------------------------
// Openings
// ---------------------------------------------------------------------------

const DOOR_WIDTH_M = OPENING_DEFAULTS.door.widthM;
const DOOR_HEIGHT_M = OPENING_DEFAULTS.door.heightM;
const WINDOW_WIDTH_M = OPENING_DEFAULTS.window.widthM;
const WINDOW_HEIGHT_M = OPENING_DEFAULTS.window.heightM;
const WINDOW_SILL_M = OPENING_DEFAULTS.window.sillM;

/**
 * Places doors where two rooms share a wall, and windows on the remaining exterior walls.
 *
 * Real doorway positions are drawn as gaps in the plan, but the parser has already sealed
 * those gaps to stop the flood fill leaking — so rather than trying to recover them, doors
 * are placed at the middle of each shared wall run. That is right often enough to look
 * correct, and the user can drag them in the plan editor.
 */
export function deriveOpenings(rooms: PlanRoom[], wallThicknessM: number): void {
  // A balcony's railings are the person's, drawn where it is open: they stay, and no window
  // goes on a wall that has one.
  for (const room of rooms) room.openings = room.openings.filter((o) => o.kind === 'railing');

  const tolerance = Math.max(wallThicknessM * 2.5, 0.25);

  // --- interior doors on shared walls ---
  //
  // Not on *every* shared wall. A flat is a hallway or living room with private rooms hung
  // off it: a bedroom has one door, to the circulation space, and never opens into the
  // bedroom next door or the kitchen. Putting a door on every party wall — which is what
  // this used to do — left a 3.7 m bedroom with doors on three walls, a window on the fourth,
  // and no wall left for a bed.
  const shared = new Map<string, SharedRun>();
  const runOf = (a: PlanRoom, b: PlanRoom) => shared.get(`${a.id}|${b.id}`) ?? shared.get(`${b.id}|${a.id}`) ?? null;
  // Rooms a room separator divides are open onto each other already: no door between them,
  // and neither is sealed in while the other has a way out.
  const open = new Set<string>();
  const pairKey = (a: PlanRoom, b: PlanRoom) => [a.id, b.id].sort().join('|');
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const run = findSharedRun(rooms[i].polygon, rooms[j].polygon, tolerance);
      if (!run) continue;
      if (isOpenEdge(rooms[i], run.edgeA) || isOpenEdge(rooms[j], run.edgeB)) {
        open.add(pairKey(rooms[i], rooms[j]));
        continue;
      }
      if (run.length >= DOOR_WIDTH_M + 0.15) shared.set(`${rooms[i].id}|${rooms[j].id}`, run);
    }
  }
  const openTo = (r: PlanRoom) => [...open].some((k) => k.split('|').includes(r.id));

  // A studio is its living room and kitchen in one: circulation, ranked with the living room.
  const circulation = (r: PlanRoom) => r.type === 'hallway' || r.type === 'living_room' || r.type === 'studio' || r.type === 'kitchen';
  const rank = (r: PlanRoom) => (r.type === 'hallway' ? 0 : r.type === 'living_room' || r.type === 'studio' ? 1 : r.type === 'kitchen' ? 2 : 3);
  const neighbours = (r: PlanRoom) => rooms.filter((o) => o !== r && runOf(r, o));

  const pairs = new Set<string>();
  const connect = (a: PlanRoom, b: PlanRoom) => pairs.add([a.id, b.id].sort().join('|'));

  for (const room of rooms) {
    const around = neighbours(room);
    if (around.length === 0) continue;
    // A zone of an open space is reached through the space it opens onto.
    if (openTo(room) && !circulation(room)) continue;
    if (circulation(room)) {
      // Circulation spaces open into each other.
      for (const other of around) if (circulation(other)) connect(room, other);
      continue;
    }
    // A private room gets one door: to the best circulation neighbour, or failing that to the
    // neighbour that itself reaches one, or failing that to anything — never sealed in.
    const best = [...around].sort((x, y) => {
      const byRank = rank(x) - rank(y);
      if (byRank !== 0) return byRank;
      const reaches = (r: PlanRoom) => (neighbours(r).some(circulation) ? 0 : 1);
      if (reaches(x) !== reaches(y)) return reaches(x) - reaches(y);
      return runOf(room, y)!.length - runOf(room, x)!.length;
    })[0];
    connect(room, best);
  }

  // Nobody is sealed in. A kitchen whose only neighbours are bedrooms — a hallway the parser
  // merged away, usually — still needs a way in: through whichever neighbour reaches the rest.
  const doorsOf = (r: PlanRoom) => [...pairs, ...open].filter((k) => k.split('|').includes(r.id)).length;
  for (const room of rooms) {
    const around = neighbours(room);
    if (around.length === 0 || doorsOf(room) > 0) continue;
    const best = [...around].sort((x, y) => {
      const byRank = rank(x) - rank(y);
      if (byRank !== 0) return byRank;
      const byDoors = doorsOf(y) - doorsOf(x);
      if (byDoors !== 0) return byDoors;
      return runOf(room, y)!.length - runOf(room, x)!.length;
    })[0];
    connect(room, best);
  }

  for (const key of pairs) {
    const [idA, idB] = key.split('|');
    const a = rooms.find((r) => r.id === idA)!;
    const b = rooms.find((r) => r.id === idB)!;
    // The run was measured with the rooms in plan order; `a`/`b` are in id order. When the
    // two disagree, edgeA belongs to `b` — swapping keeps each door on its own room's wall.
    const stored = shared.get(`${a.id}|${b.id}`);
    const run: SharedRun = stored ?? (() => {
      const rev = shared.get(`${b.id}|${a.id}`)!;
      return { ...rev, edgeA: rev.edgeB, edgeB: rev.edgeA, tA: rev.tB, tB: rev.tA };
    })();
    {
      const shared = run;

      // A wide opening between a living room and a kitchen/hallway reads better as an archway.
      const openPair =
        (a.type === 'living_room' || b.type === 'living_room') &&
        (a.type === 'kitchen' ||
          b.type === 'kitchen' ||
          a.type === 'hallway' ||
          b.type === 'hallway');
      const kind = shared.length > 2.4 && openPair ? 'archway' : 'door';
      const width = kind === 'archway' ? Math.min(1.6, shared.length - 0.2) : doorWidthFor(a.type, b.type);

      a.openings.push({
        id: `${a.id}-${b.id}-d`,
        kind,
        wallIndex: shared.edgeA,
        t: shared.tA,
        widthM: width,
        heightM: kind === 'archway' ? 2.2 : DOOR_HEIGHT_M,
        sillM: 0,
        roomId: a.id,
        connectsToRoomId: b.id,
        exterior: false,
        // One leaf, seen from two rooms: it hangs from the same jamb and swings into the
        // more private room (the one the door was made for, when the ranks differ).
        ...(kind === 'door' ? { hinge: 'left' as const, swing: (rank(a) >= rank(b) ? 'in' : 'out') as 'in' | 'out' } : {}),
      });
      b.openings.push({
        id: `${b.id}-${a.id}-d`,
        kind,
        wallIndex: shared.edgeB,
        t: shared.tB,
        widthM: width,
        heightM: kind === 'archway' ? 2.2 : DOOR_HEIGHT_M,
        sillM: 0,
        roomId: b.id,
        connectsToRoomId: a.id,
        exterior: false,
        ...(kind === 'door' ? { hinge: 'right' as const, swing: (rank(a) >= rank(b) ? 'out' : 'in') as 'in' | 'out' } : {}),
      });
    }
  }

  // --- windows on exterior walls ---
  const noWindows: RoomType[] = ['toilet', 'storage', 'hallway', 'closet'];

  for (const room of rooms) {
    if (noWindows.includes(room.type)) continue;

    const edges = wallEdges(room);
    const used = new Set(room.openings.map((o) => o.wallIndex));
    const candidates = edges
      .filter((e) => !used.has(e.index))
      .filter((e) => e.length >= WINDOW_WIDTH_M + 0.4)
      .filter((e) => !isSharedWithAnyRoom(room, e, rooms, tolerance))
      .sort((a, b) => b.length - a.length);

    const maxWindows = room.areaM2 > 18 ? 2 : 1;
    for (const edge of candidates.slice(0, maxWindows)) {
      const width = Math.min(edge.length - 0.6, room.areaM2 > 14 ? 1.8 : WINDOW_WIDTH_M);
      room.openings.push({
        id: `${room.id}-w${edge.index}`,
        kind: 'window',
        wallIndex: edge.index,
        t: 0.5,
        widthM: width,
        heightM: room.type === 'bathroom' ? 0.8 : WINDOW_HEIGHT_M,
        sillM: room.type === 'bathroom' ? 1.5 : WINDOW_SILL_M,
        roomId: room.id,
        connectsToRoomId: null,
        exterior: true,
      });
    }
  }

  // --- front door: on the hallway if there is one, else the living room or kitchen — a
  // flat is not entered through its smallest bedroom ---
  const entry =
    rooms.find((r) => r.type === 'hallway') ??
    rooms.find((r) => r.type === 'living_room' || r.type === 'studio') ??
    rooms.find((r) => r.type === 'kitchen') ??
    rooms.slice().sort((a, b) => a.areaM2 - b.areaM2)[0];

  if (entry) {
    const edges = roomEdges(entry.polygon);
    const used = new Set(entry.openings.map((o) => o.wallIndex));
    const free = edges
      .filter((e) => !used.has(e.index) && e.length >= 1.2)
      .filter((e) => !isSharedWithAnyRoom(entry, e, rooms, tolerance))
      .sort((a, b) => a.length - b.length)[0];

    if (free) {
      entry.openings.push({
        id: `${entry.id}-entry`,
        kind: 'door',
        wallIndex: free.index,
        t: 0.5,
        widthM: 0.95,
        heightM: DOOR_HEIGHT_M,
        sillM: 0,
        roomId: entry.id,
        connectsToRoomId: null,
        exterior: true,
      });
    }
  }
}

interface SharedRun {
  edgeA: number;
  edgeB: number;
  tA: number;
  tB: number;
  length: number;
}

/**
 * The two faces of one wall need not be square to the plan: two room edges are, when they run
 * side by side (parallel, either way round), their lines no further apart than `tolerance`.
 * This was decided by the edges' axes — `'x'` for anything nearer the x axis than the z — and
 * the gap measured as the difference of the two start points' z (or x), which only means the
 * distance between the lines when both are square. A slanted wall was matched with any wall of
 * the same "axis" whose start happened to share its z: a toilet cut off a bedroom by a diagonal
 * wall got its half of the bedroom's door in its outside wall, and the diagonal stood solid
 * behind the door.
 */
const PARALLEL_COS = 0.98;

/** Metres along `edge` from its first corner to where `point` falls square onto its line. */
export function alongEdge(edge: PlanEdge, point: Vec2): number {
  return (point.x - edge.a.x) * edge.dir.x + (point.z - edge.a.z) * edge.dir.z;
}

/** How far `point` stands off `edge`'s line, either side. */
function offLine(edge: PlanEdge, point: Vec2): number {
  return Math.abs((point.x - edge.a.x) * edge.dir.z - (point.z - edge.a.z) * edge.dir.x);
}

/** Whether two edges run side by side, either way round (`PARALLEL_COS`). */
export function edgesParallel(a: PlanEdge, b: PlanEdge): boolean {
  return Math.abs(a.dir.x * b.dir.x + a.dir.z * b.dir.z) >= PARALLEL_COS;
}

/**
 * Where `b` is the other face of the wall `a` stands on: the stretch of `a` (metres along it)
 * that `b` runs beside, within `tolerance` of it — measured in the middle of that stretch — or
 * null. Any direction, a slanted wall's as well as a square one's.
 */
export function facingRun(a: PlanEdge, b: PlanEdge, tolerance: number): { from: number; to: number } | null {
  if (!edgesParallel(a, b)) return null;
  const sa = alongEdge(a, b.a);
  const sb = alongEdge(a, b.b);
  const from = Math.max(0, Math.min(sa, sb));
  const to = Math.min(a.length, Math.max(sa, sb));
  if (to - from <= 0) return null;
  if (offLine(b, pointOnEdge(a, (from + to) / 2 / a.length)) > tolerance) return null;
  return { from, to };
}

/** Longest stretch where an edge of one polygon and an edge of the other are the two faces of one wall (`facingRun`). */
function findSharedRun(
  polyA: Vec2[],
  polyB: Vec2[],
  tolerance: number
): SharedRun | null {
  const edgesA = roomEdges(polyA);
  const edgesB = roomEdges(polyB);
  let best: SharedRun | null = null;

  for (const ea of edgesA) {
    for (const eb of edgesB) {
      const run = facingRun(ea, eb, tolerance);
      if (!run) continue;
      const length = run.to - run.from;
      if (!best || length > best.length) {
        const mid = pointOnEdge(ea, (run.from + run.to) / 2 / ea.length);
        best = {
          edgeA: ea.index,
          edgeB: eb.index,
          tA: clamp01((run.from + run.to) / 2 / ea.length),
          tB: clamp01(alongEdge(eb, mid) / eb.length),
          length,
        };
      }
    }
  }

  return best;
}


export function isSharedWithAnyRoom(
  room: PlanRoom,
  edge: PlanEdge,
  rooms: PlanRoom[],
  tolerance: number
): boolean {
  // Sample just inside the neighbouring side of the wall; if that point lands in another
  // room, this edge is interior.
  const mid = pointOnEdge(edge, 0.5);
  const probe = {
    x: mid.x - edge.inward.x * tolerance,
    z: mid.z - edge.inward.z * tolerance,
  };
  return rooms.some((other) => other.id !== room.id && pointInPolygon(probe, other.polygon));
}

// ---------------------------------------------------------------------------
// Bridge to the existing calculator engine
// ---------------------------------------------------------------------------

/**
 * How far up its wall an opening's gap runs, metres from the floor: from its sill to its head —
 * a railing's from the floor to the top of the wall, since the wall is gone above it too.
 */
export function openingSpanUp(opening: Pick<Opening, 'kind' | 'sillM' | 'heightM'>, wallHeightM: number): { bottom: number; top: number } {
  if (opening.kind === 'railing') return { bottom: 0, top: wallHeightM };
  const bottom = Math.max(0, Math.min(opening.sillM, wallHeightM));
  return { bottom, top: Math.max(bottom, Math.min(wallHeightM, opening.sillM + opening.heightM)) };
}

/** A door or an archway: a way through the wall that people walk — not a window, not a railing. */
export function isPassage(opening: Pick<Opening, 'kind'>): boolean {
  return opening.kind === 'door' || opening.kind === 'archway';
}

/** How much of its wall an opening takes away, m²: its width over the height of its gap (`openingSpanUp`). */
export function openingWallArea(opening: Pick<Opening, 'kind' | 'widthM' | 'sillM' | 'heightM'>, wallHeightM: number): number {
  const { bottom, top } = openingSpanUp(opening, wallHeightM);
  return opening.widthM * (top - bottom);
}

/**
 * One wall of a room as every estimate counts it — the design's finishes and renovation and the
 * calculator's alike: the edge's length at the room's height, less every door, window, opening
 * and railing cut into it (`openingWallArea`). An edge on a room separator is no wall and
 * measures nothing.
 */
export function edgeWallAreaM2(room: Pick<PlanRoom, 'polygon' | 'heightM' | 'openings' | 'open'>, index: number): number {
  return round2(edgeWallAreaRaw(room, index));
}

/**
 * A room's walls together, as every estimate counts them (`edgeWallAreaM2`, summed before it is
 * rounded): what is plastered, painted or tiled, and what a finish over all of them covers.
 */
export function roomWallAreaM2(room: Pick<PlanRoom, 'polygon' | 'heightM' | 'openings' | 'open'>): number {
  return round2(room.polygon.reduce((sum, _, i) => sum + edgeWallAreaRaw(room, i), 0));
}

function edgeWallAreaRaw(room: Pick<PlanRoom, 'polygon' | 'heightM' | 'openings' | 'open'>, index: number): number {
  if (isOpenEdge(room, index)) return 0;
  const edge = roomEdges(room.polygon).find((e) => e.index === index);
  if (!edge) return 0;
  const cut = room.openings.reduce((sum, o) => sum + (o.wallIndex === index ? openingWallArea(o, room.heightM) : 0), 0);
  return Math.max(0, edge.length * room.heightM - cut);
}

/**
 * The plan's rooms in the `Room` shape the materials and labour engine consumes — the design's
 * and the calculator's the same rooms, so the two estimates of one flat are the same estimate
 * (`calculatorRoomsFromPlan`).
 */
export function planToCalculatorRooms(plan: FloorPlan): Room[] {
  return calculatorRoomsFromPlan(plan);
}

/** A studio's line and its two parts as measured on the plan, for the calculator's room. */
function studioFields(room: PlanRoom): Pick<Room, 'split' | 'parts'> {
  if (room.type !== 'studio') return {};
  return { split: effectiveSplit(room), parts: roomPartsFor(room) };
}

/**
 * The rooms of a plan as every estimate counts them — the calculator's, and the design's through
 * `planToCalculatorRooms`: the floor as drawn (`areaM2`), the walls round the walled perimeter (a
 * room separator's open edges are no wall) less every door, window and opening in them
 * (`roomWallAreaM2`), and a studio's two parts the same way, each opening in the part its middle
 * is in. `width` and `length` are the outline's (an L-shape keeps its width and takes the length
 * that gives its area), `x`/`z` its corner; `walls` each edge's length and `wallsM2` each edge's
 * wall as counted (`edgeWallAreaM2`), in the board's order, which is how the catalogue step lists
 * them and a wall chosen on its own is bought. Room ids are kept, so furniture picked per room in
 * the calculator lands in the same room in 3D.
 */
export function calculatorRoomsFromPlan(plan: FloorPlan): Room[] {
  return plan.rooms.map((room) => {
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.z);
    const width = round2(Math.max(...xs) - Math.min(...xs));
    const depth = round2(Math.max(...zs) - Math.min(...zs));
    const floorM2 = round2(room.areaM2);
    const studio = studioFields(room);
    return {
      id: room.id,
      type: room.type,
      nameKa: room.name,
      width,
      length: room.polygon.length > 4 ? round2(room.areaM2 / Math.max(width, 0.1)) : depth,
      height: room.heightM,
      floorM2,
      wallM2: roomWallAreaM2(room),
      ceilingM2: floorM2,
      perimeterM: round2(wallPerimeterM(room)),
      isWetRoom: WATER_ROOM_TYPES.includes(room.type),
      // Where the room sits on the plan, so the calculator's board shows the flat as drawn.
      x: round2(Math.min(...xs)),
      z: round2(Math.min(...zs)),
      ...studio,
      ...(studio.parts ? { parts: partsLessOpenings(room, studio.parts) } : {}),
      walls: edgeLengthsM(room.polygon).map((l, i) => (isOpenEdge(room, i) ? 0 : l)),
      wallsM2: room.polygon.map((_, i) => edgeWallAreaM2(room, i)),
    };
  });
}

/** A studio's parts with every door, window and opening off the walls of the part its middle is in. */
function partsLessOpenings(room: PlanRoom, parts: RoomPart[]): RoomPart[] {
  const edges = roomEdges(room.polygon);
  const off = parts.map(() => 0);
  for (const opening of room.openings) {
    const edge = edges.find((e) => e.index === opening.wallIndex);
    if (!edge || isOpenEdge(room, opening.wallIndex)) continue;
    off[partAt(room, pointOnEdge(edge, opening.t))] += openingWallArea(opening, room.heightM);
  }
  return parts.map((part, i) => (off[i] > 0 ? { ...part, wallM2: round2(Math.max(0, part.wallM2 - off[i])) } : part));
}

/**
 * Builds a plan from the calculator's rooms. Rooms the user placed (every room carries `x`/`z`
 * from the layout editor or the plan they came from) keep those positions; rooms typed
 * without positions are laid out in a simple strip.
 */
export function planFromCalculatorRooms(rooms: Room[]): FloorPlan {
  const planRooms: PlanRoom[] = [];
  const placed = rooms.length > 0 && rooms.every((r) => typeof r.x === 'number' && typeof r.z === 'number');
  const originX = placed ? Math.min(...rooms.map((r) => r.x as number)) : 0;
  const originZ = placed ? Math.min(...rooms.map((r) => r.z as number)) : 0;
  let cursorX = 0;
  let rowZ = 0;
  let rowDepth = 0;
  const maxRowWidth = 12;

  for (const room of rooms) {
    const w = Math.max(1.5, room.width);
    const d = Math.max(1.5, room.length);
    if (placed) {
      cursorX = (room.x as number) - originX;
      rowZ = (room.z as number) - originZ;
    } else if (cursorX > 0 && cursorX + w > maxRowWidth) {
      cursorX = 0;
      rowZ += rowDepth;
      rowDepth = 0;
    }
    const polygon = toCounterClockwise([
      { x: cursorX, z: rowZ },
      { x: cursorX + w, z: rowZ },
      { x: cursorX + w, z: rowZ + d },
      { x: cursorX, z: rowZ + d },
    ]);
    planRooms.push({
      id: room.id,
      type: room.type,
      name: room.nameKa,
      polygon,
      heightM: room.height,
      areaM2: round2(polygonAreaM2(polygon)),
      perimeterM: round2(polygonPerimeterM(polygon)),
      openings: [],
      ...(room.type === 'studio' && room.split ? { split: room.split } : {}),
    });
    if (!placed) {
      cursorX += w;
      rowDepth = Math.max(rowDepth, d);
    }
  }

  deriveOpenings(planRooms, DEFAULT_WALL_THICKNESS_M);

  const allX = planRooms.flatMap((r) => r.polygon.map((p) => p.x));
  const allZ = planRooms.flatMap((r) => r.polygon.map((p) => p.z));

  return {
    rooms: planRooms,
    metresPerPixel: null,
    bounds: {
      width: allX.length ? Math.max(...allX) - Math.min(...allX) : 0,
      depth: allZ.length ? Math.max(...allZ) - Math.min(...allZ) : 0,
    },
    source: 'calculator',
    imageUrl: null,
    wallThicknessM: DEFAULT_WALL_THICKNESS_M,
  };
}

/** Recomputes the cached derived fields after the user edits a room in the plan editor. */
export function refreshRoom(room: PlanRoom): PlanRoom {
  const polygon = toCounterClockwise(room.polygon);
  return {
    ...room,
    polygon,
    areaM2: round2(polygonAreaM2(polygon)),
    perimeterM: round2(polygonPerimeterM(polygon)),
  };
}

export function totalFloorAreaM2(plan: FloorPlan): number {
  return round2(plan.rooms.reduce((s, r) => s + r.areaM2, 0));
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
