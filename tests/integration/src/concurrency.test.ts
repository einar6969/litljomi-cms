// Concurrency of the commit with real Postgres sessions (spec §5.5, §6.2, §7.1,
// §8.5; plan Task 12, decision 8, "Exactness: what M1 proves"). Each pgAs()
// connection holds one open transaction impersonating a role the way PostgREST
// does, so two of them can interleave: expectBlocked() proves that the second
// one is waiting on a lock before the first commits.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TENANT } from './fixtures.ts';
import { askedTenSecondsAgo, closeAll, closeClient, draftVersion, expectBlocked, ownerQuery, pgAs, revisionData, withTx } from './sql.ts';

const one = async <T>(c: pg.Client, text: string, params: unknown[] = []): Promise<T> => {
  const { rows } = await c.query(text, params);
  return Object.values(rows[0] as Record<string, unknown>)[0] as T;
};

// An entry of labak whose draft has gone through `versions` saves, the last
// with `data`: version 1 + versions.length. Committed as editor_labak.
const entryWithDraft = (versions: object[]) =>
  withTx('editor_labak', async (e) => {
    const id = await one<string>(e, `select api.create_entry($1, 'news')`, [TENANT.labak]);
    let v = 1;
    for (const data of versions) v = await one<number>(e, `select api.save_draft($1, $2, $3, 1, 'T', null)`, [id, v, data]);
    return { id, version: v };
  });

// A publish or unpublish request by editor_labak, claimed by the worker so it
// is validating. Claims every pending request (leftovers from earlier runs
// included) so the claim is deterministic.
const claimedRequest = async (entryId: string, action: 'publish' | 'unpublish', version?: number) => {
  const requestId = await withTx('editor_labak', (e) =>
    action === 'publish'
      ? one<string>(e, 'select api.request_publish($1, $2)', [entryId, version])
      : one<string>(e, 'select api.request_unpublish($1)', [entryId]),
  );
  await withTx('service', (w) => w.query('select api.worker_claim_requests(1000)'));
  const [row] = await ownerQuery<{ status: string }>('select status from cms.publish_requests where id = $1', [requestId]);
  expect(row?.status).toBe('validating');
  return requestId;
};

const publishNow = async (entryId: string, version: number) => {
  const r = await claimedRequest(entryId, 'publish', version);
  expect(await withTx('service', (w) => one<string>(w, `select api.worker_commit_publish($1, $2, 1, 'T', now())`, [r, version]))).toBe('committed');
};

const requestStatus = async (id: string) =>
  (await ownerQuery<{ status: string; error: unknown }>('select status, error from cms.publish_requests where id = $1', [id]))[0];
const publishedRev = async (entryId: string) =>
  (await ownerQuery<{ published_rev_id: string | null }>('select published_rev_id from cms.entries where id = $1', [entryId]))[0]
    ?.published_rev_id;

afterAll(closeAll);

