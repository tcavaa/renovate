/** What is picked out on the board and in the 3D view. */

import type { SelectionActions } from './actions';
import type { DesignContext } from './context';

export const selectionActions = ({ set }: DesignContext): SelectionActions => ({
  setFocusRoom: (focusRoomId) => set({ focusRoomId }),
  selectItem: (selectedItemId) => set((s) => ({ selectedItemId, selectedElement: selectedItemId ? null : s.selectedElement })),
  selectElement: (selectedElement) => set((s) => ({ selectedElement, selectedItemId: selectedElement ? null : s.selectedItemId })),
  selectRoomPart: (roomId, part) => set({ selectedRoomPart: part == null ? null : { roomId, part } }),
  setStructureLocked: (structureLocked) => set({ structureLocked }),
});
