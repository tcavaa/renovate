import { describe, expect, it } from 'vitest';
import { addOpening, alignTwins, leafOnOtherSide, separateOverlaps, moveOpening, openingCandidates, openingWorldPoint, projectToEdge, removeOpening, setOpeningProduct, twinOf, updateOpening, withOpeningProducts, withOpeningTwins } from '@/lib/design/plan/openings';
import { planRoomSchema } from '@/lib/validations/design.schema';
import { dressBoard } from '@/lib/design/plan/boardPicks';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import { deriveOpenings, refreshRoom, roomEdges } from '@/lib/design/plan/planGeometry';
import { ensureWalls, planWallThickness, rebuildRooms } from '@/lib/design/plan/walls';
import type { FloorPlan, Opening, PlanRoom, Vec2, Wall } from '@/lib/design/types';

const rect = (id: string, x: number, z: number, w: number, d: number, type: PlanRoom['type'] = 'bedroom'): PlanRoom =>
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

/** A hallway with a bedroom to its right, sharing the wall at x = 4. */
function flat(): PlanRoom[] {
  const rooms = [rect('hall', 0, 0, 4, 3, 'hallway'), rect('bed', 4, 0, 4, 3, 'bedroom')];
  deriveOpenings(rooms, 0.12);
  return rooms;
}

describe('openings', () => {
  it('derives a paired interior door that both rooms share', () => {
    const rooms = flat();
    const door = rooms[1].openings.find((o) => o.kind === 'door' && o.connectsToRoomId === 'hall')!;
    expect(door).toBeDefined();
    const twin = twinOf(rooms, door);
    expect(twin?.room.id).toBe('hall');
    const a = openingWorldPoint(rooms[1], door)!;
    const b = openingWorldPoint(twin!.room, twin!.opening)!;
    expect(a.x).toBeCloseTo(b.x, 5);
    expect(a.z).toBeCloseTo(b.z, 5);
  });

  it('hangs both halves of a door from the same jamb and draws one leaf', () => {
    const rooms = flat();
    const door = rooms[1].openings.find((o) => o.connectsToRoomId === 'hall')!;
    const twin = twinOf(rooms, door)!.opening;
    // Each half names the jamb from its own side of the wall; the same corner in the world.
    expect(door.hinge).not.toBe(twin.hinge);
    expect(door.swing).not.toBe(twin.swing);
    expect([door, twin].filter((o) => !leafOnOtherSide(o))).toHaveLength(1);
    // The private room's half is the one the leaf swings into.
    expect(door.swing).toBe('in');

    // A door added by hand on a shared wall gets the same treatment…
    const hallSide = rooms[0].openings.find((o) => o.connectsToRoomId === 'bed')!;
    const cleared = removeOpening(rooms, 'hall', hallSide.id);
    const added = addOpening(cleared, 'hall', 'door', hallSide.wallIndex, 0.12, { t: 0.7, hinge: 'right', swing: 'in' });
    const hallDoor = added.rooms[0].openings.find((o) => o.id === added.openingId)!;
    const bedTwin = twinOf(added.rooms, hallDoor)!.opening;
    expect(hallDoor.hinge).toBe('right');
    expect(bedTwin.hinge).toBe('left');
    expect(bedTwin.swing).toBe('out');

    // …and old plans whose halves were both "left" and both "in" are put right.
    const stale = rooms.map((r) => ({ ...r, openings: r.openings.map((o) => ({ ...o, hinge: 'left' as const, swing: 'in' as const })) }));
    const fixed = alignTwins(stale);
    const a = fixed.flatMap((r) => r.openings).find((o) => o.id === door.id)!;
    const b = twinOf(fixed, a)!.opening;
    expect(a.hinge).not.toBe(b.hinge);
    expect(a.swing).not.toBe(b.swing);
    expect(alignTwins(fixed)).toBe(fixed);
  });

  it('moves a door and its twin together, clamped away from the corners', () => {
    const rooms = flat();
    const door = rooms[1].openings.find((o) => o.connectsToRoomId === 'hall')!;
    const moved = moveOpening(rooms, 'bed', door.id, 0.99);
    const next = moved.find((r) => r.id === 'bed')!.openings.find((o) => o.id === door.id)!;
    expect(next.t).toBeLessThan(0.99);
    const twin = twinOf(moved, next)!;
    const a = openingWorldPoint(moved.find((r) => r.id === 'bed')!, next)!;
    const b = openingWorldPoint(twin.room, twin.opening)!;
    expect(a.z).toBeCloseTo(b.z, 5);
  });

  it('projects a point onto an edge with a margin for the opening width', () => {
    const edge = roomEdges(rect('r', 0, 0, 4, 3).polygon)[0];
    expect(projectToEdge(edge, { x: -3, z: 0 }, 0.9)).toBeCloseTo((0.45 + 0.15) / 4, 5);
    expect(projectToEdge(edge, { x: 2, z: 0 }, 0.9)).toBeCloseTo(0.5, 5);
  });

  it('adds a window on a free exterior wall and refuses one on a shared wall', () => {
    const rooms = flat();
    const bed = rooms[1];
    const sharedIndex = bed.openings.find((o) => o.connectsToRoomId === 'hall')!.wallIndex;
    const refused = addOpening(rooms, 'bed', 'window', sharedIndex, 0.12);
    expect(refused.openingId).toBeNull();
    const before = bed.openings.length;
    const added = addOpening(rooms, 'bed', 'window', null, 0.12);
    expect(added.openingId).not.toBeNull();
    expect(added.rooms.find((r) => r.id === 'bed')!.openings).toHaveLength(before + 1);
  });

  it('adds a door on a shared wall together with its twin', () => {
    const rooms = flat();
    const bed = rooms[1];
    const sharedIndex = bed.openings.find((o) => o.connectsToRoomId === 'hall')!.wallIndex;
    const cleared = removeOpening(rooms, 'bed', bed.openings.find((o) => o.connectsToRoomId === 'hall')!.id);
    expect(cleared.find((r) => r.id === 'hall')!.openings.some((o) => o.connectsToRoomId === 'bed')).toBe(false);
    const added = addOpening(cleared, 'bed', 'door', sharedIndex, 0.12);
    const door = added.rooms.find((r) => r.id === 'bed')!.openings.find((o) => o.id === added.openingId)!;
    expect(door.connectsToRoomId).toBe('hall');
    expect(added.rooms.find((r) => r.id === 'hall')!.openings.some((o) => o.connectsToRoomId === 'bed')).toBe(true);
  });

  it('turning a door into a window gives it a sill', () => {
    const rooms = flat();
    const bed = rooms[1];
    const win = bed.openings.find((o) => o.kind === 'window')!;
    const next = updateOpening(rooms, 'bed', win.id, { kind: 'door' });
    const door = next.find((r) => r.id === 'bed')!.openings.find((o) => o.id === win.id)!;
    expect(door.kind).toBe('door');
    expect(door.sillM).toBe(0);
  });
});

