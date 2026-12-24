/**
 * The interior design and building rules the app follows, in one place: the owner's brief
 * (technical rules, layout rules, practical sizes — docs/design-studio/design-rules.md) as
 * named numbers, each with the range it came from, and where a kitchen run's sink, hob and
 * appliances are taken to stand.
 *
 * The fittings (`electrical.ts`), the technical points (`autoTechnical.ts`, `technical.ts`),
 * the radiators (`radiators.ts`) and the checks (`ruleChecks.ts`) read their numbers from here,
 * so a rule is changed once. A leaf module — plan geometry and types only — so any of them can
 * import it.
 */

import { boxInPolygon, isOpenEdge, isPassage, pointOnEdge, roomEdges, wallEdges, type PlanEdge } from '@/lib/design/plan/planGeometry';
import { doorFloor, QUAD_TOUCH_M, quadsOverlap as outlinesOverlap, turnedQuad, wallBehind, type DoorFloor, type Quad } from '@/lib/design/layout/pieceGeometry';
import type { Opening, PlacedItem, PlanRoom, SlotKind, StyleId, TechnicalPoint, Vec2 } from '@/lib/design/types';

// ---------------------------------------------------------------------------
// Sockets and switches
// ---------------------------------------------------------------------------

/** A general socket: 30–45 cm. */
export const SOCKET_M = 0.45;
/** Beside a bed with no nightstand on that side: 30–45 cm. */
export const BEDSIDE_LOW_SOCKET_M = 0.35;
/** Beside a nightstand: just above its top, kept within 45–75 cm. */
export const NIGHTSTAND_SOCKET_ABOVE_M = 0.1;
export const NIGHTSTAND_SOCKET_RANGE_M = { min: 0.45, max: 0.75 } as const;
/** The worktop: 90 cm. Its sockets 10–20 cm above it, 100–110 cm — at 90 they would be hidden behind the counter. */
export const KITCHEN_WORKTOP_M = 0.9;
export const KITCHEN_SOCKET_M = 1.05;
/** Behind an appliance in the base units (dishwasher, oven, the hob's ignition). */
export const APPLIANCE_SOCKET_M = 0.3;
/** The fridge's: low, 30–50 cm. */
export const FRIDGE_SOCKET_M = 0.4;
/** The cooker hood's: high, 200–230 cm. */
export const HOOD_SOCKET_M = 2.15;
/** The under-cabinet LED's driver, inside the wall cabinets. */
export const CABINET_LIGHT_SOCKET_M = 1.7;
/** High sockets either side of a TV wall (a sound bar, a lamp on a shelf). */
export const HIGH_SOCKET_M = 1.7;
/** The TV's: 100–120 cm, behind the set. */
export const TV_SOCKET_M = 1.1;
/** A desk's: just above the desktop. */
export const DESK_SOCKET_ABOVE_M = 0.1;
/** Switches: 90–110 cm. */
export const SWITCH_M = 1.05;
/** A switch by the bed, part of a two-way pair with the door's. */
export const BEDSIDE_SWITCH_M = 0.9;
/**
 * From the edge of the opening to the switch's centre, on the handle side: the frame takes
 * about 5 cm, which leaves the 15–20 cm from the frame the brief asks for.
 */
export const SWITCH_FROM_OPENING_M = 0.2;
/** A hallway this long or longer is switched from both ends (two-way). */
export const TWO_WAY_CORRIDOR_M = 4;

// ---------------------------------------------------------------------------
// Heating
// ---------------------------------------------------------------------------

/** A radiator's bottom: 10–12 cm off the floor. */
export const RADIATOR_FLOOR_GAP_M = 0.12;
/** Its top: about 10 cm below the window's sill. */
export const RADIATOR_SILL_GAP_M = 0.1;
/** Its back: 3–5 cm off the wall. */
export const RADIATOR_WALL_GAP_M = 0.04;
/** How far in front of a radiator furniture is kept away (beyond the radiator's own depth). */
export const RADIATOR_KEEP_CLEAR_M = 0.3;
/**
 * A bathroom's heater is a wall-hung heated towel rail (the owner, 29 Oct 2026), not a radiator
 * under the window: 48 × 120 cm, its bottom 60 cm off the floor so the towels hang clear of it.
 */
export const TOWEL_RAIL_WIDTH_M = 0.48;
export const TOWEL_RAIL_HEIGHT_M = 1.2;
export const TOWEL_RAIL_DEPTH_M = 0.075;
export const TOWEL_RAIL_BOTTOM_M = 0.6;
/** The rooms whose heater is a towel rail. */
export const TOWEL_RAIL_ROOMS: Array<PlanRoom['type']> = ['bathroom'];

/** Room left at each end of a radiator when it is hung beside a window rather than under it. */
export const RADIATOR_BESIDE_WINDOW_M = 0.15;

/**
 * Where automatic placement hangs the flat's one boiler, in this order (the owner, 29 Oct 2026):
 * in the hall by the entrance, in the cupboard with the technical things (`BOILER_HALL_*`); when
 * the hall has no room for that cupboard, on the balcony, enclosed in one; with no balcony, in the
 * bathroom — never in the shower or beside the bath (`BOILER_WET_CLEAR_M`). A flat with none of
 * these keeps the old order: a utility room, the kitchen, a studio. On the balcony and after it an
 * outside wall is preferred, where the flue can leave; elsewhere the flue is checked
 * (`boiler_not_exterior` says so).
 */
export const BOILER_ROOMS: Array<PlanRoom['type']> = ['hallway', 'balcony', 'bathroom', 'storage', 'kitchen', 'studio'];
/** A hall takes the boiler's cupboard when it is this wide (60 cm of cupboard, 80 of passage)… */
export const BOILER_HALL_MIN_WIDTH_M = 1.4;
/** …and has a stretch of wall this long clear of doors and windows. */
export const BOILER_CUPBOARD_M = 0.8;
/** No boiler within this of a shower or a bath. */
export const BOILER_WET_CLEAR_M = 0.6;
/** Its ventilated cabinet: the boiler's size and 10 cm all round, no deeper than 60 cm. */
export const BOILER_CABINET_CLEARANCE_M = 0.1;
export const BOILER_CABINET_MAX_DEPTH_M = 0.6;
/** A boiler's size when its product does not say: a wall-hung combi. */
export const BOILER_DEFAULT_SIZE_M = { width: 0.42, depth: 0.34, height: 0.72 } as const;

// ---------------------------------------------------------------------------
// Water (წყალმომარაგება): cold in blue, hot in red, a point per pipe at every fixture
// ---------------------------------------------------------------------------

/** What each fixture is fed: cold, and hot too where somebody washes under it. */
export interface WaterNeed {
  hot: boolean;
  /** The height the pipes come out of the wall for it. */
  elevationM: number;
}

