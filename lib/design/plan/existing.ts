/**
 * What the home already has, and so must not be paid for again.
 *
 * A green frame is a flat whose wiring, pipes, heating and doors are in. Pricing it from the
 * scene charged for all of it anyway, because the scene describes the *whole* flat and has no
 * way of knowing which parts of it were already standing when the person arrived.
 *
 * So the technical step asks. Each tick is one thing the flat already has, and the budget
 * leaves it out — the lines, the baskets and the totals alike, and the phase that would redo
 * it. A green frame starts with those four ticked, because that is what a green frame means;
 * every other condition starts with nothing ticked and the phases decide as before. The list is stored on the plan
 * (`plan.technical.existing`) so it travels with the project and is saved with it.
 */

import type { HomeState } from '@/lib/calculator/types';
import type { FloorPlan, SurfaceFinish } from '@/lib/design/types';

export const EXISTING_KEYS = ['floor', 'wall', 'ceiling', 'trim', 'openings', 'electrical', 'lighting', 'plumbing', 'heating', 'climate'] as const;
export type ExistingKey = (typeof EXISTING_KEYS)[number];

/** The finish surfaces each tick covers; the other keys cover budget sections instead. */
const SURFACES: Partial<Record<ExistingKey, Array<SurfaceFinish['surface']>>> = {
  floor: ['floor'],
  wall: ['wall'],
  ceiling: ['ceiling'],
  trim: ['skirting', 'cornice'],
};

/** The phases of the estimate (`lib/calculator/constants`) that would redo what the flat already has. */
export const PHASES_ALREADY_DONE: Partial<Record<ExistingKey, number[]>> = {
  electrical: [4],
  plumbing: [7],
  heating: [2],
  openings: [13],
  floor: [10, 11],
  wall: [6],
  ceiling: [12],
};

/**
 * What a flat in this condition already has, before the person says otherwise. A green frame,
 * as the renovation team defines it, is wired, plumbed and heated and has its doors — and
 * still needs its walls painted, its floors laid, its tiles and its ceiling.
 */
export function defaultExistingForHomeState(homeState: HomeState | null | undefined): ExistingKey[] {
  return homeState === 'green_frame' ? ['openings', 'electrical', 'plumbing', 'heating'] : [];
}

/** The ticks in force: the person's own list when they have made one, the default otherwise. */
export function effectiveExisting(plan: FloorPlan | null | undefined, homeState: HomeState | null | undefined): ExistingKey[] {
  const stored = plan?.technical?.existing;
  return stored ? (stored.filter((k) => (EXISTING_KEYS as readonly string[]).includes(k)) as ExistingKey[]) : defaultExistingForHomeState(homeState);
}

/** A reader over the ticks — the shape the pricing engine takes. */
export interface AlreadyHave {
  has: (key: ExistingKey) => boolean;
  /** True when a finish on this surface is already there and must not be charged for. */
  surface: (surface: SurfaceFinish['surface']) => boolean;
}

export function alreadyHave(keys: readonly string[] | null | undefined): AlreadyHave {
  const set = new Set(keys ?? []);
  return {
    has: (key) => set.has(key),
    surface: (surface) => EXISTING_KEYS.some((key) => set.has(key) && (SURFACES[key] ?? []).includes(surface)),
  };
}
