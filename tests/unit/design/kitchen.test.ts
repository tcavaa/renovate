import { describe, expect, it } from 'vitest';
import { KITCHEN_RATES, asPlacedKitchen, drawnModelUrl, stretchedKitchen, isCustomKitchenItem, isKitchenMaterial, kitchenFacadeM2, kitchenMaterialCandidates, kitchenMaterialSignature, kitchenTotals, measureKitchenItem, measureKitchens, withKitchenMaterial, withKitchenMaterials } from '@/lib/design/layout/kitchen';
import { isFurnitureProduct } from '@/lib/design/products/catalogBrowser';
import { applySwap, candidatesFor } from '@/lib/design/products/matcher';
import { priceScene } from '@/lib/design/budget/pricing';
import { tickFor } from '@/lib/design/budget/ticks';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { DesignScene, FloorPlan, PlacedItem, SceneProduct, SceneStore } from '@/lib/design/types';

const product = (price: number): SceneProduct => ({ productId: 7, nameKa: 'kitchen', slug: 'k', brand: null, pricePerUnit: price, unit: 'piece', qty: 1, totalPrice: price, imageUrl: null, colorHex: null, textureUrl: null, model3dUrl: '/models/k.glb', categorySlug: 'kitchen-furniture', store: null });
const item = (over: Partial<PlacedItem> = {}): PlacedItem => ({ id: 'k1', roomId: 'r1', slot: 'kitchen_run', position: { x: 1, z: 1 }, elevationM: 0, rotation: 0, size: { width: 3, depth: 0.62, height: 0.92 }, kind: 'kitchen_run', product: product(1800), custom: true, ...over });

describe('made-to-measure kitchens', () => {
  it('measures a run by its base units’ façade and its worktop — the wall cabinets are a piece of their own', () => {
    const measure = measureKitchenItem(item());
    expect(measure.lengthM).toBe(3);
    expect(measure.lowerM2).toBeCloseTo(3 * 0.9, 2);
    expect(measure.upperM2).toBe(0);
    expect(measure.worktopM).toBe(3);
    expect(measure.totalM2).toBeCloseTo(measure.lowerM2, 6);
    expect(measure.totalGel).toBeCloseTo(measure.lowerM2 * KITCHEN_RATES.lowerPerM2 + 3 * KITCHEN_RATES.worktopPerM + 3 * KITCHEN_RATES.fittingPerM, 1);
  });

  it('measures wall cabinets by their own front, with no worktop', () => {
    const wall = item({ id: 'w1', slot: 'kitchen_wall', kind: 'kitchen_wall', elevationM: 1.5, size: { width: 2.4, depth: 0.35, height: 0.72 } });
    const measure = measureKitchenItem(wall);
    expect(measure.upperM2).toBeCloseTo(2.4 * 0.72, 2);
    expect(measure.lowerM2).toBe(0);
    expect(measure.worktopM).toBe(0);
    expect(kitchenFacadeM2(wall)).toBeCloseTo(1.73, 2);
    expect(measure.totalGel).toBeCloseTo(measure.upperM2 * KITCHEN_RATES.upperPerM2 + 2.4 * KITCHEN_RATES.fittingPerM, 1);
    expect(isCustomKitchenItem(wall)).toBe(true);
  });

  it('works an island from both sides and hangs nothing above it', () => {
    const island = measureKitchenItem(item({ id: 'k2', slot: 'kitchen_island', kind: 'kitchen_island', size: { width: 1.8, depth: 0.9, height: 0.94 } }));
    expect(island.upperM2).toBe(0);
    expect(island.lowerM2).toBeCloseTo(1.8 * 0.9 * 2, 2);
  });

  it('leaves the rest of the furniture alone, and a kitchen the person buys off the shelf', () => {
    expect(isCustomKitchenItem(item())).toBe(true);
    expect(isCustomKitchenItem(item({ custom: false }))).toBe(false);
    // No word either way: a shop's unit is a unit, a kitchen maker's material is made to measure.
    expect(isCustomKitchenItem(item({ custom: undefined }))).toBe(false);
    expect(isCustomKitchenItem(item({ custom: undefined, product: { ...product(650), categorySlug: 'kitchen-custom', unit: 'm2' } }))).toBe(true);
    expect(isCustomKitchenItem(item({ slot: 'sofa' }))).toBe(false);
    expect(measureKitchens([item(), item({ id: 's', slot: 'sofa' })])).toHaveLength(1);
    expect(kitchenTotals(measureKitchens([item(), item({ id: 'k2' })])).lengthM).toBe(6);
  });

  it('replaces the model’s price in the budget with the measurement, and says so', () => {
    const plan: FloorPlan = { rooms: [{ id: 'r1', type: 'kitchen', name: 'Kitchen', polygon: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 3 }, { x: 0, z: 3 }], heightM: 2.7, areaM2: 12, perimeterM: 14, openings: [] }], metresPerPixel: null, bounds: { width: 4, depth: 3 }, source: 'manual', wallThicknessM: 0.12, walls: [] };
    const scene: DesignScene = { styleId: 'modern', mode: 'design_only', budgetGel: null, items: [item()], finishes: [] };
    const cost = priceScene(plan, scene);
    const line = cost.lines.find((l) => l.key === 'kitchen_run_custom');
    expect(line).toBeDefined();
    expect(line!.unit).toBe('m2');
    expect(line!.estimated).toBe(true);
    expect(cost.kitchens).toHaveLength(1);
    // The model's own 1800 ₾ is not in the total; the measurement is.
    expect(cost.furnitureTotal).toBeCloseTo(cost.kitchens[0].totalGel, 2);
    expect(cost.lines.some((l) => l.key === 'product-7')).toBe(false);

    // Off the shelf, it is an ordinary product again.
    const stock = priceScene(plan, { ...scene, items: [item({ custom: false })] });
    expect(stock.furnitureTotal).toBeCloseTo(1800, 2);
    expect(stock.kitchens).toHaveLength(0);
  });
});

