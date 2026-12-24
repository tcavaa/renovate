import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLATFORM_SETTINGS } from '@/lib/finance/money';

/** The settings row in memory: a read can be made to fail once, as a dropped connection does. */
const db = vi.hoisted(() => ({ row: null as Record<string, unknown> | null, failReads: 0, updates: [] as Array<Record<string, unknown>> }));
const defaults: Record<string, unknown> = { calculatorFeePerM2: '2.00', designFeePerM2: '12.00', storeCommissionPct: '5.00', workerCommissionPct: '5.00', ownItemPrice: '10.00', bankFeePct: '2.20', premiumMonthPrice: '15.00', premiumYearPrice: '120.00', professionalMonthPrice: '39.00', professionalYearPrice: '320.00', renderPrice: '7.00', materialsStoreId: null, planConfig: null };

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        orderBy: () => ({
          limit: async () => {
            if (db.failReads > 0) {
              db.failReads--;
              throw new Error('connection lost');
            }
            return db.row ? [db.row] : [];
          },
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          db.updates.push(values);
          db.row = { ...db.row, ...values };
          return { returning: async () => [db.row] };
        },
      }),
    }),
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        returning: async () => {
          db.row = { id: 1, updatedAt: new Date(), ...defaults, ...values };
          return [db.row];
        },
      }),
    }),
  },
}));

import { loadPlatformSettings, readPlatformSettings, savePlatformSettings, setMaterialsSupplier } from '@/lib/finance/settings';

beforeEach(() => {
  db.row = { id: 1, updatedAt: new Date(), ...defaults, premiumMonthPrice: '25.00', storeCommissionPct: '8.00', materialsStoreId: 7 };
  db.failReads = 0;
  db.updates = [];
});

describe('the platform settings', () => {
  it('changes only what it was given, so a failed read never writes the defaults over the prices', async () => {
    db.failReads = 1;
    await savePlatformSettings({ renderPrice: 9 }).catch(() => undefined);
    expect(db.row).toMatchObject({ premiumMonthPrice: '25.00', storeCommissionPct: '8.00', materialsStoreId: 7 });
    const saved = await savePlatformSettings({ renderPrice: 9 });
    expect(db.updates.at(-1)).toEqual({ renderPrice: '9' });
    expect(saved).toMatchObject({ renderPrice: 9, premiumMonthPrice: 25, materialsStoreId: 7 });
  });

  it('does not move the supplier, nor any price, on a failed read', async () => {
    db.failReads = 1;
    await expect(setMaterialsSupplier(3, false)).rejects.toThrow('connection lost');
    expect(db.updates).toEqual([]);
    await setMaterialsSupplier(7, false);
    expect(db.updates).toEqual([{ materialsStoreId: null }]);
  });

  it('makes the row on the first save, and saves nothing for an empty patch', async () => {
    db.row = null;
    expect(await savePlatformSettings({ premiumMonthPrice: 20 })).toMatchObject({ premiumMonthPrice: 20, storeCommissionPct: 5 });
    db.updates = [];
    expect(await savePlatformSettings({})).toMatchObject({ premiumMonthPrice: 20 });
    expect(db.updates).toEqual([]);
  });

  it('reads as the defaults for a price shown, and fails for the form that would save them', async () => {
    db.failReads = 1;
    expect(await loadPlatformSettings()).toMatchObject(DEFAULT_PLATFORM_SETTINGS);
    db.failReads = 1;
    await expect(readPlatformSettings()).rejects.toThrow('connection lost');
  });
});
