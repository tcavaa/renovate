import { describe, expect, it } from 'vitest';
import { hoodsOverHobs, suggestTechnical } from '@/lib/design/technical/autoTechnical';
import { refreshRoom, roomEdges } from '@/lib/design/plan/planGeometry';
import { kitchenRunZones } from '@/lib/design/rules/rules';
import { ruleViolations } from '@/lib/design/rules/ruleChecks';
import type { FloorPlan, PlacedItem, PlanRoom, TechnicalKind, TechnicalPoint, Vec2 } from '@/lib/design/types';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import { boilerCabinetSize } from '@/lib/design/technical/boilerCabinet';

const P = (x: number, z: number): Vec2 => ({ x, z });
const room = (id: string, type: PlanRoom['type'], x: number, z: number, w: number, d: number): PlanRoom =>
  refreshRoom({ id, type, name: id, polygon: [P(x, z), P(x + w, z), P(x + w, z + d), P(x, z + d)], heightM: 2.8, areaM2: 0, perimeterM: 0, openings: [] });

const planOf = (rooms: PlanRoom[]): FloorPlan => ({ rooms, metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', imageUrl: null, wallThicknessM: 0.12, wallHeightM: 2.8, walls: [] });

let n = 0;
const ids = () => `t${n++}`;
const kindsIn = (points: Array<{ kind: TechnicalKind; roomId: string | null }>, roomId: string) => points.filter((p) => p.roomId === roomId).map((p) => p.kind).sort();

describe('placing the technical points by the rules', () => {
  it('services each room by what it is, and puts one panel and one boiler in the flat', () => {
    const plan = planOf([room('bath', 'bathroom', 0, 0, 2, 2.5), room('kit', 'kitchen', 3, 0, 3, 3), room('hall', 'hallway', 7, 0, 2, 4), room('bed', 'bedroom', 10, 0, 4, 3.5)]);
    const { points } = suggestTechnical(plan, [], ids);

    // A hall 2 m wide takes the boiler's technical cupboard, beside the panel.
    // Not furnished yet: the bathroom's basin and the kitchen's sink cold and hot; the boiler its cold in and hot out.
    expect(kindsIn(points, 'bath')).toEqual(['extractor', 'floor_drain', 'sewer', 'water_hot', 'water_supply']);
    expect(kindsIn(points, 'kit')).toEqual(['extractor', 'gas', 'sewer', 'water_hot', 'water_supply']);
    expect(kindsIn(points, 'hall')).toEqual(['boiler', 'electrical_panel', 'water_hot', 'water_supply']);
    expect(kindsIn(points, 'bed')).toEqual(['ac_unit']);
    // One boiler and one panel for the flat, not one per room that could take them.
    expect(points.filter((p) => p.kind === 'boiler')).toHaveLength(1);
    expect(points.filter((p) => p.kind === 'electrical_panel')).toHaveLength(1);
    // Asking for them is asking to pay for them.
    expect(points.every((p) => p.origin === 'user')).toBe(true);
  });

  it('places nothing a rule cannot decide, and nothing twice', () => {
    // A flat of bedrooms: no water, no waste, no gas — and the panel goes nowhere either.
    const bedrooms = planOf([room('b1', 'bedroom', 0, 0, 4, 3), room('b2', 'bedroom', 5, 0, 4, 3)]);
    const { points } = suggestTechnical(bedrooms, [], ids);
    expect(points.map((p) => p.kind).sort()).toEqual(['ac_unit', 'ac_unit']);

    // Run again over the result and nothing is added: the rooms already have theirs.
    const filled = { ...bedrooms, technical: { points } };
    expect(suggestTechnical(filled, [], ids).points).toHaveLength(0);
  });

  it('brings the water to the wall behind the fixture it serves', () => {
    const plan = planOf([room('bath', 'bathroom', 0, 0, 3, 2)]);
    const sink: PlacedItem = { id: 'i1', slot: 'sink', kind: 'sink', roomId: 'bath', position: P(2.6, 1), rotation: 0, size: { width: 0.6, depth: 0.45, height: 0.85 }, elevationM: 0, product: null, origin: 'style' };
    const { points } = suggestTechnical(plan, [sink], ids);
    const cold = points.find((p) => p.kind === 'water_supply')!;
    const hot = points.find((p) => p.kind === 'water_hot')!;
    // On the wall the basin stands against (x = 3), not in the middle of the room: a pair 15 cm
    // apart, hot on the left as one faces that wall (towards −z), cold on the right.
    for (const p of [cold, hot]) {
      expect(p.position.x).toBeGreaterThan(2.8);
      expect(Math.abs(p.position.z - 1)).toBeLessThan(0.1);
      expect(p.elevationM).toBe(0.55);
    }
    expect(hot.position.z).toBeLessThan(cold.position.z);
    // The waste sits under the basin itself.
    expect(points.find((p) => p.kind === 'sewer')!.position).toEqual({ x: 2.6, z: 1 });
  });

  it('brings a hood marked before the kitchen over the hob of the run laid out since, and moves no pipe', () => {
    const bare = planOf([room('kit', 'kitchen', 0, 0, 4, 3), room('bath', 'bathroom', 5, 0, 2, 2)]);
    const plan = { ...bare, technical: { points: suggestTechnical(bare, [], ids).points } };
    const run: PlacedItem = { id: 'k1', slot: 'kitchen_run', kind: 'kitchen_run', roomId: 'kit', position: P(3.69, 1.6), rotation: -Math.PI / 2, size: { width: 2.4, depth: 0.62, height: 0.92 }, elevationM: 0, product: null, origin: 'style' };
    const { hob } = kitchenRunZones(plan.rooms[0], run, plan.technical.points, [run])!;
    const away = (p: { position: Vec2 }) => Math.hypot(p.position.x - hob.x, p.position.z - hob.z);
    const hoodOf = (of: FloorPlan) => of.technical!.points.find((p) => p.kind === 'extractor' && p.roomId === 'kit')!;
    expect(away(hoodOf(plan))).toBeGreaterThan(0.6);
    const hung = hoodsOverHobs(plan, [run]);
    expect(away(hoodOf(hung))).toBeLessThan(0.15);
    // The pipes, and the bathroom's fan, stay where they were marked.
    const others = (of: FloorPlan) => of.technical!.points.filter((p) => p.id !== hoodOf(of).id);
    expect(others(hung)).toEqual(others(plan));
    // Over its hob already, or with no run to go over: the same plan.
    expect(hoodsOverHobs(hung, [run])).toBe(hung);
    expect(hoodsOverHobs(plan, [])).toBe(plan);
  });

  it('hangs a kitchen’s extractor — a cooker hood — over the run, and never over a window', () => {
    // A 4 × 3 kitchen whose longest walls are z = 0 (a window in it) and z = 3.
    const kitchen = { ...room('kit', 'kitchen', 0, 0, 4, 3), openings: [{ id: 'w1', kind: 'window' as const, wallIndex: 0, t: 0.5, widthM: 1.4, heightM: 1.4, sillM: 0.9, roomId: 'kit', exterior: true }] };
    const bare = suggestTechnical(planOf([kitchen]), [], ids).points.find((p) => p.kind === 'extractor')!;
    // No run to go over: the long wall without the window, not the window's middle.
    expect(bare.position.z).toBeGreaterThan(2.8);

    // The run along the east wall (x = 4), z 0.4–2.8: the sink is taken to be at its first end
    // (no water marked yet, no fridge) and the hob 1.8 m along — the water comes to the sink,
    // the gas and the hood to the hob, on the wall behind the run.
    const run: PlacedItem = { id: 'k1', slot: 'kitchen_run', kind: 'kitchen_run', roomId: 'kit', position: P(3.69, 1.6), rotation: -Math.PI / 2, size: { width: 2.4, depth: 0.62, height: 0.92 }, elevationM: 0, product: null, origin: 'style' };
    const placed = suggestTechnical(planOf([kitchen]), [run], ids).points;
    const hood = placed.find((p) => p.kind === 'extractor')!;
    expect(hood.position.x).toBeGreaterThan(3.85);
    expect(hood.position.z).toBeCloseTo(2.2, 1);
    expect(placed.find((p) => p.kind === 'gas')!.position.z).toBeCloseTo(2.2, 1);
    expect(Math.abs(placed.find((p) => p.kind === 'water_supply')!.position.z - 0.7)).toBeLessThan(0.1);
    expect(Math.abs(placed.find((p) => p.kind === 'water_hot')!.position.z - 0.7)).toBeLessThan(0.1);

    // A bathroom's fan still goes on the outside wall with the window, where the duct goes.
    const bath = { ...room('bath', 'bathroom', 0, 0, 3, 2), openings: [{ id: 'w2', kind: 'window' as const, wallIndex: 0, t: 0.5, widthM: 0.6, heightM: 0.6, sillM: 1.5, roomId: 'bath', exterior: true }] };
    expect(suggestTechnical(planOf([bath]), [], ids).points.find((p) => p.kind === 'extractor')!.position.z).toBeLessThan(0.2);
  });

  it('hangs the boiler in the hall by the entrance, else on the balcony, else in the bathroom, else the old rooms', () => {
    // A strip of rooms side by side: each shares its side walls, so only the top and bottom are outside.
    const strip = (rooms: Array<[PlanRoom['type'], number]>) => {
      let x = 0;
      return planOf(rooms.map(([type, width], i) => {
        const r = room(`r${i}`, type, x, 0, width, 3);
        x += width + 0.12;
        return r;
      }));
    };
    const boilerIn = (plan: FloorPlan) => suggestTechnical(plan, [], ids).points.find((p) => p.kind === 'boiler')!;

    expect(boilerIn(strip([['kitchen', 3], ['balcony', 3], ['hallway', 2], ['bathroom', 3]])).roomId).toBe('r2');
    // A hall too narrow for the cupboard (1.2 m) gives way to the balcony.
    const withBalcony = strip([['kitchen', 3], ['balcony', 3], ['hallway', 1.2], ['bathroom', 3]]);
    expect(boilerIn(withBalcony).roomId).toBe('r1');
    expect(boilerIn(strip([['kitchen', 3], ['hallway', 1.2], ['bathroom', 3]])).roomId).toBe('r2');
    const neither = strip([['kitchen', 3], ['storage', 3], ['living_room', 3]]);
    expect(boilerIn(neither).roomId).toBe('r1');

    // On the balcony and in the old rooms an outside wall — the top (z = 0) or the bottom (z = 3), never the shared sides.
    for (const plan of [withBalcony, neither]) {
      const z = boilerIn(plan).position.z;
      expect(z < 0.2 || z > 2.8).toBe(true);
    }
  });

  it('puts the hall\'s boiler cupboard as near the front door as a clear stretch of wall allows', () => {
    const hall = room('hall', 'hallway', 0, 0, 2, 5);
    // The front door in the bottom wall (z = 5), near its left end.
    const bottom = roomEdges(hall.polygon).find((e) => Math.abs(e.a.z - 5) < 1e-6 && Math.abs(e.b.z - 5) < 1e-6)!;
    const withDoor: PlanRoom = { ...hall, openings: [{ id: 'front', kind: 'door', wallIndex: bottom.index, t: 0.3, widthM: 0.9, heightM: 2.05, sillM: 0, roomId: 'hall', exterior: true }] };
    const boiler = suggestTechnical(planOf([withDoor]), [], ids).points.find((p) => p.kind === 'boiler')!;
    expect(boiler.roomId).toBe('hall');
    expect(boiler.position.z).toBeGreaterThan(3.5);
  });

  it('keeps a bathroom\'s boiler clear of the shower and the bath', () => {
    const bath = room('bath', 'bathroom', 0, 0, 3, 2.5);
    const at = (id: string, slot: PlacedItem['slot'], x: number, z: number, width: number, depth: number): PlacedItem => ({ id, slot, kind: slot, roomId: 'bath', position: P(x, z), rotation: 0, size: { width, depth, height: 0.5 }, elevationM: 0, product: null, origin: 'style' });
    const items = [at('tub', 'bathtub', 0.85, 0.4, 1.7, 0.75), at('shower', 'shower', 2.5, 2.05, 0.9, 0.9)];
    const boiler = suggestTechnical(planOf([bath]), items, ids).points.find((p) => p.kind === 'boiler')!;
    expect(boiler.roomId).toBe('bath');
    expect(ruleViolations(planOf([bath]), items).length).toBe(0);
    expect(ruleViolations({ ...planOf([bath]), technical: { points: [boiler] } }, items).map((v) => v.code)).not.toContain('boiler_by_bath');
  });

  describe('the boiler\'s cupboard and what is already there', () => {
    /** Where along its nearest wall a point is, and which wall. */
    const onWall = (r: PlanRoom, p: Vec2) =>
      roomEdges(r.polygon)
        .map((e) => ({ wall: e.index, s: (p.x - e.a.x) * e.dir.x + (p.z - e.a.z) * e.dir.z, off: Math.abs((p.x - e.a.x) * e.inward.x + (p.z - e.a.z) * e.inward.z), length: e.length }))
        .filter((q) => q.s >= -0.01 && q.s <= q.length + 0.01)
        .sort((a, b) => a.off - b.off)[0];
    const at = (roomId: string, id: string, slot: PlacedItem['slot'], x: number, z: number, width: number, depth: number, height: number, rotation = 0, elevationM = 0): PlacedItem => ({ id, slot, kind: slot, roomId, position: P(x, z), rotation, size: { width, depth, height }, elevationM, product: null, origin: 'style' });

    it('is never on the electrical panel: a hall with no front door has both on its longest wall, apart', () => {
      const hall = room('hall', 'hallway', 0, 0, 2, 4);
      const { points } = suggestTechnical(planOf([hall]), [], ids);
      const boiler = onWall(hall, points.find((p) => p.kind === 'boiler')!.position);
      const panel = onWall(hall, points.find((p) => p.kind === 'electrical_panel')!.position);
      // The panel is outside the 80 cm the cupboard takes of the wall.
      expect(boiler.wall !== panel.wall || Math.abs(boiler.s - panel.s) > 0.4).toBe(true);
    });

    it('stands clear of the hall\'s furniture when a wall has the room, and by the front door all the same', () => {
      const hall = room('hall', 'hallway', 0, 0, 2, 5);
      const bottom = roomEdges(hall.polygon).find((e) => Math.abs(e.a.z - 5) < 1e-6 && Math.abs(e.b.z - 5) < 1e-6)!;
      const withDoor: PlanRoom = { ...hall, openings: [{ id: 'front', kind: 'door', wallIndex: bottom.index, t: 0.3, widthM: 0.9, heightM: 2.05, sillM: 0, roomId: 'hall', exterior: true }] };
      const bare = suggestTechnical(planOf([withDoor]), [], ids).points.find((p) => p.kind === 'boiler')!;
      const spot = onWall(withDoor, bare.position);
      // A console and its mirror where the cupboard went in the bare hall.
      const edge = roomEdges(withDoor.polygon)[spot.wall];
      const facing = Math.atan2(edge.inward.x, edge.inward.z);
      const console = at('hall', 'console', 'dresser', bare.position.x + edge.inward.x * 0.1, bare.position.z + edge.inward.z * 0.1, 0.9, 0.3, 0.8, facing);
      const mirror = at('hall', 'mirror', 'mirror', bare.position.x, bare.position.z, 0.7, 0.05, 1, facing, 1);
      const furnished = suggestTechnical(planOf([withDoor]), [console, mirror], ids).points.find((p) => p.kind === 'boiler')!;
      const moved = onWall(withDoor, furnished.position);
      expect(furnished.roomId).toBe('hall');
      // The cupboard (80 cm) and the console (90 cm) do not share the wall.
      expect(moved.wall !== spot.wall || Math.abs(moved.s - spot.s) >= 0.4 + 0.45).toBe(true);
    });

    it('is not put through a bathroom\'s WC when a wall is clear of it', () => {
      // 3 × 2.5 m: the bath along the top wall, the shower in the bottom right corner; a WC then stands
      // where the boiler went in the room without one.
      const bath = room('bath', 'bathroom', 0, 0, 3, 2.5);
      const wet = [at('bath', 'tub', 'bathtub', 2.15, 0.4, 1.7, 0.75, 0.5), at('bath', 'shower', 'shower', 2.5, 2.05, 0.9, 0.9, 0.5)];
      const bare = suggestTechnical(planOf([bath]), wet, ids).points.find((p) => p.kind === 'boiler')!;
      const spot = onWall(bath, bare.position);
      const edge = roomEdges(bath.polygon)[spot.wall];
      const facing = Math.atan2(edge.inward.x, edge.inward.z);
      const wc = at('bath', 'wc', 'toilet', bare.position.x + edge.inward.x * 0.3, bare.position.z + edge.inward.z * 0.3, 0.4, 0.65, 0.8, facing);
      const furnished = suggestTechnical(planOf([bath]), [...wet, wc], ids).points.find((p) => p.kind === 'boiler')!;
      const moved = onWall(bath, furnished.position);
      expect(furnished.roomId).toBe('bath');
      // The cupboard (62 cm) is beside the WC (40 cm), not over it — and still clear of the shower and the bath.
      expect(moved.wall !== spot.wall || Math.abs(moved.s - spot.s) >= 0.31 + 0.2).toBe(true);
      expect(ruleViolations({ ...planOf([bath]), technical: { points: [furnished] } }, [...wet, wc]).map((v) => v.code)).not.toContain('boiler_by_bath');
    });

    it('is measured at the size of the boiler the style will buy, not a default one', () => {
      // 3 × 2.5 m, a WC 0.8–1.2 m along the top wall: 80 cm of wall left of it holds a default boiler's
      // 62 cm cupboard; the Vintage boiler's 1.2 m makes a cupboard of 1.4 m, which only the 1.8 m
      // right of the WC holds.
      const bath = room('bath', 'bathroom', 0, 0, 3, 2.5);
      const wc = at('bath', 'wc', 'toilet', 1, 0.33, 0.4, 0.65, 0.8);
      const boiler = { id: 9, nameKa: 'b', slug: 'b', categorySlug: 'boilers', pricePerUnit: 100, unit: 'piece', model3dKind: 'boiler', model3dUrl: '/models/b.glb', widthCm: 120, depthCm: 40, heightCm: 90, styleTags: ['vintage'], specs: {} } as unknown as CatalogProduct;
      const cupboardOn = (point: TechnicalPoint) => {
        const spot = onWall(bath, point.position);
        const half = boilerCabinetSize({ sizeM: { width: 1.2, depth: 0.4, height: 0.9 } }, bath).width / 2;
        return { wall: spot.wall, from: spot.s - half, to: spot.s + half, length: spot.length };
      };
      const before = cupboardOn(suggestTechnical(planOf([bath]), [wc], ids).points.find((p) => p.kind === 'boiler')!);
      // Placed by a default boiler, the real cupboard stands through the WC.
      expect(before.wall === 0 && before.to > 0.8 && before.from < 1.2).toBe(true);
      const sized = cupboardOn(suggestTechnical(planOf([bath]), [wc], ids, [], [boiler], 'vintage').points.find((p) => p.kind === 'boiler')!);
      expect(sized.wall !== 0 || sized.from >= 1.2 - 1e-6 || sized.to <= 0.8 + 1e-6).toBe(true);
      expect(sized.from).toBeGreaterThanOrEqual(-1e-6);
      expect(sized.to).toBeLessThanOrEqual(sized.length + 1e-6);
    });

    it('is not put through a hall\'s furniture at the style\'s size where only a default boiler\'s stretch is clear of it', () => {
      // A 4 × 1.5 m hall, the front door in its left wall; wardrobes along the top wall leave 90 cm
      // between them (x 1.0–1.9), a shoe cabinet the whole bottom wall, another the right. A default
      // cupboard (80 cm) fits the gap; the Vintage boiler's 1.4 m fits only by ignoring the furniture.
      // Ignoring the furniture is the last resort at any size: the cupboard goes where it went.
      // (The panel is already on the right wall.)
      const bare = room('hall', 'hallway', 0, 0, 4, 1.5);
      const left = roomEdges(bare.polygon).find((e) => Math.abs(e.a.x) < 1e-6 && Math.abs(e.b.x) < 1e-6)!;
      const hall: PlanRoom = { ...bare, openings: [{ id: 'front', kind: 'door', wallIndex: left.index, t: 0.5, widthM: 0.9, heightM: 2.05, sillM: 0, roomId: 'hall', exterior: true }] };
      const panel: TechnicalPoint = { id: 'panel', kind: 'electrical_panel', roomId: 'hall', position: P(3.92, 0.75), elevationM: 1.4, origin: 'user' };
      const planOfHall = () => ({ ...planOf([hall]), technical: { points: [panel] } });
      const furniture = [
        at('hall', 'w1', 'wardrobe', 0.5, 0.3, 1.0, 0.6, 2.2),
        at('hall', 'w2', 'wardrobe', 2.95, 0.3, 2.1, 0.6, 2.2),
        at('hall', 's1', 'dresser', 2, 1.325, 4, 0.35, 0.9, Math.PI),
        at('hall', 's2', 'dresser', 3.825, 0.75, 1.5, 0.35, 0.9, -Math.PI / 2),
      ];
      const boiler = { id: 9, nameKa: 'b', slug: 'b', categorySlug: 'boilers', pricePerUnit: 100, unit: 'piece', model3dKind: 'boiler', model3dUrl: '/models/b.glb', widthCm: 120, depthCm: 40, heightCm: 90, styleTags: ['vintage'], specs: {} } as unknown as CatalogProduct;
      const unstyled = suggestTechnical(planOfHall(), furniture, ids).points.find((p) => p.kind === 'boiler')!;
      expect(onWall(hall, unstyled.position).wall).toBe(0);
      expect(onWall(hall, unstyled.position).s).toBeCloseTo(1.45, 1);
      const styled = suggestTechnical(planOfHall(), furniture, ids, [], [boiler], 'vintage').points.find((p) => p.kind === 'boiler')!;
      expect(styled.roomId).toBe('hall');
      expect(styled.position.x).toBeCloseTo(unstyled.position.x, 6);
      expect(styled.position.z).toBeCloseTo(unstyled.position.z, 6);
    });
  });

  it('hangs a balcony\'s boiler on the flat\'s wall beside its door when its outside walls are railings', () => {
    // A living room above a balcony of railings on three sides: the door between them on the balcony's top wall.
    const living = room('liv', 'living_room', 0, 0, 4, 3);
    const bare = room('bal', 'balcony', 0, 3.12, 4, 1.5);
    const opening = (id: string, kind: 'door' | 'railing', wallIndex: number, t: number, widthM: number) => ({ id, kind, wallIndex, t, widthM, heightM: kind === 'door' ? 2.05 : 1, sillM: 0, roomId: 'bal', exterior: kind === 'railing' });
    const edgeLength = [4, 1.5, 4, 1.5];
    const balcony: PlanRoom = { ...bare, openings: [opening('d', 'door', 0, 0.3, 0.9), ...[1, 2, 3].map((i) => opening(`rail${i}`, 'railing', i, 0.5, edgeLength[i] - 0.1))] };
    const boiler = suggestTechnical(planOf([living, balcony]), [], ids).points.find((p) => p.kind === 'boiler')!;
    expect(boiler.roomId).toBe('bal');
    // On the top wall (z 3.12), not on a railing, and clear of the door (x 0.75–1.65).
    expect(boiler.position.z).toBeLessThan(3.3);
    expect(boiler.position.x - 0.25).toBeGreaterThan(1.65 + 0.1);
  });

  it('skips a utility room with no outside wall', () => {
    // The storage room is boxed in on every side: kitchen to the left, a bedroom to the right, halls
    // above and below — too narrow (1 m) for the boiler's cupboard.
    const plan = planOf([room('k', 'kitchen', 0, 1.12, 2, 2), room('s', 'storage', 2.12, 1.12, 1.5, 2), room('b', 'bedroom', 3.74, 1.12, 2, 2), room('h1', 'hallway', 0, 0, 6, 1), room('h2', 'hallway', 0, 3.24, 6, 1)]);
    expect(suggestTechnical(plan, [], ids).points.find((p) => p.kind === 'boiler')!.roomId).toBe('k');
  });

  it('feeds every fixture by the sanitary plan: cold and hot to a basin, a shower, a bath and the kitchen sink; cold to a WC, a washer and a dishwasher', () => {
    const at = (id: string, slot: PlacedItem['slot'], x: number, z: number, rotation = 0, width = 0.6, depth = 0.6): PlacedItem => ({ id, slot, kind: slot, roomId: 'bath', position: P(x, z), rotation, size: { width, depth, height: 0.9 }, elevationM: 0, product: null, origin: 'style' });
    // A 3 × 2.5 bathroom: everything against the top wall (z = 0), facing into the room.
    const bath = planOf([room('bath', 'bathroom', 0, 0, 3, 2.5)]);
    const fixtures = [at('basin', 'sink', 0.4, 0.25), at('wc', 'toilet', 1.2, 0.3), at('shower', 'shower', 2.5, 0.45, 0, 0.9, 0.9), at('washer', 'washer', 2.5, 2.2, Math.PI)];
    const { points } = suggestTechnical(bath, fixtures, ids);
    // (The flat's boiler is in this bathroom too; its pipes, high under it, are left out here.)
    const water = points.filter((p) => (p.kind === 'water_supply' || p.kind === 'water_hot') && p.elevationM! < 1.2);
    const nearTo = (x: number, z: number) => water.filter((p) => Math.hypot(p.position.x - x, p.position.z - z) < 0.3).map((p) => p.kind).sort();
    expect(nearTo(0.4, 0.08)).toEqual(['water_hot', 'water_supply']);
    expect(nearTo(1.2, 0.08)).toEqual(['water_supply']);
    expect(nearTo(2.5, 0.08)).toEqual(['water_hot', 'water_supply']);
    expect(nearTo(2.5, 2.42)).toEqual(['water_supply']);
    expect(water).toHaveLength(6);
    // Facing the top wall (−z) hot is on the left (−x).
    const basinHot = water.find((p) => p.kind === 'water_hot' && p.position.x < 1)!;
    const basinCold = water.find((p) => p.kind === 'water_supply' && p.position.x < 1)!;
    expect(basinHot.position.x).toBeLessThan(basinCold.position.x);
    expect(basinCold.position.x - basinHot.position.x).toBeCloseTo(0.15, 1);
    // The shower's mixer is higher than the basin's.
    expect(water.find((p) => p.kind === 'water_hot' && p.position.x > 2)!.elevationM).toBe(1.0);

    // Run again: nothing more.
    expect(suggestTechnical({ ...bath, technical: { points } }, fixtures, ids).points).toHaveLength(0);

    // A kitchen run long enough for a dishwasher: the sink cold and hot, the dishwasher cold.
    const kitchen = planOf([room('kit', 'kitchen', 0, 0, 4, 3)]);
    const run: PlacedItem = { id: 'k1', slot: 'kitchen_run', kind: 'kitchen_run', roomId: 'kit', position: P(2, 0.3), rotation: 0, size: { width: 2.4, depth: 0.6, height: 0.9 }, elevationM: 0, product: null, origin: 'style' };
    const kitchenWater = suggestTechnical(kitchen, [run], ids).points.filter((p) => p.kind === 'water_supply' || p.kind === 'water_hot');
    expect(kitchenWater.map((p) => p.kind).sort()).toEqual(['water_hot', 'water_supply', 'water_supply', 'water_supply', 'water_hot'].sort());
  });

  it('feeds a WC and the basin beside it each their own pipes', () => {
    const wc = planOf([room('wc', 'toilet', 0, 0, 1.6, 1.6)]);
    const items: PlacedItem[] = [
      { id: 'w', slot: 'toilet', kind: 'toilet', roomId: 'wc', position: P(0.4, 0.3), rotation: 0, size: { width: 0.4, depth: 0.6, height: 0.8 }, elevationM: 0, product: null, origin: 'style' },
      { id: 's', slot: 'sink', kind: 'sink', roomId: 'wc', position: P(0.9, 0.2), rotation: 0, size: { width: 0.45, depth: 0.35, height: 0.85 }, elevationM: 0, product: null, origin: 'style' },
    ];
    const water = suggestTechnical(wc, items, ids).points.filter((p) => p.kind.startsWith('water'));
    expect(water.map((p) => `${p.kind}@${p.elevationM}`).sort()).toEqual(['water_hot@0.55', 'water_supply@0.2', 'water_supply@0.55']);
  });

  it('gives a toilet room cold water only, and the boiler a cold inlet and a hot outlet under it', () => {
    const plan = planOf([room('wc', 'toilet', 0, 0, 1.2, 1.6), room('bal', 'balcony', 2, 0, 3, 1.5)]);
    const { points } = suggestTechnical(plan, [], ids);
    expect(kindsIn(points, 'wc').filter((k) => k.startsWith('water'))).toEqual(['water_supply']);
    const boiler = points.find((p) => p.kind === 'boiler')!;
    const pipes = points.filter((p) => p.roomId === 'bal' && p.kind.startsWith('water'));
    expect(pipes.map((p) => p.kind).sort()).toEqual(['water_hot', 'water_supply']);
    for (const p of pipes) {
      expect(p.elevationM).toBeCloseTo(boiler.elevationM! - 0.15, 2);
      expect(Math.hypot(p.position.x - boiler.position.x, p.position.z - boiler.position.z)).toBeLessThan(0.1);
    }
  });
});