describe('the kitchen maker’s materials', () => {
  const maker: SceneStore = { id: 9, nameKa: 'სამზარეულოს ავეჯი — ინდივიდუალური დამზადება', logoUrl: null, websiteUrl: null, phone: null, address: null, city: null, rating: null, deliveryDays: 21, deliveryFeeGel: 0 };
  const material = (id: number, price: number, styles: string[]): CatalogProduct =>
    ({ id, nameKa: `m${id}`, slug: `m${id}`, brand: null, categorySlug: 'kitchen-custom', pricePerUnit: price, unit: 'm2', imageUrl: null, colorHex: null, textureUrl: null, model3dKind: null, model3dUrl: null, widthCm: null, depthCm: null, heightCm: null, styleTags: styles, tags: [], isFeatured: false, specs: null, coveragePerUnit: null, store: maker }) as unknown as CatalogProduct;
  const catalog = [material(31, 650, ['scandinavian', 'industrial']), material(32, 850, ['modern', 'scandinavian']), material(33, 1150, ['vintage', 'modern']), { ...material(34, 10, ['modern']), categorySlug: 'sofas' } as CatalogProduct];
  const plan: FloorPlan = { rooms: [{ id: 'r1', type: 'kitchen', name: 'Kitchen', polygon: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 3 }, { x: 0, z: 3 }], heightM: 2.7, areaM2: 12, perimeterM: 14, openings: [] }], metresPerPixel: null, bounds: { width: 4, depth: 3 }, source: 'manual', wallThicknessM: 0.12, walls: [] };

  it('lists only the maker’s materials, the style’s own first, then the cheapest', () => {
    expect(kitchenMaterialCandidates(catalog, 'modern').map((p) => p.id)).toEqual([32, 33, 31]);
    expect(kitchenMaterialCandidates(catalog, 'industrial').map((p) => p.id)).toEqual([31, 32, 33]);
  });

  it('buys a piece’s material by the façade it measures, and again when it is stretched', () => {
    const run = item();
    expect(kitchenFacadeM2(run)).toBeCloseTo(measureKitchenItem(run).totalM2, 6);
    const [made] = withKitchenMaterials([run], catalog, 'modern');
    expect(made.kitchenMaterial).toMatchObject({ productId: 32, pricePerUnit: 850, qty: kitchenFacadeM2(run) });
    // Nothing to do: the same array comes back.
    const once = [made];
    expect(withKitchenMaterials(once, catalog, 'modern')).toBe(once);
    const stretched = { ...made, size: { ...made.size, width: 4 } };
    const [again] = withKitchenMaterials([stretched], catalog, 'modern');
    expect(again.kitchenMaterial!.qty).toBeCloseTo(kitchenFacadeM2(stretched), 6);
    expect(kitchenMaterialSignature([again])).not.toBe(kitchenMaterialSignature([made]));
    // A kitchen bought off the shelf is not made in anything.
    expect(withKitchenMaterials([item({ custom: false })], catalog, 'modern')[0].kitchenMaterial).toBeUndefined();
    expect(withKitchenMaterial(made, null).kitchenMaterial).toBeUndefined();
  });

  it('counts only what the maker sells by the square metre as a material', () => {
    const perPiece = { ...material(35, 4200, ['modern']), unit: 'piece' } as CatalogProduct;
    expect(isKitchenMaterial(catalog[0])).toBe(true);
    expect(isKitchenMaterial(perPiece)).toBe(false);
    expect(kitchenMaterialCandidates([...catalog, perPiece], 'modern').map((p) => p.id)).not.toContain(35);
    // A snapshot that is not sold by the m² prices nothing: the kitchen is the estimate.
    const odd = { ...item(), kitchenMaterial: { ...withKitchenMaterial(item(), catalog[0]).kitchenMaterial!, unit: 'piece' } };
    const cost = priceScene(plan, { styleId: 'modern', mode: 'design_only', budgetGel: null, items: [odd], finishes: [] });
    expect(cost.lines.some((l) => l.key === 'kitchen_run_custom')).toBe(true);
    expect(cost.lines.some((l) => l.key === 'product-31')).toBe(false);
  });

  it('draws a kitchen as its material’s own model when it has one of the piece’s kind', () => {
    const runModel = { ...material(36, 900, ['modern']), model3dKind: 'kitchen_run', model3dUrl: '/uploads/models/veneer-run.glb' } as CatalogProduct;
    const anyModel = { ...material(37, 950, ['modern']), model3dUrl: '/uploads/models/veneer.glb' } as CatalogProduct;
    const run = item();
    const island = item({ id: 'k2', slot: 'kitchen_island', kind: 'kitchen_island', size: { width: 1.8, depth: 0.9, height: 0.94 } });
    expect(drawnModelUrl(run)).toBe('/models/k.glb');
    // Assigned by the studio, a material only prices the piece; chosen, its model is drawn.
    expect(drawnModelUrl(withKitchenMaterial(run, runModel))).toBe('/models/k.glb');
    expect(drawnModelUrl(withKitchenMaterial(run, runModel, true))).toBe('/uploads/models/veneer-run.glb');
    // A run's model is not stretched over an island: the island keeps its own.
    expect(drawnModelUrl(withKitchenMaterial(island, runModel, true))).toBe('/models/k.glb');
    // A model with no kind is drawn for either.
    expect(drawnModelUrl(withKitchenMaterial(island, anyModel, true))).toBe('/uploads/models/veneer.glb');
    // A material with a run's model is on the shelf as the kitchen made to measure; one with no
    // model, or no kind, is not; and none is ever among a shop's unit's alternatives.
    expect(isFurnitureProduct(runModel)).toBe(true);
    expect(isFurnitureProduct(anyModel)).toBe(false);
    expect(isFurnitureProduct(material(38, 700, []))).toBe(false);
    expect(candidatesFor('kitchen_run', [runModel], 'modern')).toHaveLength(0);
  });

  it('makes a kitchen piece made to measure in a material, or a shop’s unit at its own size and price (asPlacedKitchen, applySwap)', () => {
    const runModel = { ...material(36, 900, ['modern']), model3dKind: 'kitchen_run', model3dUrl: '/uploads/models/veneer-run.glb' } as CatalogProduct;
    const shopUnit = { ...material(40, 4500, ['industrial']), categorySlug: 'kitchen-units', unit: 'piece', model3dKind: 'kitchen_run', model3dUrl: '/models/loft.glb', widthCm: 120, depthCm: 60, heightCm: 200 } as CatalogProduct;
    const made = applySwap([item({ custom: undefined })], 'k1', runModel)[0];
    expect(made.custom).toBe(true);
    expect(made.size.width).toBe(3);
    expect(made.kitchenMaterial?.productId).toBe(36);
    expect(drawnModelUrl(made)).toBe('/uploads/models/veneer-run.glb');
    expect(isCustomKitchenItem(made)).toBe(true);
    const unit = applySwap([made], 'k1', shopUnit)[0];
    expect(unit.custom).toBe(false);
    expect(unit.kitchenMaterial).toBeUndefined();
    expect(unit.size).toEqual({ width: 1.2, depth: 0.6, height: 2 });
    expect(drawnModelUrl(unit)).toBe('/models/loft.glb');
    // Any other piece is left as it is.
    const sofa = item({ id: 's', slot: 'sofa', kind: 'sofa_3seat', custom: undefined });
    expect(asPlacedKitchen(sofa, runModel)).toBe(sofa);
  });

  it('keeps a chosen material as the catalogue has it: a model uploaded since, a unit changed', () => {
    const chosen = withKitchenMaterials([item()], catalog, 'modern');
    expect(chosen[0].kitchenMaterial!.model3dUrl).toBeNull();
    // Admin uploads the MDF kitchen's model: the kitchen already made in MDF is drawn as it.
    const uploaded = catalog.map((p) => (p.id === 32 ? ({ ...p, model3dUrl: '/uploads/models/mdf.glb' } as CatalogProduct) : p));
    const redrawn = withKitchenMaterials(chosen, uploaded, 'modern');
    expect(drawnModelUrl(redrawn[0])).toBe('/models/k.glb');
    expect(drawnModelUrl(withKitchenMaterials([{ ...chosen[0], kitchenMaterialChosen: true }], uploaded, 'modern')[0])).toBe('/uploads/models/mdf.glb');
    // Sold by the piece now: no longer a material, so the style's next one takes its place.
    const perPiece = catalog.map((p) => (p.id === 32 ? ({ ...p, unit: 'piece' } as CatalogProduct) : p));
    expect(withKitchenMaterials(chosen, perPiece, 'modern')[0].kitchenMaterial!.productId).toBe(33);
    // Gone from the catalogue altogether: kept as it was, for the save to decide.
    expect(withKitchenMaterials(chosen, catalog.filter((p) => p.id !== 32), 'modern')).toBe(chosen);
  });

  it('prices a kitchen in a material as the maker’s product, a real line their shop is sent', () => {
    const run = withKitchenMaterial(item(), catalog[1]);
    const scene: DesignScene = { styleId: 'modern', mode: 'design_only', budgetGel: null, items: [run], finishes: [] };
    const cost = priceScene(plan, scene);
    const measure = measureKitchenItem(run);
    expect(measure.totalGel).toBeCloseTo(measure.totalM2 * 850, 2);
    const line = cost.lines.find((l) => l.key === 'product-32')!;
    expect(line).toMatchObject({ section: 'furniture', bucket: 'furniture', unit: 'm2', unitPrice: 850, estimated: false, tick: tickFor.kitchen('k1'), item: 'სამზარეულოს ავეჯი — ინდივიდუალური დამზადება' });
    expect(line.qty).toBeCloseTo(measure.totalM2, 6);
    expect(line.total).toBeCloseTo(measure.totalGel, 2);
    expect(line.product?.store?.id).toBe(maker.id);
    expect(cost.lines.some((l) => l.key === 'kitchen_run_custom')).toBe(false);
    // The model placed is only what is drawn: its own price is in no line.
    expect(cost.lines.some((l) => l.key === 'product-7')).toBe(false);
    expect(cost.furnitureTotal).toBeCloseTo(measure.totalGel, 2);
  });
});

