import { deliveryFeeFor } from '@/lib/finance/money';
import { Fragment, cache } from 'react';
import { notFound } from 'next/navigation';
import { auth } from '@/auth';
import Link from 'next/link';
import Image from '@/components/ui/image';
import type { Metadata } from 'next';
import { Box, ChevronRight, ExternalLink, MapPin, Phone, Truck } from 'lucide-react';
import { and, eq, ne } from 'drizzle-orm';
import { desc } from '@/lib/db/order';
import { db } from '@/lib/db';
import { products, categories, stores } from '@/lib/db/schema';
import { pathOf } from '@/lib/catalog/tree';
import { loadCategoryTree } from '@/lib/catalog/queries';
import { canViewProductPage, isPublicProduct, productViewer, publicProductCondition, visibilityOf } from '@/lib/api/productAccess';
import { ProductGrid } from '@/components/catalog/ProductGrid';
import { ProductModelDrawer } from '@/components/catalog/ProductModelDrawer';
import { getLocale, getT } from '@/lib/i18n/server';
import { localizedName, localizedText, pickLocalizedName, styleLabel, unitLabel } from '@/lib/i18n/labels';
import { fill } from '@/lib/admin/list';
import { formatGEL } from '@/lib/utils';

export const dynamic = 'force-dynamic';

/**
 * The product behind a slug, with its category and store — when this visitor may see it
 * (`canViewProductPage`): a public product to everybody, a person's own furniture to that
 * person only. An inactive product or one of a store not approved yet is not found. The page
 * and its metadata ask through this one read (cached for the request), so a hidden product's
 * name never reaches the page's title either.
 */
const loadVisibleProduct = cache(async (slug: string) => {
  const rows = await db
    .select({ product: products, category: categories, store: stores })
    .from(products)
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .leftJoin(stores, eq(products.storeId, stores.id))
    .where(eq(products.slug, slug))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const visibility = visibilityOf(row.product, row.store?.isActive);
  if (isPublicProduct(visibility)) return row;
  // Only a product the public may not see needs to know who is looking.
  const session = await auth();
  return canViewProductPage(visibility, productViewer(session?.user)) ? row : null;
});

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const row = await loadVisibleProduct(params.slug);
  if (!row) return {};
  const { product } = row;
  const locale = await getLocale();
  return {
    title: localizedName(locale, product),
    description: localizedText(locale, product.descriptionKa, product.descriptionEn, product.descriptionRu) ?? undefined,
    openGraph: product.imageUrl ? { images: [product.imageUrl] } : undefined,
  };
}

/**
 * One product, laid out like a catalogue spread: the photo large on the left, the facts in a
 * sticky column on the right — price, seller, delivery, specifications — and the rest of
 * its category underneath.
 */
