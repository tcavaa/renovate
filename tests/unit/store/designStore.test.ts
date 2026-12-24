import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshRoom } from '@/lib/design/plan/planGeometry';
import { nextRoomName } from '@/lib/design/plan/roomNames';
import { getStyle } from '@/lib/design/styles';
import { priceScene } from '@/lib/design/budget/pricing';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { FloorPlan, PlacedItem, SlotKind } from '@/lib/design/types';
import type { DesignStoreHook } from '@/store/designStore';

/**
 * The store's own rules — the ones that are about *sequence* rather than geometry: what a
 * carry does to the history, what Escape puts back, what a whole-room pick paints over.
 * The geometry underneath has its own tests (`manipulate`, `paint`, `zones`).
 */

let useDesignStore: DesignStoreHook;

beforeAll(async () => {
  // `persist` wants a localStorage; node has none. One that remembers is enough.
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
  });
  ({ useDesignStore } = await import('@/store/designStore'));
});

const plan = (): FloorPlan => ({
  rooms: [
    refreshRoom({
      id: 'r1',
      type: 'living_room',
      name: 'living',
      polygon: [
        { x: 0, z: 0 },
        { x: 4, z: 0 },
        { x: 4, z: 3 },
        { x: 0, z: 3 },
      ],
      heightM: 2.8,
      areaM2: 0,
      perimeterM: 0,
      openings: [],
    }),
  ],
  metresPerPixel: null,
  bounds: { width: 4, depth: 3 },
  source: 'manual',
  wallThicknessM: 0.2,
});

const sofa = (id: number, widthCm: number, depthCm: number): CatalogProduct =>
  ({ id, nameKa: `sofa ${id}`, slug: `sofa-${id}`, brand: null, categorySlug: 'sofas', pricePerUnit: 1000 + id, unit: 'piece', imageUrl: null, colorHex: '#888888', textureUrl: null, model3dKind: 'sofa_3seat', model3dUrl: `/models/sofa-${id}.glb`, widthCm, depthCm, heightCm: 80, styleTags: [], tags: [], isFeatured: false, specs: null, coveragePerUnit: null, store: null }) as CatalogProduct;

const paint = (id: number): CatalogProduct =>
  ({ id, nameKa: `paint ${id}`, slug: `paint-${id}`, brand: null, categorySlug: 'paint', pricePerUnit: 12, unit: 'm2', imageUrl: null, colorHex: '#aabbcc', textureUrl: '/t.jpg', model3dKind: null, model3dUrl: null, widthCm: null, depthCm: null, heightCm: null, styleTags: [], tags: [], isFeatured: false, specs: { surfaces: ['floor', 'wall'] }, coveragePerUnit: null, store: null }) as CatalogProduct;

const placed = (id: string, x: number, z: number, width: number, depth: number, kind = 'sofa_3seat', slot: SlotKind = 'sofa'): PlacedItem => ({
  id,
  roomId: 'r1',
  slot,
  kind,
  position: { x, z },
  elevationM: 0,
  rotation: 0,
  size: { width, depth, height: 0.8 },
  product: null,
});

/** The one room of the store's plan, as the store holds it (its walls derived, its id kept). */
const room = () => useDesignStore.getState().plan!.rooms[0];
const item = (id: string) => useDesignStore.getState().items.find((i) => i.id === id);

beforeEach(() => {
  useDesignStore.getState().reset();
  useDesignStore.getState().setPlan(plan());
});

