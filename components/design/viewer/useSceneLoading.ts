'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { loadProgress, subscribeLoadProgress } from '@/lib/design3d/loadProgress';

/**
 * The flats shown whole on this page (by `sceneKey`): a view of one opened again (from 2D, say)
 * finds its models cached and skips the screen. It was one flag for the page, so a second
 * project opened in the same tab skipped its loading screen and showed its flat half-built.
 */
const sceneShownWhole = new Set<unknown>();
/** Nothing more asked for in this long after the last file came in: the flat is all there. */
const SETTLE_MS = 300;
/** However slow the connection, the studio is not held behind the screen longer than this. */
const MAX_WAIT_MS = 45_000;
/**
 * Once the scene is built, the screen waits this long at most for the rest of the files: then
 * the flat is shown with the pieces still on their way as faint boxes (`buildPlacedItem`), each
 * dropping in as it lands. A first visit to a furnished flat is 5–15 MB of models; behind the
 * screen that was 25–30 s on a 1 MB/s line before anything could be done.
 */
const REVEAL_AFTER_BUILT_MS = 5_000;
const FADE_MS = 300;

/**
 * The loading screen's state: up from the moment the view mounts, through the first build of
 * the scene (`built`, called by `SceneContent` once everything in it has asked for its files)
 * and until every file asked for since has come in (or failed) and nothing new has been asked
 * for in `SETTLE_MS` — a bare door leaf asks for its casing only once it is in — or
 * `REVEAL_AFTER_BUILT_MS` has passed since the build. Then it fades.
 */
export function useSceneLoading(sceneKey: string | number): { phase: 'loading' | 'leaving' | 'ready'; done: number; total: number; built: () => void } {
  const [phase, setPhase] = useState<'loading' | 'leaving' | 'ready'>(() => (sceneShownWhole.has(sceneKey) ? 'ready' : 'loading'));
  const [isBuilt, setBuilt] = useState(false);
  const progress = useSyncExternalStore(subscribeLoadProgress, loadProgress, loadProgress);
  const [baseline] = useState(() => loadProgress().started);
  const built = useCallback(() => setBuilt(true), []);

  useEffect(() => {
    if (phase !== 'loading' || !isBuilt || progress.pending > 0) return;
    const settle = window.setTimeout(() => {
      sceneShownWhole.add(sceneKey);
      setPhase('leaving');
    }, SETTLE_MS);
    return () => window.clearTimeout(settle);
  }, [phase, isBuilt, progress.pending, progress.started, sceneKey]);

  useEffect(() => {
    if (phase !== 'loading' || !isBuilt) return;
    // Not marked as shown whole: a view of this flat opened again waits for what is still missing.
    const reveal = window.setTimeout(() => setPhase('leaving'), REVEAL_AFTER_BUILT_MS);
    return () => window.clearTimeout(reveal);
  }, [phase, isBuilt]);

  useEffect(() => {
    if (phase === 'leaving') {
      const fade = window.setTimeout(() => setPhase('ready'), FADE_MS);
      return () => window.clearTimeout(fade);
    }
    if (phase !== 'loading') return;
    const cap = window.setTimeout(() => setPhase('leaving'), MAX_WAIT_MS);
    return () => window.clearTimeout(cap);
  }, [phase]);

  const total = Math.max(0, progress.started - baseline);
  return { phase, done: Math.max(0, total - progress.pending), total, built };
}