describe('exactness under concurrency (consideration 1)', () => {
  it('save_draft waits for an in-flight commit; the revision holds the validated data', async () => {
    const validatedData = { title: 'validated', body: 'v3' };
    const { id: entryId } = await entryWithDraft([{ title: 'v2' }, validatedData]);
    const requestId = await claimedRequest(entryId, 'publish', 3);

    const w = await pgAs('service');
    const e = await pgAs('editor_labak');
    expect(await one(w, `select api.worker_commit_publish($1, 3, 1, 'T', now())`, [requestId])).toBe('committed'); // tx open, locks held
    const pending = e.query(`select api.save_draft($1, 3, '{"title":"new"}', 1, 'new', null)`, [entryId]);
    await expectBlocked(e); // pg_stat_activity shows e waiting on a lock
    await w.query('commit');
    const saved = await pending;
    await e.query('commit');

    expect(Object.values(saved.rows[0])[0]).toBe(4);
    expect(await revisionData(requestId)).toEqual(validatedData);
    expect(await draftVersion(entryId)).toBe(4);
    const [rev] = await ownerQuery<{ draft_version: number; schema_version: number }>(
      `select r.draft_version, r.schema_version from cms.revisions r
       join cms.publish_requests p on p.revision_id = r.id where p.id = $1`,
      [requestId],
    );
    expect(rev).toEqual({ draft_version: 3, schema_version: 1 });
  });

  it('commit A (refs B) holds B; a concurrent unpublish of B waits, then succeeds', async () => {
    const b = await entryWithDraft([{ title: 'B' }]);
    await publishNow(b.id, b.version);
    const a = await entryWithDraft([{ title: 'A', link: { _ref: b.id, _kind: 'entry' } }]);
    const publishA = await claimedRequest(a.id, 'publish', a.version);
    const unpublishB = await claimedRequest(b.id, 'unpublish');

    const w1 = await pgAs('service');
    const w2 = await pgAs('service');
    expect(await one(w1, `select api.worker_commit_publish($1, $2, 1, 'T', now())`, [publishA, a.version])).toBe('committed');
    const pending = w2.query('select api.worker_commit_unpublish($1) as status', [unpublishB]);
    await expectBlocked(w2);
    await w1.query('commit');
    expect((await pending).rows[0].status).toBe('committed');
    await w2.query('commit');

    expect(await publishedRev(a.id)).not.toBeNull();
    expect(await publishedRev(b.id)).toBeNull();
    expect((await requestStatus(publishA))?.status).toBe('committed');
    expect((await requestStatus(unpublishB))?.status).toBe('committed');
  });

  it('unpublish B first; a concurrent commit of A referencing B ends failed_validation', async () => {
    const b = await entryWithDraft([{ title: 'B' }]);
    await publishNow(b.id, b.version);
    const a = await entryWithDraft([{ title: 'A', link: { _ref: b.id, _kind: 'entry' } }]);
    const publishA = await claimedRequest(a.id, 'publish', a.version);
    const unpublishB = await claimedRequest(b.id, 'unpublish');

    const w1 = await pgAs('service');
    const w2 = await pgAs('service');
    expect(await one(w2, 'select api.worker_commit_unpublish($1)', [unpublishB])).toBe('committed'); // holds B FOR UPDATE
    const pending = w1.query(`select api.worker_commit_publish($1, $2, 1, 'T', now()) as status`, [publishA, a.version]);
    await expectBlocked(w1);
    await w2.query('commit');
    expect((await pending).rows[0].status).toBe('failed_validation');
    await w1.query('commit');

    expect(await publishedRev(a.id)).toBeNull();
    expect(await publishedRev(b.id)).toBeNull();
    expect((await requestStatus(publishA))?.error).toMatchObject({
      code: 'invalid_reference',
      refs: [{ path: '$."link"', kind: 'entry', id: b.id, reason: 'unpublished' }],
    });
  });

  it('a tenant suspension waits for an in-flight commit (decision 33: the commit holds the tenant FOR SHARE)', async () => {
    const { id: entryId, version } = await entryWithDraft([{ title: 'tenant lock' }]);
    const requestId = await claimedRequest(entryId, 'publish', version);

    const w = await pgAs('service');
    const s = await pgAs('service'); // the CLI's suspension, as service_role (UPDATE (name, status))
    expect(await one(w, `select api.worker_commit_publish($1, $2, 1, 'T', now())`, [requestId, version])).toBe('committed');
    const pending = s.query(`update cms.tenants set status = 'suspended' where id = $1`, [TENANT.labak]);
    await expectBlocked(s); // without the tenant lock the update would not wait
    await w.query('commit');
    expect((await pending).rowCount).toBe(1);
    await s.query('rollback'); // labak stays active for the other tests

    expect(await publishedRev(entryId)).not.toBeNull();
    const [tenant] = await ownerQuery<{ status: string }>('select status from cms.tenants where id = $1', [TENANT.labak]);
    expect(tenant?.status).toBe('active');
  });

  it('a draft saved between worker_read_request and commit makes the request superseded', async () => {
    const { id: entryId, version } = await entryWithDraft([{ title: 'read' }]);
    const requestId = await claimedRequest(entryId, 'publish', version);

    const w = await pgAs('service');
    const read = await one<{ draft: { version: number; data: unknown } }>(w, 'select api.worker_read_request($1)', [requestId]);
    expect(read.draft).toMatchObject({ version, data: { title: 'read' } });
    await w.query('commit');

    await withTx('editor_labak', (e) => e.query(`select api.save_draft($1, $2, '{"title":"later"}', 1, 'later', null)`, [entryId, version]));

    expect(await withTx('service', (c) => one<string>(c, `select api.worker_commit_publish($1, $2, 1, 'T', now())`, [requestId, version]))).toBe('superseded');
    expect(await publishedRev(entryId)).toBeNull();
    expect(await ownerQuery('select 1 from cms.revisions where entry_id = $1', [entryId])).toEqual([]);
  });

  // Security fix, Thread A (§7.1 "withdrawal always wins"): an older publish still validating
  // must not commit over a newer unpublish that committed meanwhile.
  it('P1 validating, U1 commits (P1 waits on its lock), then P1 is superseded and does not commit', async () => {
    const { id: entryId, version } = await entryWithDraft([{ title: 'live' }]);
    await publishNow(entryId, version);
    const live = await publishedRev(entryId);
    expect(live).not.toBeNull();
    const p1 = await claimedRequest(entryId, 'publish', version);
    const u1 = await claimedRequest(entryId, 'unpublish');

    const wu = await pgAs('service');
    const wp = await pgAs('service');
    expect(await one(wu, 'select api.worker_commit_unpublish($1)', [u1])).toBe('committed'); // tx open, entry locked
    const pending = wp.query(`select api.worker_commit_publish($1, $2, 1, 'T', now())`, [p1, version]);
    await expectBlocked(wp);
    await wu.query('commit');
    const result = await pending;
    await wp.query('commit');

    expect(Object.values(result.rows[0] as Record<string, unknown>)[0]).toBe('superseded');
    expect(await requestStatus(p1)).toEqual({ status: 'superseded', error: { code: 'superseded', newer_request_id: u1 } });
    expect(await requestStatus(u1)).toMatchObject({ status: 'committed' });
    expect(await publishedRev(entryId)).toBeNull();
    expect(await ownerQuery<{ n: number }>('select count(*)::int as n from cms.revisions where entry_id = $1', [entryId])).toEqual([{ n: 1 }]);
  });

  // The 2026-12-09 deadlock (20261212090000_publish_entry_lock.sql): save_draft locks the draft,
  // then its draft_refs foreign key takes FOR KEY SHARE on the entry; the commit held the entry FOR
  // UPDATE and waited for the draft. The editor's session takes the draft first, the worker then
  // holds the entry and waits on the draft, and only then does the save go on: that interleaving.
  it('a save of a draft with references while the commit waits on that draft: no deadlock, the publish is superseded', async () => {
    const target = await entryWithDraft([{ title: 'target' }]);
    const linked = { title: 'linked', link: { _ref: target.id, _kind: 'entry' } };
    const { id: entryId, version } = await entryWithDraft([linked]);
    const requestId = await claimedRequest(entryId, 'publish', version);

    const e = await pgAs('editor_labak');
    const w = await pgAs('service');
    try {
      await e.query('select 1 from cms.drafts where entry_id = $1 for update', [entryId]); // the save's first lock
      const commit = w.query(`select api.worker_commit_publish($1, $2, 1, 'T', now()) as status`, [requestId, version]);
      await expectBlocked(w); // holds the request and the entry, waits on the draft
      // With the entry FOR UPDATE this waited on w, and Postgres broke the cycle with 40P01.
      const saved = await e.query(`select api.save_draft($1, $2, $3, 1, 'later', null) as version`, [entryId, version, { ...linked, title: 'later' }]);
      expect(saved.rows[0].version).toBe(version + 1);
      await e.query('commit');
      expect((await commit).rows[0].status).toBe('superseded');
      await w.query('commit');
    } finally {
      // A failure (the deadlock this guards against) must leave no locks to the tests after it.
      await Promise.all([closeClient(e), closeClient(w)]);
    }

    expect(await requestStatus(requestId)).toMatchObject({
      status: 'superseded',
      error: { code: 'superseded', requested_version: version, draft_version: version + 1 },
    });
    expect(await publishedRev(entryId)).toBeNull();
    expect(await draftVersion(entryId)).toBe(version + 1);
  });

  it('the lighter entry lock still excludes writers of the entry: trash_entry waits for an in-flight commit', async () => {
    const { id: entryId, version } = await entryWithDraft([{ title: 'trash' }]);
    const requestId = await claimedRequest(entryId, 'publish', version);

    const w = await pgAs('service');
    const e = await pgAs('editor_labak');
    try {
      expect(await one(w, `select api.worker_commit_publish($1, $2, 1, 'T', now())`, [requestId, version])).toBe('committed');
      const pending = e.query('select api.trash_entry($1) as result', [entryId]);
      await expectBlocked(e);
      await w.query('commit');
      // It waited, then read the committed pointer: trashing a live entry withdraws it.
      expect((await pending).rows[0].result).toMatchObject({ withdrawing: true });
    } finally {
      await Promise.all([closeClient(e), closeClient(w)]); // the trash is rolled back
    }
    expect((await requestStatus(requestId))?.status).toBe('committed');
  });

  // Security review r1 (Minor): with the entry FOR NO KEY UPDATE, an unpublish request's insert no
  // longer waits for a publish commit. The commit does not see it, and it is decided after the
  // commit, under the entry lock: the withdrawal still wins (§6.2, Unpublish).
  it('an unpublish requested during a publish commit is not held back, and withdraws what the commit published', async () => {
    const { id: entryId, version } = await entryWithDraft([{ title: 'withdraw after' }]);
    const p1 = await claimedRequest(entryId, 'publish', version);

    const w = await pgAs('service');
    let u1: string;
    try {
      expect(await one(w, `select api.worker_commit_publish($1, $2, 1, 'T', now())`, [p1, version])).toBe('committed'); // tx open
      // Not blocked: under FOR UPDATE this insert's foreign key check waited for w.
      u1 = await withTx('editor_labak', (e) => one<string>(e, 'select api.request_unpublish($1)', [entryId]));
      await w.query('commit');
    } finally {
      await closeClient(w);
    }
    expect((await requestStatus(p1))?.status).toBe('committed');
    expect(await publishedRev(entryId)).not.toBeNull();

    await withTx('service', (c) => c.query('select api.worker_claim_requests(1000)'));
    expect(await withTx('service', (c) => one<string>(c, 'select api.worker_commit_unpublish($1)', [u1]))).toBe('committed');
    expect(await publishedRev(entryId)).toBeNull();
  });

  it('two worker_begin_release calls for one tenant: one row, one null', async () => {
    // A building release left by an earlier run would make both calls null.
    const leftovers = await ownerQuery<{ id: string }>(`select id from cms.releases where tenant_id = $1 and status = 'building'`, [TENANT.labak]);
    for (const { id } of leftovers) {
      await withTx('service', (w) => w.query(`select api.worker_finish_release($1, 'failed', null, '{"test":"cleanup"}', '{}', '[]')`, [id]));
    }

    const w1 = await pgAs('service');
    const w2 = await pgAs('service');
    const first = await one<string | null>(w1, 'select r.id from api.worker_begin_release($1) r', [TENANT.labak]);
    expect(first).not.toBeNull();
    const pending = w2.query('select r.id from api.worker_begin_release($1) r', [TENANT.labak]);
    await expectBlocked(w2); // the tenant row lock serialises the two
    await w1.query('commit');
    expect((await pending).rows[0].id).toBeNull();
    await w2.query('commit');

    const building = await ownerQuery<{ id: string }>(`select id from cms.releases where tenant_id = $1 and status = 'building'`, [TENANT.labak]);
    expect(building).toEqual([{ id: first }]);
    await withTx('service', (w) => w.query(`select api.worker_finish_release($1, 'failed', null, '{"test":"cleanup"}', '{}', '[]')`, [first]));
  });
});

