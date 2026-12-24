/**
 * The furniture vocabulary.
 *
 * An *archetype* is one kind of object the studio knows how to place and draw: its real-world
 * size, which catalogue category it buys from, and the rule for where it goes in a room.
 * A *room program* is the list of archetypes a room of a given type should contain.
 *
 * This module is pure data plus a couple of lookups — no THREE, no React. The layout engine
 * (`autoLayout.ts`) reads the placement rules; the geometry builders
 * (`lib/design3d/buildScene`) read the sizes; `/api/design/suggest` reads `categorySlug` to
 * find real products.
 */

import type { RoomType } from '@/lib/calculator/types';
import { COFFEE_TABLE_GAP_M, SINGLE_BED_UNDER_M2, TV_CENTRE_M, WALL_UNIT_BOTTOM_M, cornerSofaFits } from '@/lib/design/rules/rules';
import type { SlotKind, Vec2 } from '@/lib/design/types';

export interface Size3 {
  width: number;
  depth: number;
  height: number;
}

export type PlacementRule =
  /** Stands against a wall, back to it, facing into the room. */
  | {
      type: 'wall';
      /** Which wall to prefer when several are free. */
      prefer: 'longest' | 'opposite-door' | 'beside-window' | 'shortest' | 'any' | 'near-entrance';
      /** Keep this much walking space in front of the item. */
      clearanceM: number;
      /** Slide along the wall: 0.5 = centred, 0 = hard against the start corner. */
      along?: number;
      /**
       * At an end of that piece, on its wall, when there is room — the fridge at the end of the
       * kitchen run, the way a fitted kitchen ends — else wherever the wall rule puts it.
       */
      beside?: SlotKind;
    }
  /** Free-standing in the middle of the room. */
  | { type: 'center' }
  /** Positioned relative to another already-placed item. */
  | {
      type: 'relative';
      to: SlotKind;
      /** Metres in front of the anchor (along the direction it faces). */
      forward: number;
      /** Metres to the anchor's right. */
      lateral: number;
      /** 'facing' turns to look back at the anchor, 'same' copies its rotation. */
      align: 'facing' | 'same' | 'sideways';
      /**
       * Measured from the pieces' real sizes rather than fixed metres — what makes the pair
       * look arranged whatever products fill them:
       * - `gapM`: this much clear floor between the anchor's front and this piece (a coffee
       *   table 42 cm off the sofa; negative tucks it in — the desk chair under the desk);
       * - `beside`: standing beside the anchor this far off its side, back in line with the
       *   anchor's back (a nightstand at the head of the bed, against the same wall);
       * - `toWall`: across the room against the wall the anchor faces, when that wall is a
       *   sensible distance off (the TV unit facing the sofa), else `forward` metres.
       */
      gapM?: number;
      beside?: number;
      toWall?: boolean;
    }
  /** Tucked into the freest corner. */
  | { type: 'corner'; clearanceM: number }
  /** Hangs from the ceiling. */
  | { type: 'ceiling' }
  /**
   * Fixed flat to a wall at a given height (mirrors, art) — its middle at `heightM`. With
   * `above`, over the first of those pieces the room has, along its wall (the wall cabinets over
   * the run, the mirror over the basin, a print over the bed or the sofa): its middle at
   * `aboveHeightM` (default `heightM`) and clear of the piece's top by 15 cm; stretched to the
   * piece's length when `stretch` (the cabinets), else its own width at most. With `onlyAbove`,
   * nowhere when the room has none of those pieces (a TV with no TV unit, wall cabinets with no run).
   */
  | { type: 'wall-mounted'; heightM: number; above?: SlotKind | SlotKind[]; aboveHeightM?: number; stretch?: boolean; onlyAbove?: boolean; /** Over a piece, its bottom at least this far over the piece's top (default 15 cm; 12 once matched). */ aboveGapM?: number }
  /** Laid on the floor under another item, sized to it. */
  | { type: 'under'; to: SlotKind; padM: number }
  /**
   * Runs the full length of a wall (kitchen counters). With `leaveFor`, it first tries running
   * from one corner and leaving the other end of the wall for that piece (the fridge): the run,
   * the fridge and the wall cabinets on one wall.
   */
  | { type: 'wall-run'; prefer: 'longest' | 'shortest'; clearanceM: number; leaveFor?: SlotKind }
  /** Hangs at a window. */
  | { type: 'window' }
  /** On the floor inside the flat's front door (the door mat). */
  | { type: 'entrance' };

export interface Archetype {
  kind: string;
  slot: SlotKind;
  labelKa: string;
  labelEn: string;
  labelRu: string;
  /** Catalogue category to buy this from. Null = decor we render but do not sell. */
  categorySlug: string | null;
  size: Size3;
  placement: PlacementRule;
  /** Items with a higher priority are placed first and win collisions. */
  priority: number;
  /** Skip this item if the room is smaller than this. */
  minRoomAreaM2?: number;
  /** Rendering hint only — never blocks another item's footprint. */
  ghost?: boolean;
}

// ---------------------------------------------------------------------------
// Archetypes
// ---------------------------------------------------------------------------