/**
 * The brief's sanitary plan: a basin, a kitchen sink, a shower, a bath (and a bidet, which the
 * app has no piece for yet) take cold and hot; a WC, a washing machine and a dishwasher cold only.
 * The heights are the usual outlets: under a basin, behind a WC's cistern, a shower's and a
 * bath's mixer, a washing machine's tap above it.
 */
export const WATER_NEEDS: Partial<Record<SlotKind, WaterNeed>> = {
  sink: { hot: true, elevationM: 0.55 },
  shower: { hot: true, elevationM: 1.0 },
  bathtub: { hot: true, elevationM: 0.75 },
  toilet: { hot: false, elevationM: 0.2 },
  washer: { hot: false, elevationM: 0.9 },
};
/** A kitchen run's sink and dishwasher (`kitchenRunZones`). */
export const KITCHEN_SINK_WATER: WaterNeed = { hot: true, elevationM: 0.5 };
/** The pieces fed cold water: every fixture of `WATER_NEEDS`, and a kitchen run (its sink and dishwasher). */
export const COLD_WATER_SLOTS: readonly SlotKind[] = [...(Object.keys(WATER_NEEDS) as SlotKind[]), 'kitchen_run'];
/** The pieces fed hot water too: the fixtures somebody washes under, and a kitchen run's sink. */
export const HOT_WATER_SLOTS: readonly SlotKind[] = [...(Object.keys(WATER_NEEDS) as SlotKind[]).filter((slot) => WATER_NEEDS[slot]!.hot), 'kitchen_run'];
export const DISHWASHER_WATER: WaterNeed = { hot: false, elevationM: 0.3 };
/** A boiler takes cold in and gives hot out, under it. */
export const BOILER_PIPES_BELOW_M = 0.15;
/**
 * The two pipes of a pair, apart along the wall: a mixer's inlets are 15 cm apart. Hot is on the
 * left, cold on the right, as one stands facing the wall.
 */
export const WATER_PAIR_SPACING_M = 0.15;
/** A point already within this of where one would go, and within this of its height, counts as that one. */
export const WATER_POINT_REACH_M = 0.5;
export const WATER_HEIGHT_REACH_M = 0.2;

/**
 * The sewer point stands for the plumbing shaft: the WC, the kitchen's sink and the washing
 * machine go close to it (short pipes, a fall that drains). Further than this, a warning.
 */
export const SHAFT_MAX_DISTANCE_M = 2;
export const SHAFT_FIXTURES: SlotKind[] = ['toilet', 'washer', 'kitchen_run'];

// ---------------------------------------------------------------------------
// Light
// ---------------------------------------------------------------------------

/** Living areas and bedrooms at 2700–3000 K; the kitchen and the workspace at 3500–4000 K. */
/**
 * The owner's lighting notes (29 Oct 2026). A hallway has a light every 3 m or nearer, evenly down
 * its middle; a kitchen's main light is a row of spots over the working floor, one every 90 cm of
 * the run, 10 cm in front of the worktop's edge — apart from the pendant over the table and the
 * light under the wall cabinets; an industrial bedroom's main light is a track of cylinder spots.
 */
export const HALL_LIGHT_SPACING_M = 3;
export const KITCHEN_SPOT_SPACING_M = 0.9;
export const KITCHEN_SPOT_AHEAD_M = 0.1;
export const TRACK_SPOTS = 3;
export const TRACK_SPOT_SPACING_M = 0.7;
/** A bathroom's or a toilet's spots: at least three, one a metre or nearer (the rulebook, WC-3). */
export const WET_ROOM_SPOTS = 3;
export const WET_SPOT_SPACING_M = 1;

/**
 * The ceiling laid out as one (Nini, 23 Nov 2026, decision 10b; `lib/design/technical/ceilingLights.ts`). A
 * pendant hangs centred over what it lights — the dining table, the kitchen island, the coffee table,
 * the bed's middle. One pendant is a large one, `PENDANT_LARGE_M` across; over a long dining table
 * or island, two small ones (`PENDANT_SMALL_M`) from `PENDANT_PAIR_FROM_M` and three from
 * `PENDANT_TRIO_FROM_M`, in a line down its length, each the same distance from its neighbour as
 * the end ones from half that to the table's ends. 1.4 m is where a table seats six rather than
 * four: a table for four reads as one place, under one lamp; two lamps over 1.4 m hang 70 cm apart
 * and three over 1.8 m 60 cm apart — the 60–75 cm lighting designers space a row of shades at, each
 * end shade 30–35 cm in from the table's end, inside the seats. Round shades only
 * (`PENDANT_ROUND_RATIO`): a linear chandelier or a beam of bulbs is neither.
 */
export const PENDANT_LARGE_M = { min: 0.45, max: 1 } as const;
export const PENDANT_SMALL_M = { min: 0.12, max: 0.4 } as const;
export const PENDANT_ROUND_RATIO = 1.5;
export const PENDANT_PAIR_FROM_M = 1.4;
export const PENDANT_TRIO_FROM_M = 1.8;
/** The gap a hung piece keeps over what is under it once matched, where its archetype names none (a pendant over a bed). */
export const MATCHED_ABOVE_GAP_M = 0.12;
/**
 * The lowest a hanging lamp comes: 1.9 m, clear of a head, or 1.45 m over a dining table or an
 * island, where nobody walks. A bed standing taller than 1.9 m less that gap (a four-poster) has no
 * lamp over it: the lamp hangs in the middle of the room.
 */
export const PENDANT_BOTTOM_M = 1.9;
export const PENDANT_OVER_TABLE_BOTTOM_M = 1.45;
/**
 * A spot never shines into a pendant's shade: it keeps `SPOT_PENDANT_GAP_M` clear of the shade's
 * edge — moved, never dropped. Spots laid again round a pendant stay `SPOT_WALL_GAP_M` off the walls
 * and `SPOT_MIN_SPACING_M` from each other (40 cm: closer, two downlights read as one). A kitchen's
 * row moved whole off the lamps over an island goes no further than `SPOT_ROW_SHIFT_M`, so it still
 * lights the working floor.
 */
export const SPOT_PENDANT_GAP_M = 0.3;
export const SPOT_WALL_GAP_M = 0.3;
export const SPOT_MIN_SPACING_M = 0.4;
export const SPOT_ROW_SHIFT_M = 0.6;

export const WARM_LIGHT_K = { min: 2700, max: 3000 } as const;
export const NEUTRAL_LIGHT_K = { min: 3500, max: 4000 } as const;