describe('swapping a product', () => {
  it('stands the new one where the old one stood when it fits there', () => {
    // A 2 m sofa with its back on the top wall; the television opposite it.
    useDesignStore.setState({ items: [placed('sofa', 2, 0.47, 2, 0.9), placed('tv', 2, 2.75, 1.6, 0.4, 'tv_unit')] });
    expect(useDesignStore.getState().swapProduct('sofa', sofa(1, 220, 90), { carry: true })).toBe('swapped');
    expect(item('sofa')?.product?.productId).toBe(1);
    expect(item('sofa')?.position.x).toBeCloseTo(2, 6);
    expect(item('sofa')?.position.z).toBeCloseTo(0.47, 6);
    expect(useDesignStore.getState().carryingItemId).toBeNull();
    expect(useDesignStore.getState().history.past).toHaveLength(1);
  });

  it('keeps the back of a deeper one on the wall instead of pushing it through', () => {
    useDesignStore.setState({ items: [placed('sofa', 2, 0.47, 2, 0.9)] });
    expect(useDesignStore.getState().swapProduct('sofa', sofa(2, 200, 130), { carry: true })).toBe('swapped');
    // Centre kept, the back would be 20 cm inside the wall; flush, it is a hair off it.
    const z = item('sofa')!.position.z;
    expect(z - 0.65).toBeGreaterThanOrEqual(room().polygon[0].z);
    expect(z - 0.65).toBeLessThan(0.05);
  });

  it('hands one that does not fit to the pointer, and Escape brings the old one back', () => {
    const old = placed('sofa', 2, 0.47, 2, 0.9);
    useDesignStore.setState({ items: [old, placed('table', 2, 1.45, 1.2, 0.8, 'coffee_table')] });
    // 1.6 m deep: flush against the wall it still lands on the table.
    expect(useDesignStore.getState().swapProduct('sofa', sofa(3, 320, 160), { carry: true })).toBe('carrying');
    const state = useDesignStore.getState();
    expect(state.carryingItemId).toBe('sofa');
    expect(item('sofa')?.product?.productId).toBe(3);
    // Nothing has been put anywhere yet: not a step of history, not in what is saved.
    expect(state.history.past).toHaveLength(0);
    expect(state.scene().items.find((i) => i.id === 'sofa')).toEqual(old);

    useDesignStore.getState().cancelCarry();
    expect(item('sofa')).toEqual(old);
    expect(useDesignStore.getState().carryingItemId).toBeNull();
    expect(useDesignStore.getState().selectedItemId).toBe('sofa');
    expect(useDesignStore.getState().history.past).toHaveLength(0);
  });

  it('makes one step of history of a carry, however often the piece was turned on the way', () => {
    const old = placed('sofa', 2, 0.47, 2, 0.9);
    useDesignStore.setState({ items: [old, placed('table', 2, 1.45, 1.2, 0.8, 'coffee_table')] });
    useDesignStore.getState().swapProduct('sofa', sofa(3, 320, 160), { carry: true });
    useDesignStore.getState().placeItem('sofa', { x: 2, z: 2 }, Math.PI / 2, 'r1');
    useDesignStore.getState().placeItem('sofa', { x: 1.7, z: 2.1 }, 0, 'r1');
    useDesignStore.getState().finishCarry();
    expect(useDesignStore.getState().history.past).toHaveLength(1);
    expect(item('sofa')?.position).toEqual({ x: 1.7, z: 2.1 });

    useDesignStore.getState().undo();
    expect(item('sofa')).toEqual(old);
    useDesignStore.getState().redo();
    expect(item('sofa')?.product?.productId).toBe(3);
  });

  it('puts it in as it is where nothing can carry it (the 2D board)', () => {
    useDesignStore.setState({ items: [placed('sofa', 2, 0.47, 2, 0.9), placed('table', 2, 1.45, 1.2, 0.8, 'coffee_table')] });
    expect(useDesignStore.getState().swapProduct('sofa', sofa(3, 320, 160))).toBe('swapped');
    expect(useDesignStore.getState().carryingItemId).toBeNull();
    expect(item('sofa')?.product?.productId).toBe(3);
  });

  it('gives a swap up for the old piece when another tile is picked off the shelf', () => {
    const old = placed('sofa', 2, 0.47, 2, 0.9);
    useDesignStore.setState({ items: [old, placed('table', 2, 1.45, 1.2, 0.8, 'coffee_table')] });
    useDesignStore.getState().swapProduct('sofa', sofa(3, 320, 160), { carry: true });
    const added = useDesignStore.getState().beginAdd(sofa(4, 90, 90), 'r1');
    expect(added).not.toBeNull();
    expect(item('sofa')).toEqual(old);
    expect(useDesignStore.getState().carryingItemId).toBe(added);
    // …and the one picked second goes when a third is: one piece rides on the pointer at a time.
    // (Ids carry the millisecond, so two made in one tick of a test can share one: count products.)
    useDesignStore.getState().beginAdd(sofa(5, 80, 80), 'r1');
    const products = useDesignStore.getState().items.map((i) => i.product?.productId ?? null);
    expect(products).not.toContain(4);
    expect(products.filter((id) => id === 5)).toHaveLength(1);
  });
});