/** The wall cabinets' box: their middle hangs half its height over `WALL_UNIT_BOTTOM_M`. */
const KITCHEN_WALL_SIZE: Size3 = { width: 2.4, depth: 0.35, height: 0.72 };

export const ARCHETYPES: Record<string, Archetype> = {
  // --- sleeping ---
  bed_double: {
    kind: 'bed_double',
    slot: 'bed',
    labelKa: 'ორადგილიანი საწოლი',
    labelEn: 'Double bed',
    labelRu: 'Двуспальная кровать',
    categorySlug: 'beds',
    size: { width: 1.6, depth: 2.05, height: 1.05 },
    placement: { type: 'wall', prefer: 'opposite-door', clearanceM: 0.7 },
    priority: 100,
  },
  bed_single: {
    kind: 'bed_single',
    slot: 'bed',
    labelKa: 'ერთადგილიანი საწოლი',
    labelEn: 'Single bed',
    labelRu: 'Односпальная кровать',
    categorySlug: 'beds',
    // As high as a double's headboard: the catalogue's single beds stand 1.2–1.6 m at the head, and a
    // slot 95 cm high was laid under a window sill (90 cm) where none of them may stand (RB5).
    size: { width: 0.95, depth: 2.0, height: 1.05 },
    placement: { type: 'wall', prefer: 'longest', clearanceM: 0.6 },
    priority: 100,
  },
  nightstand: {
    kind: 'nightstand',
    slot: 'nightstand',
    labelKa: 'ღამის მაგიდა',
    labelEn: 'Nightstand',
    labelRu: 'Тумба прикроватная',
    categorySlug: 'storage',
    size: { width: 0.45, depth: 0.4, height: 0.52 },
    placement: { type: 'relative', to: 'bed', forward: 0, lateral: 1.06, align: 'same', beside: 0.04 },
    priority: 60,
  },
  wardrobe: {
    kind: 'wardrobe',
    slot: 'wardrobe',
    labelKa: 'კარადა',
    labelEn: 'Wardrobe',
    labelRu: 'Шкаф',
    categorySlug: 'wardrobes',
    size: { width: 1.8, depth: 0.62, height: 2.25 },
    placement: { type: 'wall', prefer: 'longest', clearanceM: 0.75 },
    priority: 90,
    minRoomAreaM2: 8,
  },
  dresser: {
    kind: 'dresser',
    slot: 'dresser',
    labelKa: 'კომოდი',
    labelEn: 'Dresser',
    labelRu: 'Комод',
    categorySlug: 'storage',
    size: { width: 1.1, depth: 0.45, height: 0.82 },
    placement: { type: 'wall', prefer: 'any', clearanceM: 0.6 },
    priority: 50,
    minRoomAreaM2: 12,
  },

  // --- living ---
  sofa_3seat: {
    kind: 'sofa_3seat',
    slot: 'sofa',
    labelKa: 'სამადგილიანი დივანი',
    labelEn: 'Three-seat sofa',
    labelRu: 'Трёхместный диван',
    categorySlug: 'sofas',
    size: { width: 2.2, depth: 0.92, height: 0.84 },
    placement: { type: 'wall', prefer: 'longest', clearanceM: 0.9 },
    priority: 100,
  },
  sofa_corner: {
    kind: 'sofa_corner',
    slot: 'sofa',
    labelKa: 'კუთხის დივანი',
    labelEn: 'Corner sofa',
    labelRu: 'Угловой диван',
    categorySlug: 'sofas',
    size: { width: 2.7, depth: 1.75, height: 0.84 },
    placement: { type: 'wall', prefer: 'longest', clearanceM: 0.9 },
    priority: 100,
  },
  armchair: {
    kind: 'armchair',
    slot: 'armchair',
    labelKa: 'სავარძელი',
    labelEn: 'Armchair',
    labelRu: 'Кресло',
    categorySlug: 'sofas',
    size: { width: 0.86, depth: 0.88, height: 0.82 },
    placement: { type: 'relative', to: 'sofa', forward: 1.7, lateral: -1.25, align: 'facing' },
    priority: 45,
    minRoomAreaM2: 15,
  },
  coffee_table: {
    kind: 'coffee_table',
    slot: 'coffee_table',
    labelKa: 'ჟურნალის მაგიდა',
    labelEn: 'Coffee table',
    labelRu: 'Журнальный столик',
    categorySlug: 'tables',
    size: { width: 1.1, depth: 0.6, height: 0.42 },
    placement: { type: 'relative', to: 'sofa', forward: 1.05, lateral: 0, align: 'same', gapM: COFFEE_TABLE_GAP_M },
    priority: 70,
  },
  tv_unit: {
    kind: 'tv_unit',
    slot: 'tv_unit',
    labelKa: 'ტელევიზორის თარო',
    labelEn: 'TV unit',
    labelRu: 'ТВ-тумба',
    categorySlug: 'storage',
    size: { width: 1.8, depth: 0.42, height: 0.5 },
    placement: { type: 'relative', to: 'sofa', forward: 3.0, lateral: 0, align: 'facing', toWall: true },
    priority: 65,
  },
  // The TV over the TV unit: one on its stand stands on the unit's top, a flat one hangs on the
  // wall over it (`settledElevation`). None where the room has no TV unit.
  tv: {
    kind: 'tv',
    slot: 'tv',
    labelKa: 'ტელევიზორი',
    labelEn: 'TV',
    labelRu: 'Телевизор',
    categorySlug: 'tvs',
    size: { width: 1.45, depth: 0.08, height: 0.82 },
    placement: { type: 'wall-mounted', heightM: TV_CENTRE_M, above: 'tv_unit', aboveHeightM: TV_CENTRE_M, onlyAbove: true },
    priority: 60,
  },
  storage_shelf: {
    kind: 'storage_shelf',
    slot: 'bookshelf',
    labelKa: 'ღია სტელაჟი',
    labelEn: 'Open shelving',
    labelRu: 'Открытый стеллаж',
    categorySlug: 'storage',
    size: { width: 0.9, depth: 0.4, height: 1.9 },
    placement: { type: 'wall', prefer: 'any', clearanceM: 0.6 },
    priority: 38,
  },
  bookshelf: {
    kind: 'bookshelf',
    slot: 'bookshelf',
    labelKa: 'წიგნების თარო',
    labelEn: 'Bookshelf',
    labelRu: 'Книжный шкаф',
    categorySlug: 'storage',
    size: { width: 0.9, depth: 0.35, height: 1.9 },
    placement: { type: 'wall', prefer: 'any', clearanceM: 0.6 },
    priority: 40,
    minRoomAreaM2: 14,
  },

  // --- dining ---
  dining_table: {
    kind: 'dining_table',
    slot: 'dining_table',
    labelKa: 'სასადილო მაგიდა',
    labelEn: 'Dining table',
    labelRu: 'Обеденный стол',
    categorySlug: 'tables',
    size: { width: 1.6, depth: 0.9, height: 0.75 },
    placement: { type: 'center' },
    priority: 95,
    minRoomAreaM2: 9,
  },
  dining_chair: {
    kind: 'dining_chair',
    slot: 'dining_chair',
    labelKa: 'სასადილო სკამი',
    labelEn: 'Dining chair',
    labelRu: 'Обеденный стул',
    categorySlug: 'chairs',
    size: { width: 0.46, depth: 0.5, height: 0.92 },
    placement: { type: 'relative', to: 'dining_table', forward: 0, lateral: 0, align: 'facing' },
    priority: 55,
  },

  // --- kitchen ---
  kitchen_run: {
    kind: 'kitchen_run',
    slot: 'kitchen_run',
    labelKa: 'სამზარეულოს ავეჯი',
    labelEn: 'Kitchen units',
    labelRu: 'Кухонный гарнитур',
    categorySlug: 'kitchen-furniture',
    size: { width: 3.0, depth: 0.62, height: 0.92 },
    placement: { type: 'wall-run', prefer: 'longest', clearanceM: 0.95, leaveFor: 'fridge' },
    priority: 100,
  },
  // Hanging cabinets: over the run, their bottom 55 cm above its worktop (1.45 m — the design
  // rules' 50–60 cm, `WALL_UNIT_BOTTOM_M`), 35 cm deep; `heightM` is their middle.
  kitchen_wall: {
    kind: 'kitchen_wall',
    slot: 'kitchen_wall',
    labelKa: 'სამზარეულოს ზედა კარადები',
    labelEn: 'Kitchen wall cabinets',
    labelRu: 'Навесные кухонные шкафы',
    categorySlug: 'kitchen-furniture',
    size: { ...KITCHEN_WALL_SIZE },
    placement: { type: 'wall-mounted', heightM: Math.round((WALL_UNIT_BOTTOM_M + KITCHEN_WALL_SIZE.height / 2) * 100) / 100, above: 'kitchen_run', stretch: true, onlyAbove: true },
    priority: 95,
  },
  kitchen_island: {
    kind: 'kitchen_island',
    slot: 'kitchen_island',
    labelKa: 'სამზარეულოს კუნძული',
    labelEn: 'Kitchen island',
    labelRu: 'Кухонный остров',
    categorySlug: 'kitchen-furniture',
    size: { width: 1.8, depth: 0.9, height: 0.94 },
    placement: { type: 'center' },
    priority: 80,
    minRoomAreaM2: 16,
  },
  fridge: {
    kind: 'fridge',
    slot: 'fridge',
    labelKa: 'მაცივარი',
    labelEn: 'Fridge',
    labelRu: 'Холодильник',
    categorySlug: 'kitchen-furniture',
    size: { width: 0.72, depth: 0.72, height: 1.92 },
    placement: { type: 'wall', prefer: 'shortest', clearanceM: 0.8, beside: 'kitchen_run' },
    priority: 75,
  },

  // --- work ---
  desk: {
    kind: 'desk',
    slot: 'desk',
    labelKa: 'სამუშაო მაგიდა',
    labelEn: 'Desk',
    labelRu: 'Письменный стол',
    categorySlug: 'tables',
    size: { width: 1.4, depth: 0.7, height: 0.75 },
    placement: { type: 'wall', prefer: 'beside-window', clearanceM: 0.85 },
    priority: 95,
  },
  office_chair: {
    kind: 'office_chair',
    slot: 'office_chair',
    labelKa: 'საოფისე სკამი',
    labelEn: 'Office chair',
    labelRu: 'Офисное кресло',
    categorySlug: 'chairs',
    size: { width: 0.62, depth: 0.62, height: 1.05 },
    placement: { type: 'relative', to: 'desk', forward: 0.75, lateral: 0, align: 'facing', gapM: -0.18 },
    priority: 55,
  },

  // --- bathroom ---
  toilet: {
    kind: 'toilet',
    slot: 'toilet',
    labelKa: 'უნიტაზი',
    labelEn: 'Toilet',
    labelRu: 'Унитаз',
    categorySlug: 'sanitary',
    size: { width: 0.4, depth: 0.68, height: 0.82 },
    placement: { type: 'wall', prefer: 'shortest', clearanceM: 0.6 },
    priority: 100,
  },
  sink: {
    kind: 'sink',
    slot: 'sink',
    labelKa: 'ნიჟარა',
    labelEn: 'Sink',
    labelRu: 'Раковина',
    categorySlug: 'sanitary',
    size: { width: 0.62, depth: 0.48, height: 0.88 },
    placement: { type: 'wall', prefer: 'any', clearanceM: 0.6 },
    priority: 95,
  },
  shower: {
    kind: 'shower',
    slot: 'shower',
    labelKa: 'შხაპი',
    labelEn: 'Shower',
    labelRu: 'Душ',
    categorySlug: 'sanitary',
    size: { width: 0.92, depth: 0.92, height: 2.05 },
    placement: { type: 'corner', clearanceM: 0.5 },
    priority: 98,
  },
  bathtub: {
    kind: 'bathtub',
    slot: 'bathtub',
    labelKa: 'აბაზანა',
    labelEn: 'Bathtub',
    labelRu: 'Ванна',
    categorySlug: 'sanitary',
    size: { width: 1.7, depth: 0.75, height: 0.58 },
    placement: { type: 'wall', prefer: 'longest', clearanceM: 0.6 },
    priority: 98,
    minRoomAreaM2: 6,
  },
  washer: {
    kind: 'washer',
    slot: 'washer',
    labelKa: 'სარეცხი მანქანა',
    labelEn: 'Washing machine',
    labelRu: 'Стиральная машина',
    categorySlug: 'sanitary',
    size: { width: 0.6, depth: 0.62, height: 0.86 },
    placement: { type: 'wall', prefer: 'any', clearanceM: 0.55 },
    priority: 60,
    minRoomAreaM2: 4,
  },

  // --- hallway ---
  // --- the third round's pieces (the rulebook, 6 Nov 2026) ---
  // A tap on a basin that has none of its own; the bath's mixer at its head; a dryer on the washing
  // machine. Placed by the bathroom pass after matching (`lib/design/bathroom`), from the basin, the
  // bath and the machine as matched — their archetypes give the size and the label.
  tap: {
    kind: 'tap',
    slot: 'tap',
    labelKa: 'ონკანი',
    labelEn: 'Tap',
    labelRu: 'Смеситель',
    categorySlug: 'sanitary',
    size: { width: 0.2, depth: 0.18, height: 0.25 },
    placement: { type: 'wall-mounted', heightM: 1.0, above: 'sink', onlyAbove: true },
    priority: 29,
    ghost: true,
  },
  bath_mixer: {
    kind: 'bath_mixer',
    slot: 'bath_mixer',
    labelKa: 'აბაზანის შემრევი',
    labelEn: 'Bath mixer',
    labelRu: 'Смеситель для ванны',
    categorySlug: 'sanitary',
    size: { width: 0.25, depth: 0.3, height: 1.0 },
    placement: { type: 'relative', to: 'bathtub', forward: 0, lateral: 0, align: 'same', beside: 0.06 },
    priority: 29,
    ghost: true,
  },
  dryer: {
    kind: 'dryer',
    slot: 'dryer',
    labelKa: 'საშრობი მანქანა',
    labelEn: 'Tumble dryer',
    labelRu: 'Сушильная машина',
    categorySlug: 'sanitary',
    size: { width: 0.6, depth: 0.62, height: 0.86 },
    placement: { type: 'wall-mounted', heightM: 1.3, above: 'washer', onlyAbove: true },
    priority: 29,
    ghost: true,
  },
  door_mat: {
    kind: 'door_mat',
    slot: 'door_mat',
    labelKa: 'ფეხსაწმენდი',
    labelEn: 'Door mat',
    labelRu: 'Придверный коврик',
    categorySlug: 'rugs',
    size: { width: 0.8, depth: 0.5, height: 0.015 },
    placement: { type: 'entrance' },
    priority: 21,
    ghost: true,
  },
  coat_rack: {
    kind: 'coat_rack',
    slot: 'coat_rack',
    labelKa: 'საკიდი',
    labelEn: 'Coat rack',
    labelRu: 'Вешалка',
    categorySlug: 'storage',
    size: { width: 0.6, depth: 0.35, height: 1.8 },
    placement: { type: 'wall', prefer: 'near-entrance', clearanceM: 0.6 },
    priority: 78,
  },
  stool: {
    kind: 'stool',
    slot: 'stool',
    labelKa: 'ტაბურეტი',
    labelEn: 'Stool',
    labelRu: 'Табурет',
    categorySlug: 'chairs',
    size: { width: 0.38, depth: 0.38, height: 0.46 },
    placement: { type: 'wall', prefer: 'any', clearanceM: 0.4 },
    priority: 15,
  },
  towel_rack: {
    kind: 'towel_rack',
    slot: 'towel_rack',
    labelKa: 'პირსახოცის თარო',
    labelEn: 'Towel shelf',
    labelRu: 'Полка для полотенец',
    categorySlug: 'sanitary',
    size: { width: 0.45, depth: 0.35, height: 1.4 },
    placement: { type: 'wall', prefer: 'any', clearanceM: 0.5 },
    priority: 25,
  },
  console_table: {
    kind: 'console_table',
    slot: 'console',
    labelKa: 'კონსოლი',
    labelEn: 'Console table',
    labelRu: 'Консоль',
    categorySlug: 'storage',
    size: { width: 1.0, depth: 0.35, height: 0.8 },
    placement: { type: 'wall', prefer: 'longest', clearanceM: 0.7 },
    priority: 80,
  },
  shoe_cabinet: {
    kind: 'shoe_cabinet',
    slot: 'shoe_cabinet',
    labelKa: 'ფეხსაცმლის კარადა',
    labelEn: 'Shoe cabinet',
    labelRu: 'Обувница',
    categorySlug: 'storage',
    size: { width: 0.9, depth: 0.36, height: 0.62 },
    placement: { type: 'wall', prefer: 'any', clearanceM: 0.7 },
    priority: 75,
  },
  mirror: {
    kind: 'mirror',
    slot: 'mirror',
    labelKa: 'სარკე',
    labelEn: 'Mirror',
    labelRu: 'Зеркало',
    categorySlug: 'decor',
    size: { width: 0.7, depth: 0.05, height: 1.1 },
    placement: { type: 'wall-mounted', heightM: 1.0, above: ['sink', 'console'], aboveHeightM: 1.55 },
    priority: 30,
    ghost: true,
  },

  // --- soft goods, light, decor ---
  rug: {
    kind: 'rug',
    slot: 'rug',
    labelKa: 'ხალიჩა',
    labelEn: 'Rug',
    labelRu: 'Ковёр',
    categorySlug: 'rugs',
    size: { width: 2.4, depth: 1.7, height: 0.02 },
    placement: { type: 'under', to: 'coffee_table', padM: 0.7 },
    priority: 20,
    ghost: true,
  },
  rug_bed: {
    kind: 'rug_bed',
    slot: 'rug',
    labelKa: 'საწოლის ხალიჩა',
    labelEn: 'Bedside rug',
    labelRu: 'Прикроватный ковёр',
    categorySlug: 'rugs',
    size: { width: 2.6, depth: 2.0, height: 0.02 },
    placement: { type: 'under', to: 'bed', padM: 0.55 },
    priority: 20,
    ghost: true,
  },
  floor_lamp: {
    kind: 'floor_lamp',
    slot: 'floor_lamp',
    labelKa: 'იატაკის სანათი',
    labelEn: 'Floor lamp',
    labelRu: 'Торшер',
    categorySlug: 'lighting',
    size: { width: 0.42, depth: 0.42, height: 1.62 },
    placement: { type: 'corner', clearanceM: 0.35 },
    priority: 35,
    minRoomAreaM2: 10,
  },
  pendant: {
    kind: 'pendant',
    slot: 'pendant',
    labelKa: 'ჭაღი',
    labelEn: 'Pendant light',
    labelRu: 'Подвесной светильник',
    categorySlug: 'lighting',
    size: { width: 0.52, depth: 0.52, height: 0.55 },
    placement: { type: 'ceiling' },
    priority: 25,
    ghost: true,
  },
  plant: {
    kind: 'plant',
    slot: 'plant',
    labelKa: 'მცენარე',
    labelEn: 'Plant',
    labelRu: 'Растение',
    categorySlug: 'decor',
    size: { width: 0.55, depth: 0.55, height: 1.25 },
    placement: { type: 'corner', clearanceM: 0.3 },
    priority: 15,
    minRoomAreaM2: 10,
  },
  artwork: {
    kind: 'artwork',
    slot: 'artwork',
    labelKa: 'ნახატი',
    labelEn: 'Artwork',
    labelRu: 'Картина',
    categorySlug: 'decor',
    size: { width: 0.95, depth: 0.05, height: 0.7 },
    // Gallery height (the owner's notes): the picture's middle at 1.5 m on a free wall; over a bed
    // or a sofa its bottom 25 cm over the piece's top (20–30 cm), never higher than that asks.
    placement: { type: 'wall-mounted', heightM: 1.5, above: ['bed', 'sofa'], aboveHeightM: 0, aboveGapM: 0.25 },
    priority: 12,
    ghost: true,
  },
  curtain: {
    kind: 'curtain',
    slot: 'curtain',
    labelKa: 'ფარდა',
    labelEn: 'Curtains',
    labelRu: 'Шторы',
    categorySlug: 'decor',
    size: { width: 2.0, depth: 0.12, height: 2.4 },
    placement: { type: 'window' },
    priority: 10,
    ghost: true,
  },
  // A roller blind (the owner's notes: Modern and Industrial windows, and every kitchen's and
  // bathroom's): the curtain's slot, so it is sized to its window and priced like one; the layout
  // dresses each window with one or the other (`windowDressing` in rules.ts).
  blind: {
    kind: 'blind',
    slot: 'curtain',
    labelKa: 'რულონური ფარდა',
    labelEn: 'Roller blind',
    labelRu: 'Рулонная штора',
    categorySlug: 'decor',
    size: { width: 1.3, depth: 0.06, height: 0.6 },
    placement: { type: 'window' },
    priority: 10,
    ghost: true,
  },
};

