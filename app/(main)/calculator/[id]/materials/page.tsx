'use client';

import { useMemo } from 'react';
import { CALCULATOR_STEPS, StepIndicator } from '@/components/calculator/StepIndicator';
import { MaterialsTable, Figure } from '@/components/calculator/MaterialsTable';
import { StepHeader } from '@/components/flow/StepHeader';
import { StepNav } from '@/components/flow/StepNav';
import { EmptyStep } from '@/components/flow/EmptyStep';
import { useRateBook } from '@/hooks/useRateBook';
import { useCalculatorStore } from '@/store/calculatorStore';
import { useCalculatorPlanStore } from '@/store/designStore';
import { aggregateRoomTotals } from '@/lib/calculator/materials';
import { calculationEstimate } from '@/lib/summary/calculatorSheet';
import { CEILING_PHASE, FLOOR_PHASE } from '@/lib/calculator/constants';
import { AlreadyHaveSection } from '@/components/calculator/AlreadyHaveSection';
import { WorkChoicesPicker } from '@/components/calculator/WorkChoicesPicker';
import { useT } from '@/lib/i18n/client';
import { formatM2L, homeStateLabel } from '@/lib/i18n/labels';
import { calculatorStepHref } from '@/lib/calculator/steps';
import { useProjectId } from '@/components/projects/ProjectGate';

export default function MaterialsPage() {
  const t = useT();
  const projectId = useProjectId();
  const { rooms, homeState, choices, setChoices, selectedProducts } = useCalculatorStore();
  // The works as the summary prices them (`calculationEstimate`): the board's rooms, what it
  // holds counted as a design counts it — its points, doors and partition walls.
  const boardPlan = useCalculatorPlanStore((s) => s.plan);
  const boardElectrical = useCalculatorPlanStore((s) => s.electrical);
  const { book } = useRateBook();
  const ready = !!homeState && rooms.length > 0;

  const { phases, materials, workerCosts, totals } = useMemo(() => {
    if (!ready) return { phases: [] as number[], materials: [], workerCosts: [], totals: null };
    const { phases, materials, workerCosts } = calculationEstimate({ rooms, homeState, board: boardPlan, electrical: boardElectrical, edits: { choices }, book, selectedProducts });
    return { phases, materials, workerCosts, totals: aggregateRoomTotals(rooms) };
  }, [rooms, homeState, ready, book, choices, boardPlan, boardElectrical, selectedProducts]);

  if (!ready) {
    return (
      <>
        <StepIndicator current={3} />
        <EmptyStep
          message={homeState ? t.calculator.needRoomsFirst : t.calculator.needHomeStateFirst}
          back={t.common.back}
          href={calculatorStepHref(projectId, homeState ? 2 : 1)}
        />
      </>
    );
  }

  return (
    <>
      <StepIndicator current={3} />
      <div className="container py-10 md:py-14">
        <StepHeader
          step={3}
          total={CALCULATOR_STEPS}
          title={t.calculator.step2}
          subtitle={t.calculator.materialsSubtitle.replace('{m2}', totals ? formatM2L(t, totals.totalFloorM2) : '')}
          meta={homeState && <span>{homeStateLabel(t, homeState)}</span>}
        />

        {totals && (
          <div className="mt-8 overflow-hidden rounded-2xl border border-line">
            <div className="-mb-px -mr-px grid sm:grid-cols-2 lg:grid-cols-4">
              <Figure label={t.calculator.summaryFloor} value={formatM2L(t, totals.totalFloorM2)} />
              <Figure label={t.calculator.summaryWalls} value={formatM2L(t, totals.totalWallM2)} />
              <Figure label={t.calculator.summaryWetRooms} value={formatM2L(t, totals.totalWetRoomM2)} />
              <Figure label={t.calculator.summaryRooms} value={String(rooms.length)} />
            </div>
          </div>
        )}

        {(phases.includes(FLOOR_PHASE) || phases.includes(CEILING_PHASE)) && (
          <section className="mt-10 rounded-2xl bg-mist-light p-5 md:p-6">
            <h2 className="eyebrow mb-4">{t.calculator.choicesTitle}</h2>
            <WorkChoicesPicker value={choices} onChange={setChoices} floor={phases.includes(FLOOR_PHASE)} ceiling={phases.includes(CEILING_PHASE)} />
          </section>
        )}

        <AlreadyHaveSection className="mt-6" />

        <div className="mt-12">
          <MaterialsTable materials={materials} workerCosts={workerCosts} />
        </div>
      </div>

      <StepNav back={{ href: calculatorStepHref(projectId, 2), label: t.calculator.backButton }} next={{ href: calculatorStepHref(projectId, 4), label: t.calculator.nextButton }} />
    </>
  );
}