// What a release read (decision 107; migration 20261220101000_release_record; spec §7.1): a type's
// order version is raised in the move's own transaction, and the snapshot is one statement, so a
// move is in a release with its version or it is in neither. The database knows no content types
// (§4.1 rule 1), so labak's `news` entries are moved here as any type's are.
describe('an entry is made once for each key (20261230110000)', () => {
  const make = (c: pg.Client, key: string, title: string) =>
    one<{ entry_id: string; version: number; created: boolean }>(c, `select api.create_entry_with_draft($1, 'news', $2, $3, 1, $4, null, null)`, [TENANT.labak, key, { title }, title]);
  const madeWith = (key: string) => ownerQuery<{ id: string; title: string }>('select e.id, d.title from cms.entries e join cms.drafts d on d.entry_id = e.id where e.creation_key = $1', [key]);

  it('two requests of one form at once: the second waits, answers the first one\'s entry and writes nothing', async () => {
    const key = randomUUID();
    const a = await pgAs('editor_labak');
    const b = await pgAs('editor_labak');
    const first = await make(a, key, 'Fyrri');
    const pending = make(b, key, 'Seinni');
    await expectBlocked(b);
    await a.query('commit');
    expect(await pending).toEqual({ entry_id: first.entry_id, version: 1, created: false });
    await b.query('commit');
    expect(first.created).toBe(true);
    expect(await madeWith(key)).toEqual([{ id: first.entry_id, title: 'Fyrri' }]);
  });

  it('the first of them undone: the second makes the entry', async () => {
    const key = randomUUID();
    const a = await pgAs('editor_labak');
    const b = await pgAs('editor_labak');
    await make(a, key, 'Fyrri');
    const pending = make(b, key, 'Seinni');
    await expectBlocked(b);
    await a.query('rollback');
    expect((await pending).created).toBe(true);
    await b.query('commit');
    expect(await madeWith(key)).toMatchObject([{ title: 'Seinni' }]);
  });
});

