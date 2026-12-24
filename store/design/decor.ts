/** The custom wall decor and the joinery built for a piece of furniture. */

import { slotTakes } from '@/lib/design/decor/families';
import { cabinetAtExtent, carryHoused, freeExtent, isKitchenLeg } from '@/lib/design/decor/housing';
import { decorMaterialKind, isDecorMaterial } from '@/lib/design/decor/materials';
import { resizesFromMiddle } from '@/lib/design/decor/resize';
import { decorMaterialFrom, withPlacement } from '@/lib/design/decor/resolve';
import { decorContext } from '@/lib/design/designer/aiProposal';
import { withFitted } from '@/lib/design/layout/fitted';
import { WC_BOX_HALF_M, underCeiling } from '@/lib/design/rules/rules';
import type { DecorPiece } from '@/lib/design/types';
import { joinerFace, linkedDecor } from './joinery';
import type { DecorActions } from './actions';
import type { DesignContext } from './context';

export const decorActions = ({ commit }: DesignContext): DecorActions => ({
  setDecorMaterial: (id, slot, product) =>
    commit((s) => {
      const piece = s.decor.find((d) => d.id === id);
      if (!piece) return null;
      if (product && !(isDecorMaterial(product) && slotTakes(piece.family, slot, decorMaterialKind(product)))) return null;
      const { [slot]: current, ...rest } = piece.materials;
      // A new material keeps the colour the person gave the slot when it takes one too.
      const materials = product ? { ...rest, [slot]: decorMaterialFrom(product, current?.colorHex ?? null) } : rest;
      return { decor: s.decor.map((d) => (d.id === id ? { ...d, materials, origin: 'studio' as const } : d)) };
    }),
  setDecorColor: (id, slot, colorHex) =>
    commit((s) => {
      const piece = s.decor.find((d) => d.id === id);
      const material = piece?.materials[slot];
      if (!piece || !material || (colorHex && !material.specs?.tintable)) return null;
      const next = { ...material, colorHex: colorHex ?? null };
      return { decor: s.decor.map((d) => (d.id === id ? { ...d, materials: { ...d.materials, [slot]: next }, origin: 'studio' as const } : d)) };
    }),
  setDecorParams: (id, patch) =>
    commit((s) => {
      if (!s.decor.some((d) => d.id === id)) return null;
      // A WC's box to the ceiling runs as high as the room lets it; half height, to its shelf.
      const height = (d: DecorPiece) => (d.family === 'box' && patch.full !== undefined ? { height: { from: 0, to: patch.full ? 20 : WC_BOX_HALF_M } } : {});
      return { decor: s.decor.map((d) => (d.id === id ? { ...d, params: { ...d.params, ...patch }, ...height(d), origin: 'studio' as const } : d)) };
    }),
  setDecorExtent: (id, extent) => {
    let ok = false;
    commit((s) => {
      const piece = s.decor.find((d) => d.id === id);
      const room = piece && s.plan?.rooms.find((r) => r.id === piece.roomId);
      if (!piece || !room || piece.wallIndex == null || (piece.span.from === extent.span.from && piece.span.to === extent.span.to && piece.height.from === extent.height.from && piece.height.to === extent.height.to)) return null;
      // Joinery stops at the doors, the furniture and the other joinery, and is resized section by section.
      const decor = linkedDecor(s);
      const linked = decor.find((d) => d.id === id) ?? piece;
      const free = freeExtent(linked, extent, piece.wallIndex, room, s.items, decor, false);
      if (!free) return null;
      const next: DecorPiece = { ...cabinetAtExtent(linked, free, s.items), origin: 'studio' };
      ok = true;
      return { decor: decor.map((d) => (d.id === id ? next : d)), items: carryHoused(linked, next, s.items, s.plan!.rooms) };
    });
    return ok;
  },
  setDecorPlacement: (id, placement) => {
    let ok = false;
    commit((s) => {
      const piece = s.decor.find((d) => d.id === id);
      const room = piece && s.plan?.rooms.find((r) => r.id === piece.roomId);
      if (!piece || !room || !s.plan) return null;
      const next = withPlacement(piece, placement, underCeiling(room, s.plan), s.items, decorContext(s.plan, s.decor));
      if (!next) return null;
      ok = true;
      return { decor: s.decor.map((d) => (d.id === id ? next : d)) };
    });
    return ok;
  },
  moveDecor: (id, place) => {
    let ok = false;
    commit((s) => {
      const piece = s.decor.find((d) => d.id === id);
      // Its own room, or the room of the flat it was carried into.
      const room = piece && s.plan?.rooms.find((r) => r.id === (place.roomId ?? piece.roomId));
      if (!piece || !room || piece.wallIndex == null || isKitchenLeg(piece)) return null;
      const decor = linkedDecor(s);
      const linked = decor.find((d) => d.id === id) ?? piece;
      const free = freeExtent(linked, place, place.wallIndex, room, s.items, decor, true);
      if (!free) return null;
      if (room.id === piece.roomId && place.wallIndex === piece.wallIndex && free.span.from === piece.span.from && free.span.to === piece.span.to && free.height.from === piece.height.from && free.height.to === piece.height.to) return null;
      // Put somewhere by hand, a piece no longer follows the furniture it was centred on.
      const next: DecorPiece = { ...linked, roomId: room.id, wallIndex: place.wallIndex, span: { ...free.span }, height: { ...free.height }, origin: 'studio', ...(resizesFromMiddle(piece) && piece.anchor !== 'wc' && piece.anchor !== 'bath' && piece.anchor !== 'joinery' ? { anchor: 'wall' as const } : {}) };
      ok = true;
      return { decor: decor.map((d) => (d.id === id ? next : d)), items: carryHoused(linked, next, s.items, s.plan!.rooms) };
    });
    return ok;
  },
  removeDecor: (id) =>
    commit((s) => ({ decor: s.decor.filter((d) => d.id !== id), selectedElement: s.selectedElement?.kind === 'decor' && s.selectedElement.id === id ? null : s.selectedElement })),
  addFitted: (itemId, catalog = []) => {
    let ok = false;
    commit((s) => {
      if (!s.plan) return null;
      const fitted = withFitted(itemId, s.plan.rooms, s.items, s.decor, s.styleId, joinerFace(s, catalog), true);
      if (!fitted) return null;
      ok = true;
      return fitted;
    });
    return ok;
  },
});
