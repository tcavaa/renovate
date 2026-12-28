import { describe, expect, it } from 'vitest';
import { calculationCost, calculationEstimate, calculatorSheet, furnitureTicks, placedQuantity, boardWithPicks, type CalculationInput } from '@/lib/summary/calculatorSheet';
import { calculatorRoomsFromPlan, deriveOpenings } from '@/lib/design/plan/planGeometry';
import { rebuildRooms } from '@/lib/design/plan/walls';
import { suggestTechnical } from '@/lib/design/technical/autoTechnical';
import { suggestRadiators } from '@/lib/design/technical/radiators';
import { standardElectrical } from '@/lib/design/technical/electrical';
import { priceScene } from '@/lib/design/budget/pricing';
import { applyBoardPicks, applyFinishPicks, picksFromCalculator } from '@/lib/design/fromCalculator';
import { catalogProductFromPick } from '@/lib/design/finishes/roomFinishes';
import { CONTINGENCY_PCT } from '@/lib/calculator/constants';
import { tickFor } from '@/lib/design/budget/ticks';
import type { SelectedProduct } from '@/lib/calculator/types';
import type { DesignScene, FloorPlan, SceneStore, Vec2, Wall } from '@/lib/design/types';

/**
 * The calculator's sheet is priced by the design's own function (`priceScene`): a calculation
 * and a design of the same flat, with the same products, come to the same sheet.
 */

const P = (x: number, z: number): Vec2 => ({ x, z });
const wall = (id: string, a: Vec2, b: Vec2): Wall => ({ id, a, b, thicknessM: 0.12, origin: 'existing' });
const base: FloorPlan = { rooms: [], metresPerPixel: null, bounds: { width: 0, depth: 0 }, source: 'manual', wallThicknessM: 0.12, wallHeightM: 2.7, walls: [] };

/** A living room and a bathroom side by side (5 × 4 and 3 × 4), their doors and windows as the parser would infer them. */
function drawnFlat(): FloorPlan {
  const drawn = rebuildRooms(base, [wall('top', P(0, 0), P(8, 0)), wall('right', P(8, 0), P(8, 4)), wall('bottom', P(8, 4), P(0, 4)), wall('left', P(0, 4), P(0, 0)), wall('mid', P(5, 0), P(5, 4))]);
  const rooms = drawn.rooms.map((r) => {
    const living = r.polygon.some((p) => p.x < 1);
    return { ...r, id: living ? 'liv' : 'bath', type: living ? ('living_room' as const) : ('bathroom' as const), name: living ? 'მისაღები' : 'აბაზანა', heightM: 2.7 };
  });
  deriveOpenings(rooms, 0.12);
  return { ...drawn, rooms };
}

/** The flat with its technical part placed by the standards, as "place automatically" does. */
function standardFlat(): { plan: FloorPlan; electrical: ReturnType<typeof standardElectrical> } {
  let n = 0;
  const nextId = () => `t${n++}`;
  const drawn = drawnFlat();
  const points = suggestTechnical(drawn, [], nextId).points;
  let plan: FloorPlan = { ...drawn, technical: { points } };
  plan = { ...plan, technical: { points: [...points, ...suggestRadiators(plan, nextId)] } };
  return { plan, electrical: standardElectrical(plan) };
}

const store: SceneStore = { id: 5, nameKa: 'Domus', logoUrl: null, websiteUrl: null, phone: null, address: null, city: null, rating: null, deliveryDays: 3, deliveryFeeGel: 40 };
const pick = (productId: number, price: number, extra: Partial<SelectedProduct> = {}): SelectedProduct => ({ productId, nameKa: `p${productId}`, pricePerUnit: price, unit: 'piece', qty: 1, totalPrice: price, imageUrl: null, ...extra });

