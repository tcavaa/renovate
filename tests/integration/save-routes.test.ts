import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JOB_STALE_MS } from '@/lib/design/designer/generationJob';

/**
 * The project routes end to end, with the database and the session mocked.
 *
 * What these prove: a project is made, named, before its first step, and the saves only ever
 * write into the caller's own; forged prices and quantities never reach the row; a
 * product deleted from the catalogue does not hold the save up; a save made from an older revision than the row's is refused rather
 * than written over newer work; each half leaves the other's shared columns alone; and the
 * rate limiter fronts the saves.
 */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  row: null as Row | null,
  /** What the conditional update matches: 0 is another save having got there first. */
  affected: 1,
  updates: [] as Row[],
  inserts: [] as Row[],
}));

/** A drizzle query result that can be awaited as it is or asked for its `.returning()` rows. */
const result = (rows: Row[]) => Object.assign(Promise.resolve(rows), { returning: async () => rows });

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (db.row ? [db.row] : []) }) }) }),
    update: () => ({
      set: (values: Row) => ({
        where: () => {
          db.updates.push(values);
          const won = !!(db.affected && db.row);
          if (won && db.row) {
            db.row = {
              ...db.row,
              ...('calculatorRev' in values ? { calculatorRev: Number(db.row.calculatorRev) + 1 } : {}),
              ...('designRev' in values ? { designRev: Number(db.row.designRev) + 1 } : {}),
            };
          }
          // The conditional update's RETURNING: the row when it matched, nothing when another save got there first.
          return result(won && db.row ? [{ id: db.row.id }] : []);
        },
      }),
    }),
    insert: () => ({
      values: (values: Row) => {
        db.inserts.push(values);
        return result([{ id: 42 }]);
      },
    }),
  },
}));

// The plan's allowance of projects (docs/subscriptions.md): the count is lib/plans/server's, tested
// on its rules in plans.test.ts; here a slot is free unless a test says the plan is used up.
const slots = vi.hoisted(() => ({ full: false, free: false }));
vi.mock('@/lib/plans/server', async () => {
  const { db: mocked } = await import('@/lib/db');
  return {
    withProjectSlot: async (_account: unknown, make: (tx: unknown) => Promise<number>) =>
      slots.full ? { ok: false, plan: 'free', limit: 2, per: 'total' } : { ok: true, id: await make(mocked) },
    // Free: no catalogue, no moving (the guard's own rules are tested in sceneGuard.test.ts).
    featureAccess: async () => ({ plan: slots.free ? 'free' : 'premium', has: () => !slots.free, needs: () => 'premium' }),
  };
});

// The project's last generation job (`lib/api/designJobRows`): none unless a test says one runs.
const jobs = vi.hoisted(() => ({ latest: null as null | Record<string, unknown> }));
vi.mock('@/lib/api/designJobRows', () => ({ latestJob: async () => jobs.latest }));

// The rate limits' shared counters, in memory.
vi.mock('@/lib/api/counterStore', async () => (await import('../helpers/counterStore')).memoryCounterStore());

const authMock = vi.fn<() => Promise<unknown>>(async () => null);
vi.mock('@/auth', () => ({ auth: () => authMock() }));

vi.mock('@/lib/api/rateBook', async () => {
  const { DEFAULT_RATE_BOOK } = await import('@/lib/calculator/rates');
  return { loadRateBook: async () => DEFAULT_RATE_BOOK };
});

vi.mock('@/lib/api/productPrices', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api/productPrices')>();
  return {
    ...original,
    // Nobody sells anything here unless a test says so: no delivery on the calculation's sheet.
    loadProductStores: async () => new Map(),
    loadProductPrices: async () =>
      new Map([
        [1, { pricePerUnit: 100, nameKa: 'ლამინატი', unit: 'm2', coveragePerUnit: null, model3dKind: null }],
        [2, { pricePerUnit: 800, nameKa: 'დივანი', unit: 'piece', coveragePerUnit: null, model3dKind: null }],
        [3, { pricePerUnit: 50, nameKa: 'საღებავი', unit: 'liter', coveragePerUnit: 10, model3dKind: null }],
        [4, { pricePerUnit: 620, nameKa: 'კარი', unit: 'piece', coveragePerUnit: null, model3dKind: 'door' }],
        [5, { pricePerUnit: 30, nameKa: 'როზეტი', unit: 'piece', coveragePerUnit: null, model3dKind: null }],
        [6, { pricePerUnit: 38, nameKa: 'რადიატორი (1 სექცია)', unit: 'piece', coveragePerUnit: null, model3dKind: null }],
        [7, { pricePerUnit: 60, nameKa: 'იატაკის ფილა', unit: 'm2', coveragePerUnit: null, model3dKind: null }],
        [8, { pricePerUnit: 45, nameKa: 'კედლის ფილა', unit: 'm2', coveragePerUnit: null, model3dKind: null }],
        [9, { pricePerUnit: 700, nameKa: 'ფანჯარა', unit: 'piece', coveragePerUnit: null, model3dKind: 'window' }],
        [10, { pricePerUnit: 1450, nameKa: 'კონდიციონერი', unit: 'piece', coveragePerUnit: null, model3dKind: 'ac_unit' }],
        [11, { pricePerUnit: 850, nameKa: 'შეღებილი MDF', unit: 'm2', coveragePerUnit: null, model3dKind: null }],
        [12, { pricePerUnit: 4200, nameKa: 'სამზარეულო ცალობით', unit: 'piece', coveragePerUnit: null, model3dKind: null }],
        [13, { pricePerUnit: 520, nameKa: 'ქვაბის კარადა — MDF', unit: 'm2', coveragePerUnit: null, model3dKind: null }],
      ]),
  };
});

let ipCounter = 0;
function request(method: string, url: string, body: unknown, ip = `198.51.100.${++ipCounter}`) {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}
const post = (url: string, body: unknown, ip?: string) => request('POST', url, body, ip);
const ctx = { params: Promise.resolve({}) };

const room = {
  id: 'r1',
  type: 'living_room',
  nameKa: 'მისაღები',
  width: 5,
  length: 4,
  height: 2.7,
  floorM2: 20,
  wallM2: 48.6,
  ceilingM2: 20,
  perimeterM: 18,
  isWetRoom: false,
};

/** The caller's project as the row stands before the save. */
const own = (patch: Row = {}): Row => ({ id: 42, userId: 5, status: 'draft', homeState: null, plan: null, scene: null, selectedProducts: {}, selectedFurniture: {}, calculatorEdits: { progress: { step: 1, calculated: false } }, calculatorRev: 0, designRev: 0, mode: 'full', ...patch });
const signedIn = () => authMock.mockResolvedValue({ user: { id: '5', role: 'user' } });
const lastUpdate = () => db.updates[db.updates.length - 1];