/** The colour temperature a room is lit at, and the range a lamp for it should be in. */
export function roomLightK(type: PlanRoom['type']): { k: number; min: number; max: number } {
  if (type === 'kitchen' || type === 'office') return { k: 3800, ...NEUTRAL_LIGHT_K };
  // A bathroom is not in the brief; a mirror is lit for the face, a little cooler than a bedroom.
  if (WET_ROOM_TYPES.includes(type)) return { k: 3500, min: 3000, max: 4000 };
  return { k: 2850, ...WARM_LIGHT_K };
}

/** A light's colour for its temperature, as the 3D view draws a lamp's glow and its light. */
export function kelvinHex(k: number): string {
  if (k <= 2800) return '#FFD3A3';
  if (k <= 3100) return '#FFDCB4';
  if (k <= 3600) return '#FFE8CC';
  if (k <= 4200) return '#FFF1DF';
  return '#F6F7FF';
}

// ---------------------------------------------------------------------------
// Ceilings
// ---------------------------------------------------------------------------

/** A suspended plasterboard (gypsum) ceiling costs about 10 cm of height; a stretch one 2–3 cm. */
export const GYPSUM_CEILING_DROP_M = 0.1;
export const STRETCH_CEILING_DROP_M = 0.03;
/** An LED cove: the lowered edge 10–15 cm under the ceiling, 10–20 cm off the wall, the strip 5 cm back from the edge. */
export const COVE_DROP_M = 0.12;
export const COVE_GAP_M = 0.15;
export const COVE_STRIP_BACK_M = 0.05;
/** Curtains hang from just under the ceiling, to make the room look taller. */
export const CURTAIN_UNDER_CEILING_M = 0.03;

/**
 * Windows by style (the owner's notes): roller blinds in a Modern or an Industrial flat, and over a
 * kitchen's or a bathroom's window whatever the style; full-length curtains in the others.
 */
export const BLIND_STYLES: readonly StyleId[] = ['modern', 'industrial'];
export const BLIND_ROOMS: ReadonlyArray<PlanRoom['type']> = ['kitchen', 'bathroom', 'toilet'];
/** A roller blind's cassette sits this far over the window's head, and it is this much wider than the window each side. */
export const BLIND_OVER_HEAD_M = 0.1;
export const BLIND_OVERLAP_M = 0.05;
/** How far a curtain reaches past each side of its window where nothing stands beside it (`fitCurtains` draws it in where something does). */
export const CURTAIN_OVERLAP_M = 0.225;
/** How far a blind is shown let down: a third of the window, so the room keeps its daylight and the blind reads as one. */
export const BLIND_LOWERED = 0.35;

/** A window's dressing: the program's curtain as a roller blind where the owner wants blinds, else as curtains. */
export function windowDressing(kind: string, roomType: PlanRoom['type'], styleId?: StyleId | null): string {
  if (kind !== 'curtain' && kind !== 'blind') return kind;
  return BLIND_ROOMS.includes(roomType) || (!!styleId && BLIND_STYLES.includes(styleId)) ? 'blind' : 'curtain';
}

/** Rooms no new ceiling is hung in. */
const NO_FALSE_CEILING: Array<PlanRoom['type']> = ['balcony'];

/** The height from the floor to the ceiling one sees: the slab's, less the new ceiling's drop. */
export function ceilingHeightM(room: Pick<PlanRoom, 'heightM' | 'type'>, plan?: { technical?: { ceilingDropM?: number } } | null): number {
  const drop = NO_FALSE_CEILING.includes(room.type) ? 0 : plan?.technical?.ceilingDropM ?? 0;
  return Math.round((room.heightM - drop) * 1000) / 1000;
}

/** The room as it is under its ceiling — its `heightM` the ceiling's — for code that measures up to the ceiling (the decor). */
export function underCeiling<R extends Pick<PlanRoom, 'heightM' | 'type'>>(room: R, plan?: { technical?: { ceilingDropM?: number } } | null): R {
  const height = ceilingHeightM(room, plan);
  return height === room.heightM ? room : { ...room, heightM: height };
}

// ---------------------------------------------------------------------------
// Doors and passages
// ---------------------------------------------------------------------------

/** A room's door: 80–90 cm; a bathroom's or toilet's at least 70 cm. */
export const ROOM_DOOR_MIN_M = 0.8;
export const WET_DOOR_MIN_M = 0.7;
/**
 * The design's wet rooms — a bathroom and a toilet: a narrower door, the mirror over the basin, wet
 * finishes only (`isWetRoomType`). A table of its own: today it has the members of the calculator's
 * `BATH_ROOM_TYPES` (the rooms it tiles and prepares as a bathroom), but that is the calculator's
 * tiling and may change without moving these. Not the calculator's rooms with water
 * (`WATER_ROOM_TYPES`, a calculator room's `isWetRoom` flag), which take the kitchen in too.
 */
export const WET_ROOM_TYPES: ReadonlyArray<PlanRoom['type']> = ['bathroom', 'toilet'];

/** The flat's own front door, when the app adds one. */
export const ENTRANCE_DOOR_M = 0.9;

/** The narrowest a door into a room of this type should be — and the width the app gives a new one. */
export function minDoorWidthM(type: PlanRoom['type']): number {
  return WET_ROOM_TYPES.includes(type) ? WET_DOOR_MIN_M : ROOM_DOOR_MIN_M;
}

/** A new door between two rooms: the narrower room's minimum (70 cm into a bathroom, 80 cm otherwise); to the outside, the entrance's. */
export function doorWidthFor(type: PlanRoom['type'], other: PlanRoom['type'] | null): number {
  return other === null ? ENTRANCE_DOOR_M : Math.min(minDoorWidthM(type), minDoorWidthM(other));
}

/**
 * A door's clear floor — the floor kept free in front of a door or an archway, in the room it is
 * measured in (the owner's decision 12, 23 Nov 2026): a bathroom or a toilet 70 cm deep and the
 * door's own width; every other room 90 cm deep and the door's width with 10 cm either side; an
 * archway 55 cm deep. A door between a hall and a bathroom keeps 70 cm on the bathroom's side and
 * 90 cm on the hall's. In a bathroom or a toilet a door that swings into it keeps its leaf's sweep
 * free besides — its width across, its width deep — where that reaches past the 70 cm (a 75 or
 * 80 cm door): the owner's 70 cm is "where the door still opens". Elsewhere a single leaf wider
 * than the 90 cm (up to `SINGLE_LEAF_MAX_M`) keeps its sweep too; a wider door is a double door,
 * kept to the 90 cm (the app's swing check still reads its whole width). One rule for the
 * layout engine (`doorKeepouts`), the later passes, the matcher and the whole-flat check
 * (`inDoorway`) and the joinery (`cornerClearance`, `freeStretch`). The app's door-swing check
 * (`doorSwings`) and a tight passage (`tightSpots`) test other things and keep their own measures.
 */
