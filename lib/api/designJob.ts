import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ProjectRow } from '@/lib/db/projectRow';
import type { DesignJob } from '@/lib/db/schema';
import { env } from '@/lib/env';
import { log } from '@/lib/log';
import { RATE_RULES } from '@/lib/api/rateLimit';
import { getDesignCatalog } from '@/lib/api/designCatalog';
import { designWriteColumns, refusedDesignChange } from '@/lib/api/designWrite';
import { claimJob, jobAndRevision, latestJob, loadJob, loadProject, ownedProject, projectGenerated, updateJob, userRole, withJobLock, writeDesignForJob, type JobUpdate } from '@/lib/api/designJobRows';
import { designWithClaude, type AiDesignUsage } from '@/lib/design/designer/aiDesign';
import { reviewWithClaude, type AiReview, type AiReviewUsage } from '@/lib/design/designer/aiReview';
import { MAX_AI_GENERATIONS, type AiProposal } from '@/lib/design/designer/aiProposal';
import { getArchetype } from '@/lib/design/products/catalog';
import { picksFromCalculator } from '@/lib/design/fromCalculator';
import { hoodsOverHobs } from '@/lib/design/technical/autoTechnical';
import { carriedEdits, generateScene, layOutFlat, reviewedScene } from '@/lib/design/designer/generateScene';
import { DESIGN_DEADLINE_MS, REVIEW_DEADLINE_MS, REVIEW_START_MS, calledDesigner, isLive, isStale, jobError, wroteDesignersFlat, type GenerationJobView, type GenerationStage, type GenerationStatus, type JobErrorCode, type PlanRefusal } from '@/lib/design/designer/generationJob';
import { randomSeed } from '@/lib/design/layout/random';
import { ensureWalls } from '@/lib/design/plan/walls';
import type { DesignProgress, DesignScene, FloorPlan } from '@/lib/design/types';
import type { SelectedProduct } from '@/lib/calculator/types';
import type { CalculatorEdits } from '@/lib/summary/calculatorSheet';
import { STAFF_ROLES, type UserRole } from '@/lib/auth/roles';
import { calculatorPickIds, refusedSceneChange } from '@/lib/plans/sceneGuard';

/**
 * The AI designer's generation as a job on the server (docs/design-studio/decor.md#the-ai-designer),
 * so that a flat asked for is furnished and checked whether or not the page that asked stays open —
 * a closed tab, a dropped connection — and the page that comes back finds it done.
 *
 * Two invocations, each inside its own function's 300 s (work after the answer counts towards the
 * function that answered, from the request's start, and the designer and the check together run
 * close to it):
 *
 * 1. `POST /api/design/ai-generate` starts a job (`startDesignJob`: the design's revision as the
 *    page saved it, the per-design cap counted here, one job at a time) and answers at once; after
 *    the answer `runDesignStage` lays the flat out with the engine to brief the designer on it
 *    (`layOutFlat`), asks the designer, lays the flat out with its answer (`generateScene`, the same
 *    function the browser's store runs), writes it — not yet laid out (`progress.generated` false)
 *    — and starts the check with a request of its own.
 * 2. `POST /api/design/ai-review` (the server's own request, signed with `jobToken`) answers at once;
 *    after the answer `runReviewStage` has the designer check every room, applies its fixes and
 *    writes the flat laid out.
 *
 * Every write is a design save made on the server (`designWriteColumns`: repriced, its budget
 * worked out, the calculation's columns left alone), over the revision the job started from, in one
 * transaction with the job's stage — so a design changed under the job is never written over, and
 * the job's stage never says more or less than the row holds. A designer that fails or times out
 * leaves the flat to the engine, laid out and done; a check that fails leaves the flat as laid out.
 * A job whose function died is settled when it is next read (`settleStaleJob`).
 */

type Locale = 'ka' | 'en' | 'ru';

/** The headers the design stage signs its request for the check with. */
export const JOB_HEADER = 'x-design-job';
export const JOB_TOKEN_HEADER = 'x-design-job-token';

/** A server-only signature of a job's id: only the server itself starts a job's check. */
export function jobToken(jobId: number): string {
  return createHmac('sha256', env.AUTH_SECRET).update(`design-job:${jobId}`).digest('hex');
}