describe('duplicating a piece', () => {
  const withSofa = () => useDesignStore.setState({ items: [{ ...placed('sofa', 2, 0.47, 2, 0.9), product: { productId: 1 } as PlacedItem['product'] }] });

  it('puts the copy in the hand, not in the room, until it is set down', () => {
    withSofa();
    const copy = useDesignStore.getState().duplicateItem('sofa', { carry: true })!;
    const state = useDesignStore.getState();
    expect(state.carryingItemId).toBe(copy);
    expect(state.selectedItemId).toBe(copy);
    // On the pointer only: not a step of history, not in what is saved.
    expect(state.history.past).toHaveLength(0);
    expect(state.scene().items.map((i) => i.id)).toEqual(['sofa']);

    useDesignStore.getState().placeItem(copy, { x: 2, z: 2.4 }, Math.PI, 'r1');
    useDesignStore.getState().finishCarry();
    expect(useDesignStore.getState().carryingItemId).toBeNull();
    expect(useDesignStore.getState().history.past).toHaveLength(1);
    expect(item(copy)).toMatchObject({ position: { x: 2, z: 2.4 }, rotation: Math.PI, locked: false, product: { productId: 1 } });

    useDesignStore.getState().undo();
    expect(item(copy)).toBeUndefined();
  });

  it('takes the copy away on Escape, the original as it was', () => {
    withSofa();
    const copy = useDesignStore.getState().duplicateItem('sofa', { carry: true })!;
    useDesignStore.getState().cancelCarry();
    expect(item(copy)).toBeUndefined();
    expect(useDesignStore.getState().items.map((i) => i.id)).toEqual(['sofa']);
    expect(useDesignStore.getState().history.past).toHaveLength(0);
  });

  it('puts it down beside the original where nothing can carry it (the walk-through)', () => {
    withSofa();
    const copy = useDesignStore.getState().duplicateItem('sofa')!;
    expect(useDesignStore.getState().carryingItemId).toBeNull();
    expect(item(copy)).toBeDefined();
    expect(useDesignStore.getState().history.past).toHaveLength(1);
  });
});

describe('painting the whole room', () => {
  it('paints over a wall of its own, a strip and a square metre', () => {
    const store = useDesignStore.getState();
    store.setWallFinish('r1', 1, paint(1));
    store.paintSurface({ roomId: 'r1', surface: 'wall', wallIndex: 0, span: { from: 1, to: 2 } }, paint(2));
    store.paintSurface({ roomId: 'r1', surface: 'wall', wallIndex: 2, span: { from: 0, to: 1 }, patch: [0, 1] }, paint(3));
    const before = useDesignStore.getState().finishes.filter((f) => f.roomId === 'r1' && f.surface === 'wall');
    expect(before.length).toBeGreaterThanOrEqual(4);

    useDesignStore.getState().setFinish(['r1'], 'wall', paint(9));
    const walls = useDesignStore.getState().finishes.filter((f) => f.roomId === 'r1' && f.surface === 'wall');
    expect(walls).toHaveLength(1);
    expect(walls[0].product?.productId).toBe(9);
    expect(walls[0].wallIndex ?? null).toBeNull();
    // The floor was not asked about.
    expect(useDesignStore.getState().finishes.some((f) => f.roomId === 'r1' && f.surface === 'floor')).toBe(true);

    // One step back and the accents are there again.
    useDesignStore.getState().undo();
    expect(useDesignStore.getState().finishes.filter((f) => f.roomId === 'r1' && f.surface === 'wall')).toHaveLength(before.length);
  });

  it('lays the new floor over painted tiles and drawn zones, and lets go of a selected zone', () => {
    const store = useDesignStore.getState();
    store.paintSurface({ roomId: 'r1', surface: 'floor', cell: [0, 0] }, paint(2));
    const zoneId = store.addFinishZone('r1', { id: 'z1', polygon: [{ x: 1, z: 1 }, { x: 2, z: 1 }, { x: 2, z: 2 }, { x: 1, z: 2 }] }, paint(3));
    expect(useDesignStore.getState().selectedElement).toEqual({ kind: 'zone', id: zoneId, roomId: 'r1' });

    useDesignStore.getState().setFinish(['r1'], 'floor', paint(9));
    const floors = useDesignStore.getState().finishes.filter((f) => f.roomId === 'r1' && f.surface === 'floor');
    expect(floors).toHaveLength(1);
    expect(floors[0].product?.productId).toBe(9);
    expect(useDesignStore.getState().selectedElement).toBeNull();
  });
});

