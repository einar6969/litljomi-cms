// Newest request wins (Einar, 2026-12-21; migration 20261221101000_newest_request; spec §6.2, §7.4).
// Two requests of one entry, in every order of asking and of committing: whichever commits first, the
// entry ends as the newer of the two asks (by requested_at, then id, the order every reader of the
// requests uses), and the entry's latest committed request, which the editor's status, the withdrawal's
// re-checks, the before-site checks and the purge read, agrees with what the entry is.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERSONAS, TENANT } from './fixtures.ts';
import { askedTenSecondsAgo, closeAll, closeClient, expectBlocked, ownerQuery, pgAs, withTx } from './sql.ts';

type Action = 'publish' | 'unpublish' | 'redeliver';

const one = async <T>(c: pg.Client, text: string, params: unknown[] = []): Promise<T> => {
  const { rows } = await c.query(text, params);
  return Object.values(rows[0] as Record<string, unknown>)[0] as T;
};

/** A labak news entry published at draft version 2 (one committed publish), and saved once more: version 3. */
const publishedEntry = async () => {
  const id = await withTx('editor_labak', (e) => one<string>(e, `select api.create_entry($1, 'news')`, [TENANT.labak]));
  await withTx('editor_labak', (e) => e.query(`select api.save_draft($1, 1, '{"title":"one"}', 1, 'T', null)`, [id]));
  const first = await withTx('editor_labak', (e) => one<string>(e, 'select api.request_publish($1, 2)', [id]));
  await claim(first);
  expect(await commit('publish', first, 2)).toBe('committed');
  await withTx('editor_labak', (e) => e.query(`select api.save_draft($1, 2, '{"title":"two"}', 1, 'T', null)`, [id]));
  await askedTenSecondsAgo(id); // a send again is refused within five seconds of the publish
  return id;
};

const claim = (id: string) => withTx('service', (w) => w.query('select api.worker_claim_request($1)', [id]));

const ask = (action: Action, entryId: string) =>
  withTx('editor_labak', (e) =>
    action === 'publish'
      ? one<string>(e, 'select api.request_publish($1, 3)', [entryId])
      : action === 'unpublish'
        ? one<string>(e, 'select api.request_unpublish($1)', [entryId])
        : one<string>(e, 'select api.request_redeliver($1, 2)', [entryId]),
  );

const commit = (action: Action, id: string, version = 3) =>
  withTx('service', (w) =>
    action === 'publish'
      ? one<string>(w, `select api.worker_commit_publish($1, $2, 1, 'T', null)`, [id, version])
      : action === 'unpublish'
        ? one<string>(w, 'select api.worker_commit_unpublish($1)', [id])
        : one<string>(w, 'select api.worker_commit_redeliver($1)', [id]),
  );

/** Whether the entry is published, its latest committed request, and what the editor's status shows. */
const state = async (entryId: string) => {
  const [entry] = await ownerQuery<{ published: boolean }>('select published_rev_id is not null as published from cms.entries where id = $1', [
    entryId,
  ]);
  const [latest] = await ownerQuery<{ action: Action }>(
    `select action from cms.publish_requests where entry_id = $1 and status = 'committed' order by requested_at desc, id desc limit 1`,
    [entryId],
  );
  const shown = await withTx('editor_labak', async (e) => (await e.query('select action, status from api.publication_status where entry_id = $1', [entryId])).rows[0]);
  return { published: entry!.published, latest: latest!.action, shown };
};

/** The entry agrees with its latest committed request, and the editor is shown that request. */
const expectAgreement = (s: Awaited<ReturnType<typeof state>>) => {
  expect(s.published).toBe(s.latest !== 'unpublish');
  expect(s.shown).toEqual({ action: s.latest, status: 'committed' });
};

afterAll(closeAll);

