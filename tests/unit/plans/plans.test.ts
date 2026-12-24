import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAN_CONFIG,
  DEFAULT_PLAN_PRICES,
  normalizePlanConfig,
  plansWith,
  projectAllowance,
  activeSubscription,
  addMonths,
  currentPlan,
  featuresOf,
  freeRendersLeft,
  hasFeature,
  planPaidUntil,
  planPurchase,
  projectsLeft,
  settlePurchase,
  requiredPlan,
  subscriptionMonth,
  unusedCredit,
  type SubscriptionSpan,
} from '@/lib/plans/plans';

const d = (iso: string) => new Date(iso);
const sub = (patch: Partial<SubscriptionSpan>): SubscriptionSpan => ({ id: 1, plan: 'premium', period: 'month', startsAt: d('2026-10-01T10:00:00Z'), endsAt: d('2026-11-01T10:00:00Z'), amount: 15, ...patch });

describe('what each plan has', () => {
  it('gives Free none of the paid features, Premium the catalogue, upload and moving, Professional all', () => {
    expect(Object.values(featuresOf('free')).some(Boolean)).toBe(false);
    expect(featuresOf('premium')).toEqual({ planUpload: true, catalog: true, moveFurniture: true, walk: false, renders: false, ownItems: false });
    expect(Object.values(featuresOf('professional')).every(Boolean)).toBe(true);
  });

  it('names the lowest plan a feature comes with', () => {
    expect(requiredPlan('catalog')).toBe('premium');
    expect(requiredPlan('walk')).toBe('professional');
    expect(hasFeature('professional', 'planUpload')).toBe(true);
  });

  it('follows what admin set each plan to include', () => {
    const config = normalizePlanConfig({ features: { free: ['planUpload'], premium: ['planUpload', 'walk'] }, projects: { premium: null, professional: 3 }, freeRenders: { premium: 9 } });
    expect(hasFeature('free', 'planUpload', config)).toBe(true);
    expect(hasFeature('premium', 'catalog', config)).toBe(false);
    // What was not sent stays the default.
    expect(config.features.professional).toEqual(DEFAULT_PLAN_CONFIG.features.professional);
    expect(plansWith('walk', config)).toEqual(['premium', 'professional']);
    expect(requiredPlan('catalog', config)).toBe('professional');
    expect(requiredPlan('catalog', normalizePlanConfig({ features: { premium: [], professional: [] } }))).toBeNull();
    expect(projectAllowance('premium', config)).toEqual({ limit: null, per: 'month' });
    expect(projectsLeft('premium', 99, config)).toBeNull();
    expect(projectsLeft('professional', 2, config)).toBe(1);
    // Free renders need the feature: Premium's 9 count only once it has renders.
    expect(freeRendersLeft('premium', 0, config)).toBe(0);
    expect(freeRendersLeft('premium', 2, normalizePlanConfig({ features: { premium: ['renders'] }, freeRenders: { premium: 9 } }))).toBe(7);
  });

  it('makes a stored configuration whole, whatever it holds', () => {
    expect(normalizePlanConfig(null)).toEqual(DEFAULT_PLAN_CONFIG);
    const odd = normalizePlanConfig({ features: { free: ['walk', 'walk', 'nonsense'] }, projects: { free: -4, premium: 2.6, professional: 'x' }, freeRenders: { professional: 1e9 } });
    expect(odd.features.free).toEqual(['walk']);
    expect(odd.projects).toEqual({ free: 0, premium: 3, professional: 10 });
    expect(odd.freeRenders.professional).toBe(10_000);
  });

  it('counts the projects and the free renders left', () => {
    expect(projectsLeft('free', 1)).toBe(1);
    expect(projectsLeft('free', 2)).toBe(0);
    expect(projectsLeft('premium', 5)).toBe(0);
    expect(projectsLeft('professional', 4)).toBe(6);
    expect(freeRendersLeft('professional', 1)).toBe(2);
    expect(freeRendersLeft('professional', 7)).toBe(0);
    expect(freeRendersLeft('premium', 0)).toBe(0);
  });
});