export function getArchetype(kind: string): Archetype | null {
  return ARCHETYPES[kind] ?? null;
}

/**
 * The kinds that fill a slot (the double and the single bed, the rug and the bedroom's rug): what
 * a room's shelf lists together (`kindsForRoom`). Filling the same slot does not make two kinds the
 * same thing — a slot with no product of its kind takes another kind's only where the matcher
 * names it (`FILED_AS` in `lib/design/matcher`).
 */
export function kindsOfSlot(slot: SlotKind): string[] {
  return Object.keys(ARCHETYPES).filter((kind) => ARCHETYPES[kind].slot === slot);
}

// ---------------------------------------------------------------------------
// Room programs
// ---------------------------------------------------------------------------

export interface ProgramEntry {
  kind: string;
  /** How many to place. `'fill'` means as many as fit (dining chairs). */
  count: number | 'fill';
  /** Only include when the room is at least this big. */
  minAreaM2?: number;
  /**
   * The corner sofa in place of the three-seat where the room's shape takes one (`cornerSofaFits`:
   * by its proportions, not its area — Nini, decision 3.3).
   */
  cornerWhereFits?: boolean;
}

/**
 * What belongs in each kind of room, in the order it should be placed.
 *
 * Order matters: anchors (bed, sofa, dining table) come first because everything else is
 * positioned relative to them.
 */