describe('the empty start', () => {
  it('opens the studio on the flat as drawn with nothing in it, and closes the steps before it', () => {
    useDesignStore.getState().setMode('full');
    useDesignStore.getState().chooseEmptyStart();
    let state = useDesignStore.getState();
    expect(state.emptyStart).toBe(true);
    expect(state.modeChosen).toBe(true);
    expect(state.mode).toBe('design_only');

    // Whatever an earlier layout left behind goes; the rooms stay as drawn.
    useDesignStore.setState({ items: [placed('sofa', 2, 0.47, 2, 0.9)] });
    useDesignStore.getState().saveVersion('01');
    expect(useDesignStore.getState().versions).toHaveLength(1);
    useDesignStore.getState().startEmpty();
    state = useDesignStore.getState();
    expect(state.items).toEqual([]);
    expect(state.electrical).toEqual([]);
    expect(state.finishes.every((f) => !f.product)).toBe(true);
    expect(state.plan?.rooms).toHaveLength(1);
    expect(state.generated).toBe(true);
    expect(state.step).toBe(5);
    expect(state.versions).toEqual([]);
    expect(state.history.past).toHaveLength(0);
  });

  it('leaves a renovation’s home state to the person', () => {
    useDesignStore.setState({ homeState: null });
    useDesignStore.getState().setMode('full');
    expect(useDesignStore.getState().homeState).toBeNull();
    useDesignStore.getState().setHomeState('black_frame');
    useDesignStore.getState().setMode('full');
    expect(useDesignStore.getState().homeState).toBe('black_frame');
  });

  it('is put down by the other two cards', () => {
    useDesignStore.getState().chooseEmptyStart();
    useDesignStore.getState().setMode('design_only');
    expect(useDesignStore.getState().emptyStart).toBe(false);
    useDesignStore.getState().chooseEmptyStart();
    useDesignStore.getState().setMode('full');
    expect(useDesignStore.getState().emptyStart).toBe(false);
    expect(useDesignStore.getState().mode).toBe('full');
  });
});

describe('the style’s floors and walls', () => {
  // The modern style's own laminate, plaster and tiles: the products its look is made of.
  const look = getStyle('modern').surfaces;
  // A wet room's floor and walls are tiles, as in the real catalogue: a dry room's draw stays in its
  // own finish's category (`generatedFinish`), so a generation lays the style's own laminate and paint
  // whatever the seed — a wet-flagged paint would be a dry room's draw too.
  const finish = (id: number, textureUrl: string | undefined, surfaces: Array<'floor' | 'wall'>, wet = false, categorySlug = 'paint'): CatalogProduct =>
    ({ ...paint(id), categorySlug, textureUrl: textureUrl ?? null, pricePerUnit: 10 + id, specs: { surfaces, wet } }) as CatalogProduct;
  const catalog = [
    finish(21, look.floor.textureUrl, ['floor']),
    finish(22, look.wall.textureUrl, ['wall']),
    finish(23, look.wetFloor.textureUrl, ['floor'], true, 'floor-tiles'),
    finish(24, look.wetWall.textureUrl, ['wall'], true, 'wall-tiles'),
  ];
  const onRoom = (surface: 'floor' | 'wall') => useDesignStore.getState().finishes.find((f) => f.roomId === 'r1' && f.surface === surface && f.wallIndex == null && !f.cells);

  it('lays them as the products they are when the flat is generated, and keeps a floor somebody chose', () => {
    useDesignStore.getState().setStyle('modern', catalog);
    expect(onRoom('floor')?.product?.productId).toBe(21);
    expect(onRoom('wall')).toMatchObject({ origin: 'style', product: { productId: 22, qty: 39.2 } });

    useDesignStore.getState().setFinish(['r1'], 'floor', paint(9));
    useDesignStore.getState().generate(catalog);
    expect(onRoom('floor')?.product?.productId).toBe(9);
    expect(onRoom('wall')?.product?.productId).toBe(22);
    // …and so they are in the budget of a renovation: 12 m² of floor, 39.2 m² of wall.
    const state = useDesignStore.getState();
    const cost = priceScene(state.plan!, { ...state.scene(), mode: 'full' }, { homeState: 'black_frame' });
    expect(cost.lines.filter((l) => l.section === 'finishes').map((l) => [l.product?.productId, l.qty])).toEqual([
      [22, 39.2],
      [9, 12],
    ]);
  });

  it('puts the style’s product back for “the style’s own”', () => {
    useDesignStore.getState().setFinish(['r1'], 'wall', paint(9));
    useDesignStore.getState().setFinish(['r1'], 'wall', null, catalog);
    expect(onRoom('wall')).toMatchObject({ origin: 'style', product: { productId: 22 } });
  });

  it('counts a finish again when its room is made bigger', () => {
    useDesignStore.getState().setFinish(['r1'], 'floor', paint(9));
    expect(onRoom('floor')?.product?.qty).toBe(12);
    useDesignStore.getState().resizeRoom('r1', 5, 4);
    expect(onRoom('floor')?.product).toMatchObject({ qty: 20, totalPrice: 240 });
  });

  it('gives the empty start its products once the catalogue is here, as no step of the history', () => {
    useDesignStore.getState().startEmpty();
    expect(onRoom('floor')?.product ?? null).toBeNull();
    const past = useDesignStore.getState().history.past.length;
    useDesignStore.getState().ensureFinishProducts(catalog);
    expect(onRoom('floor')?.product?.productId).toBe(21);
    expect(onRoom('wall')?.product?.productId).toBe(22);
    expect(useDesignStore.getState().history.past).toHaveLength(past);
  });

  it('tiles a room retyped as a bathroom', () => {
    useDesignStore.getState().setStyle('modern', catalog);
    useDesignStore.getState().updateRoom('r1', { type: 'bathroom' });
    useDesignStore.getState().ensureFinishProducts(catalog);
    expect(onRoom('floor')?.product?.productId).toBe(23);
    expect(onRoom('wall')?.product?.productId).toBe(24);
  });
});

