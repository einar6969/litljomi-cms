// The sweep's steps with a fake admin client (plan Tasks 21 and 30, decisions 36.2 and 37.1): stale
// building releases are failed first and alerted, and a failing step does not stop the next one
// (Task 21 quality r1, Minor 2). M3-02: the sweep reads the retry schedule at its clock (a fake
// one here) and alerts when a stale failure exhausts the build retries. The steps' database side
// runs in pipeline.integration.test.ts and the pgTAP suites.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Reply = { data?: unknown; error?: { code: string; message: string } };
const order: string[] = [];
const args: Array<{ fn: string; args: Record<string, unknown> }> = [];
let handlers: Record<string, (a: Record<string, unknown>) => Reply> = {};
/** The bundles the fake delivery bucket serves to a retry, by path. */
const bundles = new Map<string, unknown>();
const fakeClient = {
  storage: {
    from: (_bucket: string) => ({
      download: async (path: string) =>
        bundles.has(path) ? { data: new Blob([JSON.stringify(bundles.get(path))]), error: null } : { data: null, error: new Error(`no ${path}`) },
    }),
  },
  rpc: vi.fn(async (fn: string, a: Record<string, unknown>) => {
    order.push(fn);
    args.push({ fn, args: a });
    const handler = handlers[fn];
    if (!handler) throw new Error(`unexpected rpc ${fn}`);
    const reply = handler(a);
    return { data: reply.data ?? null, error: reply.error ?? null };
  }),
};
vi.mock('../../admin-client', () => ({ createAdminClient: () => fakeClient }));
const alertMock = vi.fn(async (_event: string, _details: Record<string, unknown>) => {});
vi.mock('../alerts', () => ({ alert: (event: string, details: Record<string, unknown>) => alertMock(event, details) }));
const processPendingMock = vi.fn(async () => {
  order.push('processPendingRequests');
  return [];
});
vi.mock('../process-request', () => ({ processPendingRequests: () => processPendingMock() }));
const deliverTenantMock = vi.fn(async (tenantId: string): Promise<{ status: string; releaseId?: string; omitted: string[] }> => {
  order.push(`deliverTenant ${tenantId}`);
  return { status: 'delivered', releaseId: `rel-${tenantId}`, omitted: [] };
});
const confirmReleaseMock = vi.fn(async (_db: unknown, release: { tenantId: string; number: number }, _o: unknown, retry?: ReadonlySet<string>) => {
  order.push(`confirmRelease ${release.tenantId} #${release.number} [${[...(retry ?? [])].join(',')}]`);
});
const confirmWithdrawalRetryMock = vi.fn(
  async (_db: unknown, release: { tenantId: string; number: number; notifyRelease: number }, states: ReadonlyMap<string, unknown>, _o: unknown) => {
    order.push(`confirmWithdrawalRetry ${release.tenantId} #${release.number}→#${release.notifyRelease} [${[...states.keys()].join(',')}]`);
  },
);
/** R13: the follow-on after a tenant's build (its own behaviour is in deliver.test.ts). */
const followOnMock = vi.fn(async (_db: unknown, _tenantId: string, _first: unknown, _o: unknown) => {});
vi.mock('../deliver', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../deliver')>()),
  deliverTenant: (tenantId: string) => deliverTenantMock(tenantId),
  followOnBuilds: (db: unknown, tenantId: string, first: unknown, o: unknown) => followOnMock(db, tenantId, first, o),
  confirmWithdrawalRetry: (db: unknown, release: { tenantId: string; number: number; notifyRelease: number }, states: ReadonlyMap<string, unknown>, o: unknown) =>
    confirmWithdrawalRetryMock(db, release, states, o),
  confirmRelease: (db: unknown, release: { tenantId: string; number: number }, o: unknown, retry?: ReadonlySet<string>) =>
    confirmReleaseMock(db, release, o, retry),
}));
/** Step 7, the mail to editors: its own behaviour is in mail/__tests__/due.test.ts. */
const sendDueMailsMock = vi.fn(async () => {});
vi.mock('../../mail/due', () => ({ sendDueMails: () => sendDueMailsMock() }));
/** Step 8, the link check: its own behaviour is in links/__tests__/link-check.test.ts. */
const checkLinksMock = vi.fn(async (_db: unknown, _options: Record<string, unknown>) => {});
vi.mock('../../links/link-check', () => ({ checkLinks: (db: unknown, options: Record<string, unknown>) => checkLinksMock(db, options) }));

const {
  failStaleReleases,
  runSweep,
  SHARED_STATE_MAX_WAIT_SECONDS,
  SHARED_STATE_MIN_INTERVAL_SECONDS,
  SHARED_STATE_QUIET_SECONDS,
  STALE_RELEASE_SECONDS,
} = await import('../sweep');

const STALE = [
  { release_id: 'r1', tenant_id: 't1', number: 4, created_at: '2026-11-02T09:00:00+00:00' },
  { release_id: 'r2', tenant_id: 't2', number: 1, created_at: '2026-11-02T08:00:00+00:00' },
];

/** A fake clock: 2026-11-03 12:00 UTC. */
const clock = { now: () => Date.UTC(2026, 10, 3, 12, 0, 0) };