export const ROOM_PROGRAMS: Record<RoomType, ProgramEntry[]> = {
  bedroom: [
    { kind: 'bed_double', count: 1 },
    { kind: 'nightstand', count: 2 },
    // Always a wardrobe (the owner's notes), in a room of any size — smaller where it must be (Nini,
    // decision 3.2; the layout's ladder, `layoutBedroom`): built into a niche when the room has one.
    { kind: 'wardrobe', count: 1, minAreaM2: 0 },
    { kind: 'dresser', count: 1, minAreaM2: 13 },
    { kind: 'rug_bed', count: 1 },
    { kind: 'pendant', count: 1 },
    { kind: 'artwork', count: 1 },
    { kind: 'curtain', count: 1 },
    { kind: 'plant', count: 1, minAreaM2: 12 },
    { kind: 'floor_lamp', count: 1, minAreaM2: 12 },
    // A stool where there is free floor (the rulebook, B-8).
    { kind: 'stool', count: 1, minAreaM2: 12 },
  ],
  living_room: [
    { kind: 'sofa_3seat', count: 1, cornerWhereFits: true },
    { kind: 'coffee_table', count: 1 },
    { kind: 'tv_unit', count: 1 },
    { kind: 'tv', count: 1 },
    { kind: 'armchair', count: 1, minAreaM2: 16 },
    { kind: 'bookshelf', count: 1, minAreaM2: 15 },
    { kind: 'rug', count: 1 },
    { kind: 'floor_lamp', count: 1, minAreaM2: 11 },
    { kind: 'pendant', count: 1 },
    { kind: 'artwork', count: 1 },
    { kind: 'plant', count: 1, minAreaM2: 12 },
    { kind: 'curtain', count: 1 },
    { kind: 'dining_table', count: 1, minAreaM2: 26 },
    { kind: 'dining_chair', count: 'fill', minAreaM2: 26 },
  ],
  // The fridge before the wall cabinets: they hang over the run, never over the fridge beside it.
  kitchen: [
    { kind: 'kitchen_run', count: 1 },
    { kind: 'fridge', count: 1 },
    { kind: 'kitchen_wall', count: 1 },
    // The table and its four chairs before the island (the rulebook, K-10): an island only where
    // it still has its 1.2 m round it. A kitchen under 10 m², or one no table for four fits, takes a
    // two-seat table where one fits (Nini's kitchen fallbacks, `kitchenLayout` in layout/engine/kitchenLadder).
    { kind: 'dining_table', count: 1, minAreaM2: 10 },
    { kind: 'dining_chair', count: 'fill', minAreaM2: 10 },
    { kind: 'kitchen_island', count: 1, minAreaM2: 17 },
    { kind: 'pendant', count: 1 },
    { kind: 'blind', count: 1 },
  ],
  // In the order a bathroom must have them (Nini, 23 Nov 2026, decision 3.1): the WC, the basin (with
  // its mirror) and the shower, the washing machine, and a bath only in a larger room — a bath has its
  // own shower, and a separate shower goes in beside it only where there is room for one. The engine
  // tries the fixtures in a few orders and keeps the best room (`wetOrders` in layout/engine/wetRoom), and where
  // that room goes without an essential, a small bathroom's fallbacks ranked by this order
  // (`wetLayout`, `wetRank`); the order here is the shelf's.
  bathroom: [
    { kind: 'toilet', count: 1 },
    { kind: 'sink', count: 1 },
    { kind: 'shower', count: 1 },
    { kind: 'washer', count: 1, minAreaM2: 4.5 },
    { kind: 'bathtub', count: 1, minAreaM2: 7.5 },
    { kind: 'mirror', count: 1 },
    { kind: 'blind', count: 1 },
    // With room (and, for the shelf, a higher budget — the matcher's): else the towels hang on the heated rail.
    { kind: 'towel_rack', count: 1, minAreaM2: 6 },
    { kind: 'stool', count: 1, minAreaM2: 6 },
  ],
  toilet: [
    { kind: 'toilet', count: 1 },
    { kind: 'sink', count: 1 },
    { kind: 'mirror', count: 1 },
  ],
  // No pendant: a hall's main lights are its row of ceiling lights, all one model (the rulebook, G-9).
  hallway: [
    // The mat at the front door (the rulebook, E-9) and coats where one comes in (E-6).
    { kind: 'door_mat', count: 1 },
    { kind: 'coat_rack', count: 1 },
    { kind: 'console_table', count: 1 },
    { kind: 'shoe_cabinet', count: 1 },
    { kind: 'mirror', count: 1 },
    { kind: 'plant', count: 1, minAreaM2: 8 },
  ],
  office: [
    { kind: 'desk', count: 1 },
    { kind: 'office_chair', count: 1 },
    { kind: 'bookshelf', count: 1 },
    { kind: 'armchair', count: 1, minAreaM2: 14 },
    { kind: 'rug', count: 1 },
    { kind: 'pendant', count: 1 },
    { kind: 'floor_lamp', count: 1, minAreaM2: 9 },
    { kind: 'artwork', count: 1 },
    { kind: 'curtain', count: 1 },
  ],
  storage: [
    { kind: 'storage_shelf', count: 2 },
  ],
  // What the shelf lists for a balcony (and the starting catalogue's studio room made from it). The
  // layout furnishes a balcony by a program of its own (`BALCONY_PROGRAM` in layout/engine/program: a compact
  // table, its chairs and planters — Nini, decision 3.6): the armchair here is arranged off a sofa and
  // is never laid.
  balcony: [
    { kind: 'armchair', count: 1, minAreaM2: 4 },
    { kind: 'plant', count: 2 },
  ],
  closet: [
    // Of any size, as the bedroom's: a closet under 8 m² had a mirror and nowhere to hang a coat.
    { kind: 'wardrobe', count: 2, minAreaM2: 0 },
    { kind: 'mirror', count: 1 },
  ],
  // Never laid out as one room: a studio is furnished part by part, each part by its own
  // type's program (`layoutRoom`). This list is what the shelf offers under "studio".
  studio: [],
};
ROOM_PROGRAMS.studio = [...ROOM_PROGRAMS.kitchen, ...ROOM_PROGRAMS.living_room.filter((e) => !ROOM_PROGRAMS.kitchen.some((k) => k.kind === e.kind))];