describe('newest request wins, whichever commits first (migration 20261221101000)', () => {
  beforeAll(() => ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('send_again', $1)`, [TENANT.labak]));
  afterAll(() => ownerQuery(`delete from cms.feature_switches where feature = 'send_again' and tenant_id = $1`, [TENANT.labak]));

  // [older, newer, which commits first, the newer one's outcome, the older one's outcome]. A send again
  // can only be the older: it is refused while another request of the entry is undecided.
  it.each([
    ['unpublish', 'publish', 'newer', { newer: 'committed', older: 'superseded' }],
    ['unpublish', 'publish', 'older', { newer: 'committed', older: 'committed' }],
    ['publish', 'unpublish', 'newer', { newer: 'committed', older: 'superseded' }],
    ['publish', 'unpublish', 'older', { newer: 'committed', older: 'superseded' }],
    ['redeliver', 'publish', 'newer', { newer: 'committed', older: 'superseded' }],
    ['redeliver', 'publish', 'older', { newer: 'committed', older: 'superseded' }],
    ['redeliver', 'unpublish', 'newer', { newer: 'committed', older: 'superseded' }],
    ['redeliver', 'unpublish', 'older', { newer: 'committed', older: 'superseded' }],
  ] as const)('%s asked, then %s; the %s commits first', async (olderAction, newerAction, first, outcome) => {
    const entryId = await publishedEntry();
    const older = await ask(olderAction, entryId);
    await new Promise((r) => setTimeout(r, 50));
    const newer = await ask(newerAction, entryId);
    await claim(older);
    await claim(newer);
    const results =
      first === 'newer'
        ? { newer: await commit(newerAction, newer), older: await commit(olderAction, older) }
        : { older: await commit(olderAction, older), newer: await commit(newerAction, newer) };
    expect(results).toEqual(outcome);

    const s = await state(entryId);
    expect(s.published).toBe(newerAction !== 'unpublish');
    expect(s.latest).toBe(newerAction);
    expectAgreement(s);
    if (results.older === 'superseded' && olderAction === 'unpublish') {
      const [row] = await ownerQuery<{ error: unknown }>('select error from cms.publish_requests where id = $1', [older]);
      expect(row?.error).toEqual({ code: 'superseded', newer_request_id: newer });
    }
  });

  // Two requests at one requested_at, which no api.request_* call makes (a member's own multi-row insert
  // can; a send again is dated by its trigger, and the dates are set equal here): the higher id is the
  // newer, as every reader orders them (migration 20261221105000_newest_request_ties).
  // [lower id, higher id, which commits first, outcomes, the latest committed request after both].
  it.each([
    ['unpublish', 'publish', 'publish', { low: 'superseded', high: 'committed' }, 'publish'],
    ['unpublish', 'publish', 'unpublish', { low: 'committed', high: 'committed' }, 'publish'],
    ['publish', 'unpublish', 'unpublish', { low: 'superseded', high: 'committed' }, 'unpublish'],
    ['publish', 'unpublish', 'publish', { low: 'superseded', high: 'committed' }, 'unpublish'],
    ['redeliver', 'publish', 'publish', { low: 'superseded', high: 'committed' }, 'publish'],
    ['redeliver', 'publish', 'redeliver', { low: 'superseded', high: 'committed' }, 'publish'],
    ['publish', 'redeliver', 'redeliver', { low: 'superseded', high: 'committed' }, 'redeliver'],
    ['publish', 'redeliver', 'publish', { low: 'superseded', high: 'committed' }, 'redeliver'],
    ['redeliver', 'unpublish', 'unpublish', { low: 'superseded', high: 'committed' }, 'unpublish'],
    ['redeliver', 'unpublish', 'redeliver', { low: 'superseded', high: 'committed' }, 'unpublish'],
    // A withdrawal on its way ends a send again whatever their times (20261220170200_send_again.sql).
    ['unpublish', 'redeliver', 'redeliver', { low: 'committed', high: 'superseded' }, 'unpublish'],
    ['unpublish', 'redeliver', 'unpublish', { low: 'committed', high: 'superseded' }, 'unpublish'],
  ] as const)('asked at one time, %s with the lower id and %s with the higher; the %s commits first', async (lowAction, highAction, first, outcome, latest) => {
    const entryId = await publishedEntry();
    const [low, high] = [randomUUID(), randomUUID()].sort() as [string, string];
    // The send again first: its trigger refuses it beside an undecided request, and dates it.
    const rows = [
      { id: low, action: lowAction },
      { id: high, action: highAction },
    ].sort((a, b) => Number(b.action === 'redeliver') - Number(a.action === 'redeliver'));
    for (const r of rows) {
      await ownerQuery(
        `insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, status, claimed_at, attempts)
         values ($1, $2, $3, $4, $5, $6, 'validating', now(), 1)`,
        [r.id, TENANT.labak, entryId, r.action, r.action === 'publish' ? 3 : r.action === 'redeliver' ? 2 : null, PERSONAS.editor_labak.id],
      );
    }
    await ownerQuery('update cms.publish_requests set requested_at = now() where id = any($1::uuid[])', [[low, high]]);
    const byAction = { [lowAction]: low, [highAction]: high } as Record<Action, string>;
    const second = first === lowAction ? highAction : lowAction;
    const results = { [first]: await commit(first, byAction[first]), [second]: await commit(second, byAction[second]) };
    expect({ low: results[lowAction], high: results[highAction] }).toEqual(outcome);

    const s = await state(entryId);
    expect(s.latest).toBe(latest);
    expectAgreement(s);
  });
});

// A publish that reaches its commit while its entry is in the trash (migration 20261221102000_publish_trashed;
// spec §4.3 "The trash", §7.1 "Withdrawal always wins"): a stale panel asked for it after the trash, or its
// request was not yet visible when the trash looked for one. It ends superseded and publishes nothing, so
// the trash's withdrawal stays the entry's latest committed request, and is proven as any withdrawal.
describe('a publish of an entry in the trash (migration 20261221102000)', () => {
  const trash = (id: string) => withTx('editor_labak', (e) => one<{ result: string; withdrawing: boolean }>(e, 'select api.trash_entry($1)', [id]));
  const requestsOf = async (id: string) =>
    ownerQuery<{ action: Action; status: string; error: unknown }>(
      'select action, status, error from cms.publish_requests where entry_id = $1 order by requested_at, id',
      [id],
    );
  const entryRow = async (id: string) =>
    (await ownerQuery<{ published: boolean; trashed: boolean }>(
      'select published_rev_id is not null as published, archived_at is not null as trashed from cms.entries where id = $1',
      [id],
    ))[0];

  it('never published, trashed, then a publish asked from a stale panel: superseded, nothing published', async () => {
    const id = await withTx('editor_labak', (e) => one<string>(e, `select api.create_entry($1, 'news')`, [TENANT.labak]));
    await withTx('editor_labak', (e) => e.query(`select api.save_draft($1, 1, '{"title":"t"}', 1, 'T', null)`, [id]));
    expect(await trash(id)).toEqual({ result: 'trashed', withdrawing: false });
    const p = await withTx('editor_labak', (e) => one<string>(e, 'select api.request_publish($1, 2)', [id]));
    await claim(p);
    expect(await commit('publish', p, 2)).toBe('superseded');
    expect(await requestsOf(id)).toEqual([{ action: 'publish', status: 'superseded', error: { code: 'trashed' } }]);
    expect(await entryRow(id)).toEqual({ published: false, trashed: true });
  });

  it.each(['the withdrawal', 'the publish'] as const)(
    'published, trashed (a withdrawal asked), then a publish asked from a stale panel; %s commits first: the entry is withdrawn',
    async (first) => {
      const id = await publishedEntry();
      expect(await trash(id)).toEqual({ result: 'trashed', withdrawing: true });
      const [u] = await ownerQuery<{ id: string }>(`select id from cms.publish_requests where entry_id = $1 and action = 'unpublish'`, [id]);
      const p = await ask('publish', id);
      await claim(u!.id);
      await claim(p);
      const results =
        first === 'the withdrawal'
          ? { unpublish: await commit('unpublish', u!.id), publish: await commit('publish', p) }
          : { publish: await commit('publish', p), unpublish: await commit('unpublish', u!.id) };
      expect(results).toEqual({ unpublish: 'committed', publish: 'superseded' });
      expect(await entryRow(id)).toEqual({ published: false, trashed: true });
      const [latest] = await ownerQuery<{ action: Action }>(
        `select action from cms.publish_requests where entry_id = $1 and status = 'committed' order by requested_at desc, id desc limit 1`,
        [id],
      );
      expect(latest?.action).toBe('unpublish');
    },
  );

  it('a publish committing while the trash waits for the entry: it commits, and the trash withdraws it', async () => {
    const id = await withTx('editor_labak', (e) => one<string>(e, `select api.create_entry($1, 'news')`, [TENANT.labak]));
    await withTx('editor_labak', (e) => e.query(`select api.save_draft($1, 1, '{"title":"t"}', 1, 'T', null)`, [id]));
    const p = await withTx('editor_labak', (e) => one<string>(e, 'select api.request_publish($1, 2)', [id]));
    await claim(p);
    const worker = await pgAs('service');
    const editor = await pgAs('editor_labak');
    try {
      expect(await one(worker, `select api.worker_commit_publish($1, 2, 1, 'T', null)`, [p])).toBe('committed');
      const trashing = editor.query('select api.trash_entry($1) as r', [id]);
      await expectBlocked(editor);
      await worker.query('commit');
      expect((await trashing).rows[0].r).toEqual({ result: 'trashed', withdrawing: true });
      await editor.query('commit');
    } finally {
      await Promise.all([closeClient(worker), closeClient(editor)]);
    }
    const [u] = await ownerQuery<{ id: string }>(`select id from cms.publish_requests where entry_id = $1 and action = 'unpublish'`, [id]);
    await claim(u!.id);
    expect(await commit('unpublish', u!.id)).toBe('committed');
    expect(await entryRow(id)).toEqual({ published: false, trashed: true });
  });
});