describe('dragging openings between walls', () => {
  const exteriorWalls = (room: PlanRoom, sharedX: number) =>
    roomEdges(room.polygon).filter((e) => !(Math.abs(e.a.x - sharedX) < 1e-6 && Math.abs(e.b.x - sharedX) < 1e-6));

  it('finds the nearest wall within reach, preferring the dragged opening’s own room on a shared wall', async () => {
    const { nearestWall } = await import('@/lib/design/plan/openings');
    const rooms = flat();
    // Just outside the bedroom's top wall (z = 0), well within reach.
    const top = nearestWall(rooms, { x: 6, z: -0.1 }, 0.3);
    expect(top?.room.id).toBe('bed');
    expect(top?.edge.a.z === 0 && top?.edge.b.z === 0).toBe(true);
    // The middle of the room is a metre and a half from every wall: nothing in reach.
    expect(nearestWall(rooms, { x: 6, z: 1.5 }, 0.3)).toBeNull();
    // On the shared wall both rooms' copies are equally close; the preferred room wins.
    expect(nearestWall(rooms, { x: 4, z: 1.5 }, 0.3, 'hall')?.room.id).toBe('hall');
    expect(nearestWall(rooms, { x: 4, z: 1.5 }, 0.3, 'bed')?.room.id).toBe('bed');
  });

  it('moves a window to another wall of its room, keeping its width', async () => {
    const { moveOpeningToWall } = await import('@/lib/design/plan/openings');
    const rooms = flat();
    const bed = rooms.find((r) => r.id === 'bed')!;
    const window = bed.openings.find((o) => o.kind === 'window')!;
    const target = exteriorWalls(bed, 4).find((e) => e.index !== window.wallIndex)!;
    const result = moveOpeningToWall(rooms, 'bed', window.id, { roomId: 'bed', wallIndex: target.index, t: 0.5 }, 0.12);
    expect(result.openingId).not.toBeNull();
    const moved = result.rooms.find((r) => r.id === 'bed')!.openings.find((o) => o.id === result.openingId)!;
    expect(moved.wallIndex).toBe(target.index);
    expect(moved.widthM).toBeCloseTo(window.widthM, 5);
    expect(moved.t).toBeCloseTo(0.5, 5);
    expect(result.rooms.find((r) => r.id === 'bed')!.openings.some((o) => o.id === window.id)).toBe(false);
  });

  it('slides along its own wall without changing id, and refuses a window on a shared wall', async () => {
    const { moveOpeningToWall } = await import('@/lib/design/plan/openings');
    const rooms = flat();
    const bed = rooms.find((r) => r.id === 'bed')!;
    const window = bed.openings.find((o) => o.kind === 'window')!;
    const slid = moveOpeningToWall(rooms, 'bed', window.id, { roomId: 'bed', wallIndex: window.wallIndex, t: 0.3 }, 0.12);
    expect(slid.openingId).toBe(window.id);
    const shared = roomEdges(bed.polygon).find((e) => Math.abs(e.a.x - 4) < 1e-6 && Math.abs(e.b.x - 4) < 1e-6)!;
    const refused = moveOpeningToWall(rooms, 'bed', window.id, { roomId: 'bed', wallIndex: shared.index, t: 0.5 }, 0.12);
    expect(refused.openingId).toBeNull();
    expect(refused.rooms).toBe(rooms);
  });

  it('carries a door into the neighbouring room', async () => {
    const { moveOpeningToWall } = await import('@/lib/design/plan/openings');
    const rooms = flat();
    const hall = rooms.find((r) => r.id === 'hall')!;
    const wall = exteriorWalls(hall, 4)[0];
    const added = addOpening(rooms, 'hall', 'door', wall.index, 0.12);
    const bed = added.rooms.find((r) => r.id === 'bed')!;
    const bedWall = exteriorWalls(bed, 4)[0];
    const moved = moveOpeningToWall(added.rooms, 'hall', added.openingId!, { roomId: 'bed', wallIndex: bedWall.index, t: 0.4 }, 0.12);
    expect(moved.openingId).not.toBeNull();
    expect(moved.rooms.find((r) => r.id === 'hall')!.openings.some((o) => o.id === added.openingId)).toBe(false);
    const door = moved.rooms.find((r) => r.id === 'bed')!.openings.find((o) => o.id === moved.openingId)!;
    expect(door.kind).toBe('door');
    expect(door.exterior).toBe(true);
    expect(door.wallIndex).toBe(bedWall.index);
  });

  it('adds at a requested position when one is given', () => {
    const rooms = flat();
    const bed = rooms.find((r) => r.id === 'bed')!;
    const wall = exteriorWalls(bed, 4).find((e) => e.length >= 4)!;
    // 0.3 keeps the 1.4 m window's edge clear of the corner; 0.2 would be clamped to the margin.
    const added = addOpening(rooms, 'bed', 'window', wall.index, 0.12, { t: 0.3 });
    const window = added.rooms.find((r) => r.id === 'bed')!.openings.find((o) => o.id === added.openingId)!;
    expect(window.t).toBeCloseTo(0.3, 5);
  });

  describe('as products', () => {
    const product = (id: number, kind: string, price: number, styleTags: string[] = []): CatalogProduct => ({ id, nameKa: `p${id}`, slug: `p${id}`, brand: null, categorySlug: kind === 'window' ? 'windows' : 'doors', pricePerUnit: price, unit: 'piece', imageUrl: null, colorHex: null, textureUrl: null, model3dKind: kind, model3dUrl: `/models/fixtures/${kind}-${id}.glb`, widthCm: 90, depthCm: 20, heightCm: 210, styleTags, tags: [], isFeatured: false, specs: null, coveragePerUnit: null, store: null });
    const catalog = [product(1, 'door', 500, ['modern']), product(2, 'door', 400, ['vintage']), product(3, 'entrance_door', 1200), product(4, 'window', 450, ['modern'])];

    it('offers doors of the opening\'s own kind first, the style\'s first, then the cheapest', () => {
      const ids = openingCandidates({ kind: 'door', exterior: false }, catalog, 'modern').map((p) => p.id);
      expect(ids).toEqual([1, 2, 3]);
      expect(openingCandidates({ kind: 'door', exterior: true }, catalog, 'modern').map((p) => p.id)).toEqual([3, 1, 2]);
      expect(openingCandidates({ kind: 'window', exterior: true }, catalog, 'vintage').map((p) => p.id)).toEqual([4]);
      expect(openingCandidates({ kind: 'archway', exterior: false }, catalog, 'modern')).toEqual([]);
    });

    it('gives both halves of an interior door the same product, and keeps a chosen one', () => {
      const rooms = withOpeningProducts(flat(), catalog, 'vintage');
      const door = rooms[1].openings.find((o) => o.connectsToRoomId === 'hall')!;
      const twin = twinOf(rooms, door)!.opening;
      expect(door.product?.productId).toBe(2);
      expect(twin.product?.productId).toBe(2);
      expect(door.product?.qty).toBe(1);
      // A window on the bedroom's outside wall is a window product.
      const window = rooms.flatMap((r) => r.openings).find((o) => o.kind === 'window');
      expect(window?.product?.productId).toBe(4);
      // Nothing to do the second time round.
      expect(withOpeningProducts(rooms, catalog, 'vintage')).toBe(rooms);
      // A choice sticks on both halves, and a re-run leaves it alone.
      const chosen = setOpeningProduct(rooms, 'bed', door.id, catalog[0]);
      const again = withOpeningProducts(chosen, catalog, 'vintage');
      expect(again.find((r) => r.id === 'bed')!.openings.find((o) => o.id === door.id)!.product?.productId).toBe(1);
      expect(twinOf(again, door)!.opening.product?.productId).toBe(1);
    });

    it('drops the product when the kind changes, so a door\'s product never sits in a window', () => {
      const rooms = withOpeningProducts(flat(), catalog, 'modern');
      const window = rooms.flatMap((r) => r.openings).find((o) => o.kind === 'window')!;
      const changed = updateOpening(rooms, window.roomId, window.id, { kind: 'door' });
      expect(changed.find((r) => r.id === window.roomId)!.openings.find((o) => o.id === window.id)!.product).toBeNull();
      const refilled = withOpeningProducts(changed, catalog, 'modern');
      // A door now, onto the outside from the bedroom: the hall has the flat's front door, so it is a door, not a second entrance door.
      expect(refilled.find((r) => r.id === window.roomId)!.openings.find((o) => o.id === window.id)!.product?.productId).toBe(1);
      expect(refilled.find((r) => r.id === 'hall')!.openings.find((o) => o.exterior && o.kind === 'door')!.product?.productId).toBe(3);
    });

    it('put a calculation’s entrance door on the front door alone, and its door on every other — an outside one too', () => {
      // The bedroom's window made a door onto a balcony beyond the plan: a second door on an outside wall.
      const rooms = flat();
      const window = rooms.flatMap((r) => r.openings).find((o) => o.kind === 'window')!;
      const plan: FloorPlan = { rooms: updateOpening(rooms, window.roomId, window.id, { kind: 'door' }), metresPerPixel: null, bounds: { width: 8, depth: 3 }, source: 'manual', wallThicknessM: 0.12 };
      const dressed = dressBoard(plan, [], [{ key: 'entrance', product: catalog[2] }, { key: 'door', product: catalog[0] }]);
      const front = dressed.plan.rooms.find((r) => r.id === 'hall')!.openings.find((o) => o.kind === 'door' && o.exterior)!;
      const outside = dressed.plan.rooms.find((r) => r.id === window.roomId)!.openings.find((o) => o.id === window.id)!;
      expect(front.product?.productId).toBe(3);
      expect(outside.product?.productId).toBe(1);
      // One entrance door; the bedroom's door to the hall (both halves, one door) and its outside door.
      expect(dressed.placed).toEqual({ entrance: 1, door: 2 });
    });

    it('follow a change of style where the style chose them, and keep what a person chose — on either half', () => {
      const door = (rooms: PlanRoom[]) => rooms.find((r) => r.id === 'bed')!.openings.find((o) => o.connectsToRoomId === 'hall')!;
      const window = (rooms: PlanRoom[]) => rooms.flatMap((r) => r.openings).find((o) => o.kind === 'window')!;
      const modern = withOpeningProducts(flat(), catalog, 'modern');
      expect(door(modern).product?.productId).toBe(1);
      const vintage = withOpeningProducts(modern, catalog, 'vintage');
      expect(door(vintage).product?.productId).toBe(2);
      expect(twinOf(vintage, door(vintage))!.opening.product?.productId).toBe(2);
      // The person's door stays through any style, and so does the calculation's (put on with no mark).
      const chosen = setOpeningProduct(modern, 'bed', door(modern).id, catalog[0]);
      expect(door(withOpeningProducts(chosen, catalog, 'vintage')).product?.productId).toBe(1);
      const calculated = modern.map((r) => ({ ...r, openings: r.openings.map((o) => (o.kind === 'window' ? { ...o, product: { ...o.product!, productId: 5 } } : o)) }));
      const shop = [...catalog, product(5, 'window', 900)];
      expect(window(withOpeningProducts(calculated, shop, 'vintage')).product?.productId).toBe(5);
      // A product from a plan saved before the mark is the person's.
      const unmarked = modern.map((r) => ({ ...r, openings: r.openings.map(({ styleProductId: _mark, ...o }) => o) }));
      expect(door(withOpeningProducts(unmarked, catalog, 'vintage')).product?.productId).toBe(1);
      // The mark survives a save.
      const saved = planRoomSchema.parse(modern.find((r) => r.id === 'bed'));
      expect(saved.openings.find((o) => o.id === door(modern).id)?.styleProductId).toBe(1);
    });

    it('buy one entrance door, for the flat’s front door, and the style’s door nearest each hole’s width', () => {
      const sized = (id: number, kind: string, widthCm: number, price: number): CatalogProduct => ({ ...product(id, kind, price, ['modern']), widthCm });
      const shop = [sized(10, 'door', 80, 500), sized(11, 'door', 96, 520), sized(12, 'door', 120, 300), sized(13, 'entrance_door', 100, 2500), product(14, 'door', 200, ['vintage'])];
      const outside = (id: string, room: string, wallIndex: number, widthM: number): Opening => ({ id, roomId: room, kind: 'door', wallIndex, t: 0.5, widthM, heightM: 2.1, sillM: 0, exterior: true });
      const hall = { ...rect('hall', 0, 0, 3, 2, 'hallway'), openings: [outside('front', 'hall', 3, 0.95)] };
      const bedroom = { ...rect('bed', 3, 0, 4, 3, 'bedroom'), openings: [outside('bed-out', 'bed', 0, 0.8)] };
      const balcony = { ...rect('bal', 3, 3, 4, 1.2, 'balcony'), openings: [outside('bal-out', 'bal', 2, 0.8)] };
      const rooms = withOpeningProducts([hall, bedroom, balcony], shop, 'modern');
      const productOf = (id: string) => rooms.flatMap((r) => r.openings).find((o) => o.id === id)?.product?.productId;
      expect(productOf('front')).toBe(13);
      // A door onto the outside from a bedroom, or a balcony's, is a door: the 80 cm one in an 80 cm hole.
      expect(productOf('bed-out')).toBe(10);
      expect(productOf('bal-out')).toBe(10);
      // The cheapest of the style's doors only where it is also the nearest in width.
      const wide = withOpeningProducts([hall, { ...bedroom, openings: [outside('bed-out', 'bed', 0, 1.15)] }], shop, 'modern');
      expect(wide.flatMap((r) => r.openings).find((o) => o.id === 'bed-out')?.product?.productId).toBe(12);
    });

    it('hangs one door through the flat — the one nearest all its holes together — not a door per width', () => {
      const sized = (id: number, kind: string, widthCm: number, price: number, name = `p${id}`): CatalogProduct => ({ ...product(id, kind, price, ['modern']), widthCm, nameKa: name, nameEn: name });
      // A grey door made 70 cm wide, a graphite one 80 cm, a glass one 90 cm.
      const shop = [sized(20, 'door', 70, 500, 'grey flush door'), sized(21, 'door', 80, 520, 'graphite flush door'), sized(22, 'door', 90, 480, 'glass door'), sized(23, 'entrance_door', 100, 2500)];
      const inner = (id: string, room: string, wallIndex: number, widthM: number): Opening => ({ id, roomId: room, kind: 'door', wallIndex, t: 0.5, widthM, heightM: 2.1, sillM: 0, exterior: false });
      const bath = { ...rect('bath', 0, 0, 2, 2, 'bathroom'), openings: [inner('to-bath', 'bath', 1, 0.7)] };
      const bed = { ...rect('bed', 2, 0, 4, 3, 'bedroom'), openings: [inner('to-bed', 'bed', 3, 0.8)] };
      const office = { ...rect('office', 6, 0, 3, 3, 'office'), openings: [inner('to-office', 'office', 3, 0.8)] };
      const rooms = withOpeningProducts([bath, bed, office], shop, 'modern');
      const products = new Set(rooms.flatMap((r) => r.openings).map((o) => o.product?.productId));
      // Every door the same: 80 cm suits holes of 70, 80 and 80 cm best together; the glass one goes
      // into no bedroom or bathroom, so it is no door for the whole flat.
      expect([...products]).toEqual([21]);
      // A flat whose doors are all wide takes the wide one — still one for all.
      const wide = withOpeningProducts([{ ...office, openings: [inner('a', 'office', 3, 0.9)] }, { ...rect('liv', 9, 0, 4, 4, 'living_room'), openings: [inner('b', 'liv', 3, 0.92)] }], shop, 'modern');
      expect(new Set(wide.flatMap((r) => r.openings).map((o) => o.product?.productId))).toEqual(new Set([22]));
    });

    it('aligns the twin\'s product with the primary\'s', () => {
      const rooms = withOpeningProducts(flat(), catalog, 'modern');
      const door = rooms[0].openings.find((o) => o.connectsToRoomId === 'bed')!;
      const stale = rooms.map((r) => (r.id === 'bed' ? { ...r, openings: r.openings.map((o) => ({ ...o, product: null })) } : r));
      const aligned = alignTwins(stale);
      expect(twinOf(aligned, door)!.opening.product?.productId).toBe(door.product?.productId);
    });
  });
});

