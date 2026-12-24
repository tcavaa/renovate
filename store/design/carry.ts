/** A piece on the pointer: added from the catalogue or swapped, set down, given up. */

import { carryCompanions, carryRiders } from '@/lib/design/decor/housing';
import { reanchorDecor } from '@/lib/design/decor/resolve';
import { pushHistory } from '@/lib/design/history';
import { placeAdditional, roomsForPiece } from '@/lib/design/layout/autoLayout';
import { settleFitted, withFitted } from '@/lib/design/layout/fitted';
import { fitSwapped } from '@/lib/design/layout/manipulate';
import { polygonCentroid } from '@/lib/design/plan/planGeometry';
import { getArchetype } from '@/lib/design/products/catalog';
import { applySwap, rehung } from '@/lib/design/products/matcher';
import type { PlacedItem } from '@/lib/design/types';
import { beforeCarry, withoutCarry } from './carryState';
import { joinerFace, linkedDecor } from './joinery';
import type { CarryActions } from './actions';
import type { DesignContext } from './context';

export const carryActions = ({ set, get, commit }: DesignContext): CarryActions => ({
  beginAdd: (product, roomId, pickedFor = null) => {
    const { plan } = get();
    // Whatever is still riding on the pointer goes back: choosing a second tile off the
    // shelf is changing your mind about the first, not asking for both. Without this
    // the abandoned piece stayed wherever the automatic spot had put it, which looked
    // exactly like the shelf placing furniture by itself.
    const items = withoutCarry(get());
    const kind = product.model3dKind;
    const archetype = kind ? getArchetype(kind) : undefined;
    if (!plan || !kind || !archetype || !product.model3dUrl) return null;
    const size =
      product.widthCm && product.depthCm && product.heightCm
        ? { width: product.widthCm / 100, depth: product.depthCm / 100, height: product.heightCm / 100 }
        : archetype.size;
    // A free spot when there is one, so a click without moving already lands; otherwise
    // the middle of the room, shown red until the pointer carries it somewhere it fits.
    // For the whole flat, the rooms the piece belongs in are tried first and the first with space wins.
    const candidates = roomId ? plan.rooms.filter((r) => r.id === roomId) : roomsForPiece(kind, plan.rooms);
    if (candidates.length === 0) return null;
    let room = candidates[0];
    let found: PlacedItem | null = null;
    for (const candidate of candidates) {
      found = placeAdditional(candidate, kind, items, size);
      if (found) {
        room = candidate;
        break;
      }
    }
    const centre = polygonCentroid(room.polygon);
    const index = items.filter((i) => i.roomId === room.id && i.kind === kind).length;
    const extra: PlacedItem = found ?? {
      id: `${room.id}-${kind}-extra-${index}`,
      roomId: room.id,
      slot: archetype.slot,
      kind,
      position: centre,
      rotation: 0,
      elevationM: archetype.placement.type === 'ceiling' ? Math.max(0, room.heightM - size.height) : 0,
      size,
      product: null,
    };
    const id = `${extra.id}-${Date.now().toString(36)}`;
    const swapped = applySwap([...items, { ...extra, id }], id, product);
    // A calculator pick the flat had no place for, placed by hand: still the calculation's pick.
    const placed = pickedFor ? swapped.map((item) => (item.id === id ? { ...item, origin: 'calculator' as const, pickedFor } : item)) : swapped;
    // Not a step of history yet: a carry is one step, recorded when the piece is set down
    // (`finishCarry`), and none at all when Escape gives it up.
    set({ items: placed, selectedItemId: id, carryingItemId: id, carryRestore: null, selectedElement: null });
    return id;
  },

  /**
   * The piece on the pointer was set down. This is where the carry becomes a step of
   * history — one step, back to the flat as it was before the piece was picked off the
   * shelf or the swap was asked for, however many times it was turned on the way.
   */
  finishCarry: (catalog = []) =>
    set((s) => {
      if (!s.carryingItemId) return s;
      const done = { carryingItemId: null, carryRestore: null, history: pushHistory(s.history, beforeCarry(s)) };
      if (!s.plan) return done;
      // Where it was set down: what was built for it comes to it (a swap that rode on the
      // pointer), and a new piece is given what a generated one has (`lib/design/fitted`).
      // A piece that was picked up and carried (a swap that found no room) takes what rides on it.
      const carried = s.carryRestore?.id === s.carryingItemId ? carryRiders(carryCompanions(s.items, s.carryRestore), s.carryRestore) : s.items;
      const settled = settleFitted(linkedDecor(s), carried, s.plan.rooms);
      const fitted = withFitted(s.carryingItemId, s.plan.rooms, settled.items, settled.decor, s.styleId, joinerFace(s, catalog)) ?? settled;
      return { ...done, items: fitted.items, decor: fitted.decor };
    }),

  cancelCarry: () => {
    const state = get();
    if (!state.carryingItemId) return;
    // A piece that was added goes; a swap that found no room gives way to the piece it
    // was replacing, which stays selected — the person is back where they started.
    const restored = state.carryRestore?.id === state.carryingItemId;
    set({
      items: withoutCarry(state),
      selectedItemId: restored ? state.carryingItemId : state.selectedItemId === state.carryingItemId ? null : state.selectedItemId,
      carryingItemId: null,
      carryRestore: null,
    });
  },

  swapProduct: (itemId, product, options = {}) => {
    const state = get();
    const original = state.items.find((i) => i.id === itemId);
    const room = original && state.plan?.rooms.find((r) => r.id === original.roomId);
    if (!original || !room) return null;
    const others = withoutCarry(state);
    // A TV changes how it is put up with its product: on its stand onto the unit, flat onto the wall.
    const bare = applySwap([original], itemId, product)[0];
    const swapped = original.slot === 'tv' ? rehung(original, bare, product, others) : bare;
    // Where the old one stood — its back kept on the wall it stood against — if the new
    // one fits there (`fitSwapped`).
    const placed = fitSwapped(room, swapped, others, state.plan?.rooms);
    if (placed || !options.carry) {
      // No room and nobody to carry it (the 2D board): it goes in as it is, outlined red,
      // for the person to drag — which is what a swap always did.
      const next = placed ?? swapped;
      const items = others.map((i) => (i.id === itemId ? next : i));
      // Decor centred on the piece (tiles behind the kitchen run) follows it to its wall, and
      // so does what is built for it (a column round a wider machine).
      const fitted = state.plan ? settleFitted(reanchorDecor(linkedDecor(state), items, state.plan.rooms), items, state.plan.rooms) : { items, decor: state.decor };
      commit(() => ({ items: fitted.items, decor: fitted.decor, carryingItemId: null, carryRestore: null }));
      return 'swapped';
    }
    // It does not fit here: it rides on the pointer until it is set down somewhere it
    // does, and Escape brings the old piece back (`cancelCarry`). Before this a sofa
    // twice the size was simply stood through the television.
    set({ items: others.map((i) => (i.id === itemId ? swapped : i)), selectedItemId: itemId, selectedElement: null, carryingItemId: itemId, carryRestore: original });
    return 'carrying';
  },
});
