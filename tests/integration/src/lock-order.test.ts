// The lock order of an entry's writers (migration 20261221100000_lock_order; spec §4.3 "The trash",
// §6.2 "How it locks"). Each case forces one interleaving with real sessions: a holder takes the lock
// the parties meet on, the parties queue behind it in a chosen order (expectBlocked proves each is
// waiting), and the holder lets go. Every party must then finish, with its own answer and never with
// a deadlock (40P01). A party's transaction commits as soon as its statement answers, so whatever
// waits for it goes on.
import type pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { PERSONAS, TENANT } from './fixtures.ts';
import { closeAll, expectBlocked, ownerQuery, pgAs, withTx } from './sql.ts';

const one = async <T>(c: pg.Client, text: string, params: unknown[] = []): Promise<T> => {
  const { rows } = await c.query(text, params);
  return Object.values(rows[0] as Record<string, unknown>)[0] as T;
};

/** A labak news entry with one saved draft (`data`), as editor_labak. Returns its id and draft version. */
const entry = (data: object = { title: 'T' }) =>
  withTx('editor_labak', async (e) => {
    const id = await one<string>(e, `select api.create_entry($1, 'news')`, [TENANT.labak]);
    const version = await one<number>(e, `select api.save_draft($1, 1, $2, 1, 'T', null)`, [id, data]);
    return { id, version };
  });

const ref = (id: string) => ({ _ref: id, _kind: 'entry' });
const save = (id: string, version: number, data: object) =>
  withTx('editor_labak', (e) => one<number>(e, `select api.save_draft($1, $2, $3, 1, 'T', null)`, [id, version, data]));
const trash = (id: string) => withTx('editor_labak', (e) => e.query('select api.trash_entry($1)', [id]));

/** Starts a statement on a party's open transaction; commits once it answers, rolls back if it fails. */
const start = (c: pg.Client, text: string, params: unknown[] = []): Promise<unknown> =>
  c.query(text, params).then(
    async (r) => {
      await c.query('commit');
      return Object.values(r.rows[0] as Record<string, unknown>)[0];
    },
    async (error: unknown) => {
      await c.query('rollback').catch(() => {});
      throw error;
    },
  );

/** The answers of the parties, each as a value or the error's SQLSTATE and message. */
const answers = async (parties: Promise<unknown>[]) =>
  (await Promise.allSettled(parties)).map((r) =>
    r.status === 'fulfilled' ? { ok: r.value } : { error: `${(r.reason as { code?: string }).code}: ${(r.reason as Error).message}` },
  );

const typeLockKey = `pg_catalog.hashtextextended($1::text || '/news', 0)`;

afterAll(closeAll);

