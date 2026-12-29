import { and, eq, ne } from 'drizzle-orm';
import { auth } from '@/auth';
import { db } from '@/lib/db';
import { products, stores } from '@/lib/db/schema';
import { productSchema } from '@/lib/validations/product.schema';
import { patchOf } from '@/lib/validations/patch';
import { readJson } from '@/lib/api/body';
import { API_ERRORS, fail, handle, ok, parseId, requireCatalogEditor } from '@/lib/api/route';
import { invalidateDesignCatalog } from '@/lib/api/designCatalog';
import { canDeleteProduct, canEditProduct, canReadProduct, isPublicProduct, productViewer, visibilityOf } from '@/lib/api/productAccess';
import { droppedUrls, droppedVariantUrls, productFileUrls, removeUnusedUploads } from '@/lib/storage/cleanup';
import type { UserRole } from '@/lib/auth/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * One product. A public one (`lib/api/productAccess`) to anybody; an inactive one, one of a
 * store not approved yet, or a person's own furniture only to whoever may see it — staff, the
 * product's store, the owner — and a 404 to everyone else, as if it did not exist.
 */
export const GET = handle('GET /api/products/[id]', 'Failed to load product', async (_req, { params }) => {
  const { id, response } = parseId(params.id);
  if (response) return response;

  const rows = await db
    .select({ product: products, storeActive: stores.isActive })
    .from(products)
    .leftJoin(stores, eq(products.storeId, stores.id))
    .where(eq(products.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return fail(API_ERRORS.NOT_FOUND, 404);
  const visibility = visibilityOf(row.product, row.storeActive);
  // Only a product the public may not see needs to know who is asking.
  if (!isPublicProduct(visibility)) {
    const session = await auth();
    if (!canReadProduct(visibility, productViewer(session?.user))) return fail(API_ERRORS.NOT_FOUND, 404);
  }
  return ok(row.product);
});

/**
 * The product, when the caller may change it (`canEditProduct`): staff whose job covers the
 * products — admin and catalogue agents — any product, a store only its own.
 */
async function editable(id: number, user: { role: UserRole; storeId: number | null }) {
  const rows = await db
    .select({ id: products.id, storeId: products.storeId, imageUrl: products.imageUrl, model3dUrl: products.model3dUrl, textureUrl: products.textureUrl, specs: products.specs })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);
  const product = rows[0];
  if (!product) return { product: null, response: fail(API_ERRORS.NOT_FOUND, 404) };
  if (!canEditProduct(product, user)) return { product: null, response: fail(API_ERRORS.FORBIDDEN, 403) };
  return { product, response: null };
}

export const PUT = handle('PUT /api/products/[id]', 'Failed to update product', async (req, { params }) => {
  const editor = await requireCatalogEditor();
  if (editor.response) return editor.response;
  const { id, response } = parseId(params.id);
  if (response) return response;
  const owned = await editable(id, editor.session.user);
  if (owned.response) return owned.response;

  const parsed = patchOf(productSchema).safeParse(await readJson(req));
  if (!parsed.success) return fail(parsed.error.message, 400);

  const data = parsed.data;
  // A slug is the product's address: one another product has is refused, not renumbered.
  if (data.slug) {
    const clash = await db.select({ id: products.id }).from(products).where(and(eq(products.slug, data.slug), ne(products.id, id))).limit(1);
    if (clash.length > 0) return fail(API_ERRORS.SLUG_EXISTS, 409);
  }
  // A store cannot move a product to another store or feature it.
  const own = editor.session.user.role === 'store' ? { storeId: undefined, isFeatured: undefined, sortOrder: undefined } : {};
  await db
    .update(products)
    .set({
      ...data,
      ...own,
      pricePerUnit: data.pricePerUnit != null ? String(data.pricePerUnit) : undefined,
      coveragePerUnit: data.coveragePerUnit != null ? String(data.coveragePerUnit) : undefined,
      // A model URL arriving (or being cleared) moves the status with it; a payload that does
      // not mention the URL leaves the status alone.
      model3dUrl: data.model3dUrl !== undefined ? data.model3dUrl || null : undefined,
      model3dStatus: data.model3dUrl !== undefined ? (data.model3dUrl ? 'ready' : 'none') : undefined,
    })
    .where(eq(products.id, id));
  // A photo or a model replaced (or cleared) in the form is a file nothing shows any more.
  const before = { imageUrl: owned.product.imageUrl, model3dUrl: owned.product.model3dUrl, textureUrl: owned.product.textureUrl };
  await removeUnusedUploads([
    ...droppedUrls(before, { imageUrl: data.imageUrl, model3dUrl: data.model3dUrl, textureUrl: data.textureUrl }),
    // …and a material variant's photo or texture, dropped or replaced.
    ...(data.specs !== undefined ? droppedVariantUrls(owned.product.specs, data.specs) : []),
  ]);
  // The studio's cached catalogue must not outlive this write.
  invalidateDesignCatalog();
  return ok({ id });
});

/** Deleting is admin's (any product) and a store's (its own) — never the catalogue agent's (`canDeleteProduct`). */
export const DELETE = handle('DELETE /api/products/[id]', 'Failed to delete product', async (_req, { params }) => {
  const editor = await requireCatalogEditor();
  if (editor.response) return editor.response;
  const { id, response } = parseId(params.id);
  if (response) return response;
  const owned = await editable(id, editor.session.user);
  if (owned.response) return owned.response;
  if (!canDeleteProduct(owned.product, editor.session.user)) return fail(API_ERRORS.FORBIDDEN, 403);

  await db.delete(products).where(eq(products.id, id));
  // Its photo, its 3D model, its texture and its variants' files go with it — unless something else still uses them.
  await removeUnusedUploads(productFileUrls(owned.product));
  // The studio's cached catalogue must not outlive this write.
  invalidateDesignCatalog();
  return ok({ id });
});