describe('wall cabinets made to measure', () => {
  const material = (id: number, slug: string, kind: string | null, price: number): CatalogProduct =>
    ({ id, nameKa: slug, slug, brand: null, categorySlug: 'kitchen-custom', pricePerUnit: price, unit: 'm2', imageUrl: null, colorHex: null, textureUrl: null, model3dKind: kind, model3dUrl: kind ? `/models/kitchens/${slug}.glb` : null, widthCm: null, depthCm: null, heightCm: null, styleTags: ['modern'], tags: [], isFeatured: false, specs: null, coveragePerUnit: null, store: null }) as unknown as CatalogProduct;
  const runLdsp = material(1, 'kitchen-material-ldsp', 'kitchen_run', 650);
  const wallLdsp = material(2, 'kitchen-wall-material-ldsp', 'kitchen_wall', 520);
  const either = material(3, 'kitchen-material-plain', null, 700);
  const catalog = [runLdsp, wallLdsp, either];

  it('offers each piece the materials made for it, and one with no model to both', () => {
    expect(kitchenMaterialCandidates(catalog, 'modern', 'kitchen_run').map((m) => m.id).sort()).toEqual([1, 3]);
    expect(kitchenMaterialCandidates(catalog, 'modern', 'kitchen_wall').map((m) => m.id).sort()).toEqual([2, 3]);
    expect(kitchenMaterialCandidates(catalog, 'modern').map((m) => m.id).sort()).toEqual([1, 2, 3]);
  });

  it('is placed from its material as wall cabinets drawn in it, and its material kept to its kind', () => {
    const wall = item({ id: 'w1', slot: 'kitchen_wall', kind: 'kitchen_wall', elevationM: 1.5, size: { width: 2.4, depth: 0.35, height: 0.72 }, custom: undefined });
    const made = applySwap([wall], 'w1', wallLdsp)[0];
    expect(made.custom).toBe(true);
    expect(drawnModelUrl(made)).toBe('/models/kitchens/kitchen-wall-material-ldsp.glb');
    const [kept] = withKitchenMaterials([{ ...made, kitchenMaterial: undefined }], catalog, 'modern');
    expect([2, 3]).toContain(kept.kitchenMaterial?.productId);
  });

  it('stretches past the run under it but not into a tall fridge beside it', () => {
    const room = { id: 'r1', type: 'kitchen' as const, name: 'Kitchen', polygon: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 3 }, { x: 0, z: 3 }], heightM: 2.7, areaM2: 15, perimeterM: 16, openings: [] };
    const run = item({ id: 'k1', position: { x: 2.5, z: 0.31 }, size: { width: 4, depth: 0.62, height: 0.92 } });
    const wall = item({ id: 'w1', slot: 'kitchen_wall', kind: 'kitchen_wall', elevationM: 1.5, position: { x: 2, z: 0.175 }, size: { width: 2, depth: 0.35, height: 0.72 } });
    expect(stretchedKitchen(wall, 3.5, room, [run, wall])?.size.width).toBe(3.5);
    const fridge = item({ id: 'f1', slot: 'fridge', kind: 'fridge', custom: undefined, position: { x: 4.6, z: 0.35 }, size: { width: 0.6, depth: 0.65, height: 1.9 } });
    expect(stretchedKitchen(wall, 4.6, room, [run, wall, fridge])).toBeNull();
    expect(stretchedKitchen(wall, 4.2, room, [run, wall, fridge])?.size.width).toBe(4.2);
  });
});
