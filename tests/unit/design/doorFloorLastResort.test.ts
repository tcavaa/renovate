import { describe, expect, it } from 'vitest';
import { layoutRoom } from '@/lib/design/layout/autoLayout';
import { doorStillWorks } from '@/lib/design/layout/composition';
import { inDoorway } from '@/lib/design/layout/manipulate';
import { ruleViolations } from '@/lib/design/rules/ruleChecks';
import { auditScene } from '@/lib/design/layout/sceneAudit';
import { STYLE_IDS } from '@/lib/design/styles';
import type { PlacedItem, PlanRoom } from '@/lib/design/types';
import { generatedFlat } from '../../helpers/generationAudit';
import { fixtureCatalog } from '../../helpers/generationFixtures';
import { oneRoomPlan } from '../../helpers/oneRoom';

// Decision 12's last clause (Nini, 23 Nov 2026): a layout that keeps a door's swing, the way in and the
// way on is not refused for the door's clear zone alone — tried last, for what the room is for: a
// toilet's WC, a bedroom's bed.

const catalog = fixtureCatalog();
const roomOf = (plan: { rooms: PlanRoom[] }) => plan.rooms.find((r) => r.name === 'x')!;
const piece = (room: PlanRoom, slot: PlacedItem['slot'], x: number, z: number, rotation: number, width: number, depth: number): PlacedItem => ({ id: 'p', roomId: room.id, slot, kind: slot, position: { x, z }, rotation, elevationM: 0, size: { width, depth, height: 0.8 }, product: null }) as PlacedItem;

describe('a door that still works', () => {
  const room = roomOf(oneRoomPlan('toilet', 1.2, 1.4));
  it('with a WC past the leaf, in the 70 cm zone or not', () => {
    // 1.14 × 1.34 m inside, a 70 cm door in the wall z = 1.34: its leaf reaches to z = 0.64.
    expect(doorStillWorks(piece(room, 'toilet', 0.36, 0.42, Math.PI / 2, 0.36, 0.7), room, [])).toBe(true);
    expect(doorStillWorks(piece(room, 'toilet', 0.36, 0.55, Math.PI / 2, 0.36, 0.7), room, [])).toBe(false);
  });
  it('not where nobody could stand before the WC', () => {
    expect(doorStillWorks(piece(room, 'toilet', 0.41, 0.42, Math.PI / 2, 0.36, 0.8), room, [])).toBe(false);
  });
  it('for a WC and a bed alone', () => {
    expect(doorStillWorks(piece(room, 'sink', 0.36, 0.2, 0, 0.4, 0.3), room, [])).toBe(false);
  });
  it('not where the bed takes the way from one door to the other', () => {
    const bedroom = roomOf(oneRoomPlan('bedroom', 3, 4));
    const across = piece(bedroom, 'bed', 1.47, 1.6, Math.PI / 2, 0.9, 2.9);
    expect(doorStillWorks(across, bedroom, [])).toBe(true);
    const twoDoors: PlanRoom = { ...bedroom, openings: [...bedroom.openings, { ...bedroom.openings[0], id: 'second', wallIndex: (bedroom.openings[0].wallIndex + 2) % 4 }] };
    expect(doorStillWorks(across, twoDoors, [])).toBe(false);
  });
});

describe('a toilet with no floor but the door\'s for its WC', () => {
  it.each([[0.9, 1.4], [1, 1.4], [1.2, 1.4]])('%s × %s m has one, in every style', (w, d) => {
    for (const door of [0.1, 0.5, 0.9]) for (const styleId of STYLE_IDS) {
      const plan = oneRoomPlan('toilet', w, d, { door });
      const scene = generatedFlat(`toilet-${w}x${d}`, plan, catalog, styleId, 1);
      const room = roomOf(scene.plan);
      const items = scene.items.filter((i) => i.roomId === room.id);
      const wc = items.find((i) => i.slot === 'toilet');
      expect(wc, `${styleId}, door ${door}`).toBeDefined();
      // On the door's clear floor only while the door works; matched shorter, it can stand clear of it.
      if (inDoorway(wc!, room)) expect(doorStillWorks(wc!, room, items)).toBe(true);
      expect(ruleViolations(scene.plan, scene.items).filter((v) => v.roomId === room.id && ['door_swing_blocked', 'wc_side_tight'].includes(v.code))).toEqual([]);
      // Neither the WC nor its cistern's box is counted in the door's way.
      expect(auditScene(scene).filter((i) => i.roomId === room.id && ['door_zone', 'joinery_in_door_zone'].includes(i.code))).toEqual([]);
    }
  });

  it('keeps the whole zone where another spot has it', () => {
    const plan = oneRoomPlan('toilet', 1, 1.8);
    const room = roomOf(plan);
    expect(inDoorway(layoutRoom(room).find((i) => i.slot === 'toilet')!, room)).toBe(false);
  });
});

describe('a bedroom with no floor but the door\'s for its bed', () => {
  it.each([[2, 2.6], [2, 2.8]])('%s × %s m has its bed and its wardrobe where the door is off the middle', (w, d) => {
    for (const door of [0.1, 0.9]) for (const styleId of STYLE_IDS) {
      const scene = generatedFlat(`bedroom-${w}x${d}`, oneRoomPlan('bedroom', w, d, { door, window: true }), catalog, styleId, 1);
      const room = roomOf(scene.plan);
      const issues = auditScene(scene).filter((i) => i.roomId === room.id);
      expect(scene.items.some((i) => i.roomId === room.id && i.slot === 'bed'), `${styleId}, door ${door}`).toBe(true);
      expect(issues.filter((i) => ['missing:bed', 'missing:wardrobe', 'door_zone', 'door_swing_blocked', 'floor_overlap'].some((c) => `${i.code}:${i.what}`.startsWith(c) || i.what === c))).toEqual([]);
    }
  });
});
