import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { designSceneSchema, floorPlanSchema } from '@/lib/validations/design.schema';
import { compareWithBaseline, measureGeneration, runName, sortedCounts, type GenerationBaseline } from '../../helpers/generationAudit';
import { fixtureCatalog, fixturePlans, GENERATION_FIXTURES_DIR } from '../../helpers/generationFixtures';

/**
 * Whole flats, generated from real plans with the real catalogue (tests/fixtures/generation), and
 * held to a baseline: what the whole-flat check (`lib/design/sceneAudit`) finds in them may only go
 * down. A count that rises is a regression — fix it. One that falls is a fix — record it with
 * `pnpm audit:generation --write-baseline`, and the next change is held to the better number.
 * docs/design-studio/generation-audit.md lists what each count is and why it is not zero yet.
 */
describe('generating whole flats', () => {
  const baseline = JSON.parse(readFileSync(path.join(GENERATION_FIXTURES_DIR, 'baseline.json'), 'utf8')) as GenerationBaseline;
  // What the save route would refuse (`saveDesignSchema`): a generated flat that cannot be saved is lost.
  const unsaveable: string[] = [];
  const measure = measureGeneration(fixturePlans(), fixtureCatalog(), baseline.seeds, (run, scene) => {
    const plan = floorPlanSchema.safeParse(scene.plan);
    const parsed = designSceneSchema.safeParse({ styleId: run.styleId, mode: 'full', budgetGel: null, items: scene.items, finishes: scene.finishes, decor: scene.decor, electrical: scene.electrical, generation: scene.generation });
    for (const issue of [...(plan.success ? [] : plan.error.issues), ...(parsed.success ? [] : parsed.error.issues)]) unsaveable.push(`${runName(run)}: ${issue.path.join('.')} ${issue.message}`);
  });
  const moved = compareWithBaseline(measure.counts, baseline.counts);

  it('generates flats that can be saved', () => {
    expect(unsaveable).toEqual([]);
  });

  it('generates every fixture plan in every style', () => {
    expect(measure.flats).toBe(baseline.flats);
    expect(measure.rooms).toEqual(baseline.rooms);
  });

  it('is no worse than the baseline', () => {
    expect(moved.worse, 'generation got worse — see `pnpm audit:generation --examples`').toEqual([]);
  });

  it('has its improvements recorded', () => {
    expect(moved.better, 'generation got better — record it: `pnpm audit:generation --write-baseline`').toEqual([]);
  });

  it('keeps what was fixed at zero', () => {
    // Fixed once, never again: add a metric here in the commit that takes it to zero.
    const fixed: string[] = [
      'socket_in_radiator',
      'rule:socket_in_splash',
      'two_main_lights',
      // No spot under a hanging lamp, every lamp over what it lights (Nini, decision 10b).
      'spot_under_pendant',
      'pendant_off_surface',
      // Nothing hangs past its wall's end, through the ceiling or across a door or a window (`hangFault`).
      'hung_past_wall',
      'hung_across_opening',
      // Nor into what stands below it (a lamp's shade before the TV).
      'hung_into_floor',
      // A TV hangs at seated eye level, over a low unit (`TV_CENTRE_M`).
      'tv_too_high',
      // Wall cabinets hang over a run, never on a bare wall.
      'cabinets_no_run',
      'missing:living_room:sofa',
      // Every bedroom has its bed and its wardrobe (Nini, decision 3.2: the bed's ladder, the wardrobe a must).
      'missing:bedroom:bed',
      'missing:bedroom:wardrobe',
      // Every living room has its TV, every studio its sofa, unit and TV, and no unit stands free of the
      // walls (Nini, decisions 1, 2 and 3.3: the free sofa and the living room's ladder).
      'missing:living_room:tv',
      'missing:studio:sofa',
      'missing:studio:tv',
      'missing:studio:tv_unit',
      'tv_unit_off_wall',
      // A studio laid out as one space (Nini, decisions 2, 3.3 and 3.4): its kitchen placed by the water
      // and the doors keeps its run, its fridge and its table; no TV unit on an open line; and a living
      // room's ladder that may give up its decor for its TV's wall keeps every unit.
      'missing:studio:kitchen_run',
      'missing:studio:fridge',
      'missing:studio:dining_table/kitchen_island',
      'missing:living_room:tv_unit',
      'on_open_line',
      // Every balcony is furnished: its compact table and chairs, or at least a planter (Nini, decision 3.6).
      'missing:balcony:dining_table/plant',
      'basin_in_air',
      'hung_clash',
      'in_shower_tray',
      'joinery_in_tray',
      'joinery_in_door_zone',
      'joinery_tight',
      'wardrobe_blocked',
      'in_joinery',
      'floor_overlap',
      'out_of_room',
    ];
    const counts = sortedCounts(measure.counts);
    for (const metric of fixed) expect(counts[metric] ?? 0, metric).toBe(0);
    // Nothing is left arranged round a piece that is not there (`lib/design/relations`).
    expect(Object.keys(counts).filter((metric) => metric.startsWith('orphan:'))).toEqual([]);
  });
});
