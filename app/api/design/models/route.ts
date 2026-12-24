import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/lib/db';
import { products } from '@/lib/db/schema';
import { categoryForKind } from '@/lib/catalog/tree';
import { loadCategoryTree } from '@/lib/catalog/queries';
import { API_ERRORS, fail, handle, ok, requireSession } from '@/lib/api/route';
import { loadOwnProducts } from '@/lib/api/designCatalog';
import { ARCHETYPES, type Archetype } from '@/lib/design/products/catalog';
import { isFixtureProductKind } from '@/lib/design/technical/electrical';
import { isOpeningProductKind } from '@/lib/design/plan/openings';
import { isRadiatorProductKind } from '@/lib/design/technical/radiators';
import { safeKey, storage } from '@/lib/storage';
import { claimUpload } from '@/lib/uploads/claim';
import { OWN_PHOTO_MAX_BYTES } from '@/lib/uploads/kinds';
import { IMAGE_EXTENSION, MODEL_EXTENSION, sniffImage, sniffModel, type ImageMime } from '@/lib/uploads/sniff';
import { optimizeUploadedImage } from '@/lib/uploads/imageOptimize';
import { inspectGlb, unsupportedExtension } from '@/lib/uploads/glb';
import { optimizeUploadedModel } from '@/lib/uploads/glbOptimizeServer';
import { slugify } from '@/lib/utils';
import { log } from '@/lib/log';
import { readPlatformSettings } from '@/lib/finance/settings';
import { claimPaidCredit, releasePaidCredit, spendOwnItemCredit } from '@/lib/payments/service';
import { requirePlanFeature } from '@/lib/plans/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const maxDuration = 300;

const fieldsSchema = z.object({
  /** The direct upload (`POST /api/uploads`, kind `own_model`): the piece's GLB, or a photo of it. */
  upload: z.string().uuid(),
  /** For a GLB, the picture its dialog rendered of it (kind `own_photo`). */
  photo: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  kind: z.string().min(1).max(64),
  widthCm: z.coerce.number().int().min(1).max(2000).optional(),
  depthCm: z.coerce.number().int().min(1).max(2000).optional(),
  heightCm: z.coerce.number().int().min(1).max(2000).optional(),
});

/** A photo of the piece, stored as WebP like every uploaded image (`lib/uploads/imageOptimize.ts`). */
async function storePhoto(stamp: string, bytes: Buffer, mime: ImageMime): Promise<string> {
  const { body, converted } = await optimizeUploadedImage(bytes, mime);
  const stored: ImageMime = converted ? 'image/webp' : mime;
  return (await storage.put(safeKey('products', `${stamp}.${IMAGE_EXTENSION[stored]}`), body, stored)).url;
}

/** A furniture archetype a person may upload a piece as — not a fitting, a door or a radiator. */
function furnitureArchetype(kind: string): Archetype | null {
  const archetype = (ARCHETYPES as Record<string, Archetype | undefined>)[kind];
  if (!archetype || isFixtureProductKind(kind) || isOpeningProductKind(kind) || isRadiatorProductKind(kind)) return null;
  return archetype;
}

/** A person's own uploads, newest first. */
export const GET = handle('GET /api/design/models', 'Failed to load models', async () => {
  const { session, response } = await requireSession();
  if (response) return response;
  return ok(await loadOwnProducts(Number(session.user.id)));
});

/**
 * A piece of the person's own furniture for their flats — one they have and mean to keep,
 * or one they simply want in the picture. A GLB goes in as a product that is placeable at
 * once, priced at nothing in the budget and sold by nobody; a photo goes in as a product
 * waiting for its model (`model3dStatus: 'pending'`), listed under "my items" until something
 * makes one. Either is the person's alone: `ownerUserId` keeps it out of every public list.
 *
 * Own items are Professional's (docs/subscriptions.md — `PLAN_REQUIRED` otherwise), and each one,
 * a GLB or a photo, costs `platform_settings.ownItemPrice` (docs/payments.md): it spends one paid
 * credit — a Flitt payment approved and not used yet — claimed before anything is stored and
 * given back if the upload fails after all, so a payment is never lost. No credit: 402
 * `PAYMENT_REQUIRED`.
 */