/**
 * The piece a room is laid out round — the first of its program: the bed, the sofa, the desk. What a
 * rug lies under in a room that has no piece of its own for it (an office has no coffee table).
 */
export function mainSlot(type: RoomType): SlotKind | null {
  const first = ROOM_PROGRAMS[type]?.[0];
  return first ? (getArchetype(first.kind)?.slot ?? null) : null;
}

/**
 * The kind a program entry lays in a room of this size and outline: the corner sofa where the room's
 * shape takes one (`cornerSofaFits` — both sides of its floor 3.6 m or more, decision 3.3; it was from
 * 22 m², so a 2.75 × 8 m room took one and a 3.7 × 5 m room did not), a single bed in a small bedroom.
 */
export function resolveVariant(entry: ProgramEntry, roomAreaM2: number, polygon?: readonly Vec2[]): string {
  if (entry.kind === 'sofa_3seat' && entry.cornerWhereFits && polygon && cornerSofaFits(polygon)) return 'sofa_corner';
  // A bedroom under 11 m² takes a single bed (Nini, decision 3.2); a larger one whose doubles find no
  // wall falls back to a single as the layout's last rung (`layoutBedroom`).
  if (entry.kind === 'bed_double' && roomAreaM2 < SINGLE_BED_UNDER_M2) return 'bed_single';
  return entry.kind;
}

