/**
 * What the layout engine's files share: a box of floor, a pose, the options and rules a room is laid out by,
 * and the fallbacks a room's layout is tried with.
 */

import type { Archetype, ProgramEntry, Size3 } from '@/lib/design/products/catalog';
import type { PlanEdge } from '@/lib/design/plan/planGeometry';
import type { PlacedItem, PlanRoom, StyleId, Vec2 } from '@/lib/design/types';
import type { TechnicalAnchor } from '@/lib/design/technical/technical';
import type { Quad } from '@/lib/design/rules/rules';
import type { KeepClear } from '../manipulate';
import type { Rng, RoomRng } from '../random';

/** Axis-aligned box in the ground plane — for floor kept clear under a hung thing, with the height its bottom is at (`KeepClear`). */
export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  bottom?: number;
  /** The floor a living room keeps for its dining table (`LayoutRelax.diningZone`): taken by all but the table and its chairs. */
  zone?: true;
  /** A door's clear floor past what the door itself needs (`doorKeepouts`): a room's last fallback lays its WC or its bed on it (`onDoorFloor`). */
  door?: true;
  /** What a door cannot do without (`doorLeastFloor`): in the way of a piece itself, not of the free width it keeps beside it (a WC's 40 cm). */
  leaf?: true;
}

export interface Pose {
  position: Vec2;
  rotation: number;
  size: Size3;
  elevationM: number;
}

export interface LayoutOptions {
  /** Leave the space in front of doors clear. */
  respectDoorSwing?: boolean;
  /** Skip decorative items (rugs, art, plants) — useful for a cheap first render. */
  skipDecor?: boolean;
  /** Per room, the technical points fixtures want to be near (the sewer for the toilet). */
  anchors?: Record<string, TechnicalAnchor[]>;
  /**
   * Per room, floor boxes nothing may stand on — the columns, the strip before each radiator — or,
   * under a hung thing (a towel rail's strip, `KeepClear.bottom`), nothing that reaches up to it.
   */
  obstacles?: Record<string, KeepClear[]>;
  /** Seeded randomness (`lib/design/random`): another good spot, optional decor or not. None: the same room every time. */
  rng?: Rng;
  /**
   * Per room, a stream of its own (`roomStreams`), in place of `rng`: each room — both halves of a
   * studio — draws from its own, so a change in one room leaves every other room laid out as it was.
   */
  roomRng?: RoomRng;
  /** Per room, what is seen coming in through the flat's front door (`entranceSightBands`): the kitchen keeps out of it. */
  entranceSight?: Record<string, Quad[]>;
  /** The flat's style: it dresses the windows (`windowDressing` — roller blinds or curtains). */
  styleId?: StyleId | null;
  /**
   * How many rooms typed bathroom the flat has (`layoutPlan` counts them): in its only bathroom the
   * basin and the shower are as important as each other, in a second the basin comes first (`wetRank`).
   * None: one.
   */
  bathrooms?: number;
  /**
   * Per studio, its living half's sofa stands free with its back to the kitchen where its TV then
   * stands on a wall, before it is tried against a wall (`composeStudios` chose it so — Nini, decision
   * 3.4: the sofa as the divider). None: against a wall first, as a living room is laid.
   */
  sofaFree?: Record<string, boolean>;
  /**
   * Per living room, the edges of it on a room separator across which a kitchen lies (`layoutPlan`
   * finds them; a studio's living half has the line to its kitchen half): its dining table stands
   * toward them, the sofa's group away (decision 3.3).
   */
  kitchenSide?: Record<string, number[]>;
}

/**
 * What the design rules (`lib/design/rules/rules.ts`) ask of a spot, per room: the bands seen straight
 * through its doorways (no WC in one, a bed rather not) and through the flat's front door (the
 * kitchen rather not), and what is already standing (an island 120 cm off the run).
 */
export interface RuleContext {
  doorBands: Quad[];
  entranceBands: Quad[];
  placed: PlacedItem[];
  /**
   * A bathroom's or toilet's free floor in front of each fixture placed so far (`BATH_PASSAGE_M`):
   * the next fixture keeps out of it, and keeps its own clear of what stands — a basin facing the
   * WC across a narrow room left nobody room to pass (the owner's screenshot).
   */
  passages: Box[];
  /**
   * For the piece being laid, where the piece the program stands against a wall off it next would
   * stand were it put at this pose — a sofa's TV unit (`layoutArea`'s dry run): the sofa's spot is
   * chosen knowing whether its unit then has a wall. None for any other piece.
   */
  screenFor?: (pose: Pose) => Pose | null;
  /** The room's edges a kitchen lies across (`LayoutOptions.kitchenSide`): a living room's dining table stands toward them. */
  kitchenSide?: PlanEdge[];
  /** Only a spot with the floor before the piece free (`frontFloor`: a wardrobe's doors open onto it), never facing the bed from its foot. */
  opens?: boolean;
}