beforeEach(() => {
  order.length = 0;
  args.length = 0;
  alertMock.mockClear();
  sendDueMailsMock.mockClear();
  checkLinksMock.mockClear();
  processPendingMock.mockClear();
  deliverTenantMock.mockClear();
  followOnMock.mockClear();
  confirmReleaseMock.mockClear();
  confirmWithdrawalRetryMock.mockClear();
  bundles.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  handlers = {
    worker_fail_stale_releases: () => ({ data: STALE }),
    worker_fire_schedules: () => ({ data: [] }),
    worker_unconfirmed_withdrawals: () => ({ data: [] }),
    worker_tenants_to_release_v3: () => ({ data: [{ tenant_id: 't1' }] }),
    worker_deliveries_to_retry: () => ({ data: [] }),
    worker_private_orphans: () => ({ data: [] }),
    worker_record_release_expiry: () => ({ data: [] }),
    worker_claim_release_cleanup_v2: () => ({ data: [] }),
    worker_claim_entry_checks: () => ({ data: [] }),
    worker_purge_expired: () => ({ data: [] }),
    worker_delete_expired_replaced_drafts: () => ({ data: 0 }),
    worker_delete_stale_presence: () => ({ data: 0 }),
    worker_delete_ended_presence_windows: () => ({ data: 0 }),
    worker_end_shared_previews: () => ({ data: 0 }),
    worker_tend_photo_requests: () => ({ data: { ended: 0, lapsed: 0, expired: 0 } }),
    worker_unreported_photos: () => ({ data: [] }),
    worker_inbox_orphans: () => ({ data: [] }),
    worker_release_retry: () => ({ data: [{ status: 'failed', next_attempt_at: '2026-11-03T12:01:00Z', retries_exhausted: false }] }),
  };
});
const withoutRetryReads = (fns: string[]) => fns.filter((fn) => fn !== 'worker_release_retry');
afterEach(() => {
  vi.restoreAllMocks();
});

describe('failStaleReleases', () => {
  it('fails stale building releases through the database and alerts once per failed release', async () => {
    const failed = await failStaleReleases(fakeClient as never);

    expect(failed).toEqual(STALE);
    expect(order).toEqual(['worker_fail_stale_releases', 'worker_release_retry', 'worker_release_retry']);
    expect(STALE_RELEASE_SECONDS).toBe(420);
    expect(alertMock.mock.calls).toEqual([
      ['release.stale_failed', { tenantId: 't1', releaseId: 'r1', number: 4, createdAt: STALE[0]!.created_at, maxAgeSeconds: 420 }],
      ['release.stale_failed', { tenantId: 't2', releaseId: 'r2', number: 1, createdAt: STALE[1]!.created_at, maxAgeSeconds: 420 }],
    ]);
  });

  it('alerts release.retries_exhausted for a stale failure that exhausted its tenant\'s build retries (M3-02)', async () => {
    handlers.worker_release_retry = (a) => ({
      data: [{ status: 'failed', next_attempt_at: null, retries_exhausted: a.p_release_id === 'r2' }],
    });

    await failStaleReleases(fakeClient as never);

    expect(args.filter((c) => c.fn === 'worker_release_retry').map((c) => c.args)).toEqual([{ p_release_id: 'r1' }, { p_release_id: 'r2' }]);
    expect(alertMock.mock.calls.map((c) => c[0])).toEqual(['release.stale_failed', 'release.stale_failed', 'release.retries_exhausted']);
    expect(alertMock.mock.calls[2]).toEqual(['release.retries_exhausted', { tenantId: 't2', releaseId: 'r2', number: 1 }]);
  });

  it('alerts nothing when nothing is stale', async () => {
    handlers.worker_fail_stale_releases = () => ({ data: [] });
    expect(await failStaleReleases(fakeClient as never)).toEqual([]);
    expect(alertMock).not.toHaveBeenCalled();
  });
});

