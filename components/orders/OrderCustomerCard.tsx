'use client';

/**
 * Who ordered, how to reach them, where it goes, what they wrote and for which project — the same
 * card for the platform's people (`OrderEditor`) and for the partner (`PartnerOrderView`).
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import { MapPin, Phone } from 'lucide-react';
import { useT } from '@/lib/i18n/client';
import type { OrderData } from '@/lib/finance/view';
import { formatDateTime, formatNumber } from '@/lib/utils';

export function OrderCustomerCard({ order, date, projectHref, children }: {
  order: OrderData;
  /** When it was placed, as this reader counts it: a partner has it from the day it was sent on. */
  date: OrderData['createdAt'];
  /** Links the project's name, for who may open it. */
  projectHref?: string | null;
  children?: ReactNode;
}) {
  const t = useT();
  const project = order.project && `${order.project.nameKa ?? `#${order.project.id}`} · ${formatNumber(order.project.totalM2)} ${t.units.m2}`;
  return (
    <section className="rounded-2xl border border-line bg-bg-surface p-5">
      <p className="eyebrow">{t.partner.customer}</p>
      <p className="mt-2 font-display text-xl text-ink">{order.customerName}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
        <a href={`tel:${order.customerPhone}`} className="inline-flex items-center gap-1.5 hover:text-ink">
          <Phone className="h-3.5 w-3.5" />
          {order.customerPhone}
        </a>
        {order.customerEmail && (
          <a href={`mailto:${order.customerEmail}`} className="hover:text-ink">
            {order.customerEmail}
          </a>
        )}
      </p>
      {order.deliveryAddress && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-ink">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
          <span>
            <span className="sr-only">{t.contact.deliverTo}: </span>
            {order.deliveryAddress}
          </span>
        </p>
      )}
      {order.customerNote && (
        <div className="mt-4 border-l-4 border-lime pl-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted">{t.partner.customerNote}</p>
          <p className="mt-1 text-sm text-ink">{order.customerNote}</p>
        </div>
      )}
      <dl className="mt-4 grid gap-2 text-xs text-ink-muted sm:grid-cols-2">
        <div>
          <dt className="uppercase tracking-wide">{t.partner.placedOn}</dt>
          <dd className="mt-0.5 text-sm text-ink" suppressHydrationWarning>
            {formatDateTime(date)}
          </dd>
        </div>
        {project && (
          <div>
            <dt className="uppercase tracking-wide">{t.partner.project}</dt>
            <dd className="mt-0.5 text-sm text-ink">
              {projectHref ? (
                <Link href={projectHref} className="font-semibold underline decoration-lime decoration-2 underline-offset-2 hover:decoration-ink">
                  {project}
                </Link>
              ) : (
                project
              )}
            </dd>
          </div>
        )}
      </dl>
      {children}
    </section>
  );
}