/** Every category the studio can buy from — used to prefetch the catalogue in one query. */
/** The categories the electrical layer's fittings are sold in (sockets, switches, lamps). */
export const FIXTURE_CATEGORY_SLUGS = ['sockets-switches', 'lighting'];
/** The categories the doors and windows are sold in. */
export const OPENING_CATEGORY_SLUGS = ['doors', 'windows'];

/** The category the kitchen maker's materials are in (`lib/design/kitchen`): each priced per m² of façade. */
export const KITCHEN_MATERIAL_CATEGORY = 'kitchen-custom';

/**
 * A kitchen maker's material — what a made-to-measure kitchen is made in and priced by: a
 * product in `kitchen-custom` (or under it) sold by the square metre. Anything else there, a
 * unit sold by the piece, is an ordinary product; and a material is never a piece of furniture,
 * even with a model (`isFurnitureProduct`, `candidatesFor`).
 */
export function isKitchenMaterial(product: { categorySlug?: string | null; unit?: string | null }): boolean {
  return product.categorySlug === KITCHEN_MATERIAL_CATEGORY && product.unit === 'm2';
}

/** The joiner's materials for a boiler's ventilated cabinet, per m² of façade (`lib/design/boilerCabinet`). */
export const BOILER_CABINET_CATEGORY = 'boiler-cabinet';