describe('order versions under concurrency (decision 107)', () => {
  type Snapshot = { entries: Array<{ entry_id: string; order_rank: number }>; order_versions: Record<string, number> };
  const orderVersion = async () =>
    (await ownerQuery<{ version: number }>(`select version from cms.type_orders where tenant_id = $1 and type = 'news'`, [TENANT.labak]))[0]?.version ?? 0;
  const moved: string[] = [];
  const publishedPair = async () => {
    const a = await entryWithDraft([{ title: 'a' }]);
    const b = await entryWithDraft([{ title: 'b' }]);
    await publishNow(a.id, a.version);
    await publishNow(b.id, b.version);
    moved.push(a.id, b.id);
    return [a.id, b.id] as const;
  };
  // A move of a published entry lists its tenant for a release (§5.1: the sweep reads the moves of
  // entries published now). These entries are withdrawn again, so the files that test the sweep on
  // labak, which run after this one on the same database, meet no move of theirs.
  afterAll(async () => {
    await ownerQuery('update cms.entries set published_rev_id = null, published_draft_version = null where id = any($1::uuid[])', [moved]);
  });
  /** A building release of labak, finished `failed` when the test is over (a made-up delivered one would break later builds). */
  const building = async () => {
    const leftovers = await ownerQuery<{ id: string }>(`select id from cms.releases where tenant_id = $1 and status = 'building'`, [TENANT.labak]);
    for (const { id } of leftovers) {
      await withTx('service', (w) => w.query(`select api.worker_finish_release($1, 'failed', null, '{"test":"cleanup"}', '{}', '[]')`, [id]));
    }
    const id = await withTx('service', (w) => one<string>(w, 'select r.id from api.worker_begin_release($1) r', [TENANT.labak]));
    expect(id).not.toBeNull();
    return id;
  };
  const snapshot = (releaseId: string) =>
    withTx('service', (w) => one<Snapshot>(w, 'select api.worker_release_snapshot_v2($1)', [releaseId]));
  const recorded = async (releaseId: string) =>
    (await ownerQuery<{ inputs: { order: Record<string, number> } }>('select inputs from cms.releases where id = $1', [releaseId]))[0]!.inputs.order['news'] ?? 0;
  const rank = (snap: Snapshot, id: string) => snap.entries.find((e) => e.entry_id === id)!.order_rank;

  it('a move still open when the snapshot is read is in neither its order nor its version; committed, it is above the recorded version', async () => {
    const [a, b] = await publishedPair();
    const releaseId = await building();
    try {
      const before = await orderVersion();
      // b was created after a, so it comes first (newest first, until moved).
      const mover = await pgAs('editor_labak');
      await mover.query(`select api.move_entry($1, $2, 'before')`, [a, b]); // tx open

      const read = await snapshot(releaseId);
      expect(rank(read, b)).toBeLessThan(rank(read, a));
      expect(read.order_versions['news'] ?? 0).toBe(before);
      expect(await recorded(releaseId)).toBe(before);

      await mover.query('commit');
      await closeClient(mover);
      // Committed after the snapshot: above what the release recorded.
      expect(await orderVersion()).toBe(before + 1);
      expect(await recorded(releaseId)).toBe(before);

      // A snapshot read now holds the move and its version together.
      const again = await snapshot(releaseId);
      expect(rank(again, a)).toBeLessThan(rank(again, b));
      expect(again.order_versions['news']).toBe(before + 1);
      expect(await recorded(releaseId)).toBe(before + 1);
    } finally {
      await withTx('service', (w) => w.query(`select api.worker_finish_release($1, 'failed', null, '{"test":"cleanup"}', '{}', '[]')`, [releaseId]));
    }
  });

  it('two moves of one type in two sessions: the second waits for the first, and the version rises by exactly two', async () => {
    const [a, b] = await publishedPair();
    const before = await orderVersion();

    const first = await pgAs('editor_labak');
    const second = await pgAs('editor_labak');
    await first.query(`select api.move_entry($1, $2, 'before')`, [a, b]); // tx open
    const pending = second.query(`select api.move_entry($1, $2, 'before')`, [b, a]);
    await expectBlocked(second);
    await first.query('commit');
    await pending;
    await second.query('commit');
    await closeClient(first);
    await closeClient(second);

    expect(await orderVersion()).toBe(before + 2);
  });

  // The version does not rest on api.move_entry's own lock: the trigger's upsert takes the row.
  it('two writes of order_key outside move_entry still raise the version one after the other, losing neither', async () => {
    const [a, b] = await publishedPair();
    const before = await orderVersion();

    const first = await pgAs('owner');
    const second = await pgAs('owner');
    await first.query('update cms.entries set order_key = -1 where id = $1', [a]); // tx open
    const pending = second.query('update cms.entries set order_key = -2 where id = $1', [b]);
    await expectBlocked(second); // on the type's order row
    await first.query('commit');
    await pending;
    await second.query('commit');
    await closeClient(first);
    await closeClient(second);

    expect(await orderVersion()).toBe(before + 2);
  });
});

