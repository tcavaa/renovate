'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fill } from '@/lib/admin/list';
import { useLocale, useT } from '@/lib/i18n/client';
import { localizedName } from '@/lib/i18n/labels';
import { saveCalculatorProject } from '@/store/saveProject';
import { saveDesign } from '@/store/saveDesign';
import { forgetHalf } from '@/store/projectSync';
import type { ProjectHalf } from '@/lib/flow/saveQueue';
import { problemOf, unseenGoneProducts, useSaveProblems } from '@/lib/flow/saveQueue';
import { CALCULATOR_HUB_HREF } from '@/lib/calculator/steps';
import { DESIGN_HUB_HREF } from '@/lib/design/steps';
import { usePlanStore } from '@/store/planStore';

/**
 * Says so when a half of the open project could not be saved, and offers the way out. The work
 * is never at risk meanwhile: it stays in this browser, marked unsaved (`store/projectSync`).
 *
 *  - **Changed elsewhere** — the half was saved from another tab or computer since this copy
 *    was opened, and the server refused to write an older copy over it: take the latest
 *    (this browser's copy is let go) or keep this one (written over the other).
 *  - **Being generated** — the AI designer's job is writing the design on the server, and every
 *    other save of it is refused until it is over: try again once it has finished (then usually
 *    as "changed elsewhere", the job having written it), or load the flat it made.
 *  - **Deleted** — in another tab or on another computer: there is nothing to save into any
 *    more, and the way on is the hub.
 *  - **Signed out** — the session ran out: sign in in a new tab (this one holds the work), then
 *    try again.
 *  - **Not in the plan** — the server refused a change the person's plan does not include (the
 *    studio's locks, docs/subscriptions.md): go back to the design as saved, or see the plans
 *    (once upgraded, "try again" saves it).
 *  - **No local copy** — this browser's storage is full, so the work is only in this tab until a
 *    save goes through: keep it open (it clears itself once a copy fits again).
 *  - **Anything else** — offline, the server down: try again (the next change tries anyway).
 *
 * A save that goes through clears the banner and — when nothing changed while it was on its way
 * — the unsaved mark, in the save helpers themselves.
 *
 * With nothing wrong, it is where a save says that a product the project uses is no longer sold:
 * the work is saved, the piece stays at its last price and is left out of every order
 * (`lib/api/goneProducts`). One notice, until closed or until another product goes.
 */
export function SaveProblemBanner({ projectId }: { projectId: number }) {
  const t = useT();
  const problems = useSaveProblems((s) => s.problems);
  const [busy, setBusy] = useState(false);
  const halves = (['calculator', 'design'] as const).filter((half) => problems[`${half}:${projectId}`]);
  if (halves.length === 0) return <GoneProductsNotice projectId={projectId} />;
  const half: ProjectHalf = halves[0];
  const problem = problems[`${half}:${projectId}`];

  const save = (force: boolean) => {
    setBusy(true);
    const run = half === 'calculator' ? saveCalculatorProject({ draft: true, projectId, force }) : saveDesign({ draft: true, projectId, force });
    run
      .then(() => useSaveProblems.getState().report(half, projectId, null))
      .catch((error: unknown) => useSaveProblems.getState().report(half, projectId, problemOf(error)))
      .finally(() => setBusy(false));
  };

  const loadLatest = () => {
    forgetHalf(half, projectId);
    window.location.reload();
  };

  const text =
    problem === 'conflict'
      ? t.hub.conflictText
      : problem === 'generating'
        ? t.hub.generatingText
        : problem === 'gone'
          ? t.hub.goneText
          : problem === 'signed-out'
            ? t.hub.signedOutText
            : problem === 'no-local-copy'
              ? t.hub.noLocalCopyText
              : problem === 'plan'
                ? t.plans.saveRefusedText
                : t.hub.saveErrorText;
  const signInHref = `/login?callbackUrl=${encodeURIComponent(typeof window === 'undefined' ? '/' : window.location.pathname)}`;
  return (
    <div role="alert" className="fixed inset-x-4 bottom-4 z-[60] mx-auto max-w-xl rounded-2xl border-2 border-ink bg-sun-soft p-4 shadow-float">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
        <p className="text-sm font-medium text-ink">{text}</p>
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {problem === 'gone' ? (
          <Button size="sm" variant="ink" asChild>
            <Link href={half === 'calculator' ? CALCULATOR_HUB_HREF : DESIGN_HUB_HREF}>{t.hub.allProjects}</Link>
          </Button>
        ) : problem === 'plan' ? (
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={loadLatest}>
              {t.plans.saveRefusedRevert}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => usePlanStore.getState().requestUpgrade({ feature: 'catalog' })}>
              {t.plans.seePlans}
            </Button>
            <Button size="sm" variant="ink" disabled={busy} onClick={() => save(false)}>
              {t.hub.retry}
            </Button>
          </>
        ) : problem === 'conflict' ? (
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={loadLatest}>
              {t.hub.conflictLoadLatest}
            </Button>
            <Button size="sm" variant="ink" disabled={busy} onClick={() => save(true)}>
              {t.hub.conflictKeepMine}
            </Button>
          </>
        ) : problem === 'generating' ? (
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={loadLatest}>
              {t.hub.conflictLoadLatest}
            </Button>
            <Button size="sm" variant="ink" disabled={busy} onClick={() => save(false)}>
              {t.hub.retry}
            </Button>
          </>
        ) : (
          <>
            {problem === 'signed-out' && (
              <Button size="sm" variant="outline" asChild>
                <a href={signInHref} target="_blank" rel="noopener">
                  {t.hub.signInNewTab}
                </a>
              </Button>
            )}
            <Button size="sm" variant="ink" disabled={busy} onClick={() => save(false)}>
              {t.hub.retry}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** How many of them the notice names; the rest are counted. */
const NAMED = 3;

function GoneProductsNotice({ projectId }: { projectId: number }) {
  const t = useT();
  const locale = useLocale();
  const goneProducts = useSaveProblems((s) => s.goneProducts);
  const goneSeen = useSaveProblems((s) => s.goneSeen);
  const gone = unseenGoneProducts({ goneProducts, goneSeen }, projectId);
  if (gone.length === 0) return null;
  const names = gone.slice(0, NAMED).map((p) => localizedName(locale, p)).join(', ') + (gone.length > NAMED ? ` +${gone.length - NAMED}` : '');
  return (
    <div role="status" className="fixed inset-x-4 bottom-4 z-[60] mx-auto max-w-xl rounded-2xl border-2 border-ink bg-sun-soft p-4 shadow-float">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
        <p className="text-sm font-medium text-ink">{fill(t.hub.goneProductsText, { names })}</p>
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" variant="ink" onClick={() => useSaveProblems.getState().dismissGone(projectId)}>
          {t.hub.goneProductsOk}
        </Button>
      </div>
    </div>
  );
}
