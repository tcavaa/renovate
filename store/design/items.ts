/** Furniture in place: added, moved, removed, locked, resized, copied. */

import { carryCompanions, carryRiders } from '@/lib/design/decor/housing';
import { placeAdditional } from '@/lib/design/layout/autoLayout';
import { settleFitted, withFitted } from '@/lib/design/layout/fitted';
import { isPlacementValid } from '@/lib/design/layout/manipulate';
import { resizedShower } from '@/lib/design/layout/shower';
import { applySwap } from '@/lib/design/products/matcher';
import { withItemVariant } from '@/lib/design/products/variants';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import { withoutCarry } from './carryState';
import { joinerFace, linkedDecor } from './joinery';
import type { ItemActions } from './actions';
import type { DesignContext } from './context';
import type { DesignState } from './state';

export const itemActions = ({ set, get, commit }: DesignContext): ItemActions => ({
  addItem: (product, roomId, catalog = []) => {
    const { plan, items } = get();
    const room = plan?.rooms.find((r) => r.id === roomId);
    const kind = product.model3dKind;
    if (!plan || !room || !kind || !product.model3dUrl) return null;
    const size =
      product.widthCm && product.depthCm && product.heightCm
        ? { width: product.widthCm / 100, depth: product.depthCm / 100, height: product.heightCm / 100 }
        : undefined;
    const extra = placeAdditional(room, kind, items, size);
    if (!extra) return null;
    const id = `${extra.id}-${Date.now().toString(36)}`;
    const placed = applySwap([...items, { ...extra, id }], id, product);
    // What a generated piece is given, a piece added by hand is too: a WC its box, a washing
    // machine its column, a basin its vanity, a shower its glass (`lib/design/fitted`).
    commit((s) => ({ ...(withFitted(id, plan.rooms, placed, s.decor, s.styleId, joinerFace(s, catalog)) ?? { items: placed }), selectedItemId: id, focusRoomId: s.focusRoomId ?? null }));
    return id;
  },

  placeItem: (itemId, position, rotation, roomId, elevationM) => {
    // A locked piece stays where it is, whoever asks (the 3D drag, a slider, a nudge).
    if (get().items.find((i) => i.id === itemId)?.locked) return;
    const place = (s: DesignState): Partial<DesignState> => ({
      items: s.items.map((item) => (item.id === itemId ? { ...item, position, rotation, roomId: roomId ?? item.roomId, elevationM: elevationM ?? item.elevationM } : item)),
    });
    // The piece on the pointer is turned and moved without a word to the history: the
    // whole carry is one step, recorded when it is set down (`finishCarry`).
    if (get().carryingItemId === itemId) set(place);
    // Set down, what is built for it goes with it: its column, its vanity, its box, its corner leg.
    else
      commit((s) => {
        const moved = place(s);
        const before = s.items.find((i) => i.id === itemId);
        // Its dryer, its tap, its mixer ride with it, and so does what stands on it (a TV on its unit).
        const items = moved.items && before ? carryRiders(carryCompanions(moved.items, before), before) : moved.items;
        return s.plan && items ? { ...moved, ...settleFitted(linkedDecor(s), items, s.plan.rooms) } : moved;
      });
  },

  removeItem: (itemId) =>
    commit((s) => {
      if (s.items.find((i) => i.id === itemId)?.locked) return null;
      const items = s.items.filter((i) => i.id !== itemId);
      // What was built for it goes with it: a column with no machine is nobody's cupboard.
      const fitted = s.plan ? settleFitted(linkedDecor(s), items, s.plan.rooms) : { items, decor: s.decor };
      return {
        items: fitted.items,
        decor: fitted.decor,
        selectedItemId: s.selectedItemId === itemId ? null : s.selectedItemId,
        selectedElement: s.selectedElement?.kind === 'decor' && !fitted.decor.some((d) => d.id === s.selectedElement!.id) ? null : s.selectedElement,
        // Deleting the piece on the pointer ends the carry; of a swap, neither sofa is left.
        ...(s.carryingItemId === itemId ? { carryingItemId: null, carryRestore: null } : {}),
      };
    }),

  mirrorItem: (itemId) => commit((s) => (s.items.find((i) => i.id === itemId)?.locked ? null : { items: s.items.map((i) => (i.id === itemId ? { ...i, mirrored: !i.mirrored, pinned: true } : i)) })),
  // Locking is an edit like any other: undo takes it back (it went around the history,
  // and an undo after it quietly unlocked the piece).
  lockItem: (itemId, locked) => commit((s) => ({ items: s.items.map((i) => (i.id === itemId ? { ...i, locked } : i)) })),

  setItemVariant: (itemId, product, variantId) => commit((s) => ({ items: s.items.map((i) => (i.id === itemId ? withItemVariant(i, product, variantId) : i)) })),

  setShowerSize: (itemId, change) => {
    const { items, plan } = get();
    const item = items.find((i) => i.id === itemId);
    const room = item && plan?.rooms.find((r) => r.id === item.roomId);
    const next = item && room ? resizedShower(item, room, change) : null;
    if (!next) return;
    commit((s) => ({ items: s.items.map((i) => (i.id === itemId ? { ...i, ...next } : i)) }));
  },

  duplicateItem: (itemId, options = {}) => {
    const state = get();
    const { plan } = state;
    // A piece still on the pointer goes back first, as a second pick off the shelf does.
    const items = withoutCarry(state);
    const source = items.find((i) => i.id === itemId);
    const room = source ? plan?.rooms.find((r) => r.id === source.roomId) : null;
    if (!source || !room) return null;
    const copy = besideCopy(room, source, items, plan?.rooms);
    if (!options.carry) {
      commit(() => ({ items: [...items, copy], selectedItemId: copy.id, carryingItemId: null, carryRestore: null }));
      return copy.id;
    }
    // In the hand, as a piece off the shelf is (`beginAdd`): the copy follows the pointer and
    // stays where it is set down. It used to be put down beside the original at once, which
    // looked like the studio placing furniture by itself. Not a step of history until it is
    // set down; Escape takes it away.
    set({ items: [...items, copy], selectedItemId: copy.id, selectedElement: null, carryingItemId: copy.id, carryRestore: null });
    return copy.id;
  },
  copyItem: (itemId) => set((s) => ({ clipboard: s.items.find((i) => i.id === itemId) ?? s.clipboard })),
  pasteItem: (roomId) => {
    const { clipboard, plan, items } = get();
    if (!clipboard || !plan) return null;
    const room = plan.rooms.find((r) => r.id === (roomId ?? clipboard.roomId)) ?? plan.rooms.find((r) => r.id === clipboard.roomId);
    if (!room) return null;
    const copy = besideCopy(room, { ...clipboard, roomId: room.id }, items, plan.rooms);
    commit(() => ({ items: [...items, copy], selectedItemId: copy.id }));
    return copy.id;
  },
});

/** A copy of an item beside the original, on free floor, or half a metre over when there is none. */
function besideCopy(room: PlanRoom, source: PlacedItem, items: PlacedItem[], rooms?: readonly PlanRoom[]): PlacedItem {
  const id = `${source.id}-copy-${Date.now().toString(36)}`;
  const spot = placeAdditional(room, source.kind, items, source.size);
  const base: PlacedItem = { ...source, id, roomId: room.id, pinned: true, origin: 'studio', locked: false };
  if (spot) return { ...base, position: spot.position, rotation: spot.rotation };
  const forward = { x: Math.sin(source.rotation), z: Math.cos(source.rotation) };
  const right = { x: forward.z, z: -forward.x };
  for (const step of [source.size.width + 0.1, -(source.size.width + 0.1), source.size.depth + 0.4]) {
    const candidate = { ...base, position: { x: source.position.x + right.x * step, z: source.position.z + right.z * step } };
    if (isPlacementValid(room, candidate, items, rooms)) return candidate;
  }
  return { ...base, position: { x: source.position.x + 0.5, z: source.position.z + 0.5 } };
}
