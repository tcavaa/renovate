import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { desc, asc } from '@/lib/db/order';
import { db } from '@/lib/db';
import { products, stores } from '@/lib/db/schema';
import { productSchema } from '@/lib/validations/product.schema';
import { readJson } from '@/lib/api/body';
import { fail, handle, ok, requireCatalogEditor } from '@/lib/api/route';
import { invalidateDesignCatalog } from '@/lib/api/designCatalog';
import { publicProductCondition } from '@/lib/api/productAccess';
import { loadCategoryTree, subtreeOfSlug } from '@/lib/catalog/queries';
import { freeSlug, likePrefix } from '@/lib/slug';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = handle('GET /api/products', 'Failed to load products', async (req) => {
  const { searchParams } = new URL(req.url);
  const categorySlug = searchParams.get('category');
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const requested = Math.max(1, Number(searchParams.get('limit') ?? 12) || 12);
  // A list of ids is its own limit; a browse is capped.
  const limit = searchParams.get('ids') ? 300 : Math.min(60, requested);
  const featured = searchParams.get('featured') === 'true';
  // `ids=3,21,345`: exactly these products — what a summary asks to learn who sells its picks.
  const ids = (searchParams.get('ids') ?? '')
    .split(',')
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v > 0)
    .slice(0, 300);

  const conditions = [publicProductCondition()!];
  if (featured) conditions.push(eq(products.isFeatured, true));
  if (ids.length > 0) conditions.push(inArray(products.id, ids));

  if (categorySlug) {
    // A category stands for its whole subtree: the calculator's "Sanitary" lists the toilets too.
    const ids = subtreeOfSlug(await loadCategoryTree(), categorySlug);
    if (ids.length === 0) return ok({ items: [], total: 0, page, limit, totalPages: 0 });
    conditions.push(inArray(products.categoryId, ids));
  }

  const where = and(...conditions);
  const [rows, totalRow] = await Promise.all([
    db
      .select({ product: products })
      .from(products)
      .leftJoin(stores, eq(products.storeId, stores.id))
      .where(where)
      .orderBy(desc(products.isFeatured), asc(products.sortOrder), desc(products.id))
      .limit(limit)
      .offset((page - 1) * limit),
    db.select({ count: sql<number>`count(*)` }).from(products).leftJoin(stores, eq(products.storeId, stores.id)).where(where),
  ]);

  const total = Number(totalRow[0]?.count ?? 0);
  return ok({ items: rows.map((r) => r.product), total, page, limit, totalPages: Math.ceil(total / limit) });
});

export const POST = handle('POST /api/products', 'Failed to create product', async (req) => {
  const editor = await requireCatalogEditor();
  if (editor.response) return editor.response;

  const parsed = productSchema.safeParse(await readJson(req));
  if (!parsed.success) return fail(parsed.error.message, 400);

  // A store writes into its own shelf and cannot promote itself to "featured".
  const own = editor.session.user.role === 'store' ? { storeId: editor.session.user.storeId, isFeatured: false, sortOrder: 0 } : {};
  // A slug another product has gets the first free number after it ("stoli" → "stoli-2"): the
  // form fills it in from the name, two products may share a name, and a store cannot see the
  // other stores' slugs. The edit page shows the slug it got.
  const taken = await db.select({ slug: products.slug }).from(products).where(like(products.slug, likePrefix(parsed.data.slug)));
  const slug = freeSlug(parsed.data.slug, taken.map((row) => row.slug));

  const inserted = await db.insert(products).values({
    ...parsed.data,
    ...own,
    slug,
    pricePerUnit: String(parsed.data.pricePerUnit),
    coveragePerUnit: parsed.data.coveragePerUnit != null ? String(parsed.data.coveragePerUnit) : null,
    imageUrl: parsed.data.imageUrl || null,
    model3dUrl: parsed.data.model3dUrl || null,
    // The studio only places a model whose status is `ready`; a URL saved here is one.
    model3dStatus: parsed.data.model3dUrl ? 'ready' : 'none',
  }).returning({ id: products.id });
  // The studio's cached catalogue must not outlive this write.
  invalidateDesignCatalog();
  return ok({ id: inserted[0].id, slug });
});
