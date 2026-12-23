import { eq } from 'drizzle-orm';
import { asc } from '@/lib/db/order';
import { db } from '@/lib/db';
import { rates } from '@/lib/db/schema';
import { rateSchema, toRateRow } from '@/lib/validations/rate.schema';
import { readJson } from '@/lib/api/body';
import { API_ERRORS, fail, handle, ok, requireAdmin } from '@/lib/api/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Every rate, active or not — the calculator filters on the client, admin needs them all. */
export const GET = handle('GET /api/calculator/rates', 'Failed to load rates', async () => {
  const rows = await db
    .select()
    .from(rates)
    .orderBy(asc(rates.phase), asc(rates.sortOrder), asc(rates.id));
  return ok(rows);
});

export const POST = handle('POST /api/calculator/rates', 'Failed to create rate', async (req) => {
  const admin = await requireAdmin();
  if (admin.response) return admin.response;

  const parsed = rateSchema.safeParse(await readJson(req));
  if (!parsed.success) return fail(parsed.error.message, 400);

  const existing = await db.select({ id: rates.id }).from(rates).where(eq(rates.key, parsed.data.key)).limit(1);
  if (existing.length) return fail(API_ERRORS.RATE_KEY_EXISTS, 409);

  const [row] = await db.insert(rates).values(toRateRow(parsed.data)).returning();
  return ok(row, { status: 201 });
});