const finish = (surfaces: string[]) => ({ textureUrl: '/textures/t.webp', specs: { surfaces } });
const laminate = pick(1, 40, { unit: 'm2', categorySlug: 'laminate', roomId: 'liv', surface: 'floor', ...finish(['floor']) });
const paint = pick(2, 60, { unit: 'liter', categorySlug: 'paint', coveragePerUnit: 10, roomId: 'liv', surface: 'wall', ...finish(['wall']) });
const floorTile = pick(3, 55, { unit: 'm2', categorySlug: 'floor-tiles', roomId: 'bath', surface: 'floor', ...finish(['floor']) });
const wallTile = pick(4, 45, { unit: 'm2', categorySlug: 'wall-tiles', roomId: 'bath', surface: 'wall', ...finish(['wall']) });
const door = pick(10, 480, { categorySlug: 'doors', model3dKind: 'door' });
const entrance = pick(11, 1350, { categorySlug: 'doors', model3dKind: 'entrance_door' });
const window_ = pick(12, 430, { categorySlug: 'windows', model3dKind: 'window' });
const socket = pick(13, 18, { categorySlug: 'sockets-switches', model3dKind: 'socket' });
const radiator = pick(14, 32, { categorySlug: 'radiators', model3dKind: 'radiator', specs: { wattsPerSection: 150 } });
const skirting = pick(15, 9, { unit: 'linear_m', categorySlug: 'skirting' });
const basin = pick(16, 540, { categorySlug: 'sanitary', model3dKind: 'sink' });

const finishes = { 'laminate_room:liv': laminate, 'paint_room:liv': paint, 'floor-tiles_room:bath': floorTile, 'wall-tiles_room:bath': wallTile };
const wholeFlat = { doors_global: door, 'entrance-doors_global': entrance, windows_global: window_, 'sockets-switches_global': socket, radiators_global: radiator, skirting_global: skirting };

function input(extra: Partial<CalculationInput> = {}): CalculationInput {
  const { plan, electrical } = standardFlat();
  return {
    rooms: calculatorRoomsFromPlan(plan),
    homeState: 'white_frame',
    picks: { selectedProducts: { ...finishes, ...wholeFlat, sanitary_global: basin }, selectedFurniture: { liv: [pick(7, 2450), pick(7, 2450), pick(8, 300)] } },
    board: plan,
    electrical,
    storeOf: (id) => (id === 7 || id === 10 ? store : null),
    ...extra,
  };
}

describe('a balcony and the doors on the sheet', () => {
  /** The drawn flat with its second room a balcony, open (a railing) along its outer side. */
  function withBalcony(): FloorPlan {
    const plan = drawnFlat();
    const rooms = plan.rooms.map((r) => {
      if (r.id !== 'bath') return r;
      const side = r.polygon.findIndex((p, i) => p.x > 7 && r.polygon[(i + 1) % r.polygon.length].x > 7);
      const a = r.polygon[side];
      const b = r.polygon[(side + 1) % r.polygon.length];
      const railing = { id: 'rail', roomId: 'bath', kind: 'railing' as const, wallIndex: side, t: 0.5, widthM: Math.abs(b.z - a.z), heightM: 1, sillM: 0, exterior: true };
      return { ...r, type: 'balcony' as const, name: 'აივანი', openings: [...r.openings.filter((o) => o.wallIndex !== side), railing] };
    });
    return { ...plan, rooms };
  }

  it('finishes its floor and its walls less the railing, and no ceiling', () => {
    const plan = withBalcony();
    const rooms = calculatorRoomsFromPlan(plan);
    const [living, balcony] = ['liv', 'bath'].map((id) => rooms.find((r) => r.id === id)!);
    const qty = (key: string) => calculatorSheet({ rooms, homeState: 'black_frame', picks: { selectedProducts: {}, selectedFurniture: {} }, board: plan }).lines.find((l) => l.key === key)?.qty;
    const railing = plan.rooms.find((r) => r.id === 'bath')!.openings.find((o) => o.kind === 'railing')!;
    // The railing's side is no wall at all, floor to ceiling.
    expect(balcony.wallM2).toBeLessThanOrEqual(balcony.perimeterM * 2.7 - railing.widthM * 2.7 + 0.01);
    expect(qty('ceiling_gypsum')).toBeCloseTo(living.floorM2, 2);
    expect(qty('ceiling_board')).toBeCloseTo(living.floorM2, 2);
    expect(qty('floor_screed')).toBeCloseTo(living.floorM2 + balcony.floorM2, 2);
    expect(qty('paint_walls')).toBeCloseTo(living.wallM2 + balcony.wallM2, 2);
    expect(qty('plaster_walls')).toBeCloseTo(living.wallM2 + balcony.wallM2, 2);
  });

  it('charges the doors and windows in every condition but a green frame, and none that is ticked off', () => {
    for (const homeState of ['white_frame', 'black_frame', 'old_renovation'] as const) {
      const sheet = calculatorSheet(input({ homeState }));
      const theirs = sheet.lines.filter((l) => l.section === 'openings' || l.key === 'door_install');
      expect(sheet.cost.openingsTotal, homeState).toBeGreaterThan(0);
      expect(theirs.some((l) => l.key === 'door_install')).toBe(true);
      const off = calculatorSheet(input({ homeState, edits: { excluded: theirs.map((l) => l.tick!) } }));
      expect(off.cost.openingsTotal).toBe(0);
      expect(off.grandTotal).toBeLessThan(sheet.grandTotal);
      expect(off.lines.find((l) => l.key === 'door_install')?.excluded).toBe(true);
    }
    expect(calculatorSheet(input({ homeState: 'green_frame' })).cost.openingsTotal).toBe(0);
  });
});

