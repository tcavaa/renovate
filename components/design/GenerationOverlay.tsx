'use client';

/**
 * The moment between "generate" and the studio: the steps of the build ticking through —
 * walls, doors and windows, furniture, finishes, wiring — so the person sees what was made
 * from what they drew. The engine takes a few milliseconds; the pace here is for the person.
 *
 * With the AI designer (`ai`), the server's generation job is the pace (`stage`, as the style page
 * last heard it — `lib/design/generationJob`): while it is designing the overlay moves through the
 * designer's steps every few seconds but stops before the check; when it is checking it stands on
 * the check; when it is done it finishes the rest and calls `onDone`.
 *
 * When the AI designer was meant to design the flat and the engine laid it out instead
 * (`fallback`: why — `lib/design/generationJob` `AiFallback`), the overlay says so at the end and
 * waits for the person's press before the studio opens. A plan without the AI designer (`plan`) is
 * no failure: the overlay says the standard engine made the flat and offers the upgrade (`onUpgrade`).
 */

import { useEffect, useRef, useState } from 'react';
import { Check, Info, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { MAX_AI_GENERATIONS } from '@/lib/design/designer/aiProposal';
import { JOB_MAX_MINUTES, type AiFallback, type GenerationStage } from '@/lib/design/designer/generationJob';

/** The AI steps' positions: the designer's own run from 2; the check is 6. */
const DESIGNER_FROM = 2;
const CHECK_STEP = 6;

export function GenerationOverlay({ open, onDone, onUpgrade, ai = false, stage = 'done', fallback = null }: { open: boolean; onDone: () => void; onUpgrade?: () => void; ai?: boolean; stage?: GenerationStage; fallback?: AiFallback | null }) {
  const t = useT();
  const steps = ai
    ? [t.build.genWalls, t.build.genOpenings, t.decor.genAiStep1, t.decor.genAiStep2, t.decor.genAiStep3, t.decor.genAiStep4, t.decor.genAiStep5, t.build.genWiring]
    : [t.build.genWalls, t.build.genOpenings, t.build.genFurniture, t.build.genFinishes, t.build.genWiring];
  const [done, setDone] = useState(0);
  // Every run starts from the first step: opened again, or the designer's run after the engine's.
  const run = open ? (ai ? 'ai' : 'engine') : null;
  const [shownRun, setShownRun] = useState(run);
  if (shownRun !== run) {
    setShownRun(run);
    setDone(0);
  }
  const stageRef = useRef(stage);
  const doneRef = useRef(onDone);
  const fallbackRef = useRef(fallback);
  useEffect(() => {
    stageRef.current = stage;
    doneRef.current = onDone;
    fallbackRef.current = fallback;
  });
  const reasons: Partial<Record<AiFallback, string>> = {
    limit: t.decor.genAiFallbackLimit.replace('{n}', String(MAX_AI_GENERATIONS)),
    paused: t.decor.genAiFallbackPaused,
    daily: t.decor.genAiFallbackDaily,
    busy: t.decor.genAiFallbackBusy,
    changed: t.decor.genAiFallbackChanged,
  };
  const why = (fallback && reasons[fallback]) ?? t.decor.genAiFallbackFailed;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let timer = 0;
    const tick = (n: number, heldMs = 0) => {
      if (cancelled) return;
      setDone(n);
      wait(n, heldMs);
    };
    /** With `n` steps done: when to look again, or that is all of them. */
    const wait = (n: number, heldMs: number) => {
      if (n >= steps.length) {
        // Told why the designer did not design it: the studio opens on the person's press.
        if (!fallbackRef.current) timer = window.setTimeout(() => !cancelled && doneRef.current(), 450);
        return;
      }
      if (ai && n >= DESIGNER_FROM) {
        const current = stageRef.current;
        // How far the job's stage lets the steps go: before the check while designing, the check
        // while checking, all of them once done.
        const ceiling = current === 'done' || current === 'failed' ? steps.length : current === 'checking' ? CHECK_STEP : CHECK_STEP - 1;
        if (n >= ceiling) {
          timer = window.setTimeout(() => tick(n), 400);
          return;
        }
        // While the designer works: a step every few seconds, looking again every moment.
        if (current === 'designing') {
          timer = window.setTimeout(() => (heldMs >= 7000 ? tick(n + 1) : tick(n, heldMs + 400)), 400);
          return;
        }
      }
      timer = window.setTimeout(() => tick(n + 1), ai ? 300 : 380);
    };
    wait(0, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // The step labels only change with the language; `stage` is read through its ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ai]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-bg-surface/90 backdrop-blur-md" role="status" aria-live="polite">
      <div className="w-[min(92vw,440px)] rounded-3xl bg-bg-surface p-7 shadow-float ring-1 ring-line">
        <p className="eyebrow flex items-center gap-1.5">
          {ai && <Sparkles className="h-3.5 w-3.5 text-ink" />}
          {ai ? t.decor.genAi : t.build.genTitle}
        </p>
        <ul className="mt-4 space-y-2">
          {steps.map((label, i) => {
            const finished = i < done;
            const active = i === done;
            return (
              <li key={label} className={cn('flex items-center gap-3 text-sm', finished ? 'text-ink' : active ? 'font-bold text-ink' : 'text-ink-faint')}>
                <span className={cn('grid h-6 w-6 place-items-center rounded-full', finished ? 'bg-ink text-white' : active ? 'bg-lime text-ink' : 'bg-mist text-ink-faint')}>
                  {finished ? <Check className="h-3.5 w-3.5" /> : active ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span className="text-[10px]">{i + 1}</span>}
                </span>
                {label}
              </li>
            );
          })}
        </ul>
        {done >= steps.length && fallback === 'plan' ? (
          // The plan does not include the AI designer: said plainly, with the upgrade — not a failure.
          <div className="mt-5 space-y-3">
            <div className="flex items-start gap-2.5 rounded-2xl bg-mist-light p-3.5 text-sm text-ink">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-ink" />
              <p>
                <span className="font-semibold">{t.decor.genAiPlanTitle}.</span> {t.decor.genAiPlanEngine}
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {onUpgrade && (
                <Button size="sm" variant="outline" onClick={onUpgrade}>
                  {t.decor.genAiPlanUpgrade}
                </Button>
              )}
              <Button size="sm" variant="ink" onClick={() => doneRef.current()}>
                {t.decor.genAiFallbackOpen}
              </Button>
            </div>
          </div>
        ) : done >= steps.length && fallback ? (
          <div className="mt-5 space-y-3">
            <div className="flex items-start gap-2.5 rounded-2xl bg-sun-soft p-3.5 text-sm text-ink">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <p>
                <span className="font-semibold">{t.decor.genAiFallback}</span> {why}
              </p>
            </div>
            <div className="flex justify-end">
              <Button size="sm" variant="ink" onClick={() => doneRef.current()}>
                {t.decor.genAiFallbackOpen}
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-5 text-xs text-ink-muted">{done >= steps.length ? (ai ? t.decor.genAiDone : t.build.genDone) : ai ? t.decor.genAiHint.replace('{n}', String(JOB_MAX_MINUTES)) : t.build.genHint}</p>
        )}
      </div>
    </div>
  );
}
