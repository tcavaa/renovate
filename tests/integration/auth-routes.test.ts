import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';

/**
 * Partner registration and the password reset, over an in-memory database that rolls a failed
 * transaction back and evaluates a conditional update on the rows as they are when it runs.
 */

type Row = Record<string, unknown>;
const mem = vi.hoisted(() => ({ users: [] as Row[], stores: [] as Row[], workers: [] as Row[], auth_tokens: [] as Row[], failUsers: null as null | (() => unknown), nextId: 1 }));

vi.mock('drizzle-orm', async (importOriginal) => {
  const original = await importOriginal<typeof import('drizzle-orm')>();
  type Test = (row: Row) => boolean;
  const field = (column: { name: string }) => column.name.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
  return {
    ...original,
    eq: (column: { name: string }, value: unknown): Test => (row) => row[field(column)] === value,
    gt: (column: { name: string }, value: Date): Test => (row) => (row[field(column)] as Date) > value,
    isNull: (column: { name: string }): Test => (row) => row[field(column)] == null,
    and: (...tests: Test[]): Test => (row) => tests.every((t) => t(row)),
  };
});

vi.mock('@/lib/db', async () => {
  const { getTableName } = await import('drizzle-orm');
  const tableOf = (table: never) => mem[getTableName(table) as 'users' | 'stores' | 'workers' | 'auth_tokens'];
  const tick = () => new Promise((resolve) => setTimeout(resolve, 1));
  const lazy = (run: () => Row[]) => {
    const go = async () => {
      await tick();
      return run();
    };
    const query = { limit: () => query, returning: () => query, then: (ok: (rows: Row[]) => unknown, no: (e: unknown) => unknown) => go().then(ok, no) };
    return query;
  };
  const run = {
    select: () => ({ from: (table: never) => ({ where: (test: (row: Row) => boolean) => lazy(() => tableOf(table).filter(test).map((r) => ({ ...r }))) }) }),
    insert: (table: never) => ({
      values: (values: Row) =>
        lazy(() => {
          if (tableOf(table) === mem.users && mem.failUsers) throw mem.failUsers();
          const row = { ...values, id: mem.nextId++ };
          tableOf(table).push(row);
          return [row];
        }),
    }),
    update: (table: never) => ({
      set: (values: Row) => ({
        where: (test: (row: Row) => boolean) =>
          lazy(() => {
            const hit = tableOf(table).filter(test);
            for (const row of hit) Object.assign(row, values);
            return hit;
          }),
      }),
    }),
  };
  return {
    db: {
      ...run,
      transaction: async (fn: (tx: typeof run) => Promise<unknown>) => {
        const lengths = { stores: mem.stores.length, workers: mem.workers.length, users: mem.users.length };
        try {
          return await fn(run);
        } catch (e) {
          for (const key of ['stores', 'workers', 'users'] as const) mem[key].length = lengths[key];
          throw e;
        }
      },
    },
  };
});

vi.mock('@/auth', () => ({ auth: async () => null }));
vi.mock('@/lib/api/rateLimit', () => ({ RATE_RULES: {}, rateLimited: async () => null }));
vi.mock('@/lib/api/after', () => ({ afterResponse: () => undefined }));
vi.mock('@/lib/i18n/server', () => ({ getT: async () => ({}) }));
vi.mock('@/lib/auth/lockout', () => ({ clearFailures: async () => undefined }));
vi.mock('@/lib/auth/accountClaims', () => ({ forgetAccount: () => undefined }));

const post = (url: string, body: unknown) => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const ctx = { params: Promise.resolve({}) };

beforeEach(() => {
  Object.assign(mem, { failUsers: null, nextId: 1 });
  for (const key of ['users', 'stores', 'workers', 'auth_tokens'] as const) mem[key].length = 0;
});

describe('POST /api/auth/register-partner', () => {
  const store = { kind: 'store', name: 'ნინო', email: 'Shop@example.com', password: 'long-enough', storeName: 'ავეჯი' };
  const register = async (body: unknown) => {
    const { POST } = await import('@/app/api/auth/register-partner/route');
    const res = await POST(post('http://localhost/api/auth/register-partner', body), ctx);
    return { status: res.status, error: ((await res.json()) as { error: string | null }).error };
  };

  it('makes the shop and its account together', async () => {
    expect(await register(store)).toEqual({ status: 200, error: null });
    expect(mem.users).toMatchObject([{ email: 'shop@example.com', role: 'store', storeId: mem.stores[0].id }]);
  });

  it('leaves no shop behind when the account could not be made, so the name can be registered again', async () => {
    mem.failUsers = () => new Error('connection lost');
    expect((await register(store)).status).toBe(500);
    expect(mem.stores).toEqual([]);
    mem.failUsers = null;
    expect((await register(store)).status).toBe(200);
  });

  it('answers a clash two registrations at once run into as the clash it is', async () => {
    mem.failUsers = () => Object.assign(new Error('Failed query'), { cause: { code: '23505', constraint: 'users_email_unique' } });
    expect(await register(store)).toEqual({ status: 409, error: 'EMAIL_EXISTS' });
    mem.failUsers = () => Object.assign(new Error('Failed query'), { cause: { code: '23505', constraint: 'stores_name_ka_unique' } });
    expect(await register(store)).toEqual({ status: 409, error: 'STORE_NAME_EXISTS' });
  });
});

describe('POST /api/auth/reset', () => {
  const token = 'a-token-long-enough';
  const reset = async (password: string) => {
    const { POST } = await import('@/app/api/auth/reset/route');
    return (await POST(post('http://localhost/api/auth/reset', { token, password }), ctx)).status;
  };

  beforeEach(() => {
    mem.users.push({ id: 5, email: 'a@example.com', passwordHash: 'old' });
    mem.auth_tokens.push({ id: 1, userId: 5, kind: 'reset_password', tokenHash: createHash('sha256').update(token).digest('hex'), usedAt: null, expiresAt: new Date(Date.now() + 60_000) });
  });

  it('spends a link once, however many use it at the same moment', async () => {
    const passwords = ['password-one', 'password-two'];
    const answers = await Promise.all(passwords.map(reset));
    expect([...answers].sort()).toEqual([200, 400]);
    expect(await bcrypt.compare(passwords[answers.indexOf(200)], mem.users[0].passwordHash as string)).toBe(true);
    expect(mem.users[0].emailVerifiedAt).toBeInstanceOf(Date);
    expect(await reset('password-three')).toBe(400);
  });

  it('refuses one that has expired', async () => {
    mem.auth_tokens[0].expiresAt = new Date(Date.now() - 1);
    expect(await reset('password-one')).toBe(400);
    expect(mem.users[0].passwordHash).toBe('old');
  });
});
