import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: '1', role: 'admin' } }) }));
vi.mock('@/lib/api/rateLimit', () => ({ RATE_RULES: {}, rateLimited: async () => null }));

const send = (method: string) => new Request('http://localhost/api/x', { method, headers: { 'content-type': 'application/json' }, body: '{"broken' });

describe('a body that is not JSON', () => {
  it('is the caller’s mistake: 400, not 500', async () => {
    const routes: Array<[string, Promise<Record<string, unknown>>, string]> = [
      ['checkout', import('@/app/api/checkout/route'), 'POST'],
      ['bookings', import('@/app/api/bookings/route'), 'POST'],
      ['register', import('@/app/api/auth/register/route'), 'POST'],
      ['reset', import('@/app/api/auth/reset/route'), 'POST'],
      ['products', import('@/app/api/products/route'), 'POST'],
      ['settings', import('@/app/api/admin/settings/route'), 'PUT'],
    ];
    for (const [name, load, method] of routes) {
      const handler = (await load)[method] as (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
      expect([name, (await handler(send(method), { params: Promise.resolve({}) })).status]).toEqual([name, 400]);
    }
  });

  it('is read by every route in a way that cannot throw', () => {
    const root = path.join(process.cwd(), 'app/api');
    const routes = (readdirSync(root, { recursive: true }) as string[]).filter((file) => file.endsWith('route.ts'));
    expect(routes.length).toBeGreaterThan(30);
    const bare = routes.filter((file) => /await req\.json\(\)(?!\.catch)/.test(readFileSync(path.join(root, file), 'utf8')));
    expect(bare).toEqual([]);
  });
});
