/* eslint-disable no-console */
/**
 * Makes the database match `public/models/manifest.json`.
 *
 *   pnpm models:seed
 *
 * One product per converted model, and *only* those: every other product the Design Studio
 * could place is deleted. The studio furnishes rooms exclusively with things a partner
 * actually sells, and the manifest is the list of what that is.
 *
 * The renovation calculator's own catalogue — tiles, paint, doors, sanitary ware — is not
 * touched; those products have no `model3dKind` and were never furniture.
 *
 * Products are matched by slug and updated in place — but a name, store, style or category the
 * manifest says something else about goes back to the manifest's, and a product the team deleted
 * comes back. So it refuses any database but one on this machine unless told `--production`
 * (`productionRefusal`): production's catalogue is the team's, kept in admin, and no deployment
 * runs this.
 *
 * Categories are a tree admin keeps (`lib/catalog/tree.ts`): a product goes to the category
 * that takes its 3D kind ("Corner sofas"), else to its archetype's; one admin has filed
 * elsewhere under that archetype's category stays where it was put.
 */

import './lib/loadEnv';

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq, inArray, isNotNull, isNull, like, notInArray, or } from 'drizzle-orm';
import { db, pool } from '../lib/db';
import { categories, products, stores } from '../lib/db/schema';
import { archetypeLabel, getArchetype } from '../lib/design/products/catalog';
import { buildCategoryTree, categoryForKind, subtreeIds, subtreeOfSlugs } from '../lib/catalog/tree';
import { DEFAULT_CATEGORY_TREE } from '../lib/catalog/defaultTree';
import type { ManifestModel } from './convert-models';
import type { FixtureManifestModel } from './fixture-models';
import type { RadiatorManifestModel } from './radiator-models';
import type { EquipmentManifestModel } from './equipment-models';
import type { KitchenManifestModel } from './kitchen-models';
import { TRIM_PRODUCTS } from './lib/trimProducts';
import { BLIND_CATEGORY, BLIND_MODEL_CM, BLIND_PRODUCTS, blindModelUrl, blindPhotoUrl } from './lib/blindProducts';
import { productionRefusal } from './lib/productionGuard';
import { BOILER_CABINET_MATERIALS, BOILER_CABINET_THERMAL_MATERIALS, KITCHEN_MATERIALS, KITCHEN_STORE } from './lib/kitchenMaterials';
import { STORE_I18N } from './lib/translations';

interface Manifest {
  models: ManifestModel[];
}

const SLUG_PREFIX = 'model-';

/**
 * The manifests measure in fractions of a centimetre (a socket plate is 1.6 cm deep); the
 * columns are whole centimetres. MySQL rounded on the way in; Postgres refuses the fraction.
 */
const roundCm = <T extends number | null | undefined>(value: T): T => (typeof value === 'number' ? (Math.round(value) as T) : value);

