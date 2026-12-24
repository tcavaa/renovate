/**
 * Rule-based furniture layout.
 *
 * Given a room polygon, its doors and windows, and the room program from `catalog.ts`, this
 * decides where every piece goes. It is deliberately not an optimiser and not a model: it is
 * the handful of rules an interior designer actually applies — the bed goes on the wall you
 * see when you walk in, the sofa goes on the longest wall, the coffee table sits a metre in
 * front of it, nothing blocks a door — plus a collision pass to keep it honest.
 *
 * Deterministic unless given an `rng` (`LayoutOptions.rng`, or a stream per room — `roomRng`):
 * generating a design passes freshly seeded ones, so the same plan generated twice is laid out
 * differently — a piece goes to another
 * of the walls or spots that score close to the best, the optional decor comes and goes. Without
 * one (adding a piece, the tests) the same plan always gives the same room, so a person who swaps
 * one product does not have the rest of the furniture jump around.
 *
 * Pure: no THREE, no React, no randomness but the `rng` handed in.
 */

import { effectiveSplit, lineCoordinate, partName, partRoom, studioParts } from '@/lib/design/plan/studio';
import type { RoomType } from '@/lib/calculator/types';
import { ROOM_PROGRAMS, type Archetype, type ProgramEntry } from '@/lib/design/products/catalog';
import { ON_LINE_M, polygonBounds, roomEdges } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom, Vec2 } from '@/lib/design/types';
import { anchorsFor } from '@/lib/design/technical/technical';
import { hangPendantSlots } from '@/lib/design/technical/ceilingLights';
import { BATH_PASSAGE_MIN_M, KITCHEN_CIRCULATION_M, roomSightBands, WC_SIDE_M, WET_ROOM_TYPES, type Quad } from '@/lib/design/rules/rules';
import { kitchenCornerFloor } from './kitchenCorner';
import type { Rng } from './random';
import type { Box, LayoutOptions, LayoutRelax, LayoutState, Pose, RuleContext } from './engine/types';
import { boxFor, clearanceBox, fridgeFronts, inflate, inTheWay } from './engine/geometry';
import { doorKeepouts, onDoorFloor, ownWindows } from './engine/openings';
import { BALCONY_PROGRAM, balconySeats, compacted, DECOR_SLOTS, OPTIONAL_DECOR, roomPiece, WET_FIXTURES } from './engine/program';
import { copyState, rngTape, rulesFrom, slotCounts } from './engine/trials';
import { wetLayout } from './engine/wetRoom';
import { kitchenLayout } from './engine/kitchenLadder';
import { bestDiningZone, bestZone, kitchenSides, lineZones } from './engine/diningZones';
import { HALL_WASHER_PASSAGE_M, passageBefore, WASHER_FALLBACK_ROOMS, washerWater } from './engine/washer';
import { additionalPiece, placeAdditional } from './engine/additional';
import { layoutBedroom } from './engine/bedroom';
import { layoutLounge, type LoungeTrial } from './engine/lounge';
import { resolvePose } from './engine/resolve';
import { ISLAND_CLEAR_M, seatCountFor } from './engine/tables';

export { wetRank } from './engine/wetRoom';
export { kitchenRank } from './engine/kitchenLadder';
export { ISLAND_CLEAR_M, DINING_CHAIR_TUCK_M, seatSlots } from './engine/tables';
export { kitchenSides, diningZones } from './engine/diningZones';
export { roomsForPiece } from './engine/washer';
export { programPiece } from './engine/program';
export { placeAdditional } from './engine/additional';
export { bedRungs } from './engine/bedroom';
export { loungeRungs } from './engine/lounge';
export type { LayoutOptions } from './engine/types';
export type { BedRung } from './engine/bedroom';
export type { LoungeRung } from './engine/lounge';
export { ARCHETYPES } from '@/lib/design/products/catalog';
export type { ProgramEntry } from '@/lib/design/products/catalog';