describe('what the flat already has', () => {
  const withExisting = (existing: string[], extra: Partial<CalculationInput> = {}) => {
    const base = input(extra);
    return calculatorSheet({ ...base, board: { ...base.board!, technical: { ...base.board!.technical!, existing } } });
  };

  it('leaves the doors and windows out with their fitting, by one tick', () => {
    const all = calculatorSheet(input());
    const sheet = withExisting(['openings']);
    expect(all.lines.some((l) => l.section === 'openings')).toBe(true);
    expect(sheet.lines.some((l) => l.section === 'openings' || l.key === 'door_install')).toBe(false);
    expect(sheet.grandTotal).toBeLessThan(all.grandTotal);
  });

  it('charges a green frame for its doors once they are unticked', () => {
    const kept = calculatorSheet(input({ homeState: 'green_frame' }));
    const sheet = withExisting(['electrical', 'plumbing', 'heating'], { homeState: 'green_frame' });
    expect(sheet.cost.openingsTotal).toBeGreaterThan(0);
    expect(sheet.lines.some((l) => l.key === 'door_install')).toBe(true);
    // Nothing else of the flat is redone for it.
    const others = (s: typeof sheet) => s.lines.filter((l) => l.section !== 'openings' && l.key !== 'door_install' && l.section !== 'delivery').map((l) => `${l.key}:${l.total}`);
    expect(others(sheet)).toEqual(others(kept));
  });

  it('leaves out a pick the board has no place for, too, and keeps the picks that are none of it', () => {
    const base = input();
    const bare = { ...base.board!, rooms: base.board!.rooms.map((r) => ({ ...r, openings: [] })), technical: { points: [] as never[] } };
    const picks = { selectedProducts: { doors_global: door, radiators_global: radiator, sanitary_global: basin }, selectedFurniture: {} };
    const ticks = (existing: string[]) => calculatorSheet({ ...base, picks, electrical: [], board: { ...bare, technical: { points: [], existing } } }).lines.map((l) => l.tick);
    expect(ticks([])).toEqual(expect.arrayContaining([tickFor.pick('doors_global'), tickFor.pick('radiators_global'), tickFor.pick('sanitary_global')]));
    const left = ticks(['openings', 'heating']);
    expect(left).toContain(tickFor.pick('sanitary_global'));
    expect(left).not.toContain(tickFor.pick('doors_global'));
    expect(left).not.toContain(tickFor.pick('radiators_global'));
  });
});

