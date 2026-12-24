'use client';

import { useMemo } from 'react';
import { useT } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';

/** The flat's rooms beside the category rail, each with how many pieces stand in it: the whole flat, or one alone. */
export function StudioRooms({ rooms, items, focusRoomId, onFocus }: { rooms: PlanRoom[]; items: PlacedItem[]; focusRoomId: string | null; onFocus: (roomId: string | null) => void }) {
  const t = useT();
  const itemsPerRoom = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) counts.set(item.roomId, (counts.get(item.roomId) ?? 0) + 1);
    return counts;
  }, [items]);

  return (
    <div className="flex max-h-full w-[188px] flex-col gap-1 overflow-y-auto overscroll-contain rounded-2xl bg-bg-surface/95 p-2 shadow-glass backdrop-blur-xl" data-tour="rooms">
      <p className="px-2 pb-1 pt-1 text-[10px] font-bold uppercase tracking-wide text-ink-muted">{t.build.roomsInPlan}</p>
      <RoomRow label={t.design.wholeFlat} count={items.length} active={focusRoomId === null} onClick={() => onFocus(null)} />
      {rooms.map((room) => (
        <RoomRow key={room.id} label={room.name} count={itemsPerRoom.get(room.id) ?? 0} active={focusRoomId === room.id} onClick={() => onFocus(room.id)} />
      ))}
    </div>
  );
}

function RoomRow({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium transition-colors', active ? 'bg-lime font-bold text-ink' : 'text-ink-soft hover:bg-mist-light hover:text-ink')}
    >
      <span className="truncate">{label}</span>
      <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums', active ? 'bg-ink text-white' : 'bg-mist-light text-ink-muted')}>{count}</span>
    </button>
  );
}
