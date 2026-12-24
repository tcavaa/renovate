'use client';

/** The Technical section in the studio — its tray and a renovation's checks — both on the one state of `useStudioTechnical`. */

import { useRouter } from 'next/navigation';
import { TechnicalChecksDialog } from '@/components/design/TechnicalChecks';
import type { StudioView } from '@/components/design/StudioControls';
import { useT } from '@/lib/i18n/client';
import { technicalCheckHref } from '@/lib/design/steps';
import { TechnicalTray } from './Trays';
import type { useStudioTechnical } from './useStudioTechnical';

type Technical = ReturnType<typeof useStudioTechnical>;

export function StudioTechnicalTray({ technical, view, onView }: { technical: Technical; view: StudioView; onView: (view: StudioView) => void }) {
  const { projectId, technicalKind, setTechnicalKind, technicalArmed, setTechnicalArmed, technicalCounts, technicalHere, generateTechnical, setChecksOpen } = technical;
  return (
    <TechnicalTray
      kind={technicalKind}
      onKind={setTechnicalKind}
      armed={technicalArmed}
      onArm={(armed: boolean) => {
        setTechnicalArmed(armed);
        if (armed && view !== '2d') onView('2d');
      }}
      counts={technicalCounts}
      onAuto={generateTechnical}
      // The works are one of the technical checks: here for a renovation, on the technical step otherwise.
      onWorks={technicalHere ? () => setChecksOpen({ at: 'works', goingOn: false }) : undefined}
      stepHref={technicalCheckHref(projectId, 'works')}
    />
  );
}

export function StudioTechnicalChecks({ technical }: { technical: Technical }) {
  const t = useT();
  const router = useRouter();
  const { budgetHref, checksOpen, setChecksOpen } = technical;
  if (!checksOpen) return null;
  return (
    <TechnicalChecksDialog
      open
      onOpenChange={(open) => !open && setChecksOpen(null)}
      at={checksOpen.at}
      onAt={(at) => setChecksOpen((c) => (c ? { ...c, at } : c))}
      finish={
        checksOpen.goingOn
          ? {
              label: t.build.budgetTitle,
              onFinish: () => {
                setChecksOpen(null);
                router.push(budgetHref);
              },
            }
          : { label: t.build.checksFinish, onFinish: () => setChecksOpen(null) }
      }
    />
  );
}