describe('a calculation is priced as a design', () => {
  it('comes to the same sheet as a design of the same flat with the same products — furniture aside', () => {
    const calculation = input({ picks: { selectedProducts: { ...finishes, ...wholeFlat }, selectedFurniture: {} } });
    const cost = calculationCost(calculation);
    // The design the calculator hands over: its board dressed in the picks — with no shops, which
    // a calculator pick does not record (`handOffToDesign`) — then, as the flat is laid out, the
    // picks put on it again as the catalogue's products (`applyBoardPicks`), and each room's floor
    // and walls laid by the design's own `applyFinishPicks` from the picks as they travel.
    const handed = boardWithPicks(calculation.board!, calculation.electrical!, calculation.picks.selectedProducts);
    expect(handed.plan.rooms.flatMap((r) => r.openings).find((o) => o.product?.productId === 10)?.product?.store).toBeNull();
    const catalog = Object.values(calculation.picks.selectedProducts).map((p) => ({ ...catalogProductFromPick(p), store: calculation.storeOf!(p.productId) ?? null }));
    const picks = picksFromCalculator(calculation.picks.selectedProducts, {});
    const dressed = applyBoardPicks(handed.plan, handed.electrical, picks, catalog);
    // The door is the shop's again, so it is ordered from that shop and counted in its basket.
    const doors = dressed.plan.rooms.flatMap((r) => r.openings).filter((o) => o.kind === 'door' && !o.exterior);
    expect(doors.length).toBeGreaterThan(0);
    expect(doors.every((o) => o.product?.productId === 10 && o.product.store?.id === 5)).toBe(true);
    const designFinishes = applyFinishPicks([], dressed.plan, picks, catalog);
    const scene: DesignScene = { styleId: 'modern', mode: 'full', budgetGel: null, items: [], finishes: designFinishes, electrical: dressed.electrical };
    const design = priceScene(dressed.plan, scene, { homeState: 'white_frame' });
    expect(design.lines.some((l) => l.section === 'delivery')).toBe(true);
    expect(cost.grandTotal).toBe(design.grandTotal);
    expect(cost.contingencyTotal).toBe(design.contingencyTotal);
    const shape = (lines: typeof cost.lines) => lines.map((l) => `${l.section}|${l.key}|${l.qty}|${l.unitPrice}|${l.total}`).sort();
    expect(shape(cost.lines)).toEqual(shape(design.lines));
  });

  it('puts a product picked for the whole flat on every one of its kind on the board', () => {
    const { plan, electrical } = standardFlat();
    const dressed = boardWithPicks(plan, electrical, wholeFlat);
    const openings = dressed.plan.rooms.flatMap((r) => r.openings);
    expect(openings.filter((o) => o.kind === 'door' && !o.exterior).every((o) => o.product?.productId === 10)).toBe(true);
    expect(openings.filter((o) => o.kind === 'door' && o.exterior).every((o) => o.product?.productId === 11)).toBe(true);
    expect(openings.filter((o) => o.kind === 'window').every((o) => o.product?.productId === 12)).toBe(true);
    // One interior door is two halves and one door.
    expect(dressed.placed.doors_global).toBe(1);
    const radiators = (dressed.plan.technical?.points ?? []).filter((p) => p.kind === 'radiator' && !p.towelRail);
    expect(radiators.length).toBeGreaterThan(0);
    expect(radiators.every((p) => p.product?.productId === 14 && (p.product?.qty ?? 0) >= 4)).toBe(true);
    // A bathroom's towel rail keeps no radiator product.
    expect((dressed.plan.technical?.points ?? []).filter((p) => p.towelRail).every((p) => !p.product)).toBe(true);
    expect(dressed.electrical.filter((p) => p.kind === 'socket').every((p) => p.product?.productId === 13)).toBe(true);
    expect(dressed.trims).toHaveLength(plan.rooms.length);
    // Bought for what it goes on: a radiator by its sections, a moulding by the metre.
    expect(placedQuantity(plan, electrical, 'radiators_global', radiator)).toBe(radiators.reduce((s, p) => s + (p.product?.qty ?? 0), 0));
    expect(placedQuantity(plan, electrical, 'skirting_global', skirting)).toBeGreaterThan(10);
    expect(placedQuantity(plan, electrical, 'sanitary_global', basin)).toBeNull();
  });

  it('buys one entrance door, for the front door, where the board has another door to the outside — the works priced as before', () => {
    const { plan, electrical } = standardFlat();
    // The living room's window made a door to a balcony beyond the board.
    const window = plan.rooms.find((r) => r.id === 'liv')!.openings.find((o) => o.kind === 'window')!;
    const rooms = plan.rooms.map((r) => (r.id === 'liv' ? { ...r, openings: r.openings.map((o) => (o.id === window.id ? { ...o, kind: 'door' as const, sillM: 0, heightM: 2.05, exterior: true } : o)) } : r));
    const twoOut: FloorPlan = { ...plan, rooms: [...rooms, { ...rooms[0], id: 'hall', type: 'hallway', name: 'hall', polygon: rooms[0].polygon.map((p) => ({ x: p.x - 20, z: p.z })), openings: [{ id: 'front', kind: 'door', wallIndex: 0, t: 0.5, widthM: 0.9, heightM: 2.05, sillM: 0, roomId: 'hall', exterior: true }] }] };
    const priced = (selectedProducts: Record<string, SelectedProduct>) => calculationCost({ rooms: calculatorRoomsFromPlan(twoOut), homeState: 'white_frame', picks: { selectedProducts, selectedFurniture: {} }, board: twoOut, electrical });
    const lines = priced({ doors_global: door, 'entrance-doors_global': entrance }).lines;
    expect(lines.find((l) => l.key === 'product-11')?.qty).toBe(1);
    expect(lines.find((l) => l.key === 'product-10')?.roomName).toContain('მისაღები');
    // The renovation's materials and labour do not read the picks.
    const works = (cost: ReturnType<typeof priced>) => cost.lines.filter((l) => l.section !== 'openings').map((l) => `${l.key}:${l.total}`);
    expect(works(priced({ doors_global: door, 'entrance-doors_global': entrance }))).toEqual(works(priced({})));
    // With nothing picked, the front door is estimated as an entrance door and the door to the
    // balcony as a glazed balcony door, in the windows' category (decision 7) — not a second entrance door.
    const unpicked = priced({}).lines.filter((l) => l.section === 'openings' && l.estimated);
    expect(unpicked.filter((l) => l.key === 'entrance_door')).toHaveLength(1);
    expect(unpicked.find((l) => l.key === 'balcony_door')).toMatchObject({ unit: 'm2', roomName: expect.stringContaining('მისაღები') });
  });

  it('prices what the board has no place for as the calculator’s own lines, under the shop that sells it', () => {
    const sheet = calculatorSheet(input());
    const basinLine = sheet.lines.find((l) => l.tick === tickFor.pick('sanitary_global'))!;
    expect(basinLine).toMatchObject({ section: 'products', bucket: 'products', total: 540 });
    // A door on the board is the door's product line, not a pick line.
    expect(sheet.lines.find((l) => l.tick === tickFor.pick('doors_global'))).toBeUndefined();
    expect(sheet.lines.find((l) => l.tick === tickFor.opening(10))?.product?.store?.id).toBe(5);
    // The same bed picked twice for one room is two lines with two keys.
    expect(furnitureTicks(input().picks.selectedFurniture).map((f) => f.tick)).toEqual([tickFor.furniture('liv', 7, 0), tickFor.furniture('liv', 7, 1), tickFor.furniture('liv', 8, 0)]);
    expect(sheet.lines.filter((l) => l.bucket === 'furniture')).toHaveLength(3);
    // Every line keyed once, and the four subtotals come to the sheet's total.
    const ticks = sheet.lines.filter((l) => l.section !== 'delivery').map((l) => l.tick);
    expect(ticks.every(Boolean)).toBe(true);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect(sheet.subtotalMaterials + sheet.subtotalProducts + sheet.subtotalFurniture + sheet.subtotalWorkers).toBeCloseTo(sheet.grandTotal, 1);
  });

  it('sets a renovation’s contingency at 15% of its materials and labour — never of what is bought', () => {
    const sheet = calculatorSheet(input());
    const works = sheet.lines.filter((l) => !l.excluded && (l.section === 'materials' || l.section === 'labour')).reduce((s, l) => s + l.total, 0);
    expect(sheet.contingency).toBeCloseTo((works * CONTINGENCY_PCT) / 100, 2);
    expect(sheet.grandTotalWithMargin).toBeCloseTo(sheet.grandTotal + sheet.contingency, 2);
    // More furniture, the same contingency.
    const more = calculatorSheet(input({ picks: { ...input().picks, selectedFurniture: { liv: [pick(7, 2450), pick(9, 9000)] } } }));
    expect(more.contingency).toBe(sheet.contingency);
  });

  it('counts what the board cannot say from the rooms: a door a room, the points by room type', () => {
    const bare = drawnFlat();
    const noDoorways: FloorPlan = { ...bare, rooms: bare.rooms.map((r) => ({ ...r, openings: [] })) };
    const cost = calculationCost({ ...input(), board: noDoorways, electrical: [], picks: { selectedProducts: {}, selectedFurniture: {} } });
    expect(cost.lines.find((l) => l.key === 'door_install')?.qty).toBe(2);
    // No point placed: the electrician's points are the room types' usual count.
    expect(cost.lines.find((l) => l.key === 'electric_point')?.qty).toBeGreaterThan(0);
    // With the standards placed, the doors and points are the board's.
    const placed = calculationCost({ ...input(), picks: { selectedProducts: {}, selectedFurniture: {} } });
    const { plan, electrical } = standardFlat();
    const doors = plan.rooms.reduce((n, r) => n + r.openings.filter((o) => o.kind === 'door' && (!o.connectsToRoomId || r.id < o.connectsToRoomId)).length, 0);
    expect(placed.lines.find((l) => l.key === 'door_install')?.qty).toBe(doors);
    expect(placed.lines.find((l) => l.key === 'electric_point')?.qty).toBeGreaterThanOrEqual(electrical.length);
  });

  it('takes any kind of line out — a material, a labour line, one of two beds — and keeps the original beside', () => {
    const plain = calculatorSheet(input());
    const material = plain.lines.find((l) => l.section === 'materials')!;
    const labour = plain.lines.find((l) => l.section === 'labour')!;
    const sheet = calculatorSheet(input({ edits: { excluded: [material.tick!, labour.tick!, tickFor.furniture('liv', 7, 1)] } }));
    expect(sheet.excludedCount).toBe(3);
    expect(sheet.original?.grandTotal).toBe(plain.grandTotal);
    expect(sheet.subtotalFurniture).toBeCloseTo(plain.subtotalFurniture - 2450, 2);
    expect(sheet.subtotalWorkers).toBeCloseTo(plain.subtotalWorkers - labour.total, 2);
    // Still on the sheet, where it stood.
    expect(sheet.lines.map((l) => l.tick)).toEqual(plain.lines.map((l) => l.tick));
  });

  it('counts a quantity the person set, shows the one that was worked out, and lets a tick outrank it', () => {
    const basinTick = tickFor.pick('sanitary_global');
    const sheet = calculatorSheet(input({ edits: { quantities: { [basinTick]: 2 } } }));
    const line = sheet.lines.find((l) => l.tick === basinTick)!;
    expect(line).toMatchObject({ qty: 2, originalQty: 1, total: 1080 });
    expect(sheet.changedCount).toBe(1);
    const both = calculatorSheet(input({ edits: { quantities: { [basinTick]: 2 }, excluded: [basinTick] } }));
    expect(both.lines.find((l) => l.tick === basinTick)?.excluded).toBe(true);
    expect(both.subtotalProducts).toBeCloseTo(sheet.subtotalProducts - 1080, 1);
  });
});

