// Newest request wins (Einar, 2026-12-21; migration 20261221101000_newest_request; spec §6.2, §7.4).
// Two requests of one entry, in every order of asking and of committing: whichever commits first, the
// entry ends as the newer of the two asks (by requested_at, then id, the order every reader of the
// requests uses), and the entry's latest committed request, which the editor's status, the withdrawal's
// re-checks, the before-site checks and the purge read, agrees with what the entry is.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERSONAS, TENANT } from './fixtures.ts';
import { closeAll, ownerQuery, withTx } from './sql.ts';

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

  // Asked in one transaction (one requested_at), which no api.request_* call does: a withdrawal takes
  // the higher id for the newer, as every reader orders them. (A publish counts neither of two such
  // requests as newer than the other, 20261212090000_publish_entry_lock.sql, and is not tested here.)
  it.each([
    ['publish', { publish: 'committed', unpublish: 'superseded' }],
    ['unpublish', { unpublish: 'committed', publish: 'committed' }],
  ] as const)('asked at one time, the unpublish with the lower id and the publish with the higher; the %s commits first', async (first, outcome) => {
    const entryId = await publishedEntry();
    const [unpublish, publish] = [randomUUID(), randomUUID()].sort() as [string, string];
    await ownerQuery(
      `insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, status, claimed_at, attempts)
       values ($1, $3, $4, 'unpublish', null, $5, 'validating', now(), 1), ($2, $3, $4, 'publish', 3, $5, 'validating', now(), 1)`,
      [unpublish, publish, TENANT.labak, entryId, PERSONAS.editor_labak.id],
    );
    const results =
      first === 'publish'
        ? { publish: await commit('publish', publish), unpublish: await commit('unpublish', unpublish) }
        : { unpublish: await commit('unpublish', unpublish), publish: await commit('publish', publish) };
    expect(results).toEqual(outcome);

    const s = await state(entryId);
    expect([s.published, s.latest]).toEqual([true, 'publish']);
    expectAgreement(s);
  });
});