export const DOOR_FLOOR_DEPTH_M = 0.9;
export const WET_DOOR_FLOOR_DEPTH_M = 0.7;
export const ARCHWAY_FLOOR_DEPTH_M = 0.55;
/** Past either side of the door, outside a bathroom or toilet. */
export const DOOR_FLOOR_SIDE_M = 0.1;
/** The widest door of one leaf, metres: a wider one is a double door, each half sweeping less than the 90 cm. */
export const SINGLE_LEAF_MAX_M = 1.2;

/** A rectangle of a door's clear floor: `widthAlong` across the opening (centred on it, metres along its wall), `depth` into the room. */
export interface DoorClearRect {
  widthAlong: number;
  depth: number;
}

/**
 * The clear floor in front of an opening, in a room of `roomType`, as one or two rectangles
 * centred on it: the zone, and the leaf's sweep of a door that swings into the room where it reaches deeper,
 * but for a double door outside a bathroom or toilet (a door swinging `out` swings into the other room).
 */
export function doorClearFloor(roomType: PlanRoom['type'], opening: Pick<Opening, 'kind' | 'widthM' | 'swing'>): DoorClearRect[] {
  const wet = WET_ROOM_TYPES.includes(roomType);
  const depth = opening.kind === 'archway' ? ARCHWAY_FLOOR_DEPTH_M : wet ? WET_DOOR_FLOOR_DEPTH_M : DOOR_FLOOR_DEPTH_M;
  const zone = { widthAlong: opening.widthM + (wet ? 0 : 2 * DOOR_FLOOR_SIDE_M), depth };
  const single = wet || opening.widthM <= SINGLE_LEAF_MAX_M + 1e-6;
  const leaf = opening.kind === 'door' && single && opening.swing !== 'out' && opening.widthM > depth ? [{ widthAlong: opening.widthM, depth: opening.widthM }] : [];
  return [zone, ...leaf];
}

/** The clear floor in front of `opening` on `edge`, inside a room of `roomType`: `doorFloor` for each of `doorClearFloor`'s rectangles. */
export function doorZones(edge: Pick<PlanEdge, 'a' | 'b' | 'dir' | 'inward'>, opening: Pick<Opening, 'kind' | 'widthM' | 't' | 'swing'>, roomType: PlanRoom['type']): DoorFloor[] {
  return doorClearFloor(roomType, opening).map(({ widthAlong, depth }) => doorFloor(edge, opening.t, widthAlong, 0, depth));
}

/**
 * The pieces a room is for that may stand on a door's clear floor where the room would otherwise go
 * without them (decision 12's last clause: "a layout that passes those three is not refused for the
 * zone alone"): a toilet's or a bathroom's WC, a bedroom's bed. They still keep the door's swing, the
 * way in and the way on (`doorStillWorks`, `composition.ts`); every other piece keeps the whole zone.
 */
export const DOOR_FLOOR_LAST_RESORT: ReadonlySet<string> = new Set(['toilet', 'bed']);

/**
 * What is left of a door's clear floor for a piece of `DOOR_FLOOR_LAST_RESORT`: the square its leaf
 * sweeps, as wide and as deep as the door (the app's swing check, `doorSwings`), or — a door that
 * swings out of the room — the floor stepped onto, 40 cm deep in a bathroom or a toilet and 60 cm
 * elsewhere. An archway keeps its 55 cm.
 */
export function doorLeastFloor(roomType: PlanRoom['type'], opening: Pick<Opening, 'kind' | 'widthM' | 'swing'>): DoorClearRect {
  if (opening.kind !== 'door') return { widthAlong: opening.widthM, depth: ARCHWAY_FLOOR_DEPTH_M };
  return { widthAlong: opening.widthM, depth: opening.swing !== 'out' ? opening.widthM : WET_ROOM_TYPES.includes(roomType) ? BATH_PASSAGE_MIN_M : BED_SIDE_FREE_M };
}

// ---------------------------------------------------------------------------
// Layout (the brief's part 2 and 3)
// ---------------------------------------------------------------------------

/** Free beside a double bed, each side: 60–70 cm. */
export const BED_SIDE_FREE_M = 0.6;
/** A bedroom under this takes a single bed, not a double (Nini, 23 Nov 2026, decision 3.2): 11 m². */
export const SINGLE_BED_UNDER_M2 = 11;
/** The narrower double a bedroom is tried with when the 1.6 m one finds no wall (decision 3.2). */
export const NARROW_DOUBLE_BED_M = 1.4;
/**
 * How high a bed reaches along its long side — the mattress, not the headboard: a bed with its long
 * side on a wall stands under a window whose sill is higher (decision 3.2's third fallback).
 */
export const BED_SIDE_HEIGHT_M = 0.6;
/**
 * The smaller wardrobes a bedroom is given when the usual one (1.8 m, narrowed to 1.44 and 1.17)
 * finds no wall — a wardrobe is a must, smaller if need be (decision 3.2): compact ones a full
 * wardrobe's depth, then shallow ones (`SHALLOW_WARDROBE_DEPTH_M`). Width × depth, metres.
 */
export const SMALLER_WARDROBES_M: ReadonlyArray<{ width: number; depth: number }> = [
  { width: 1.0, depth: 0.62 },
  { width: 0.8, depth: 0.62 },
  { width: 1.2, depth: 0.38 },
  { width: 1.0, depth: 0.38 },
  { width: 0.8, depth: 0.38 },
];
/** From the sofa to the screen: 2.5–3.5 m. */
export const SOFA_TV_M = { min: 2.5, max: 3.5 } as const;
/** The coffee table's edge from the sofa's front: 40–45 cm. */
export const COFFEE_TABLE_GAP_M = 0.42;
/** The TV's centre: seated eye level, 100–110 cm. */
export const TV_CENTRE_M = 1.05;
/** Width at a dining table per person. */
export const DINING_SEAT_M = 0.6;
/** Between a kitchen run and a counter facing it (an island): 120 cm. */
export const FACING_COUNTERS_M = 1.2;
/** Wall cabinets: 50–60 cm over the worktop. */
export const WALL_UNIT_OVER_WORKTOP_M = 0.55;
export const WALL_UNIT_BOTTOM_M = KITCHEN_WORKTOP_M + WALL_UNIT_OVER_WORKTOP_M;
/** A wardrobe's depth: 60 cm, or a shallow one 35–40 cm. */
export const WARDROBE_DEPTH_M = 0.6;
export const SHALLOW_WARDROBE_DEPTH_M = 0.38;
/**
 * The clear floor a built wall of wardrobe needs before its doors (Nini, 23 Nov 2026, decision 4):
 * 75 cm for hinged doors — the wardrobe archetype's `clearanceM`, what the layout keeps before a
 * shop's wardrobe — and 60 cm for sliding doors.
 */