export function layoutPlan(rooms: PlanRoom[], given: LayoutOptions = {}): PlacedItem[] {
  const options = { ...given, bathrooms: given.bathrooms ?? rooms.filter((r) => r.type === 'bathroom').length, kitchenSide: given.kitchenSide ?? kitchenSides(rooms) };
  const placed = rooms.flatMap((room) => layoutRoom(room, options));
  // The washing machine is the bathroom's; when no bathroom has room for it, the hall's (by the
  // entrance, with the technical things), else the kitchen's — a studio's kitchen half is a
  // kitchen for this, as it is for everything else that is laid out — else the balcony's (Nini,
  // decision 3.6).
  if (!placed.some((p) => p.slot === 'washer') && rooms.some((r) => r.type === 'bathroom')) {
    // A hall its column would leave too narrow to walk through is asked last, after the balcony: the
    // flat keeps its machine there where nowhere else has room for one.
    let narrowHall: PlacedItem | null = null;
    for (const type of WASHER_FALLBACK_ROOMS) {
      const area = areasOfType(rooms, type, options).sort((a, b) => b.room.areaM2 - a.room.areaM2)[0];
      if (!area) continue;
      // On a balcony against a wall, never free in its way; and before its table and planters — the
      // flat's machine comes before them — the balcony laid again round it where it has no room left.
      if (type === 'balcony') {
        const relaid = balconyWithWasher(area.room, options);
        if (relaid) {
          placed.splice(0, placed.length, ...placed.filter((p) => p.roomId !== area.room.id), ...relaid);
          break;
        }
        continue;
      }
      // A kitchen whose run is short of a kitchen turns its corner once the flat is matched
      // (`fitKitchenCorners`): the machine stands against a wall off the floor that corner would
      // take, where the kitchen has such a wall — it stood 60 cm along the leg's wall and the
      // kitchen had no corner. Where it has none, the machine stands as it would with no corner
      // to keep (a flat keeps its washing machine).
      const whole = rooms.find((r) => r.id === area.room.id);
      const corner = whole ? kitchenCornerFloor(whole, placed) : [];
      const water = washerWater(area.room, placed, options);
      // A kitchen no run was laid in, with no pipe marked, has no water for it: the balcony's then.
      if (type === 'kitchen' && water.length === 0) continue;
      const washer: PlacedItem | null =
        // By its water, off the floor the fridge's door opens onto besides, where there is such a wall;
        // else not drawn to it — by the run it would stand in that door.
        additionalPiece(area.room, 'washer', placed, undefined, [...area.obstacles, ...corner, ...fridgeFronts(placed)], false, water) ??
        (corner.length > 0 ? additionalPiece(area.room, 'washer', placed, undefined, [...area.obstacles, ...corner], false) : null) ??
        additionalPiece(area.room, 'washer', placed, undefined, [...area.obstacles, ...fridgeFronts(placed)], false, water) ??
        // On any free floor, in the way — but not of a kitchen while a hall has a wall for it.
        (narrowHall ? null : placeAdditional(area.room, 'washer', placed, undefined, area.obstacles));
      if (!washer) continue;
      const machine: PlacedItem = { ...washer, id: `${area.room.id}-${area.idPrefix}washer-0` };
      if (type === 'hallway' && passageBefore(machine, area.room) < HALL_WASHER_PASSAGE_M) {
        narrowHall = machine;
        continue;
      }
      placed.push(machine);
      break;
    }
    if (narrowHall && !placed.some((p) => p.slot === 'washer')) placed.push(narrowHall);
  }
  return placed;
}

/**
 * The rooms of a type as the engine furnishes them: the rooms typed so, and the halves of studios
 * that are — each half a room of its own (`partRoom`), with the whole studio's door approaches
 * among what it may not stand on, as when the half is laid out (`layoutRoom`).
 */
function areasOfType(rooms: PlanRoom[], type: RoomType, options: LayoutOptions): Array<{ room: PlanRoom; obstacles: Box[]; idPrefix: string }> {
  return rooms.flatMap((room) => {
    const obstacles = options.obstacles?.[room.id] ?? [];
    const parts = studioParts(room);
    if (!parts) return room.type === type ? [{ room, obstacles, idPrefix: '' }] : [];
    const keepouts = options.respectDoorSwing === false ? [] : doorKeepouts(room, roomEdges(room.polygon));
    return parts.filter((part) => part.type === type).map((part) => ({ room: partRoom(room, part), obstacles: [...obstacles, ...keepouts], idPrefix: `${partName(part)}-` }));
  });
}