export const POST = handle('POST /api/design/models', 'Upload failed', async (req) => {
  const { session, response } = await requirePlanFeature('ownItems');
  if (response) return response;
  const userId = Number(session.user.id);

  const parsed = fieldsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.message, 400);
  const archetype = furnitureArchetype(parsed.data.kind);
  // An archetype with no category of its own has no shelf to stand on.
  if (!archetype?.categorySlug) return fail(API_ERRORS.OWN_MODEL_KIND, 400);

  const { bytes } = await claimUpload(parsed.data.upload, ['own_model'], userId);
  const modelMime = sniffModel(bytes);
  const imageMime = modelMime ? null : sniffImage(bytes);
  if (!modelMime && !imageMime) return fail(API_ERRORS.MODEL_INVALID, 400);

  /** The paid credit this upload spends, when an own item costs money; given back unless spent. */
  let credit: number | null = null;
  let spent = false;
  if (modelMime) {
    const info = inspectGlb(bytes);
    if (!info || info.meshes === 0) return fail(API_ERRORS.MODEL_INVALID, 400);
    const blocked = unsupportedExtension(info);
    if (blocked) return fail(API_ERRORS.MODEL_UNSUPPORTED_COMPRESSION, 400);
  } else if (bytes.length > OWN_PHOTO_MAX_BYTES) {
    return fail(API_ERRORS.IMAGE_TOO_LARGE, 400);
  }
  if ((await readPlatformSettings()).ownItemPrice > 0) {
    credit = await claimPaidCredit(userId, 'own_item');
    if (credit === null) return fail(API_ERRORS.PAYMENT_REQUIRED, 402);
  }

  try {
    const stamp = `own-${userId}-${Date.now()}-${randomBytes(4).toString('hex')}`;
    let modelUrl: string | null = null;
    let imageUrl: string | null = null;
    let status: 'ready' | 'pending';
    /** For the log: whether the route optimized the model, or why it kept it as it came. */
    let optimized: string | undefined;

    if (modelMime) {
      // Stored optimized, like a partner's (`glbOptimizeServer`); the dialog's browser has
      // usually done it already.
      const { body, result } = await optimizeUploadedModel(bytes);
      optimized = result.status === 'optimized' ? 'server' : result.reason;
      modelUrl = (await storage.put(safeKey('models', `${stamp}.${MODEL_EXTENSION}`), body, modelMime)).url;
      status = 'ready';
      // The dialog renders a photo of the model on its turntable, so the tile has a picture.
      if (parsed.data.photo) {
        const photo = await claimUpload(parsed.data.photo, ['own_photo'], userId).catch((e: unknown) => {
          log.warn('own model photo not used', { userId, err: e });
          return null;
        });
        const photoMime = photo ? sniffImage(photo.bytes) : null;
        if (photo && photoMime) imageUrl = await storePhoto(stamp, photo.bytes, photoMime);
      }
    } else {
      imageUrl = await storePhoto(stamp, bytes, imageMime!);
      status = 'pending';
    }

    // Filed where products of its kind are: "Corner sofas" for a corner sofa, if admin has such a category.
    const category = categoryForKind(await loadCategoryTree(), parsed.data.kind, archetype.categorySlug);
    if (!category) return fail(API_ERRORS.NOT_FOUND, 400);

    const slug = `own-${userId}-${slugify(parsed.data.name) || 'item'}-${randomBytes(3).toString('hex')}`;
    const inserted = await db.insert(products).values({
      categoryId: category.id,
      storeId: null,
      ownerUserId: userId,
      nameKa: parsed.data.name,
      slug,
      pricePerUnit: '0',
      unit: 'piece',
      imageUrl,
      images: [],
      specs: { own: true },
      tags: [],
      styleTags: [],
      model3dKind: archetype.kind,
      model3dUrl: modelUrl,
      model3dStatus: status,
      widthCm: parsed.data.widthCm ?? Math.round(archetype.size.width * 100),
      depthCm: parsed.data.depthCm ?? Math.round(archetype.size.depth * 100),
      heightCm: parsed.data.heightCm ?? Math.round(archetype.size.height * 100),
      isActive: true,
      isFeatured: false,
    }).returning({ id: products.id });
    const id = inserted[0].id;
    if (credit !== null) {
      await spendOwnItemCredit(credit, id);
      spent = true;
    }
    log.info('own model added', { id, userId, kind: archetype.kind, status, bytes: bytes.length, optimized, paymentId: credit });

    const product = (await loadOwnProducts(userId)).find((p) => p.id === id);
    if (!product) return fail(API_ERRORS.NOT_FOUND, 500);
    return ok(product, { status: 201 });
  } finally {
    if (credit !== null && !spent) await releasePaidCredit(credit);
  }
});