/** The calculation's sheet as the save answers it: its lines, priced as the design prices them. */
type Sheet = { lines: Array<{ section: string; key: string; qty: number; total: number }> };
const labourLine = (sheet: Sheet, key: string) => sheet.lines.find((l) => l.section === 'labour' && l.key === key);
const sheetTotal = (sheet: Sheet, section: string) => sheet.lines.filter((l) => l.section === section).reduce((sum, l) => sum + l.total, 0);

beforeEach(() => {
  jobs.latest = null;
  db.row = own();
  db.affected = 1;
  db.updates.length = 0;
  db.inserts.length = 0;
  authMock.mockReset();
  authMock.mockResolvedValue(null);
});

describe('POST /api/projects (the calculation)', () => {
  const load = async () => (await import('@/app/api/projects/route')).POST;
  const worked = { progress: { step: 3, calculated: true } };

  it('needs somebody signed in, and a project of theirs', async () => {
    const POST = await load();
    const body = { projectId: 42, homeState: null, rooms: [], selectedProducts: {}, selectedFurniture: {}, edits: { progress: { step: 1, calculated: false } }, draft: true };
    expect((await POST(post('http://localhost/api/projects', body), ctx)).status).toBe(401);
    signedIn();
    db.row = null;
    expect((await POST(post('http://localhost/api/projects', body), ctx)).status).toBe(404);
    expect(db.updates).toHaveLength(0);
    expect(db.inserts).toHaveLength(0);
  });

  it('saves a calculation still on its first step — no home state, no rooms — with its board and no totals', async () => {
    signedIn();
    const POST = await load();
    const board = { plan: null, floorPlanUrl: '/uploads/plans/p.png', finishes: [] };
    const res = await POST(post('http://localhost/api/projects', { projectId: 42, homeState: null, rooms: [], selectedProducts: {}, selectedFurniture: {}, edits: { progress: { step: 1, calculated: false, at: 1 } }, board, draft: true }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ id: 42, rev: 1 });
    const set = lastUpdate();
    expect(set).toMatchObject({ totalCost: null, rooms: [], calculatorBoard: board, calculatorEdits: { progress: { step: 1, calculated: false, at: 1 } } });
    // Nothing else in the row needs it: a calculation on its own writes its home state as it is.
    expect(set.homeState).toBeNull();
  });

  it('never blanks a design’s home state or rooms with a calculation that has none yet', async () => {
    signedIn();
    db.row = own({ homeState: 'white_frame', plan: { rooms: [{ id: 'd' }] }, scene: { mode: 'full', progress: { step: 5, generated: true } }, rooms: [room] });
    const POST = await load();
    await POST(post('http://localhost/api/projects', { projectId: 42, homeState: null, rooms: [], selectedProducts: {}, selectedFurniture: {}, edits: { progress: { step: 1, calculated: false } }, draft: true }), ctx);
    const set = lastUpdate();
    expect('homeState' in set).toBe(false);
    expect('rooms' in set).toBe(false);
    expect('totalM2' in set).toBe(false);
  });

  it('refuses a worked-out calculation without a home state or rooms', async () => {
    signedIn();
    const POST = await load();
    const res = await POST(post('http://localhost/api/projects', { projectId: 42, homeState: null, rooms: [], selectedProducts: {}, selectedFurniture: {}, edits: worked }), ctx);
    expect(res.status).toBe(400);
  });

  it('reprices products from the catalogue, recomputes quantities from the rooms, and confirms a draft on "save"', async () => {
    signedIn();
    const POST = await load();
    const res = await POST(
      post('http://localhost/api/projects', {
        projectId: 42,
        homeState: 'green_frame',
        rooms: [room],
        selectedProducts: { laminate_global: { productId: 1, nameKa: 'x', pricePerUnit: 1, unit: 'm2', qty: 1, totalPrice: 1, imageUrl: null } },
        selectedFurniture: { r1: [{ productId: 2, nameKa: 'y', pricePerUnit: 1, unit: 'piece', qty: 50, totalPrice: 50, imageUrl: null }] },
        edits: worked,
        draft: false,
      }),
      ctx
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(sheetTotal(body.data.sheet, 'furniture')).toBe(800);
    const set = lastUpdate();
    const products = set.selectedProducts as Record<string, { qty: number; pricePerUnit: number; totalPrice: number }>;
    expect(products.laminate_global).toMatchObject({ qty: 22, pricePerUnit: 100, totalPrice: 2200 }); // 20 m² dry floor + 10 % waste
    expect((set.selectedFurniture as Record<string, Array<{ qty: number; totalPrice: number }>>).r1[0]).toMatchObject({ qty: 1, totalPrice: 800 });
    expect(set).toMatchObject({ homeState: 'green_frame', mode: 'full', status: 'saved' });
    expect(Number(set.totalCost)).toBeGreaterThan(0);
  });

  it('saves a calculation with deleted picks at the prices the row last had, and names them once', async () => {
    signedIn();
    const pick = (productId: number, pricePerUnit: number, unit = 'm2') => ({ productId, nameKa: 'ძველი', pricePerUnit, unit, qty: 1, totalPrice: 1, imageUrl: null });
    db.row = own({ selectedProducts: { laminate_global: pick(99, 42) }, selectedFurniture: { r1: [pick(98, 300, 'piece')] } });
    const POST = await load();
    const res = await POST(post('http://localhost/api/projects', { projectId: 42, homeState: 'green_frame', rooms: [room], selectedProducts: { laminate_global: pick(99, 1) }, selectedFurniture: { r1: [pick(98, 1, 'piece'), pick(98, 1, 'piece')] }, edits: worked, draft: true }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).data.gone.map((p: { productId: number }) => p.productId)).toEqual([99, 98]);
    const set = lastUpdate() as { selectedProducts: Record<string, Row>; selectedFurniture: Record<string, Row[]> };
    expect(set.selectedProducts.laminate_global).toMatchObject({ pricePerUnit: 42, qty: 22, totalPrice: 924 });
    expect(set.selectedFurniture.r1.map((p) => p.pricePerUnit)).toEqual([300, 300]);
  });

  it('counts a room’s floor and walls from that room — as the catalogue step shows them — in the catalogue’s own unit', async () => {
    signedIn();
    const POST = await load();
    const pick = (productId: number, over: object) => ({ productId, nameKa: 'x', pricePerUnit: 1, unit: 'm2', qty: 999, totalPrice: 1, imageUrl: null, ...over });
    const res = await POST(
      post('http://localhost/api/projects', {
        projectId: 42,
        homeState: 'green_frame',
        rooms: [room],
        selectedProducts: {
          'laminate_room:r1': pick(1, { roomId: 'r1', surface: 'floor', categorySlug: 'laminate' }),
          // Sent in the wrong unit and as a floor: the catalogue's unit and the category's surface win.
          'paint_room:r1': pick(3, { roomId: 'r1', surface: 'floor', categorySlug: 'paint' }),
          // A room that is no longer in the flat.
          'laminate_room:gone': pick(1, { roomId: 'gone', categorySlug: 'laminate' }),
        },
        selectedFurniture: {},
        edits: worked,
        draft: true,
      }),
      ctx
    );
    expect(res.status).toBe(200);
    const products = lastUpdate().selectedProducts as Record<string, { qty: number; unit: string; totalPrice: number; roomId?: string; surface?: string }>;
    expect(Object.keys(products).sort()).toEqual(['laminate_room:r1', 'paint_room:r1']);
    expect(products['laminate_room:r1']).toMatchObject({ qty: 22, totalPrice: 2200, roomId: 'r1', surface: 'floor' }); // 20 m² + 10 % waste
    expect(products['paint_room:r1']).toMatchObject({ qty: 5, unit: 'liter', totalPrice: 250, roomId: 'r1', surface: 'wall' }); // 48.6 m² at 10 m² a litre
  });

  it('counts a floor two products share by their shares, and walls chosen one by one by those walls — whatever was sent', async () => {
    signedIn();
    const POST = await load();
    const pick = (productId: number, over: object) => ({ productId, nameKa: 'x', pricePerUnit: 1, unit: 'm2', qty: 999, totalPrice: 1, imageUrl: null, ...over });
    const res = await POST(
      post('http://localhost/api/projects', {
        projectId: 42,
        homeState: 'green_frame',
        // No walls recorded: the four sides of its 5 × 4 rectangle, 13.5 and 10.8 m² each.
        rooms: [room],
        selectedProducts: {
          // Shares that come to more than the floor: the first one's stands, the second has the rest.
          'laminate_room:r1': pick(1, { roomId: 'r1', surface: 'floor', categorySlug: 'laminate', share: 0.75 }),
          'floor-tiles_room:r1/floor2': pick(7, { roomId: 'r1', surface: 'floor', categorySlug: 'floor-tiles', share: 0.75 }),
          // Wall 1 claimed twice: the first pick keeps it.
          'paint_room:r1/walls3': pick(3, { roomId: 'r1', surface: 'wall', categorySlug: 'paint', walls: [0, 1, 3] }),
          'wall-tiles_room:r1/walls8': pick(8, { roomId: 'r1', surface: 'wall', categorySlug: 'wall-tiles', walls: [1, 2] }),
        },
        selectedFurniture: {},
        edits: worked,
        draft: true,
      }),
      ctx
    );
    expect(res.status).toBe(200);
    const products = lastUpdate().selectedProducts as Record<string, { qty: number; totalPrice: number; share?: number; walls?: number[] }>;
    expect(Object.keys(products).sort()).toEqual(['floor-tiles_room:r1/floor2', 'laminate_room:r1', 'paint_room:r1/walls3', 'wall-tiles_room:r1/walls8']);
    expect(products['laminate_room:r1']).toMatchObject({ share: 0.75, qty: 16.5, totalPrice: 1650 }); // 15 m² + 10 %
    expect(products['floor-tiles_room:r1/floor2']).toMatchObject({ share: 0.25, qty: 5.5, totalPrice: 330 }); // 5 m² + 10 %
    expect(products['paint_room:r1/walls3']).toMatchObject({ walls: [0, 1, 3], qty: 4, totalPrice: 200 }); // 35.1 m² at 10 m² a litre
    expect(products['wall-tiles_room:r1/walls8']).toMatchObject({ walls: [2], qty: 14.9, totalPrice: 670.5 }); // 13.5 m² + 10 %
  });

  it('hangs the doors on the board it carries — and buys a door chosen for the whole flat for them — not one a room', async () => {
    signedIn();
    const POST = await load();
    const rectangle = (x: number) => [{ x, z: 0 }, { x: x + 4, z: 0 }, { x: x + 4, z: 3 }, { x, z: 3 }];
    const door = (roomId: string, to: string) => ({ id: `${roomId}-${to}-d`, kind: 'door', wallIndex: 1, t: 0.5, widthM: 0.85, heightM: 2.05, sillM: 0, roomId, connectsToRoomId: to, exterior: false });
    // Two rooms with one door between them, its two halves: the plan step's board, as a plan read from an upload has it.
    const board = (doors: boolean) => ({
      plan: {
        rooms: [
          { id: 'r1', type: 'living_room', name: 'მისაღები', polygon: rectangle(0), heightM: 2.7, areaM2: 12, perimeterM: 14, openings: doors ? [door('r1', 'r2')] : [] },
          { id: 'r2', type: 'bedroom', name: 'საძინებელი', polygon: rectangle(4), heightM: 2.7, areaM2: 12, perimeterM: 14, openings: doors ? [door('r2', 'r1')] : [] },
        ],
        metresPerPixel: null,
        bounds: { width: 8, depth: 3 },
        source: 'parsed',
        wallThicknessM: 0.12,
      },
      floorPlanUrl: null,
      finishes: [],
    });
    const save = (doors: boolean) =>
      POST(
        post('http://localhost/api/projects', {
          projectId: 42,
          homeState: 'white_frame',
          rooms: [room, { ...room, id: 'r2', type: 'bedroom', nameKa: 'საძინებელი' }],
          selectedProducts: { doors_global: { productId: 4, nameKa: 'x', pricePerUnit: 1, unit: 'piece', qty: 999, totalPrice: 1, imageUrl: null } },
          selectedFurniture: {},
          edits: worked,
          board: board(doors),
          draft: true,
        }),
        ctx
      );
    const doorLine = (sheet: Sheet) => labourLine(sheet, 'door_install');
    const doorPick = () => (lastUpdate().selectedProducts as Record<string, { qty: number; totalPrice: number }>).doors_global;

    const drawn = await save(true);
    expect(drawn.status).toBe(200);
    expect(doorLine((await drawn.json()).data.sheet)).toMatchObject({ qty: 1, total: 150 });
    expect(doorPick()).toMatchObject({ qty: 1, totalPrice: 620 });

    // A board with no doorway drawn says nothing about the doors: a door a room, as before.
    const bare = await save(false);
    expect(doorLine((await bare.json()).data.sheet)).toMatchObject({ qty: 2, total: 300 });
    expect(doorPick()).toMatchObject({ qty: 2, totalPrice: 1240 });
  });

  it('keeps the windows with the rooms, takes them off a wall chosen on its own, and buys a window for the whole flat for the board’s', async () => {
    signedIn();
    const POST = await load();
    const window = (wallIndex: number) => ({ id: `r1-w${wallIndex}`, kind: 'window', wallIndex, t: 0.5, widthM: 1.8, heightM: 1.4, sillM: 0.9, roomId: 'r1', connectsToRoomId: null, exterior: true });
    const board = {
      plan: {
        rooms: [{ id: 'r1', type: 'living_room', name: 'მისაღები', polygon: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 4 }, { x: 0, z: 4 }], heightM: 2.7, areaM2: 20, perimeterM: 18, openings: [window(0), window(1)] }],
        metresPerPixel: null,
        bounds: { width: 5, depth: 4 },
        source: 'parsed',
        wallThicknessM: 0.12,
      },
      floorPlanUrl: null,
      finishes: [],
    };
    // The room as the plan step reads it off that board: two 1.8 × 1.4 m windows, 2.52 m² each, off its walls.
    const windowed = { ...room, walls: [5, 4, 5, 4], wallsM2: [10.98, 8.28, 13.5, 10.8], wallM2: 43.56 };
    const pick = (productId: number, over: object) => ({ productId, nameKa: 'x', pricePerUnit: 1, unit: 'piece', qty: 999, totalPrice: 1, imageUrl: null, ...over });
    const res = await POST(
      post('http://localhost/api/projects', {
        projectId: 42,
        homeState: 'white_frame',
        rooms: [windowed],
        selectedProducts: {
          'wall-tiles_room:r1/walls8': pick(8, { roomId: 'r1', surface: 'wall', categorySlug: 'wall-tiles', walls: [0], unit: 'm2' }),
          windows_global: pick(9, { categorySlug: 'windows' }),
        },
        selectedFurniture: {},
        edits: worked,
        board,
        draft: true,
      }),
      ctx
    );
    expect(res.status).toBe(200);
    const set = lastUpdate();
    expect((set.rooms as Array<{ wallsM2?: number[] }>)[0].wallsM2).toEqual([10.98, 8.28, 13.5, 10.8]);
    const products = set.selectedProducts as Record<string, { qty: number; totalPrice: number }>;
    expect(products['wall-tiles_room:r1/walls8']).toMatchObject({ qty: 12.1, totalPrice: 544.5 }); // 13.5 m² less 2.52, + 10 %
    expect(products.windows_global).toMatchObject({ qty: 2, totalPrice: 1400 }); // the board's two, not a window a room
    // The painting is the room's walls without the windows.
    expect(labourLine((await res.json()).data.sheet, 'paint_walls')).toMatchObject({ qty: 43.56 });
  });

  it('turns a design in the row into a renovation in place, and counts it as a write to the design', async () => {
    signedIn();
    db.row = own({ plan: { rooms: [{ id: 'd' }] }, scene: { mode: 'design_only', progress: { step: 5, generated: true } }, mode: 'design_only' });
    const POST = await load();
    await POST(post('http://localhost/api/projects', { projectId: 42, homeState: 'black_frame', rooms: [room], selectedProducts: {}, selectedFurniture: {}, edits: worked, draft: true }), ctx);
    const set = lastUpdate();
    expect(set.mode).toBe('full');
    expect('scene' in set).toBe(true);
    expect('designRev' in set).toBe(true);
  });

  it('refuses a save made from an older revision than the row’s, unless the person chose to keep theirs', async () => {
    signedIn();
    db.row = own({ calculatorRev: 4 });
    const POST = await load();
    const body = { projectId: 42, baseRev: 3, homeState: 'green_frame', rooms: [room], selectedProducts: {}, selectedFurniture: {}, edits: worked, draft: true };
    const stale = await POST(post('http://localhost/api/projects', body), ctx);
    expect(stale.status).toBe(409);
    expect((await stale.json()).error).toBe('PROJECT_CHANGED');
    expect(db.updates).toHaveLength(0);
    const forced = await POST(post('http://localhost/api/projects', { ...body, force: true }), ctx);
    expect(forced.status).toBe(200);
    expect((await forced.json()).data.rev).toBe(5);
  });

  it('takes a save that follows this browser’s own write whose answer never came back', async () => {
    signedIn();
    // The last write (id "w1") landed and moved the row to 4, but its answer was lost: the browser still says 3.
    db.row = own({ calculatorRev: 4, calculatorSaveId: 'w1' });
    const POST = await load();
    const body = { projectId: 42, baseRev: 3, prevSaveId: 'w1', saveId: 'w2', homeState: 'green_frame', rooms: [room], selectedProducts: {}, selectedFurniture: {}, edits: worked, draft: true };
    const res = await POST(post('http://localhost/api/projects', body), ctx);
    expect(res.status).toBe(200);
    expect(lastUpdate().calculatorSaveId).toBe('w2');
    // Somebody else's write in between is still a conflict.
    db.row = own({ calculatorRev: 4, calculatorSaveId: 'other' });
    expect((await POST(post('http://localhost/api/projects', body), ctx)).status).toBe(409);
  });

  it('refuses the loser of two saves racing each other, forced or not', async () => {
    signedIn();
    db.affected = 0;
    const POST = await load();
    const res = await POST(post('http://localhost/api/projects', { projectId: 42, baseRev: 0, homeState: 'green_frame', rooms: [room], selectedProducts: {}, selectedFurniture: {}, edits: worked, draft: true }), ctx);
    expect(res.status).toBe(409);
    const forced = await POST(post('http://localhost/api/projects', { projectId: 42, baseRev: 0, force: true, homeState: 'green_frame', rooms: [room], selectedProducts: {}, selectedFurniture: {}, edits: worked, draft: true }), ctx);
    expect(forced.status).toBe(409);
  });

  it('never takes the client’s price for a product neither the catalogue nor the row knows', async () => {
    signedIn();
    const POST = await load();
    const res = await POST(
      post('http://localhost/api/projects', {
        projectId: 42,
        homeState: 'green_frame',
        rooms: [room],
        selectedProducts: { paint_global: { productId: 999, nameKa: 'x', pricePerUnit: 1, unit: 'liter', qty: 1, totalPrice: 1, imageUrl: null } },
        selectedFurniture: {},
        edits: worked,
      }),
      ctx
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.gone).toMatchObject([{ productId: 999 }]);
    expect((lastUpdate().selectedProducts as Record<string, Row>).paint_global).toMatchObject({ pricePerUnit: 0, totalPrice: 0 });
  });

  it('rejects an invalid body with 400', async () => {
    const POST = await load();
    expect((await POST(post('http://localhost/api/projects', { homeState: 'purple' }), ctx)).status).toBe(400);
  });

  it('saves an old renovation with the strip-out in its labour', async () => {
    signedIn();
    const POST = await load();
    const save = (homeState: string) => POST(post('http://localhost/api/projects', { projectId: 42, homeState, rooms: [room], selectedProducts: {}, selectedFurniture: {}, edits: worked, force: true }), ctx);
    const res = await save('old_renovation');
    expect(res.status).toBe(200);
    const old = lastUpdate();
    const keys = ((await res.json()).data.sheet as Sheet).lines.filter((l) => l.section === 'labour').map((l) => l.key);
    // A dry room has no tiles to break out.
    expect(keys.slice(0, 3)).toEqual(['demolish_floor', 'demolish_walls', 'debris_old']);
    // The same flat as a black frame: no floor or walls to break up and a new build's rubbish
    // (5 ₾/m²) instead of an old renovation's (40 ₾/m²).
    await save('black_frame');
    const black = lastUpdate();
    const stripOut = 20 * 15 + 48.6 * 20 + 20 * 40 - 20 * 5;
    expect(Number(old.totalWorkersCost) - Number(black.totalWorkersCost)).toBeCloseTo(stripOut, 2);
  });

  it('throttles repeated saves from one address', async () => {
    signedIn();
    const POST = await load();
    const ip = '198.51.100.250';
    let last = 0;
    for (let i = 0; i < 25; i++) {
      const res = await POST(post('http://localhost/api/projects', { projectId: 42, homeState: 'green_frame', rooms: [room], selectedProducts: {}, selectedFurniture: {}, edits: worked, force: true }, ip), ctx);
      last = res.status;
    }
    expect(last).toBe(429);
  });
});

