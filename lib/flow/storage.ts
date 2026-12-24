/**
 * The browser storage the projects' caches live in (`store/projectScope`,
 * `lib/flow/projectSync`), and what happens when it is full.
 *
 * Every project keeps up to three caches (`renovate-calculator:<id>`,
 * `renovate-calculator-plan:<id>`, `renovate-design:<id>` — a design with its kept versions
 * runs to hundreds of kilobytes) and one line of bookkeeping per half
 * (`renovate-sync:<half>:<id>`). A full localStorage must never break the page: a store write
 * that does not fit first makes room by forgetting the caches that are only copies of the
 * server's — the ones opened longest ago first, never the project being written, never one
 * holding unsaved work — and when there is still no room, the store simply lives in memory:
 * the server copy, written by the autosave, stands.
 */

import type { PersistStorage, StateStorage, StorageValue } from 'zustand/middleware';
import { useSaveProblems } from '@/lib/flow/saveQueue';

export const CACHE_PREFIXES = ['renovate-calculator', 'renovate-calculator-plan', 'renovate-design'] as const;
export const SYNC_PREFIX = 'renovate-sync';

const CACHE_KEY = /^(renovate-calculator|renovate-calculator-plan|renovate-design):(\d+)$/;
const SYNC_KEY = /^renovate-sync:(calculator|design):(\d+)$/;

/** The project a storage key belongs to, or null. */
export function projectOfKey(key: string): number | null {
  const match = CACHE_KEY.exec(key) ?? SYNC_KEY.exec(key);
  return match ? Number(match[2]) : null;
}

interface SyncLine {
  dirty?: boolean;
  usedAt?: number;
}

function keys(): string[] {
  try {
    const all: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) all.push(key);
    }
    return all;
  } catch {
    return [];
  }
}

/** Every project with a cache or a line of bookkeeping in this browser. */
export function storedProjectIds(): number[] {
  const ids = new Set<number>();
  for (const key of keys()) {
    const id = projectOfKey(key);
    if (id != null) ids.add(id);
  }
  return [...ids];
}

function syncLine(half: 'calculator' | 'design', id: number): SyncLine | null {
  try {
    const raw = localStorage.getItem(`${SYNC_PREFIX}:${half}:${id}`);
    return raw ? (JSON.parse(raw) as SyncLine) : null;
  } catch {
    return null;
  }
}

/** Removes a project's caches and bookkeeping from storage (not its stores in memory). */
export function removeStoredProject(id: number): void {
  for (const prefix of CACHE_PREFIXES) safeLocalStorage.removeItem(`${prefix}:${id}`);
  for (const half of ['calculator', 'design'] as const) safeLocalStorage.removeItem(`${SYNC_PREFIX}:${half}:${id}`);
}

/** The stores in memory that hold a project (`store/projectScope` puts its own here as it makes them). */
const holders = new Set<(id: number) => void>();

/** `drop` is called with every project forgotten by `forgetStoredProjects`. */
export function onProjectForgotten(drop: (id: number) => void): void {
  holders.add(drop);
}

/**
 * Everything the projects left in this browser, storage and memory — on a change of account.
 * Here rather than in `projectSync`, which imports the stores and with them the design engine:
 * this runs on every page (`StoreOwnerGuard`), where no store may have been loaded at all.
 */
export function forgetStoredProjects(): void {
  for (const id of storedProjectIds()) {
    for (const drop of holders) drop(id);
    removeStoredProject(id);
  }
}

/** The projects whose caches hold nothing unsaved, opened longest ago first. */
export function cleanProjectsOldestFirst(except: number | null): number[] {
  return storedProjectIds()
    .filter((id) => id !== except)
    .map((id) => ({ id, calc: syncLine('calculator', id), design: syncLine('design', id) }))
    .filter(({ calc, design }) => !calc?.dirty && !design?.dirty)
    .sort((a, b) => Math.max(a.calc?.usedAt ?? 0, a.design?.usedAt ?? 0) - Math.max(b.calc?.usedAt ?? 0, b.design?.usedAt ?? 0))
    .map(({ id }) => id);
}

