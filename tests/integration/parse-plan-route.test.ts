import { beforeEach, describe, expect, it, vi } from 'vitest';

/** POST /api/design/parse-plan with Claude, the storage and the clock mocked: the reads' deadlines and what the client is told. */

const clock = vi.hoisted(() => ({ now: 1_000_000 }));
const claude = vi.hoisted(() => ({
  firstTakes: 60_000,
  first: null as null | Error,
  checkTimeout: undefined as number | undefined,
  readTimeout: undefined as number | undefined,
  reviews: [] as Array<number | undefined>,
}));
const reading = { rooms: [{ name: 'მისაღები' }] };
/** A call that ends when it is done or when its time is up, as an aborted request does. */
const call = (takes: number, timeoutMs: number | undefined) => {
  const given = timeoutMs ?? Infinity;
  clock.now += Math.min(takes, given);
  if (takes > given) throw new Error('Request was aborted.');
  return { reading, usage: { inputTokens: 1, outputTokens: 1, durationMs: takes, model: 'm' } };
};

vi.mock('@/lib/design/aiPlan', () => ({
  MissingApiKeyError: class extends Error {},
  readPlanWithClaudeDetailed: async (request: { timeoutMs?: number }) => {
    claude.readTimeout = request.timeoutMs;
    if (claude.first) throw claude.first;
    return call(claude.firstTakes, request.timeoutMs);
  },
  reviewPlanReading: async (request: { timeoutMs?: number }) => {
    claude.reviews.push(request.timeoutMs);
    return call(claude.firstTakes, request.timeoutMs);
  },
  buildPlanFromReading: () => ({ plan: { rooms: [{ openings: [] }], walls: [] }, lowConfidence: [], worstResidualM: 0, scaleKnown: true, notes: null }),
  planMismatch: () => 0,
}));
vi.mock('@/lib/design/planVision', () => ({
  prepareForVision: async () => ({ image: { base64: 'x', mediaType: 'image/png' }, glance: { base64: 'x', mediaType: 'image/png' }, ruler: true, ink: null }),
  withReadingDrawn: async () => {
    clock.now += 5_000;
    return 'drawn';
  },
}));
vi.mock('@/lib/design/planCheck', () => ({
  checkIsPlan: async (request: { timeoutMs?: number }) => {
    claude.checkTimeout = request.timeoutMs;
    return { isPlan: true, depicts: '' };
  },
}));
vi.mock('@/auth', () => ({ auth: async () => null }));
vi.mock('@/lib/uploads/sniff', () => ({ sniffImage: () => 'image/png' }));
vi.mock('@/lib/storage', () => ({ storage: { keyFor: () => 'plans/a.png', get: async () => Buffer.from('x') } }));
vi.mock('@/lib/plans/server', () => ({ requirePlanFeature: async () => ({ response: null }) }));
vi.mock('@/lib/env', () => ({ env: { ANTHROPIC_API_KEY: 'test' } }));
vi.mock('@/lib/api/rateLimit', () => ({ RATE_RULES: {}, rateLimited: async () => null }));

const send = async (body: string = JSON.stringify({ imageUrl: '/uploads/plans/a.png' }), headers: Record<string, string> = {}) => {
  const { POST } = await import('@/app/api/design/parse-plan/route');
  const res = await POST(new Request('http://localhost/api/design/parse-plan', { method: 'POST', headers: { 'content-type': 'application/json', host: 'localhost', ...headers }, body }), { params: Promise.resolve({}) });
  return { status: res.status, json: (await res.json()) as { data: { reader?: string; secondLook?: string } | null; error: string | null; fallback?: string; reason?: string } };
};

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => clock.now);
  Object.assign(claude, { firstTakes: 60_000, first: null, checkTimeout: undefined, readTimeout: undefined, reviews: [] });
});

describe('POST /api/design/parse-plan', () => {
  it('gives every call to Claude a deadline inside the function’s 300 s, and says Claude read it', async () => {
    const { status, json } = await send();
    expect(status).toBe(200);
    expect(json.data).toMatchObject({ reader: 'claude', secondLook: 'taken' });
    expect(claude.checkTimeout).toBeLessThanOrEqual(30_000);
    expect(claude.readTimeout).toBeGreaterThan(200_000);
    expect(claude.readTimeout).toBeLessThanOrEqual(280_000);
    // What is left once the first read and the drawing over are done.
    expect(claude.reviews).toEqual([280_000 - 65_000]);
  });

  it('answers in time, saying so, when the first read runs out of it', async () => {
    claude.firstTakes = 400_000;
    const started = clock.now;
    const { status, json } = await send();
    expect(status).toBe(504);
    expect(json).toMatchObject({ data: null, error: 'PLAN_READ_TIMEOUT', fallback: 'cv', reason: 'timeout' });
    expect(clock.now - started).toBeLessThan(300_000);
  });

  it('skips a second look there is no time to finish: it takes about as long as the first did', async () => {
    claude.firstTakes = 140_000;
    const { json } = await send();
    expect(claude.reviews).toEqual([]);
    expect(json.data).toMatchObject({ reader: 'claude', secondLook: 'skipped' });
  });

  it('tells a failed read from a slow one', async () => {
    claude.first = new Error('overloaded');
    expect(await send()).toMatchObject({ status: 500, json: { fallback: 'cv', reason: 'failed' } });
  });

  it('answers 400 to a body that is not JSON, and refuses a write from another site', async () => {
    expect((await send('{')).status).toBe(400);
    expect((await send(undefined, { origin: 'https://evil.example' })).status).toBe(403);
  });
});
