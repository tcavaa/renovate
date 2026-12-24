import { describe, expect, it } from 'vitest';
import { box } from '@/lib/design/layout/composition';
import { inDoorway } from '@/lib/design/layout/manipulate';
import { ruleViolations } from '@/lib/design/rules/ruleChecks';
import { auditScene } from '@/lib/design/layout/sceneAudit';
import { STYLE_IDS } from '@/lib/design/styles';
import { KITCHEN_RUN_M } from '@/lib/design/rules/rules';
import { generatedFlat } from '../../helpers/generationAudit';
import { fixtureCatalog } from '../../helpers/generationFixtures';
import { oneRoomPlan } from '../../helpers/oneRoom';

// Kitchens 1.6-1.8 m wide had no fridge: the run with the fridge at its end counted 1.25 m of worktop, its
// leg refused because the fridge, 10 cm deeper than the run, stood that far into the floor before the leg.
const catalog = fixtureCatalog();

describe('a narrow kitchen', () => {
  it.each([1.6, 1.7, 1.8])('%s m wide has its fridge, its door opening and a way to it', (w) => {
    for (const door of [0.1, 0.5]) for (const styleId of STYLE_IDS) {
      const scene = generatedFlat(`kitchen-${w}`, oneRoomPlan('kitchen', w, 3, { door, window: true }), catalog, styleId, 1);
      const room = scene.plan.rooms.find((r) => r.name === 'x')!;
      const items = scene.items.filter((i) => i.roomId === room.id);
      const fridge = items.find((i) => i.slot === 'fridge')!;
      expect(fridge, `${styleId}, door ${door}`).toBeDefined();
      expect(inDoorway(fridge, room)).toBe(false);
      // What is free before it, across the room: 60 cm at least.
      const b = box(fridge);
      const xs = room.polygon.map((p) => p.x);
      const free = Math.sin(fridge.rotation) > 0 ? Math.max(...xs) - b.maxX : b.minX - Math.min(...xs);
      expect(free).toBeGreaterThan(0.6);
      // The worktop, the corner turned, is a small kitchen's still.
      const worktop = items.filter((i) => i.slot === 'kitchen_run').reduce((m, i) => m + i.size.width, 0);
      expect(worktop).toBeGreaterThanOrEqual(KITCHEN_RUN_M.small);
      expect(auditScene(scene).filter((i) => i.roomId === room.id && ['floor_overlap', 'door_zone'].includes(i.code))).toEqual([]);
      expect(ruleViolations(scene.plan, scene.items).filter((v) => v.roomId === room.id && v.code === 'door_swing_blocked')).toEqual([]);
    }
  });
});
