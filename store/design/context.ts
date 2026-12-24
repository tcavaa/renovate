/** What every slice of the design store is given, and the ids they make. */

import type { StoreApi } from 'zustand';
import type { DesignStore } from './actions';
import type { DesignState } from './state';

export interface DesignContext {
  set: StoreApi<DesignStore>['setState'];
  get: StoreApi<DesignStore>['getState'];
  /** Applies a change after recording the present, so it can be undone; a recipe that returns null changes nothing. */
  commit: (recipe: (s: DesignStore) => Partial<DesignState> | null) => void;
}

export const uid = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