/**
 * A balcony laid out with the flat's washing machine (`layoutPlan`'s last resort): the machine
 * against a wall first, then the balcony's own program round it, from the balcony's own draw. Null
 * where no wall of it takes the machine.
 */
function balconyWithWasher(room: PlanRoom, given: LayoutOptions): PlacedItem[] | null {
  const options = given.roomRng ? { ...given, rng: given.roomRng(room.id), roomRng: undefined } : given;
  const program = [{ kind: 'washer', count: 1, minAreaM2: 0 }, ...BALCONY_PROGRAM];
  const items = layoutArea(room, options, '', roomSightBands(room).map((b) => b.quad), program);
  return items.some((i) => i.slot === 'washer') ? items : null;
}

export function layoutRoom(room: PlanRoom, given: LayoutOptions = {}): PlacedItem[] {
  // The room's own stream, where generation hands one per room — and a studio's half its own
  // (`partName`): a change in the kitchen half leaves the living half's draw as it was.
  const drawn = (part?: string) => (given.roomRng ? { ...given, rng: given.roomRng(room.id, part), roomRng: undefined } : given);
  // A studio is furnished part by part: the kitchen's program in the kitchen half, the living
  // room's in the other, each half a room of its own for the engine, with the windows and doors
  // on its walls (`partRoom`). The doors belong to the whole room, so their clear approach is kept
  // free in both halves; the line between them is open, not a wall — nothing stands against it,
  // runs along it or hangs on it.
  const parts = studioParts(room);
  if (parts) {
    const keepouts = given.respectDoorSwing === false ? [] : doorKeepouts(room, roomEdges(room.polygon));
    const obstacles = [...(given.obstacles?.[room.id] ?? []), ...keepouts];
    // The living half's side toward the kitchen half is the line between them: its table, where it has
    // one, stands toward it (`kitchenSide`).
    const at = lineCoordinate(room, effectiveSplit(room));
    const whole = polygonBounds(room.polygon);
    const studioLength = Math.max(whole.width, whole.depth);
    const axis = effectiveSplit(room).axis;
    const onLine = (p: Vec2) => Math.abs((axis === 'x' ? p.x : p.z) - at) < ON_LINE_M;
    // The kitchen half first: where it has no floor for the studio's table, the living half lays it,
    // toward the kitchen (decision 3.4: an island or a table in front of the kitchen).
    const laid: PlacedItem[][] = [[], []];
    for (const part of [...parts].sort((a, b) => Number(b.type === 'kitchen') - Number(a.type === 'kitchen'))) {
      const area = partRoom(room, part);
      const other = parts[1 - part.index];
      const kitchenAcross = part.type !== 'kitchen' && other.type === 'kitchen';
      const line = kitchenAcross ? roomEdges(area.polygon).filter((e) => onLine(e.a) && onLine(e.b)).map((e) => e.index) : [];
      const studioTable = kitchenAcross && !laid[other.index].some((i) => i.slot === 'dining_table' || i.slot === 'kitchen_island');
      const partOptions: LayoutOptions = { ...given, respectDoorSwing: false, obstacles: { ...given.obstacles, [room.id]: obstacles }, kitchenSide: { ...given.kitchenSide, [room.id]: line } };
      const bands = roomSightBands(room).map((b) => b.quad);
      // The table it lays stands in a zone along the line, kept from the sofa's group (`lineZones`).
      const zone = studioTable ? bestZone(layoutArea, area, partOptions, `${partName(part)}-`, bands, lineZones(area, line), { studioTable }, studioLength)?.zone : null;
      const { rng } = drawn(partName(part));
      laid[part.index] = layoutArea(area, { ...partOptions, rng, roomRng: undefined }, `${partName(part)}-`, bands, undefined, {
        ...(studioTable ? { studioTable } : {}),
        ...(zone ? { diningZone: zone } : {}),
      });
    }
    return [...laid[0], ...laid[1]];
  }
  // A living room with a dining table is laid out as two functions apart (decision 3.3): the zone for
  // its table chosen by laying the room out each way and scoring it whole (`diningZones`).
  const bands = roomSightBands(room).map((b) => b.quad);
  const best = room.type === 'living_room' ? bestDiningZone(layoutArea, room, given, bands) : null;
  return layoutArea(room, drawn(), '', bands, undefined, { ...(best?.zone ? { diningZone: best.zone } : {}), ...(best?.sofaKind ? { sofaKind: best.sofaKind } : {}) });
}