describe('room names', () => {
  const nameOf = (id: string) => useDesignStore.getState().plan!.rooms.find((r) => r.id === id)?.name;
  const add = (x: number, type: 'bedroom' | 'kitchen') => useDesignStore.getState().addRectangleRoom({ x, z: 0, width: 3, depth: 3 }, type)!;

  it('numbers a kind once it has two rooms, and takes the number off the one left', () => {
    const a = add(6, 'bedroom');
    expect(nameOf(a)).toBe('საძინებელი');
    const b = add(10, 'bedroom');
    expect([nameOf(a), nameOf(b)]).toEqual(['საძინებელი 1', 'საძინებელი 2']);
    useDesignStore.getState().removeRoom(a);
    expect(nameOf(b)).toBe('საძინებელი');
    // The name typed for the first room is the person's and stays.
    expect(nameOf('r1')).toBe('living');
  });

  it('deals both kinds again when a room changes its type', () => {
    const kitchen = add(6, 'kitchen');
    const bedroom = add(10, 'bedroom');
    expect([nameOf(kitchen), nameOf(bedroom)]).toEqual(['სამზარეულო', 'საძინებელი']);
    // What the inspector's type field does.
    const rooms = useDesignStore.getState().plan!.rooms;
    useDesignStore.getState().updateRoom(bedroom, { type: 'kitchen', name: nextRoomName(rooms, 'kitchen', bedroom) });
    expect([nameOf(kitchen), nameOf(bedroom)]).toEqual(['სამზარეულო 1', 'სამზარეულო 2']);
  });

  it('does not renumber a name while it is being typed', () => {
    const a = add(6, 'bedroom');
    const b = add(10, 'bedroom');
    useDesignStore.getState().updateRoom(b, { name: 'საძინებელი' });
    expect([nameOf(a), nameOf(b)]).toEqual(['საძინებელი 1', 'საძინებელი']);
  });
});

describe('generating the flat', () => {
  it('opens the studio on the whole flat, whatever room the plan step had picked out', () => {
    useDesignStore.getState().setFocusRoom('r1');
    useDesignStore.getState().selectElement({ kind: 'room', id: 'r1' });
    useDesignStore.getState().generate([]);
    expect(useDesignStore.getState().focusRoomId).toBeNull();
    expect(useDesignStore.getState().selectedElement).toBeNull();
    expect(useDesignStore.getState().generated).toBe(true);
  });
});

describe('the technical setup', () => {
  it('keeps what the flat already has and the choices when points are placed or radiators hung', () => {
    const store = useDesignStore.getState();
    store.setExisting(['plumbing']);
    store.setWorkChoices({ floor: 'parquet' });
    store.markTechnicalChecked(['existing', 'choices']);
    useDesignStore.getState().addTechnicalPoint('water_supply', { x: 1, z: 1 }, 'r1');
    useDesignStore.getState().placeTechnical();
    const technical = useDesignStore.getState().plan!.technical!;
    expect(technical.points.length).toBeGreaterThan(0);
    expect(technical.existing).toEqual(['plumbing']);
    expect(technical.choices).toEqual({ floor: 'parquet' });
    expect(technical.checked).toEqual(['existing', 'choices']);
  });

  it('places the points and the radiators at one press, undone as one step', () => {
    const before = useDesignStore.getState().plan!.technical?.points.length ?? 0;
    const placed = useDesignStore.getState().placeTechnical();
    expect(placed.radiators).toBeGreaterThan(0);
    const points = useDesignStore.getState().plan!.technical!.points;
    expect(points.length).toBe(before + placed.points + placed.radiators);
    expect(points.some((p) => p.kind === 'radiator')).toBe(true);
    useDesignStore.getState().undo();
    expect(useDesignStore.getState().plan!.technical?.points.length ?? 0).toBe(before);
    // Pressed again with everything in place, nothing more goes in.
    useDesignStore.getState().placeTechnical();
    expect(useDesignStore.getState().placeTechnical()).toEqual({ points: 0, radiators: 0 });
  });

  it('records each check once', () => {
    useDesignStore.getState().markTechnicalChecked(['auto']);
    useDesignStore.getState().markTechnicalChecked(['auto', 'works']);
    expect(useDesignStore.getState().plan!.technical!.checked).toEqual(['auto', 'works']);
  });
});

