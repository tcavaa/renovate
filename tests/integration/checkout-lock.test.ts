import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableName, type Table } from 'drizzle-orm';

/**
 * `createCheckoutForProject` and `applyOrderEdit` on a database that writes down what it is asked,
 * and where: what an order is written from is read in the transaction that writes it, after the
 * row is locked — so two checkouts, or two people editing one order, go one after the other.
 */

const state = vi.hoisted(() => ({ calls: [] as string[], rows: {} as Record<string, unknown[]>, sets: [] as Array<Record<string, unknown>> }));

vi.mock('@/lib/db', () => {
  const runner = (where: string) => {
    const query = (table?: string) => {
      const chain: Record<string, unknown> = {
        from: (t: Table) => query(getTableName(t)),
        innerJoin: () => chain,
        leftJoin: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: () => chain,
        for: (mode: string) => {
          state.calls.push(`${where}: lock ${table} for ${mode}`);
          return Promise.resolve(state.rows[table!] ?? []);
        },
        then: (done: (rows: unknown[]) => unknown, failed: (e: unknown) => unknown) => {
          state.calls.push(`${where}: read ${table}`);
          return Promise.resolve(state.rows[table!] ?? []).then(done, failed);
        },
      };
      return chain;
    };
    return {
      select: () => query(),
      update: (t: Table) => ({
        set: (values: Record<string, unknown>) => {
          state.calls.push(`${where}: write ${getTableName(t)}`);
          state.sets.push(values);
          return { where: async () => [] };
        },
      }),
      insert: (t: Table) => ({
        values: async () => {
          state.calls.push(`${where}: write ${getTableName(t)}`);
        },
      }),
    };
  };
  return { db: { ...runner('db'), transaction: (run: (tx: unknown) => Promise<unknown>) => run(runner('tx')) } };
});

const { createCheckoutForProject, applyOrderEdit, NothingToOrder } = await import('@/lib/finance/orders');

beforeEach(() => {
  state.calls = [];
  state.rows = {};
  state.sets = [];
});

describe('a checkout', () => {
  it('reads what is already ordered under the lock on its project', async () => {
    const project = { id: 7, plan: null, scene: null, rooms: null, selectedProducts: null, selectedFurniture: null, totalM2: '50' };
    const customer = { name: 'Test', phone: '555', email: null, note: null, address: null };
    await expect(createCheckoutForProject(project as never, customer as never, 1)).rejects.toBeInstanceOf(NothingToOrder);
    const at = (call: string) => state.calls.indexOf(call);
    expect(at('tx: lock projects for update')).toBeGreaterThanOrEqual(0);
    expect(at('tx: read checkouts')).toBeGreaterThan(at('tx: lock projects for update'));
    expect(at('tx: read order_items')).toBeGreaterThan(at('tx: lock projects for update'));
    expect(state.calls).not.toContain('db: read checkouts');
  });
});

describe('an order edit', () => {
  const actor = { userId: 1, role: 'agent_orders', name: 'Agent' };

  it('writes only what it changes: a line corrected leaves the status and the notes alone', async () => {
    state.rows = {
      orders: [{ id: 3, status: 'confirmed', partnerMessage: 'on its way', staffNote: null, commissionPct: '10', deliveryFee: '20' }],
      order_items: [{ id: 5, orderId: 3, qty: '2', unitPrice: '100', total: '200', removed: false, note: null }],
    };
    await applyOrderEdit(3, { items: [{ id: 5, qty: 3 }] }, actor as never, false).catch(() => null);
    expect(state.calls[0]).toBe('tx: lock orders for update');
    const order = state.sets.find((s) => 'subtotal' in s)!;
    expect(order.status).toBeUndefined();
    expect(order.partnerMessage).toBeUndefined();
    expect(order.staffNote).toBeUndefined();
  });
});