// „Send again“ and the undo of a file's details (decision 107; 20261220170200_send_again.sql,
// 20261220170300_asset_undo.sql). Both are refused until a switch has a row, so labak's are on here only.
describe('send again and undo under concurrency (decision 107)', () => {
  beforeAll(() => ownerQuery(`insert into cms.feature_switches (feature, tenant_id) select f, $1 from unnest(array['send_again', 'asset_undo']) f`, [TENANT.labak]));
  afterAll(() => ownerQuery(`delete from cms.feature_switches where feature in ('send_again', 'asset_undo')`));
  // Published ten seconds ago, as far as a send again's date can tell (it is refused within five).
  const published = async () => {
    const e = await entryWithDraft([{ title: 'live' }]);
    await publishNow(e.id, e.version);
    await askedTenSecondsAgo(e.id);
    return e;
  };
  const askAgain = 'select api.request_redeliver($1, $2) as id';
  const claim = (id: string) => withTx('service', (w) => w.query('select api.worker_claim_request($1)', [id]));
  /** A send again, claimed: validating. */
  const sentAgain = async (e: { id: string; version: number }) => {
    const id = await withTx('editor_labak', (c) => one<string>(c, askAgain, [e.id, e.version]));
    await claim(id);
    return id;
  };
  const refused = async (promise: Promise<unknown>) => promise.then(() => 'accepted', (error: Error) => error.message);

  it('asked while another send again is being requested: it waits, sees it, and is refused', async () => {
    const e = await published();
    const first = await pgAs('editor_labak');
    const second = await pgAs('editor_labak');
    try {
      const id = (await first.query(askAgain, [e.id, e.version])).rows[0].id as string; // inserted, not committed
      const asked = refused(second.query(askAgain, [e.id, e.version]));
      await expectBlocked(second);
      await first.query('commit');
      expect(await asked).toBe('in_flight');
      expect(await ownerQuery(`select id from cms.publish_requests where entry_id = $1 and status = 'pending'`, [e.id])).toEqual([{ id }]);
    } finally {
      await Promise.all([closeClient(first), closeClient(second)]);
    }
  });

  // The other request's transaction, and so its requested_at, begins first, and the send again can't see
  // it: it is inserted but not committed, not inserted yet, or not inserted before the send again has
  // gone out. None waits for the other. The publish or the withdrawal is always the newer of the two.
  describe.each(['a publish', 'a withdrawal'] as const)('%s begun before a send again', (what) => {
    it.each([
      ['inserted before it, not committed', 'before'],
      ['inserted while its transaction is open', 'beside'],
      ['inserted once it has gone out', 'after'],
    ])('%s: it is never ended by it, and decides the entry', async (_when, order) => {
      const e = await published();
      // Published ten seconds ago (published()), or two hours ago.
      if (order === 'after') await ownerQuery(`update cms.publish_requests set requested_at = now() - interval '2 hours' where entry_id = $1`, [e.id]);
      const version = await withTx('editor_labak', (c) => one<number>(c, `select api.save_draft($1, $2, '{"title":"new"}', 1, 'new', null)`, [e.id, e.version]));
      const other = await pgAs('editor_labak'); // begun: its now() is set
      const sender = await pgAs('editor_labak');
      const started = await one<Date>(other, 'select now()');
      const ask = () => (what === 'a publish' ? one<string>(other, 'select api.request_publish($1, $2)', [e.id, version]) : one<string>(other, 'select api.request_unpublish($1)', [e.id]));
      const commitAgain = async (id: string) => {
        await claim(id);
        return withTx('service', (w) => one<string>(w, 'select api.worker_commit_redeliver($1)', [id]));
      };
      let again: string;
      let decides: string;
      try {
        if (order === 'before') decides = await ask();
        again = await one<string>(sender, askAgain, [e.id, e.version]);
        if (order === 'beside') decides = await ask();
        await sender.query('commit');
        if (order === 'after') {
          expect(await commitAgain(again)).toBe('committed');
          decides = await ask();
        }
        await other.query('commit');
      } finally {
        await Promise.all([closeClient(other), closeClient(sender)]);
      }
      expect(await ownerQuery('select requested_at from cms.publish_requests where id = $1', [decides!])).toEqual([{ requested_at: started }]);
      // By construction no tie: the send again is dated five seconds before the clock it read after the
      // other request began, so that request is the newer by about five seconds, never by a microsecond
      // (20261221110000_send_again_dating.sql).
      const [row] = await ownerQuery<{ gap: number }>(
        'select extract(epoch from d.requested_at - a.requested_at)::float8 as gap from cms.publish_requests d, cms.publish_requests a where d.id = $1 and a.id = $2',
        [decides!, again!],
      );
      expect(row?.gap).toBeGreaterThan(4);
      expect(row?.gap).toBeLessThan(5);
      if (order !== 'after') expect(await commitAgain(again)).toBe('superseded');
      await claim(decides!);
      expect(
        await withTx('service', (w) =>
          what === 'a publish' ? one(w, `select api.worker_commit_publish($1, $2, 1, 'new', now())`, [decides!, version]) : one(w, 'select api.worker_commit_unpublish($1)', [decides!]),
        ),
      ).toBe('committed');
      expect(await ownerQuery('select published_draft_version as v from cms.entries where id = $1', [e.id])).toEqual([{ v: what === 'a publish' ? version : null }]);
      // What §7.4's rules of an unconfirmed withdrawal, and the editor's status, go by.
      expect(await ownerQuery(`select id from cms.publish_requests where entry_id = $1 and status = 'committed' order by requested_at desc, id desc limit 1`, [e.id])).toEqual([{ id: decides! }]);
    });
  });

  // The entry's newest request decided a moment ago, and a publish begun since is not visible yet: a send
  // again dated just after that request could share the publish's microsecond. It is refused instead.
  it('asked within five seconds of the entry\'s newest request, with a publish begun since: refused, and the publish decides', async () => {
    const e = await entryWithDraft([{ title: 'live' }]);
    await publishNow(e.id, e.version);
    const version = await withTx('editor_labak', (c) => one<number>(c, `select api.save_draft($1, $2, '{"title":"new"}', 1, 'new', null)`, [e.id, e.version]));
    const other = await pgAs('editor_labak'); // begun, after the entry's newest request
    try {
      const decides = await one<string>(other, 'select api.request_publish($1, $2)', [e.id, version]); // inserted, not committed
      expect(await refused(withTx('editor_labak', (c) => one<string>(c, askAgain, [e.id, e.version])))).toBe('in_flight');
      await other.query('commit');
      await claim(decides);
      expect(await withTx('service', (w) => one(w, `select api.worker_commit_publish($1, $2, 1, 'new', now())`, [decides, version]))).toBe('committed');
    } finally {
      await closeClient(other);
    }
    expect(await ownerQuery(`select count(*)::int as n from cms.publish_requests where entry_id = $1 and action = 'redeliver'`, [e.id])).toEqual([{ n: 0 }]);
  });

  it('a withdrawal committing while a send again waits to commit: superseded, and the entry stays withdrawn', async () => {
    const e = await published();
    const again = await sentAgain(e);
    const away = await withTx('editor_labak', (c) => one<string>(c, 'select api.request_unpublish($1)', [e.id]));
    await claim(away);
    const wu = await pgAs('service');
    const wa = await pgAs('service');
    try {
      expect(await one(wu, 'select api.worker_commit_unpublish($1)', [away])).toBe('committed');
      const pending = wa.query('select api.worker_commit_redeliver($1) as status', [again]);
      await expectBlocked(wa);
      await wu.query('commit');
      expect((await pending).rows[0].status).toBe('superseded');
      await wa.query('commit');
    } finally {
      await Promise.all([closeClient(wu), closeClient(wa)]);
    }
    expect(await requestStatus(again)).toEqual({ status: 'superseded', error: { code: 'superseded', newer_request_id: away } });
    expect(await publishedRev(e.id)).toBeNull();
  });

  it('a publish committing while a send again waits to commit: superseded, and the new content is what is published', async () => {
    const e = await published();
    const again = await sentAgain(e);
    // Asked after it, so that it decides. Its content is new.
    const version = await withTx('editor_labak', (c) => one<number>(c, `select api.save_draft($1, $2, '{"title":"new"}', 1, 'new', null)`, [e.id, e.version]));
    const anew = await claimedRequest(e.id, 'publish', version);
    const wp = await pgAs('service');
    const wa = await pgAs('service');
    try {
      expect(await one(wp, `select api.worker_commit_publish($1, $2, 1, 'new', now())`, [anew, version])).toBe('committed');
      const pending = wa.query('select api.worker_commit_redeliver($1) as status', [again]);
      await expectBlocked(wa);
      await wp.query('commit');
      expect((await pending).rows[0].status).toBe('superseded');
      await wa.query('commit');
    } finally {
      await Promise.all([closeClient(wp), closeClient(wa)]);
    }
    expect(await ownerQuery('select published_draft_version as v from cms.entries where id = $1', [e.id])).toEqual([{ v: version }]);
  });

  it('a send again committing holds the entry: a withdrawal waits, then takes it away all the same', async () => {
    const e = await published();
    const again = await sentAgain(e);
    const wa = await pgAs('service');
    const wu = await pgAs('service');
    try {
      expect(await one(wa, 'select api.worker_commit_redeliver($1)', [again])).toBe('committed');
      const away = await withTx('editor_labak', (c) => one<string>(c, 'select api.request_unpublish($1)', [e.id]));
      await claim(away);
      const pending = wu.query('select api.worker_commit_unpublish($1) as status', [away]);
      await expectBlocked(wu);
      await wa.query('commit');
      expect((await pending).rows[0].status).toBe('committed');
      await wu.query('commit');
    } finally {
      await Promise.all([closeClient(wa), closeClient(wu)]);
    }
    expect((await requestStatus(again))?.status).toBe('committed');
    expect(await publishedRev(e.id)).toBeNull();
  });

  it('an undo asked while another editor saves the file: it waits for the save, and is a conflict', async () => {
    const id = randomUUID();
    await withTx('editor_labak', (c) =>
      c.query(`select api.register_asset($1, $2, $3, 'm.jpg', 'image/jpeg', 1, 1, 1, $4)`, [id, TENANT.labak, `${TENANT.labak}/${id}/m.jpg`, 'a'.repeat(64)]),
    );
    const save = (c: pg.Client, caption: string) => one<number>(c, 'select api.save_asset_details($1, 0.5, 0.5, null, $2, null)', [id, caption]);
    const version = await withTx('editor_labak', (c) => save(c, 'Mitt'));
    const other = await pgAs('editor_labak');
    const mine = await pgAs('editor_labak');
    try {
      await other.query(`select api.update_asset_text($1, null, 'Annars', null)`, [id]);
      const undone = refused(mine.query('select api.restore_asset_details($1, $2, 0.5, 0.5, null, null, null)', [id, version]));
      await expectBlocked(mine);
      await other.query('commit');
      expect(await undone).toBe('version_conflict');
    } finally {
      await Promise.all([closeClient(other), closeClient(mine)]);
    }
    expect(await ownerQuery('select caption, details_version as v from cms.assets where id = $1', [id])).toEqual([{ caption: 'Annars', v: version + 1 }]);
  });
});
