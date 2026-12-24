import { NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MissingApiKeyError } from '@/lib/ai/claude';
import { buildPlanFromReading, planMismatch, readPlanWithClaudeDetailed, reviewPlanReading } from '@/lib/design/reading/aiPlan';
import { prepareForVision, withReadingDrawn, type VisionInput } from '@/lib/design/reading/planVision';
import { checkIsPlan } from '@/lib/design/reading/planCheck';
import { parsePlanRequestSchema } from '@/lib/validations/plan.schema';
import { readJson } from '@/lib/api/body';
import { fail, handle, ok } from '@/lib/api/route';
import { RATE_RULES, rateLimited } from '@/lib/api/rateLimit';
import { requirePlanFeature } from '@/lib/plans/server';
import { env } from '@/lib/env';
import { log } from '@/lib/log';
import { storage } from '@/lib/storage';
import { sniffImage } from '@/lib/uploads/sniff';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// A Claude read of a large plan takes minutes; the most a Vercel Hobby function may run.
export const maxDuration = 300;
/** Every call to Claude is given up a little before the function's end, so the client always has an answer. */
const ROUTE_BUDGET_MS = 280_000;
/** The first glance is a yes or no about a small picture; past this the read decides. */
const GLANCE_MS = 20_000;
/** The second look starts only with this much of the route's time left, and with more than the first read took (it takes about as long). */
const CHECK_NEEDS_MS = 120_000;
const CHECK_OVER_FIRST = 1.2;

/** Why Claude did not read the plan; the browser's own parser reads it then (`PlanUploadCard`). */
type NoReading = 'unavailable' | 'timeout' | 'empty' | 'failed';

function fallback(reason: NoReading, error: string, status: number) {
  return NextResponse.json({ data: null, error, fallback: 'cv', reason }, { status });
}

/**
 * Reads an uploaded floor plan with Claude.
 *
 * Premium's and Professional's: reading an uploaded plan is a paid feature (docs/subscriptions.md
 * — `PLAN_REQUIRED` otherwise; Free draws its plan). The other cost guards are the per-IP rate
 * limit and that it only ever reads a file this app already stored (or the bundled sample), so
 * it cannot be pointed at arbitrary paths or used as a general image-analysis proxy.
 *
 * A cheap look runs first (`planCheck`): an upload that is not a floor plan — a photo of a room,
 * a car — is answered 422 `NOT_A_PLAN` with no fallback, before the expensive read, and the card
 * asks for another file.
 *
 * When no API key is configured this returns 503 with `fallback: 'cv'`, and the client parses
 * the plan locally instead. That is a deliberate degradation rather than an error: the
 * deterministic parser is still there and still works, it just reads fewer plans correctly.
 *
 * The client is told who read the plan: `reader: 'claude'` with what became of the second look
 * (`secondLook`), or `fallback: 'cv'` with the `reason` Claude did not — a read that ran out of
 * time is answered 504 `PLAN_READ_TIMEOUT` inside the function's 300 s, not cut off by it.
 */