describe('POST /api/design/projects (the design)', () => {
  const load = async () => (await import('@/app/api/design/projects/route')).POST;

  const plan = {
    rooms: [
      {
        id: 'living',
        type: 'living_room',
        name: 'მისაღები',
        polygon: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 4 }, { x: 0, z: 4 }],
        heightM: 2.7,
        areaM2: 20,
        perimeterM: 18,
        openings: [],
      },
    ],
    metresPerPixel: null,
    bounds: { width: 5, depth: 4 },
    source: 'manual',
    wallThicknessM: 0.12,
  };
  const snapshot = (productId: number, qty: number) => ({ productId, nameKa: 'x', slug: 'x', brand: null, pricePerUnit: 1, unit: 'piece', qty, totalPrice: 1, imageUrl: null, colorHex: null, textureUrl: null, model3dUrl: '/models/x.glb', categorySlug: 'sofas', store: null });
  const designRow = (patch: Row = {}) => own({ selectedProducts: null, selectedFurniture: null, calculatorEdits: null, mode: 'design_only', plan: { rooms: [] }, scene: { progress: { step: 1, generated: false } }, ...patch });

  beforeEach(() => {
    db.row = designRow();
  });

  it('needs somebody signed in, and a project of theirs', async () => {
    const POST = await load();
    const body = { projectId: 42, plan, scene: { styleId: 'scandinavian', mode: 'design_only', budgetGel: null, items: [], finishes: [] } };
    expect((await POST(post('http://localhost/api/design/projects', body), ctx)).status).toBe(401);
    signedIn();
    db.row = null;
    expect((await POST(post('http://localhost/api/design/projects', body), ctx)).status).toBe(404);
  });

  it('saves a blank sheet — the design’s first step — and step 1’s answers with it', async () => {
    signedIn();
    const POST = await load();
    const blank = { ...plan, rooms: [], walls: [] };
    const progress = { step: 1, generated: false, at: 1, modeChosen: true, emptyStart: false };
    const res = await POST(post('http://localhost/api/design/projects', { projectId: 42, homeState: null, plan: blank, scene: { styleId: 'scandinavian', mode: 'design_only', budgetGel: null, items: [], finishes: [], progress }, draft: true }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ id: 42, rev: 1 });
    expect(lastUpdate()).toMatchObject({ homeState: null, rooms: [], totalCost: null, scene: { progress } });
  });

  it('stores no totals for a design autosaved before it was generated', async () => {
    signedIn();
    const POST = await load();
    const scene = (generated: boolean) => ({ styleId: 'scandinavian', mode: 'full', budgetGel: null, items: [], finishes: [], progress: { step: 4, generated } });
    const save = (generated: boolean) => POST(post('http://localhost/api/design/projects', { projectId: 42, plan, homeState: 'black_frame', scene: scene(generated), draft: true, force: true }), ctx);
    expect((await save(false)).status).toBe(200);
    expect(lastUpdate()).toMatchObject({ totalCost: null, totalMaterialsCost: null, homeState: 'black_frame' });
    // A renovation priced before generation would be the works alone; once generated it is the budget.
    expect((await save(true)).status).toBe(200);
    expect(Number(lastUpdate().totalCost)).toBeGreaterThan(0);
  });

  it('leaves the calculation’s home state, rooms and renovation alone once the project has one', async () => {
    signedIn();
    db.row = designRow({ selectedProducts: {}, calculatorEdits: { progress: { step: 7, calculated: true } }, homeState: 'black_frame', mode: 'full', rooms: [room] });
    const POST = await load();
    await POST(post('http://localhost/api/design/projects', { projectId: 42, plan, homeState: null, scene: { styleId: 'scandinavian', mode: 'design_only', budgetGel: null, items: [], finishes: [], progress: { step: 5, generated: true } } }), ctx);
    const set = lastUpdate();
    for (const key of ['homeState', 'rooms', 'totalM2', 'mode']) expect(key in set).toBe(false);
    expect((set.scene as { mode: string }).mode).toBe('full');
  });

  it('saves a design with a deleted product at the price the row last had for it, from no shop, and names it', async () => {
    signedIn();
    const shop = { id: 7, nameKa: 'მაღაზია', logoUrl: null, websiteUrl: null, phone: null, address: null, city: null, rating: null, deliveryDays: null, deliveryFeeGel: null };
    const piece = (id: string, product: Row) => ({ id, roomId: 'living', slot: 'sofa', kind: 'sofa_3seat', position: { x: 1, z: 1 }, elevationM: 0, rotation: 0, size: { width: 2, depth: 0.9, height: 0.8 }, product });
    const scene = (items: unknown[], finishes: unknown[] = []) => ({ styleId: 'scandinavian', mode: 'design_only', budgetGel: null, items, finishes, progress: { step: 5, generated: true } });
    const gone = { ...snapshot(99, 1), nameKa: 'ძველი დივანი', pricePerUnit: 640, totalPrice: 640, store: shop };
    const paint = { ...snapshot(98, 48), nameKa: 'ძველი საღებავი', unit: 'm2', pricePerUnit: 5, sale: { unit: 'liter', pricePerUnit: 50, coveragePerUnit: 10 } };
    const wall = (product: Row) => ({ roomId: 'living', surface: 'wall', colorHex: '#ffffff', textureUrl: null, textureScaleM: 1, product });
    db.row = designRow({ scene: scene([piece('a', gone)], [wall(paint)]) });
    const POST = await load();
    const forged = { ...gone, pricePerUnit: 1, model3dUrl: 'https://evil.example/x.glb' };
    const never = { ...snapshot(97, 1), nameKa: 'არასდროს', pricePerUnit: 5000, store: shop };
    const res = await POST(post('http://localhost/api/design/projects', { projectId: 42, plan, scene: scene([piece('a', forged), piece('b', never), piece('c', snapshot(2, 1))], [wall({ ...paint, pricePerUnit: 999 })]), draft: true }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).data.gone.map((p: { productId: number }) => p.productId).sort()).toEqual([97, 98, 99]);
    const saved = lastUpdate().scene as { items: Array<{ product: Row }>; finishes: Array<{ product: Row }> };
    expect(saved.items[0].product).toMatchObject({ productId: 99, pricePerUnit: 640, model3dUrl: '/models/x.glb', store: null });
    expect(saved.items[1].product).toMatchObject({ productId: 97, pricePerUnit: 0, store: null });
    expect(saved.items[2].product).toMatchObject({ productId: 2, pricePerUnit: 800 });
    expect(saved.finishes[0].product).toMatchObject({ pricePerUnit: 5, sale: { unit: 'liter', pricePerUnit: 50 } });
    // Nothing of it reaches a store: the catalogue, asked who sells it today, has no answer.
    const { sceneLinesByStore } = await import('@/lib/finance/money');
    const lines = sceneLinesByStore(lastUpdate().plan as never, lastUpdate().scene as never, () => null);
    expect([...lines.groups.values()].flat().map((l) => l.productId)).not.toContain(99);
    expect(lines.unassigned.map((l) => l.productId)).toContain(99);
  });

  it('reprices furniture per slot and finishes per square metre of the room', async () => {
    signedIn();
    const POST = await load();
    const res = await POST(
      post('http://localhost/api/design/projects', {
        projectId: 42,
        plan,
        scene: {
          styleId: 'scandinavian',
          mode: 'design_only',
          budgetGel: null,
          items: [{ id: 'i1', roomId: 'living', slot: 'sofa', kind: 'sofa_3seat', position: { x: 1, z: 1 }, elevationM: 0, rotation: 0, size: { width: 2, depth: 0.9, height: 0.8 }, product: snapshot(2, 40) }],
          finishes: [{ roomId: 'living', surface: 'floor', colorHex: '#ffffff', textureUrl: null, textureScaleM: 1, product: snapshot(3, 1) }],
        },
      }),
      ctx
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.cost.furnitureTotal).toBe(800); // qty forced back to 1
    expect(body.data.cost.finishesTotal).toBe(100); // 20 m² × (50 GEL / 10 m² per litre)
    const set = lastUpdate() as { scene: { finishes: Array<{ product: { unit: string; qty: number } }> } };
    expect(set.scene.finishes[0].product).toMatchObject({ unit: 'm2', qty: 20 });
  });

  it('buys the style’s walls in a renovation only where the strip painted over them does not lie', async () => {
    signedIn();
    const POST = await load();
    const wall = { roomId: 'living', surface: 'wall', colorHex: '#ffffff', textureUrl: null, textureScaleM: 1 };
    const res = await POST(
      post('http://localhost/api/design/projects', {
        projectId: 42,
        plan,
        homeState: 'white_frame',
        scene: {
          styleId: 'scandinavian',
          mode: 'full',
          budgetGel: null,
          items: [],
          progress: { step: 5, generated: true },
          // The style's own paint on every wall, and a metre-wide strip of something else over one.
          finishes: [
            { ...wall, product: snapshot(3, 1), origin: 'style' },
            { ...wall, wallIndex: 0, span: { from: 0, to: 1 }, product: snapshot(1, 1), origin: 'studio' },
          ],
        },
      }),
      ctx
    );
    expect(res.status).toBe(200);
    const { cost } = (await res.json()).data;
    // 48.6 m² of wall: 2.7 m² under the strip at 100 GEL, the other 45.9 m² in paint — 4.59 litres
    // at 10 m² a litre, bought as the tins come: 5 whole litres at 50 GEL.
    const finishLines = cost.lines.filter((l: { section: string }) => l.section === 'finishes').map((l: { key: string; qty: number; unit: string; total: number }) => [l.key, l.qty, l.unit, l.total]);
    expect(finishLines).toEqual([
      ['product-3', 5, 'liter', 250],
      ['product-1', 2.7, 'm2', 270],
    ]);
    expect(cost.finishesTotal).toBe(520);
    // What is stored is what each finish covers; the budget is what shows.
    const set = lastUpdate() as { scene: { finishes: Array<{ product: { qty: number } }> } };
    expect(set.scene.finishes.map((f) => f.product.qty)).toEqual([48.6, 2.7]);
  });

  // A door, a socket and a radiator are order lines a store is sent, exactly as a sofa is —
  // so their snapshots are no more to be trusted than a sofa's.
  const fittedPlan = (doorId: number) => ({
    ...plan,
    rooms: [{ ...plan.rooms[0], openings: [{ id: 'd1', kind: 'door', wallIndex: 0, t: 0.5, widthM: 0.9, heightM: 2.1, sillM: 0, roomId: 'living', exterior: true, origin: 'user', product: snapshot(doorId, 7) }] }],
    technical: { points: [{ id: 't1', kind: 'radiator', roomId: 'living', position: { x: 2, z: 0.1 }, origin: 'user', sections: 8, product: snapshot(6, 1) }] },
  });
  const fittedScene = {
    styleId: 'scandinavian',
    mode: 'design_only',
    budgetGel: null,
    items: [],
    finishes: [],
    electrical: [{ id: 's1', roomId: 'living', kind: 'socket_double', position: { x: 1, z: 0.01 }, elevationM: 0.45, wallIndex: 0, t: 0.2, count: 2, origin: 'user', product: snapshot(5, 99) }],
  };

  it('reprices doors, fittings and radiators too: a door apiece, a double socket as two, a radiator by its sections', async () => {
    signedIn();
    const POST = await load();
    const res = await POST(post('http://localhost/api/design/projects', { projectId: 42, plan: fittedPlan(4), scene: fittedScene }), ctx);
    expect(res.status).toBe(200);
    const set = lastUpdate() as {
      plan: { rooms: Array<{ openings: Array<{ product: Record<string, number> }> }>; technical: { points: Array<{ product: Record<string, number> }> } };
      scene: { electrical: Array<{ product: Record<string, number> }> };
    };
    expect(set.plan.rooms[0].openings[0].product).toMatchObject({ pricePerUnit: 620, qty: 1, totalPrice: 620 });
    expect(set.scene.electrical[0].product).toMatchObject({ pricePerUnit: 30, qty: 2, totalPrice: 60 });
    expect(set.plan.technical.points[0].product).toMatchObject({ pricePerUnit: 38, qty: 8, totalPrice: 304 });
    const { cost } = (await res.json()).data;
    expect(cost.openingsTotal).toBe(620);
    expect(cost.lines.find((l: { key: string }) => l.key === 'product-5')).toMatchObject({ qty: 2, total: 60 });
    expect(cost.lines.find((l: { key: string }) => l.key === 'product-6')).toMatchObject({ qty: 8, total: 304 });
  });

  it('reprices the equipment one per point, and a kitchen’s material by the façade it measures', async () => {
    signedIn();
    const POST = await load();
    const kitchen = { id: 'k1', roomId: 'living', slot: 'kitchen_run', kind: 'kitchen_run', position: { x: 2, z: 0.4 }, elevationM: 0, rotation: 0, size: { width: 3, depth: 0.62, height: 0.92 }, product: snapshot(2, 1), kitchenMaterial: { ...snapshot(11, 99), unit: 'm2', categorySlug: 'kitchen-custom' } };
    const body = {
      projectId: 42,
      plan: { ...plan, technical: { points: [{ id: 'a1', kind: 'ac_unit', roomId: 'living', position: { x: 2, z: 0.1 }, elevationM: 2.22, origin: 'user', product: snapshot(10, 5) }] } },
      scene: { ...fittedScene, electrical: [], items: [kitchen] },
    };
    const res = await POST(post('http://localhost/api/design/projects', body), ctx);
    expect(res.status).toBe(200);
    const set = lastUpdate() as { plan: { technical: { points: Array<{ product: Record<string, number> }> } }; scene: { items: Array<{ kitchenMaterial: Record<string, number> }> } };
    expect(set.plan.technical.points[0].product).toMatchObject({ pricePerUnit: 1450, qty: 1, totalPrice: 1450 });
    // 3 m of run: 2.7 m² of lower fronts and 1.51 m² of upper ones.
    expect(set.scene.items[0].kitchenMaterial).toMatchObject({ pricePerUnit: 850, qty: 2.7, totalPrice: 2295 });
    const { cost } = (await res.json()).data;
    expect(cost.lines.find((l: { key: string }) => l.key === 'product-10')).toMatchObject({ qty: 1, total: 1450, estimated: false });
    expect(cost.lines.find((l: { key: string }) => l.key === 'product-11')).toMatchObject({ qty: 2.7, total: 2295, estimated: false });
  });

  it('reprices a boiler’s cabinet at the catalogue’s price by the façade the server measures', async () => {
    signedIn();
    const POST = await load();
    // A forged price and quantity: the server's are 520 ₾/m² over a cabinet from the floor to 10 cm over the boiler: 0.62 × 2.42 + 2 × 0.44 × 2.42 = 3.63 m².
    const boiler = { id: 'b1', kind: 'boiler', roomId: 'living', position: { x: 0.1, z: 2 }, elevationM: 1.6, origin: 'user', cabinet: { ...snapshot(13, 1), unit: 'm2', qty: 0.1, totalPrice: 0.1 } };
    const res = await POST(post('http://localhost/api/design/projects', { projectId: 42, plan: { ...plan, technical: { points: [boiler] } }, scene: { ...fittedScene, electrical: [] } }), ctx);
    expect(res.status).toBe(200);
    const set = lastUpdate() as { plan: { technical: { points: Array<{ cabinet: Record<string, number> }> } } };
    expect(set.plan.technical.points[0].cabinet).toMatchObject({ pricePerUnit: 520, qty: 3.63, totalPrice: 1887.6 });
    const { cost } = (await res.json()).data;
    expect(cost.lines.find((l: { key: string }) => l.key === 'product-13')).toMatchObject({ qty: 3.63, unit: 'm2', total: 1887.6, estimated: false });
  });

  it('drops a kitchen “material” the catalogue does not sell by the m² — the kitchen is the estimate again', async () => {
    signedIn();
    const POST = await load();
    const kitchen = { id: 'k1', roomId: 'living', slot: 'kitchen_run', kind: 'kitchen_run', position: { x: 2, z: 0.4 }, elevationM: 0, rotation: 0, size: { width: 3, depth: 0.62, height: 0.92 }, product: snapshot(2, 1), kitchenMaterial: { ...snapshot(12, 4.21), unit: 'm2', categorySlug: 'kitchen-custom' } };
    const res = await POST(post('http://localhost/api/design/projects', { projectId: 42, plan, scene: { ...fittedScene, electrical: [], items: [kitchen] } }), ctx);
    expect(res.status).toBe(200);
    const set = lastUpdate() as { scene: { items: Array<{ kitchenMaterial?: unknown }> } };
    expect(set.scene.items[0].kitchenMaterial).toBeUndefined();
    const { cost } = (await res.json()).data;
    expect(cost.lines.some((l: { key: string }) => l.key === 'product-12')).toBe(false);
    expect(cost.lines.find((l: { key: string }) => l.key === 'kitchen_run_custom')).toMatchObject({ estimated: true });
  });

  it('keeps a door the catalogue does not know, at no price and from no shop', async () => {
    signedIn();
    const POST = await load();
    const res = await POST(post('http://localhost/api/design/projects', { projectId: 42, plan: fittedPlan(999), scene: fittedScene }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).data.gone).toMatchObject([{ productId: 999 }]);
    const doors = (lastUpdate().plan as { rooms: Array<{ openings: Array<{ product?: Row | null }> }> }).rooms.flatMap((r) => r.openings).filter((o) => o.product?.productId === 999);
    expect(doors.length).toBeGreaterThan(0);
    for (const door of doors) expect(door.product).toMatchObject({ pricePerUnit: 0, store: null });
  });

  it('refuses a finish for a room that is not on the plan', async () => {
    signedIn();
    const POST = await load();
    const res = await POST(
      post('http://localhost/api/design/projects', {
        projectId: 42,
        plan,
        scene: { styleId: 'scandinavian', mode: 'design_only', budgetGel: null, items: [], finishes: [{ roomId: 'ghost', surface: 'floor', colorHex: '#ffffff', textureUrl: null, textureScaleM: 1, product: snapshot(3, 1) }] },
      }),
      ctx
    );
    expect(res.status).toBe(400);
    expect(db.updates).toHaveLength(0);
  });

  it('refuses on Free a change the studio locks, and writes nothing', async () => {
    signedIn();
    slots.free = true;
    const laidOut = { styleId: 'scandinavian', mode: 'design_only', budgetGel: null, items: [], finishes: [], generation: { by: 'engine', at: '2026-10-20T10:00:00Z' }, progress: { step: 5, generated: true } };
    db.row = designRow({ plan, scene: { ...laidOut, finishes: [] } });
    const POST = await load();
    const res = await POST(post('http://localhost/api/design/projects', { projectId: 42, plan, scene: { ...laidOut, generation: { by: 'engine', at: '2026-10-21T10:00:00Z' } } }), ctx);
    slots.free = false;
    expect(res.status).toBe(402);
    expect((await res.json()).error).toBe('PLAN_REQUIRED');
    expect(res.headers.get('X-Plan-Feature')).toBe('catalog');
    expect(db.updates).toHaveLength(0);
  });

  it('refuses any save of the design while the server generates it, and takes it once the job is over or dead', async () => {
    signedIn();
    db.row = designRow({ designRev: 4 });
    const POST = await load();
    const body = (patch: Row = {}) => ({ projectId: 42, baseRev: 4, plan, scene: { styleId: 'scandinavian', mode: 'design_only', budgetGel: null, items: [], finishes: [] }, draft: true, ...patch });
    const now = new Date();
    for (const stage of ['designing', 'checking']) {
      jobs.latest = { id: 9, projectId: 42, stage, stageAt: now };
      // From the newest revision, forced or not: the job writes over the revision it started from.
      for (const patch of [{}, { force: true }]) {
        const res = await POST(post('http://localhost/api/design/projects', body(patch)), ctx);
        expect(res.status).toBe(409);
        expect((await res.json()).error).toBe('DESIGN_GENERATING');
      }
    }
    expect(db.updates).toHaveLength(0);
    // Over: done, failed, or a stage long past its function's life.
    for (const latest of [{ stage: 'done', stageAt: now }, { stage: 'failed', stageAt: now }, { stage: 'designing', stageAt: new Date(now.getTime() - JOB_STALE_MS - 1000) }]) {
      jobs.latest = { id: 9, projectId: 42, ...latest };
      const res = await POST(post('http://localhost/api/design/projects', body({ baseRev: Number(db.row!.designRev) })), ctx);
      expect(res.status).toBe(200);
    }
  });

  it('refuses a save made from an older revision than the row’s', async () => {
    signedIn();
    db.row = designRow({ designRev: 2 });
    const POST = await load();
    const res = await POST(post('http://localhost/api/design/projects', { projectId: 42, baseRev: 1, plan, scene: { styleId: 'scandinavian', mode: 'design_only', budgetGel: null, items: [], finishes: [] } }), ctx);
    expect(res.status).toBe(409);
  });
});