/** The half a cache key holds (the calculator's board belongs to the calculation). */
function halfOfKey(key: string): 'calculator' | 'design' | null {
  const match = CACHE_KEY.exec(key);
  if (!match) return null;
  return match[1] === 'renovate-design' ? 'design' : 'calculator';
}

/**
 * Says whether a project's copy is kept in this browser: a cache write that found no room at all
 * puts `no-local-copy` on the project's banner — the work is then only in this tab until a save
 * goes through (it used to go without a word) — and one that fits takes it off again.
 */
function reportLocalCopy(key: string, kept: boolean): void {
  const half = halfOfKey(key);
  const id = projectOfKey(key);
  if (!half || id == null) return;
  const problems = useSaveProblems.getState();
  const current = problems.problems[`${half}:${id}`];
  if (!kept && !current) problems.report(half, id, 'no-local-copy');
  else if (kept && current === 'no-local-copy') problems.report(half, id, null);
}

/** localStorage that never throws: a write that does not fit makes room first, and otherwise is skipped. */
export const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
      reportLocalCopy(name, true);
      return;
    } catch {
      // Full, most likely: make room below.
    }
    for (const id of cleanProjectsOldestFirst(projectOfKey(name))) {
      removeStoredProject(id);
      try {
        localStorage.setItem(name, value);
        reportLocalCopy(name, true);
        return;
      } catch {
        // Still no room: the next one.
      }
    }
    reportLocalCopy(name, false);
    // Nothing left to forget. The store lives in memory; the server's copy stands — and the
    // older copy this write was replacing goes, so the next opening is not taken in by it.
    try {
      localStorage.removeItem(name);
    } catch {
      // Nothing to remove.
    }
  },
  removeItem: (name) => {
    // A write still waiting (`debouncedStorage`) would bring back what is being removed.
    pending.delete(name);
    try {
      localStorage.removeItem(name);
    } catch {
      // Nothing to remove.
    }
  },
};

/**
 * The stores' writes that have not reached localStorage yet, by key: the latest state of each,
 * as an object — serialised only when it is written.
 */
const pending = new Map<string, StorageValue<unknown>>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** How long a store's writes gather before one goes out. */
export const PERSIST_DELAY_MS = 400;

/** Writes every waiting store state now. */
export function flushPendingWrites(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  const writes = [...pending];
  pending.clear();
  for (const [name, value] of writes) safeLocalStorage.setItem(name, JSON.stringify(value));
}

if (typeof window !== 'undefined') {
  // Leaving, reloading or hiding the page writes what is waiting: nothing is lost to the delay.
  window.addEventListener('pagehide', flushPendingWrites);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingWrites();
  });
}

/**
 * The stores' persistence (`persist`'s `storage`): writes gather for `PERSIST_DELAY_MS` and go
 * out as one, serialised then. `createJSONStorage` serialised the whole persisted state — the
 * plan, the furniture, the kept versions — on every `set`, selection and save status included:
 * about 8 ms at 50 items with twelve versions, 45 ms at 600, on the main thread, per click. A
 * read sees a write still waiting. The page hiding or unloading flushes (above).
 */
export function debouncedStorage<S>(): PersistStorage<S> {
  return {
    getItem: (name) => {
      if (pending.has(name)) return pending.get(name) as StorageValue<S>;
      const raw = safeLocalStorage.getItem(name) as string | null;
      if (!raw) return null;
      try {
        return JSON.parse(raw) as StorageValue<S>;
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      pending.set(name, value as StorageValue<unknown>);
      if (!flushTimer) flushTimer = setTimeout(flushPendingWrites, PERSIST_DELAY_MS);
    },
    removeItem: (name) => {
      safeLocalStorage.removeItem(name);
    },
  };
}