export const SLIDING_WARDROBE_CLEAR_M = 0.6;
/**
 * The floor before a piece a person stands on to use it, that the matcher keeps where a product does
 * (`placeFitting`'s `front`): 45 cm before a basin, 60 cm before a fridge — its door open — and 50 cm
 * before a shop's wardrobe, whose doors open onto it.
 */
export const FRONT_FLOOR_M: Readonly<Record<string, number>> = { sink: 0.45, fridge: 0.6, wardrobe: 0.5 };
/**
 * A shower: at least 80 × 80, preferably 90 × 90 — 70 × 90 only as a small bathroom's last resort
 * (`SHOWER_LAST_RESORT_M`), which the check still warns of.
 */
export const SHOWER_MIN_M = 0.8;
/**
 * The shower areas the layout tries, largest first (the owner: at least 80 × 80, larger when the
 * bathroom allows): the larger only in a bathroom of `SHOWER_ROOMY_M2` or more.
 */
export const SHOWER_SIZES_M: Array<{ width: number; depth: number }> = [
  { width: 1.4, depth: 0.9 },
  { width: 1.2, depth: 0.9 },
  { width: 1.0, depth: 0.9 },
  { width: 0.9, depth: 0.9 },
  { width: 0.8, depth: 0.8 },
];
export const SHOWER_ROOMY_M2 = 5;
/**
 * A small bathroom's fallbacks when it would go without an essential (Nini, 23 Nov 2026, decision
 * 3.1 — tried in her order, each only when the room lacks a piece, `WET_FALLBACKS` in layout/engine/wetRoom):
 * after the door's smaller clear floor (`doorClearFloor`), a shower across the end of a narrow
 * bathroom, wall to wall with glass in front — on an end wall this long at most, 90 then 80 cm deep.
 */
export const SHOWER_ACROSS_MAX_M = 1.8;
export const SHOWER_ACROSS_DEPTHS_M: readonly number[] = [0.9, 0.8];
/**
 * Her fourth: a smaller WC — wall-hung, as every WC the layout lays is, 48 cm deep before the box of
 * its cistern (the catalogue's shortest are 47–52 cm) — and a compact basin, 45 × 35 cm, wall-hung.
 * Her corner basin is not tried: the catalogue has none.
 */
export const WC_COMPACT_DEPTH_M = 0.48;
export const BASIN_COMPACT_M = { width: 0.45, depth: 0.35 };
/**
 * Her fifth: where the wall over the basin cannot take the mirror (a window over it, the door beside
 * it), the mirror on another stretch of wall near it — its middle this far from the basin's at most,
 * nothing but the basin standing under it or in front of it. Over the basin stays the first choice.
 */
export const MIRROR_NEAR_BASIN_M = 1.2;
/**
 * Her sixth and last: a shower 70 × 90 cm, only where no shower of `SHOWER_SIZES_M` fits in a corner
 * or across the end ("only if permitted by applicable regulations and if the shower remains
 * comfortable": `shower_too_small` still says so) — across the end 70 cm deep, too.
 */
export const SHOWER_LAST_RESORT_M = { width: 0.9, depth: 0.7 };
/** A walk-in 1.4 m long — the shower lengthened along the room (the rulebook, BA-11) — from this. */
export const SHOWER_LONG_M2 = 7;
/**
 * Styles whose bathroom is a shower first (the rulebook, BA-18): Scandinavian and Industrial take a
 * bath only where it leaves room for the shower too (`BATH_WITH_SHOWER_M2`); Modern (a freestanding
 * bath) and Vintage (a tiled enclosure round one) take the bath from 7.5 m² as before.
 */
export const SHOWER_FIRST_STYLES: readonly StyleId[] = ['scandinavian', 'industrial'];
export const BATH_WITH_SHOWER_M2 = 9;
/**
 * Free floor kept in front of a WC, a basin, a shower, a bath or a washer — a person has to get to
 * it: 60 cm where the bathroom allows, never under 40 (a narrow bathroom's WC beside the way to a
 * basin at its end, as the owner drew it).
 */
export const BATH_PASSAGE_M = 0.6;
export const BATH_PASSAGE_MIN_M = 0.4;
/** Clear floor in front of the kitchen run before the dining table and its chairs. */
export const KITCHEN_CIRCULATION_M = 1.2;
/**
 * How long a kitchen's worktop is made (Nini, 23 Nov 2026, decision 3.5) — the run with the leg a
 * short run turns round its corner (`fitKitchenCorners`): 1.8 m the preferred minimum of a kitchen;
 * 1.5 m accepted in a very small one where its essentials then fit; 1.2 m only in a compact studio's
 * kitchen, as the last resort. Her fallbacks never make a run shorter than the room's least
 * (`kitchenLayout` in layout/engine/kitchenLadder); a run the room had shorter than that it keeps — a kitchen keeps its run.
 */
export const KITCHEN_RUN_M = { preferred: 1.8, small: 1.5, studio: 1.2 } as const;
/**
 * A compact table, square, the sides tried in turn: what a kitchen takes where no table for four fits
 * (decision 3.5, her fourth fallback — and a kitchen under the 10 m² a table for four needs, a dining
 * table being one of its must-haves) and what a balcony takes (decision 3.6). It stands against a wall
 * with its two chairs facing each other along it. The catalogue's compact tables are 70 and 80 cm (a
 * bistro table, a small round one): the slot takes a product no larger than itself
 * (`COMPACT_TABLE_SLACK_M`), so its chairs are seated where the layout kept their floor free.
 */
export const COMPACT_TABLE_SIDES_M: readonly number[] = [0.8, 0.7];
export const COMPACT_TABLE_SLACK_M = 0.05;
/**
 * A balcony is furnished (decision 3.6): a compact table against a wall away from the door, two chairs
 * at it where the balcony is this deep or more (its shorter side), one on a narrower balcony; and
 * planters in its corners, off the door's way and off the windows.
 */
export const BALCONY_TWO_SEATS_M = 1.5;
/** A balcony's chair: a café chair, not a lounge chair, a bench or a bar stool — 60 × 55 cm at most (the floor its table keeps it, `COMPACT_SEAT_M` in layout/engine/tables), 1 m high at most. */
export const BALCONY_CHAIR_MAX_M = { width: 0.6, depth: 0.55, height: 1.0 } as const;
/** Clear floor between the TV unit and the coffee table; less, and no TV unit — but for the living room's fourth fallback (`TV_UNIT_CLEAR_MIN_M`). */
export const TV_UNIT_CLEAR_M = 0.6;

// ---------------------------------------------------------------------------
// The living room and the TV (Nini, 23 Nov 2026, decisions 1, 2 and 3.3)
// ---------------------------------------------------------------------------

