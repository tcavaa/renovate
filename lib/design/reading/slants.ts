/**
 * Slanted walls of a read plan: a bay window's sides, a corner cut off (A36).
 *
 * The reader's grid knows only walls across and down, so a room is laid out with its corners
 * square and each slant then cuts the corner it stands across: the two walls meeting there are
 * shortened to the slant's ends — or go, when the slant takes all of one, as a bay's does its
 * side — and the slant is a wall between them.
 */

import type { Vec2, Wall } from '@/lib/design/types';

/** A slant is one when it runs at least this far both ways, metres: less is a wall drawn a little off. */
const MIN_RUN_M = 0.15;
/** How far a corner may be from where the slant says it is. */
const CORNER_REACH_M = 0.45;
/** A wall shorter than this beside a slant is the slant's own. */
const STUB_M = 0.2;

/** Whether a stretch runs at a slant: neither across nor down, by more than a hand's error. */
export function runsAtSlant(from: Vec2, to: Vec2): boolean {
  const dx = Math.abs(to.x - from.x);
  const dz = Math.abs(to.z - from.z);
  return Math.min(dx, dz) > MIN_RUN_M && Math.min(dx, dz) / Math.max(dx, dz) > 0.25;
}

const isAcross = (w: Wall) => Math.abs(w.a.z - w.b.z) < 1e-6;
const isDown = (w: Wall) => Math.abs(w.a.x - w.b.x) < 1e-6;
const same = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.z - q.z) < 1e-3;
const farEnd = (w: Wall, corner: Vec2) => (same(w.a, corner) ? w.b : w.a);

/** The corner a slant stands across, with the only two walls that meet there; null where none does or a third joins. */
function cornerFor(walls: Wall[], from: Vec2, to: Vec2): { corner: Vec2; across: Wall; down: Wall; onAcross: number; onDown: number } | null {
  let best: { corner: Vec2; across: Wall; down: Wall; onAcross: number; onDown: number; off: number } | null = null;
  // Square, the corner has one end's x and the other end's z.
  for (const [forX, forZ] of [[from, to], [to, from]]) {
    for (const across of walls.filter((w) => !w.separator && isAcross(w))) {
      for (const corner of [across.a, across.b]) {
        const off = Math.hypot(corner.x - forX.x, corner.z - forZ.z);
        if (off > CORNER_REACH_M || (best && off >= best.off)) continue;
        const meeting = walls.filter((w) => same(w.a, corner) || same(w.b, corner));
        const down = meeting.find((w) => w !== across && isDown(w) && !w.separator);
        if (meeting.length !== 2 || !down) continue;
        best = { corner, across, down, onAcross: forZ.x, onDown: forX.z, off };
      }
    }
  }
  return best;
}

/** The thickness most of the walls' length has. */
function usualThickness(walls: Wall[]): number | null {
  const solid = walls.filter((w) => !w.separator).map((w) => ({ t: w.thicknessM, l: Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) })).sort((p, q) => p.t - q.t);
  let left = solid.reduce((sum, w) => sum + w.l, 0) / 2;
  return solid.find((w) => (left -= w.l) <= 0)?.t ?? null;
}

/** `walls` with each slant's corner cut; a slant across no corner is left out. */
export function cutCorners(walls: Wall[], slants: Array<{ from: Vec2; to: Vec2 }>): Wall[] {
  let out = walls;
  // The thickness measured beside a slant is of a wall drawn square that is not there: the slant,
  // and a wall between two of them (a bay's front), are as thick as the plan's walls are.
  const usual = usualThickness(walls);
  const ends: Vec2[] = [];
  slants.forEach(({ from, to }, n) => {
    if (!runsAtSlant(from, to)) return;
    const at = cornerFor(out, from, to);
    if (!at) return;
    const { corner, across, down } = at;
    // Where the slant leaves each wall: within it, and all of it when hardly any would be left.
    const cut = (far: number, near: number, wanted: number) => {
      const toward = Math.sign(far - near);
      const length = Math.abs(far - near);
      const taken = (wanted - near) * toward;
      if (taken < MIN_RUN_M) return null;
      return taken > length - STUB_M ? far : wanted;
    };
    const x = cut(farEnd(across, corner).x, corner.x, at.onAcross);
    const z = cut(farEnd(down, corner).z, corner.z, at.onDown);
    if (x == null || z == null) return;
    const a = { x, z: corner.z };
    const b = { x: corner.x, z };
    const shortened = (w: Wall, end: Vec2): Wall[] => (same(farEnd(w, corner), end) ? [] : [same(w.a, corner) ? { ...w, a: end } : { ...w, b: end }]);
    out = [
      ...out.flatMap((w) => (w === across ? shortened(w, a) : w === down ? shortened(w, b) : [w])),
      { id: `slant-${n + 1}`, a, b, thicknessM: usual ?? across.thicknessM, origin: across.origin },
    ];
    ends.push(a, b);
  });
  const cut = (p: Vec2) => ends.some((e) => same(e, p));
  return out.map((w) => (usual != null && !w.id.startsWith('slant-') && cut(w.a) && cut(w.b) ? { ...w, thicknessM: usual } : w));
}