describe('runSweep', () => {
  it('fails stale releases first, then builds the tenants and retries the deliveries due', async () => {
    await runSweep();

    expect(withoutRetryReads(order)).toEqual([
      'worker_fail_stale_releases',
      'worker_fire_schedules',
      'processPendingRequests',
      'worker_unconfirmed_withdrawals',
      'worker_tenants_to_release_v3',
      'worker_deliveries_to_retry',
      'deliverTenant t1',
      'worker_claim_entry_checks',
      'worker_releases_to_open',
      'worker_claim_proofs',
      'worker_private_orphans',
      'worker_record_release_expiry',
      'worker_claim_release_cleanup_v2',
      'worker_purge_expired',
      'worker_delete_expired_replaced_drafts',
      'worker_delete_stale_presence',
      'worker_delete_ended_presence_windows',
      'worker_end_shared_previews',
      'worker_tend_photo_requests',
      'worker_unreported_photos',
      'worker_inbox_orphans',
    ]);
  });

  it('a failing step does not stop the next ones; the sweep then throws an AggregateError with one error per failed step', async () => {
    handlers.worker_fail_stale_releases = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    processPendingMock.mockImplementationOnce(async () => {
      order.push('processPendingRequests');
      throw new Error('claim failed');
    });
    handlers.worker_deliveries_to_retry = () => ({ error: { code: '08006', message: 'connection failure' } });

    const error = await runSweep().then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(AggregateError);
    const errors = (error as AggregateError).errors.map((e: Error) => e.message);
    expect(errors).toEqual([
      'worker_fail_stale_releases: 57014 canceling statement due to statement timeout',
      'claim failed',
      'worker_deliveries_to_retry: 08006 connection failure',
    ]);
    // Steps 2 to 5 still ran after the failures before them.
    expect(withoutRetryReads(order)).toEqual([
      'worker_fail_stale_releases',
      'worker_fire_schedules',
      'processPendingRequests',
      'worker_unconfirmed_withdrawals',
      'worker_tenants_to_release_v3',
      'worker_deliveries_to_retry',
      'deliverTenant t1',
      'worker_claim_entry_checks',
      'worker_releases_to_open',
      'worker_claim_proofs',
      'worker_private_orphans',
      'worker_record_release_expiry',
      'worker_claim_release_cleanup_v2',
      'worker_purge_expired',
      'worker_delete_expired_replaced_drafts',
      'worker_delete_stale_presence',
      'worker_delete_ended_presence_windows',
      'worker_end_shared_previews',
      'worker_tend_photo_requests',
      'worker_unreported_photos',
      'worker_inbox_orphans',
    ]);
  });

  // Security fix, Thread A (§8.4): every failed step alerts, once per step and sweep, with an hour
  // bucket of the sweep's clock for the email's incident key.
  it('alerts worker.step_failed once per failed step, with the step, the first failure\'s code, the count and the hour', async () => {
    handlers.worker_fail_stale_releases = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 't1' }, { tenant_id: 't2' }] });
    deliverTenantMock.mockRejectedValueOnce(new Error('t1 broke')).mockRejectedValueOnce(new Error('t2 broke'));

    await expect(runSweep(clock)).rejects.toThrow(AggregateError);

    expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed')).toEqual([
      ['worker.step_failed', { step: 'stale_releases', code: '57014', failures: 1, bucket: '2026-11-03T12' }],
      ['worker.step_failed', { step: 'release', code: 'unknown', failures: 2, bucket: '2026-11-03T12' }],
    ]);
  });

  // Decision 113.1: what is not made into a request now still waits, so the rest of the sweep goes on.
  it('makes the requests whose set time has come before it processes requests, no more than those take, and a failure there is a failed step', async () => {
    handlers.worker_fail_stale_releases = () => ({ data: [] });
    await runSweep(clock);
    expect(order.indexOf('worker_fire_schedules')).toBe(order.indexOf('processPendingRequests') - 1);
    expect(args.find((a) => a.fn === 'worker_fire_schedules')).toEqual({ fn: 'worker_fire_schedules', args: { p_limit: 10 } });

    // Set by somebody who has lost access since: refused as it was made, and only the operator can be told.
    const fired = { request_id: 'q1', tenant_id: 't1', entry_id: 'e1', action: 'unpublish', scheduled_for: '2026-11-03T12:00:00Z' };
    handlers.worker_fire_schedules = () => ({ data: [{ ...fired, rejected: false }, { ...fired, request_id: 'q2', rejected: true }] });
    alertMock.mockClear();
    await runSweep(clock);
    expect(alertMock.mock.calls.filter((c) => c[0] === 'publish_request.schedule_rejected').map((c) => (c[1] as { requestId: string }).requestId)).toEqual(['q2']);

    order.length = 0;
    handlers.worker_fire_schedules = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    await expect(runSweep(clock)).rejects.toThrow(AggregateError);
    expect(order).toContain('processPendingRequests');
    expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed')).toEqual([['worker.step_failed', { step: 'schedules', code: '57014', failures: 1, bucket: '2026-11-03T12' }]]);
  });

  // Mail can take the rest of the run, and a run that is cut off raises nothing more (§8.4).
  it('raises the alerts for failed steps before it sends any mail to editors', async () => {
    handlers.worker_fail_stale_releases = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    sendDueMailsMock.mockImplementationOnce(async () => {
      expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed')).toHaveLength(1);
      order.push('sendDueMails');
    });

    await expect(runSweep(clock)).rejects.toThrow(AggregateError);

    expect(order).toContain('sendDueMails');
    expect(sendDueMailsMock).toHaveBeenCalledTimes(1);
  });

  // It waits for strangers' servers, so everything else is done by then, alerts included.
  it('checks links last of all, also when a step failed, with the run\'s deadline', async () => {
    handlers.worker_fail_stale_releases = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    checkLinksMock.mockImplementationOnce(async () => {
      expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed')).toHaveLength(1);
      expect(sendDueMailsMock).toHaveBeenCalledTimes(1);
    });

    await expect(runSweep({ ...clock, runDeadline: 123 })).rejects.toThrow(AggregateError);

    expect(checkLinksMock).toHaveBeenCalledTimes(1);
    expect(checkLinksMock.mock.calls[0]![1]).toMatchObject({ runDeadline: 123 });
  });

  it('alerts no step failure when every step succeeds', async () => {
    handlers.worker_fail_stale_releases = () => ({ data: [] });

    await runSweep(clock);

    expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed')).toEqual([]);
  });

  it('a failing orphan removal is reported like any other step', async () => {
    handlers.worker_private_orphans = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });

    const error = await runSweep().then(
      () => null,
      (e: unknown) => e,
    );

    expect((error as AggregateError).errors.map((e: Error) => e.message)).toEqual([
      'worker_private_orphans: 57014 canceling statement due to statement timeout',
    ]);
  });

  it('a failing retention step is reported like any other step (M3-06)', async () => {
    handlers.worker_claim_release_cleanup_v2 = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });

    const error = await runSweep().then(
      () => null,
      (e: unknown) => e,
    );

    expect((error as AggregateError).errors.map((e: Error) => e.message)).toEqual([
      'worker_claim_release_cleanup_v2: 57014 canceling statement due to statement timeout',
    ]);
  });

  it('a failing check of entries published before a site was connected is reported like any other step', async () => {
    handlers.worker_claim_entry_checks = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });

    const error = await runSweep(clock).then(
      () => null,
      (e: unknown) => e,
    );

    expect((error as AggregateError).errors.map((e: Error) => e.message)).toEqual([
      'worker_claim_entry_checks: 57014 canceling statement due to statement timeout',
    ]);
    expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed')).toEqual([
      ['worker.step_failed', { step: 'entry_checks', code: '57014', failures: 1, bucket: '2026-11-03T12' }],
    ]);
  });

  // H2 (docs-1.0:docs/plans/2026-12-03-trash.md section 5): step 6 purges what has been in the trash past
  // its window, at the sweep's clock; the database chooses what is due and what may go.
  it('purges expired trash, then the expired copies of replaced drafts at its clock, 50 and 200 at most, stale presence and the windows that are over, the shared previews past their time, and last the photo requests', async () => {
    await runSweep(clock);

    expect(withoutRetryReads(order).slice(-8)).toEqual(['worker_purge_expired', 'worker_delete_expired_replaced_drafts', 'worker_delete_stale_presence', 'worker_delete_ended_presence_windows', 'worker_end_shared_previews', 'worker_tend_photo_requests', 'worker_unreported_photos', 'worker_inbox_orphans']);
    expect(args.find((c) => c.fn === 'worker_delete_expired_replaced_drafts')?.args).toEqual({ p_now: '2026-11-03T12:00:00.000Z', p_limit: 200 });
    expect(args.find((c) => c.fn === 'worker_purge_expired')?.args).toEqual({ p_now: '2026-11-03T12:00:00.000Z', p_limit: 50 });
  });

  it('a failing purge of expired trash is reported like any other step', async () => {
    handlers.worker_purge_expired = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });

    const error = await runSweep(clock).then(
      () => null,
      (e: unknown) => e,
    );

    expect((error as AggregateError).errors.map((e: Error) => e.message)).toEqual([
      'worker_purge_expired: 57014 canceling statement due to statement timeout',
    ]);
    expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed')).toEqual([
      ['worker.step_failed', { step: 'trash_purge', code: '57014', failures: 1, bucket: '2026-11-03T12' }],
    ]);
  });

  it('a failing deletion of expired copies, stale presence, ended windows or shared previews is reported like any other step, and a failure before it does not stop it', async () => {
    handlers.worker_purge_expired = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    handlers.worker_delete_expired_replaced_drafts = () => ({ error: { code: '08006', message: 'connection failure' } });
    handlers.worker_delete_stale_presence = () => ({ error: { code: '08006', message: 'connection failure' } });
    handlers.worker_delete_ended_presence_windows = () => ({ error: { code: '08006', message: 'connection failure' } });
    handlers.worker_end_shared_previews = () => ({ error: { code: '08006', message: 'connection failure' } });

    await expect(runSweep(clock)).rejects.toThrow(AggregateError);

    expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed').map((c) => c[1].step)).toEqual(['trash_purge', 'replaced_drafts', 'stale_presence', 'presence_windows', 'shared_previews']);
  });

  it('each part of the photo requests goes on where another failed, and they are one step', async () => {
    const down = () => ({ error: { code: '08006', message: 'connection failure' } });
    Object.assign(handlers, { worker_tend_photo_requests: down, worker_unreported_photos: down, worker_inbox_orphans: down });

    await expect(runSweep(clock)).rejects.toThrow(AggregateError);

    expect(order.slice(-3)).toEqual(['worker_tend_photo_requests', 'worker_unreported_photos', 'worker_inbox_orphans']);
    expect(alertMock.mock.calls.filter((c) => c[0] === 'worker.step_failed')).toEqual([['worker.step_failed', { step: 'photo_requests', code: '08006', failures: 3, bucket: '2026-11-03T12' }]]);
  });

  it('a failing step before it does not stop the purge of expired trash', async () => {
    handlers.worker_claim_release_cleanup_v2 = () => ({ error: { code: '08006', message: 'connection failure' } });

    await expect(runSweep(clock)).rejects.toThrow(AggregateError);

    expect(order).toContain('worker_purge_expired');
  });

  it('checks entries published before a site was connected after the builds and retries, at its clock', async () => {
    await runSweep(clock);

    expect(args.find((c) => c.fn === 'worker_claim_entry_checks')?.args).toEqual({ p_now: '2026-11-03T12:00:00.000Z', p_limit: 10 });
  });

  it('reads retention at its clock: the hour after delivery is the database\'s to decide (M3-06)', async () => {
    await runSweep(clock);

    expect(args.find((c) => c.fn === 'worker_claim_release_cleanup_v2')?.args).toEqual({ p_now: '2026-11-03T12:00:00.000Z', p_limit: 20 });
  });

  it('reads the schedule at its clock: both selections get p_now (M3-02)', async () => {
    await runSweep(clock);

    expect(args.find((c) => c.fn === 'worker_tenants_to_release_v3')?.args).toMatchObject({ p_now: '2026-11-03T12:00:00.000Z' });
    expect(args.find((c) => c.fn === 'worker_deliveries_to_retry')?.args).toEqual({ p_now: '2026-11-03T12:00:00.000Z' });
  });

  // Decision 107, stage 4a: whether a tenant is listed for shared state is the database's, by its switch.
  it('passes the quiet period, the maximum wait and the minimum interval of an automatic release', async () => {
    await runSweep(clock);

    expect([SHARED_STATE_QUIET_SECONDS, SHARED_STATE_MAX_WAIT_SECONDS, SHARED_STATE_MIN_INTERVAL_SECONDS]).toEqual([30, 120, 60]);
    expect(args.find((c) => c.fn === 'worker_tenants_to_release_v3')?.args).toEqual({
      p_now: '2026-11-03T12:00:00.000Z',
      p_quiet: '30 seconds',
      p_max_wait: '120 seconds',
      p_min_interval: '60 seconds',
    });
  });

  // The cleanup (decisions 107 and 109): one selection, and no fallback to the ones before it.
  it('a database without the selection fails the step: no older selection is asked, and the sweep goes on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    handlers.worker_tenants_to_release_v3 = () => ({ error: { code: 'PGRST202', message: 'Could not find the function' } });
    handlers.worker_tenants_to_release_v2 = () => ({ data: [{ tenant_id: 't1' }] });
    handlers.worker_tenants_to_release = () => ({ data: [{ tenant_id: 't1' }] });
    handlers.worker_deliveries_to_retry = () => ({ data: [] });

    await expect(runSweep(clock)).rejects.toBeInstanceOf(AggregateError);

    expect(order.filter((fn) => fn.startsWith('worker_tenants_to_release'))).toEqual(['worker_tenants_to_release_v3']);
    expect(deliverTenantMock).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('worker_tenants_to_release'));
    expect(logged).toHaveBeenCalledWith('[cms-worker] sweep: listing tenants to release failed', expect.anything());
    expect(alertMock).toHaveBeenCalledWith('worker.step_failed', expect.objectContaining({ step: 'tenants_to_release' }));
    expect(order).toContain('worker_deliveries_to_retry');
  });

  it('any other failure of the selection is the step\'s failure, as well', async () => {
    handlers.worker_tenants_to_release_v3 = () => ({ error: { code: '42501', message: 'permission denied' } });

    await expect(runSweep(clock)).rejects.toBeInstanceOf(AggregateError);

    expect(order.filter((fn) => fn.startsWith('worker_tenants_to_release'))).toEqual(['worker_tenants_to_release_v3']);
    expect(deliverTenantMock).not.toHaveBeenCalled();
  });

  it('a later clock is passed as it is: the database decides what is due', async () => {
    await runSweep({ now: () => Date.UTC(2026, 10, 4, 12, 0, 0) });

    expect(args.find((c) => c.fn === 'worker_deliveries_to_retry')?.args).toEqual({ p_now: '2026-11-04T12:00:00.000Z' });
  });

  // Task 29 security r1, Minor 1: one tenant's build (and its pointer poll) no longer delays
  // another tenant's notify retries.
  describe('builds and retries per tenant', () => {
    const row = (tenant: string, release: number, site: string) => ({
      release_id: `rel-${tenant}-${release}`,
      tenant_id: tenant,
      tenant_slug: tenant,
      release_number: release,
      bundle_path: `${tenant}/releases/${release}.json`,
      previous_bundle_path: null,
      site_id: site,
      notify_status: 'failed',
      notify_attempts: 1,
      live_status: 'pending',
      requests: [],
    });
    const bundle = (tenant: string, release: number) => ({ format: 1, tenant, release, generatedAt: 'x', entries: {} });
    beforeEach(() => {
      for (const [t, n] of [['prufa', 3], ['demo', 8]] as const) bundles.set(`${t}/releases/${n}.json`, bundle(t, n));
    });

    it('a tenant with nothing to build retries at once, without waiting for another tenant’s build', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 'prufa' }] });
      handlers.worker_deliveries_to_retry = () => ({ data: [row('demo', 8, 'sd1'), row('demo', 8, 'sd2')] });
      let finishBuild!: () => void;
      deliverTenantMock.mockImplementationOnce(async (tenantId: string) => {
        order.push(`deliverTenant ${tenantId}`);
        await new Promise<void>((resolve) => (finishBuild = resolve));
        order.push(`delivered ${tenantId}`);
        return { status: 'delivered', releaseId: 'rel-prufa-4', omitted: [] };
      });

      const sweep = runSweep();
      await vi.waitFor(() => expect(confirmReleaseMock).toHaveBeenCalled());
      expect(order).toContain('confirmRelease demo #8 [sd1,sd2]');
      expect(order).not.toContain('delivered prufa');
      finishBuild();
      await sweep;

      expect(order.indexOf('confirmRelease demo #8 [sd1,sd2]')).toBeLessThan(order.indexOf('delivered prufa'));
    });

    it('a tenant whose build delivered a release drops the retries of the release it superseded', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 'prufa' }] });
      handlers.worker_deliveries_to_retry = () => ({ data: [row('prufa', 3, 'sp1')] });

      await runSweep();

      expect(order).toContain('deliverTenant prufa');
      expect(confirmReleaseMock).not.toHaveBeenCalled();
    });

    it('a tenant whose build did not deliver (busy, failed, nothing to build) retries after it', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 'prufa' }] });
      handlers.worker_deliveries_to_retry = () => ({ data: [row('prufa', 3, 'sp1')] });
      deliverTenantMock.mockImplementationOnce(async (tenantId: string) => {
        order.push(`deliverTenant ${tenantId}`);
        return { status: 'busy', omitted: [] };
      });

      await runSweep();

      expect(order.indexOf('deliverTenant prufa')).toBeLessThan(order.indexOf('confirmRelease prufa #3 [sp1]'));
    });

    // R13: the sweep's build is followed on as the fast path's is.
    it('a tenant whose build delivered a release is followed on, with the sweep’s client and options', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 'prufa' }] });
      const options = { ...clock, runDeadline: clock.now() + 300_000 };

      await runSweep(options);

      expect(followOnMock).toHaveBeenCalledTimes(1);
      expect(followOnMock).toHaveBeenCalledWith(fakeClient, 'prufa', { status: 'delivered', releaseId: 'rel-prufa', omitted: [] }, options);
      expect(followOnMock.mock.invocationCallOrder[0]).toBeGreaterThan(deliverTenantMock.mock.invocationCallOrder[0]!);
    });

    it.each(['busy', 'failed'])('a tenant whose build was %s is not followed on, and retries as before', async (status) => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 'prufa' }] });
      handlers.worker_deliveries_to_retry = () => ({ data: [row('prufa', 3, 'sp1')] });
      deliverTenantMock.mockImplementationOnce(async (tenantId: string) => {
        order.push(`deliverTenant ${tenantId}`);
        return { status, omitted: [] };
      });

      await runSweep();

      expect(followOnMock).not.toHaveBeenCalled();
      expect(order.indexOf('deliverTenant prufa')).toBeLessThan(order.indexOf('confirmRelease prufa #3 [sp1]'));
    });

    it('a tenant whose build threw is not followed on', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 'prufa' }] });
      deliverTenantMock.mockRejectedValueOnce(new Error('prufa broke'));

      await expect(runSweep()).rejects.toThrow(AggregateError);

      expect(followOnMock).not.toHaveBeenCalled();
    });

    it('a tenant whose build threw leaves its retries to the next sweep, and the error is reported', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 'prufa' }] });
      handlers.worker_deliveries_to_retry = () => ({ data: [row('prufa', 3, 'sp1'), row('demo', 8, 'sd1')] });
      deliverTenantMock.mockRejectedValueOnce(new Error('prufa broke'));

      const error = await runSweep().then(
        () => null,
        (e: unknown) => e,
      );

      expect((error as AggregateError).errors.map((e: Error) => e.message)).toEqual(['prufa broke']);
      expect(confirmReleaseMock.mock.calls.map((c) => c[1].tenantId)).toEqual(['demo']);
    });

    // Decision 107: retention by expiry may have deleted the release before the latest.
    describe('a retry whose previous bundle is not there', () => {
      const retried = async (known: unknown[]) => {
        handlers.worker_tenants_to_release_v3 = () => ({ data: [] });
        handlers.worker_deliveries_to_retry = () => ({ data: [{ ...row('prufa', 3, 'sp1'), previous_bundle_path: 'prufa/releases/2.json' }] });
        handlers.worker_previous_entries = () => ({ data: known });
        await runSweep();
        expect(args.find((a) => a.fn === 'worker_previous_entries')?.args).toEqual({ p_release_id: 'rel-prufa-3' });
        return confirmReleaseMock.mock.calls[0]![1] as unknown as Record<string, unknown>;
      };

      it('has none, and asks nothing, when the release is the first: the database gives no path', async () => {
        handlers.worker_tenants_to_release_v3 = () => ({ data: [] });
        handlers.worker_deliveries_to_retry = () => ({ data: [row('prufa', 3, 'sp1')] });
        await runSweep();
        expect((confirmReleaseMock.mock.calls[0]![1] as unknown as { previousBundle: unknown }).previousBundle).toBeNull();
        expect(order).not.toContain('worker_previous_entries');
      });

      it('has what was kept of it', async () => {
        const entries = { news: [{ id: 'e1', slug: 'a', sortAt: null }] };
        const release = await retried([{ release_number: 2, bundle_path: null, entries, withdrawals: { sp1: { withdrawals: [], withdrawn: [] } } }]);
        expect(release.previousBundle).toEqual({ entries });
        expect(release).not.toHaveProperty('storedWithdrawals');
      });

      it('knows that it is gone when nothing was kept, with what each delivery stored', async () => {
        const state = { withdrawals: [{ entryId: 'e1', requestIds: [], checks: [], ownPath: null }], withdrawn: ['e2'] };
        const release = await retried([{ release_number: 2, bundle_path: null, entries: null, withdrawals: { sp1: state } }]);
        expect(release.previousBundle).toBe('gone');
        expect(release.storedWithdrawals).toEqual(new Map([['sp1', state]]));
      });

      it('a path that is given is read, and one that cannot be read fails the retry: nothing is checked without it', async () => {
        handlers.worker_tenants_to_release_v3 = () => ({ data: [] });
        handlers.worker_deliveries_to_retry = () => ({ data: [{ ...row('prufa', 3, 'sp1'), previous_bundle_path: 'prufa/releases/2.json' }] });
        // Not deleted as far as the database knows, or a database that can't say.
        for (const reply of [{ data: [{ release_number: 2, bundle_path: 'prufa/releases/2.json', entries: null, withdrawals: {} }] }, { data: [] }, { error: { code: 'PGRST202', message: 'no function' } }]) {
          handlers.worker_previous_entries = () => reply;
          await expect(runSweep()).rejects.toThrow(AggregateError);
        }
        expect(confirmReleaseMock).not.toHaveBeenCalled();
        bundles.set('prufa/releases/2.json', bundle('prufa', 2));
        order.length = 0;
        await runSweep();
        expect((confirmReleaseMock.mock.calls[0]![1] as unknown as { previousBundle: unknown }).previousBundle).toEqual(bundle('prufa', 2));
        expect(order).not.toContain('worker_previous_entries');
      });
    });

    // W1: a superseded release's unconfirmed withdrawals.
    const withdrawalRow = (tenant: string, release: number, site: string, latest: number) => ({
      ...row(tenant, release, site),
      bundle_path: null,
      notify_status: 'ok',
      live_status: 'not_confirmed',
      notify_release_number: latest,
      withdrawal: { pending: [{ entryId: 'e1', requestIds: ['u1'], checks: [{ path: '/x', expect: 'absent' }], ownPath: '/x' }], withdrawn: [], others: false, alerted: false, hourOver: false },
    });

    it('checks a superseded release\'s withdrawals per site, without reading its bundles, while the tenant builds', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 'prufa' }] });
      handlers.worker_deliveries_to_retry = () => ({ data: [withdrawalRow('prufa', 2, 'sp1', 3), withdrawalRow('prufa', 2, 'sp2', 3), row('prufa', 3, 'sp1')] });

      await runSweep();

      expect(order).toContain('confirmWithdrawalRetry prufa #2→#3 [sp1,sp2]');
      const [, release, states] = confirmWithdrawalRetryMock.mock.calls[0]!;
      expect(release).toMatchObject({ tenantId: 'prufa', tenantSlug: 'prufa', releaseId: 'rel-prufa-2', number: 2, notifyRelease: 3 });
      expect(states.get('sp1')).toEqual(withdrawalRow('prufa', 2, 'sp1', 3).withdrawal);
      // The build delivered, so the latest release's own retry is dropped as before; the
      // withdrawal check is not (it is about an older release the build does not re-check).
      expect(confirmReleaseMock).not.toHaveBeenCalled();
      expect(order.filter((o) => o.startsWith('storage'))).toEqual([]);
    });

    it('a withdrawal check failing is reported like any other retry', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ data: [] });
      handlers.worker_deliveries_to_retry = () => ({ data: [withdrawalRow('demo', 7, 'sd1', 9)] });
      confirmWithdrawalRetryMock.mockRejectedValueOnce(new Error('demo site broke'));

      const error = await runSweep().then(
        () => null,
        (e: unknown) => e,
      );
      expect((error as AggregateError).errors.map((e: Error) => e.message)).toEqual(['demo site broke']);
      expect(alertMock).toHaveBeenCalledWith('worker.step_failed', expect.objectContaining({ step: 'delivery_retry' }));
    });

    it('when the tenants cannot be listed, the retries still run', async () => {
      handlers.worker_tenants_to_release_v3 = () => ({ error: { code: '08006', message: 'connection failure' } });
      handlers.worker_deliveries_to_retry = () => ({ data: [row('prufa', 3, 'sp1')] });

      await expect(runSweep()).rejects.toThrow(AggregateError);
      expect(deliverTenantMock).not.toHaveBeenCalled();
      expect(confirmReleaseMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('a withdrawal whose housekeeping hold ended unconfirmed (Thread E)', () => {
    const row = (over: Record<string, unknown> = {}) => ({
      tenant_id: 'prufa',
      unconfirmed_release_id: null,
      unconfirmed_release_number: null,
      unconfirmed_site_ids: null,
      ...over,
    });

    it('raises one delivery.withdrawal_unconfirmed alert per site the hold left unconfirmed, then builds', async () => {
      handlers.worker_fail_stale_releases = () => ({ data: [] });
      handlers.worker_tenants_to_release_v3 = () => ({
        data: [row({ unconfirmed_release_id: 'rel-7', unconfirmed_release_number: 7, unconfirmed_site_ids: ['s1', 's2'] })],
      });
      alertMock.mockImplementation(async (event: string) => {
        order.push(`alert ${event}`);
      });

      await runSweep(clock);

      expect(alertMock.mock.calls).toEqual([
        ['delivery.withdrawal_unconfirmed', { tenantId: 'prufa', releaseId: 'rel-7', number: 7, siteId: 's1' }],
        ['delivery.withdrawal_unconfirmed', { tenantId: 'prufa', releaseId: 'rel-7', number: 7, siteId: 's2' }],
      ]);
      // The alerts come first; the housekeeping release is built either way.
      const at = (step: string) => order.indexOf(step);
      expect(at('alert delivery.withdrawal_unconfirmed')).toBeGreaterThan(-1);
      expect(at('alert delivery.withdrawal_unconfirmed')).toBeLessThan(at('deliverTenant prufa'));
      alertMock.mockImplementation(async () => {});
    });

    it('marks each alerted site on its delivery, so the alert is not raised again (W1)', async () => {
      handlers.worker_fail_stale_releases = () => ({ data: [] });
      handlers.worker_tenants_to_release_v3 = () => ({
        data: [row({ unconfirmed_release_id: 'rel-7', unconfirmed_release_number: 7, unconfirmed_site_ids: ['s1', 's2'] })],
      });
      handlers.worker_mark_withdrawal_alerted = () => ({ data: true });

      await runSweep(clock);

      expect(args.filter((a) => a.fn === 'worker_mark_withdrawal_alerted').map((a) => a.args)).toEqual(
        ['s1', 's2'].map((siteId) => ({ p_release_id: 'rel-7', p_site_id: siteId, p_now: '2026-11-03T12:00:00.000Z' })),
      );
    });

    // Decision 107, before stage 3c: the alert does not depend on the housekeeping listing.
    const unconfirmed = row({ unconfirmed_release_id: 'rel-7', unconfirmed_release_number: 7, unconfirmed_site_ids: ['s1'] });

    it('raises and marks it for a tenant nothing lists for a build, and builds nothing', async () => {
      handlers.worker_fail_stale_releases = () => ({ data: [] });
      handlers.worker_tenants_to_release_v3 = () => ({ data: [] });
      handlers.worker_unconfirmed_withdrawals = () => ({ data: [unconfirmed] });
      handlers.worker_mark_withdrawal_alerted = () => ({ data: true });

      await runSweep(clock);

      expect(args.find((a) => a.fn === 'worker_unconfirmed_withdrawals')?.args).toEqual({ p_now: '2026-11-03T12:00:00.000Z' });
      expect(alertMock.mock.calls).toEqual([['delivery.withdrawal_unconfirmed', { tenantId: 'prufa', releaseId: 'rel-7', number: 7, siteId: 's1' }]]);
      expect(args.filter((a) => a.fn === 'worker_mark_withdrawal_alerted')).toHaveLength(1);
      expect(deliverTenantMock).not.toHaveBeenCalled();
    });

    it('raises it once when the housekeeping listing names the site too (a mark that could not be written)', async () => {
      handlers.worker_fail_stale_releases = () => ({ data: [] });
      handlers.worker_tenants_to_release_v3 = () => ({ data: [unconfirmed] });
      handlers.worker_unconfirmed_withdrawals = () => ({ data: [unconfirmed] });
      handlers.worker_mark_withdrawal_alerted = () => ({ error: { code: '57014', message: 'timeout' } });

      await runSweep(clock);

      expect(alertMock.mock.calls.map((c) => c[0])).toEqual(['delivery.withdrawal_unconfirmed']);
      expect(deliverTenantMock).toHaveBeenCalledWith('prufa');
    });

    it('is left to the housekeeping listing when the new one fails, or is not in the database yet', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      handlers.worker_fail_stale_releases = () => ({ data: [] });
      handlers.worker_tenants_to_release_v3 = () => ({ data: [unconfirmed] });
      handlers.worker_mark_withdrawal_alerted = () => ({ data: true });

      handlers.worker_unconfirmed_withdrawals = () => ({ error: { code: 'PGRST202', message: 'Could not find the function' } });
      await runSweep(clock);
      expect(alertMock.mock.calls.map((c) => c[0])).toEqual(['delivery.withdrawal_unconfirmed']);

      alertMock.mockClear();
      handlers.worker_unconfirmed_withdrawals = () => ({ error: { code: '57014', message: 'timeout' } });
      await expect(runSweep(clock)).rejects.toThrow(AggregateError);
      expect(alertMock.mock.calls.map((c) => [c[0], c[1].step])).toEqual([
        ['delivery.withdrawal_unconfirmed', undefined],
        ['worker.step_failed', 'unconfirmed_withdrawals'],
      ]);
    });

    it('raises nothing for a tenant listed without unconfirmed sites', async () => {
      handlers.worker_fail_stale_releases = () => ({ data: [] });
      handlers.worker_tenants_to_release_v3 = () => ({ data: [row(), row({ tenant_id: 'labak', unconfirmed_site_ids: [] })] });

      await runSweep(clock);

      expect(alertMock).not.toHaveBeenCalled();
      expect(deliverTenantMock.mock.calls.map((c) => c[0]).sort()).toEqual(['labak', 'prufa']);
    });
  });

  it('a record of what expiry names that fails is logged and changes nothing (decision 107)', async () => {
    handlers.worker_fail_stale_releases = () => ({ data: [] });
    handlers.worker_record_release_expiry = () => ({ error: { code: '57014', message: 'timeout' } });

    await runSweep(clock);

    expect(args.find((c) => c.fn === 'worker_record_release_expiry')?.args).toEqual({ p_now: '2026-11-03T12:00:00.000Z' });
    expect(order).toContain('worker_claim_release_cleanup_v2');
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('one tenant’s failing release does not stop the others', async () => {
    handlers.worker_tenants_to_release_v3 = () => ({ data: [{ tenant_id: 't1' }, { tenant_id: 't2' }] });
    deliverTenantMock.mockRejectedValueOnce(new Error('t1 broke'));

    await expect(runSweep()).rejects.toThrow(AggregateError);
    expect(deliverTenantMock.mock.calls.map((c) => c[0])).toEqual(['t1', 't2']);
  });
});
