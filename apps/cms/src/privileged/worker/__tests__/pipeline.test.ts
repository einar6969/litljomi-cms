// The worker's jobs set the run deadline the pointer poll is bounded by (decision 49.1), and the
// fast path follows its delivered build on (R13) with the same client and options.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: { fake: 'admin client' },
  processRequestById: vi.fn(async (_id: string): Promise<{ status: string; tenantId?: string }> => ({ status: 'committed', tenantId: 't1' })),
  deliverTenant: vi.fn(async (_tenantId: string, _options: Record<string, unknown>) => ({ status: 'delivered' })),
  followOnBuilds: vi.fn(async (_db: unknown, _tenantId: string, _first: unknown, _options: Record<string, unknown>) => {}),
  runSweep: vi.fn(async (_options: Record<string, unknown>) => {}),
}));
vi.mock('../../admin-client', () => ({ createAdminClient: () => mocks.db }));
vi.mock('../process-request', () => ({ processRequestById: (id: string) => mocks.processRequestById(id) }));
vi.mock('../deliver', () => ({
  deliverTenant: (id: string, o: Record<string, unknown>) => mocks.deliverTenant(id, o),
  followOnBuilds: (db: unknown, id: string, first: unknown, o: Record<string, unknown>) => mocks.followOnBuilds(db, id, first, o),
}));
vi.mock('../sweep', () => ({ runSweep: (o: Record<string, unknown>) => mocks.runSweep(o) }));

const { processAndDeliver, sweep } = await import('../pipeline');
const { WORKER_MAX_DURATION_MS } = await import('../../../lib/delivery');

const NOW = 1_800_000_000_000;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  mocks.deliverTenant.mockClear();
  mocks.followOnBuilds.mockClear();
  mocks.runSweep.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('processAndDeliver', () => {
  it('sets the run deadline to its start plus the worker’s maximum duration', async () => {
    await processAndDeliver('q', { pollMs: 20 });
    expect(mocks.deliverTenant).toHaveBeenCalledWith('t1', { pollMs: 20, runDeadline: NOW + WORKER_MAX_DURATION_MS, db: mocks.db });
  });
  it('keeps a run deadline it is given', async () => {
    await processAndDeliver('q', { runDeadline: NOW + 5 });
    expect(mocks.deliverTenant).toHaveBeenCalledWith('t1', { runDeadline: NOW + 5, db: mocks.db });
  });
  // Task 29 security r1, Minor 3: maxDuration runs from the request's arrival at the route.
  it('counts the run deadline from the request’s arrival when the route gives it', async () => {
    await processAndDeliver('q', { arrivedAt: NOW - 4_000, pollMs: 20 });
    expect(mocks.deliverTenant).toHaveBeenCalledWith('t1', { pollMs: 20, runDeadline: NOW - 4_000 + WORKER_MAX_DURATION_MS, db: mocks.db });
  });
  // R13: whatever the build returned, followOnBuilds decides (it builds again only after a delivered one).
  it.each(['delivered', 'busy', 'failed'])('hands a %s build to followOnBuilds, with the same client and the bounded options', async (status) => {
    mocks.deliverTenant.mockResolvedValueOnce({ status });
    await processAndDeliver('q', { pollMs: 20 });
    expect(mocks.followOnBuilds).toHaveBeenCalledTimes(1);
    expect(mocks.followOnBuilds).toHaveBeenCalledWith(mocks.db, 't1', { status }, { pollMs: 20, runDeadline: NOW + WORKER_MAX_DURATION_MS });
    expect(mocks.followOnBuilds.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.deliverTenant.mock.invocationCallOrder[0]!);
  });
  it('builds nothing and follows on nothing when the request did not commit', async () => {
    mocks.processRequestById.mockResolvedValueOnce({ status: 'rejected' });
    await processAndDeliver('q', { pollMs: 20 });
    expect(mocks.deliverTenant).not.toHaveBeenCalled();
    expect(mocks.followOnBuilds).not.toHaveBeenCalled();
  });
});

describe('sweep', () => {
  it('sets the run deadline to its start plus the worker’s maximum duration', async () => {
    await sweep();
    expect(mocks.runSweep).toHaveBeenCalledWith({ runDeadline: NOW + WORKER_MAX_DURATION_MS });
  });
  it('keeps a run deadline it is given', async () => {
    await sweep({ runDeadline: NOW + 7 });
    expect(mocks.runSweep).toHaveBeenCalledWith({ runDeadline: NOW + 7 });
  });
});
