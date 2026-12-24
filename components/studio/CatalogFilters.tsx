'use client';

/**
 * What the furniture catalogue (`CatalogBrowser`) and the finish catalogue (`FinishCatalog`) have
 * in common: the header with its search and sort, and the filters by style, colour, price and shop.
 */

import type { RefObject } from 'react';
import { Package, Search, X, type LucideIcon } from 'lucide-react';
import { NodeIcon } from '@/components/ui/node-icon';
import { useLocale, useT } from '@/lib/i18n/client';
import { localizedName, styleLabel } from '@/lib/i18n/labels';
import type { IconNode } from '@/lib/admin/icons';
import type { browseCatalog, CatalogBrowserState } from '@/lib/design/products/catalogBrowser';
import type { ColorFamily } from '@/lib/design/products/colors';
import { STYLE_IDS } from '@/lib/design/styles';
import type { StyleId } from '@/lib/design/types';
import { cn } from '@/lib/utils';

/** A subcategory sits further in than the category above it. */
export const DEPTH_INDENT = ['pl-2', 'pl-5', 'pl-8'];
export const FILTER_TITLE = 'mb-1.5 mt-4 px-1 text-[10px] font-bold uppercase tracking-wide text-ink-muted first:mt-0';
export const filterRow = (active: boolean) => cn('flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-medium transition-colors', active ? 'bg-lime font-bold text-ink' : 'text-ink-soft hover:bg-mist hover:text-ink');

/** An icon admin chose, or a plain package where there is none. */
export function CategoryIcon({ node }: { node: IconNode | null | undefined }) {
  return node ? <NodeIcon node={node} className="h-3.5 w-3.5" /> : <Package className="h-3.5 w-3.5 shrink-0" />;
}

