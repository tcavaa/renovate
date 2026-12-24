/** Plans of one room to generate in tests: the room `x`, W × D metres, with a hall under it (and, beside the hall, a bathroom unless the room is one). */
import { refreshRoom, roomEdges } from '@/lib/design/plan/planGeometry';
import { ensureWalls } from '@/lib/design/plan/walls';
import type { RoomType } from '../../lib/calculator/types';
import type { FloorPlan, Opening, PlanRoom, Vec2 } from '../../lib/design/types';

const rect = (x: number, z: number, w: number, d: number): Vec2[] => [{ x, z }, { x: x + w, z }, { x: x + w, z: z + d }, { x, z: z + d }];

export interface OneRoomOptions {
  /** Where the door into the hall is along the room's lower wall, 0–1; the middle by default. */
  door?: number;
  doorM?: number;
  swing?: Opening['swing'];
  /** A window in the wall across from the door. */
  window?: boolean;
}

export function oneRoomPlan(type: RoomType, w: number, d: number, options: OneRoomOptions = {}): FloorPlan {
  const wet = type === 'bathroom' || type === 'toilet';
  const make = (id: string, t: RoomType, polygon: Vec2[]): PlanRoom => refreshRoom({ id, type: t, name: id, polygon, heightM: 2.7, areaM2: 0, perimeterM: 0, openings: [] });
  const room = make('x', type, rect(0, 0, w, d));
  const hall = make('hall', 'hallway', rect(-1.5, d, w + 1.5, 1.4));
  const rooms = [room, hall];
  const open = (r: PlanRoom, at: Vec2, opening: Partial<Opening> & Pick<Opening, 'kind' | 'widthM'>) => {
    const edge = [...roomEdges(r.polygon)].sort((a, b) => off(a, at) - off(b, at))[0];
    const t = ((at.x - edge.a.x) * edge.dir.x + (at.z - edge.a.z) * edge.dir.z) / edge.length;
    r.openings.push({ id: `${r.id}-o${r.openings.length}`, roomId: r.id, wallIndex: edge.index, t, heightM: 2.05, sillM: 0, exterior: false, ...(opening.kind === 'door' ? { hinge: 'left', swing: 'in' } : {}), ...opening } as Opening);
  };
  const off = (edge: ReturnType<typeof roomEdges>[number], p: Vec2) => {
    const s = Math.min(edge.length, Math.max(0, (p.x - edge.a.x) * edge.dir.x + (p.z - edge.a.z) * edge.dir.z));
    return Math.hypot(edge.a.x + edge.dir.x * s - p.x, edge.a.z + edge.dir.z * s - p.z);
  };
  open(hall, { x: -1.5, z: d + 0.7 }, { kind: 'door', widthM: 0.9, exterior: true });
  open(room, { x: Math.min(w - 0.5, Math.max(0.5, (options.door ?? 0.5) * w)), z: d }, { kind: 'door', widthM: options.doorM ?? (wet ? 0.7 : 0.8), swing: options.swing ?? 'in' });
  if (options.window) open(room, { x: w / 2, z: 0 }, { kind: 'window', widthM: Math.min(1.4, w - 0.6), heightM: 1.4, sillM: 0.9, exterior: true });
  if (type !== 'bathroom') {
    const bath = make('bath', 'bathroom', rect(w, d, 2, 2.4));
    rooms.push(bath);
    open(bath, { x: w, z: d + 0.7 }, { kind: 'door', widthM: 0.7 });
  }
  return ensureWalls({ rooms, metresPerPixel: null, bounds: { width: w + 3.5, depth: d + 2.4 }, source: 'manual', imageUrl: null, wallThicknessM: 0.12, wallHeightM: 2.7 });
}
