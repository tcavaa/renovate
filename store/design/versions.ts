/** Undo, redo and the kept versions of the flat. */

import { emptyHistory, pushHistory, redoHistory, undoHistory } from '@/lib/design/history';
import { MAX_VERSIONS } from '@/lib/validations/design.schema';
import type { DesignVersion, FloorPlan } from '@/lib/design/types';
import { beforeCarry, snapshotOf } from './carryState';
import { uid } from './context';
import type { VersionActions } from './actions';
import type { DesignContext } from './context';
import type { DesignState } from './state';

export const versionActions = ({ set, get }: DesignContext): VersionActions => ({
  undo: () =>
    set((s) => {
      const result = undoHistory(s.history, beforeCarry(s));
      if (!result) return s;
      return { ...result.snapshot, history: result.history, selectedItemId: null, selectedElement: null, carryingItemId: null, carryRestore: null };
    }),
  redo: () =>
    set((s) => {
      const result = redoHistory(s.history, beforeCarry(s));
      if (!result) return s;
      return { ...result.snapshot, history: result.history, selectedItemId: null, selectedElement: null, carryingItemId: null, carryRestore: null };
    }),

  ensureExistingVersion: (name) =>
    set((s) => {
      if (!s.versionsLoaded || !s.plan || s.versions.some((v) => v.kind === 'existing')) return s;
      // The baseline is the flat as the studio first found it — furniture, fittings,
      // finishes and all. It used to be taken when step 2 was left, which is before
      // anything has been laid out, so restoring it emptied the rooms.
      //
      // The undo history starts here too. Drawing a flat on step 2 is a long run of
      // undoable edits, and carrying it into the studio meant one Ctrl+Z too many
      // walked the walls back to the blank sheet.
      return { versions: capVersions([versionOf(s, name, 'existing'), ...s.versions]), versionsSerial: s.versionsSerial + 1, history: emptyHistory() };
    }),
  saveVersion: (name, kind = 'manual') => {
    if (!get().versionsLoaded) return '';
    const version = versionOf(get(), name, kind);
    set((s) => ({ versions: capVersions([...s.versions, version]), versionsSerial: s.versionsSerial + 1 }));
    return version.id;
  },
  restoreVersion: (versionId, keepCurrentAs) =>
    set((s) => {
      const version = s.versionsLoaded ? s.versions.find((v) => v.id === versionId) : null;
      if (!version) return s;
      // The present is kept as a version, unless it is already identical to one.
      const current = versionOf(s, keepCurrentAs, 'auto');
      const unchanged = s.versions.some((v) => JSON.stringify(v.plan) === JSON.stringify(current.plan) && JSON.stringify(v.scene) === JSON.stringify(current.scene));
      const versions = unchanged ? s.versions : capVersions([...s.versions, current]);
      return {
        versions,
        versionsSerial: s.versionsSerial + 1,
        plan: version.plan,
        items: version.scene.items,
        finishes: version.scene.finishes,
        electrical: version.scene.electrical ?? [],
        decor: version.scene.decor ?? [],
        styleId: version.scene.styleId,
        selectedItemId: null,
        selectedElement: null,
        carryingItemId: null,
        carryRestore: null,
        history: pushHistory(s.history, snapshotOf(s)),
      };
    }),
  renameVersion: (versionId, name) => set((s) => (s.versionsLoaded ? { versions: s.versions.map((v) => (v.id === versionId ? { ...v, name } : v)), versionsSerial: s.versionsSerial + 1 } : s)),
  deleteVersion: (versionId) => set((s) => (s.versionsLoaded ? { versions: s.versions.filter((v) => v.id !== versionId), versionsSerial: s.versionsSerial + 1 } : s)),
  receiveVersions: (projectId, versions) =>
    set((s) => (s.projectId !== projectId || s.versionsLoaded ? s : { versions: capVersions(versions), versionsLoaded: true })),
});

/**
 * The versions kept, at most `MAX_VERSIONS`: the newest — and always the baseline (`existing`,
 * version 01). Slicing the newest alone dropped the baseline at the thirteenth version, and
 * `ensureExistingVersion` then took a new one and wiped the undo history.
 */
export function capVersions(versions: DesignVersion[]): DesignVersion[] {
  if (versions.length <= MAX_VERSIONS) return versions;
  const baseline = versions.find((v) => v.kind === 'existing');
  if (!baseline) return versions.slice(-MAX_VERSIONS);
  return [baseline, ...versions.filter((v) => v !== baseline).slice(-(MAX_VERSIONS - 1))];
}

function versionOf(s: DesignState, name: string, kind: DesignVersion['kind']): DesignVersion {
  return {
    id: uid('v'),
    name,
    kind,
    createdAt: new Date().toISOString(),
    plan: s.plan as FloorPlan,
    scene: { styleId: s.styleId, mode: s.mode, budgetGel: s.budgetGel, items: s.items, finishes: s.finishes, electrical: s.electrical, decor: s.decor, styleProfile: s.styleProfile },
  };
}
