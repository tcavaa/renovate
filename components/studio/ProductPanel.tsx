'use client';

/**
 * What the cards of a selected fitting (`FixturePanel`) and a selected door or window
 * (`OpeningPanel`) have in common: the product at the top — its photo, name, price and shop,
 * or an estimate while the catalogue has nothing of its kind — the card's own fields under it,
 * and in a drawer along the bottom every product the catalogue offers in its place.
 */

import { useState, type ReactNode } from 'react';
import { Check, ChevronUp, Sparkles, type LucideIcon } from 'lucide-react';
import Image from '@/components/ui/image';
import { ProductPageLink } from '@/components/design/ProductPageLink';
import { useLocale, useT } from '@/lib/i18n/client';
import { localizedName } from '@/lib/i18n/labels';
import { cn, formatGEL } from '@/lib/utils';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { SceneProduct } from '@/lib/design/types';

export function ProductPanel({ icon: Icon, product, kind, emptyTitle, estimateGel, alternatives, onSwap, children }: {
  icon: LucideIcon;
  product: SceneProduct | null;
  /** What it is, under the name. */
  kind: string;
  /** Its title while it has no product. */
  emptyTitle: string;
  /** What it is reckoned at while it has no product; null shows no price. */
  estimateGel: number | null;
  /** The drawer's products; null for a thing nobody sells, which has no drawer. */
  alternatives: CatalogProduct[] | null;
  onSwap: (product: CatalogProduct) => void;
  children: ReactNode;
}) {
  const t = useT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/*
        The body scrolls on its own; the drawer along the bottom never hides the last field.
        Opening the drawer collapses the card rather than hiding it outright: the max
        height animates to nothing, the drawer's `flex-1` follows it up, and the list
        arrives at the top of the panel instead of appearing there.
      */}
      <div
        aria-hidden={open}
        className={cn(
          'min-h-0 shrink space-y-2 pr-1 transition-[max-height,opacity,padding] duration-300 ease-out',
          open ? 'max-h-0 overflow-hidden pb-0 opacity-0' : 'max-h-[70vh] overflow-y-auto pb-2 opacity-100'
        )}
      >
        <div className="flex items-center gap-2 rounded-xl bg-mist-light p-2">
          <div className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-bg-surface text-ink-soft">
            {product?.imageUrl ? <Image src={product.imageUrl} alt={localizedName(locale, product)} fill sizes="44px" className="object-cover" /> : <Icon className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-bold leading-tight tracking-tight text-ink">{product ? localizedName(locale, product) : emptyTitle}</p>
            <p className="truncate text-[10px] text-ink-muted">
              {kind}
              {product?.store ? ` · ${localizedName(locale, product.store)}` : ''}
            </p>
          </div>
          {product ? (
            <p className="shrink-0 text-right">
              <span className="block font-display text-sm tabular-nums text-ink">{formatGEL(product.totalPrice)}</span>
              {product.qty !== 1 && <span className="block text-[10px] tabular-nums text-ink-muted">{product.qty} × {formatGEL(product.pricePerUnit)}</span>}
            </p>
          ) : estimateGel != null ? (
            <p className="flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-ink-muted">
              <Sparkles className="h-3 w-3" />
              {formatGEL(estimateGel)}
            </p>
          ) : null}
          {product?.slug && <ProductPageLink slug={product.slug} size="inline" />}
        </div>

        {children}
      </div>

      {alternatives && (
        <section data-open={open} className={cn('-mx-1 flex min-h-[5.5rem] flex-1 flex-col border-line', open ? 'border-t-0' : 'border-t')}>
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left">
            <span className="text-[13px] font-bold tracking-tight text-ink">{t.design.swapTitle}</span>
            <span className="flex items-center gap-1 text-[11px] text-ink-muted">
              {alternatives.length > 0 && <span className="tabular-nums">{alternatives.length}</span>}
              {open ? t.design.swapClose : t.design.swapOpen}
              <ChevronUp className={cn('h-3.5 w-3.5 transition-transform duration-300', open && 'rotate-180')} />
            </span>
          </button>
          {alternatives.length === 0 ? (
            <p className="px-3 pb-2 text-xs text-ink-muted">{t.build.fixtureNoProducts}</p>
          ) : (
            <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-3 pb-3">
              {alternatives.map((candidate) => {
                const active = candidate.id === product?.productId;
                return (
                  <li key={candidate.id}>
                    <button type="button" onClick={() => onSwap(candidate)} className={cn('flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors', active ? 'border-brand bg-brand-50 ring-1 ring-brand' : 'border-line bg-bg-surface hover:border-ink/40')}>
                      <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-mist-light">
                        {candidate.imageUrl ? <Image src={candidate.imageUrl} alt={localizedName(locale, candidate)} fill sizes="44px" className="object-cover" /> : <span className="block h-full w-full" style={{ backgroundColor: candidate.colorHex ?? '#E7E7EA' }} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-ink">{localizedName(locale, candidate)}</span>
                        <span className="block truncate text-[11px] text-ink-muted">{(candidate.store ? localizedName(locale, candidate.store) : null) ?? candidate.brand ?? ''}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-xs font-semibold tabular-nums text-ink">{formatGEL(candidate.pricePerUnit)}</span>
                        {active && <Check className="ml-auto mt-0.5 h-3.5 w-3.5 text-ink" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
