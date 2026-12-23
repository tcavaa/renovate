import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeRoomAreas } from '@/lib/calculator/materials';
import type { SelectedProduct } from '@/lib/calculator/types';

/**
 * The calculator's own store: what a browser kept from the seven-step calculator opens in the
 * six steps it has now, and a room's floor and walls follow the room as it changes.
 */

const memory = new Map<string, string>();
let stores: typeof import('@/store/calculatorStore');

beforeAll(async () => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
    key: (i: number) => [...memory.keys()][i] ?? null,
    get length() {
      return memory.size;
    },
  });
  stores = await import('@/store/calculatorStore');
});

let nextId = 700;
beforeEach(() => {
  memory.clear();
  nextId += 1;
});

describe('a browser copy of another version', () => {
  it('is discarded — the project opens from its row (no older app versions are translated)', () => {
    const id = nextId;
    const state = { homeState: 'white_frame', rooms: [], selectedProducts: {}, selectedFurniture: {}, step: 6, at: 5, projectId: id, calculated: true };
    memory.set(`renovate-calculator:${id}`, JSON.stringify({ state, version: 3 }));
    expect(stores.useCalculatorStore.for(id).getState()).toMatchObject({ projectId: null, step: 1, calculated: false, homeState: null });
  });
});

describe('a room’s floor and walls', () => {
  const laminate: SelectedProduct = { productId: 7, nameKa: 'ლამინატი', pricePerUnit: 40, unit: 'm2', qty: 0, totalPrice: 0, imageUrl: null, categorySlug: 'laminate' };
  const room = (id: string, width: number) => computeRoomAreas({ id, type: 'bedroom', nameKa: id, width, length: 3.5, height: 2.7 });

  it('are counted again when the room is resized, and go when it goes', () => {
    const store = stores.useCalculatorStore.for(nextId);
    store.setState({ rooms: [room('a', 4), room('b', 3)] });
    store.getState().setRoomFinish(['a', 'b'], 'floor', laminate);
    expect(store.getState().selectedProducts['laminate_room:a'].qty).toBe(15.4);
    store.getState().updateRoom('a', room('a', 5));
    expect(store.getState().selectedProducts['laminate_room:a'].qty).toBe(19.3);
    store.getState().removeRoom('b');
    expect(Object.keys(store.getState().selectedProducts)).toEqual(['laminate_room:a']);
  });

  it('take a second floor product and a wall of its own, and the product left takes the floor when one is removed', () => {
    const tile: SelectedProduct = { ...laminate, productId: 9, categorySlug: 'floor-tiles', pricePerUnit: 50 };
    const paint: SelectedProduct = { ...laminate, productId: 12, categorySlug: 'paint', unit: 'liter', pricePerUnit: 30, coveragePerUnit: 10 };
    const store = stores.useCalculatorStore.for(nextId);
    store.setState({ rooms: [room('a', 4)] });
    const s = () => store.getState();
    s().setFloorProduct('a', 0, laminate);
    s().setFloorProduct('a', 1, tile);
    s().setFloorShare('a', 0.6);
    expect(s().selectedProducts['floor-tiles_room:a/floor2']).toMatchObject({ share: 0.4, qty: 6.2 }); // 5.6 m² + 10 %
    s().setRoomFinish(['a'], 'wall', paint);
    s().setWallProduct('a', 0, null);
    expect(s().selectedProducts['paint_room:a/walls12']).toMatchObject({ walls: [1, 2, 3] });
    s().setWallsOneByOne('a', false);
    expect(s().selectedProducts['paint_room:a']).toMatchObject({ qty: 5 });
    s().removeProduct('laminate_room:a');
    expect(Object.keys(s().selectedProducts).sort()).toEqual(['floor-tiles_room:a', 'paint_room:a']);
    expect(s().selectedProducts['floor-tiles_room:a']).toMatchObject({ qty: 15.4 });
  });

  it('lets go of a quantity set by hand when the product it was set for changes, and keeps the others', () => {
    const store = stores.useCalculatorStore.for(nextId);
    store.setState({ rooms: [room('a', 4), room('b', 3)] });
    const s = () => store.getState();
    s().setRoomFinish(['a'], 'floor', laminate);
    s().setQuantity(`finish:${laminate.productId}`, 40, 15.4);
    s().setQuantity('material:cement', 12, 10);
    s().setRoomFinish(['b'], 'floor', laminate);
    expect(s().quantities).toEqual({ 'material:cement': 12 });
    s().setQuantity(`finish:${laminate.productId}`, 40, 27);
    s().removeProduct('laminate_room:b');
    expect(s().quantities).toEqual({ 'material:cement': 12 });
  });
});