export function isBoilerCabinetMaterial(product: { categorySlug?: string | null; unit?: string | null }): boolean {
  return product.categorySlug === BOILER_CABINET_CATEGORY && product.unit === 'm2';
}

/** The categories the central-heating radiators are sold in, by the section. */
export const RADIATOR_CATEGORY_SLUGS = ['radiators'];
/** The categories the skirting boards and cornices are sold in, by the running metre. */
export const TRIM_CATEGORY_SLUGS = ['skirting', 'cornice'];

export const DESIGN_CATEGORY_SLUGS = Array.from(
  new Set([
    ...Object.values(ARCHETYPES)
      .map((a) => a.categorySlug)
      .filter((s): s is string => !!s),
    ...FIXTURE_CATEGORY_SLUGS,
    ...OPENING_CATEGORY_SLUGS,
    ...RADIATOR_CATEGORY_SLUGS,
    ...TRIM_CATEGORY_SLUGS,
    BOILER_CABINET_CATEGORY,
  ])
);

// ---------------------------------------------------------------------------
// The furniture shelf: rooms, and what belongs in each
// ---------------------------------------------------------------------------

/** The rooms the furniture shelf is grouped by, in the order it lists them. */
export const SHELF_ROOMS: RoomType[] = ['living_room', 'bedroom', 'kitchen', 'bathroom', 'toilet', 'hallway', 'office', 'closet', 'balcony', 'storage'];

