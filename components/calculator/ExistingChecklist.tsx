'use client';

import { EXISTING_KEYS, type ExistingKey } from '@/lib/design/plan/existing';
import { useT } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

/** One label per thing a flat can already have; the budget leaves each ticked one out. */
const EXISTING_LABEL = {
  floor: 'haveFloor',
  wall: 'haveWall',
  ceiling: 'haveCeiling',
  trim: 'haveTrim',
  openings: 'haveOpenings',
  electrical: 'haveElectrical',
  lighting: 'haveLighting',
  plumbing: 'havePlumbing',
  heating: 'haveHeating',
  climate: 'haveClimate',
} as const satisfies Record<ExistingKey, string>;

/**
 * What the flat already has, one tick each: a ticked thing is left out of the estimate with the
 * work of fitting it (`lib/design/plan/existing`). The calculator's materials and summary steps and
 * the studio's technical checks ask it with this same list, and it is kept on the plan of each.
 */
export function ExistingChecklist({ value, onChange }: { value: readonly ExistingKey[]; onChange: (next: ExistingKey[]) => void }) {
  const t = useT();
  return (
    <div className="rounded-xl border border-line bg-bg-surface p-3">
      <div className="flex justify-end gap-2 text-[11px]">
        <button type="button" onClick={() => onChange([...EXISTING_KEYS])} className="font-medium text-ink-soft hover:text-ink">
          {t.build.stageAll}
        </button>
        <span className="text-ink-faint">·</span>
        <button type="button" onClick={() => onChange([])} className="font-medium text-ink-soft hover:text-ink">
          {t.build.stageNone}
        </button>
      </div>
      <ul className="mt-1 grid gap-0.5 md:grid-cols-2">
        {EXISTING_KEYS.map((key) => {
          const checked = value.includes(key);
          return (
            <li key={key}>
              <label className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors', checked ? 'bg-lime-soft font-medium text-ink' : 'text-ink-soft hover:bg-mist-light')}>
                <input type="checkbox" checked={checked} onChange={() => onChange(checked ? value.filter((k) => k !== key) : [...value, key])} className="accent-ink" />
                {t.build[EXISTING_LABEL[key]]}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