export default async function ProductDetailPage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const t = await getT();
  const locale = await getLocale();

  const row = await loadVisibleProduct(params.slug);
  if (!row) notFound();
  const { product, category, store } = row;

  const name = localizedName(locale, product);
  const description = localizedText(locale, product.descriptionKa, product.descriptionEn, product.descriptionRu);
  // The category's whole path, top first, for the breadcrumb: Furniture › Sofas & armchairs › Corner sofas.
  const tree = category ? await loadCategoryTree() : null;
  const trail = tree && category ? pathOf(tree, category.id).filter((c) => c.isVisible) : [];
  const categoryName = category ? pickLocalizedName(locale, category.nameKa, category.nameEn, category.nameRu) : null;
  const imageUrl = product.imageUrl || `https://placehold.co/1200x900/E9E1D5/6F6A63/png?text=${encodeURIComponent(name.split(' ')[0])}`;
  const gallery = Array.isArray(product.images) ? (product.images as string[]).filter((u) => typeof u === 'string' && u && u !== product.imageUrl) : [];
  const specs = (product.specs ?? {}) as Record<string, unknown>;
  const specEntries = Object.entries(specs).filter(([, v]) => typeof v === 'string' || typeof v === 'number');
  const styleTags = Array.isArray(product.styleTags) ? (product.styleTags as string[]) : [];
  const dims = [product.widthCm, product.depthCm, product.heightCm];
  const hasDims = dims.some((d) => d != null);
  const deliveryFee = store ? deliveryFeeFor(store, Number(product.pricePerUnit)) : null;

  const relatedRows = await db
    .select({ product: products, store: stores })
    .from(products)
    .leftJoin(stores, eq(products.storeId, stores.id))
    .where(and(publicProductCondition(), eq(products.categoryId, product.categoryId), ne(products.id, product.id)))
    .orderBy(desc(products.isFeatured), desc(products.id))
    .limit(4);
  const related = relatedRows.map((r) => r.product);
  const relatedStores = Object.fromEntries(relatedRows.filter((r) => r.store).map((r) => [r.product.id, localizedName(locale, r.store!)])) as Record<number, string>;

  return (
    <div className="container py-8 md:py-12">
      <nav aria-label="breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-ink-muted">
        <Link href="/catalog" className="rounded-full transition-colors hover:text-ink">
          {t.nav.catalog}
        </Link>
        {trail.map((c) => (
          <Fragment key={c.id}>
            <ChevronRight className="h-3 w-3 text-ink-faint" />
            <Link href={`/catalog?category=${encodeURIComponent(c.slug)}`} className="hover:text-ink">
              {pickLocalizedName(locale, c.nameKa, c.nameEn, c.nameRu)}
            </Link>
          </Fragment>
        ))}
        <ChevronRight className="h-3 w-3 text-ink-faint" />
        <span className="truncate font-semibold text-ink">{name}</span>
      </nav>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
        <div className="space-y-3">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl bg-mist-light">
            <Image src={imageUrl} alt={name} fill priority sizes="(min-width: 1024px) 58vw, 100vw" className="object-cover" />
            {product.isFeatured && <span className="absolute left-5 top-5 rounded-full bg-lime px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-ink">{t.calculator.bestSeller}</span>}
          </div>
          {gallery.length > 0 && (
            <div className="grid grid-cols-4 gap-3">
              {gallery.slice(0, 4).map((src) => (
                <div key={src} className="relative aspect-square overflow-hidden rounded-2xl bg-mist-light">
                  <Image src={src} alt="" fill sizes="20vw" className="object-cover" />
                </div>
              ))}
            </div>
          )}
          {description && (
            <div className="pt-6">
              <p className="eyebrow">{t.catalog.viewDetails}</p>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink-soft">{description}</p>
            </div>
          )}
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="flex flex-wrap items-center gap-2">
            {categoryName && <span className="inline-flex items-center gap-2 rounded-full bg-mist-light px-3 py-1.5 text-xs font-semibold text-ink"><span className="h-2 w-2 bg-lime" aria-hidden />{categoryName}</span>}
            {product.model3dUrl && (
              <span className="inline-flex items-center gap-1 rounded-full bg-ink px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.06em] text-white">
                <Box className="h-3 w-3" /> {t.catalog.in3d}
              </span>
            )}
          </div>
          <h1 className="mt-4 font-display text-4xl leading-[1] text-ink md:text-5xl">{name}</h1>
          {product.brand && <p className="mt-3 text-sm font-semibold uppercase tracking-[0.06em] text-ink-muted">{product.brand}</p>}

          <div className="mt-6 flex items-baseline gap-2 rounded-2xl bg-lime px-5 py-5">
            <span className="font-display text-4xl tabular-nums text-ink">{formatGEL(Number(product.pricePerUnit))}</span>
            <span className="text-sm font-medium text-ink/70">/ {unitLabel(t, product.unit)}</span>
          </div>

          {/* The model opens in a drawer on this page; the studio is where it goes into a room. */}
          {product.model3dUrl && (
            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <ProductModelDrawer modelUrl={product.model3dUrl} name={name} price={Number(product.pricePerUnit)} />
            </div>
          )}

          {store && (
            <div className="mt-8 overflow-hidden rounded-2xl border border-line bg-bg-surface">
              <div className="flex items-center gap-3 border-b border-line p-4">
                {store.logoUrl ? (
                  <Image src={store.logoUrl} alt={localizedName(locale, store)} width={40} height={40} className="rounded-xl border border-line" />
                ) : (
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-ink font-display text-base text-lime">{localizedName(locale, store).slice(0, 1)}</span>
                )}
                <div className="min-w-0">
                  <p className="eyebrow">{t.catalog.soldBy}</p>
                  <p className="truncate font-display text-lg leading-tight text-ink">{localizedName(locale, store)}</p>
                </div>
              </div>
              <dl className="divide-y divide-line text-sm">
                {(store.address || store.city) && (
                  <Row icon={<MapPin className="h-3.5 w-3.5" />} label={[store.address, store.city].filter(Boolean).join(', ')} />
                )}
                {store.phone && <Row icon={<Phone className="h-3.5 w-3.5" />} label={store.phone} href={`tel:${store.phone}`} />}
                <Row
                  icon={<Truck className="h-3.5 w-3.5" />}
                  label={`${fill(t.catalog.deliveryDays, { n: store.deliveryDays ?? 3 })} · ${deliveryFee ? fill(t.catalog.deliveryFee, { fee: formatGEL(deliveryFee) }) : t.catalog.freeDelivery}`}
                />
                {store.websiteUrl && <Row icon={<ExternalLink className="h-3.5 w-3.5" />} label={t.catalog.website} href={store.websiteUrl} external />}
              </dl>
            </div>
          )}

          {(specEntries.length > 0 || hasDims || styleTags.length > 0 || product.sku) && (
            <div className="mt-8">
              <p className="eyebrow">{t.catalog.specs}</p>
              <dl className="mt-3 overflow-hidden rounded-2xl border border-line bg-bg-surface px-4 text-sm">
                {hasDims && <Spec label={t.catalog.dimensions} value={`${dims.map((d) => (d != null ? d : '—')).join(' × ')} cm`} />}
                {styleTags.length > 0 && <Spec label={t.catalog.styles} value={styleTags.map((s) => styleLabel(t, s)).join(', ')} />}
                {product.sku && <Spec label={t.catalog.sku} value={product.sku} />}
                {specEntries.map(([k, v]) => (
                  <Spec key={k} label={k} value={String(v)} />
                ))}
              </dl>
            </div>
          )}
        </aside>
      </div>

      {related.length > 0 && (
        <section className="mt-16 rounded-3xl bg-mist-light px-5 py-8 md:px-8 md:py-10">
          <div className="mb-6 flex items-end justify-between gap-4">
            <h2 className="font-display text-3xl text-ink">{t.catalog.moreFrom}</h2>
            {category && (
              <Link href={`/catalog?category=${encodeURIComponent(category.slug)}`} className="inline-flex h-9 items-center rounded-full bg-ink px-4 text-sm font-semibold text-white transition-colors hover:bg-lime hover:text-ink">
                {categoryName}
              </Link>
            )}
          </div>
          <ProductGrid products={related} emptyText={t.catalog.noProducts} hrefFor={(p) => `/catalog/${p.slug}`} storeNames={relatedStores} />
        </section>
      )}
    </div>
  );
}

function Row({ icon, label, href, external }: { icon: React.ReactNode; label: string; href?: string; external?: boolean }) {
  const inner = (
    <>
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-mist-light text-ink">{icon}</span>
      <span className="min-w-0 truncate">{label}</span>
    </>
  );
  return (
    <div className="px-4 py-2.5">
      {href ? (
        <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined} className="flex items-center gap-3 font-medium text-ink underline-offset-4 hover:underline">
          {inner}
        </a>
      ) : (
        <span className="flex items-center gap-3 text-ink-soft">{inner}</span>
      )}
    </div>
  );
}

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-4 border-b border-line py-2.5 last:border-b-0">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-semibold text-ink">{value}</dd>
    </div>
  );
}
