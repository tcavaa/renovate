'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, FileDown, HardHat, Loader2, Printer, Save, ShoppingBag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DesignSteps } from '@/components/design/DesignSteps';
import { StepHeader } from '@/components/flow/StepHeader';
import { StepNav } from '@/components/flow/StepNav';
import { StageBrief } from '@/components/flow/StageBrief';
import { EmptyStep } from '@/components/flow/EmptyStep';
import { Figure } from '@/components/calculator/MaterialsTable';
import { useDesignStore } from '@/store/designStore';
import { useCalculatorStore } from '@/store/calculatorStore';
import { useProjectMeta } from '@/components/projects/ProjectGate';
import { problemOf, useSaveProblems } from '@/lib/flow/saveQueue';
import { useLocale, useT } from '@/lib/i18n/client';
import { formatM2L, basketLabels, localizedName, styleLabel, unitLabel } from '@/lib/i18n/labels';
import { archetypeLabel } from '@/lib/design/products/catalog';
import { budgetSummary, missingTechnical, priceScene } from '@/lib/design/budget/pricing';
import { useRateBook } from '@/hooks/useRateBook';
import { useProjectPayments } from '@/hooks/useProjectPayments';
import { CheckoutDialog } from '@/components/checkout/CheckoutDialog';
import { FeePaidNote } from '@/components/checkout/FeePaidNote';
import { calculatorCheckoutPart, designCheckoutPart, type CheckoutPart } from '@/lib/projects/checkoutParts';
import { fill } from '@/lib/admin/list';
import { cn, formatGEL, formatNumber, TIME_ZONE } from '@/lib/utils';
import { MoneyRow } from '@/components/ui/money-row';
import { totalFloorAreaM2 } from '@/lib/design/plan/planGeometry';
import { BudgetSheet, type SheetActions } from '@/components/budget/BudgetSheet';
import { getStyle } from '@/lib/design/styles';
import { saveDesign } from '@/store/saveDesign';
import { designStepHref, designStepCount, designStepPosition, previousStep, previousStepHref } from '@/lib/design/steps';
import { downloadPlanPdf } from '@/components/plan/planPdfExport';
import type { FloorPlan } from '@/lib/design/types';
import { ruleNotes } from '@/components/design/ruleText';
import { lightingSheet } from '@/components/plan/lightingSheet';

/**
 * Step 7: the budget. Materials + products + labour = the estimated project cost, every line
 * with its quantity and price, grouped the way a builder would read it — finishes with their
 * m², doors and windows, furniture, lighting, sockets, pipes, heating, the bulk materials,
 * the labour — then the baskets per partner store, and the platform's fee as paid before the
 * generation (`FeePaidNote`, not part of the total).
 */