describe('a door in a slanted wall', () => {
  const P = (x: number, z: number): Vec2 => ({ x, z });
  const wall = (id: string, a: Vec2, b: Vec2): Wall => ({ id, a, b, thicknessM: 0.12, origin: 'existing' });
  const base: FloorPlan = { rooms: [], metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', wallThicknessM: 0.12, wallHeightM: 2.8, walls: [] };

  /**
   * A bedroom 6 × 4 m with a toilet cut off its bottom-left corner by a diagonal wall — the
   * toilet's bottom wall runs along the same z as the diagonal's lower end, the case that put
   * the toilet's half of the door in its outside wall.
   */
  function plan(): FloorPlan {
    const built = rebuildRooms(base, [
      wall('top', P(0, 0), P(6, 0)),
      wall('right', P(6, 0), P(6, 4)),
      wall('bottom', P(6, 4), P(0, 4)),
      wall('left', P(0, 4), P(0, 0)),
      wall('slant', P(0, 2), P(3, 4)),
    ]);
    return { ...built, rooms: built.rooms.map((r) => ({ ...r, type: r.areaM2 < 5 ? ('toilet' as const) : ('bedroom' as const) })) };
  }
  const slantOf = (room: PlanRoom) => roomEdges(room.polygon).find((e) => Math.abs(e.dir.x) > 0.3 && Math.abs(e.dir.z) > 0.3)!;
  /** Both halves of the door between the two rooms, each on the edge it is cut in. */
  const halves = (rooms: PlanRoom[]) =>
    rooms.flatMap((r) => r.openings.filter((o) => o.kind === 'door' && o.connectsToRoomId).map((o) => ({ room: r, opening: o, edge: roomEdges(r.polygon).find((e) => e.index === o.wallIndex)! })));
  /** Where a half's centre is in the plan. */
  const at = (h: ReturnType<typeof halves>[number]) => ({ x: h.edge.a.x + (h.edge.b.x - h.edge.a.x) * h.opening.t, z: h.edge.a.z + (h.edge.b.z - h.edge.a.z) * h.opening.t });

  it('gets its door on the slanted wall in both rooms, the two halves opposite each other', () => {
    const p = plan();
    expect(p.rooms.map((r) => r.type).sort()).toEqual(['bedroom', 'toilet']);
    const rooms = p.rooms.map((r) => ({ ...r, openings: [] as Opening[] }));
    deriveOpenings(rooms, p.wallThicknessM);
    const door = halves(rooms);
    expect(door).toHaveLength(2);
    for (const half of door) expect(half.edge.index).toBe(slantOf(half.room).index);
    const [a, b] = door.map(at);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.2);
  });

  it('is cut in the other room on the slanted wall when it is put in by hand', () => {
    const p = plan();
    const bedroom = p.rooms.find((r) => r.type === 'bedroom')!;
    const added = addOpening(p.rooms, bedroom.id, 'door', slantOf(bedroom).index, planWallThickness(p));
    const door = added.rooms.find((r) => r.id === bedroom.id)!.openings.find((o) => o.id === added.openingId)!;
    const twin = twinOf(added.rooms, door)!;
    expect(twin.room.type).toBe('toilet');
    expect(twin.opening.wallIndex).toBe(slantOf(twin.room).index);
  });

  it('has a half that was put in another wall moved back onto the slanted one when the plan is loaded', () => {
    const p = plan();
    const rooms = p.rooms.map((r) => ({ ...r, openings: [] as Opening[] }));
    deriveOpenings(rooms, p.wallThicknessM);
    // The toilet's half, as the axis-matching put it: in its outside wall along z = 4.
    const toilet = rooms.find((r) => r.type === 'toilet')!;
    const outside = roomEdges(toilet.polygon).find((e) => Math.abs(e.a.z - e.b.z) < 1e-6 && e.a.z > 3.9)!;
    const broken = rooms.map((r) => (r.id === toilet.id ? { ...r, openings: r.openings.map((o) => (o.kind === 'door' ? { ...o, wallIndex: outside.index, t: 0.3 } : o)) } : r));
    const repaired = ensureWalls({ ...p, rooms: broken });
    const door = halves(repaired.rooms);
    for (const half of door) expect(half.edge.index).toBe(slantOf(half.room).index);
    const [a, b] = door.map(at);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.2);
    expect(ensureWalls(repaired)).toBe(repaired);
  });
});

