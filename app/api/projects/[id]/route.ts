import { and, eq, notInArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { orders, projectRenders, projects } from '@/lib/db/schema';
import { API_ERRORS, fail, handle, ok, parseId, requireSession } from '@/lib/api/route';
import { okLarge } from '@/lib/api/body';
import { log } from '@/lib/log';
import { storage } from '@/lib/storage';
import { renameProjectSchema } from '@/lib/validations/project.schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = handle('GET /api/projects/[id]', 'Failed to load project', async (req, { params }) => {
  const { session, response } = await requireSession();
  if (response) return response;
  const { id, response: bad } = parseId(params.id);
  if (bad) return bad;
  const rows = await db.select().from(projects).where(and(eq(projects.id, id), eq(projects.userId, Number(session.user.id)))).limit(1);
  if (rows.length === 0) return fail(API_ERRORS.NOT_FOUND, 404);
  return okLarge(req, rows[0]);
});

/** Renames one of the caller's projects. */
export const PATCH = handle('PATCH /api/projects/[id]', 'Failed to rename project', async (req, { params }) => {
  const { session, response } = await requireSession();
  if (response) return response;
  const { id, response: bad } = parseId(params.id);
  if (bad) return bad;
  const parsed = renameProjectSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.message, 400);
  const own = and(eq(projects.id, id), eq(projects.userId, Number(session.user.id)));
  const rows = await db.select({ id: projects.id }).from(projects).where(own).limit(1);
  if (rows.length === 0) return fail(API_ERRORS.NOT_FOUND, 404);
  await db.update(projects).set({ nameKa: parsed.data.name }).where(own);
  return ok({ id, name: parsed.data.name });
});

/**
 * Deletes one of the caller's projects — one they no longer want. An ordered project is history
 * that partners are working from and stays, and so does one with an order or a booking still open
 * (a brigade booked from the project leaves its status alone). Admin may delete anyone's. The
 * photos' files go with the row (the rows cascade).
 */
export const DELETE = handle('DELETE /api/projects/[id]', 'Failed to delete project', async (_req, { params }) => {
  const { session, response } = await requireSession();
  if (response) return response;
  const { id, response: bad } = parseId(params.id);
  if (bad) return bad;

  const isAdmin = session.user.role === 'admin';
  const removed = await db.transaction(async (tx): Promise<{ refused: Response } | { urls: Array<string | null> }> => {
    // Locked first: a booking being written holds the row (its foreign key), so the orders read
    // after the lock are all there are, and none is added before the row is gone.
    const [project] = await tx
      .select({ id: projects.id, status: projects.status })
      .from(projects)
      .where(isAdmin ? eq(projects.id, id) : and(eq(projects.id, id), eq(projects.userId, Number(session.user.id))))
      .limit(1)
      .for('update');
    if (!project) return { refused: fail(API_ERRORS.NOT_FOUND, 404) };
    if (!isAdmin) {
      if (project.status === 'submitted') return { refused: fail(API_ERRORS.PROJECT_HAS_ORDERS, 409) };
      const [open] = await tx.select({ id: orders.id }).from(orders).where(and(eq(orders.projectId, id), notInArray(orders.status, ['done', 'cancelled']))).limit(1);
      if (open) return { refused: fail(API_ERRORS.PROJECT_IN_WORK, 409) };
    }
    const renders = await tx.select({ sourceUrl: projectRenders.sourceUrl, renderUrl: projectRenders.renderUrl }).from(projectRenders).where(eq(projectRenders.projectId, id));
    await tx.delete(projects).where(eq(projects.id, id));
    return { urls: renders.flatMap((r) => [r.sourceUrl, r.renderUrl]) };
  });
  if ('refused' in removed) return removed.refused;

  // The files after the row: a delete that fails leaves the project whole, not without its photos.
  for (const url of removed.urls) {
    const key = url ? storage.keyFor(url) : null;
    if (key) await storage.delete(key).catch((err: unknown) => log.warn('a deleted project left a file behind', { projectId: id, key, err }));
  }
  return ok({ id });
});
