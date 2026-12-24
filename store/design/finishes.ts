/** Floors, walls and trims: whole rooms, single walls, painted patches and floor zones. */

import { paintCell, paintPatch, paintSpan } from '@/lib/design/finishes/paint';
import { defaultFinish, finishFromProduct, styleFinish, withStyleFinishes } from '@/lib/design/finishes/surfaces';
import { defaultTrim, hasTrims, isTrimSurface, trimFromProduct } from '@/lib/design/finishes/trims';
import { isBaseFinish } from '@/lib/design/finishes/zones';
import { openingWallArea } from '@/lib/design/plan/planGeometry';
import { round2 } from '@/lib/round';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { FinishZone, PlanRoom, SurfaceFinish } from '@/lib/design/types';
import type { FinishActions } from './actions';
import type { DesignContext } from './context';

export const finishActions = ({ set, get, commit }: DesignContext): FinishActions => ({
  setFinish: (roomIds, surface, product, catalog = []) =>
    commit((s) => {
      if (!s.plan) return null;
      const rooms = s.plan.rooms.filter((r) => roomIds.includes(r.id));
      // "The whole room" is the whole room. Whatever was painted on this surface before —
      // one wall, a metre-wide strip, a square metre, a zone of the floor — is painted
      // over with the rest, the way a roller goes over an accent. They used to stay on
      // top, so a room painted white kept its old stripes and nothing said why; the one
      // who wants the accent back has Ctrl+Z, or paints it again over the new colour.
      const next = s.finishes.filter((f) => !(f.surface === surface && roomIds.includes(f.roomId)));
      for (const room of rooms) {
        if (isTrimSurface(surface)) {
          if (hasTrims(room)) next.push(product ? trimFromProduct(room, surface, product) : defaultTrim(room, surface, s.styleId));
        }
        else next.push(product ? finishFromProduct(room, surface, product) : styleFinish(room, surface, s.styleId, catalog));
      }
      // A zone that was selected may be one of those just painted over.
      const zoneGone = s.selectedElement?.kind === 'zone' && !next.some((f) => f.zone?.id === s.selectedElement?.id);
      return { finishes: next, ...(zoneGone ? { selectedElement: null } : {}) };
    }),

  paintSurface: (target, product) =>
    commit((s) => {
      const room = s.plan?.rooms.find((r) => r.id === target.roomId);
      if (!room) return null;
      const finishes =
        target.surface === 'floor'
          ? paintCell(s.finishes, room, target.cell, product)
          : target.patch
            ? paintPatch(s.finishes, room, target.wallIndex, target.patch, product)
            : paintSpan(s.finishes, room, target.wallIndex, target.span, product);
      return finishes === s.finishes ? null : { finishes };
    }),

  clearPartialFinishes: (roomId, surface) =>
    commit((s) => {
      const finishes = s.finishes.filter((f) => !(f.roomId === roomId && f.surface === surface && !isBaseFinish(f)));
      return finishes.length === s.finishes.length ? null : { finishes, selectedElement: s.selectedElement?.kind === 'zone' ? null : s.selectedElement };
    }),

  setWallFinish: (roomId, wallIndex, product) =>
    commit((s) => {
      const room = s.plan?.rooms.find((r) => r.id === roomId);
      if (!room) return null;
      const next = s.finishes.filter((f) => !(f.roomId === roomId && f.surface === 'wall' && f.wallIndex === wallIndex));
      if (product) next.push({ ...finishFromProduct(room, 'wall', product), wallIndex, product: repriceWall(room, wallIndex, finishFromProduct(room, 'wall', product)) });
      return { finishes: next };
    }),

  addFinishZone: (roomId, zone, product) => {
    commit((s) => {
      const room = s.plan?.rooms.find((r) => r.id === roomId);
      if (!room) return null;
      const finish = product ? zoneFinish(room, zone, product) : { ...defaultFinish(room, 'floor', s.styleId), zone, origin: 'studio' as const };
      return { finishes: [...s.finishes, finish], selectedElement: { kind: 'zone', id: zone.id, roomId } };
    });
    return zone.id;
  },
  updateFinishZone: (roomId, zoneId, patch) =>
    commit((s) => {
      const room = s.plan?.rooms.find((r) => r.id === roomId);
      if (!room) return null;
      const current = s.finishes.find((f) => f.roomId === roomId && f.zone?.id === zoneId);
      if (!current) return null;
      const zone = patch.zone ?? current.zone!;
      if (patch.product === null) return { finishes: s.finishes.filter((f) => f !== current) };
      const product = patch.product ?? null;
      const next = product ? zoneFinish(room, zone, product) : { ...current, zone, product: current.product ? { ...current.product, qty: zoneArea(zone), totalPrice: round2(current.product.pricePerUnit * zoneArea(zone)) } : null };
      return { finishes: s.finishes.map((f) => (f === current ? next : f)) };
    }),
  removeFinishZone: (roomId, zoneId) => commit((s) => ({ finishes: s.finishes.filter((f) => !(f.roomId === roomId && f.zone?.id === zoneId)), selectedElement: s.selectedElement?.kind === 'zone' && s.selectedElement.id === zoneId ? null : s.selectedElement })),

  ensureFinishProducts: (catalog) => {
    const { plan, styleId, finishes } = get();
    if (!plan || catalog.length === 0) return;
    const next = withStyleFinishes(finishes, plan.rooms, styleId, catalog);
    if (next !== finishes) set({ finishes: next });
  },
});

function zoneArea(zone: FinishZone): number {
  let sum = 0;
  for (let i = 0; i < zone.polygon.length; i++) {
    const a = zone.polygon[i];
    const b = zone.polygon[(i + 1) % zone.polygon.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return Math.round(Math.abs(sum / 2) * 100) / 100;
}

function zoneFinish(room: PlanRoom, zone: FinishZone, product: CatalogProduct): SurfaceFinish {
  const base = finishFromProduct(room, 'floor', product);
  const qty = zoneArea(zone);
  return { ...base, zone, product: base.product ? { ...base.product, qty, totalPrice: round2(base.product.pricePerUnit * qty) } : null };
}

function repriceWall(room: PlanRoom, wallIndex: number, finish: SurfaceFinish): SurfaceFinish['product'] {
  if (!finish.product) return null;
  const edge = room.polygon.length > wallIndex ? { a: room.polygon[wallIndex], b: room.polygon[(wallIndex + 1) % room.polygon.length] } : null;
  const length = edge ? Math.hypot(edge.b.x - edge.a.x, edge.b.z - edge.a.z) : 0;
  const openings = room.openings.filter((o) => o.wallIndex === wallIndex).reduce((s, o) => s + openingWallArea(o, room.heightM), 0);
  const qty = Math.max(0.1, Math.round((length * room.heightM - openings) * 10) / 10);
  return { ...finish.product, qty, totalPrice: round2(finish.product.pricePerUnit * qty) };
}