describe('two doors between the same two rooms', () => {
  /** A living room 4 × 4 m with an L-shaped hall round its right and bottom sides. */
  function lFlat(): PlanRoom[] {
    const hall = refreshRoom({
      id: 'hall',
      type: 'hallway',
      name: 'hall',
      polygon: [
        { x: 4, z: 0 },
        { x: 6, z: 0 },
        { x: 6, z: 6 },
        { x: 0, z: 6 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
      ],
      heightM: 2.8,
      areaM2: 0,
      perimeterM: 0,
      openings: [],
    });
    return [rect('liv', 0, 0, 4, 4, 'living_room'), hall];
  }
  const edgeAt = (room: PlanRoom, test: (e: ReturnType<typeof roomEdges>[number]) => boolean) => roomEdges(room.polygon).find(test)!.index;
  /** Both doors, 0.9 m each, one in the living room's right wall and one in its bottom wall. */
  function twoDoors(): PlanRoom[] {
    let rooms = lFlat();
    const right = edgeAt(rooms[0], (e) => Math.abs(e.a.x - 4) < 1e-6 && Math.abs(e.b.x - 4) < 1e-6);
    const bottom = edgeAt(rooms[0], (e) => Math.abs(e.a.z - 4) < 1e-6 && Math.abs(e.b.z - 4) < 1e-6);
    const first = addOpening(rooms, 'liv', 'door', right, 0.12, { t: 0.5, widthM: 0.9 });
    rooms = first.rooms;
    // A different stamp: addOpening names a pair after the time it was cut.
    const later = Date.now;
    Date.now = () => later() + 1000;
    try {
      rooms = addOpening(rooms, 'liv', 'door', bottom, 0.12, { t: 0.5, widthM: 0.9 }).rooms;
    } finally {
      Date.now = later;
    }
    return rooms;
  }
  const near = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

  it('pairs each half with the one opposite it, never one half with both', () => {
    const rooms = twoDoors();
    const doors = rooms[0].openings;
    expect(doors).toHaveLength(2);
    const twins = doors.map((d) => twinOf(rooms, d)!);
    expect(twins[0].opening.id).not.toBe(twins[1].opening.id);
    for (const [i, d] of doors.entries()) {
      expect(near(openingWorldPoint(rooms[0], d)!, openingWorldPoint(twins[i].room, twins[i].opening)!)).toBeLessThan(0.2);
      expect(twinOf(rooms, twins[i].opening)!.opening.id).toBe(d.id);
    }
  });

  it('pairs halves that carry no common name by where they are', () => {
    // As the plan reader writes them: each half named on its own, the link only `connectsToRoomId`.
    const rooms = twoDoors().map((r) => ({ ...r, openings: r.openings.map((o, i) => ({ ...o, id: `${r.id}-door-${i}` })) }));
    const twins = rooms[0].openings.map((d) => twinOf(rooms, d)!);
    expect(twins[0].opening.id).not.toBe(twins[1].opening.id);
    for (const [i, d] of rooms[0].openings.entries()) expect(near(openingWorldPoint(rooms[0], d)!, openingWorldPoint(twins[i].room, twins[i].opening)!)).toBeLessThan(0.2);
  });

  it('leaves both doors where they are on load, and moves a half the old pairing displaced back', () => {
    const rooms = twoDoors();
    expect(withOpeningTwins(rooms, 0.12)).toBe(rooms);
    // What the old "first of the same width" pairing saved: both hall halves on one wall.
    const [first, second] = rooms[1].openings;
    const broken = rooms.map((r) => (r.id === 'hall' ? { ...r, openings: [{ ...first, wallIndex: second.wallIndex, t: second.t }, second] } : r));
    const repaired = withOpeningTwins(broken, 0.12);
    const fixed = repaired[1].openings.find((o) => o.id === first.id)!;
    expect(fixed.wallIndex).toBe(first.wallIndex);
    expect(fixed.t).toBeCloseTo(first.t, 5);
  });

  it('moves and removes only the door it is asked to', () => {
    const rooms = twoDoors();
    const [a, b] = rooms[0].openings;
    const bTwin = twinOf(rooms, b)!.opening;
    const moved = moveOpening(rooms, 'liv', a.id, 0.3);
    expect(moved[1].openings.find((o) => o.id === bTwin.id)).toEqual(bTwin);
    const removed = removeOpening(rooms, 'liv', a.id);
    expect(removed[1].openings.map((o) => o.id)).toEqual([bTwin.id]);
  });
});

describe('openings put right when a plan is taken in', () => {
  /** The hallway's edge on the shared wall (x = 4) and the bedroom's. */
  const sharedEdge = (room: PlanRoom) => roomEdges(room.polygon).find((e) => Math.abs(e.a.x - (room.id === 'hall' ? 4 : 4)) < 1e-6 && Math.abs(e.b.x - e.a.x) < 1e-6)!;

  it('cuts the missing half of a door whose other half was lost, in the room behind its wall now', () => {
    const rooms = [rect('hall', 0, 0, 4, 3, 'hallway'), rect('bed', 4, 0, 4, 3, 'bedroom')];
    const edge = sharedEdge(rooms[1]);
    // The bedroom's half still names a room that is not behind this wall (it was re-derived away).
    rooms[1].openings.push({ id: 'd1', kind: 'door', wallIndex: edge.index, t: 0.5, widthM: 0.8, heightM: 2.1, sillM: 0, roomId: 'bed', connectsToRoomId: 'gone', exterior: false, hinge: 'left', swing: 'in' });
    const fixed = withOpeningTwins(rooms, 0.12);
    const door = fixed.find((r) => r.id === 'bed')!.openings.find((o) => o.id === 'd1')!;
    expect(door.connectsToRoomId).toBe('hall');
    const twin = twinOf(fixed, door);
    expect(twin?.room.id).toBe('hall');
  });

  it('fits both halves of a door to the shorter of their two walls', () => {
    // A 0.8 m corridor beside a 4 m bedroom: the door read 1 m wide.
    const rooms = [rect('hall', 3.2, 0, 0.8, 3, 'hallway'), rect('bed', 4.12, 0, 4, 0.7, 'bedroom')];
    const hallEdge = roomEdges(rooms[0].polygon).find((e) => Math.abs(e.a.x - 4) < 1e-6 && Math.abs(e.b.x - 4) < 1e-6)!;
    const bedEdge = roomEdges(rooms[1].polygon).find((e) => Math.abs(e.a.x - 4.12) < 1e-6 && Math.abs(e.b.x - 4.12) < 1e-6)!;
    rooms[0].openings.push({ id: 'h1', kind: 'door', wallIndex: hallEdge.index, t: 0.1, widthM: 1, heightM: 2.1, sillM: 0, roomId: 'hall', connectsToRoomId: 'bed', exterior: false, hinge: 'left', swing: 'out' });
    rooms[1].openings.push({ id: 'bed-hall-d-h1', kind: 'door', wallIndex: bedEdge.index, t: 0.5, widthM: 1, heightM: 2.1, sillM: 0, roomId: 'bed', connectsToRoomId: 'hall', exterior: false, hinge: 'right', swing: 'in' });
    const fixed = alignTwins(rooms);
    const bed = fixed.find((r) => r.id === 'bed')!.openings[0];
    const hall = fixed.find((r) => r.id === 'hall')!.openings[0];
    expect(bed.widthM).toBeLessThan(0.7);
    expect(hall.widthM).toBeCloseTo(bed.widthM, 6);
    const lo = bed.t * bedEdge.length - bed.widthM / 2;
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(bed.t * bedEdge.length + bed.widthM / 2).toBeLessThanOrEqual(bedEdge.length + 1e-6);
  });

  it('moves a window off a door it overlaps on the same wall, and keeps the door', () => {
    const rooms = [rect('living', 0, 0, 5, 4, 'living_room')];
    const edge = roomEdges(rooms[0].polygon)[0];
    rooms[0].openings.push(
      { id: 'door', kind: 'door', wallIndex: edge.index, t: 1.5 / 5, widthM: 1, heightM: 2.1, sillM: 0, roomId: 'living', exterior: true, hinge: 'left', swing: 'in' },
      { id: 'win', kind: 'window', wallIndex: edge.index, t: 0.75 / 5, widthM: 1, heightM: 1.4, sillM: 0.9, roomId: 'living', exterior: true }
    );
    const fixed = separateOverlaps(rooms)[0].openings;
    const door = fixed.find((o) => o.id === 'door')!;
    const win = fixed.find((o) => o.id === 'win')!;
    expect(door.t * 5).toBeCloseTo(1.5, 6);
    const doorSpan = [door.t * 5 - door.widthM / 2, door.t * 5 + door.widthM / 2];
    const winSpan = [win.t * 5 - win.widthM / 2, win.t * 5 + win.widthM / 2];
    expect(winSpan[1] <= doorSpan[0] + 0.02 || winSpan[0] >= doorSpan[1] - 0.02).toBe(true);
    expect(separateOverlaps([rect('x', 0, 0, 3, 3)])[0].openings).toHaveLength(0);
  });
});