describe('months', () => {
  it('keeps the day of the month, or the month\'s last day when it is shorter', () => {
    expect(addMonths(d('2026-01-31T09:00:00Z'), 1).toISOString()).toBe('2026-02-28T09:00:00.000Z');
    expect(addMonths(d('2028-01-31T09:00:00Z'), 1).toISOString()).toBe('2028-02-29T09:00:00.000Z');
    expect(addMonths(d('2026-10-20T12:00:00Z'), 12).toISOString()).toBe('2027-10-20T12:00:00.000Z');
  });

  it('finds the month of a subscription that holds now, counted from its start without drifting', () => {
    const start = d('2026-01-31T09:00:00Z');
    expect(subscriptionMonth(start, d('2026-02-10T00:00:00Z'))).toEqual({ from: start, to: d('2026-02-28T09:00:00Z') });
    // March's month starts on the 31st again, not the 28th.
    expect(subscriptionMonth(start, d('2026-03-31T09:00:00Z')).from.toISOString()).toBe('2026-03-31T09:00:00.000Z');
    expect(subscriptionMonth(start, d('2026-12-31T08:59:59Z')).from.toISOString()).toBe('2026-11-30T09:00:00.000Z');
    expect(subscriptionMonth(start, start).from).toEqual(start);
  });
});

describe('which plan holds', () => {
  const now = d('2026-10-20T00:00:00Z');

  it('is Free with nothing in force, and the highest plan when two overlap', () => {
    expect(currentPlan([], now)).toBe('free');
    expect(currentPlan([sub({ endsAt: d('2026-10-19T00:00:00Z') })], now)).toBe('free');
    expect(currentPlan([sub({ startsAt: d('2026-10-25T00:00:00Z'), endsAt: d('2026-11-25T00:00:00Z') })], now)).toBe('free');
    const both = [sub({}), sub({ id: 2, plan: 'professional', amount: 0 })];
    expect(activeSubscription(both, now)?.id).toBe(2);
  });

  it('is paid for until the end of a run of renewals', () => {
    const rows = [sub({}), sub({ id: 2, startsAt: d('2026-11-01T10:00:00Z'), endsAt: d('2026-12-01T10:00:00Z') })];
    expect(planPaidUntil(rows, 'premium', now)?.toISOString()).toBe('2026-12-01T10:00:00.000Z');
    // A gap ends the run.
    const gap = [sub({}), sub({ id: 2, startsAt: d('2026-11-05T10:00:00Z'), endsAt: d('2026-12-05T10:00:00Z') })];
    expect(planPaidUntil(gap, 'premium', now)?.toISOString()).toBe('2026-11-01T10:00:00.000Z');
  });
});

describe('buying a plan', () => {
  const now = d('2026-10-16T10:00:00Z');

  it('starts a new plan now, for a month or a year, at its price', () => {
    const p = planPurchase([], 'premium', 'year', DEFAULT_PLAN_PRICES, now);
    expect(p).toMatchObject({ ok: true, kind: 'new', price: 120, credit: 0, amount: 120 });
    if (p.ok) expect(p.endsAt.toISOString()).toBe('2027-10-16T10:00:00.000Z');
  });

  it('renews the plan in force from the end of what is paid for', () => {
    const p = planPurchase([sub({})], 'premium', 'month', DEFAULT_PLAN_PRICES, now);
    expect(p).toMatchObject({ ok: true, kind: 'renew', amount: 15 });
    if (p.ok) {
      expect(p.startsAt.toISOString()).toBe('2026-11-01T10:00:00.000Z');
      expect(p.endsAt.toISOString()).toBe('2026-12-01T10:00:00.000Z');
    }
  });

  it('upgrades at once, the unused part of the lower plan off the price', () => {
    // 16 days of a 31-day 15 ₾ month are left (about 7.74 ₾), and a renewal bought ahead counts whole.
    const rows = [sub({}), sub({ id: 2, startsAt: d('2026-11-01T10:00:00Z'), endsAt: d('2026-12-01T10:00:00Z') })];
    const p = planPurchase(rows, 'professional', 'month', DEFAULT_PLAN_PRICES, now);
    expect(p.ok && p.kind).toBe('upgrade');
    if (p.ok) {
      expect(p.startsAt).toEqual(now);
      expect(p.credit).toBeCloseTo(15 * (16 / 31) + 15, 1);
      expect(p.amount).toBeCloseTo(39 - p.credit, 2);
      expect(p.supersedes).toEqual([1, 2]);
    }
  });

  it('turns the credit past the price into more time of the new plan, so no paid value is lost', () => {
    // A year's Premium bought today for 120 ₾, then a month's Professional for 39 ₾: 81 ₾ were lost.
    const rows = [sub({ period: 'year', startsAt: now, endsAt: d('2027-10-16T10:00:00Z'), amount: 120 })];
    const p = planPurchase(rows, 'professional', 'month', DEFAULT_PLAN_PRICES, now);
    expect(p).toMatchObject({ ok: true, kind: 'upgrade', credit: 39, amount: 0, surplus: 81 });
    if (p.ok) {
      // 120 ₾ at 39 ₾ a 31-day month.
      const days = (p.endsAt.getTime() - now.getTime()) / 86_400_000;
      expect(days).toBeCloseTo((31 * 120) / 39, 3);
    }
  });

  it('leaves the lower plan running under one that costs nothing: there is no price to turn its value into time at', () => {
    const rows = [sub({})];
    const p = planPurchase(rows, 'professional', 'month', { ...DEFAULT_PLAN_PRICES, professional: { month: 0, year: 0 } }, now);
    expect(p).toMatchObject({ ok: true, kind: 'upgrade', credit: 0, amount: 0, surplus: 0, supersedes: [] });
  });

  it('refuses a lower plan while a higher one runs, saying until when', () => {
    const p = planPurchase([sub({ plan: 'professional', amount: 39 })], 'premium', 'month', DEFAULT_PLAN_PRICES, now);
    expect(p).toEqual({ ok: false, reason: 'lower', until: d('2026-11-01T10:00:00Z') });
  });

  it('counts a granted plan as no credit', () => {
    expect(unusedCredit([sub({ amount: 0 })], now)).toBe(0);
  });
});