describe('lock order of an entry: move, restore, trash, slug, purge and save (migration 20261221100000)', () => {
  it('a move of an entry in the trash queued for the type, then its restore: the move is refused, the restore goes through', async () => {
    const e = await entry();
    const f = await entry();
    await trash(e.id);

    const holder = await pgAs('owner');
    await holder.query(`select pg_catalog.pg_advisory_xact_lock(${typeLockKey})`, [TENANT.labak]);
    const mover = await pgAs('editor_labak');
    const move = start(mover, `select api.move_entry($1, $2, 'before')`, [e.id, f.id]);
    await expectBlocked(mover);
    const restorer = await pgAs('editor_labak');
    const restore = start(restorer, 'select api.restore_entry($1)', [e.id]);
    await expectBlocked(restorer);
    await holder.query('commit');

    expect(await answers([move, restore])).toEqual([{ error: 'P0001: forbidden' }, { ok: '' }]);
    const [row] = await ownerQuery<{ archived_at: string | null }>('select archived_at from cms.entries where id = $1', [e.id]);
    expect(row?.archived_at).toBeNull();
  });

  it('a purge of I queued for I, then an autosave of R in the trash whose draft refers to I: both go through, and the reference goes with I', async () => {
    const i = await entry();
    const r = await entry();
    const version = await save(r.id, r.version, { title: 'R', link: ref(i.id) });
    await trash(i.id);
    await trash(r.id);

    const holder = await pgAs('owner');
    await holder.query('select 1 from cms.entries where id = $1 for update', [i.id]);
    const purger = await pgAs('service');
    const purge = start(purger, 'select api.purge_entry($1, $2)', [i.id, PERSONAS.editor_labak.id]);
    await expectBlocked(purger);
    const saver = await pgAs('editor_labak');
    const autosave = start(saver, `select api.save_draft($1, $2, $3, 1, 'T', null)`, [r.id, version, { title: 'R2', link: ref(i.id) }]);
    await expectBlocked(saver);
    await holder.query('commit');

    expect(await answers([purge, autosave])).toEqual([{ ok: { result: 'deleted' } }, { ok: version + 1 }]);
    const [left] = await ownerQuery<{ n: number }>('select count(*)::int as n from cms.draft_refs where entry_id = $1', [r.id]);
    expect(left?.n).toBe(0);
  });

  // A save writes the draft and then its text (cms.draft_text, 20261230102000_draft_text); a purge reaches
  // the text only through the draft. So the two meet on the draft, in either order.
  it.each(['the save', 'the purge'] as const)('a save of an entry in the trash and its own purge, %s first on the draft: neither deadlocks, and no text is left behind', async (first) => {
    const e = await entry();
    await trash(e.id);

    const holder = await pgAs('owner');
    await holder.query('select 1 from cms.drafts where entry_id = $1 for update', [e.id]);
    const saver = await pgAs('editor_labak');
    const purger = await pgAs('service');
    let autosave!: Promise<unknown>;
    let purge!: Promise<unknown>;
    const begin = {
      'the save': async () => {
        autosave = start(saver, `select api.save_draft($1, $2, $3, 1, 'T', null)`, [e.id, e.version, { title: 'nýr texti' }]);
        await expectBlocked(saver);
      },
      'the purge': async () => {
        purge = start(purger, 'select api.purge_entry($1, $2)', [e.id, PERSONAS.editor_labak.id]);
        await expectBlocked(purger);
      },
    };
    await begin[first]();
    await begin[first === 'the save' ? 'the purge' : 'the save']();
    await holder.query('commit');

    expect(await answers([purge, autosave])).toEqual([{ ok: { result: 'deleted' } }, first === 'the save' ? { ok: e.version + 1 } : { error: 'P0001: not_found' }]);
    expect(await ownerQuery('select 1 from cms.draft_text where entry_id = $1', [e.id])).toEqual([]);
  });

  it('two purges of entries in the trash that refer to each other, both queued behind a holder: both are deleted', async () => {
    const a = await entry();
    const b = await entry();
    await save(a.id, a.version, { title: 'A', link: ref(b.id) });
    await save(b.id, b.version, { title: 'B', link: ref(a.id) });
    await trash(a.id);
    await trash(b.id);

    // KEY SHARE holds back each item's FOR UPDATE, and neither purge's FOR SHARE of the other.
    const holder = await pgAs('owner');
    await holder.query('select 1 from cms.entries where id = any($1::uuid[]) order by id for key share', [[a.id, b.id]]);
    const first = await pgAs('service');
    const purgeA = start(first, 'select api.purge_entry($1, null)', [a.id]);
    await expectBlocked(first);
    const second = await pgAs('service');
    const purgeB = start(second, 'select api.purge_entry($1, null)', [b.id]);
    await expectBlocked(second);
    await holder.query('commit');

    expect(await answers([purgeA, purgeB])).toEqual([{ ok: { result: 'deleted' } }, { ok: { result: 'deleted' } }]);
    const left = await ownerQuery('select id from cms.entries where id = any($1::uuid[])', [[a.id, b.id]]);
    expect(left).toEqual([]);
  });

  it('a slug change in progress, a publish commit and a second slug change queued, then an autosave with a reference: none deadlocks', async () => {
    const e = await entry();
    const target = await entry();
    const requestId = await withTx('editor_labak', (c) => one<string>(c, 'select api.request_publish($1, $2)', [e.id, e.version]));
    await withTx('service', (w) => w.query('select api.worker_claim_request($1)', [requestId]));

    const first = await pgAs('editor_labak');
    await first.query('select api.set_slug($1, $2)', [e.id, `a-${e.id.slice(0, 8)}`]);
    const worker = await pgAs('service');
    const commit = start(worker, `select api.worker_commit_publish($1, $2, 1, 'T', null)`, [requestId, e.version]);
    await expectBlocked(worker);
    const second = await pgAs('editor_labak');
    const slug = start(second, 'select api.set_slug($1, $2)', [e.id, `b-${e.id.slice(0, 8)}`]);
    await expectBlocked(second);
    const saver = await pgAs('editor_labak');
    const autosave = start(saver, `select api.save_draft($1, $2, $3, 1, 'T', null)`, [e.id, e.version, { title: 'E', link: ref(target.id) }]);
    // The save meets the first slug change's lock or none at all; either way it is queued last.
    await Promise.race([autosave.catch(() => {}), expectBlocked(saver).catch(() => {})]);
    await first.query('commit');

    // The save wrote a newer version before the commit read the draft, so the publish ends superseded.
    expect(await answers([commit, slug, autosave])).toEqual([{ ok: 'superseded' }, { ok: '' }, { ok: e.version + 1 }]);
  });

  // Migration 20261230111000: the copy of a replaced draft is one more insert under the entry's key.
  it('a publish commit holding the entry, then a save over the draft it publishes: the save waits, and copies nothing that was published', async () => {
    const e = await entry();
    const requestId = await withTx('editor_labak', (c) => one<string>(c, 'select api.request_publish($1, $2)', [e.id, e.version]));
    await withTx('service', (w) => w.query('select api.worker_claim_request($1)', [requestId]));

    const worker = await pgAs('service');
    expect(await one(worker, `select api.worker_commit_publish($1, $2, 1, 'T', null)`, [requestId, e.version])).toBe('committed');
    const saver = await pgAs('editor_labak');
    const over = start(saver, `select api.save_draft_over($1, $2, $3, 1, 'T', null, null)`, [e.id, e.version, { title: 'Yfir' }]);
    await expectBlocked(saver);
    await worker.query('commit');

    expect(await answers([over])).toEqual([{ ok: e.version + 1 }]);
    expect(await ownerQuery('select 1 from cms.replaced_drafts where entry_id = $1', [e.id])).toEqual([]);
  });

  it('a restore that copies a draft and a publish commit of that draft queued behind it: neither deadlocks, the draft is kept and the publish superseded', async () => {
    const e = await entry({ title: 'Eitt' });
    const first = await withTx('editor_labak', (c) => one<string>(c, 'select api.request_publish($1, $2)', [e.id, e.version]));
    await withTx('service', (w) => w.query('select api.worker_claim_request($1)', [first]));
    await withTx('service', (w) => w.query(`select api.worker_commit_publish($1, $2, 1, 'Eitt', null)`, [first, e.version]));
    const version = await save(e.id, e.version, { title: 'Óbirt' });
    const second = await withTx('editor_labak', (c) => one<string>(c, 'select api.request_publish($1, $2)', [e.id, version]));
    await withTx('service', (w) => w.query('select api.worker_claim_request($1)', [second]));
    const [revision] = await ownerQuery<{ id: string }>('select id from cms.revisions where entry_id = $1', [e.id]);

    const restorer = await pgAs('editor_labak');
    expect(await one(restorer, `select api.restore_draft($1, $2, $3, $4, 1, 'Eitt', null, null)`, [e.id, revision!.id, version, { title: 'Eitt' }])).toBe(version + 1);
    const worker = await pgAs('service');
    const commit = start(worker, `select api.worker_commit_publish($1, $2, 1, 'T', null)`, [second, version]);
    await expectBlocked(worker);
    await restorer.query('commit');

    expect(await answers([commit])).toEqual([{ ok: 'superseded' }]);
    expect(await ownerQuery('select draft_version, reason, data from cms.replaced_drafts where entry_id = $1', [e.id])).toEqual([{ draft_version: version, reason: 'restore', data: { title: 'Óbirt' } }]);
  });
});