describe('a pick goes on the board instead of beside it', () => {
  it('puts a switch the catalogue gives no kind on every switch, charged once', () => {
    const { plan, electrical } = standardFlat();
    const legrand = pick(34, 22, { nameKa: 'ამომრთველი Legrand — ელეგანტი', categorySlug: 'sockets-switches', model3dKind: null });
    const dressed = boardWithPicks(plan, electrical, { 'sockets-switches_global': legrand }, () => null);
    const switches = electrical.filter((p) => p.kind === 'switch').length;
    expect(switches).toBeGreaterThan(0);
    expect(dressed.placed['sockets-switches_global']).toBe(switches);
    const cost = calculationCost({ ...input(), picks: { selectedProducts: { 'sockets-switches_global': legrand }, selectedFurniture: {} } });
    expect(cost.lines.filter((l) => l.section === 'products')).toHaveLength(0);
  });

  it('lays a floor as what was picked for it, on the sheet and at the materials step', () => {
    const flat = drawnFlat();
    const kitchen: FloorPlan = { ...flat, rooms: flat.rooms.map((r) => (r.id === 'liv' ? { ...r, type: 'kitchen' as const } : r)) };
    const rooms = calculatorRoomsFromPlan(kitchen);
    const given = { ...input({ board: kitchen, rooms, electrical: [] }), picks: { selectedProducts: { 'laminate_room:liv': laminate }, selectedFurniture: {} } };
    const tiling = (lines: Array<{ key?: string; qty: number }>) => lines.find((l) => l.key === 'kitchen_tiling')?.qty ?? 0;
    expect(tiling(calculationCost(given).lines.filter((l) => l.section === 'labour'))).toBe(0);
    expect(tiling(calculationEstimate({ ...given, selectedProducts: given.picks.selectedProducts }).workerCosts)).toBe(0);
    expect(tiling(calculationEstimate(given).workerCosts)).toBeGreaterThan(10);
  });
});

