'use client';

/**
 * The person's own furniture uploads on their profile: what each is, whether its model is
 * there or still waited for, and the way to remove one. Adding is done in the studio, where
 * the piece is wanted; this list is for looking after them.
 */

import Image from '@/components/ui/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Box, Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { archetypeLabel } from '@/lib/design/products/catalog';
import { DESIGN_HUB_HREF } from '@/lib/design/steps';
import { useLocale, useT } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

export interface OwnModelRow {
  id: number;
  name: string;
  kind: string | null;
  imageUrl: string | null;
  status: 'none' | 'pending' | 'ready' | 'failed';
}

/** `heading={false}` where the page's own title already names the list (the profile's "my 3D pieces"). */
export function MyModels({ models, heading = true }: { models: OwnModelRow[]; heading?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  /** The one whose removal is being confirmed, or is under way. */
  const [asking, setAsking] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = async (id: number) => {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/design/models/${id}`, { method: 'DELETE' });
      const json = (await res.json()) as { error: string | null };
      if (!res.ok || json.error) throw new Error(json.error ?? 'failed');
      setAsking(null);
      router.refresh();
    } catch (e) {
      console.error(e);
      setError(t.profile.deleteModelFailed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={heading ? 'mt-12' : 'mt-8'}>
      <div className={cn('flex flex-wrap items-center justify-between gap-3', heading && 'border-b-2 border-ink pb-3')}>
        {heading ? (
          <h2 className="font-display text-2xl text-ink">
            {t.profile.myModels} <span className="ml-2 inline-grid h-6 min-w-6 place-items-center rounded-full bg-mist px-1.5 align-middle text-xs font-bold tracking-normal tabular-nums text-ink">{models.length}</span>
          </h2>
        ) : (
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted">{t.profile.myModelsHint}</p>
        )}
        <Button asChild variant="outline" size="sm">
          <Link href={DESIGN_HUB_HREF}>
            <Plus className="h-4 w-4" />
            {t.profile.addModel}
          </Link>
        </Button>
      </div>
      {heading && <p className="mt-3 text-xs text-ink-muted">{t.profile.myModelsHint}</p>}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      {models.length === 0 ? (
        <p className={cn('dots mt-6 rounded-2xl bg-mist-light p-8 text-center text-sm text-ink-muted', !heading && 'p-12')}>{t.profile.noModels}</p>
      ) : (
        <ul className={cn('mt-4 divide-y divide-line', heading ? 'border-y border-line' : 'rounded-2xl border border-line bg-bg-surface px-4')}>
          {models.map((m) => {
            const pending = m.status !== 'ready';
            return (
              <li key={m.id} className="flex items-center gap-4 py-3">
                <span className="relative block h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-mist-light">
                  {m.imageUrl ? <Image src={m.imageUrl} alt="" fill sizes="56px" unoptimized className="object-cover" /> : <Box className="absolute inset-0 m-auto h-5 w-5 text-ink-faint" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold tracking-tight text-ink">{m.name}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {m.kind ? archetypeLabel(m.kind, locale) : '—'}
                    <span className={cn('ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold', pending ? 'bg-sun-soft text-ink' : 'bg-lime text-ink')}>{pending ? t.profile.modelPending : t.profile.modelReady}</span>
                  </p>
                </div>
                {asking === m.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-ink-muted">{t.profile.deleteModelConfirm}</span>
                    <Button type="button" size="sm" variant="ink" onClick={() => remove(m.id)} disabled={busy === m.id}>
                      {busy === m.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      {t.common.delete}
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setAsking(null)} disabled={busy === m.id}>
                      {t.common.cancel}
                    </Button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setAsking(m.id)} aria-label={t.profile.deleteModel} title={t.profile.deleteModel} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-mist-light text-ink-muted transition-colors hover:bg-coral-soft hover:text-danger">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
