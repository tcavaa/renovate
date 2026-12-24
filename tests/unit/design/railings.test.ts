import { describe, expect, it } from 'vitest';
import { MIN_RAILING_M, addOpening, countDoors, countWindows, moveOpening, openingCandidates, openingProductKind, primaryHalf, railingClash, railingFits, twinOf, updateOpening, withOpeningProducts, withOpeningTwins } from '@/lib/design/plan/openings';
import { deriveOpenings, edgeWallAreaM2, openingSpanUp, openingWallArea, refreshRoom, roomEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import { partitionArea, partitionWall, standingWallIds, wallsToBuild } from '@/lib/design/plan/partitions';
import { priceOpenings } from '@/lib/design/budget/pricing';
import { trimLengthM } from '@/lib/design/finishes/trims';
import { standardElectrical } from '@/lib/design/technical/electrical';
import { ensureWalls, planWallThickness, rebuildRooms, reprojectOpenings } from '@/lib/design/plan/walls';
import { planEdgeWalls, edgeWallKey } from '@/lib/design/plan/wallPieces';
import { buildWallGeometry, WALL_SLOT_CAP } from '@/lib/design3d/wallGeometry';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { FloorPlan, PlanRoom, Vec2, Wall } from '@/lib/design/types';

const rect = (id: string, x: number, z: number, w: number, d: number, type: PlanRoom['type']): PlanRoom =>
  refreshRoom({
    id,
    type,
    name: id,
    polygon: [
      { x, z },
      { x: x + w, z },
      { x: x + w, z: z + d },
      { x, z: z + d },
    ],
    heightM: 2.8,
    areaM2: 0,
    perimeterM: 0,
    openings: [],
  });

/** A living room 4 × 3 m with a balcony 4 × 1.2 m along its bottom wall (z = 3). */
function flat(): PlanRoom[] {
  return [rect('living', 0, 0, 4, 3, 'living_room'), rect('balcony', 0, 3.12, 4, 1.2, 'balcony')];
}

/** The edge of a room whose middle lies on the line z (or x) = value. */
function edgeAt(room: PlanRoom, axis: 'x' | 'z', value: number): PlanEdge {
  return roomEdges(room.polygon).find((e) => Math.abs((axis === 'z' ? (e.a.z + e.b.z) / 2 : (e.a.x + e.b.x) / 2) - value) < 1e-6)!;
}

describe('balcony railings', () => {
  it('goes on a balcony’s outer wall only — not on a shared wall, not in another room', () => {
    const rooms = flat();
    const balcony = rooms[1];
    const outer = edgeAt(balcony, 'z', 4.32);
    const shared = edgeAt(balcony, 'z', 3.12);
    expect(addOpening(rooms, 'balcony', 'railing', outer.index, 0.12).openingId).not.toBeNull();
    expect(addOpening(rooms, 'balcony', 'railing', shared.index, 0.12).openingId).toBeNull();
    const livingOuter = edgeAt(rooms[0], 'z', 0);
    expect(addOpening(rooms, 'living', 'railing', livingOuter.index, 0.12).openingId).toBeNull();
    expect(railingFits(rooms, 'balcony', outer.index, 0, outer.length, 0.12)).toBe(true);
    expect(railingFits(rooms, 'balcony', shared.index, 0, shared.length, 0.12)).toBe(false);
    // Shorter than a railing worth drawing.
    expect(railingFits(rooms, 'balcony', outer.index, 1, 1 + MIN_RAILING_M / 2, 0.12)).toBe(false);
  });

  it('runs the whole wall unless told otherwise, and into a corner when drawn there', () => {
    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    const whole = addOpening(rooms, 'balcony', 'railing', outer.index, 0.12);
    const railing = whole.rooms[1].openings.find((o) => o.id === whole.openingId)!;
    expect(railing).toMatchObject({ kind: 'railing', exterior: true, connectsToRoomId: null, t: 0.5, sillM: 0, heightM: 1 });
    expect(railing.widthM).toBeCloseTo(outer.length, 6);

    // Drawn from the corner 1.5 m along: no hand's breadth kept from the corner, as a door keeps.
    const drawn = addOpening(rooms, 'balcony', 'railing', outer.index, 0.12, { t: 0.75 / outer.length, widthM: 1.5 });
    const partial = drawn.rooms[1].openings.find((o) => o.id === drawn.openingId)!;
    expect(partial.widthM).toBeCloseTo(1.5, 6);
    expect(partial.t * outer.length - partial.widthM / 2).toBeCloseTo(0, 6);
  });

  it('takes the place of the windows it covers, and leaves the rest of the wall’s alone', () => {
    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    const windowed = addOpening(rooms, 'balcony', 'window', outer.index, 0.12, { t: 0.25, widthM: 1 });
    const other = addOpening(windowed.rooms, 'balcony', 'window', outer.index, 0.12, { t: 0.8, widthM: 0.6 });
    // A railing over the first window only: from the corner to 2 m along.
    const railed = addOpening(other.rooms, 'balcony', 'railing', outer.index, 0.12, { t: 1 / outer.length, widthM: 2 });
    // (Ids are stamped by the millisecond, so the two windows are told apart by where they are.)
    const windows = railed.rooms[1].openings.filter((o) => o.kind === 'window');
    expect(windows.map((o) => o.t)).toEqual([0.8]);
    expect(railed.rooms[1].openings.filter((o) => o.kind === 'railing')).toHaveLength(1);
  });

  it('holds no door, window or opening, and is drawn over no door', () => {
    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    // A railing over the first two metres of the wall.
    const railed = addOpening(rooms, 'balcony', 'railing', outer.index, 0.12, { t: 1 / outer.length, widthM: 2 });
    for (const kind of ['door', 'window', 'archway'] as const) {
      expect(addOpening(railed.rooms, 'balcony', kind, outer.index, 0.12, { t: 0.8 / outer.length, widthM: 0.8 }).openingId).toBeNull();
    }
    // Beside it there is wall, and a window goes in; with no spot asked for it finds that one.
    const beside = addOpening(railed.rooms, 'balcony', 'window', outer.index, 0.12, { t: 3.2 / outer.length, widthM: 1 });
    expect(beside.openingId).not.toBeNull();
    const found = addOpening(railed.rooms, 'balcony', 'window', outer.index, 0.12, { widthM: 1 });
    const placed = found.rooms[1].openings.find((o) => o.id === found.openingId)!;
    expect(railingClash(found.rooms[1], placed, placed.t, outer.length)).toBe(false);
    // Slid onto the railing, or widened into it, it stays where it was.
    expect(moveOpening(beside.rooms, 'balcony', beside.openingId!, 1 / outer.length)).toBe(beside.rooms);
    expect(updateOpening(beside.rooms, 'balcony', beside.openingId!, { widthM: 3 })).toBe(beside.rooms);

    // A railing is not drawn over a door (a door is somebody's way in); over a window it replaces it.
    const doored = addOpening(rooms, 'balcony', 'door', outer.index, 0.12, { t: 0.5 });
    expect(railingFits(doored.rooms, 'balcony', outer.index, 0, outer.length, 0.12)).toBe(false);
    expect(railingFits(doored.rooms, 'balcony', outer.index, 0, outer.length, 0.12, { doors: false })).toBe(true);
    expect(addOpening(doored.rooms, 'balcony', 'railing', outer.index, 0.12).openingId).toBeNull();
    // Nor over another railing.
    expect(railingFits(railed.rooms, 'balcony', outer.index, 1, 3, 0.12)).toBe(false);
    expect(railingFits(railed.rooms, 'balcony', outer.index, 2.5, 4, 0.12)).toBe(true);
  });

  it('lets a window onto the balcony go in the wall it shares with the flat, cut in both rooms', () => {
    const rooms = flat();
    const shared = edgeAt(rooms[1], 'z', 3.12);
    const added = addOpening(rooms, 'balcony', 'window', shared.index, 0.12);
    expect(added.openingId).not.toBeNull();
    const window = added.rooms[1].openings.find((o) => o.id === added.openingId)!;
    const twin = twinOf(added.rooms, window)!;
    expect(twin.room.id).toBe('living');
    expect(twin.opening).toMatchObject({ kind: 'window', sillM: window.sillM, widthM: window.widthM });
    // One of the two halves stands for both; the flat has one window.
    expect([window, twin.opening].filter(primaryHalf)).toHaveLength(1);
    const plan: FloorPlan = { rooms: added.rooms, metresPerPixel: null, bounds: { width: 4, depth: 4.32 }, source: 'manual', wallThicknessM: 0.12 };
    expect(countWindows(plan)).toBe(1);

    // Between two rooms of the flat a window is still refused.
    const pair = [rect('living', 0, 0, 4, 3, 'living_room'), rect('bed', 0, 3.12, 4, 3, 'bedroom')];
    expect(addOpening(pair, 'bed', 'window', edgeAt(pair[1], 'z', 3.12).index, 0.12).openingId).toBeNull();
  });

  it('stays a railing, and is resized between the shortest railing and the whole wall', () => {
    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    const added = addOpening(rooms, 'balcony', 'railing', outer.index, 0.12, { widthM: 2 });
    const id = added.openingId!;
    const find = (rs: PlanRoom[]) => rs[1].openings.find((o) => o.id === id)!;
    expect(find(updateOpening(added.rooms, 'balcony', id, { kind: 'door' })).kind).toBe('railing');
    expect(find(updateOpening(added.rooms, 'balcony', id, { widthM: 9 })).widthM).toBeCloseTo(outer.length, 6);
    expect(find(updateOpening(added.rooms, 'balcony', id, { widthM: 0.1 })).widthM).toBeCloseTo(MIN_RAILING_M, 6);

    // And nothing else becomes one.
    const door = addOpening(rooms, 'living', 'door', edgeAt(rooms[0], 'z', 0).index, 0.12);
    expect(updateOpening(door.rooms, 'living', door.openingId!, { kind: 'railing' })[0].openings[0].kind).toBe('door');
  });

  it('is never a product, a door or a window, and is priced nowhere', () => {
    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    const added = addOpening(rooms, 'balcony', 'railing', outer.index, 0.12);
    const railing = { ...added.rooms[1].openings[0], origin: 'user' as const };
    const product = { id: 1, model3dKind: 'door', model3dUrl: '/d.glb', pricePerUnit: 100, styleTags: [] } as unknown as CatalogProduct;
    expect(openingProductKind(railing)).toBeNull();
    expect(openingCandidates(railing, [product], 'modern')).toEqual([]);
    expect(withOpeningProducts(added.rooms, [product], 'modern')[1].openings[0].product).toBeUndefined();
    const plan: FloorPlan = { rooms: [added.rooms[0], { ...added.rooms[1], openings: [railing] }], metresPerPixel: null, bounds: { width: 4, depth: 4.32 }, source: 'manual', wallThicknessM: 0.12 };
    expect(countDoors(plan)).toBe(0);
    expect(countWindows(plan)).toBe(0);
    // Even with the doors-and-windows phase ticked, when every opening is new.
    expect(priceOpenings(plan, true, [13], new Map())).toEqual([]);
  });

  it('takes the wall off floor to ceiling, whatever its own height', () => {
    const railing = { kind: 'railing' as const, widthM: 2, heightM: 1, sillM: 0 };
    expect(openingSpanUp(railing, 2.8)).toEqual({ bottom: 0, top: 2.8 });
    expect(openingWallArea(railing, 2.8)).toBeCloseTo(5.6, 6);
    // A window is its own height above its sill.
    expect(openingWallArea({ kind: 'window', widthM: 1.4, heightM: 1.4, sillM: 0.9 }, 2.8)).toBeCloseTo(1.96, 6);

    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    const added = addOpening(rooms, 'balcony', 'railing', outer.index, 0.12, { widthM: 3 });
    const balcony = added.rooms[1];
    expect(edgeWallAreaM2(balcony, outer.index)).toBeCloseTo((4 - 3) * 2.8, 2);
    // A balcony wears no skirting and no cornice at all.
    expect(trimLengthM(balcony, 'skirting')).toBe(0);
    expect(trimLengthM(balcony, 'cornice')).toBe(0);
    // A room with a railing that is not a balcony: none at the railing's foot or under the ceiling there.
    const loggia = { ...balcony, type: 'living_room' as const };
    const perimeter = roomEdges(loggia.polygon).reduce((s, e) => s + e.length, 0);
    expect(trimLengthM(loggia, 'skirting')).toBeCloseTo(perimeter - 3, 1);
    expect(trimLengthM(loggia, 'cornice')).toBeCloseTo(perimeter - 3, 1);
  });

  it('keeps a railing drawn the whole length of its wall through an edit', () => {
    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    const added = addOpening(rooms, 'balcony', 'railing', outer.index, 0.12);
    const balcony = added.rooms[1];
    const [carried] = reprojectOpenings(balcony, { ...balcony, openings: [] });
    expect(carried.widthM).toBeCloseTo(outer.length, 6);
    expect(carried.t).toBeCloseTo(0.5, 6);
  });

  it('survives the openings being worked out again, and no window goes on its wall', () => {
    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    const added = addOpening(rooms, 'balcony', 'railing', outer.index, 0.12).rooms;
    deriveOpenings(added, 0.12);
    const balcony = added[1];
    expect(balcony.openings.filter((o) => o.kind === 'railing')).toHaveLength(1);
    expect(balcony.openings.some((o) => o.kind === 'window' && o.wallIndex === outer.index)).toBe(false);
  });

  it('gets no light switch beside it, and no socket over it', () => {
    const rooms = flat();
    const outer = edgeAt(rooms[1], 'z', 4.32);
    const withDoor = addOpening(rooms, 'balcony', 'door', edgeAt(rooms[1], 'z', 3.12).index, 0.12, { t: 0.3 }).rooms;
    const withRailing = addOpening(withDoor, 'balcony', 'railing', outer.index, 0.12).rooms;
    const plan: FloorPlan = { rooms: withRailing, metresPerPixel: null, bounds: { width: 4, depth: 4.32 }, source: 'manual', wallThicknessM: 0.12 };
    const points = standardElectrical(plan).filter((p) => p.roomId === 'balcony');
    // The door's switch, and none for the railing.
    expect(points.filter((p) => p.kind === 'switch')).toHaveLength(1);
    expect(points.some((p) => p.wallIndex === outer.index)).toBe(false);
  });
});

describe('a balcony’s walls', () => {
  const P = (x: number, z: number): Vec2 => ({ x, z });
  const wall = (id: string, a: Vec2, b: Vec2): Wall => ({ id, a, b, thicknessM: 0.12, origin: 'existing' });
  const base: FloorPlan = { rooms: [], metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', wallThicknessM: 0.12, wallHeightM: 2.8, walls: [] };

  /** A room over a balcony, sharing the wall at z = 3, and a room beside the room at x = 4. */
  function plan(): FloorPlan {
    const built = rebuildRooms(base, [
      wall('top', P(0, 0), P(8, 0)),
      wall('right', P(8, 0), P(8, 3)),
      wall('bottom-right', P(8, 3), P(4, 3)),
      wall('mid', P(4, 0), P(4, 3)),
      wall('shared', P(4, 3), P(0, 3)),
      wall('left', P(0, 3), P(0, 0)),
      wall('b-left', P(0, 3), P(0, 4.2)),
      wall('b-bottom', P(0, 4.2), P(4, 4.2)),
      wall('b-right', P(4, 4.2), P(4, 3)),
    ]);
    return { ...built, rooms: built.rooms.map((r) => (r.polygon.every((p) => p.z > 2.9) ? { ...r, type: 'balcony' as const } : r)) };
  }

  it('stand already: the wall onto the balcony is never a partition to build, the one between the rooms is', () => {
    const p = plan();
    expect(p.rooms.filter((r) => r.type === 'balcony')).toHaveLength(1);
    expect(partitionWall(p, 'shared')).toMatchObject({ interior: true, balcony: true });
    expect(partitionWall(p, 'mid')).toMatchObject({ interior: true, balcony: false });
    expect(partitionArea(p).partitionM2).toBeCloseTo(3 * 2.8, 2);
    const standing = standingWallIds(p);
    expect([...standing].sort()).toEqual(['b-bottom', 'b-left', 'b-right', 'shared']);
    // The board of a black frame draws only what is still to build grey: here the one partition.
    expect([...wallsToBuild(p)]).toEqual(['mid']);
    const built = { ...p, walls: (p.walls ?? []).map((w) => (w.id === 'mid' ? { ...w, built: true } : w)) };
    expect(wallsToBuild(built).size).toBe(0);
  });
});

describe('a railing’s gap in 3D', () => {
  it('takes the top of the wall away over it, and closes its floor', () => {
    const edge = { index: 0, a: { x: 0, z: 0 }, b: { x: 4, z: 0 }, dir: { x: 1, z: 0 }, inward: { x: 0, z: 1 }, length: 4, axis: 'x', facing: 0 } as unknown as PlanEdge;
    const geometry = buildWallGeometry({ edge, height: 2.8, pieces: [{ from: 0, to: 4, farFrom: -0.12, farTo: 4.12, depth: 0.12, neighbour: null }], holes: [{ left: 1, right: 3, bottom: 0, top: 2.8, floor: true }] });
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const caps: Array<{ x: number; y: number }> = [];
    for (const group of geometry.groups) {
      if (group.materialIndex !== WALL_SLOT_CAP) continue;
      for (let i = group.start; i < group.start + group.count; i += 3) {
        if (normal.getY(i) < 0.9) continue;
        const xs = [0, 1, 2].map((k) => position.getX(i + k));
        caps.push({ x: (xs[0] + xs[1] + xs[2]) / 3, y: position.getY(i) });
      }
    }
    // The top is there either side of the gap and nowhere over it; the gap's floor is there.
    expect(caps.some((c) => c.y > 2.7 && c.x < 1)).toBe(true);
    expect(caps.some((c) => c.y > 2.7 && c.x > 3)).toBe(true);
    expect(caps.some((c) => c.y > 2.7 && c.x > 1.05 && c.x < 2.95)).toBe(false);
    expect(caps.some((c) => c.y < 0.01 && c.x > 1 && c.x < 3)).toBe(true);
  });

  it('leaves no post of wall where two railings meet, and one where only one runs in', () => {
    const edge = { index: 0, a: { x: 0, z: 0 }, b: { x: 4, z: 0 }, dir: { x: 1, z: 0 }, inward: { x: 0, z: 1 }, length: 4, axis: 'x', facing: 0 } as unknown as PlanEdge;
    const piece = { from: 0, to: 4, farFrom: -0.12, farTo: 4.12, depth: 0.12, neighbour: null };
    /** Anything of the wall standing over the corner's triangle, past the edge's start. */
    const inCorner = (left: number) => {
      const geometry = buildWallGeometry({ edge, height: 2.8, pieces: [piece], holes: [{ left, right: 2, bottom: 0, top: 2.8, floor: true }] });
      const position = geometry.getAttribute('position');
      let found = false;
      for (let i = 0; i < position.count; i += 3) {
        const xs = [0, 1, 2].map((k) => position.getX(i + k));
        const ys = [0, 1, 2].map((k) => position.getY(i + k));
        if ((xs[0] + xs[1] + xs[2]) / 3 < -0.01 && Math.max(...ys) > 0.01) found = true;
      }
      return found;
    };
    expect(inCorner(0)).toBe(true);
    expect(inCorner(-Infinity)).toBe(false);
  });

  it('ends a balcony’s walls square against a longer room, with no face left on its facade', () => {
    // The balcony is narrower than the room: the room's facade runs on past both its sides.
    const rooms = [rect('living', 0, 0, 6, 3, 'living_room'), rect('balcony', 1, 3.12, 3, 1.2, 'balcony')];
    const balcony = rooms[1];
    const walls = planEdgeWalls({ rooms, walls: [], metresPerPixel: null, bounds: { width: 6, depth: 4.32 }, source: 'manual', wallThicknessM: 0.12 });
    const back = walls.get(edgeWallKey(balcony.id, edgeAt(balcony, 'z', 3.12).index))!;
    const side = walls.get(edgeWallKey(balcony.id, edgeAt(balcony, 'x', 1).index))!;
    expect(back.pieces).toHaveLength(1);
    expect(back.pieces[0].neighbour?.roomId).toBe('living');
    // No mitre into the room's wall at either end of the back, nor at the side's end against it.
    expect(back.pieces[0].farFrom).toBeCloseTo(back.pieces[0].from, 6);
    expect(back.pieces[0].farTo).toBeCloseTo(back.pieces[0].to, 6);
    const sideStartsAtBack = Math.abs(side.edge.a.z - 3.12) < 1e-6;
    const sideEnd = sideStartsAtBack ? side.pieces[0] : side.pieces[side.pieces.length - 1];
    if (sideStartsAtBack) expect(sideEnd.farFrom).toBeCloseTo(sideEnd.from, 6);
    else expect(sideEnd.farTo).toBeCloseTo(sideEnd.to, 6);
    // The room's facade beside the balcony is still mitred at the flat's outer corner.
    const facade = walls.get(edgeWallKey('living', edgeAt(rooms[0], 'z', 3).index))!;
    expect(facade.pieces.map((p) => p.depth)).toEqual([0.12, 0.06, 0.12]);

    // The side as a railing: nothing of it is drawn on the facade's plane (z = 3.12), where its
    // corner face used to lie on the room's brick.
    const geometry = buildWallGeometry({ edge: side.edge, height: 2.8, pieces: side.pieces, holes: [{ left: 0, right: side.edge.length, bottom: 0, top: 2.8, floor: true }] });
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 3) {
      const zs = [0, 1, 2].map((k) => position.getZ(i + k));
      const ys = [0, 1, 2].map((k) => position.getY(i + k));
      const onFacade = zs.every((z) => Math.abs(z - 3.12) < 1e-6) && Math.max(...ys) > 0.01;
      expect(onFacade).toBe(false);
    }
  });

  it('keeps a balcony flush with the flat’s corner mitred into one corner block', () => {
    const rooms = [rect('living', 0, 0, 4, 3, 'living_room'), rect('balcony', 0, 3.12, 3, 1.2, 'balcony')];
    const balcony = rooms[1];
    const walls = planEdgeWalls({ rooms, walls: [], metresPerPixel: null, bounds: { width: 4, depth: 4.32 }, source: 'manual', wallThicknessM: 0.12 });
    const side = walls.get(edgeWallKey(balcony.id, edgeAt(balcony, 'x', 0).index))!;
    const piece = Math.abs(side.edge.a.z - 3.12) < 1e-6 ? side.pieces[0] : side.pieces[side.pieces.length - 1];
    const mitred = Math.abs(side.edge.a.z - 3.12) < 1e-6 ? piece.farFrom < piece.from - 1e-3 : piece.farTo > piece.to + 1e-3;
    expect(mitred).toBe(true);
  });
});

describe('a window onto a balcony through a thick outer wall', () => {
  const P = (x: number, z: number): Vec2 => ({ x, z });
  const wall = (id: string, a: Vec2, b: Vec2, thicknessM = 0.12): Wall => ({ id, a, b, thicknessM, origin: 'existing' });
  const base: FloorPlan = { rooms: [], metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', wallThicknessM: 0.12, wallHeightM: 2.8, walls: [] };

  /** A bedroom in 40 cm outer walls, the balcony outside the one at z = 3 in the plan's 12 cm. */
  function plan(): FloorPlan {
    const built = rebuildRooms(base, [
      wall('top', P(0, 0), P(4, 0), 0.4),
      wall('right', P(4, 0), P(4, 3), 0.4),
      wall('outer', P(4, 3), P(0, 3), 0.4),
      wall('left', P(0, 3), P(0, 0), 0.4),
      wall('b-left', P(0, 3), P(0, 4.4)),
      wall('b-bottom', P(0, 4.4), P(4, 4.4)),
      wall('b-right', P(4, 4.4), P(4, 3)),
    ]);
    return { ...built, rooms: built.rooms.map((r) => (r.polygon.every((p) => p.z > 2.9) ? { ...r, type: 'balcony' as const } : { ...r, type: 'bedroom' as const })) };
  }
  const bedroomOf = (p: FloorPlan) => p.rooms.find((r) => r.type === 'bedroom')!;
  const balconyOf = (p: FloorPlan) => p.rooms.find((r) => r.type === 'balcony')!;
  /** The bedroom's side of the outer wall. */
  const outerEdge = (p: FloorPlan) => roomEdges(bedroomOf(p).polygon).find((e) => Math.abs((e.a.z + e.b.z) / 2 - 2.8) < 1e-6)!;

  it('is cut in both rooms when the wall is measured as it is — the 3D view builds it as two halves', () => {
    const p = plan();
    // The 3D view: the balcony stands behind the bedroom's outer wall, so each builds half of it.
    const pieces = planEdgeWalls(p).get(edgeWallKey(bedroomOf(p).id, outerEdge(p).index))!.pieces;
    expect(pieces.some((piece) => piece.neighbour?.roomId === balconyOf(p).id)).toBe(true);
    // At the plan's 12 cm the balcony 40 cm behind it was not found: one half, no twin.
    const before = addOpening(p.rooms, bedroomOf(p).id, 'window', outerEdge(p).index, p.wallThicknessM);
    const lone = before.rooms.find((r) => r.type === 'bedroom')!.openings.find((o) => o.id === before.openingId)!;
    expect(lone).toMatchObject({ connectsToRoomId: null, exterior: true });
    // At the wall's own 40 cm it is: the window is cut in the balcony's half too.
    const added = addOpening(p.rooms, bedroomOf(p).id, 'window', outerEdge(p).index, planWallThickness(p));
    const window = added.rooms.find((r) => r.type === 'bedroom')!.openings.find((o) => o.id === added.openingId)!;
    expect(window).toMatchObject({ connectsToRoomId: balconyOf(p).id, exterior: false });
    const twin = twinOf(added.rooms, window)!;
    expect(twin.room.id).toBe(balconyOf(p).id);
    expect([window, twin.opening].filter(primaryHalf)).toHaveLength(1);
  });

  it('gets its missing half when the plan is loaded, once, and links a window put in from both sides', () => {
    const p = plan();
    const lone = addOpening(p.rooms, bedroomOf(p).id, 'window', outerEdge(p).index, p.wallThicknessM);
    const broken = { ...p, rooms: lone.rooms };
    const repaired = ensureWalls(broken);
    const window = bedroomOf(repaired).openings.find((o) => o.id === lone.openingId)!;
    expect(window).toMatchObject({ connectsToRoomId: balconyOf(p).id, exterior: false });
    expect(balconyOf(repaired).openings.filter((o) => o.kind === 'window')).toHaveLength(1);
    expect(twinOf(repaired.rooms, window)?.room.id).toBe(balconyOf(p).id);
    // A second load changes nothing.
    expect(ensureWalls(repaired)).toBe(repaired);

    // The same window cut again from the balcony's side, both halves alone: they become one.
    const balconyEdge = roomEdges(balconyOf(p).polygon).find((e) => Math.abs((e.a.z + e.b.z) / 2 - 3.2) < 1e-6)!;
    const again = addOpening(lone.rooms, balconyOf(p).id, 'window', balconyEdge.index, p.wallThicknessM, { t: 0.5 });
    const linked = withOpeningTwins(again.rooms, planWallThickness(p));
    const windows = linked.flatMap((r) => r.openings.filter((o) => o.kind === 'window'));
    expect(windows).toHaveLength(2);
    expect(windows.every((o) => o.connectsToRoomId)).toBe(true);
    expect(windows.filter(primaryHalf)).toHaveLength(1);
  });

  it('leaves a window between two rooms of the flat alone', () => {
    const p = plan();
    const rooms = p.rooms.map((r) => (r.type === 'balcony' ? { ...r, type: 'bedroom' as const } : r));
    const room = rooms[0].polygon.every((pt) => pt.z < 3) ? rooms[0] : rooms[1];
    const lone = addOpening(rooms, room.id, 'window', outerEdge(p).index, p.wallThicknessM);
    expect(lone.openingId).not.toBeNull();
    expect(withOpeningTwins(lone.rooms, planWallThickness(p))).toBe(lone.rooms);
    // And a new one there is refused, now that the room behind is found.
    expect(addOpening(rooms, room.id, 'window', outerEdge(p).index, planWallThickness(p)).openingId).toBeNull();
  });
});