/**
 * The kinds that belong in a room of this type, in the order its program furnishes it —
 * the bed before the nightstands, the sofa before the rug. A kind belongs by the **slot**
 * it fills, not by being named in the program: the program names the double bed and the
 * three-seat sofa, and a person looking under "bedroom" wants the single bed and under
 * "living room" the corner sofa too. An archetype added later lands in the right rooms by
 * having the right slot, with nothing to register here.
 */
/**
 * Kinds a room lists on its shelf that its program does not lay out itself: the bathroom pass
 * places the tap, the bath's mixer and the dryer from the basin, the bath and the machine
 * (`lib/design/bathroom`).
 */
const SHELF_EXTRAS: Partial<Record<RoomType, string[]>> = {
  bathroom: ['tap', 'bath_mixer', 'dryer'],
  toilet: ['tap'],
};

export function kindsForRoom(type: RoomType): string[] {
  const out: string[] = [];
  for (const entry of ROOM_PROGRAMS[type] ?? []) {
    const slot = ARCHETYPES[entry.kind]?.slot;
    if (!slot) continue;
    // The program's own kind first, then the others that fill the same slot.
    for (const kind of [entry.kind, ...kindsOfSlot(slot)]) {
      if (!out.includes(kind)) out.push(kind);
    }
  }
  for (const kind of SHELF_EXTRAS[type] ?? []) if (ARCHETYPES[kind] && !out.includes(kind)) out.push(kind);
  return out;
}

/** The kinds no room's program has a slot for: only ever reachable under "all". */
export function unroomedKinds(): string[] {
  const roomed = new Set(SHELF_ROOMS.flatMap(kindsForRoom));
  return Object.keys(ARCHETYPES).filter((kind) => !roomed.has(kind));
}

/** The archetype's label in the visitor's language, falling back to Georgian. */
export function archetypeLabel(kind: string, locale: 'ka' | 'en' | 'ru'): string {
  const archetype = getArchetype(kind);
  if (!archetype) return kind;
  if (locale === 'en') return archetype.labelEn || archetype.labelKa;
  if (locale === 'ru') return archetype.labelRu || archetype.labelEn || archetype.labelKa;
  return archetype.labelKa;
}