// Migration 20270101100000: an editor's visit, what they have seen and who has an entry open hang on one another.
describe('an open entry and the end of its editor\'s membership (20270101100000_people)', () => {
  it('a revocation that waits for the visit, then the next sign from the open entry: both go through, and nothing of the editor stays', async () => {
    const { id: user, email } = PERSONAS.outsider;
    const tidy = async () => {
      await ownerQuery('delete from cms.memberships where tenant_id = $1 and user_id = $2', [TENANT.labak, user]);
      await ownerQuery('delete from cms.revoked_editors where tenant_id = $1 and user_id = $2', [TENANT.labak, user]);
    };
    await tidy();
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [TENANT.labak, user]);
    try {
      const e = await entry();
      await withTx('outsider', (c) => c.query('select api.note_visit($1)', [TENANT.labak]));

      const editor = await pgAs('outsider');
      await editor.query('select api.note_visit($1)', [TENANT.labak]); // holds the visit's row
      const admin = await pgAs('service');
      const revoke = start(admin, 'select api.admin_revoke_editor($1, $2, $3)', [TENANT.labak, user, email]);
      await expectBlocked(admin);
      const sign = start(editor, 'select api.open_entry($1, 1)', [e.id]);

      expect(await answers([sign, revoke])).toEqual([{ ok: [] }, { ok: true }]);
      for (const table of ['memberships', 'editor_visits', 'editor_seen', 'entry_presence', 'presence_windows'])
        expect(await ownerQuery(`select 1 from cms.${table} where user_id = $1 and tenant_id = $2`, [user, TENANT.labak]), table).toEqual([]);
    } finally {
      await tidy();
    }
  });

  it('the sweep gives way to whoever holds an old sign, without an error, and deletes it the next time', async () => {
    const user = PERSONAS.editor_labak.id;
    const e = await entry();
    await withTx('editor_labak', (c) => c.query('select api.open_entry($1, 1)', [e.id]));
    await ownerQuery(`update cms.entry_presence set seen_at = now() - interval '6 minutes' where user_id = $1 and entry_id = $2`, [user, e.id]);
    const left = () => ownerQuery('select 1 from cms.entry_presence where user_id = $1 and entry_id = $2', [user, e.id]);

    const holder = await pgAs('editor_labak');
    await holder.query('delete from cms.entry_presence where entry_id = $1', [e.id]);
    expect(await withTx('service', (c) => one<number>(c, 'select api.worker_delete_stale_presence()'))).toBe(0);
    await holder.query('rollback');
    expect(await left()).toHaveLength(1);
    expect(await withTx('service', (c) => one<number>(c, 'select api.worker_delete_stale_presence()'))).toBeGreaterThanOrEqual(1);
    expect(await left()).toEqual([]);
  });
});