async function main() {
  const refusal = productionRefusal('models:seed', process.env.DATABASE_URL, process.argv);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
  // Two manifests, one catalogue: the partner drop and the CC0 stock that fills its gaps.
  const manifestPaths = [
    path.join(process.cwd(), 'public', 'models', 'manifest.json'),
    path.join(process.cwd(), 'public', 'models', 'stock', 'manifest.json'),
  ];
  const manifest: Manifest = { models: [] };
  for (const manifestPath of manifestPaths) {
    try {
      const part = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
      manifest.models.push(...part.models);
      console.log(`  ${part.models.length} models in ${path.relative(process.cwd(), manifestPath)}`);
    } catch {
      console.log(`  (no ${path.relative(process.cwd(), manifestPath)})`);
    }
  }
  if (manifest.models.length === 0) {
    console.error('✗ no manifest — run `pnpm models:convert` and/or `pnpm models:stock` first');
    process.exit(1);
  }

  const storeRows = await db.select({ id: stores.id, nameKa: stores.nameKa }).from(stores);
  const categoryColumns = { id: categories.id, slug: categories.slug, parentId: categories.parentId, sortOrder: categories.sortOrder, nameKa: categories.nameKa, model3dKind: categories.model3dKind, isFurniture: categories.isFurniture };
  let tree = buildCategoryTree(await db.select(categoryColumns).from(categories));
  const categoryBySlug = (slug: string) => [...tree.byId.values()].find((c) => c.slug === slug)?.id;

  /**
   * Where a product goes: the category that takes its kind, else `fallbackSlug`'s (the
   * archetype's). One already filed under the fallback's subtree — admin moved it to a
   * subcategory of their own — stays; one sitting in the fallback itself or elsewhere moves.
   */
  const placeFor = (kind: string | null, fallbackSlug: string, currentId: number | null | undefined): number | null => {
    const target = categoryForKind(tree, kind, fallbackSlug);
    if (!target) return null;
    const root = categoryBySlug(fallbackSlug) ?? target.id;
    if (currentId != null && currentId !== root && subtreeIds(tree, root).includes(currentId)) return currentId;
    return target.id;
  };

  /**
   * The category, made when it is missing. This script may run on its own, so it cannot count on
   * `db:seed:design` having been run for the categories the newer products live in.
   */
  const ensureCategory = async (slug: string): Promise<number> => {
    const known = categoryBySlug(slug);
    if (known) return known;
    // Made as the starting tree has it (`lib/catalog/defaultTree.ts`), under its parent — made
    // first when that is missing too.
    const spec = DEFAULT_CATEGORY_TREE.find((c) => c.slug === slug);
    if (!spec) throw new Error(`no default for category "${slug}"`);
    const parentId = spec.parent ? await ensureCategory(spec.parent) : null;
    const inserted = await db.insert(categories).values({
      nameKa: spec.nameKa,
      nameEn: spec.nameEn,
      nameRu: spec.nameRu,
      slug: spec.slug,
      icon: spec.icon,
      parentId,
      calculationType: spec.calculationType,
      isVisible: true,
      isFurniture: spec.isFurniture,
      inCalculator: spec.inCalculator,
      model3dKind: spec.model3dKind,
      sortOrder: spec.sortOrder,
    }).returning({ id: categories.id });
    tree = buildCategoryTree(await db.select(categoryColumns).from(categories));
    console.log(`  + category ${slug}`);
    return inserted[0].id;
  };

  // Stores are matched by the slug used in seed-design.ts, which is derived from the name.
  const storeBySlug = new Map<string, number>();
  for (const row of storeRows) storeBySlug.set(storeSlugFor(row.nameKa), row.id);

  // The kitchen maker sells the materials below; a database seeded before it existed (or a
  // deploy that runs this script alone) gets it here, as `seed-design.ts` writes it.
  if (!storeBySlug.has(KITCHEN_STORE.slug)) {
    const s = KITCHEN_STORE;
    const inserted = await db.insert(stores).values({
      nameKa: s.nameKa,
      nameEn: STORE_I18N[s.nameKa]?.en ?? null,
      nameRu: STORE_I18N[s.nameKa]?.ru ?? null,
      descriptionKa: s.descriptionKa,
      logoUrl: `/uploads/stores/${s.slug}.svg`,
      websiteUrl: s.websiteUrl,
      phone: s.phone,
      address: s.address,
      city: s.city,
      rating: s.rating,
      reviewCount: s.reviewCount,
      deliveryDays: s.deliveryDays,
      deliveryFeeGel: s.deliveryFeeGel,
      commissionRate: s.commissionRate,
      isActive: true,
    }).returning({ id: stores.id });
    storeBySlug.set(s.slug, inserted[0].id);
    console.log(`  + store ${s.nameKa}`);
  }

  const keepSlugs: string[] = [];
  let upserted = 0;

  for (const model of manifest.models) {
    const archetype = getArchetype(model.kind);
    if (!archetype) {
      console.log(`  ! ${model.name}: unknown archetype "${model.kind}" — skipped`);
      continue;
    }
    const slug = `${SLUG_PREFIX}${model.name}`;
    const existing = await db.select({ id: products.id, specs: products.specs, categoryId: products.categoryId }).from(products).where(eq(products.slug, slug)).limit(1);
    const categoryId = placeFor(model.kind, archetype.categorySlug ?? 'decor', existing[0]?.categoryId);
    if (!categoryId) {
      console.log(`  ! ${model.name}: no category "${archetype.categorySlug}" — skipped`);
      continue;
    }
    const storeId = storeBySlug.get(model.storeSlug) ?? null;
    if (!storeId) console.log(`  ! ${model.name}: store "${model.storeSlug}" not found — left without a store`);

    keepSlugs.push(slug);

    const row = {
      categoryId,
      storeId,
      nameKa: model.nameKa,
      nameEn: `${archetypeLabel(model.kind, 'en')} ${model.displayName}`,
      nameRu: `${archetypeLabel(model.kind, 'ru')} ${model.displayName}`,
      descriptionKa: model.displayName,
      slug,
      sku: `PM-${model.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`,
      pricePerUnit: String(model.priceGel),
      unit: 'piece' as const,
      brand: model.brand ?? model.displayName.split(' ')[0],
      imageUrl: model.imageUrl,
      styleTags: model.styles ?? [model.style],
      model3dKind: model.kind,
      model3dUrl: model.url,
      model3dStatus: 'ready' as const,
      colorHex: model.colorHex,
      widthCm: roundCm(model.widthCm),
      depthCm: roundCm(model.depthCm),
      heightCm: roundCm(model.heightCm),
      isActive: true,
      isFeatured: true,
    };

    // The colours read off the model (`pnpm models:colors`) ride in `specs.colors`, beside
    // whatever else the row's specs already hold; `colorHex` above is the first of them.
    const kept = existing[0]?.specs && typeof existing[0].specs === 'object' && !Array.isArray(existing[0].specs) ? (existing[0].specs as Record<string, unknown>) : {};
    const specs = model.colors?.length ? { ...kept, colors: model.colors } : Object.keys(kept).length ? kept : null;
    if (existing.length) {
      await db.update(products).set({ ...row, specs }).where(eq(products.id, existing[0].id));
    } else {
      await db.insert(products).values({ ...row, specs });
    }
    upserted++;
    console.log(
      `  ✓ ${slug.padEnd(38)} ${(model.styles ?? [model.style]).join(',').padEnd(40)} ${model.kind.padEnd(14)} ` +
        `${model.widthCm}×${model.depthCm}×${model.heightCm}  ${model.priceGel} ₾`
    );
  }

  // The electrical layer's fittings — the sockets, the switches, the lamps — and the doors
  // and windows are products too, in their own categories, with the fixture's own model.
  try {
    const fixtures = JSON.parse(await readFile(path.join(process.cwd(), 'public', 'models', 'fixtures', 'manifest.json'), 'utf8')) as { models: FixtureManifestModel[] };
    for (const model of fixtures.models) {
      if (!model.product) continue;
      const slug = `${SLUG_PREFIX}fixture-${model.slug}`;
      const existing = await db.select({ id: products.id, categoryId: products.categoryId }).from(products).where(eq(products.slug, slug)).limit(1);
      const categoryId = placeFor(model.product.kind, model.product.categorySlug, existing[0]?.categoryId);
      if (!categoryId) {
        console.log(`  ! fixture ${model.slug}: no category "${model.product.categorySlug}" — skipped`);
        continue;
      }
      const storeId = storeBySlug.get(model.product.storeSlug) ?? null;
      keepSlugs.push(slug);
      const row = {
        categoryId,
        storeId,
        nameKa: model.product.nameKa,
        nameEn: model.product.nameEn,
        nameRu: model.product.nameRu,
        descriptionKa: `${model.title} · ${model.author} · ${model.license}`,
        slug,
        sku: `FX-${model.slug.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`,
        pricePerUnit: String(model.product.priceGel),
        unit: model.product.unit ?? ('piece' as const),
        brand: model.author,
        imageUrl: model.imageUrl,
        styleTags: model.product.styles ?? ['modern', 'scandinavian', 'industrial', 'vintage'],
        model3dKind: model.product.kind,
        model3dUrl: model.url,
        model3dStatus: 'ready' as const,
        colorHex: null,
        widthCm: roundCm(model.widthCm),
        depthCm: roundCm(model.depthCm),
        heightCm: roundCm(model.heightCm),
        isActive: true,
        isFeatured: false,
      };
      if (existing.length) await db.update(products).set(row).where(eq(products.id, existing[0].id));
      else await db.insert(products).values(row);
      upserted++;
      console.log(`  ✓ ${slug.padEnd(38)} ${model.product.kind.padEnd(14)} ${model.widthCm}×${model.depthCm}×${model.heightCm}  ${model.product.priceGel} ₾`);
    }
  } catch {
    console.log('  (no public/models/fixtures/manifest.json — run `pnpm models:fixtures` for the fittings, doors and windows)');
  }

  // Central-heating radiators. Each model is one *section* and is sold by the section, so
  // the price is per section and the stored size is the section's — the studio repeats it
  // as many times as the room's heat calls for (see `lib/design/technical/radiators.ts`).
  try {
    const radiators = JSON.parse(await readFile(path.join(process.cwd(), 'public', 'models', 'radiators', 'manifest.json'), 'utf8')) as { models: RadiatorManifestModel[] };
    await ensureCategory('radiators');
    for (const model of radiators.models) {
      if (!model.product) continue;
      const storeId = storeBySlug.get(model.product.storeSlug) ?? null;
      const slug = `${SLUG_PREFIX}radiator-${model.slug}`;
      const existing = await db.select({ id: products.id, categoryId: products.categoryId }).from(products).where(eq(products.slug, slug)).limit(1);
      const categoryId = placeFor(model.product.kind, 'radiators', existing[0]?.categoryId)!;
      keepSlugs.push(slug);
      const row = {
        categoryId,
        storeId,
        nameKa: model.product.nameKa,
        nameEn: model.product.nameEn,
        nameRu: model.product.nameRu,
        descriptionKa: `${model.title} · ${model.wattsPerSection} ვტ / სექცია`,
        slug,
        sku: `RD-${model.slug.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`,
        pricePerUnit: String(model.product.priceGel),
        unit: 'piece' as const,
        brand: model.author,
        imageUrl: model.imageUrl,
        styleTags: model.product.styles,
        specs: { wattsPerSection: model.wattsPerSection, sectionWidthCm: model.sectionWidthCm },
        model3dKind: model.product.kind,
        model3dUrl: model.url,
        model3dStatus: 'ready' as const,
        colorHex: null,
        widthCm: roundCm(model.sectionWidthCm),
        depthCm: roundCm(model.depthCm),
        heightCm: roundCm(model.heightCm),
        isActive: true,
        isFeatured: false,
      };
      if (existing.length) await db.update(products).set(row).where(eq(products.id, existing[0].id));
      else await db.insert(products).values(row);
      upserted++;
      console.log(`  ✓ ${slug.padEnd(38)} radiator       ${model.sectionWidthCm}×${model.depthCm}×${model.heightCm}  ${model.product.priceGel} ₾/სექცია`);
    }
  } catch {
    console.log('  (no public/models/radiators/manifest.json — run `pnpm models:radiators` for the radiators)');
  }

  // The technical points' equipment — electrical panels, boilers and water heaters, air
  // conditioners, cooker hoods, extractor fans, floor drains — and the TV and data sockets: one
  // product per downloaded model (`pnpm models:equipment`), one piece per point on the plan
  // (`lib/design/technical/equipment.ts`). The credit a CC BY / CC BY-SA licence asks for is the
  // description; `rank` and an air conditioner's `coverM2` ride in `specs`.
  try {
    const equipment = JSON.parse(await readFile(path.join(process.cwd(), 'public', 'models', 'equipment', 'manifest.json'), 'utf8')) as { models: EquipmentManifestModel[] };
    for (const model of equipment.models) {
      const product = model.product;
      if (!product) continue;
      await ensureCategory(product.categorySlug);
      const slug = `${SLUG_PREFIX}equipment-${model.slug}`;
      const existing = await db.select({ id: products.id, categoryId: products.categoryId }).from(products).where(eq(products.slug, slug)).limit(1);
      const categoryId = placeFor(product.kind, product.categorySlug, existing[0]?.categoryId)!;
      const storeId = storeBySlug.get(product.storeSlug) ?? null;
      if (!storeId) console.log(`  ! equipment ${model.slug}: store "${product.storeSlug}" not found — left without a store`);
      keepSlugs.push(slug);
      const specs = { ...(product.rank != null ? { rank: product.rank } : {}), ...(product.coverM2 != null ? { coverM2: product.coverM2 } : {}) };
      // Whole centimetres (the columns are integers), never 0: a drain's grate is 3 mm.
      const cm = (value: number) => Math.max(1, Math.round(value));
      const row = {
        categoryId,
        storeId,
        nameKa: product.nameKa,
        nameEn: product.nameEn,
        nameRu: product.nameRu,
        descriptionKa: model.credit.text,
        slug,
        sku: `EQ-${model.slug.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`,
        pricePerUnit: String(product.priceGel),
        unit: 'piece' as const,
        brand: null,
        imageUrl: model.imageUrl,
        styleTags: product.styles,
        specs: Object.keys(specs).length ? specs : null,
        model3dKind: product.kind,
        model3dUrl: model.url,
        model3dStatus: 'ready' as const,
        colorHex: null,
        widthCm: cm(model.widthCm),
        depthCm: cm(model.depthCm),
        heightCm: cm(model.heightCm),
        isActive: true,
        isFeatured: false,
      };
      if (existing.length) await db.update(products).set(row).where(eq(products.id, existing[0].id));
      else await db.insert(products).values(row);
      upserted++;
      console.log(`  ✓ ${slug.padEnd(38)} ${product.kind.padEnd(14)} ${model.widthCm}×${model.depthCm}×${model.heightCm}  ${product.priceGel} ₾`);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    console.log('  (no public/models/equipment/manifest.json — run `pnpm models:equipment` for the panels, boilers, air conditioners, hoods, fans, drains and TV/data sockets)');
  }

  // The roller blinds (`pnpm models:blinds`): one product per blind, sized to its window in the
  // studio and sold by the piece. Migration 0013 inserts the same rows on a deploy.
  await ensureCategory(BLIND_CATEGORY);
  for (const blind of BLIND_PRODUCTS) {
    const existing = await db.select({ id: products.id, categoryId: products.categoryId }).from(products).where(eq(products.slug, blind.slug)).limit(1);
    const categoryId = placeFor('blind', BLIND_CATEGORY, existing[0]?.categoryId)!;
    keepSlugs.push(blind.slug);
    const row = {
      categoryId,
      storeId: storeBySlug.get(blind.storeSlug) ?? null,
      nameKa: blind.nameKa,
      nameEn: blind.nameEn,
      nameRu: blind.nameRu,
      descriptionKa: blind.descriptionKa,
      slug: blind.slug,
      sku: `BL-${blind.slug.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`,
      pricePerUnit: String(blind.priceGel),
      unit: 'piece' as const,
      brand: null,
      imageUrl: blindPhotoUrl(blind.slug),
      styleTags: blind.styles,
      specs: null,
      model3dKind: 'blind',
      model3dUrl: blindModelUrl(blind.slug),
      model3dStatus: 'ready' as const,
      colorHex: blind.fabric,
      widthCm: BLIND_MODEL_CM.width,
      depthCm: BLIND_MODEL_CM.depth,
      heightCm: BLIND_MODEL_CM.height,
      isActive: true,
      isFeatured: false,
    };
    if (existing.length) await db.update(products).set(row).where(eq(products.id, existing[0].id));
    else await db.insert(products).values(row);
    upserted++;
  }
  console.log(`  ✓ ${BLIND_PRODUCTS.length} roller blinds`);

  // Skirting boards and cornices. These carry no model file at all: the studio sweeps the
  // profile their `specs` name along every wall of the room (`lib/design/finishes/trims.ts`), so what
  // is drawn is what is bought, by the running metre.
  for (const kind of ['skirting', 'cornice'] as const) {
    await ensureCategory(kind);
    for (const trim of TRIM_PRODUCTS.filter((p) => p.kind === kind)) {
      const slug = `trim-${trim.slug}`;
      const existing = await db.select({ id: products.id, categoryId: products.categoryId }).from(products).where(eq(products.slug, slug)).limit(1);
      const categoryId = placeFor(null, kind, existing[0]?.categoryId)!;
      const row = {
        categoryId,
        storeId: storeBySlug.get(trim.storeSlug) ?? null,
        nameKa: trim.nameKa,
        nameEn: trim.nameEn,
        nameRu: trim.nameRu,
        descriptionKa: trim.descriptionKa,
        slug,
        sku: `TR-${trim.slug.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`,
        pricePerUnit: String(trim.priceGelPerM),
        unit: 'linear_m' as const,
        brand: trim.brand,
        imageUrl: null,
        styleTags: trim.styles,
        specs: { profile: trim.profile, heightCm: trim.heightCm, depthCm: trim.depthCm },
        colorHex: trim.colorHex,
        widthCm: null,
        depthCm: roundCm(trim.depthCm),
        heightCm: roundCm(trim.heightCm),
        isActive: true,
        isFeatured: false,
      };
      if (existing.length) await db.update(products).set(row).where(eq(products.id, existing[0].id));
      else await db.insert(products).values(row);
      upserted++;
    }
  }
  console.log(`  ✓ ${TRIM_PRODUCTS.length} skirting boards and cornices`);

  // The materials a made-to-measure kitchen is made in, the kitchen maker's, each per m² of
  // façade — and, where `pnpm models:kitchens` has one, the kitchen run drawn in it: chosen for a
  // run, the material's model takes the place of the kitchen model placed in the room
  // (`drawnModelUrl`). A model admin uploaded for one (not under /models/) is theirs and stays;
  // without a manifest model the row's is left as it is.
  await ensureCategory('kitchen-custom');
  let kitchenModels: KitchenManifestModel[] = [];
  try {
    kitchenModels = (JSON.parse(await readFile(path.join(process.cwd(), 'public', 'models', 'kitchens', 'manifest.json'), 'utf8')) as { models: KitchenManifestModel[] }).models;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    console.log('  (no public/models/kitchens/manifest.json — the kitchen materials keep whatever model admin gave them)');
  }
  for (const material of KITCHEN_MATERIALS) {
    const existing = await db.select({ id: products.id, categoryId: products.categoryId, model3dUrl: products.model3dUrl }).from(products).where(eq(products.slug, material.slug)).limit(1);
    // A 3D kind admin gives one (for the model it is drawn as) must not make it the sweep's below.
    keepSlugs.push(material.slug);
    const uploaded = !!existing[0]?.model3dUrl && !existing[0].model3dUrl.startsWith('/models/');
    const model = uploaded ? undefined : kitchenModels.find((m) => m.material === material.slug);
    const drawn = model
      ? { model3dKind: model.kind, model3dUrl: model.url, model3dStatus: 'ready' as const, widthCm: Math.round(model.widthCm), depthCm: Math.round(model.depthCm), heightCm: Math.round(model.heightCm) }
      : {};
    const row = {
      ...drawn,
      categoryId: placeFor(null, 'kitchen-custom', existing[0]?.categoryId)!,
      storeId: storeBySlug.get(KITCHEN_STORE.slug) ?? null,
      nameKa: material.nameKa,
      nameEn: material.nameEn,
      nameRu: material.nameRu,
      descriptionKa: material.descriptionKa,
      slug: material.slug,
      sku: `KM-${material.slug.replace(/^kitchen-material-/, '').toUpperCase()}`,
      pricePerUnit: String(material.priceGelPerM2),
      unit: 'm2' as const,
      brand: null,
      imageUrl: material.imageUrl,
      styleTags: material.styles,
      colorHex: material.colorHex,
      isActive: true,
      isFeatured: false,
    };
    // The price per m² is admin's once the material exists — the rate a made-to-measure kitchen is
    // bought at, set in the product form; every run of this script used to put it back.
    if (existing.length) {
      const { pricePerUnit: _admins, ...kept } = row;
      await db.update(products).set(kept).where(eq(products.id, existing[0].id));
    } else await db.insert(products).values(row);
    upserted++;
    console.log(`  ✓ ${material.slug.padEnd(38)} kitchen        ${existing.length ? 'price as admin has it' : `${material.priceGelPerM2} ₾/მ² ფასადი`}${model ? `  · ${model.url}` : ''}`);
  }

  // The same joiner's boiler cabinets (`lib/design/boilerCabinet`): per m² of façade, no model.
  await ensureCategory('boiler-cabinet');
  for (const material of [...BOILER_CABINET_MATERIALS, ...BOILER_CABINET_THERMAL_MATERIALS]) {
    const existing = await db.select({ id: products.id }).from(products).where(eq(products.slug, material.slug)).limit(1);
    keepSlugs.push(material.slug);
    const row = {
      categoryId: categoryBySlug('boiler-cabinet')!,
      storeId: storeBySlug.get(KITCHEN_STORE.slug) ?? null,
      nameKa: material.nameKa,
      nameEn: material.nameEn,
      nameRu: material.nameRu,
      descriptionKa: material.descriptionKa,
      slug: material.slug,
      sku: `BC-${material.slug.replace(/^boiler-cabinet-/, '').toUpperCase()}`,
      pricePerUnit: String(material.priceGelPerM2),
      unit: 'm2' as const,
      brand: null,
      imageUrl: material.imageUrl,
      styleTags: material.styles,
      colorHex: material.colorHex,
      isActive: true,
      isFeatured: false,
    };
    // The price is admin's once the material exists.
    if (existing.length) {
      const { pricePerUnit: _admins, ...kept } = row;
      await db.update(products).set(kept).where(eq(products.id, existing[0].id));
    } else await db.insert(products).values(row);
    upserted++;
    console.log(`  ✓ ${material.slug.padEnd(38)} boiler cabinet ${existing.length ? 'price as admin has it' : `${material.priceGelPerM2} ₾/მ² ფასადი`}`);
  }

  // Everything else the studio could have placed goes. The studio must never draw a product
  // that has no partner model behind it.
  // Only the manifest's own products are the seed's to remove. A model admin uploaded through
  // the product form lives under /uploads/models (or on the object store) and stays.
  // …and a person's own uploads are nobody's to remove or switch off.
  const manifestManaged = and(isNull(products.ownerUserId), or(isNull(products.model3dUrl), like(products.model3dUrl, '/models/%')));
  const stale = await db
    .select({ id: products.id, slug: products.slug })
    .from(products)
    .where(
      keepSlugs.length
        ? and(isNotNull(products.model3dKind), notInArray(products.slug, keepSlugs), manifestManaged)
        : and(isNotNull(products.model3dKind), manifestManaged)
    );

  if (stale.length) {
    await db.delete(products).where(inArray(products.id, stale.map((s) => s.id)));
  }

  // The calculator's own lists show only what the studio can draw: a sofa, a toilet or a
  // pendant without a model, or a tile without a texture, is switched off rather than
  // deleted, so admin can bring it back the day a model arrives. Doors, windows and sockets
  // have no 3D counterpart at all and are left alone.
  // Each with everything filed under it.
  const modelCategoryIds = [...new Set([...[...tree.byId.values()].filter((c) => c.isFurniture).map((c) => c.id), ...subtreeOfSlugs(tree, ['sanitary', 'lighting'])])];
  const surfaceCategoryIds = [...subtreeOfSlugs(tree, ['laminate', 'floor-tiles', 'wall-tiles', 'paint'])];
  let hidden = 0;
  if (modelCategoryIds.length) {
    const rows = await db
      .select({ id: products.id })
      .from(products)
      .where(and(inArray(products.categoryId, modelCategoryIds), isNull(products.model3dUrl), isNull(products.ownerUserId), eq(products.isActive, true)));
    if (rows.length) await db.update(products).set({ isActive: false }).where(inArray(products.id, rows.map((r) => r.id)));
    hidden += rows.length;
  }
  if (surfaceCategoryIds.length) {
    const rows = await db
      .select({ id: products.id })
      .from(products)
      .where(and(inArray(products.categoryId, surfaceCategoryIds), isNull(products.textureUrl), isNull(products.ownerUserId), eq(products.isActive, true)));
    if (rows.length) await db.update(products).set({ isActive: false }).where(inArray(products.id, rows.map((r) => r.id)));
    hidden += rows.length;
  }

  console.log(`\n${upserted} placeable products in the catalogue · ${stale.length} other product(s) removed · ${hidden} product(s) without a model or texture hidden`);
  await pool.end();
}

/** The same derivation seed-design.ts uses, so the two agree on which store is which. */
function storeSlugFor(nameKa: string): string {
  const known: Record<string, string> = {
    'ქართული ავეჯი': 'kartuli-aveji',
    'Nordic Home Tbilisi': 'nordic-home',
    'LOFT 42': 'loft-42',
    'Domus Interior': 'domus-interior',
    'ანტიკვარი — ვინტაჟის სალონი': 'antikvari',
    'ლუმინა განათება': 'lumina',
    'ტექსტილ+ ხალიჩები': 'textil-plus',
    'სან-პლუს სანტექნიკა': 'san-plus',
    [KITCHEN_STORE.nameKa]: KITCHEN_STORE.slug,
  };
  return known[nameKa] ?? nameKa.toLowerCase().replace(/\s+/g, '-');
}

main().catch(async (error) => {
  console.error('✗ seed failed:', error);
  await pool.end();
  process.exit(1);
});