/**
 * The TV's size by its distance from the sofa (decision 1, agreed 23 Nov): about 55″ at 2.5 m, 65″ at
 * 3 m, 75″ at 3.5 m, interpolated between (and on, 20″ a metre, below 2.5 m and up to 4.2 m), and the
 * catalogue's largest from 4.2 m (`TV_LARGEST_FROM_M`). Inches by metres from the sofa's middle.
 */
export const TV_INCHES_BY_DISTANCE: ReadonlyArray<{ distanceM: number; inches: number }> = [
  { distanceM: 2.5, inches: 55 },
  { distanceM: 3, inches: 65 },
  { distanceM: 3.5, inches: 75 },
];
export const TV_LARGEST_FROM_M = 4.2;
/** A 16:9 screen in its frame, metres of width per inch of diagonal: 55″ 1.23 m, 65″ 1.45 m (the fixture catalogue's). */
export const TV_WIDTH_PER_INCH_M = 0.0224;

/**
 * The screen a sofa this far from the TV asks for, inches of diagonal (`TV_INCHES_BY_DISTANCE`):
 * Infinity from `TV_LARGEST_FROM_M` — the largest there is. Never under 32″.
 */
export function tvInchesFor(distanceM: number): number {
  if (distanceM >= TV_LARGEST_FROM_M) return Infinity;
  const points = TV_INCHES_BY_DISTANCE;
  const slope = (points[1].inches - points[0].inches) / (points[1].distanceM - points[0].distanceM);
  if (distanceM <= points[0].distanceM) return Math.max(32, points[0].inches - (points[0].distanceM - distanceM) * slope);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (distanceM <= b.distanceM) return a.inches + ((distanceM - a.distanceM) / (b.distanceM - a.distanceM)) * (b.inches - a.inches);
  }
  const last = points[points.length - 1];
  return last.inches + (distanceM - last.distanceM) * slope;
}

/**
 * The living room's fallbacks when its TV would not stand on a wall (decision 3.3, in her order —
 * `loungeRungs` in layout/engine/lounge): a 1.2 m TV unit; a two-seat sofa (the slot of a three-seat laid this
 * wide — the catalogue files its loveseats as three-seats — then narrower); the unit on another wall
 * in front of the sofa, a side wall too; this much floor between the coffee table and the unit
 * (60 cm before); a TV on the wall with no unit; and last no coffee table, a console table behind the
 * sofa instead (`CONSOLE_BEHIND_SOFA_M`).
 */
export const TV_UNIT_NARROW_M = 1.2;
/** …and a shallow one's depth, metres, where a room is too shallow for the usual one straight across from the sofa: a slim 1.2 m TV bench. */
export const TV_UNIT_SHALLOW_M = 0.3;
export const TWO_SEAT_SOFA_M: readonly number[] = [1.6, 1.3];
export const TV_UNIT_CLEAR_MIN_M = 0.45;
/** The console table behind the sofa that stands in for the coffee table (Nini: "integrated behind the sofa"), width × depth. */
export const CONSOLE_BEHIND_SOFA_M = { width: 1.2, depth: 0.35 };
/** A smaller coffee table — a round, nesting or side table's floor — where the usual one (1.1 × 0.6 m) does not fit. */
export const SMALL_COFFEE_TABLE_M = { width: 0.7, depth: 0.5 };
/**
 * A sofa standing free with its back to a room separator's open line (decision 2): the way kept
 * behind it, between its back and the line — the way through an open line the entrance screen keeps
 * (decision 11, `OPEN_LINE_WAY_M`): 90 cm, 80 where 90 does not fit.
 */
export const SOFA_OPEN_LINE_WAY_M: readonly number[] = [0.9, 0.8];
/** A TV the sofa sees from the side (on a side wall): no nearer than this to the sofa's middle. */
export const TV_SIDE_MIN_M = 1.8;
/**
 * A living room takes a corner sofa (2.7 × 1.75 m) by its proportions, not its area (decision 3.3:
 * 4.7 × 4.7 m does, 2.75 × 8 m does not): when both sides of the largest rectangle of floor in it
 * (`floorRectangle`) are 3.8 m or more — along it, the sofa's longer arm and a 90 cm way past its end
 * (3.6 m); across it, its 1.75 m, the coffee table 42 cm off it, the 60 cm before the TV unit and the
 * unit (3.8 m), so its TV can stand straight ahead. The layout keeps it only where its TV then stands
 * on a wall; else the room is laid with a three-seat (`layoutArea`).
 */
export const CORNER_SOFA_SIDE_M = 3.8;

/**
 * The largest axis-aligned rectangle of floor in a room's outline, its two sides (`short` ≤ `long`),
 * metres: its corners taken from the outline's own coordinates, so a rectilinear room's is exact —
 * an L's longer arm, not its bounding box. A room with no such rectangle (turned off the axes) is
 * measured by its bounding box.
 */
export function floorRectangle(polygon: readonly Vec2[]): { short: number; long: number } {
  const xs = [...new Set(polygon.map((p) => Math.round(p.x * 1000) / 1000))].sort((a, b) => a - b);
  const zs = [...new Set(polygon.map((p) => Math.round(p.z * 1000) / 1000))].sort((a, b) => a - b);
  let best = { area: 0, short: 0, long: 0 };
  const inset = 0.005;
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const w = xs[j] - xs[i];
      for (let k = 0; k < zs.length; k++) {
        for (let l = k + 1; l < zs.length; l++) {
          const d = zs[l] - zs[k];
          if (w * d <= best.area) continue;
          if (!boxInPolygon({ minX: xs[i] + inset, maxX: xs[j] - inset, minZ: zs[k] + inset, maxZ: zs[l] - inset }, polygon as Vec2[])) continue;
          best = { area: w * d, short: Math.min(w, d), long: Math.max(w, d) };
        }
      }
    }
  }
  if (best.area > 0) return { short: best.short, long: best.long };
  const w = xs[xs.length - 1] - xs[0];
  const d = zs[zs.length - 1] - zs[0];
  return { short: Math.min(w, d), long: Math.max(w, d) };
}

