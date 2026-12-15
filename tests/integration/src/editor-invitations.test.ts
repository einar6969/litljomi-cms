// The races of self-service editor invitations (architecture §4.6; decision 94), with real Postgres
// sessions (sql.ts): two requests for the last email of the day, an acceptance beside a cancellation
// or a revocation, and two acceptances at once. The rules themselves are in
// supabase/tests/database/126_editor_invitations.test.sql.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PERSONAS } from './fixtures.ts';
import { closeAll, expectBlocked, ownerQuery, pgAs, withTx } from './sql.ts';

const tenant = randomUUID();
const slug = `invitations-${tenant.slice(0, 8)}`;
const inviter = PERSONAS.editor_demo;
const invitee = PERSONAS.outsider;

const call = async (c: pg.Client, text: string, params: unknown[]) => Object.values((await c.query(text, params)).rows[0] as object)[0] as unknown;
const create = (c: pg.Client, email: string) =>
  call(c, 'select api.invitation_create($1, $2, $3)', [tenant, email, inviter.id]) as Promise<{ result: string; id: string }>;
const accept = (c: pg.Client, id: string) =>
  call(c, 'select api.invitation_accept($1, $2, $3)', [id, invitee.id, invitee.email]) as Promise<{ result: string }>;
const cancel = (c: pg.Client, id: string) => call(c, 'select api.invitation_cancel($1, $2, $3)', [tenant, id, inviter.id]);
const isMember = async () => (await ownerQuery('select 1 from cms.memberships where tenant_id = $1 and user_id = $2', [tenant, invitee.id])).length === 1;
const invited = async () => (await withTx('service', (c) => create(c, invitee.email))).id;

// The first call runs and holds its locks; the second is seen waiting on them; then the first commits.
async function race<A, B>(first: (c: pg.Client) => Promise<A>, second: (c: pg.Client) => Promise<B>): Promise<[A, B]> {
  const one = await pgAs('service');
  const two = await pgAs('service');
  const a = await first(one);
  const pending = second(two);
  await expectBlocked(two);
  await one.query('commit');
  const b = await pending;
  await two.query('commit');
  return [a, b];
}

const clear = async () => {
  await ownerQuery('delete from cms.memberships where tenant_id = $1', [tenant]);
  await ownerQuery('delete from cms.revoked_editors where tenant_id = $1', [tenant]);
  await ownerQuery('delete from cms.invitations where tenant_id = $1', [tenant]);
  await ownerQuery(`delete from cms.audit_log where tenant_id = $1 and action like 'invitation.%'`, [tenant]);
};

beforeAll(async () => {
  await ownerQuery('insert into cms.tenants (id, slug, name) values ($1, $2, $2)', [tenant, slug]);
});
beforeEach(async () => {
  await clear();
  await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [tenant, inviter.id]);
});
afterAll(async () => {
  await clear();
  await ownerQuery('delete from cms.tenants where id = $1', [tenant]);
  await closeAll();
});

describe('editor invitations under concurrency', () => {
  it('two requests at once never pass the limit of ten emails', async () => {
    for (let n = 1; n <= 9; n++) await withTx('service', (c) => create(c, `limit-${n}@test.local`));
    const [tenth, eleventh] = await race((c) => create(c, 'limit-10@test.local'), (c) => create(c, 'limit-11@test.local'));
    expect([tenth.result, eleventh.result]).toEqual(['created', 'rate_limited']);
  });

  it('an acceptance first: the cancellation beside it says accepted, and the membership stays', async () => {
    const id = await invited();
    const [accepted, cancelled] = await race((c) => accept(c, id), (c) => cancel(c, id));
    expect([accepted.result, cancelled]).toEqual(['accepted', 'accepted']);
    expect(await isMember()).toBe(true);
  });

  it('a cancellation first: the acceptance beside it finds nothing, and gives no membership', async () => {
    const id = await invited();
    const [cancelled, accepted] = await race((c) => cancel(c, id), (c) => accept(c, id));
    expect([cancelled, accepted.result]).toEqual(['cancelled', 'not_found']);
    expect(await isMember()).toBe(false);
  });

  it('two acceptances at once give one membership, and one of them alone says accepted', async () => {
    const id = await invited();
    const [first, second] = await race((c) => accept(c, id), (c) => accept(c, id));
    expect([first.result, second.result]).toEqual(['accepted', 'not_found']);
  });

  it('a revocation of the invited person first: the acceptance beside it is refused', async () => {
    const id = await invited();
    const [, accepted] = await race((c) => call(c, 'select api.admin_revoke_editor($1, $2, $3)', [tenant, invitee.id, invitee.email]), (c) => accept(c, id));
    expect(accepted.result).toBe('not_found');
    expect(await isMember()).toBe(false);
  });

  // The older function (an operator's CLI from before) takes no lock on the tenant: its removal of a
  // membership is not yet committed when the same person accepts an invitation. The acceptance must
  // not wait for it and then add the membership back.
  it('a removal by the older function beside an acceptance is not undone by it', async () => {
    const id = await invited();
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [tenant, invitee.id]);
    const remover = await pgAs('service');
    await call(remover, 'select api.admin_remove_membership($1, $2)', [tenant, invitee.id]);
    expect((await withTx('service', (c) => accept(c, id))).result).toBe('already_member');
    await remover.query('commit');
    expect(await isMember()).toBe(false);
    expect((await withTx('service', (c) => create(c, invitee.email))).result).toBe('created');
    const [again] = await ownerQuery<{ id: string }>('select id from cms.invitations where tenant_id = $1 and email is not null', [tenant]);
    expect((await withTx('service', (c) => accept(c, again!.id))).result).toBe('not_found');
  });

  it("the inviter's revocation first: their invitation is gone for the acceptance beside it", async () => {
    const id = await invited();
    const [, accepted] = await race((c) => call(c, 'select api.admin_revoke_editor($1, $2, $3)', [tenant, inviter.id, inviter.email]), (c) => accept(c, id));
    expect(accepted.result).toBe('not_found');
    expect(await isMember()).toBe(false);
  });
});