/** The title, how many there are, the search and the sort. */
export function CatalogHeader<S extends string>({ icon: Icon, title, count, searchLabel, searchRef, query, onQuery, sort, sortOptions, onSort }: {
  icon: LucideIcon;
  title: string;
  count: string;
  searchLabel: string;
  searchRef: RefObject<HTMLInputElement | null>;
  query: string;
  onQuery: (query: string) => void;
  sort: S;
  sortOptions: Array<{ id: S; label: string }>;
  onSort: (sort: S) => void;
}) {
  const t = useT();
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3 pr-14">
      <Icon className="h-5 w-5 shrink-0 text-ink" aria-hidden />
      <h2 className="shrink-0 font-display text-xl text-ink">{title}</h2>
      <span className="shrink-0 text-xs tabular-nums text-ink-muted">{count}</span>
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={searchLabel}
          aria-label={searchLabel}
          className="h-10 w-full rounded-full border border-transparent bg-mist-light pl-9 pr-3 text-sm text-ink placeholder:text-ink-faint focus:border-ink focus:bg-bg-surface focus:outline-none"
        />
      </div>
      <label className="flex shrink-0 items-center gap-1.5 text-xs text-ink-muted">
        <span className="hidden sm:inline">{t.design.catalogSort}</span>
        <select value={sort} onChange={(e) => onSort(e.target.value as S)} className="h-10 rounded-full border border-line bg-bg-surface px-3 text-xs font-medium text-ink focus:border-ink focus:outline-none">
          {sortOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

type SharedState = Pick<CatalogBrowserState, 'styles' | 'colors' | 'priceMin' | 'priceMax' | 'storeId'>;

/** The filters by style, colour, price and shop, and the button that clears them all. */
export function SharedFilters({ browse, state, patch, styleId, priceTitle, onClear }: {
  browse: Pick<ReturnType<typeof browseCatalog>, 'swatches' | 'wantedColors' | 'price' | 'stores' | 'storeId'>;
  state: SharedState;
  patch: (next: Partial<SharedState>) => void;
  /** The flat's own style, marked among the rest. */
  styleId: StyleId;
  priceTitle: string;
  /** Null when no filter is on. */
  onClear: (() => void) | null;
}) {
  const t = useT();
  const locale = useLocale();
  const colorName = (family: ColorFamily) => (t.design.colorNames as Record<string, string>)[family] ?? family;
  const toggle = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  return (
    <>
      <p className={FILTER_TITLE}>{t.design.styleTitle}</p>
      <div className="flex flex-wrap gap-1">
        {STYLE_IDS.map((id) => {
          const active = state.styles.includes(id);
          const own = id === styleId;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              title={own ? `${styleLabel(t, id)} · ${t.design.yourStyle}` : styleLabel(t, id)}
              onClick={() => patch({ styles: toggle(state.styles, id) })}
              className={cn('flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition-colors', active && own ? 'bg-brand text-white' : active ? 'bg-ink text-white' : own ? 'text-ink ring-1 ring-inset ring-brand/40 hover:bg-mist-light' : 'text-ink-soft ring-1 ring-inset ring-line hover:bg-mist-light hover:text-ink')}
            >
              {own && <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', active ? 'bg-bg-surface' : 'bg-brand')} aria-hidden />}
              {styleLabel(t, id)}
            </button>
          );
        })}
      </div>

      {browse.swatches.length > 0 && (
        <>
          <p className={FILTER_TITLE}>{t.design.shelfColors}</p>
          <div className="flex flex-wrap items-center gap-1 px-1" role="group" aria-label={t.design.shelfColors}>
            {browse.swatches.map((swatch) => {
              const active = browse.wantedColors.includes(swatch.id);
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-pressed={active}
                  title={`${colorName(swatch.id)} · ${swatch.count}`}
                  aria-label={colorName(swatch.id)}
                  onClick={() => patch({ colors: toggle(state.colors, swatch.id) })}
                  className={cn('grid h-7 w-7 place-items-center rounded-full transition-shadow', active ? 'ring-2 ring-ink ring-offset-1' : 'hover:ring-2 hover:ring-line hover:ring-offset-1')}
                >
                  <span className="block h-5 w-5 rounded-full border border-black/15" style={{ backgroundColor: swatch.hex }} />
                </button>
              );
            })}
            {browse.wantedColors.length > 0 && (
              <button type="button" onClick={() => patch({ colors: [] })} title={t.design.shelfNoColor} aria-label={t.design.shelfNoColor} className="grid h-7 w-7 place-items-center rounded-full text-ink-faint hover:text-ink">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </>
      )}

      <p className={FILTER_TITLE}>{priceTitle}</p>
      <div className="flex items-center gap-1.5 px-1">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={state.priceMin ?? ''}
          onChange={(e) => patch({ priceMin: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })}
          placeholder={browse.price ? String(Math.floor(browse.price.min)) : t.design.catalogPriceFrom}
          aria-label={t.design.catalogPriceFrom}
          className="h-8 w-full min-w-0 rounded-lg border border-line bg-bg-surface px-2 text-xs tabular-nums text-ink focus:border-ink focus:outline-none"
        />
        <span className="text-ink-faint">–</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={state.priceMax ?? ''}
          onChange={(e) => patch({ priceMax: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })}
          placeholder={browse.price ? String(Math.ceil(browse.price.max)) : t.design.catalogPriceTo}
          aria-label={t.design.catalogPriceTo}
          className="h-8 w-full min-w-0 rounded-lg border border-line bg-bg-surface px-2 text-xs tabular-nums text-ink focus:border-ink focus:outline-none"
        />
      </div>

      {browse.stores.length > 0 && (
        <>
          <p className={FILTER_TITLE}>{t.design.catalogStore}</p>
          <select value={browse.storeId ?? ''} onChange={(e) => patch({ storeId: e.target.value === '' ? null : Number(e.target.value) })} aria-label={t.design.catalogStore} className="mx-1 h-8 w-[calc(100%-0.5rem)] rounded-lg border border-line bg-bg-surface px-2 text-xs text-ink focus:border-ink focus:outline-none">
            <option value="">{t.design.catalogAllStores}</option>
            {browse.stores.map(({ store, count }) => (
              <option key={store.id} value={store.id}>
                {localizedName(locale, store)} · {count}
              </option>
            ))}
          </select>
        </>
      )}

      {onClear && (
        <button type="button" onClick={onClear} className="mt-4 flex h-8 w-full items-center justify-center gap-1.5 rounded-full border border-line bg-bg-surface text-xs font-semibold text-ink-soft hover:border-ink hover:text-ink">
          <X className="h-3.5 w-3.5" />
          {t.design.catalogClear}
        </button>
      )}
    </>
  );
}