describe('room separators', () => {
  const state = () => useDesignStore.getState();
  const separators = () => (state().plan!.walls ?? []).filter((w) => w.separator);

  it('carries a partial wall drawn into a living room on across it, and keeps the room whole once that is deleted', () => {
    // A partial wall from the top wall halfway into the 4 × 3 m living room.
    state().addWall({ a: { x: 2, z: -0.1 }, b: { x: 2, z: 1.5 }, thicknessM: 0.12 });
    expect(separators()).toHaveLength(1);
    expect(separators()[0]).toMatchObject({ origin: 'generated', thicknessM: 0 });
    expect(state().plan!.rooms.map((r) => r.type).sort()).toEqual(['kitchen', 'living_room']);

    // Deleted: one room again, and not divided again on the next edit.
    state().removeWall(separators()[0].id);
    expect(state().plan!.rooms).toHaveLength(1);
    expect(state().plan!.rooms[0].keepWhole).toBe(true);
    state().addRectangleRoom({ x: 6, z: 0, width: 3, depth: 3 }, 'bedroom');
    expect(separators()).toHaveLength(0);

    // Divided along the wall from its card: the person's own separator.
    const living = state().plan!.rooms.find((r) => r.type === 'living_room')!;
    state().setRoomWhole(living.id, false);
    expect(separators()).toHaveLength(1);
    expect(separators()[0].origin).toBe('user');
    expect(state().plan!.rooms).toHaveLength(3);

    // And undone.
    state().undo();
    expect(separators()).toHaveLength(0);
    expect(state().plan!.rooms).toHaveLength(2);
  });

  it('draws a separator of the person’s own like a wall, and joins the rooms from their card', () => {
    state().addWall({ a: { x: 2, z: -0.1 }, b: { x: 2, z: 3.1 }, thicknessM: 0, separator: true });
    expect(state().plan!.rooms).toHaveLength(2);
    const kitchen = state().plan!.rooms.find((r) => r.type === 'kitchen')!;
    expect(kitchen.open).toHaveLength(1);
    state().setRoomWhole(kitchen.id, true);
    expect(state().plan!.rooms).toHaveLength(1);
    expect(separators()).toHaveLength(0);
  });
});