describe('POST /api/projects/create and PATCH /api/projects/[id]', () => {
  const create = async () => (await import('@/app/api/projects/create/route')).POST;
  const rename = async () => (await import('@/app/api/projects/[id]/route')).PATCH;

  it('makes a project only for somebody signed in, and only with a name', async () => {
    const POST = await create();
    expect((await POST(post('http://localhost/api/projects/create', { name: 'ბინა', journey: 'calculator' }), ctx)).status).toBe(401);
    signedIn();
    expect((await POST(post('http://localhost/api/projects/create', { name: '   ', journey: 'calculator' }), ctx)).status).toBe(400);
    expect(db.inserts).toHaveLength(0);
  });

  it('makes none once the plan’s projects are used up', async () => {
    signedIn();
    slots.full = true;
    const POST = await create();
    const res = await POST(post('http://localhost/api/projects/create', { name: 'ბინა', journey: 'design' }), ctx);
    slots.full = false;
    expect(res.status).toBe(402);
    expect((await res.json()).error).toBe('PLAN_PROJECT_LIMIT');
    expect(db.inserts).toHaveLength(0);
  });

  it('makes a calculation on its first step, listed in the calculator’s hub and not the design’s', async () => {
    signedIn();
    const POST = await create();
    const res = await POST(post('http://localhost/api/projects/create', { name: ' ვაკის ბინა ', journey: 'calculator' }), ctx);
    expect(res.status).toBe(201);
    expect((await res.json()).data.id).toBe(42);
    expect(db.inserts[0]).toMatchObject({ userId: 5, nameKa: 'ვაკის ბინა', status: 'draft', homeState: null, rooms: [], selectedProducts: {}, mode: 'full', calculatorEdits: { progress: { step: 1, calculated: false } } });
    expect(db.inserts[0].plan).toBeUndefined();
  });

  it('makes a design on a blank sheet with step 1 unanswered, listed in the design’s hub and not the calculator’s', async () => {
    signedIn();
    const POST = await create();
    await POST(post('http://localhost/api/projects/create', { name: 'ბინა', journey: 'design' }), ctx);
    const values = db.inserts[0] as { mode: string; selectedProducts?: unknown; plan: { rooms: unknown[] }; scene: { progress: Record<string, unknown> } };
    expect(values.mode).toBe('design_only');
    expect(values.selectedProducts).toBeUndefined();
    expect(values.plan.rooms).toEqual([]);
    expect(values.scene.progress).toMatchObject({ step: 1, generated: false, modeChosen: false });
  });

  it('renames only the caller’s own project', async () => {
    signedIn();
    const PATCH = await rename();
    db.row = null;
    expect((await PATCH(request('PATCH', 'http://localhost/api/projects/42', { name: 'ახალი' }), { params: Promise.resolve({ id: '42' }) })).status).toBe(404);
    db.row = own();
    const res = await PATCH(request('PATCH', 'http://localhost/api/projects/42', { name: 'ახალი' }), { params: Promise.resolve({ id: '42' }) });
    expect(res.status).toBe(200);
    expect(lastUpdate()).toEqual({ nameKa: 'ახალი' });
  });
});
