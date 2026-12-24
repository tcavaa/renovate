import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { RATE_RULES, rateLimited } from '@/lib/api/rateLimit';
import { readJson } from '@/lib/api/body';
import { API_ERRORS, fail, handle, ok } from '@/lib/api/route';
import { consumeToken } from '@/lib/auth/tokens';
import { clearFailures } from '@/lib/auth/lockout';
import { forgetAccount } from '@/lib/auth/accountClaims';
import { log } from '@/lib/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  token: z.string().min(16).max(128),
  password: z.string().min(8).max(100),
});

/** Finishes a password reset: spends the token, stores the new hash, clears any lockout. */
export const POST = handle('POST /api/auth/reset', 'Failed to reset password', async (req) => {
  const limited = await rateLimited(req, RATE_RULES.login);
  if (limited) return limited;

  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return fail(parsed.error.message, 400);

  // The link is spent with the password it sets: a write that fails leaves it good for another try.
  const userId = await db.transaction(async (tx) => {
    const owner = await consumeToken(parsed.data.token, 'reset_password', tx);
    if (!owner) return null;
    await tx
      .update(users)
      .set({
        passwordHash: await bcrypt.hash(parsed.data.password, 10),
        // Every session signed in before this one ends: whoever knew the old password is out.
        sessionVersion: sql`${users.sessionVersion} + 1`,
        // Proving control of the inbox verifies the address as a side effect.
        emailVerifiedAt: new Date(),
      })
      .where(eq(users.id, owner));
    return owner;
  });
  if (!userId) return fail(API_ERRORS.INVALID_TOKEN, 400);
  forgetAccount(userId);

  const user = await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
  if (user[0]) await clearFailures(user[0].email);

  log.info('password reset completed', { userId });
  return ok({ reset: true });
});