export default function BudgetPage() {
  const t = useT();
  const locale = useLocale();
  const { plan, styleId, mode, budgetGel, items, finishes, electrical, decor, styleProfile, homeState, excluded, quantities, toggleExcluded, setLinesExcluded, setQuantity, clearBudgetEdits, setHandedOver } = useDesignStore();
  // The budget is where the design can still change: back here, the studio is an editor again.
  useEffect(() => setHandedOver(false), [setHandedOver]);
  const project = useProjectMeta();
  const projectId = project.id;
  // The project's calculation, when it has one: the design journey opens it beside the design.
  const calculator = useCalculatorStore();
  const [saving, setSaving] = useState(false);
  /** What the last press of "save" wrote: the button says "saved" until the design changes. */
  const [savedFor, setSavedFor] = useState<{ plan: FloorPlan; scene: unknown } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  // The platform's fee was paid before the generation: a line of its own, not in the total.
  const paid = useProjectPayments(projectId);

  const scene = useMemo(() => ({ styleId, mode, budgetGel, items, finishes, electrical, decor, styleProfile, excluded, quantities }), [styleId, mode, budgetGel, items, finishes, electrical, decor, styleProfile, excluded, quantities]);
  const { book } = useRateBook();
  const priceOptions = useMemo(() => ({ homeState: homeState ?? undefined, book, locale, ...basketLabels(t) }), [homeState, book, locale, t]);
  /** The project as it stands: what is being ordered. */
  const cost = useMemo(() => (plan ? priceScene(plan, scene, priceOptions) : null), [plan, scene, priceOptions]);
  /**
   * The same project as the sheet worked it out — nothing ticked off, no quantity changed —
   * so the page can show the original beside what the person made of it. Priced twice rather
   * than subtracted: a product that is out can take its store's delivery with it, and only
   * the engine knows that.
   */
  const edited = excluded.length > 0 || Object.keys(quantities).length > 0;
  const fullCost = useMemo(
    () => (plan && edited ? priceScene(plan, { ...scene, excluded: [], quantities: {} }, priceOptions) : null),
    [plan, scene, edited, priceOptions]
  );

  if (!plan || !cost) {
    return (
      <>
        <DesignSteps current={7} />
        <EmptyStep message={t.design.needPlanDesc} back={t.design.addPlan} href={designStepHref(projectId, 1)} />
      </>
    );
  }

  const justSaved = savedFor?.plan === plan && savedFor.scene === scene;

  /**
   * Writes the design into the project's row — every time it is asked: the save button and the
   * checkout share it. An explicit save, so a project still a draft becomes a saved one.
   */
  const saveOnce = async (): Promise<number> => {
    const { id } = await saveDesign({ draft: false });
    if (project.status === 'draft') project.setStatus('saved');
    setSavedFor({ plan, scene });
    return id;
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveOnce();
    } catch (e) {
      // The project's banner says what went wrong and offers the way out (`SaveProblemBanner`).
      useSaveProblems.getState().report('design', projectId, problemOf(e));
    } finally {
      setSaving(false);
    }
  };

  // The works a renovation does with no point on its plan: the total leaves them out, and says so.
  const gaps = missingTechnical(plan, { mode, homeState: homeState ?? undefined });
  const style = getStyle(styleId);
  const areaM2 = totalFloorAreaM2(plan);
  // From the budget on this page, not from the scene: the dialogue lists the product lines
  // above that are still ticked — doors, fittings and radiators with the rest.
  const designPart = designCheckoutPart(plan, cost, locale);
  // The calculation's half when this project has one that has been worked out — with the
  // edits made on its own summary, as that summary passes them, so the dialogue lists what the
  // stores will be sent for it.
  const calculated = calculator.projectId === projectId && !!calculator.homeState && calculator.rooms.length > 0 && calculator.calculated;
  const checkoutParts: CheckoutPart[] = [
    ...(calculated
      ? [
          calculatorCheckoutPart(
            {
              rooms: calculator.rooms,
              homeState: calculator.homeState!,
              picks: { selectedProducts: calculator.selectedProducts, selectedFurniture: calculator.selectedFurniture },
              // The calculation's board as its row has it: the plan and the fittings it is priced on.
              board: project.snapshot.calculatorBoard?.plan ?? null,
              electrical: project.snapshot.calculatorBoard?.electrical ?? [],
              edits: { excluded: calculator.excluded, quantities: calculator.quantities, choices: calculator.choices },
            },
            locale
          ),
        ]
      : []),
    ...(designPart ? [designPart] : []),
  ];
  const summary = budgetSummary(cost);

  // What the ticks came to. The lines themselves are all in `cost.lines`, the ticked-off
  // ones flagged where they stand; the second pricing is only for the difference, because a
  // product that is out can take its store's delivery with it and only the engine knows.
  const excludedLines = cost.lines.filter((l) => l.excluded).length;
  const changedLines = cost.lines.filter((l) => l.originalQty != null && !l.excluded).length;
  /** What the edits came to: negative when things were taken out, positive when more was ordered. */
  const editsDelta = fullCost ? Math.round((cost.grandTotal - fullCost.grandTotal) * 100) / 100 : 0;
  const sheetActions: SheetActions = {
    toggle: (line) => line.tick && toggleExcluded(line.tick, line.product?.productId),
    setMany: (lines, out) => setLinesExcluded(lines.filter((l) => l.tick).map((l) => ({ tick: l.tick!, productId: l.product?.productId })), out),
    setQuantity: (line, qty) => line.tick && setQuantity(line.tick, qty, line.originalQty ?? line.qty),
  };

  /** The 2D plan as a PDF: the board's own drawing at print resolution, on one A4 sheet. */
  const exportPlan = async () => {
    setExporting(true);
    setError(null);
    try {
      // The project's own name, now that every project has one.
      const title = project.name || t.design.title;
      await downloadPlanPdf(plan, `${title}-${new Date().toISOString().slice(0, 10)}`, {
        title,
        subtitle: `${styleLabel(t, styleId)} · ${new Date().toLocaleDateString('ka-GE', { timeZone: TIME_ZONE })}`,
        areaLabel: formatM2L(t, areaM2),
        roomsLabel: fill(t.build.roomCount, { n: plan.rooms.length }),
        unitM2: t.units.m2,
        unitM: t.units.m,
        items,
        electrical,
        furniture: true,
        itemLabel: (item) => archetypeLabel(item.kind, locale),
        notes: ruleNotes(t, locale, plan, items, electrical),
        notesTitle: t.design.rulesTitle,
        lighting: lightingSheet(t, locale, plan, items, electrical),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <DesignSteps current={7} />
      <div className="container py-10 md:py-14">
        <StepHeader
          step={designStepPosition(7, homeState, mode)}
          total={designStepCount(homeState, mode)}
          title={t.build.budgetTitle}
          subtitle={t.build.budgetSubtitle}
          meta={
            <>
              <span className="flex items-center gap-1">
                {style.swatches.slice(0, 4).map((hex) => (
                  <span key={hex} className="h-3 w-3 rounded-full border border-line" style={{ backgroundColor: hex }} />
                ))}
              </span>
              <span>{fill(t.build.roomCount, { n: plan.rooms.length })}</span>
              <span className="text-ink-faint">·</span>
              <span>{formatM2L(t, areaM2)}</span>
              <span className="text-ink-faint">·</span>
              <span>
                {items.filter((i) => i.product).length} {t.design.itemsInRoom}
              </span>
            </>
          }
          actions={
            <div className="no-print flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                {t.design.print}
              </Button>
              <Button type="button" variant="outline" onClick={exportPlan} disabled={exporting}>
                {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                {t.build.exportPlanPdf}
              </Button>
              <Button type="button" variant="outline" onClick={save} disabled={saving}>
                {justSaved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                {saving ? t.design.saving : justSaved ? t.design.savedTitle : t.design.saveDesign}
              </Button>
            </div>
          }
        />
        <StageBrief step={7} className="mt-6" />
        <p className="no-print mt-4 text-xs text-ink-muted">
          {t.build.sheetHint}
          <span className="mx-1.5 text-ink-faint">·</span>
          {excludedLines === 0 && changedLines === 0 ? t.build.editsNone : fill(t.build.editsCount, { out: excludedLines, changed: changedLines })}
        </p>

        {error && <p className="mt-6 rounded-xl bg-coral-soft px-4 py-3 text-sm font-medium text-danger">{error}</p>}

        {/* Materials + products + labour = the estimate; a renovation's contingency on top of its works. */}
        <div className={cn('mt-8 grid overflow-hidden rounded-2xl border border-line', cost.contingencyTotal > 0 ? 'sm:grid-cols-5' : 'sm:grid-cols-4')}>
          <Figure label={t.build.budgetMaterials} value={formatGEL(summary.materials)} />
          <Figure label={t.build.budgetProducts} value={formatGEL(summary.products)} />
          <Figure label={t.build.budgetLabour} value={formatGEL(summary.labour)} />
          {cost.contingencyTotal > 0 && <Figure label={t.summary.contingency} value={formatGEL(cost.contingencyTotal)} />}
          <Figure label={cost.contingencyTotal > 0 ? t.summary.grandTotalWithMargin : t.build.budgetTotal} value={formatGEL(summary.total + cost.contingencyTotal)} emphasis />
        </div>
        <p className="mt-3 text-xs text-ink-muted">{t.build.budgetEstimatedNote}</p>
        {gaps.length > 0 && (
          <div className="no-print mt-4 flex flex-wrap items-start gap-3 rounded-xl bg-sun-soft px-4 py-3 text-sm">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-ink">{fill(t.build.budgetMissingTitle, { what: gaps.map((gap) => ({ heating: t.build.secHeating, plumbing: t.build.secPlumbing, electrical_panel: t.build.tkPanel, boiler: t.build.tkBoiler })[gap]).join(', ') })}</p>
              <p className="mt-1 text-ink-muted">{t.build.budgetMissingBody}</p>
            </div>
            <Link href={designStepHref(projectId, 3)} className="font-semibold text-ink underline underline-offset-4">
              {t.build.budgetMissingAdd}
            </Link>
          </div>
        )}

        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-5">
            <BudgetSheet lines={cost.lines} actions={sheetActions} rounded />
          </div>

          {/* ---- totals ---- */}
          <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-2xl border border-line bg-bg-surface">
              <div className="border-b border-line px-4 py-3">
                <p className="eyebrow">{t.design.grandTotal}</p>
              </div>
              <div className="space-y-2 p-4 text-sm">
                <MoneyRow label={t.design.furnitureTotal} value={cost.furnitureTotal} />
                {cost.finishesTotal > 0 && <MoneyRow label={t.design.finishesTotal} value={cost.finishesTotal} />}
                {cost.openingsTotal > 0 && <MoneyRow label={t.build.secOpenings} value={cost.openingsTotal} />}
                {cost.technicalTotal > 0 && <MoneyRow label={`${t.build.secElectrical} · ${t.build.secPlumbing}`} value={cost.technicalTotal} />}
                {/* Whenever there is any, not only in a renovation: fitting a skirting board
                    somebody chose is labour in a design-only project too, and with the row
                    hidden the rows above no longer added up to the total under them. */}
                {(mode === 'full' || cost.materialsTotal > 0) && <MoneyRow label={t.design.materialsTotal} value={cost.materialsTotal} />}
                {(mode === 'full' || cost.labourTotal > 0) && <MoneyRow label={t.design.labourTotal} value={cost.labourTotal} />}
                <MoneyRow label={t.design.delivery} value={cost.deliveryTotal} />
                {/* What the ticks came to: the whole estimate, what was taken out, what is left. */}
                {fullCost && (
                  <div className="mt-3 space-y-1.5 border-t border-line pt-3">
                    <MoneyRow label={t.build.originalEstimate} value={fullCost.grandTotal} muted />
                    <div className={cn('flex items-baseline justify-between gap-3', editsDelta < 0 ? 'text-danger' : 'text-ink')}>
                      <span>{t.build.editsChange}</span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {editsDelta < 0 ? '−' : '+'}
                        {formatGEL(Math.abs(editsDelta))}
                      </span>
                    </div>
                    <button type="button" onClick={clearBudgetEdits} className="no-print text-xs font-medium text-ink-muted underline underline-offset-2 hover:text-ink">
                      {t.build.resetEdits}
                    </button>
                  </div>
                )}
                <div className="mt-3 flex items-baseline justify-between border-t-2 border-ink pt-3">
                  <span className="font-display">{fullCost ? t.build.orderTotal : t.design.grandTotal}</span>
                  <span className="mark font-display text-2xl tabular-nums text-ink">{formatGEL(cost.grandTotal)}</span>
                </div>
                {/* A renovation's unforeseen costs: a share of its works, not of what is bought — the calculator's rule. */}
                {cost.contingencyTotal > 0 && (
                  <div className="space-y-1.5">
                    <MoneyRow label={t.summary.contingency} value={cost.contingencyTotal} muted />
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold text-ink">{t.summary.grandTotalWithMargin}</span>
                      <span className="font-display text-xl tabular-nums text-ink">{formatGEL(cost.grandTotal + cost.contingencyTotal)}</span>
                    </div>
                  </div>
                )}
                {paid.design && (
                  <div className="mt-3 border-t border-line pt-3">
                    <FeePaidNote kind="design" payment={paid.design} />
                  </div>
                )}
              </div>
            </div>

            {cost.coverage.length > 0 && (
              <div className="rounded-2xl border border-line bg-bg-surface">
                <div className="border-b border-line px-4 py-3">
                  <p className="eyebrow">{t.build.m2ByMaterial}</p>
                </div>
                <ul className="space-y-1.5 p-4 text-sm">
                  {cost.coverage.map((c) => (
                    <li key={c.product.productId} className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-ink-soft">{localizedName(locale, c.product)}</span>
                      {/* A skirting board or a cornice is bought by the metre, not the square metre. */}
                      <span className="shrink-0 tabular-nums text-ink">{c.unit === 'linear_m' ? `${formatNumber(c.areaM2)} ${unitLabel(t, 'linear_m')}` : formatM2L(t, c.areaM2)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-2xl border border-line bg-bg-surface">
              <div className="border-b border-line px-4 py-3">
                <p className="eyebrow">{t.design.perRoomTitle}</p>
              </div>
              <div className="space-y-1.5 p-4 text-sm">
                {cost.perRoom.map((room) => (
                  <MoneyRow key={room.roomId} label={room.roomName} value={room.total} muted />
                ))}
              </div>
            </div>

            <Link href={designStepHref(projectId, 8)} className="flex h-12 items-center justify-center gap-2 rounded-full bg-mist-light text-sm font-semibold text-ink hover:bg-mist">
              <HardHat className="h-4 w-4" />
              {t.build.findWorkers}
            </Link>
          </div>
        </div>
      </div>

      <StepNav
        back={{ href: previousStepHref(projectId, 7, homeState, mode), label: previousStep(7, homeState, mode) === 3 ? t.design.step3 : t.design.backToStudio }}
        next={{ label: t.market.checkout, onClick: () => setCheckoutOpen(true), disabled: saving, icon: <ShoppingBag className="h-4 w-4" /> }}
      >
        <p className="text-sm text-ink-muted sm:text-right">
          {cost.contingencyTotal > 0 ? t.summary.grandTotalWithMargin : t.design.grandTotal} · <span className="font-display text-base text-ink">{formatGEL(cost.grandTotal + cost.contingencyTotal)}</span>
        </p>
      </StepNav>

      <CheckoutDialog open={checkoutOpen} onOpenChange={setCheckoutOpen} saveProject={saveOnce} projectId={projectId} parts={checkoutParts} onOrdered={() => project.setStatus('submitted')} />
    </>
  );
}