describe('undo stays whole', () => {
  const store = () => useDesignStore.getState();

  it('makes one step of a slider drag, however many ticks it fired', async () => {
    const { holdHistory, releaseHistory } = await import('@/lib/design/historyGroup');
    useDesignStore.setState({ items: [placed('sofa', 2, 1.5, 2, 0.9)], history: { past: [], future: [] } });
    store().placeItem('sofa', { x: 2, z: 1.5 }, 0.1, 'r1');
    holdHistory();
    for (let i = 1; i <= 360; i++) store().placeItem('sofa', { x: 2, z: 1.5 }, (i * Math.PI) / 180, 'r1');
    releaseHistory();
    // The step before the drag is still there; the drag is one more.
    expect(store().history.past).toHaveLength(2);
    store().undo();
    expect(item('sofa')?.rotation).toBe(0.1);
    // A later drag is a step of its own.
    holdHistory();
    store().placeItem('sofa', { x: 2, z: 1.5 }, 1, 'r1');
    store().placeItem('sofa', { x: 2, z: 1.5 }, 2, 'r1');
    releaseHistory();
    expect(store().history.past).toHaveLength(2);
  });

  it('keeps version 01 however many versions are saved, and the undo history with it', async () => {
    const { MAX_VERSIONS } = await import('@/lib/validations/design.schema');
    store().ensureExistingVersion('01');
    const baseline = store().versions[0];
    store().placeItem('x', { x: 0, z: 0 }, 0);
    useDesignStore.setState({ items: [placed('sofa', 2, 1.5, 2, 0.9)] });
    store().mirrorItem('sofa');
    for (let i = 0; i < MAX_VERSIONS + 3; i++) store().saveVersion(`v${i}`);
    expect(store().versions).toHaveLength(MAX_VERSIONS);
    expect(store().versions[0].id).toBe(baseline.id);
    expect(store().versions.at(-1)?.name).toBe(`v${MAX_VERSIONS + 2}`);
    const past = store().history.past.length;
    store().ensureExistingVersion('01');
    expect(store().history.past).toHaveLength(past);
  });

  it('takes the style back with the version it restored', () => {
    useDesignStore.setState({ styleId: 'modern' as never });
    const kept = store().saveVersion('kept');
    useDesignStore.setState({ styleId: 'classic' as never });
    store().restoreVersion(kept, 'now');
    expect(store().styleId).toBe('modern');
    store().undo();
    expect(store().styleId).toBe('classic');
  });

  it('leaves a locked piece where it is, and undoes the lock like any edit', () => {
    useDesignStore.setState({ items: [placed('sofa', 2, 1.5, 2, 0.9)], history: { past: [], future: [] } });
    store().lockItem('sofa', true);
    store().placeItem('sofa', { x: 1, z: 1 }, 1, 'r1');
    store().mirrorItem('sofa');
    store().removeItem('sofa');
    expect(item('sofa')).toMatchObject({ position: { x: 2, z: 1.5 }, rotation: 0, locked: true });
    expect(item('sofa')?.mirrored).toBeFalsy();
    expect(store().history.past).toHaveLength(1);
    store().undo();
    expect(item('sofa')?.locked).toBeFalsy();
  });

  it('resizes a room without walls without touching the rooms the history holds', () => {
    const two = plan();
    two.rooms.push(refreshRoom({ ...two.rooms[0], id: 'r2', name: 'other', polygon: [{ x: 4, z: 0 }, { x: 7, z: 0 }, { x: 7, z: 3 }, { x: 4, z: 3 }] }));
    useDesignStore.setState({ plan: { ...two, walls: [] }, history: { past: [], future: [] } });
    const before = store().plan!.rooms.map((r) => ({ id: r.id, openings: r.openings }));
    store().resizeRoom('r1', 3, 3);
    const remembered = store().history.past[0].plan!.rooms;
    expect(remembered.map((r) => ({ id: r.id, openings: r.openings }))).toEqual(before);
    expect(store().plan!.rooms[1]).not.toBe(remembered[1]);
  });
});

describe('the new ceiling', () => {
  it('drops the ceiling for a renovation that does it, and hangs the ceiling light and a pendant from it', () => {
    const light = { id: 'l', roomId: room().id, kind: 'light_ceiling' as const, position: { x: 2, z: 1.5 }, elevationM: 2.8, wallIndex: null, t: null, on: true, origin: 'generated' as const };
    useDesignStore.setState({ electrical: [light], items: [{ ...placed('p', 2, 1.5, 0.5, 0.5, 'pendant', 'pendant'), elevationM: 2.25, size: { width: 0.5, depth: 0.5, height: 0.55 } }] });
    // Design only: no ceiling work.
    expect(useDesignStore.getState().plan!.technical?.ceilingDropM ?? 0).toBe(0);
    useDesignStore.getState().setHomeState('white_frame');
    useDesignStore.getState().setMode('full');
    expect(useDesignStore.getState().plan!.technical?.ceilingDropM).toBe(0.1);
    expect(useDesignStore.getState().electrical[0].elevationM).toBeCloseTo(2.7, 6);
    expect(item('p')!.elevationM + item('p')!.size.height).toBeCloseTo(2.7, 6);
    // A stretch ceiling: 3 cm.
    useDesignStore.getState().setWorkChoices({ ceiling: 'barisol' });
    expect(useDesignStore.getState().plan!.technical?.ceilingDropM).toBe(0.03);
    expect(useDesignStore.getState().electrical[0].elevationM).toBeCloseTo(2.77, 6);
    // Works without the ceiling: the slab again.
    useDesignStore.getState().setWorks(['painting']);
    expect(useDesignStore.getState().plan!.technical?.ceilingDropM).toBe(0);
    expect(useDesignStore.getState().electrical[0].elevationM).toBeCloseTo(2.8, 6);
  });
});

describe('a WC’s box', () => {
  it('runs to the ceiling or back to its shelf as the card says', () => {
    const box = { id: 'x', roomId: room().id, family: 'box' as const, wallIndex: 0, span: { from: 1, to: 1.8 }, height: { from: 0, to: 1 }, params: { depthMm: 200, full: false }, materials: {}, anchor: 'wc' as const };
    useDesignStore.setState({ decor: [box] });
    useDesignStore.getState().setDecorParams('x', { full: true });
    expect(useDesignStore.getState().decor[0].height.to).toBe(20);
    useDesignStore.getState().setDecorParams('x', { full: false });
    expect(useDesignStore.getState().decor[0].height.to).toBe(1);
  });
});

