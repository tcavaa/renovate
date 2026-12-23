import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payment } from '@/lib/db/schema';

/**
 * What an approved subscription payment and a covered upgrade write (`lib/plans/server`), against
 * the `subscriptions` rows in memory: the drizzle operators are predicates over plain rows, so the
 * real conditions decide what is cut short. The credit is spent once and no money buys nothing
 * (docs/subscriptions.md#buying-a-plan-prepaid-no-auto-renew).
 */

type Row = Record<string, unknown>;
type Pred = (row: Row) => boolean;
const store = vi.hoisted(() => ({ rows: [] as Row[], table: null as unknown, locks: 0 }));

vi.mock('drizzle-orm', async (importActual) => {
  const actual = await importActual<typeof import('drizzle-orm')>();
  const key = (col: unknown) => Object.entries(actual.getTableColumns(store.table as never)).find(([, v]) => v === col)![0];
  const compare = (test: (a: number, b: number) => boolean) => (col: unknown, v: Date): Pred => (r) => test((r[key(col)] as Date).getTime(), v.getTime());
  return {
    ...actual,
    eq: (col: unknown, v: unknown): Pred => (r) => r[key(col)] === v,
    and: (...ps: Pred[]): Pred => (r) => ps.every((p) => p(r)),
    inArray: (col: unknown, vs: unknown[]): Pred => (r) => vs.includes(r[key(col)]),
    gt: compare((a, b) => a > b),
    gte: compare((a, b) => a >= b),
    lt: compare((a, b) => a < b),
    // Only `endsAt = startsAt` is written as sql here; the lock is counted.
    sql: () => (r: Row) => r.startsAt,
  };
});
vi.mock('@/lib/db/order', () => ({ asc: () => null, desc: () => null }));
vi.mock('@/lib/db', () => {
  const tx = {
    execute: async () => void (store.locks += 1),
    select: () => ({ from: () => ({ where: (p: Pred) => ({ orderBy: async () => store.rows.filter(p).sort((a, b) => Number(a.startsAt) - Number(b.startsAt)).map((r) => ({ ...r })) }) }) }),
    update: () => ({
      set: (values: Row) => ({
        where: async (p: Pred) => {
          for (const r of store.rows.filter(p)) for (const [k, v] of Object.entries(values)) r[k] = typeof v === 'function' ? v(r) : v;
        },
      }),
    }),
    insert: () => ({ values: async (v: Row) => void store.rows.push({ id: store.rows.length + 1, ...v }) }),
  };
  return { db: { ...tx, transaction: async (fn: (t: unknown) => unknown) => fn(tx) } };
});
vi.mock('@/auth', () => ({ auth: async () => null }));
vi.mock('@/lib/log', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { db } from '@/lib/db';
import { subscriptions } from '@/lib/db/schema';
import { log } from '@/lib/log';
import { DEFAULT_PLAN_PRICES } from '@/lib/plans/plans';
import { activateFreeUpgrade, activateSubscription } from '@/lib/plans/server';

const d = (iso: string) => new Date(iso);
const quotedAt = d('2026-10-16T10:00:00Z');
const premium = (patch: Row = {}): Row => ({ id: 1, userId: 35, plan: 'premium', period: 'month', startsAt: d('2026-10-01T10:00:00Z'), endsAt: d('2026-11-01T10:00:00Z'), amount: '15.00', paymentId: 1, ...patch });
/** 16 of 31 days of a 15 ₾ month left: 7.74 ₾ off 39 ₾. */
const upgrade = (id: number): Payment => ({ id, orderId: `remonti-sub-${id}`, userId: 35, purpose: 'subscription', plan: 'professional', billingPeriod: 'month', amount: '31.26', planCredit: '7.74', createdAt: quotedAt }) as unknown as Payment;
const settle = (payment: Payment, at: string) => activateSubscription(db as never, payment, d(at));
const days = (r: Row) => ((r.endsAt as Date).getTime() - (r.startsAt as Date).getTime()) / 86_400_000;

beforeEach(() => {
  store.table = subscriptions;
  store.rows = [premium()];
  store.locks = 0;
  vi.clearAllMocks();
});

describe('two payments quoted on one credit', () => {
  it('spend it once: the first upgrades for the whole month, the second buys what its money is worth after it', async () => {
    await settle(upgrade(2), '2026-10-16T10:10:00Z');
    await settle(upgrade(3), '2026-10-16T10:20:00Z');
    const [lower, first, second] = store.rows;
    expect(lower.endsAt).toEqual(d('2026-10-16T10:10:00Z'));
    expect(first).toMatchObject({ plan: 'professional', startsAt: d('2026-10-16T10:10:00Z'), endsAt: d('2026-11-16T10:10:00Z'), amount: '31.26', paymentId: 2 });
    expect(second.startsAt).toEqual(first.endsAt);
    // The 30 days from 16 November, for 31.26 of 39 ₾.
    expect(days(second)).toBeCloseTo((30 * 31.26) / 39, 2);
    expect(log.warn).toHaveBeenCalledTimes(1);
    // Decided under the person's lock, both times.
    expect(store.locks).toBe(2);
  });
});

describe('an upgrade the credit covers', () => {
  beforeEach(() => {
    store.rows = [premium({ period: 'year', endsAt: d('2027-10-16T10:00:00Z'), startsAt: quotedAt, amount: '120.00' })];
  });

  it('is bought with no card, what is left of the credit as more time', async () => {
    expect(await activateFreeUpgrade(35, 'professional', 'month', DEFAULT_PLAN_PRICES, quotedAt)).toBe(true);
    expect(days(store.rows[1])).toBeCloseTo((31 * 120) / 39, 2);
    expect(store.rows[0].endsAt).toEqual(quotedAt);
  });

  it('is bought once: a second click finds its credit spent and gets nothing for nothing', async () => {
    await activateFreeUpgrade(35, 'professional', 'month', DEFAULT_PLAN_PRICES, quotedAt);
    expect(await activateFreeUpgrade(35, 'professional', 'month', DEFAULT_PLAN_PRICES, d('2026-10-16T10:00:01Z'))).toBe(false);
    expect(store.rows).toHaveLength(2);
  });
});
