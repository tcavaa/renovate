'use client';

import { useMemo } from 'react';
import { pickStatuses } from '@/lib/design/layout/pickFit';
import type { DesignStore } from '@/store/designStore';
import type { PickRow } from './PicksPanel';

/**
 * The calculation's furniture picks and where each stands — in its room, moved to another of its
 * type, or not in the 3D (Nini's decision 13): the furniture panel lists them, and a pick left out
 * is said once over the canvas until the person looks.
 */
export function usePickRows({ calculatorPicks, pendingPicks, items, generation }: Pick<DesignStore, 'calculatorPicks' | 'pendingPicks' | 'items' | 'generation'>): PickRow[] {
  return useMemo<PickRow[]>(() => {
    if (!calculatorPicks || pendingPicks) return [];
    const rows: PickRow[] = pickStatuses(calculatorPicks.furniture, items, generation);
    // A pick for the whole flat (a WC from the materials catalogue) that no slot could take.
    (generation?.unplacedPicks ?? []).forEach((entry, i) => {
      if (entry.roomId === null && !items.some((item) => item.product?.productId === entry.productId)) rows.push({ index: rows.length + i, roomId: null, productId: entry.productId, state: 'unplaced', itemId: null, placedIn: null, reason: 'no_fit' });
    });
    return rows;
  }, [calculatorPicks, pendingPicks, items, generation]);
}
