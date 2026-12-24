'use client';

import { X, type LucideIcon } from 'lucide-react';
import { useLocale, useT } from '@/lib/i18n/client';
import { localizedName } from '@/lib/i18n/labels';
import type { CatalogProduct } from '@/lib/design/products/matcher';

/** A catalogue modal folded to a chip while its pick is placed, laid or painted: what was picked, and the way back. */
export function CatalogChip({ icon: Icon, last, onOpen, onClose, tour }: { icon: LucideIcon; last: CatalogProduct | null; onOpen: () => void; onClose: () => void; /** The tour's name for it (`data-tour`). */ tour?: string }) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="pointer-events-auto absolute left-1/2 top-20 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink py-1 pl-3 pr-1 text-white shadow-float" data-tour={tour}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="text-[11px] font-semibold">{t.design.catalogMinimized}</span>
      {last && <span className="max-w-[180px] truncate text-[11px] text-white/70">· {localizedName(locale, last)}</span>}
      <button type="button" onClick={() => onOpen()} className="ml-1 h-6 rounded-full bg-lime px-2.5 text-[11px] font-bold text-ink transition-colors hover:bg-white">
        {t.design.catalogReopen}
      </button>
      <button type="button" onClick={() => onClose()} aria-label={t.common.close} title={t.common.close} className="grid h-6 w-6 place-items-center rounded-full transition-colors hover:bg-white/15">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
