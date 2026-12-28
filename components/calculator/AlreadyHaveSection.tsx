'use client';

import { ExistingChecklist } from '@/components/calculator/ExistingChecklist';
import { effectiveExisting } from '@/lib/design/plan/existing';
import { useT } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { useCalculatorStore } from '@/store/calculatorStore';
import { useCalculatorPlanStore } from '@/store/designStore';

/**
 * The calculator's "what do you already have?", on its materials and summary steps: kept on the
 * calculator's board (`plan.technical.existing`), which the calculation is priced on and saved with.
 */
export function AlreadyHaveSection({ className }: { className?: string }) {
  const t = useT();
  const plan = useCalculatorPlanStore((s) => s.plan);
  const setExisting = useCalculatorPlanStore((s) => s.setExisting);
  const homeState = useCalculatorStore((s) => s.homeState);
  if (!plan) return null;
  return (
    <section className={cn('rounded-2xl bg-mist-light p-5 md:p-6', className)}>
      <h2 className="eyebrow">{t.build.alreadyHaveTitle}</h2>
      <p className="mb-4 mt-2 max-w-3xl text-sm text-ink-soft">{t.build.alreadyHaveHint}</p>
      <ExistingChecklist value={effectiveExisting(plan, homeState)} onChange={setExisting} />
    </section>
  );
}
