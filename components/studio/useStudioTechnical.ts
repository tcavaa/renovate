'use client';

/**
 * The Technical section's state: the kind armed for the board, the points already placed, and a
 * renovation's checks — which the way to the budget waits for.
 */

import { useMemo, useState } from 'react';
import { useTechnicalChecks } from '@/components/design/TechnicalChecks';
import { nextStepHref, technicalComesFirst } from '@/lib/design/steps';
import type { TechnicalCheck } from '@/lib/design/technical/technical';
import type { TechnicalKind } from '@/lib/design/types';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { useProjectId } from '@/components/projects/ProjectGate';
import type { DesignActions, DesignStore } from '@/store/designStore';
import type { StudioCategory } from './BuildBar';

type Inputs = Pick<DesignStore, 'plan' | 'homeState' | 'mode'> & {
  projectId: ReturnType<typeof useProjectId>;
  products: CatalogProduct[];
  setCategory: (category: StudioCategory) => void;
  setTrayOpen: (open: boolean) => void;
  store: DesignActions;
};

export function useStudioTechnical({ plan, homeState, mode, projectId, products, setCategory, setTrayOpen, store }: Inputs) {
  const [technicalKind, setTechnicalKind] = useState<TechnicalKind>('water_supply');
  const [technicalArmed, setTechnicalArmed] = useState(false);
  /**
   * A renovation's technical checks, in the studio (`TechnicalChecksDialog`): opened by the
   * "budget" button while a check is still waiting (going on goes to the budget), or from the
   * Technical section's works button (finishing comes back to the studio).
   */
  const [checksOpen, setChecksOpen] = useState<{ at: TechnicalCheck; goingOn: boolean } | null>(null);
  const { unchecked: technicalUnchecked } = useTechnicalChecks();

  /** How many technical points of each kind stand on the plan, for the tray's tiles. */
  const technicalCounts = useMemo(() => {
    const counts: Partial<Record<TechnicalKind, number>> = {};
    for (const point of plan?.technical?.points ?? []) counts[point.kind] = (counts[point.kind] ?? 0) + 1;
    return counts;
  }, [plan]);

  // A renovation lays its technical points here, in the Technical section — and the budget
  // waits until its checks have been gone through: the "budget" button opens them on the first
  // still waiting, and going on from the last goes to the budget.
  const technicalHere = !technicalComesFirst(homeState, mode);
  const budgetHref = nextStepHref(projectId, 5, homeState, mode);
  const goToBudget = (event: React.MouseEvent) => {
    if (!technicalHere || technicalUnchecked.length === 0) return;
    event.preventDefault();
    setCategory('technical');
    setTrayOpen(true);
    setChecksOpen({ at: technicalUnchecked[0], goingOn: true });
  };
  // One press places the technical points and the radiators, and counts for the check.
  const generateTechnical = () => {
    store.placeTechnical(products);
    store.markTechnicalChecked(['auto']);
  };

  return { projectId, technicalKind, setTechnicalKind, technicalArmed, setTechnicalArmed, technicalCounts, technicalHere, budgetHref, goToBudget, generateTechnical, checksOpen, setChecksOpen };
}