/**
 * A room (a studio's half) laid out by its program, its pendant then hung over what it lights
 * (`hangPendantSlots`: the dining table, the island, the coffee table, the bed — Nini, decision 10b),
 * whatever came after it in the program.
 */
function layoutArea(room: PlanRoom, options: LayoutOptions, idPrefix: string, doorBands: Quad[] = [], order?: ProgramEntry[], relax: LayoutRelax = {}): PlacedItem[] {
  return hangPendantSlots(room, layoutProgram(room, options, idPrefix, doorBands, order, relax));
}

function layoutProgram(room: PlanRoom, options: LayoutOptions, idPrefix: string, doorBands: Quad[] = [], order?: ProgramEntry[], relax: LayoutRelax = {}): PlacedItem[] {
  // A bathroom's or a toilet's fixtures are laid out in whichever of a few orders gives the best
  // room: the WC, then the most fixtures, each with a way past it. No one order serves every room —
  // the basin first gives a narrow bathroom its basin at the end, the shower first a square one its
  // corner, and either can leave a narrow room no place for the WC.
  // Where that room goes without an essential, a small bathroom's fallbacks (`wetLayout`).
  if (!order && WET_ROOM_TYPES.includes(room.type)) return wetLayout(layoutArea, room, options, idPrefix, doorBands);
  // A kitchen as it always was, and where it goes without a must-have, Nini's fallbacks (`kitchenLayout`).
  if (!order && room.type === 'kitchen') return kitchenLayout(layoutArea, room, options, idPrefix, doorBands);
  const program = order ?? (room.type === 'balcony' ? BALCONY_PROGRAM : ROOM_PROGRAMS[room.type]) ?? [];
  const edges = roomEdges(room.polygon);
  if (edges.length === 0) return [];

  const placed: PlacedItem[] = [];
  const occupied: Box[] = [];

  // Doors need a clear approach, so their swing area is occupied before anything is placed;
  // a column is simply in the way.
  if (options.respectDoorSwing !== false) {
    for (const box of doorKeepouts(room, edges)) occupied.push(box);
  }
  for (const box of options.obstacles?.[room.id] ?? []) occupied.push(box);
  if (relax.diningZone) occupied.push({ ...relax.diningZone, zone: true });
  const anchors = options.anchors?.[room.id];
  const kitchenSide = edges.filter((e) => options.kitchenSide?.[room.id]?.includes(e.index));

  let counter = 0;
  const nextId = (kind: string) => `${room.id}-${idPrefix}${kind}-${counter++}`;
  const passages: Box[] = [];
  const wet = WET_ROOM_TYPES.includes(room.type);

  // A small bathroom's smaller WC and compact basin, where its fallback has come to them (`WetFallback`).
  // A balcony's compact table, a kitchen's two-seat one where its fallback has come to it (`roomPiece`).
  const pieceOf = (entry: ProgramEntry) => compacted(roomPiece(entry, room, options, relax), relax);

  /** Stands a piece: its slot, and the floor it takes and keeps clear of what is laid after it. */
  const stand = (into: { placed: PlacedItem[]; occupied: Box[]; passages: Box[] }, archetype: Archetype, kind: string, pose: Pose, id: string) => {
    into.placed.push({
      id,
      roomId: room.id,
      slot: archetype.slot,
      kind,
      position: pose.position,
      rotation: pose.rotation,
      elevationM: pose.elevationM,
      size: pose.size,
      product: null,
      // A shower's slot is its tray and glass; the product (a column) stands at its back.
      ...(archetype.slot === 'shower' ? { areaM: { width: pose.size.width, depth: pose.size.depth } } : {}),
    });

    // A WC keeps its 40 cm either side of its centre (`WC_SIDE_M`): nothing placed after it stands there.
    if (!archetype.ghost) into.occupied.push(boxFor(archetype.slot === 'toilet' ? { ...pose, size: { ...pose.size, width: Math.max(pose.size.width, 2 * WC_SIDE_M + 0.02) } } : pose));
    // A fixture's free floor in a bathroom or a toilet: what comes after keeps out of it.
    if (wet && WET_FIXTURES.has(archetype.slot)) into.passages.push(clearanceBox(pose, BATH_PASSAGE_MIN_M));
    // The kitchen run's 1.2 m of working floor: the table and its chairs stand beyond it.
    if (archetype.slot === 'kitchen_run') into.occupied.push(clearanceBox(pose, KITCHEN_CIRCULATION_M));
    // An island's 1.2 m round it: nothing placed after it stands there (K-6).
    if (archetype.slot === 'kitchen_island') into.occupied.push(inflate(boxFor(pose), ISLAND_CLEAR_M - 0.01));
  };

  /**
   * For the piece of the program's entry `at`: where the piece stood against a wall off it next
   * would stand were it put at a pose — a sofa's TV unit, back to the wall the sofa faces. A dry
   * run of what the engine does next, by the pieces' own rules and tests: the coffee table off the
   * sofa, then the unit (inside the room, on no taken floor, 60 cm clear of the table, the window
   * rule), from what stands in `from`. Undefined for a piece nothing is stood against a wall off, and when what is laid
   * between the two is not laid off it as well — the dry run would not be what happens.
   */
  const screenAfter = (at: number, piece: { kind: string; archetype: Archetype }, from: LayoutState): RuleContext['screenFor'] => {
    const next: Array<{ kind: string; archetype: Archetype }> = [];
    for (const entry of program.slice(at + 1)) {
      const follower = pieceOf(entry);
      if (!follower) continue;
      const rule = follower.archetype.placement;
      if (rule.type !== 'relative' || rule.to !== piece.archetype.slot || entry.count !== 1 || follower.kind in OPTIONAL_DECOR) break;
      next.push(follower);
      if (rule.toWall) break;
    }
    const last = next[next.length - 1]?.archetype.placement;
    if (last?.type !== 'relative' || !last.toWall) return undefined;
    return (pose) => {
      const dry = copyState(from);
      stand(dry, piece.archetype, piece.kind, pose, 'dry-run');
      let found: Pose | null = null;
      for (const follower of next) {
        const rules = rulesFrom(dry, room, options, doorBands);
        found = resolvePose(follower.archetype, 0, room, edges, dry.placed, dry.occupied, { rules });
        if (found) stand(dry, follower.archetype, follower.kind, found, 'dry-run');
      }
      return found;
    };
  };

  /** The program's entries but `skip` into `into`, each by its rule, drawing from `rng`: what the room's loop always did. */
  const layRest = (into: LayoutState, skip: ReadonlySet<ProgramEntry> | null, rng: Rng | undefined, id: (kind: string) => string) => {
    for (const [at, entry] of program.entries()) {
      if (skip?.has(entry)) continue;
      const piece = pieceOf(entry);
      if (!piece) continue;
      const { kind, archetype } = piece;
      // A generated room varies its decor: a plant here, a print there, not every piece every time.
      if (rng && kind in OPTIONAL_DECOR && rng() > OPTIONAL_DECOR[kind]) continue;

      // A curtain or a blind at every window, not one a room (G-20).
      // A balcony's table seats two, or one where the balcony is narrow (`balconySeats`).
      const count =
        entry.count === 'fill'
          ? Math.min(seatCountFor(archetype, into.placed), room.type === 'balcony' ? balconySeats(room) : Infinity)
          : archetype.placement.type === 'window' ? ownWindows(room).length : entry.count;
      const screenFor = screenAfter(at, piece, into);

      for (let i = 0; i < count; i++) {
        const rules: RuleContext = { doorBands, entranceBands: options.entranceSight?.[room.id] ?? [], placed: into.placed, passages: into.passages, screenFor, kitchenSide };
        // The dining zone is the table's and its chairs': everything else keeps out of it.
        const dining = archetype.slot === 'dining_table' || archetype.slot === 'dining_chair';
        const open = relax.onDoorFloor && archetype.slot === 'toilet' ? onDoorFloor(into.occupied, room) : into.occupied;
        const taken = dining ? open.filter((b) => !b.zone) : open;
        const lay = (floor: Box[]) => resolvePose(archetype, i, room, edges, into.placed, inTheWay(floor, archetype.size.height), { anchors: anchorsFor(kind, anchors), rng, rules, relax });
        // The table off the floor a fridge's door opens onto where it has another spot.
        const fronts = archetype.slot === 'dining_table' ? fridgeFronts(into.placed) : [];
        const pose = (fronts.length > 0 ? lay([...taken, ...fronts]) : null) ?? lay(taken);
        // A ring of seats keeps going past a slot that hits a wall; anything else stops at the
        // first failure, because its second copy has no better chance than its first.
        if (!pose && entry.count === 'fill') continue;
        if (!pose) break;

        stand(into, archetype, kind, pose, id(kind));
      }
    }
  };

  // A living room's sofa, coffee table, TV unit and TV are laid out together, by its ladder
  // (`layoutLounge`). Where the first try — the room as it was always laid out — has its TV on a
  // wall (and a table before the sofa), that is the room; else each that may stand in for it is laid
  // out with the rest of the room, and the first that keeps every piece the first try's room had
  // (its TV unit for a TV on the wall, its coffee table for the console behind the sofa; not its
  // optional decor, `DECOR_SLOTS`) is taken —
  // else the first that gives the room the sofa or the TV it went without; else the first try's.
  // A room whose shape takes a corner sofa (`cornerSofaFits`) keeps it where its TV then stands on a
  // wall (as the room was always laid out, or by a fallback); else the room is laid with a three-seat. Each is laid with the same draws, so
  // the decor comes and goes alike.
  if (room.type === 'living_room') {
    const tape = options.rng ? rngTape(options.rng) : null;
    const furnished = (sofaKind?: string): { items: PlacedItem[]; corner: boolean; good: boolean } | null => {
      const draws = tape?.(0);
      const lounge = layoutLounge({ room, edges, program, pieceOf, options: { ...options, rng: draws }, doorBands, state: { placed, occupied, passages }, stand, sofaKind, screenAfter: (at, piece) => screenAfter(at, piece, { placed, occupied, passages }) });
      if (!lounge) return null;
      const after = draws?.position() ?? 0;
      const corner = lounge.first.steps[0]?.kind === 'sofa_corner';
      const layWith = (laid: LoungeTrial): PlacedItem[] => {
        const into: LayoutState = { placed: [...placed], occupied: [...occupied], passages: [...passages] };
        let n = counter;
        const id = (kind: string) => `${room.id}-${idPrefix}${kind}-${n++}`;
        for (const step of laid.steps) stand(into, step.archetype, step.kind, step.pose, id(step.kind));
        into.occupied.push(...laid.keep);
        layRest(into, lounge.entries, tape?.(after), id);
        return into.placed;
      };
      const first = layWith(lounge.first);
      if (lounge.first.good && lounge.first.table) return { items: first, corner, good: true };
      const had = slotCounts(first);
      let gains: { items: PlacedItem[]; good: boolean } | null = null;
      for (let laid = lounge.next(); laid; laid = lounge.next()) {
        const whole = layWith(laid);
        const has = slotCounts(whole);
        // The room's own pieces, not its optional decor: a TV on a real wall before a plant or a print.
        const kept = Object.entries(had).every(([slot, n]) => (has[slot] ?? 0) >= n || DECOR_SLOTS.has(slot) || (slot === 'tv_unit' && !lounge.first.good && (has.tv ?? 0) > 0) || (slot === 'coffee_table' && (has.console ?? 0) > 0));
        if (kept) return { items: whole, corner, good: laid.good };
        if (!gains && ((!had.sofa && has.sofa) || (!had.tv && has.tv))) gains = { items: whole, good: laid.good };
      }
      return { items: gains?.items ?? first, corner, good: gains?.good ?? lounge.first.good };
    };
    const laid = furnished(relax.sofaKind);
    if (laid) {
      if (!laid.corner || laid.good) return laid.items;
      return furnished('sofa_3seat')?.items ?? laid.items;
    }
  }

  // A bedroom's bed, nightstands and wardrobe are laid out together, by its ladder (`layoutBedroom`).
  const together = room.type === 'bedroom' ? layoutBedroom({ room, edges, program, pieceOf, options, doorBands, state: { placed, occupied, passages }, stand, nextId }) : null;
  layRest({ placed, occupied, passages }, together, options.rng, nextId);
  return placed;
}

/** Room types the studio knows how to furnish. */
export const FURNISHABLE_ROOM_TYPES = Object.keys(ROOM_PROGRAMS) as RoomType[];