describe('a trade placed only in part', () => {
  const bare = () => {
    const plan = drawnFlat();
    return input({ board: plan, electrical: [], picks: { selectedProducts: {}, selectedFurniture: {} } });
  };
  const labour = (given: CalculationInput, key: string) => calculatorSheet(given).lines.find((l) => l.section === 'labour' && l.key === key)?.qty ?? 0;

  it('keeps the rest of the wiring when one socket is placed by hand', () => {
    const empty = bare();
    const one = { ...empty, electrical: standardFlat().electrical.filter((p) => p.kind === 'socket').slice(0, 1).map((p) => ({ ...p, origin: 'user' as const })) };
    expect(one.electrical).toHaveLength(1);
    expect(labour(empty, 'electric_point')).toBeGreaterThan(1);
    expect(labour(one, 'electric_point')).toBe(labour(empty, 'electric_point'));
    expect(calculatorSheet(one).subtotalWorkers).toBe(calculatorSheet(empty).subtotalWorkers);
  });

  it('keeps the plumbing and the wiring when one radiator is placed by hand', () => {
    const empty = bare();
    const radiator = standardFlat().plan.technical!.points.find((p) => p.kind === 'radiator')!;
    const one = { ...empty, board: { ...empty.board!, technical: { points: [radiator] } } };
    for (const key of ['electric_point', 'plumbing_install', 'radiator_mount']) expect(labour(one, key)).toBe(labour(empty, key));
  });

  it('does not wait for a room too small to hold the trade once the rest is placed', () => {
    const { plan } = standardFlat();
    const placed = plan.technical!.points.filter((p) => p.kind === 'radiator' && p.roomId === 'liv');
    // A 3 m² bathroom: the app hangs no radiator there, so the living room's own are the count.
    const small: FloorPlan = { ...plan, rooms: plan.rooms.map((r) => (r.id === 'bath' ? { ...r, areaM2: 3 } : r)), technical: { points: placed } };
    const given = input({ board: small, rooms: calculatorRoomsFromPlan(small), picks: { selectedProducts: {}, selectedFurniture: {} } });
    expect(given.rooms.find((r) => r.id === 'bath')!.floorM2).toBe(3);
    expect(labour(given, 'radiator_mount')).toBe(placed.length);
    // With none placed anywhere it is still estimated from the rooms.
    expect(labour({ ...given, board: { ...small, technical: { points: [] } } }, 'radiator_mount')).toBe(2);
  });
});
