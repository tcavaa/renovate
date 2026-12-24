import { snapPoint, type SnapResult } from '@/lib/design/plan/drawing';
import type { Vec2 } from '@/lib/design/types';
import { SNAP_PX, type Board, type BoardRefs } from './board';

/** Metres on the sheet per CSS pixel, at the zoom the view has now. */
export const metresPerPx = (refs: Pick<BoardRefs, 'transformRef'>): number => 1 / refs.transformRef.current.scale;

/** `snapPoint` at the view's zoom: the 5 cm grid, 1 cm and any angle with Shift. */
export function snapOnBoard(board: Board, world: Vec2, anchor?: Vec2 | null, ignoreWallId?: string | null): SnapResult {
  const { walls } = board.elements;
  const { shiftHeld } = board.refs;
  return snapPoint(world, { walls, anchor, tolM: SNAP_PX * metresPerPx(board.refs), gridM: shiftHeld.current ? 0.01 : 0.05, ignoreWallId, free: shiftHeld.current });
}
