import { eq } from 'drizzle-orm';
import { asc } from '@/lib/db/order';
import { db } from '@/lib/db';
import { platformSettings, type PlatformSettingsRow } from '@/lib/db/schema';
import { log } from '@/lib/log';
import { DEFAULT_PLATFORM_SETTINGS, type PlatformSettings } from './money';
import { DEFAULT_PLAN_CONFIG, normalizePlanConfig, type PlanConfig } from '@/lib/plans/plans';

/**
 * The one row of `platform_settings`, or the defaults when it is empty or missing.
 *
 * Same contract as the rate book: an unseeded table is not an error, and admin's change
 * takes effect on the next request without a restart. Every price the platform charges for
 * itself is read through here — the plans' prices, the partner commission, the price of an own
 * item and of a render, and the bank's commission every card payment shows.
 */
export interface PlatformSettingsWithMeta extends PlatformSettings {
  /** The store that supplies the rate book's construction materials; null = nobody yet. */
  materialsStoreId: number | null;
  /** What each plan includes (docs/subscriptions.md), made whole. */
  planConfig: PlanConfig;
  updatedAt: Date | null;
}

/** What admin's settings form may change. */
export type PlatformSettingsPatch = Partial<PlatformSettings> & { materialsStoreId?: number | null; planConfig?: PlanConfig };

function fromRow(row: PlatformSettingsRow): PlatformSettingsWithMeta {
  return {
    calculatorFeePerM2: Number(row.calculatorFeePerM2),
    designFeePerM2: Number(row.designFeePerM2),
    storeCommissionPct: Number(row.storeCommissionPct),
    workerCommissionPct: Number(row.workerCommissionPct),
    ownItemPrice: Number(row.ownItemPrice),
    bankFeePct: Number(row.bankFeePct),
    premiumMonthPrice: Number(row.premiumMonthPrice),
    premiumYearPrice: Number(row.premiumYearPrice),
    professionalMonthPrice: Number(row.professionalMonthPrice),
    professionalYearPrice: Number(row.professionalYearPrice),
    renderPrice: Number(row.renderPrice),
    materialsStoreId: row.materialsStoreId ?? null,
    planConfig: normalizePlanConfig(row.planConfig),
    updatedAt: row.updatedAt,
  };
}

/** The row as it is, or the defaults when there is none yet. A read that fails throws: whatever is to be saved again is read through this one. */
export async function readPlatformSettings(): Promise<PlatformSettingsWithMeta> {
  const rows = await db.select().from(platformSettings).orderBy(asc(platformSettings.id)).limit(1);
  return rows[0] ? fromRow(rows[0]) : { ...DEFAULT_PLATFORM_SETTINGS, materialsStoreId: null, planConfig: DEFAULT_PLAN_CONFIG, updatedAt: null };
}

/** The same, with the defaults for a read that failed too: for a page or a figure, never for a save or the form that makes one. */
export async function loadPlatformSettings(): Promise<PlatformSettingsWithMeta> {
  try {
    return await readPlatformSettings();
  } catch (e) {
    log.warn('platform settings unavailable, using defaults', { err: e });
    return { ...DEFAULT_PLATFORM_SETTINGS, materialsStoreId: null, planConfig: DEFAULT_PLAN_CONFIG, updatedAt: null };
  }
}

/**
 * A store made (or unmade) the construction materials' supplier from its own form: ticked, the
 * materials go to it — whoever had them before; unticked on the store that has them, to nobody.
 */
export async function setMaterialsSupplier(storeId: number, supplies: boolean): Promise<void> {
  const current = await readPlatformSettings();
  if (supplies && current.materialsStoreId !== storeId) await savePlatformSettings({ materialsStoreId: storeId });
  else if (!supplies && current.materialsStoreId === storeId) await savePlatformSettings({ materialsStoreId: null });
}

/** The settings that are figures; each is a decimal column of the same name. */
const FIGURES = Object.keys(DEFAULT_PLATFORM_SETTINGS) as Array<keyof PlatformSettings>;

/** Writes the settings given and no others: what the patch leaves out is not read and written back, so it cannot change. */
export async function savePlatformSettings(patch: PlatformSettingsPatch): Promise<PlatformSettingsWithMeta> {
  const values: Partial<typeof platformSettings.$inferInsert> = {};
  for (const key of FIGURES) {
    const figure = patch[key];
    if (figure != null) values[key] = String(figure);
  }
  if (patch.materialsStoreId !== undefined) values.materialsStoreId = patch.materialsStoreId;
  if (patch.planConfig) values.planConfig = normalizePlanConfig(patch.planConfig);
  if (Object.keys(values).length === 0) return readPlatformSettings();

  const existing = await db.select({ id: platformSettings.id }).from(platformSettings).orderBy(asc(platformSettings.id)).limit(1);
  const [row] = existing[0]
    ? await db.update(platformSettings).set(values).where(eq(platformSettings.id, existing[0].id)).returning()
    : await db.insert(platformSettings).values(values).returning();
  return fromRow(row);
}