/**
 * A small bathroom's fallbacks (Nini, 23 Nov 2026, decision 3.1), each tried only when the room
 * would go without an essential (`missesEssential`), in her order and each with the ones before it:
 * the shower across the end of a narrow bathroom before a corner (`acrossFirst`); a shower instead
 * of the bath (`withoutBath`: the orders laid without the bath as well — and without the shower
 * besides the bath, which has its own); a smaller WC and a compact
 * basin (`compact`); a shower of 70 × 90 cm (`smallShower`). Her first, the door's smaller clear
 * floor, is the rule for every bathroom (`doorClearFloor`); her fifth, the mirror near the basin, is
 * the mirror's own second try (`mirrorNearBasin`) — it takes no floor from anything. Her last
 * resort, a sliding or outward-opening door, is not the layout's to change.
 */
export interface WetFallback {
  acrossFirst?: boolean;
  withoutBath?: boolean;
  compact?: boolean;
  /** The smaller WC alone, the basin as it is: to stand the WC out of the door's sight (`wcOutOfSight`). */
  compactWc?: boolean;
  smallShower?: boolean;
  /**
   * Last, only where the room still has no WC: the WC on the door's clear floor, clear of what the door
   * needs — its swing, the way in and the way on (`onDoorFloor`, decision 12's last clause).
   */
  onDoorFloor?: boolean;
}

/**
 * A kitchen's fallbacks (Nini, 23 Nov 2026, decision 3.5), tried only where the kitchen as laid goes
 * without one of its must-haves — the run (its sink, its hob and the oven under it), the fridge, and in
 * a kitchen of its own a dining table (or an island) — or its worktop is short of the 1.8 m she
 * prefers (`KITCHEN_RUN_M`). In her order: the run on another wall, so the table fits (`runEdge`); the
 * fridge on a wall of its own (`fridgeFirst`: stood before the run, which then stops short of it); a
 * shorter run with the fridge hard beside it, slid along its wall (`shorter`, down to 1.2 m, the fridge
 * at the run's one end or its other first); a two-seat table where no table for four fits
 * (`smallTable`). Her fifth, the L's leg under a window, is
 * the corner pass's already (a leg runs under a sill at the worktop or over it, `kitchenLeg`); her
 * sixth, an island, is laid only where its 1.2 m ring fits — the room's geometry decides.
 */
export interface KitchenFallback {
  runEdge?: number;
  fridgeFirst?: boolean;
  /**
   * The shortest straight run it lays is `KITCHEN_RUN_M.studio`, 1.2 m: what a kitchen is held to is
   * its worktop, the run with the leg turned round its corner (`kitchenLayout`).
   */
  shorter?: { fridgeBefore: boolean };
  smallTable?: boolean;
  /**
   * A studio's living half lays the studio's table — its kitchen half had no floor for one (decision
   * 3.4) — toward the kitchen (`kitchenSide`), at any size of the half. Else a living half lays none:
   * the studio's table is its kitchen's.
   */
  studioTable?: boolean;
  /**
   * A living room's dining zone (`diningZones`, decision 3.3): the floor at one end of the room kept
   * for the dining table and its chairs — the sofa, its table, the TV and the rest are laid out of it,
   * the table then in it, toward the kitchen. None: the table where the floor left free has most room.
   */
  diningZone?: Box;
  /** The sofa a living room is laid with in place of its own: a three-seat where its shape took a corner sofa (`bestDiningZone`). */
  sofaKind?: string;
}

/** What a room's layout is tried with besides its program's order: a wet room's fallbacks, a kitchen's. */
export type LayoutRelax = WetFallback & KitchenFallback;

/** What a room's layout has stood so far: its pieces, the floor taken, a wet room's passages. */
export interface LayoutState {
  placed: PlacedItem[];
  occupied: Box[];
  passages: Box[];
}

/** A piece a trial stood, in order: what `layoutBedroom` stands for real once it has chosen. */
export interface TrialStep {
  kind: string;
  archetype: Archetype;
  pose: Pose;
}

/**
 * A room (a studio's half) laid out by its program: `layoutArea` of `autoLayout.ts`, handed to what lays a
 * room out several ways and keeps the best (`wetLayout`, `kitchenLayout`, `bestZone`) — they are what it calls.
 */
export type LayoutArea = (room: PlanRoom, options: LayoutOptions, idPrefix: string, doorBands?: Quad[], order?: ProgramEntry[], relax?: LayoutRelax) => PlacedItem[];
