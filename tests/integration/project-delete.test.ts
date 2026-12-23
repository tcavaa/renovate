import { beforeEach, describe, expect, it, vi } from 'vitest';

/** DELETE /api/projects/[id] with the database, the session and the storage mocked. */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ project: null as Row | null, orders: [] as Row[], renders: [] as Row[], deleteFails: false }));
const files = vi.hoisted(() => ({ deleted: [] as string[] }));

vi.mock('drizzle-orm', async (importOriginal) => {
  const original = await importOriginal<typeof import('drizzle-orm')>();
  const field = (column: { name: string }) => column.name.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
  return {
    ...original,
    eq: (column: { name: string }, value: unknown) => (row: Row) => row[field(column)] === value,
    notInArray: (column: { name: string }, values: unknown[]) => (row: Row) => !values.includes(row[field(column)]),
    and: (...tests: Array<(row: Row) => boolean>) => (row: Row) => tests.every((t) => t(row)),
  };
});

vi.mock('@/lib/db', async () => {
  const schema = await import('@/lib/db/schema');
  const rowsOf = (table: unknown): Row[] => (table === schema.projects ? (db.project ? [db.project] : []) : table === schema.orders ? db.orders : db.renders);
  const run = {
    select: () => ({
      from: (table: unknown) => ({
        where: (test: (row: Row) => boolean) => {
          const rows = rowsOf(table).filter(test);
          const limited = Object.assign(Promise.resolve(rows.slice(0, 1)), { for: async () => rows.slice(0, 1) });
          return Object.assign(Promise.resolve(rows), { limit: () => limited });
        },
      }),
    }),
    delete: () => ({
      where: async () => {
        if (db.deleteFails) throw new Error('connection lost');
        db.project = null;
      },
    }),
  };
  return { db: { ...run, transaction: async (fn: (tx: typeof run) => unknown) => fn(run) } };
});

const authMock = vi.fn<() => Promise<unknown>>(async () => null);
vi.mock('@/auth', () => ({ auth: () => authMock() }));
vi.mock('@/lib/storage', () => ({ storage: { keyFor: (url: string) => url.replace('/uploads/', ''), delete: async (key: string) => void files.deleted.push(key) } }));

const remove = async () => {
  const { DELETE } = await import('@/app/api/projects/[id]/route');
  const res = await DELETE(new Request('http://localhost/api/projects/42', { method: 'DELETE' }), { params: Promise.resolve({ id: '42' }) });
  return { status: res.status, error: ((await res.json()) as { error: string | null }).error };
};

beforeEach(() => {
  db.project = { id: 42, userId: 5, status: 'saved' };
  db.orders = [];
  db.renders = [{ projectId: 42, sourceUrl: '/uploads/a.webp', renderUrl: null }];
  db.deleteFails = false;
  files.deleted = [];
  authMock.mockResolvedValue({ user: { id: '5', role: 'user' } });
});

describe('DELETE /api/projects/[id]', () => {
  it.each(['new', 'confirmed', 'in_progress'])('refuses a project with a booking that is %s', async (status) => {
    db.orders = [{ id: 1, projectId: 42, partnerType: 'team', status }];
    expect(await remove()).toEqual({ status: 409, error: 'PROJECT_IN_WORK' });
    expect(db.project).not.toBeNull();
    expect(files.deleted).toEqual([]);
  });

  it('deletes it once every booking is done or cancelled, with its files', async () => {
    db.orders = [{ id: 1, projectId: 42, status: 'done' }, { id: 2, projectId: 42, status: 'cancelled' }, { id: 3, projectId: 7, status: 'in_progress' }];
    expect(await remove()).toEqual({ status: 200, error: null });
    expect(db.project).toBeNull();
    expect(files.deleted).toEqual(['a.webp']);
  });

  it('refuses an ordered project, and one of somebody else’s; admin may delete either', async () => {
    db.project = { id: 42, userId: 5, status: 'submitted' };
    expect(await remove()).toEqual({ status: 409, error: 'PROJECT_HAS_ORDERS' });
    db.project = { id: 42, userId: 6, status: 'submitted' };
    expect((await remove()).status).toBe(404);
    authMock.mockResolvedValue({ user: { id: '1', role: 'admin' } });
    expect((await remove()).status).toBe(200);
  });

  it('keeps the photos when the row could not be deleted', async () => {
    db.deleteFails = true;
    expect((await remove()).status).toBe(500);
    expect(files.deleted).toEqual([]);
  });
});