const cornerSofaRooms = new WeakMap<readonly Vec2[], boolean>();
/** Whether a living room's shape takes a corner sofa (`CORNER_SOFA_SIDE_M`). Remembered per outline: the layout asks it often. */
export function cornerSofaFits(polygon: readonly Vec2[]): boolean {
  let fits = cornerSofaRooms.get(polygon);
  if (fits === undefined) {
    fits = polygon.length >= 3 && floorRectangle(polygon).short >= CORNER_SOFA_SIDE_M - 0.005;
    cornerSofaRooms.set(polygon, fits);
  }
  return fits;
}
/** Clear floor between an armchair and the dining table or its chairs. */
export const ARMCHAIR_DINING_GAP_M = 0.8;
/** A dining table stands this far from the sofa — a way between them and a chair pulled out — in the layout a living room is judged best by (`livingScore`, `diningCluster`)… */
export const DINING_SOFA_GAP_M = 1.2;
/** …and is never laid nearer than this to the sofa, its coffee table, the armchair or the TV unit. */
export const DINING_LOUNGE_GAP_M = 1.0;
/** A WC's centre from a side wall (or anything beside it): 40 cm. */
export const WC_SIDE_M = 0.4;
/**
 * A wall-hung WC's concealed cistern is boxed in plasterboard about 20 cm deep: half height (the
 * frame 82–98 cm, the box's top a shelf at 1 m) or to the ceiling, tiled or painted. It is as wide
 * as the WC's 80 cm, or the whole wall when what is left beside it would be a sliver.
 */
export const WC_BOX_DEPTH_M = 0.2;
export const WC_BOX_HALF_M = 1.0;
export const WC_BOX_WIDTH_M = 0.8;
/**
 * How deep the layout lays a WC out from its wall: a wall-hung WC (most of the catalogue's are
 * 52–55 cm) in front of its box — the floor it takes once the box is built behind it, so the box
 * does not stand it out into a door's clear floor (`doorClearFloor`) or the fixture laid before it.
 */
export const WC_AS_BUILT_DEPTH_M = 0.54 + WC_BOX_DEPTH_M;
/** A basin's top: 85 cm (the check allows a few centimetres either way). */
export const BASIN_TOP_M = 0.85;
export const BASIN_TOP_TOLERANCE_M = 0.07;
/**
 * A countertop basin (a vessel or one set on a counter) is lower than this — too short to stand on
 * the floor: it is lifted to a basin's height, onto the vanity built for it. The matcher's own
 * threshold (`slotPool`, `settledElevation`).
 */
export const COUNTERTOP_BASIN_MAX_M = 0.45;
/** A bathroom's splash zone round a shower or bath, where no socket goes. */
export const SPLASH_ZONE_M = 0.6;

/** A floor footprint, four corners (`pieceGeometry`). */
export type { Quad };

/** A piece's footprint on the floor, turned with it (`turnedQuad`). */
export const footprintQuad = turnedQuad;

/** Whether two convex outlines overlap by more than `tolerance` — a centimetre unless a caller says otherwise (`QUAD_TOUCH_M`). */
export function quadsOverlap(a: Vec2[], b: Vec2[], tolerance = QUAD_TOUCH_M): boolean {
  return outlinesOverlap(a, b, tolerance);
}

/** How far from `from`, along the unit direction `dir`, the ray first meets the outline. */
export function rayToPolygon(from: Vec2, dir: Vec2, polygon: Vec2[]): number | null {
  let best: number | null = null;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const denom = dir.x * ez - dir.z * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const t = ((a.x - from.x) * ez - (a.z - from.z) * ex) / denom;
    const u = ((a.x - from.x) * dir.z - (a.z - from.z) * dir.x) / denom;
    if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 && (best == null || t < best)) best = t;
  }
  return best;
}

/**
 * What one sees straight ahead coming through a doorway: a band as wide as the opening, from the
 * opening into the room until the far wall. "Not facing the door" means not in it — the WC, ideally
 * the bed, and the kitchen from the flat's entrance.
 */
export interface SightBand {
  roomId: string;
  quad: Quad;
  /** The opening it is seen through. */
  openingId: string;
}

export function doorSightBand(room: PlanRoom, opening: Opening): SightBand | null {
  const edge = roomEdges(room.polygon).find((e) => e.index === opening.wallIndex);
  if (!edge) return null;
  const centre = pointOnEdge(edge, opening.t);
  const start = { x: centre.x + edge.inward.x * 0.01, z: centre.z + edge.inward.z * 0.01 };
  const depth = Math.min(8, rayToPolygon(start, edge.inward, room.polygon) ?? 0);
  if (depth < 0.3) return null;
  const half = opening.widthM / 2;
  const side = (s: number, d: number): Vec2 => ({ x: centre.x + edge.dir.x * s + edge.inward.x * d, z: centre.z + edge.dir.z * s + edge.inward.z * d });
  return { roomId: room.id, openingId: opening.id, quad: [side(-half, 0), side(half, 0), side(half, depth), side(-half, depth)] };
}

/** The bands seen through every doorway of a room, from inside it. */
export function roomSightBands(room: PlanRoom): SightBand[] {
  return room.openings.filter(isPassage).flatMap((o) => doorSightBand(room, o) ?? []);
}

/** A way into the flat: a door on an outside wall of a room that is not a balcony (a balcony's door out is the balcony's). */
export function isFrontDoor(room: Pick<PlanRoom, 'type'>, opening: Pick<Opening, 'kind' | 'exterior'>): boolean {
  return room.type !== 'balcony' && opening.kind === 'door' && opening.exterior;
}

/**
 * What one sees coming in through the flat's front door (`isFrontDoor`): the band in the room it
 * opens into and, when that band ends at a doorway straight ahead, the band carried on through it
 * into the next room.
 */
export function entranceSightBands(rooms: PlanRoom[]): SightBand[] {
  const out: SightBand[] = [];
  for (const room of rooms) {
    for (const door of room.openings) {
      if (!isFrontDoor(room, door)) continue;
      const band = doorSightBand(room, door);
      if (!band) continue;
      out.push(band);
      // A doorway on the far wall, inside the band: what is behind it is in sight too.
      const far = [band.quad[2], band.quad[3]];
      for (const ahead of room.openings) {
        if (ahead === door || !isPassage(ahead) || !ahead.connectsToRoomId) continue;
        const edge = roomEdges(room.polygon).find((e) => e.index === ahead.wallIndex);
        if (!edge) continue;
        const at = pointOnEdge(edge, ahead.t);
        const nearFar = Math.min(...far.map((p) => Math.hypot(p.x - at.x, p.z - at.z)));
        if (nearFar > door.widthM + ahead.widthM / 2) continue;
        const next = rooms.find((r) => r.id === ahead.connectsToRoomId);
        const twin = next?.openings.find((o) => o.connectsToRoomId === room.id && isPassage(o));
        const onward = next && twin ? doorSightBand(next, twin) : null;
        if (onward) out.push(onward);
      }
    }
  }
  return out;
}

/**
 * A room's niches: a stretch of wall set back from the room (the back of a recess) with walls
 * either side of it coming out to the room — a recess 30 cm to 1 m deep and 60 cm to 3 m wide. A
 * wardrobe goes into one first.
 */