describe('settling a payment for a plan', () => {
  const quotedAt = d('2026-10-16T10:00:00Z');
  const settledAt = d('2026-10-16T10:20:00Z');
  const quote = (rows: SubscriptionSpan[]) => {
    const p = planPurchase(rows, 'professional', 'month', DEFAULT_PLAN_PRICES, quotedAt);
    if (!p.ok) throw new Error('refused');
    return { plan: 'professional' as const, period: 'month' as const, amount: p.amount, credit: p.credit, quotedAt };
  };

  it('gives the whole period for the price less the credit, however long the card took', () => {
    const rows = [sub({})];
    const s = settlePurchase(rows, quote(rows), settledAt);
    expect(s).toMatchObject({ kind: 'upgrade', share: 1, supersedes: [1] });
    expect(s.startsAt).toEqual(settledAt);
    expect(s.endsAt.toISOString()).toBe('2026-11-16T10:20:00.000Z');
  });

  it('spends the credit once: a second payment quoted on it buys the time its own money pays for, after the first', () => {
    const paid = quote([sub({})]);
    const first = settlePurchase([sub({})], paid, settledAt);
    // The first upgrade cut Premium short; only what it bought is live now.
    const rows = [sub({ id: 2, plan: 'professional', amount: paid.amount, startsAt: first.startsAt, endsAt: first.endsAt })];
    const second = settlePurchase(rows, paid, d('2026-10-16T10:30:00Z'));
    expect(second.kind).toBe('renew');
    expect(second.supersedes).toEqual([]);
    expect(second.startsAt).toEqual(first.endsAt);
    expect(second.share).toBeCloseTo(paid.amount / 39, 6);
    const month = d('2026-12-16T10:20:00Z').getTime() - first.endsAt.getTime();
    expect(second.endsAt.getTime() - second.startsAt.getTime()).toBeCloseTo((month * paid.amount) / 39, -1);
  });

  it('gives a payment with no credit its whole period, a renewal after the one bought meanwhile', () => {
    const paid = { plan: 'premium' as const, period: 'month' as const, amount: 15, credit: 0, quotedAt };
    expect(settlePurchase([sub({})], paid, settledAt)).toMatchObject({ kind: 'renew', share: 1, startsAt: d('2026-11-01T10:00:00Z'), endsAt: d('2026-12-01T10:00:00Z') });
  });

  it('queues a lower plan after the higher one and after what of it is queued already', () => {
    const paid = { plan: 'premium' as const, period: 'month' as const, amount: 15, credit: 0, quotedAt };
    const pro = sub({ id: 5, plan: 'professional', amount: 39 });
    const one = settlePurchase([pro], paid, settledAt);
    expect(one).toMatchObject({ kind: 'queued', startsAt: pro.endsAt, share: 1 });
    const two = settlePurchase([pro, sub({ id: 6, startsAt: one.startsAt, endsAt: one.endsAt })], paid, settledAt);
    expect(two.startsAt).toEqual(one.endsAt);
  });

  it('counts a renewal of the lower plan bought since the quote as more time', () => {
    const paid = quote([sub({})]);
    const s = settlePurchase([sub({}), sub({ id: 2, startsAt: d('2026-11-01T10:00:00Z'), endsAt: d('2026-12-01T10:00:00Z') })], paid, settledAt);
    expect(s.supersedes).toEqual([1, 2]);
    expect(s.share).toBeCloseTo((39 + 15) / 39, 6);
  });

  it('gives a payment from before its credit was kept its whole period', () => {
    expect(settlePurchase([sub({})], { ...quote([sub({})]), credit: null }, settledAt).share).toBe(1);
  });
});
