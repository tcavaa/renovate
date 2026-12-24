'use client';

import { create } from 'zustand';
import type { GoneProduct } from '@/lib/projects/goneProducts';

/** The half of a project a store, a save or a problem is about. */
export type ProjectHalf = 'calculator' | 'design';

/**
 * One write at a time per half of a project. The autosave, the summary's "save", the checkout,
 * a photo and a booking all save the same half; each save names the revision it was made from
 * (`store/projectSync`), so two in flight at once would have the second refused as out of
 * date by the first. They go out one after another instead, each reading the revision the one
 * before it left.
 */
const chains = new Map<string, Promise<unknown>>();

export function enqueueSave<T>(half: ProjectHalf, id: number, run: () => Promise<T>): Promise<T> {
  const key = `${half}:${id}`;
  const previous = chains.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(run);
  chains.set(key, next);
  return next;
}

/** An id for one save (`projects.calculator_save_id` / `design_save_id`). */
export function newSaveId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

/** The server refused a save made from an older revision: the half was saved elsewhere since. */
export class ProjectChangedError extends Error {
  constructor() {
    super('PROJECT_CHANGED');
    this.name = 'ProjectChangedError';
  }
}

/**
 * The server refused a save of the design because it is generating it right now (a job of the AI
 * designer, `lib/api/designJob`): the change stays in this browser, unsaved, and goes once the job
 * is over — then usually as a revision conflict, since the job wrote the design meanwhile.
 */
export class DesignGeneratingError extends Error {
  constructor() {
    super('DESIGN_GENERATING');
    this.name = 'DesignGeneratingError';
  }
}

/**
 * Why work is not safely stored: a save refused as out of date (`conflict`), or while the server
 * generates the design (`generating`), failed (`error`),
 * into a deleted project (`gone`), or
 * without a session (`signed-out` — it expired), a change the person's plan does not include
 * (`plan` — the server's studio locks, docs/subscriptions.md); or this browser could not keep its
 * own copy (`no-local-copy` — storage full: the work is only in this tab until a save goes through).
 */
export type SaveProblem = 'conflict' | 'generating' | 'error' | 'gone' | 'signed-out' | 'plan' | 'no-local-copy';

interface SaveProblemsState {
  /** By `<half>:<id>`: why the last save of that half did not go through. */
  problems: Record<string, SaveProblem>;
  report: (half: ProjectHalf, id: number, problem: SaveProblem | null) => void;
  /**
   * By `<half>:<id>`: products the last save kept though the catalogue has deleted them — in the
   * project at their last price, and never ordered. Saved work, so a notice and not a problem.
   */
  goneProducts: Record<string, GoneProduct[]>;
  /** The products the person was told about and closed the notice on, by project. */
  goneSeen: Record<number, number[]>;
  reportGone: (half: ProjectHalf, id: number, products: GoneProduct[]) => void;
  dismissGone: (id: number) => void;
}

/** The deleted products a project's two halves still use, each once. */
function goneIn(state: Pick<SaveProblemsState, 'goneProducts'>, id: number): GoneProduct[] {
  const both = [...(state.goneProducts[`calculator:${id}`] ?? []), ...(state.goneProducts[`design:${id}`] ?? [])];
  return [...new Map(both.map((p) => [p.productId, p])).values()];
}

/** Those the person has not been told about yet: a notice closed stays closed until another product goes. */
export function unseenGoneProducts(state: Pick<SaveProblemsState, 'goneProducts' | 'goneSeen'>, id: number): GoneProduct[] {
  const seen = state.goneSeen[id] ?? [];
  const gone = goneIn(state, id);
  return gone.some((p) => !seen.includes(p.productId)) ? gone : [];
}

/** What the project's banner (`ProjectGate`) says about saves that did not go through. Not persisted. */
export const useSaveProblems = create<SaveProblemsState>()((set) => ({
  problems: {},
  report: (half, id, problem) =>
    set((s) => {
      const key = `${half}:${id}`;
      if ((s.problems[key] ?? null) === problem) return s;
      const problems = { ...s.problems };
      if (problem) problems[key] = problem;
      else delete problems[key];
      return { problems };
    }),
  goneProducts: {},
  goneSeen: {},
  reportGone: (half, id, products) =>
    set((s) => {
      const key = `${half}:${id}`;
      const before = s.goneProducts[key] ?? [];
      if (before.length === products.length && before.every((p, i) => p.productId === products[i].productId)) return s;
      return { goneProducts: { ...s.goneProducts, [key]: products } };
    }),
  dismissGone: (id) => set((s) => ({ goneSeen: { ...s.goneSeen, [id]: goneIn(s, id).map((p) => p.productId) } })),
}));

/** Sorts a failed save into what the banner can say about it. */
export function problemOf(error: unknown): SaveProblem {
  if (error instanceof ProjectChangedError) return 'conflict';
  if (error instanceof DesignGeneratingError) return 'generating';
  // The project was deleted (in another tab, on another computer): there is nothing to save into.
  if (error instanceof Error && (error.message === 'PROJECT_NOT_FOUND' || error.message === 'no-project')) return 'gone';
  if (error instanceof Error && error.message === 'UNAUTHORIZED') return 'signed-out';
  if (error instanceof Error && error.message === 'PLAN_REQUIRED') return 'plan';
  return 'error';
}