export interface Niche {
  /** The recess's back wall. */
  back: PlanEdge;
  depthM: number;
  widthM: number;
}

export function roomNiches(room: PlanRoom): Niche[] {
  const edges = roomEdges(room.polygon);
  const n = edges.length;
  const out: Niche[] = [];
  if (n < 6) return out;
  for (let i = 0; i < n; i++) {
    const back = edges[i];
    const before = edges[(i - 1 + n) % n];
    const after = edges[(i + 1) % n];
    if ([back, before, after].some((e) => isOpenEdge(room, e.index))) continue;
    const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.z * b.z;
    // The sides run square to the back, the one before towards it, the one after away — the room
    // in front of the back wall, the sides facing each other across the recess.
    const square = Math.abs(dot(before.dir, back.dir)) < 0.1 && Math.abs(dot(after.dir, back.dir)) < 0.1;
    const into = dot(before.dir, back.inward) < -0.9 && dot(after.dir, back.inward) > 0.9;
    const facing = dot(before.inward, back.dir) > 0.9 && dot(after.inward, back.dir) < -0.9;
    if (!square || !into || !facing) continue;
    // …and where each side meets the room, the room's wall carries on the way the back runs (both
    // corners turn out): that is what makes it a recess and not the end of a plain room or one
    // arm of an L. (A recess in a room's corner, open on one side only, cannot be told from the
    // arm of an L by its outline, so it is not taken for one.)
    const beyondBefore = edges[(i - 2 + n) % n];
    const beyondAfter = edges[(i + 2) % n];
    if (dot(beyondBefore.dir, back.dir) < 0.9 || dot(beyondAfter.dir, back.dir) < 0.9) continue;
    const depthM = Math.min(before.length, after.length);
    if (depthM < 0.3 || depthM > 1 || back.length < 0.6 || back.length > 3) continue;
    out.push({ back, depthM, widthM: back.length });
  }
  return out.sort((a, b) => b.widthM - a.widthM);
}

// ---------------------------------------------------------------------------
// The kitchen run
// ---------------------------------------------------------------------------

/** The units of a run, 60 cm each. */
const UNIT_M = 0.6;

/** Where, along a kitchen run, its parts are taken to stand. */
export interface KitchenRunZones {
  /** The wall the run stands against. */
  edge: PlanEdge;
  /** Metres along that wall (from `edge.a`) of each part's centre; the dishwasher's is null when the run is too short for one. */
  sinkS: number;
  dishwasherS: number | null;
  hobS: number;
  /** The worktop's free stretches, as [from, to] along the wall: the prep zone between sink and hob, then the coffee zone past the hob. */
  worktop: Array<[number, number]>;
  /** The run's far end from the sink, along the wall. */
  farEndS: number;
  /** World points of the sink and the hob. */
  sink: Vec2;
  hob: Vec2;
}

/**
 * A kitchen run is one piece: the app does not know where its sink, hob and appliances are.
 * It takes the order a kitchen is usually built in — the sink at one end with the dishwasher
 * beside it, a prep zone, the hob (with the oven under it) towards the middle, the rest of the
 * worktop past it for the kettle and the coffee machine. The sink's end is the one nearer the
 * water or the drain; with neither marked, the one nearer the fridge (fridge → sink → prep →
 * hob is the work flow); with no fridge either, the wall's first end.
 *
 * `points` are the room's technical points. Null when the run stands against no wall.
 */
export function kitchenRunZones(room: PlanRoom, run: PlacedItem, points: TechnicalPoint[] = [], items: PlacedItem[] = []): KitchenRunZones | null {
  const edge = backWallOf(room, run);
  if (!edge) return null;
  const centreS = alongWall(edge, run.position);
  const width = Math.min(run.size.width, edge.length);
  const low = Math.max(0, centreS - width / 2);
  const high = Math.min(edge.length, centreS + width / 2);
  const span = high - low;

  const ends = [low, high].map((s) => ({ s, at: pointOnEdge(edge, s / edge.length) }));
  const pipes = points.filter((p) => p.roomId === room.id && (p.kind === 'water_supply' || p.kind === 'water_hot' || p.kind === 'sewer')).map((p) => p.position);
  const fridge = items.find((i) => i.roomId === room.id && i.slot === 'fridge');
  const lure = pipes.length > 0 ? pipes : fridge ? [fridge.position] : [];
  const distance = (at: Vec2) => (lure.length === 0 ? 0 : Math.min(...lure.map((p) => Math.hypot(p.x - at.x, p.z - at.z))));
  const sinkAtLow = lure.length === 0 || distance(ends[0].at) <= distance(ends[1].at);
  const sign = sinkAtLow ? 1 : -1;
  const from = sinkAtLow ? low : high;
  const s = (u: number) => from + sign * Math.max(0, Math.min(span, u));

  const sinkU = Math.min(UNIT_M / 2, span / 2);
  const hasDishwasher = span >= 3.5 * UNIT_M;
  const dishwasherU = hasDishwasher ? 1.5 * UNIT_M : null;
  const afterSinkU = hasDishwasher ? 2 * UNIT_M : UNIT_M;
  // The hob towards the middle, with at least a unit's prep space after the sink's units.
  const hobU = Math.max(UNIT_M / 2, Math.min(span - UNIT_M / 2, Math.max(span / 2, afterSinkU + UNIT_M / 2 + UNIT_M / 2)));
  const prep: [number, number] = [Math.min(afterSinkU, hobU - UNIT_M / 2), hobU - UNIT_M / 2];
  const coffee: [number, number] = [hobU + UNIT_M / 2, span];
  const worktop = [prep, coffee]
    .filter(([a, b]) => b - a >= 0.25)
    .map(([a, b]): [number, number] => {
      const p = s(a);
      const q = s(b);
      return [Math.min(p, q), Math.max(p, q)];
    });

  return {
    edge,
    sinkS: s(sinkU),
    dishwasherS: dishwasherU === null ? null : s(dishwasherU),
    hobS: s(hobU),
    worktop,
    farEndS: s(span),
    sink: pointOnEdge(edge, s(sinkU) / edge.length),
    hob: pointOnEdge(edge, s(hobU) / edge.length),
  };
}

/** Metres along an edge (from `edge.a`) of the foot of a point on it. */
export function alongWall(edge: PlanEdge, point: Vec2): number {
  return (point.x - edge.a.x) * edge.dir.x + (point.z - edge.a.z) * edge.dir.z;
}

/** The wall an item stands against: the wall edge nearest the middle of its back, within 45 cm, whichever way it faces. */
export function backWallOf(room: PlanRoom, item: PlacedItem): PlanEdge | null {
  return wallBehind(item, wallEdges(room), { facing: null, by: 'distance', max: 0.45 })?.edge ?? null;
}