export function validJobToken(jobId: number, token: string | null): boolean {
  const want = Buffer.from(jobToken(jobId));
  const got = Buffer.from(token ?? '');
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * What a job keeps of the designer's answers, so a flat can be explained later: the proposal with
 * what its call cost (`design_jobs.proposal` — kept also when its write was refused), the check with
 * its cost and how many of its fixes changed the flat (`design_jobs.review`); the error says which
 * step ended how (`jobError`). Neither is ever read back to lay a flat out.
 */
type KeptProposal = AiProposal & { usage?: AiDesignUsage };
type KeptReview = AiReview & { usage?: AiReviewUsage; applied?: number };

export function jobView(job: DesignJob): GenerationJobView {
  const review = job.review as KeptReview | null;
  return {
    id: job.id,
    stage: job.stage,
    createdAt: job.createdAt.toISOString(),
    stageAt: job.stageAt.toISOString(),
    finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
    error: job.error,
    reviewed: review ? (review.applied ?? 0) : null,
  };
}

const errorText = (err: unknown): string => (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 480);

/** The journey after the flat is laid out: generated, and on to the studio. */
function laidOutProgress(progress: DesignProgress | undefined): DesignProgress {
  return { ...(progress ?? { step: 4, generated: false }), generated: true, step: 5, at: 5 };
}

/** A flat carried in from the calculator applies the calculation's picks, as the browser's store does (`loadDesignHalf`). */
function calculatorPicksOf(project: ProjectRow, scene: DesignScene) {
  if (!scene.progress?.planFromCalculator || project.selectedProducts == null) return null;
  return picksFromCalculator(project.selectedProducts as Record<string, SelectedProduct>, (project.selectedFurniture ?? {}) as Record<string, SelectedProduct[]>, (project.calculatorEdits as CalculatorEdits | null) ?? {});
}

/**
 * Whether the account's plan refuses the designer's generation of this design (the plan's locks:
 * laying a laid-out flat out again without the catalogue, as the save route would) — the start's
 * check, and what the style page is told before the generation (`GenerationStatus.planRefused`).
 */
async function planRefusesStart(project: ProjectRow, account: { id: number; role?: UserRole | null }): Promise<PlanRefusal | null> {
  const plan = project.plan as FloorPlan | null;
  const scene = project.scene as DesignScene | null;
  if (!plan || plan.rooms.length === 0 || !scene) return null;
  const refused = await refusedDesignChange(project, { plan, scene: { ...scene, generation: { by: 'ai', at: new Date().toISOString() } } }, account);
  return refused ? { feature: refused.feature, plan: refused.plan === 'free' ? null : refused.plan } : null;
}

export type StartResult =
  | { ok: true; job: DesignJob; started: boolean }
  | { ok: false; error: 'PROJECT_NOT_FOUND' | 'PROJECT_CHANGED' | 'AI_LIMIT' | 'AI_PAUSED' | 'AI_DAILY_LIMIT' | 'AI_BUSY' | 'PLAN_REQUIRED' | 'NO_ROOMS'; status: number; feature?: string; plan?: string | null };

/**
 * The safety stop on what the designer may be asked for one design in a short time, whatever came
 * of it — the numbers of the start route's own rate rule (`RATE_RULES.aiGenerate`: 8 an hour),
 * here per design rather than per address. The cap counts only the runs that wrote a flat, so
 * without this a designer that keeps failing could be asked again and again.
 */
const DESIGNER_CALLS = RATE_RULES.aiGenerate;

/** The window of the daily caps (`AI_DAILY_LIMIT_USER`, `AI_DAILY_LIMIT_TOTAL`): the last 24 hours, not a calendar day. */
const DAY_MS = 24 * 60 * 60_000;

/**
 * Starts a generation for one of the account's projects, or hands back the one already running
 * (two clicks, two tabs: one job, one bill). The design must be at `baseRev` — what the page saved
 * just before — and under the per-design cap of AI runs (`MAX_AI_GENERATIONS`: the runs that wrote
 * the designer's flat, `wroteDesignersFlat`, counted from the jobs here so a repeat cannot bill past
 * it), and under the safety stop on the designer's calls (`DESIGNER_CALLS`: the jobs that asked it,
 * `calledDesigner`, within its window), and under the daily caps — both the counts above go with
 * their project when it is deleted, so an account's generations are also counted on their own
 * (`plan_usage`), as is everyone's together, against a bill nobody meant. Staff are held by the
 * total only: they generate for customers. Laying out a flat already laid out is the studio's
 * catalogue on the plan's locks, as in the save route.
 */
export async function startDesignJob(account: { id: number; role?: UserRole | null }, input: { projectId: number; baseRev: number; locale: Locale }): Promise<StartResult> {
  // The account's own project only (its small columns first) — then a job whose function died is
  // settled before anything is counted or compared, and the project read as the settling left it.
  if (!(await projectGenerated(input.projectId, account.id))) return { ok: false, error: 'PROJECT_NOT_FOUND', status: 404 };
  await settleStaleJob(input.projectId);
  const owned = await ownedProject(input.projectId, account.id);
  if (!owned) return { ok: false, error: 'PROJECT_NOT_FOUND', status: 404 };
  const plan = owned.plan as FloorPlan | null;
  const scene = owned.scene as DesignScene | null;
  if (!plan || plan.rooms.length === 0 || !scene) return { ok: false, error: 'NO_ROOMS', status: 400 };
  const refused = await planRefusesStart(owned, account);
  if (refused) return { ok: false, error: 'PLAN_REQUIRED', status: 402, feature: refused.feature, plan: refused.plan };

  return withJobLock(input.projectId, async ({ latest, designRev, jobs, generationsSince, insert }): Promise<StartResult> => {
    if (latest && isLive(latest.stage) && !isStale(latest)) return { ok: true, job: latest, started: false };
    if (designRev !== input.baseRev) return { ok: false, error: 'PROJECT_CHANGED', status: 409 };
    const done = Math.max(scene.generation?.aiCount ?? 0, jobs.filter(wroteDesignersFlat).length);
    if (done >= MAX_AI_GENERATIONS) return { ok: false, error: 'AI_LIMIT', status: 429 };
    const since = Date.now() - DESIGNER_CALLS.windowMs;
    if (jobs.filter((j) => new Date(j.createdAt).getTime() > since && calledDesigner(j)).length >= DESIGNER_CALLS.limit) return { ok: false, error: 'AI_PAUSED', status: 429 };
    const today = await generationsSince(account.id, new Date(Date.now() - DAY_MS));
    if (today.user >= env.AI_DAILY_LIMIT_USER && !(account.role && STAFF_ROLES.includes(account.role))) return { ok: false, error: 'AI_DAILY_LIMIT', status: 429 };
    if (today.everyone >= env.AI_DAILY_LIMIT_TOTAL) {
      log.error('the AI designer reached everyone’s daily cap (AI_DAILY_LIMIT_TOTAL)', { started: today.everyone });
      return { ok: false, error: 'AI_BUSY', status: 429 };
    }
    const job = await insert({ projectId: input.projectId, userId: account.id, locale: input.locale, baseRev: input.baseRev, seed: randomSeed(), aiCount: done + 1 });
    return { ok: true, job, started: true };
  });
}

/**
 * Writes the flat the job made into the project, over the revision `expectRev`, and moves the job
 * on in the same transaction. The plan's locks hold: a generation over a flat not laid out passes
 * on every plan (checked with none of the studio's features), anything else on the account's own.
 */
async function writeFlat(job: DesignJob, project: ProjectRow, plan: FloorPlan, scene: DesignScene, options: { expectRev: number; stage: 'design' | 'review'; jobUpdate: JobUpdate; versions?: [] }): Promise<{ ok: true } | { ok: false; code: JobErrorCode; detail: string | null }> {
  const stored = { plan: project.plan as FloorPlan | null, scene: project.scene as DesignScene | null };
  if (refusedSceneChange(stored, { plan, scene }, { catalog: false, moveFurniture: false, picks: calculatorPickIds(project.selectedProducts, project.selectedFurniture) })) {
    const role = job.userId ? await userRole(job.userId) : null;
    const refused = job.userId && role ? await refusedDesignChange(project, { plan, scene }, { id: job.userId, role }) : { feature: 'catalog' };
    if (refused) return { ok: false, code: 'PLAN_REQUIRED', detail: refused.feature };
  }
  const write = await designWriteColumns(project, { plan, scene, homeState: project.homeState, floorPlanUrl: project.floorPlanUrl, versions: options.versions, draft: true });
  if (!write.ok) return { ok: false, code: 'WRITE_REFUSED', detail: write.error };
  const written = await writeDesignForJob(project.id, options.expectRev, write.set, `job-${job.id}-${options.stage}`, job.id, options.jobUpdate);
  return written ? { ok: true } : { ok: false, code: 'PROJECT_CHANGED', detail: null };
}

/** Ends a job — only from the stage it was in (`fromStage`): a job settled meanwhile keeps its end. */
async function endJob(jobId: number, fromStage: GenerationStage, update: JobUpdate): Promise<void> {
  const now = new Date();
  await updateJob(jobId, { stageAt: now, finishedAt: now, ...update }, fromStage);
}

/**
 * Whether a step may make its paid call: the job still in `stage` (not settled as dead meanwhile)
 * and the design still at `rev` — read again right before the call, so a design that moved on is
 * not paid for to be thrown away at the write.
 */
async function mayCall(job: DesignJob, stage: GenerationStage, rev: number): Promise<'go' | 'settled' | 'changed'> {
  const now = await jobAndRevision(job.id, job.projectId);
  if (now.stage !== stage) return 'settled';
  return now.designRev === rev ? 'go' : 'changed';
}

/**
 * The first invocation's work, after its answer: the designer's proposal (or none — the engine's
 * flat), the flat laid out as the browser would lay it, written. With a proposal the flat is
 * written not yet laid out and the check is started; without one it is written laid out, done.
 */
export async function runDesignStage(jobId: number, origin: string): Promise<void> {
  const job = await loadJob(jobId);
  if (!job || job.stage !== 'designing') return;
  try {
    const project = await loadProject(job.projectId);
    if (!project?.plan || !project.scene) return endJob(job.id, 'designing', { stage: 'failed', error: jobError('design', 'NO_DESIGN') });
    const plan = ensureWalls(project.plan as FloorPlan);
    const saved = project.scene as DesignScene;
    const { products: catalog } = await getDesignCatalog();

    // Read again right before the designer is paid: a design changed since the start (a save the
    // route could not refuse, the job settled as dead) is not designed to be thrown away.
    const may = await mayCall(job, 'designing', job.baseRev);
    if (may === 'settled') return;
    if (may === 'changed') return endJob(job.id, 'designing', { stage: 'failed', error: jobError('design', 'CHANGED') });

    let proposal: AiProposal | null = null;
    let usage: AiDesignUsage | undefined;
    let designError: string | null = null;
    const calculatorPicks = calculatorPicksOf(project, saved);
    try {
      // The flat as the engine lays it out from this run's seed (about 40 ms, no call): its layout
      // does not depend on the designer's answer, so the designer is briefed on its real slots,
      // what the matcher takes in each and the walls left free once the joinery is built.
      const engine = layOutFlat({ plan, styleId: saved.styleId, budgetGel: saved.budgetGel ?? null, catalog, proposal: null, calculatorPicks, seed: job.seed });
      // The flat's design so far (what the person has): offered rarely again, so "generate" a
      // second time is a new design and not the same one reshuffled.
      const previous = {
        productIds: [...(saved.items ?? []).map((i) => i.product?.productId), ...(saved.finishes ?? []).map((f) => f.product?.productId)].filter((id): id is number => typeof id === 'number'),
        decorFamilies: (saved.decor ?? []).map((d) => d.family),
      };
      const answer = await designWithClaude({
        plan,
        styleId: saved.styleId,
        styleProfile: saved.styleProfile ?? null,
        budgetGel: saved.budgetGel ?? null,
        locale: job.locale as Locale,
        catalog,
        previous,
        seed: job.seed,
        engine,
        signal: AbortSignal.timeout(DESIGN_DEADLINE_MS),
      });
      proposal = answer.proposal;
      usage = answer.usage;
      log.info('ai-generate', { projectId: project.id, jobId: job.id, rooms: plan.rooms.length, decor: proposal.rooms.reduce((n, r) => n + r.decor.length, 0), ...answer.usage });
    } catch (err) {
      designError = errorText(err);
      log.warn('ai-generate failed, the engine lays the flat out', { projectId: project.id, jobId: job.id, err });
    }

    const laid = generateScene({
      plan,
      styleId: saved.styleId,
      budgetGel: saved.budgetGel ?? null,
      catalog,
      proposal,
      finishes: saved.finishes ?? [],
      electrical: saved.electrical ?? [],
      calculatorPicks,
      seed: job.seed,
      at: new Date().toISOString(),
      // The job's count holds this run; the engine's flat is not one (`wroteDesignersFlat`).
      aiCount: proposal ? job.aiCount : job.aiCount - 1,
    });
    const now = new Date();
    const scene: DesignScene = {
      ...saved,
      items: laid.items,
      finishes: laid.finishes,
      decor: laid.decor,
      electrical: laid.electrical,
      ...carriedEdits({ excluded: saved.excluded ?? [], quantities: saved.quantities ?? {} }, { plan, electrical: saved.electrical ?? [] }, laid, calculatorPicks),
      generation: laid.generation,
      // Laid out only once it is checked: until then a page that opens the project waits on the
      // style step, and the check's write is the generation's own (`refusedSceneChange`).
      progress: proposal ? { ...(saved.progress ?? { step: 4 }), generated: false } : laidOutProgress(saved.progress),
    };
    const kept: KeptProposal | null = proposal ? { ...proposal, usage } : null;
    const written = await writeFlat(job, project, laid.plan, scene, {
      expectRev: job.baseRev,
      stage: 'design',
      // The versions kept for an earlier layout describe a flat that no longer exists.
      versions: [],
      jobUpdate: kept ? { stage: 'checking', proposal: kept, stageAt: now } : { stage: 'done', error: jobError('design', 'AI_FAILED', designError), stageAt: now, finishedAt: now },
    });
    if (!written.ok) {
      log.warn('design job could not write the flat', { projectId: project.id, jobId: job.id, error: written.code, detail: written.detail });
      // The paid proposal stays on the job, though no flat was written from it.
      return endJob(job.id, 'designing', { stage: 'failed', proposal: kept, error: jobError('design', written.code, designError ? `${written.detail ?? ''} after AI_FAILED ${designError}`.trim() : written.detail) });
    }
    if (proposal && !(await startReview(job.id, origin))) await finishFlat(job.id, null, jobError('check', 'NOT_STARTED'));
  } catch (err) {
    log.error('design job failed', { jobId: job.id, err });
    const error = jobError('design', 'ERROR', errorText(err));
    // Thrown after the flat was written (the job is checking): it opens as laid out, unchecked.
    await finishFlat(job.id, null, error).catch(() => undefined);
    await endJob(job.id, 'designing', { stage: 'failed', error }).catch(() => undefined);
  }
}

/** The check, in an invocation of its own (`POST /api/design/ai-review`): answered at once, run after. */
async function startReview(jobId: number, origin: string): Promise<boolean> {
  try {
    const res = await fetch(`${origin}/api/design/ai-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [JOB_HEADER]: String(jobId), [JOB_TOKEN_HEADER]: jobToken(jobId) },
      body: JSON.stringify({ jobId }),
      signal: AbortSignal.timeout(REVIEW_START_MS),
    });
    if (!res.ok) log.warn('design job: the check was not started', { jobId, status: res.status });
    return res.ok;
  } catch (err) {
    log.warn('design job: the check was not started', { jobId, err });
    return false;
  }
}

/** The second invocation's work: the designer checks every room it furnished, and the flat is written laid out. */
export async function runReviewStage(jobId: number): Promise<void> {
  const job = await loadJob(jobId);
  if (!job || job.stage !== 'checking') return;
  try {
    const project = await loadProject(job.projectId);
    if (!project?.plan || !project.scene) return endJob(job.id, 'checking', { stage: 'failed', error: jobError('check', 'NO_DESIGN') });
    const saved = project.scene as DesignScene;
    let review: AiReview | null = null;
    let usage: AiReviewUsage | undefined;
    let reviewError: string | null = null;
    const { products: catalog } = await getDesignCatalog();
    // Read again right before the check is paid: a design changed since the design stage wrote it
    // is not checked to be thrown away.
    const may = await mayCall(job, 'checking', job.baseRev + 1);
    if (may === 'settled') return;
    if (may === 'changed') return finishFlat(job.id, null, jobError('check', 'CHANGED'));
    try {
      // The pieces the check can read: each with its product and a kind the engine knows (fixes apply to every piece).
      const items = saved.items.filter((i) => i.product && getArchetype(i.kind));
      const answer = await reviewWithClaude({ plan: ensureWalls(project.plan as FloorPlan), items, decor: saved.decor ?? [], styleId: saved.styleId, budgetGel: saved.budgetGel ?? null, locale: job.locale as Locale, catalog, signal: AbortSignal.timeout(REVIEW_DEADLINE_MS) });
      review = answer.review;
      usage = answer.usage;
      log.info('ai-review', { projectId: project.id, jobId: job.id, items: items.length, fixes: review.fixes.length, ...answer.usage });
    } catch (err) {
      reviewError = jobError('check', 'AI_FAILED', errorText(err));
      log.warn('ai-review failed, the flat stays as laid out', { projectId: project.id, jobId: job.id, err });
    }
    await finishFlat(job.id, review, reviewError, usage);
  } catch (err) {
    log.error('design job check failed', { jobId: job.id, err });
    const error = jobError('check', 'ERROR', errorText(err));
    // The flat opens as laid out, unchecked; only if even that cannot be written has the job failed.
    await finishFlat(job.id, null, error).catch(() => endJob(job.id, 'checking', { stage: 'failed', error }).catch(() => undefined));
  }
}

/**
 * The design stage's flat as the row holds it: the designer's (its record the job's run) and not
 * yet laid out. A change the save route cannot see while the job runs (the calculation's save
 * turning the design's mode) moves the revision but leaves this flat; a person's own copy saved
 * over it once the job was taken for dead does not.
 */
function isJobsFlat(scene: DesignScene, job: DesignJob): boolean {
  return scene.generation?.by === 'ai' && scene.generation.aiCount === job.aiCount && scene.progress?.generated !== true;
}

/**
 * Ends the check — whatever ended it — with the design stage's flat written laid out, so the project
 * opens in the studio and never on a furnished flat stuck before it: with the check's fixes when
 * there is a review and the flat is still the revision it checked; as written, unchecked, when the
 * check failed, timed out, never started, threw, or the design moved on under it (a change the save
 * route could not refuse — kept, and the fixes not applied over it); and as written when the fixes
 * themselves cannot be written. A row that holds another design than the job's is left as it is.
 *
 * A change that lands between the read and the write (the write finds another revision) is read
 * and the flat laid out over it, unchecked, again while the row still holds the job's flat. There
 * is no count of tries: each one needs another write to have landed on the design since the last,
 * and under a running job only a writer the save route cannot refuse can land — the calculation's
 * save turning the design's mode, once per project.
 */
async function finishFlat(jobId: number, answer: AiReview | null, error: string | null, usage?: AiReviewUsage): Promise<void> {
  const job = await loadJob(jobId);
  if (!job || job.stage !== 'checking') return;
  let project = await loadProject(job.projectId);
  for (;;) {
    const written = await layOutJobsFlat(job, project, answer, error, usage);
    if (written !== 'raced') return;
    // Settled meanwhile (taken for dead): its end stands.
    if ((await loadJob(job.id))?.stage !== 'checking') return;
    const again = await loadProject(job.projectId);
    // A revision only moves on; one that did not cannot be tried again (`NO_DESIGN` ends a row gone).
    if (again && again.designRev === project?.designRev) {
      await endJob(job.id, 'checking', { stage: 'done', review: keptReview(answer, usage, 0), error: error ?? jobError('check', 'PROJECT_CHANGED') });
      return;
    }
    project = again;
  }
}

/** The check as the job keeps it: with its cost, and how many of its fixes went in (none unless written with them). */
function keptReview(answer: AiReview | null, usage: AiReviewUsage | undefined, applied: number): KeptReview | null {
  return answer ? { ...answer, usage, applied } : null;
}

/**
 * One try of `finishFlat` over the row as read: `raced` when its write found another revision and
 * the row may still hold the job's flat (the caller reads it again and tries over it); otherwise
 * the job has ended (`done`), written or not.
 */
async function layOutJobsFlat(job: DesignJob, project: ProjectRow | null, answer: AiReview | null, error: string | null, usage?: AiReviewUsage): Promise<'ended' | 'raced'> {
  const kept = (applied: number) => keptReview(answer, usage, applied);
  const review = answer;
  if (!project?.plan || !project.scene) {
    await endJob(job.id, 'checking', { stage: 'done', review: kept(0), error: error ?? jobError('check', 'NO_DESIGN') });
    return 'ended';
  }
  const plan = ensureWalls(project.plan as FloorPlan);
  const saved = project.scene as DesignScene;
  const checked = project.designRev === job.baseRev + 1;
  if (!checked && !isJobsFlat(saved, job)) {
    await endJob(job.id, 'checking', { stage: 'done', review: kept(0), error: error ?? jobError('check', 'PROJECT_CHANGED') });
    return 'ended';
  }

  let reason = checked ? error : (error ?? jobError('check', 'PROJECT_CHANGED'));
  let fixed: ReturnType<typeof reviewedScene> | null = null;
  if (checked && review && saved.generation) {
    try {
      fixed = reviewedScene({ plan, items: saved.items, decor: saved.decor ?? [], electrical: saved.electrical ?? [], generation: saved.generation, styleId: saved.styleId, budgetGel: saved.budgetGel ?? null, calculatorPicks: calculatorPicksOf(project, saved) }, review, (await getDesignCatalog()).products);
    } catch (err) {
      log.error('design job: the check’s fixes could not be applied, the flat opens as laid out', { projectId: project.id, jobId: job.id, err });
      reason = jobError('check', 'ERROR', errorText(err));
    }
  }
  const write = (with_: typeof fixed, why: string | null) => {
    const now = new Date();
    // A kitchen the check moved takes its hood with it.
    return writeFlat(job, project, with_ ? hoodsOverHobs(plan, with_.items) : plan, { ...saved, ...(with_ ?? {}), progress: laidOutProgress(saved.progress) }, { expectRev: project.designRev, stage: 'review', jobUpdate: { stage: 'done', review: kept(with_?.generation.reviewed ?? 0), error: why, stageAt: now, finishedAt: now } });
  };
  let written = await write(fixed, reason);
  // Fixes the write refuses (the plan's locks, the save's own checks): the flat as written, unchecked.
  if (!written.ok && fixed && written.code !== 'PROJECT_CHANGED') written = await write(null, jobError('check', written.code, written.detail));
  if (written.ok) return 'ended';
  // Another write landed between the read and this one: read again and lay the flat out over it.
  if (written.code === 'PROJECT_CHANGED') return 'raced';
  log.warn('design job could not write the checked flat', { projectId: project.id, jobId: job.id, error: written.code, detail: written.detail });
  await endJob(job.id, 'checking', { stage: 'done', review: kept(0), error: jobError('check', written.code, written.detail) });
  return 'ended';
}

/**
 * A job whose function died (`isStale`), settled: one that was designing wrote nothing and has
 * failed — the page lays the flat out with the engine; one that was checking had written the flat,
 * which is now written laid out, unchecked. Claimed first (its `stageAt` moved on), so two readers
 * settle it once.
 */
export async function settleStaleJob(projectId: number, now: Date = new Date()): Promise<DesignJob | null> {
  const job = await latestJob(projectId);
  if (!job || !isStale(job, now)) return job;
  const claimed = await claimJob(job, job.stage === 'designing' ? { stage: 'failed', error: jobError('design', 'TIMEOUT'), stageAt: now, finishedAt: now } : { stageAt: now });
  if (claimed && job.stage === 'checking') {
    log.warn('design job: the check never finished, the flat opens as laid out', { projectId, jobId: job.id });
    await finishFlat(job.id, null, jobError('check', 'TIMEOUT'));
  }
  return loadJob(job.id);
}

/**
 * What the style page asks every few seconds: the project's last job (a dead one settled first),
 * whether its design is laid out on the server, and whether the account's plan would refuse the
 * designer's start (`planRefusesStart`). Null when the project is not the account's. Reads the
 * row's small columns only — the scene is large — unless the flat is laid out with no job running:
 * only then can the plan refuse a start (before the layout every plan may generate).
 */
export async function generationStatus(projectId: number, account: { id: number; role?: UserRole | null }): Promise<Omit<GenerationStatus, 'enabled'> | null> {
  if (!(await projectGenerated(projectId, account.id))) return null;
  const job = await settleStaleJob(projectId);
  // Read after the settling, which may have laid the flat out.
  const row = await projectGenerated(projectId, account.id);
  const designGenerated = row?.generated === true;
  const running = !!job && isLive(job.stage);
  const owned = designGenerated && !running ? await ownedProject(projectId, account.id) : null;
  const planRefused = owned ? await planRefusesStart(owned, account) : null;
  return { job: job ? jobView(job) : null, designGenerated, planRefused };
}
