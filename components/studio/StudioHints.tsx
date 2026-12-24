'use client';

import { AlertTriangle } from 'lucide-react';
import { useT } from '@/lib/i18n/client';
import type { ElectricalPoint, FloorPlan, PlacedItem } from '@/lib/design/types';
import { RuleWarnings } from './RuleWarnings';

/**
 * The hint and the tight-passage warning *float above* the tray rather than
 * stacking with it: in the column they pushed the tray down and ate a strip of
 * the canvas even when they said nothing new. Each tray carries its own hint
 * for the tool in hand, so this one only speaks for the states no tray can —
 * carrying a piece, walking, a fitting armed — and, in 2D, for the board: its
 * hint for the tool in hand stands here, over the sheet that runs under the tray,
 * folded or not.
 */
export function StudioHints({
  transientHint,
  boardHint,
  tight,
  picks,
  onOpenPicks,
  plan,
  items,
  electrical,
  roomId,
  onSelectItem,
}: {
  transientHint: string | null;
  boardHint: string | null;
  /** A piece in view stands in a tight passage. */
  tight: boolean;
  /** How many of the calculator's picks are left out or moved; null once the person has seen it. */
  picks: { unplaced: number; moved: number } | null;
  onOpenPicks: () => void;
  plan: FloorPlan;
  items: PlacedItem[];
  electrical: ElectricalPoint[];
  /** The room in focus, whose rule warnings are shown; null for the whole flat. */
  roomId: string | null;
  onSelectItem: (id: string) => void;
}) {
  const t = useT();
  return (
    <div className="pointer-events-none absolute bottom-full left-0 right-0 mb-1.5 hidden flex-col items-center gap-1 md:flex">
      {transientHint && <p className="max-w-full truncate rounded-full bg-ink px-3 py-1 text-[11px] font-medium text-white">{transientHint}</p>}
      {boardHint && <p className="max-w-full rounded-xl bg-ink px-3 py-1 text-center text-[11px] font-medium leading-snug text-white">{boardHint}</p>}
      {tight && (
        <p className="flex max-w-full items-center gap-1.5 rounded-full bg-sun px-2.5 py-0.5 text-[10px] font-bold text-ink">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="truncate">{t.design.tightPassageHint}</span>
        </p>
      )}
      {/* Calculator picks left out of the 3D, or moved to another room: once, until the person opens the list. */}
      {picks && (picks.unplaced > 0 || picks.moved > 0) && (
        <button
          type="button"
          onClick={onOpenPicks}
          className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full bg-sun px-2.5 py-0.5 text-[10px] font-bold text-ink"
        >
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="truncate">{picks.unplaced > 0 ? t.design.picksNotice.replace('{n}', String(picks.unplaced)) : t.design.picksMovedNotice.replace('{n}', String(picks.moved))}</span>
        </button>
      )}
      {/* The design rules' warnings for the room in focus (or the flat): a WC facing the door, a bed squeezed, a radiator blocked… */}
      <RuleWarnings plan={plan} items={items} electrical={electrical} roomId={roomId} onSelectItem={onSelectItem} />
    </div>
  );
}