describe('wiring the flat from the studio', () => {
  it('reads the joinery: no socket is put inside a wall of wardrobe', () => {
    useDesignStore.getState().suggestElectrical();
    const bare = useDesignStore.getState().electrical.filter((p) => p.kind === 'socket');
    // Four in a bare living room, no two within a metre.
    expect(bare).toHaveLength(4);
    for (const p of bare) for (const q of bare) if (p !== q) expect(Math.hypot(p.position.x - q.position.x, p.position.z - q.position.z)).toBeGreaterThan(0.9);
    const wallIndex = bare[0].wallIndex!;
    // A wardrobe built across the middle of that wall, 1–3 m along it, floor to ceiling.
    const wardrobe = { id: 'w', roomId: room().id, family: 'cabinet' as const, wallIndex, span: { from: 1, to: 3 }, height: { from: 0, to: 2.8 }, params: { sections: [{ kind: 'doors' as const, widthMm: 2000, heightMm: 2800, depthMm: 600 }] }, materials: {} };
    useDesignStore.getState().reset();
    useDesignStore.getState().setPlan(plan());
    useDesignStore.setState({ decor: [wardrobe] });
    useDesignStore.getState().suggestElectrical();
    const inside = useDesignStore.getState().electrical.filter((p) => p.wallIndex === wallIndex && p.t! * 4 > 0.95 && p.t! * 4 < 3.05);
    expect(inside).toEqual([]);
    expect(useDesignStore.getState().electrical.filter((p) => p.kind === 'socket')).toHaveLength(2);
  });
});

describe('a hanging lamp’s outlet in the studio', () => {
  const ceilingLight = { ...sofa(9, 30, 30), categorySlug: 'lighting', model3dKind: 'light_ceiling', model3dUrl: '/models/fixtures/ceiling.glb' } as CatalogProduct;
  const lamp = (): PlacedItem => ({ ...placed('lamp', 2, 1.5, 0.4, 0.4, 'pendant_lamp', 'pendant'), elevationM: 2.2 });
  const light = () => useDesignStore.getState().electrical.find((p) => p.kind === 'light_ceiling')!;

  it('is the room’s ceiling light again, given a lamp like any other, once the hanging lamp is taken away', () => {
    useDesignStore.setState({ items: [lamp()] });
    useDesignStore.getState().suggestElectrical([ceilingLight]);
    // The lamp hangs in the middle of the room: the ceiling point there is its outlet, not a second lamp.
    expect([light().lampOutlet ?? null, light().product ?? null]).toEqual([true, null]);
    useDesignStore.getState().ensureFixtureProducts([ceilingLight]);
    expect(light().product ?? null).toBeNull();

    useDesignStore.getState().removeItem('lamp');
    useDesignStore.getState().ensureFixtureProducts([ceilingLight]);
    expect([light().lampOutlet ?? null, light().product?.productId]).toEqual([null, 9]);
  });

  it('takes the lamp a person picks for it in its panel', () => {
    useDesignStore.setState({ items: [lamp()] });
    useDesignStore.getState().suggestElectrical([ceilingLight]);
    useDesignStore.getState().setElectricalProduct(light().id, ceilingLight);
    expect([light().lampOutlet ?? null, light().product?.productId, light().origin]).toEqual([null, 9, 'user']);
  });
});

describe('several walls at once', () => {
  const state = () => useDesignStore.getState();

  it('changes the thickness of every wall gathered, as one step of history, and deletes them together', () => {
    state().setPlan(plan());
    const walls = state().plan!.walls!;
    expect(walls.length).toBeGreaterThanOrEqual(4);
    const ids = walls.slice(0, 2).map((w) => w.id);
    state().updateWalls(ids, { thicknessM: 0.3 });
    for (const id of ids) expect(state().plan!.walls!.find((w) => w.id === id)!.thicknessM).toBe(0.3);
    expect(state().plan!.walls!.filter((w) => !ids.includes(w.id)).every((w) => w.thicknessM !== 0.3)).toBe(true);
    state().undo();
    for (const id of ids) expect(state().plan!.walls!.find((w) => w.id === id)!.thicknessM).not.toBe(0.3);
    state().removeWalls(ids);
    expect(state().plan!.walls!.some((w) => ids.includes(w.id))).toBe(false);
  });
});