export const POST = handle('POST /api/design/parse-plan', 'Failed to read the plan', async (req) => {
  const startedAt = Date.now();
  const timeLeft = () => ROUTE_BUDGET_MS - (Date.now() - startedAt);
  const limited = await rateLimited(req, RATE_RULES.parsePlan);
  if (limited) return limited;
  const allowed = await requirePlanFeature('planUpload');
  if (allowed.response) return allowed.response;

  const parsed = parsePlanRequestSchema.safeParse(await readJson(req));
  if (!parsed.success) return fail(parsed.error.message, 400);

  if (!env.ANTHROPIC_API_KEY) return fallback('unavailable', 'AI plan reading is not configured', 503);

  const vision = await readPlanImage(parsed.data.imageUrl);
  if (!vision) return fail('Plan image not found', 404);

  if (vision.glance) {
    const check = await checkIsPlan({ imageBase64: vision.glance.base64, mediaType: vision.glance.mediaType, timeoutMs: GLANCE_MS });
    if (!check.isPlan) {
      log.info('upload is not a floor plan', { image: parsed.data.imageUrl, depicts: check.depicts });
      return NextResponse.json({ data: null, error: 'NOT_A_PLAN', notPlan: true }, { status: 422 });
    }
  }

  const request = { imageBase64: vision.image.base64, mediaType: vision.image.mediaType, ruler: vision.ruler };
  const readFor = timeLeft();
  const readFrom = Date.now();
  let first: Awaited<ReturnType<typeof readPlanWithClaudeDetailed>>;
  try {
    first = await readPlanWithClaudeDetailed({ ...request, timeoutMs: readFor });
  } catch (e) {
    if (e instanceof MissingApiKeyError) return fallback('unavailable', 'AI plan reading is not configured', 503);
    // The timer and the clock may be a few milliseconds apart.
    if (Date.now() - readFrom >= readFor - 100) {
      log.warn('plan read ran out of time', { image: parsed.data.imageUrl, ms: readFor });
      return fallback('timeout', 'PLAN_READ_TIMEOUT', 504);
    }
    log.error('plan read failed', { image: parsed.data.imageUrl, err: e });
    return fallback('failed', 'Failed to read the plan', 500);
  }
  const usage = first.usage;
  let reading = first.reading;

  if (!Array.isArray(reading.rooms) || reading.rooms.length === 0) {
    return fallback('empty', 'No rooms could be read from the plan', 422);
  }

  const build = (from: typeof reading) =>
    buildPlanFromReading(from, { ink: vision.ink, imageUrl: parsed.data.imageUrl, ceilingHeightM: parsed.data.ceilingHeightM });
  let result = build(reading);

  // The second look: the reading drawn over the image, held against it and corrected. Its plan
  // is taken only when it comes back whole, in time, and no further from what the drawing
  // prints than the first (`planMismatch`) — the first stands otherwise.
  let checked: { durationMs: number; inputTokens: number; outputTokens: number; taken: boolean } | null = null;
  let secondLook: 'taken' | 'kept_first' | 'skipped' | 'failed' = 'skipped';
  const checkNeeds = Math.max(CHECK_NEEDS_MS, usage.durationMs * CHECK_OVER_FIRST);
  if (timeLeft() >= checkNeeds) {
    try {
      const drawn = await withReadingDrawn(vision, reading);
      if (drawn) {
        const second = await reviewPlanReading({ ...request, timeoutMs: timeLeft() }, { reading, drawnBase64: drawn });
        const rebuilt = second.reading.rooms.length > 0 ? build(second.reading) : null;
        const taken = !!rebuilt && planMismatch(second.reading, rebuilt) <= planMismatch(reading, result);
        if (rebuilt && taken) {
          reading = second.reading;
          result = rebuilt;
        }
        secondLook = taken ? 'taken' : 'kept_first';
        checked = { durationMs: second.usage.durationMs, inputTokens: second.usage.inputTokens, outputTokens: second.usage.outputTokens, taken };
      }
    } catch (e) {
      secondLook = 'failed';
      log.warn('plan check failed, the first reading stands', { image: parsed.data.imageUrl, err: e });
    }
  }

  log.info('plan read with Claude', {
    image: parsed.data.imageUrl,
    rooms: result.plan.rooms.length,
    walls: result.plan.walls?.length ?? 0,
    separators: result.plan.walls?.filter((w) => w.separator).length ?? 0,
    ink: !!vision.ink,
    ruler: vision.ruler,
    openings: result.plan.rooms.reduce((n, r) => n + r.openings.length, 0),
    worstResidualM: Number(result.worstResidualM.toFixed(3)),
    lowConfidence: result.lowConfidence,
    scaleKnown: result.scaleKnown,
    dimensions: reading.dimensions?.length ?? 0,
    unitSystem: reading.unitSystem,
    ...usage,
    checked,
    secondLook,
  });

  return ok({
    reader: 'claude' as const,
    secondLook,
    plan: result.plan,
    lowConfidence: result.lowConfidence,
    worstResidualM: result.worstResidualM,
    scaleKnown: result.scaleKnown,
    notes: result.notes,
  });
});

/**
 * Loads a plan this app stored, or the bundled sample, prepared for the reader: the image the
 * model sees (with its coordinate ruler) and the ink the geometry is measured on.
 *
 * The sample is read from `public/samples` by basename; everything else goes through the
 * storage driver, which only knows keys it produced itself — so `../` or a foreign URL in the
 * request cannot reach anything.
 */
async function readPlanImage(imageUrl: string): Promise<VisionInput | null> {
  let bytes: Buffer | null = null;
  if (imageUrl.startsWith('/samples/')) {
    try {
      bytes = await readFile(path.join(process.cwd(), 'public', 'samples', path.basename(imageUrl)));
    } catch {
      return null;
    }
  } else {
    const key = storage.keyFor(imageUrl);
    if (!key || !key.startsWith('plans/')) return null;
    bytes = await storage.get(key);
  }
  if (!bytes) return null;
  const mediaType = sniffImage(bytes);
  if (!mediaType) return null;
  return prepareForVision(bytes, mediaType);
}
