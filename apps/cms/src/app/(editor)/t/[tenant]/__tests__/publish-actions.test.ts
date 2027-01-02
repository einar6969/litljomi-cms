import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null; status?: number };

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  tables: {} as Record<string, Answer>,
  rpc: {} as Record<string, Answer>,
  calls: [] as { name: string; args: unknown }[],
  queries: [] as { table: string; filters: [string, unknown][] }[],
  after: [] as (() => unknown)[],
  triggered: [] as string[],
  trigger: (async () => undefined) as (id: string) => Promise<void>,
}));

const fake = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const query = { table, filters: [] as [string, unknown][] };
    state.queries.push(query);
    const chain = {
      select: () => chain,
      eq: (column: string, value: unknown) => (query.filters.push([column, value]), chain),
      order: () => chain,
      limit: async () => ({ data: null, error: null, ...state.tables[table] }),
      maybeSingle: async () => ({ data: null, error: null, ...state.tables[table] }),
    };
    return chain;
  },
  async rpc(name: string, args: unknown) {
    state.calls.push({ name, args });
    return { data: null, error: null, status: 200, ...state.rpc[name] };
  },
};
// What the friction record is told (SV-10): the kind and the reason, without the client.
const counted = vi.hoisted(() => [] as unknown[][]);
vi.mock('@/editor/server/friction', () => ({ recordFriction: (_client: unknown, ...pair: unknown[]) => void counted.push(pair) }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void state.after.push(fn) }));
vi.mock('@/lib/worker-trigger', () => ({
  triggerWorker: async (id: string) => {
    state.triggered.push(id);
    await state.trigger(id);
  },
}));

const { choosesAddress, contentHash } = await import('@litljomi/cms-schema');
const { entrySiteLinkAction, requestPublishAction, requestRedeliverAction, requestUnpublishAction, schedulePublishAction, scheduleUnpublishAction, unschedulePublishAction, unscheduleUnpublishAction } = await import('../publish-actions');

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const REQUEST = '00000000-0000-4000-8000-0000000000d1';
const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
// Module and type names come from the registry, not from this test (no slug literals in core).
const registry = await import('@/modules/registry');
const { describeFields, formSections } = await import('@/editor/form/descriptors');
const module_ = registry.modules[0]!;
const SLUG = module_.tenant;
const TYPE = module_.types[0]!;

beforeEach(() => {
  state.user = { id: 'u1' };
  state.calls = [];
  state.queries = [];
  state.after = [];
  counted.length = 0;
  state.triggered = [];
  state.trigger = async () => undefined;
  state.tables = {
    entry_list: { data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name } },
    my_tenants: { data: { id: TENANT_ID, slug: SLUG, status: 'active' } },
  };
  state.rpc = { request_publish: { data: REQUEST }, request_unpublish: { data: REQUEST }, request_redeliver: { data: REQUEST } };
});

const runAfter = async () => {
  for (const fn of state.after) await fn();
};

describe('requestPublishAction', () => {
  it('requests publication with the editor\'s session at the version the editor saw, then triggers the worker after the response', async () => {
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ requestId: REQUEST });
    // The tenant comes from the entry (entry_list) and api.my_tenants, never from the caller.
    expect(state.queries).toEqual([
      { table: 'entry_list', filters: [['id', ENTRY]] },
      { table: 'my_tenants', filters: [['id', TENANT_ID]] },
    ]);
    // The saved draft is read first, with the same session, for what an editor is asked about (WR-17, WR-10).
    expect(state.calls).toEqual([
      { name: 'entry_detail_by_id', args: { p_entry_id: ENTRY } },
      { name: 'request_publish', args: { p_entry_id: ENTRY, p_expected_draft_version: 7 } },
    ]);
    // Only the request ID goes to the worker, and only after the response (decision 9).
    expect(state.triggered).toEqual([]);
    expect(state.after).toHaveLength(1);
    await runAfter();
    expect(state.triggered).toEqual([REQUEST]);
  });

  it('a failed trigger is logged, not thrown (the sweep picks the request up)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.trigger = async () => {
      throw new Error('worker trigger failed: HTTP 401');
    };
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ requestId: REQUEST });
    await expect(runAfter()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[cms-worker]'), { requestId: REQUEST }, 'worker trigger failed: HTTP 401');
    log.mockRestore();
  });

  it('rejects malformed arguments before any database call', async () => {
    for (const [id, v] of [['not-a-uuid', 3], [ENTRY, 0], [ENTRY, 1.5], [ENTRY, 2 ** 31], [ENTRY, '3'], [ENTRY, null], [{}, 3], [null, 3]] as const) {
      await expect(requestPublishAction(id as string, v as number)).resolves.toEqual({ error: 'invalid' });
    }
    expect(state.queries).toEqual([]);
    expect(state.calls).toEqual([]);
    expect(state.after).toEqual([]);
  });

  it('without a session answers auth and calls nothing', async () => {
    state.user = null;
    await expect(requestPublishAction(ENTRY, 3)).resolves.toEqual({ error: 'auth' });
    expect(state.calls).toEqual([]);
  });

  it('refuses an entry that is not visible, of a type outside the module, or in a suspended tenant', async () => {
    state.tables.entry_list = { data: null };
    await expect(requestPublishAction(ENTRY, 3)).resolves.toEqual({ error: 'error' });
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: 'nonexistent' } };
    await expect(requestPublishAction(ENTRY, 3)).resolves.toEqual({ error: 'error' });
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name } };
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, status: 'suspended' } };
    await expect(requestPublishAction(ENTRY, 3)).resolves.toEqual({ error: 'error' });
    state.tables.my_tenants = { data: null };
    await expect(requestPublishAction(ENTRY, 3)).resolves.toEqual({ error: 'error' });
    expect(state.calls).toEqual([]);
    expect(state.after).toEqual([]);
  });

  it('maps version_conflict, tenant_inactive and auth; everything else is the generic error, never the message', async () => {
    const cases: [Answer, string][] = [
      [{ error: { code: 'P0001', message: 'version_conflict' } }, 'version_conflict'],
      [{ error: { code: 'P0001', message: 'tenant_inactive' } }, 'tenant_inactive'],
      [{ error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 }, 'auth'],
      [{ error: { code: 'P0001', message: 'not_found' } }, 'error'],
      [{ error: { code: '42501', message: 'new row violates row-level security policy' } }, 'error'],
      [{ error: { code: '23503', message: 'fk' } }, 'error'],
      [{ data: 'not-a-uuid' }, 'error'],
      [{ data: null }, 'error'],
    ];
    for (const [answer, code] of cases) {
      state.rpc.request_publish = answer;
      await expect(requestPublishAction(ENTRY, 3)).resolves.toEqual({ error: code });
    }
    expect(state.after).toEqual([]);
  });

  it('counts each refused publish once, by its code alone; not a lost session, a failure that is no refusal, a request made, or a withdrawal (SV-10)', async () => {
    const answers: Answer[] = [
      { error: { code: 'P0001', message: 'version_conflict' } },
      { error: { code: 'P0001', message: 'tenant_inactive' } },
      { error: { code: '42501', message: 'new row violates row-level security policy' } },
      { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 },
      { data: REQUEST },
    ];
    for (const answer of answers) {
      state.rpc.request_publish = answer;
      await requestPublishAction(ENTRY, 3);
    }
    expect(counted).toEqual([['publish_refused', 'version_conflict'], ['publish_refused', 'other']]);
    state.rpc.request_unpublish = { error: { code: 'P0001', message: 'not_published' } };
    await requestUnpublishAction(ENTRY);
    expect(counted).toHaveLength(2);
  });

  it('answers the editor the same when the refusal cannot be counted', async () => {
    const { createEditorClient } = await import('@/lib/supabase/server');
    state.rpc.request_publish = { error: { code: 'P0001', message: 'version_conflict' } };
    vi.mocked(createEditorClient).mockResolvedValueOnce(fake as never).mockRejectedValueOnce(new Error('cookies'));
    await expect(requestPublishAction(ENTRY, 3)).resolves.toEqual({ error: 'version_conflict' });
    expect(counted).toEqual([]);
  });

  it('a database error reading the entry is the generic error', async () => {
    state.tables.entry_list = { error: { code: 'XX000', message: 'boom' } };
    await expect(requestPublishAction(ENTRY, 3)).resolves.toEqual({ error: 'error' });
  });
});

describe('requestPublishAction asks first about a placeholder (WR-17)', () => {
  const TEXT = Object.entries(TYPE.fields).find(([, f]) => (f as { kind: string }).kind === 'text')!;
  const [KEY, FIELD] = TEXT as [string, { label: string }];
  const draft = (data: Record<string, unknown>, version = 7, schema = TYPE.version) => ({
    data: { tenant_id: TENANT_ID, type: TYPE.name, slug: null, data, schema_version: schema, draft_version: version, published_draft_version: null, first_published_at: null, status: 'draft' },
  });
  const requested = () => state.calls.filter((call) => call.name === 'request_publish');

  it('asks instead of requesting when the saved draft holds XX, and says where', async () => {
    state.rpc.entry_detail_by_id = draft({ [KEY]: 'Opnar XX' });
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({
      ask: true,
      version: 7,
      placeholder: { places: [{ key: KEY, name: FIELD.label, itemKeys: [], controlId: `field-${KEY}`, count: 1 }], more: 0 },
      copied: null,
    });
    // Nothing was requested, and the worker was not told of anything.
    expect(requested()).toEqual([]);
    expect(state.after).toEqual([]);
  });

  // Every type of every registered module, with its form as the entry's page draws it.
  const types = registry.modules.flatMap((module) => module.types.map((type) => ({ module, type, fields: describeFields(type) })));
  const open = ({ module, type }: (typeof types)[number], data: Record<string, unknown>) => {
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: type.name } };
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: module.tenant, status: 'active' } };
    state.rpc.entry_detail_by_id = { data: { ...draft(data).data, type: type.name, schema_version: type.version } };
  };
  const HOLDS: Record<string, unknown> = { text: 'XX', image: { alt: 'XX' }, richText: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'XX' }] }] } };

  it("names the places in the form's order of reading, not the type's definition order", async () => {
    // Two fields that the type's sections show the other way round than it defines them.
    const found = types.flatMap((of) => {
      const form = formSections(of.type, of.type.preview.title).flatMap((part) => part.keys);
      const able = of.fields.filter((f) => f.kind in HOLDS && form.includes(f.key));
      const pair = able.flatMap((a, i) => able.slice(i + 1).map((b) => [a, b] as const)).find(([a, b]) => form.indexOf(a.key) > form.indexOf(b.key));
      return pair ? [{ of, pair }] : [];
    })[0]!;
    const [defined, shownFirst] = found.pair;
    open(found.of, { [defined.key]: HOLDS[defined.kind], [shownFirst.key]: HOLDS[shownFirst.kind] });
    const answer = await requestPublishAction(ENTRY, 7);
    expect('ask' in answer && answer.placeholder!.places.map((place) => place.key)).toEqual([shownFirst.key, defined.key]);
  });

  // The app's draft validator limits an item's key to 64 characters; a draft saved past the app need not.
  it('names only the field where an item on the way has a longer key than the app writes, so the answer stays small', async () => {
    const found = types.flatMap((of) => of.fields.filter((f) => f.kind === 'list' && f.of !== undefined && f.of.kind in HOLDS).map((list) => ({ of, list })))[0]!;
    open(found.of, { [found.list.key]: [{ _key: 'k'.repeat(10_000), value: HOLDS[found.list.of!.kind] }] });
    const answer = await requestPublishAction(ENTRY, 7);
    expect('ask' in answer && answer.placeholder!.places).toEqual([{ key: found.list.key, name: found.list.label, itemKeys: [], controlId: `field-${found.list.key}`, count: 1 }]);
    expect(JSON.stringify(answer).length).toBeLessThan(1_000);
  });

  it('names the first 20 places and counts the rest', async () => {
    const found = types.flatMap((of) => of.fields.filter((f) => f.kind === 'list' && f.of !== undefined && f.of.kind in HOLDS).map((list) => ({ of, list })))[0]!;
    const items = Array.from({ length: 30 }, (_, n) => ({ _key: `k${n}`, value: HOLDS[found.list.of!.kind] }));
    open(found.of, { [found.list.key]: items });
    const answer = await requestPublishAction(ENTRY, 7);
    if (!('ask' in answer)) throw new Error('not asked');
    expect(answer.placeholder!.places).toHaveLength(20);
    expect([answer.placeholder!.places[0]!.itemKeys, answer.placeholder!.places[19]!.itemKeys]).toEqual([['k0'], ['k19']]);
    expect(answer.placeholder!.more).toBe(10);
  });

  it('publishes exactly as before once the editor has confirmed this very version', async () => {
    state.rpc.entry_detail_by_id = draft({ [KEY]: 'Opnar XX' });
    await expect(requestPublishAction(ENTRY, 7, 7)).resolves.toEqual({ requestId: REQUEST });
    // The same request as an unasked publish makes, and no read of the draft at all; then what a copy may have
    // had open is settled.
    expect(state.calls).toEqual([
      { name: 'request_publish', args: { p_entry_id: ENTRY, p_expected_draft_version: 7 } },
      { name: 'confirm_copied', args: { p_entry_id: ENTRY } },
    ]);
    await runAfter();
    expect(state.triggered).toEqual([REQUEST]);
  });

  it('a confirmation of another version is none: a draft saved since is asked about afresh', async () => {
    state.rpc.entry_detail_by_id = draft({ [KEY]: 'Opnar XX' }, 8);
    await expect(requestPublishAction(ENTRY, 8, 7)).resolves.toMatchObject({ ask: true, version: 8 });
    expect(requested()).toEqual([]);
  });

  it('asks nothing of a draft without one, and never of an address', async () => {
    state.rpc.entry_detail_by_id = draft({ [KEY]: 'Opnar XXI. öld, sjá https://x.is/XX' });
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ requestId: REQUEST });
    expect(requested()).toHaveLength(1);
  });

  it('does not judge a draft at another version or of an older schema: the request and the worker answer those', async () => {
    state.rpc.entry_detail_by_id = draft({ [KEY]: 'XX' }, 9);
    state.rpc.request_publish = { error: { code: 'P0001', message: 'version_conflict' } };
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ error: 'version_conflict' });
    state.rpc.request_publish = { data: REQUEST };
    state.rpc.entry_detail_by_id = draft({ [KEY]: 'XX' }, 7, TYPE.version - 1);
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ requestId: REQUEST });
  });

  it("holds the draft to the entry's tenant: another tenant's row is read as none", async () => {
    state.rpc.entry_detail_by_id = { data: { ...draft({ [KEY]: 'XX' }).data, tenant_id: '00000000-0000-4000-8000-0000000000f2' } };
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ requestId: REQUEST });
  });

  it('never publishes unasked a draft it could not read: the request is not sent', async () => {
    state.rpc.entry_detail_by_id = { error: { code: '57014', message: 'canceling statement due to statement timeout' } };
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ error: 'error' });
    state.rpc.entry_detail_by_id = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ error: 'auth' });
    expect(requested()).toEqual([]);
    expect(state.after).toEqual([]);
  });

  it('rejects a malformed confirmation before any database call', async () => {
    for (const confirmed of [0, 1.5, '7', {}, 2 ** 31]) {
      await expect(requestPublishAction(ENTRY, 7, confirmed as number)).resolves.toEqual({ error: 'invalid' });
    }
    expect(state.queries).toEqual([]);
    expect(state.calls).toEqual([]);
  });

  describe('and about what came with a copy (WR-10)', () => {
    const check = (value: unknown, place = KEY) => ({ place, value_hash: contentHash(value) });
    beforeEach(() => {
      state.rpc.entry_detail_by_id = draft({ [KEY]: 'Afrit' });
      state.tables.copy_check_list = { data: [check('Afrit')] };
      state.rpc.confirm_copied = { data: 1 };
    });

    it('asks while the value is the one that was copied and nobody has confirmed it, of this entry and tenant', async () => {
      await expect(requestPublishAction(ENTRY, 7)).resolves.toMatchObject({ ask: true, version: 7, placeholder: null, copied: { places: [{ key: KEY }], more: 0 } });
      expect(state.queries.at(-1)).toEqual({ table: 'copy_check_list', filters: [['tenant_id', TENANT_ID], ['entry_id', ENTRY]] });
      expect(requested()).toEqual([]);
    });

    it('asks nothing once the value was changed, or its row is gone', async () => {
      state.rpc.entry_detail_by_id = draft({ [KEY]: 'Afrit, yfirfarið' });
      await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ requestId: REQUEST });
      state.rpc.entry_detail_by_id = draft({ [KEY]: 'Afrit' });
      state.tables.copy_check_list = { data: [] };
      await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ requestId: REQUEST });
    });

    it('settles it all once the request is made, and says so only when that was done', async () => {
      await expect(requestPublishAction(ENTRY, 7, 7)).resolves.toEqual({ requestId: REQUEST, copiedConfirmed: true });
      state.rpc.confirm_copied = { error: { code: '57014' } };
      await expect(requestPublishAction(ENTRY, 7, 7)).resolves.toEqual({ requestId: REQUEST });
      state.calls = [];
      state.rpc.request_publish = { error: { code: 'P0001', message: 'version_conflict' } };
      await expect(requestPublishAction(ENTRY, 7, 7)).resolves.toEqual({ error: 'version_conflict' });
      expect(state.calls.map((call) => call.name)).toEqual(['request_publish']);
    });

    it('never publishes unasked where the checks could not be read', async () => {
      state.tables.copy_check_list = { error: { code: '57014' } };
      await expect(requestPublishAction(ENTRY, 7)).resolves.toEqual({ error: 'error' });
      expect(requested()).toEqual([]);
    });
  });

  it('a withdrawal and a send again ask nothing', async () => {
    state.rpc.entry_detail_by_id = draft({ [KEY]: 'XX' });
    await expect(requestUnpublishAction(ENTRY)).resolves.toEqual({ requestId: REQUEST });
    await expect(requestRedeliverAction(ENTRY, 7)).resolves.toEqual({ requestId: REQUEST });
    expect(state.calls.map((call) => call.name)).toEqual(['request_unpublish', 'request_redeliver']);
  });
});

describe('requestUnpublishAction', () => {
  it('requests withdrawal with the editor\'s session and triggers the worker after the response', async () => {
    await expect(requestUnpublishAction(ENTRY)).resolves.toEqual({ requestId: REQUEST });
    expect(state.calls).toEqual([{ name: 'request_unpublish', args: { p_entry_id: ENTRY } }]);
    await runAfter();
    expect(state.triggered).toEqual([REQUEST]);
  });

  it('rejects a malformed id, a missing session and an entry outside an active tenant', async () => {
    await expect(requestUnpublishAction('x')).resolves.toEqual({ error: 'invalid' });
    await expect(requestUnpublishAction(5 as unknown as string)).resolves.toEqual({ error: 'invalid' });
    state.user = null;
    await expect(requestUnpublishAction(ENTRY)).resolves.toEqual({ error: 'auth' });
    state.user = { id: 'u1' };
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, status: 'suspended' } };
    await expect(requestUnpublishAction(ENTRY)).resolves.toEqual({ error: 'error' });
    expect(state.calls).toEqual([]);
  });

  it('maps the database errors as publication does', async () => {
    state.rpc.request_unpublish = { error: { code: 'P0001', message: 'not_found' } };
    await expect(requestUnpublishAction(ENTRY)).resolves.toEqual({ error: 'error' });
    state.rpc.request_unpublish = { error: { code: 'PGRST301', message: 'JWT' }, status: 401 };
    await expect(requestUnpublishAction(ENTRY)).resolves.toEqual({ error: 'auth' });
    state.rpc.request_unpublish = { error: { code: 'P0001', message: 'not_published' } };
    await expect(requestUnpublishAction(ENTRY)).resolves.toEqual({ error: 'not_published' });
    expect(state.after).toEqual([]);
  });
});

// Decision 113.1: the database holds the time and the sweep acts on it; here nothing is requested.
describe('a set time to leave the site', () => {
  const AT = '2027-01-05T10:00+00:00';

  it('sets it with the editor\'s session, answers the time as it was stored, and triggers nothing', async () => {
    state.rpc.schedule_unpublish = { data: '2027-01-05T10:00:00+00:00' };
    await expect(scheduleUnpublishAction(ENTRY, AT)).resolves.toEqual({ at: '2027-01-05T10:00:00+00:00' });
    expect(state.calls).toEqual([{ name: 'schedule_unpublish', args: { p_entry_id: ENTRY, p_due_at: AT } }]);
    expect(state.after).toEqual([]);
  });

  it('refuses anything but an entry\'s id and a time to the minute with its offset, before any call', async () => {
    for (const [id, at] of [['x', AT], [ENTRY, ''], [ENTRY, '2027-01-05'], [ENTRY, '2027-01-05T10:00'], [ENTRY, 'infinity'], [ENTRY, null]] as const) {
      await expect(scheduleUnpublishAction(id as string, at as string)).resolves.toEqual({ error: 'invalid' });
    }
    await expect(unscheduleUnpublishAction('x')).resolves.toEqual({ error: 'invalid' });
    expect(state.calls).toEqual([]);
  });

  it('says why the database refused', async () => {
    const cases: [Answer, string][] = [
      [{ error: { code: 'P0001', message: 'due_past' } }, 'past'],
      [{ error: { code: 'P0001', message: 'due_far' } }, 'far'],
      [{ error: { code: 'P0001', message: 'feature_off' } }, 'off'],
      [{ error: { code: 'P0001', message: 'not_published' } }, 'not_published'],
      [{ error: { code: 'P0001', message: 'tenant_inactive' } }, 'tenant_inactive'],
      [{ error: { code: 'P0001', message: 'not_found' } }, 'error'],
      [{ error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 }, 'auth'],
    ];
    for (const [answer, code] of cases) {
      state.rpc.schedule_unpublish = answer;
      await expect(scheduleUnpublishAction(ENTRY, AT)).resolves.toEqual({ error: code });
    }
  });

  it('cancels it, and tells a cancelling from nothing having waited', async () => {
    state.rpc.unschedule_unpublish = { data: true };
    await expect(unscheduleUnpublishAction(ENTRY)).resolves.toEqual({ cancelled: true });
    state.rpc.unschedule_unpublish = { data: false };
    await expect(unscheduleUnpublishAction(ENTRY)).resolves.toEqual({ cancelled: false });
    expect(state.calls.map((call) => call.name)).toEqual(['unschedule_unpublish', 'unschedule_unpublish']);
    state.user = null;
    await expect(unscheduleUnpublishAction(ENTRY)).resolves.toEqual({ error: 'auth' });
    await expect(scheduleUnpublishAction(ENTRY, AT)).resolves.toEqual({ error: 'auth' });
  });
});

// The same point of decision 113, the other way: what the worker would refuse is asked while somebody is there to answer.
describe('a set time to be published at', () => {
  const AT = '2027-01-05T10:00+00:00';
  const draft = (over: Record<string, unknown> = {}) => (state.rpc.entry_detail_by_id = { data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name, draft_version: 7, schema_version: TYPE.version, data: {}, ...over } });
  const asked = () => state.calls.map((call) => call.name);

  it('a draft that lacks what publishing needs is refused before the time is set, and so are another version and an outdated draft', async () => {
    draft();
    await expect(schedulePublishAction(ENTRY, 7, AT)).resolves.toEqual({ error: 'gaps' });
    draft({ draft_version: 8 });
    await expect(schedulePublishAction(ENTRY, 7, AT)).resolves.toEqual({ error: 'conflict' });
    draft({ schema_version: TYPE.version - 1 });
    await expect(schedulePublishAction(ENTRY, 7, AT)).resolves.toEqual({ error: 'outdated' });
    expect(asked()).not.toContain('schedule_publish');
  });

  it('sets the time for the version the editor saw, asks first about what a copy has open, and settles that once it is set', async () => {
    // A type a draft of which can be whole with its texts alone.
    let KEY = '';
    let data: Record<string, unknown> = {};
    for (const module of registry.modules) {
      for (const type of module.types) {
        const texts = Object.entries(type.fields).filter(([, f]) => (f as { kind: string }).kind === 'text').map(([key]) => key);
        if (KEY !== '' || texts.length === 0) continue;
        data = Object.fromEntries(texts.map((key) => [key, 'Afrit']));
        state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: type.name } };
        state.tables.my_tenants = { data: { id: TENANT_ID, slug: module.tenant, status: 'active' } };
        draft({ type: type.name, schema_version: type.version, data });
        state.rpc.schedule_publish = { data: AT };
        if ('at' in (await schedulePublishAction(ENTRY, 7, AT))) KEY = texts[0]!;
      }
    }
    expect(KEY).not.toBe('');
    expect(state.calls.filter((call) => call.name === 'schedule_publish')).toEqual([{ name: 'schedule_publish', args: { p_entry_id: ENTRY, p_expected_version: 7, p_due_at: AT } }]);
    expect(asked()).not.toContain('confirm_copied');

    state.calls = [];
    state.tables.copy_check_list = { data: [{ place: KEY, value_hash: contentHash('Afrit') }] };
    await expect(schedulePublishAction(ENTRY, 7, AT)).resolves.toMatchObject({ ask: true, version: 7, copied: { places: [{ key: KEY }] } });
    expect(asked()).not.toContain('schedule_publish');
    // A yes to another version is none.
    await expect(schedulePublishAction(ENTRY, 7, AT, 6)).resolves.toMatchObject({ ask: true });
    await expect(schedulePublishAction(ENTRY, 7, AT, 7)).resolves.toEqual({ at: AT });
    expect(asked().slice(-2)).toEqual(['schedule_publish', 'confirm_copied']);

    // Not set: nothing is settled.
    state.calls = [];
    state.rpc.schedule_publish = { error: { code: 'P0001', message: 'version_conflict' } };
    await expect(schedulePublishAction(ENTRY, 7, AT, 7)).resolves.toEqual({ error: 'conflict' });
    expect(asked()).not.toContain('confirm_copied');
  });

  it('refuses anything but an entry, a version and a time to the minute with its offset, before any call', async () => {
    for (const [id, version, at] of [['x', 7, AT], [ENTRY, 0, AT], [ENTRY, 7, '2027-01-05'], [ENTRY, 7, 'infinity']] as const) {
      await expect(schedulePublishAction(id, version, at)).resolves.toEqual({ error: 'invalid' });
    }
    await expect(unschedulePublishAction('x')).resolves.toEqual({ error: 'invalid' });
    expect(state.calls).toEqual([]);
  });

  it('cancels it with the editor\'s session, and tells a cancelling from nothing having waited', async () => {
    state.rpc.unschedule_publish = { data: true };
    await expect(unschedulePublishAction(ENTRY)).resolves.toEqual({ cancelled: true });
    state.rpc.unschedule_publish = { data: false };
    await expect(unschedulePublishAction(ENTRY)).resolves.toEqual({ cancelled: false });
    state.user = null;
    await expect(unschedulePublishAction(ENTRY)).resolves.toEqual({ error: 'auth' });
    await expect(schedulePublishAction(ENTRY, 7, AT)).resolves.toEqual({ error: 'auth' });
  });
});

describe('requestRedeliverAction', () => {
  it('asks for what is published to be sent again, at the published version the editor read, and triggers the worker after the response', async () => {
    await expect(requestRedeliverAction(ENTRY, 4)).resolves.toEqual({ requestId: REQUEST });
    expect(state.queries).toEqual([
      { table: 'entry_list', filters: [['id', ENTRY]] },
      { table: 'my_tenants', filters: [['id', TENANT_ID]] },
    ]);
    expect(state.calls).toEqual([{ name: 'request_redeliver', args: { p_entry_id: ENTRY, p_expected_draft_version: 4 } }]);
    expect(state.triggered).toEqual([]);
    await runAfter();
    expect(state.triggered).toEqual([REQUEST]);
  });

  it('rejects malformed arguments, a missing session and an entry outside an active tenant before any request', async () => {
    for (const [id, v] of [['x', 4], [ENTRY, 0], [ENTRY, 1.5], [ENTRY, null]] as const) {
      await expect(requestRedeliverAction(id as string, v as number)).resolves.toEqual({ error: 'invalid' });
    }
    state.user = null;
    await expect(requestRedeliverAction(ENTRY, 4)).resolves.toEqual({ error: 'auth' });
    state.user = { id: 'u1' };
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, status: 'suspended' } };
    await expect(requestRedeliverAction(ENTRY, 4)).resolves.toEqual({ error: 'error' });
    expect(state.calls).toEqual([]);
  });

  it("reads every refusal of the send again as a request not sent, but a lost session and an inactive tenant", async () => {
    const cases: [Answer, string][] = [
      [{ error: { code: 'P0001', message: 'feature_off' } }, 'error'],
      [{ error: { code: 'P0001', message: 'in_flight' } }, 'error'],
      [{ error: { code: 'P0001', message: 'not_published' } }, 'error'],
      [{ error: { code: 'P0001', message: 'version_conflict' } }, 'error'],
      [{ error: { code: 'P0001', message: 'not_found' } }, 'error'],
      [{ error: { code: 'P0001', message: 'tenant_inactive' } }, 'tenant_inactive'],
      [{ error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 }, 'auth'],
    ];
    for (const [answer, code] of cases) {
      state.rpc.request_redeliver = answer;
      await expect(requestRedeliverAction(ENTRY, 4)).resolves.toEqual({ error: code });
    }
    expect(state.after).toEqual([]);
  });
});

describe('entrySiteLinkAction', () => {
  // A type of the registered module with a page of its own on the site.
  const paged = Object.keys(module_.site).find((name) => module_.site[name]?.path) ?? null;

  it('signed out: null, and nothing is read', async () => {
    state.user = null;
    await expect(entrySiteLinkAction(ENTRY)).resolves.toBeNull();
    expect(state.queries).toEqual([]);
  });

  it("another tenant's entry, which RLS hides, or a tenant not the editor's: null", async () => {
    state.tables.entry_list = { data: null };
    await expect(entrySiteLinkAction(ENTRY)).resolves.toBeNull();
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name, slug: 'frett' } };
    state.tables.my_tenants = { data: null };
    await expect(entrySiteLinkAction(ENTRY)).resolves.toBeNull();
    expect(state.queries.some((q) => q.table === 'tenant_sites')).toBe(false);
  });

  it('a malformed id or a failed read: null', async () => {
    await expect(entrySiteLinkAction('x')).resolves.toBeNull();
    state.tables.entry_list = { error: { code: 'XX000', message: 'boom' } };
    await expect(entrySiteLinkAction(ENTRY)).resolves.toBeNull();
  });

  it.skipIf(paged === null)("the entry's address on the tenant's site, by its slug now", async () => {
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: paged, slug: 'frett-um-vorid' } };
    state.tables.tenant_sites = { data: [{ base_url: 'https://vefur.example' }] };
    const url = await entrySiteLinkAction(ENTRY);
    expect(url).toMatch(/^https:\/\/vefur\.example\//);
    expect(state.queries.find((q) => q.table === 'tenant_sites')?.filters).toEqual([['tenant_id', TENANT_ID], ['active', true]]);
  });
});

// Decision 122.6: a choice doesn't raise the draft's version, so the page says which address it showed.
describe('the address the page showed', () => {
  const { m, type } = registry.modules.flatMap((m) => m.types.map((type) => ({ m, type }))).find(({ m, type }) => choosesAddress(m, type.name))!;
  const at = new Date(Date.now() + 86_400_000).toISOString().replace(/:\d\d\.\d+Z$/, 'Z');
  const data = { title: 'Höfnin', startDate: '2027-05-10' };
  const given = (slug: string | null, chosen: boolean, over: object = {}) => {
    state.tables = {
      entry_list: { data: { id: ENTRY, tenant_id: TENANT_ID, type: type.name, slug, title: 'Höfnin' } },
      my_tenants: { data: { id: TENANT_ID, slug: m.tenant, status: 'active' } },
      copy_check_list: { data: [] },
    };
    state.rpc.entry_detail_by_id = { data: { tenant_id: TENANT_ID, type: type.name, slug, slug_chosen: chosen, data, schema_version: type.version, draft_version: 3, first_published_at: null, status: 'draft', ...over } };
    state.rpc.schedule_publish = { data: at };
  };
  const requested = () => state.calls.filter(({ name }) => name === 'request_publish' || name === 'schedule_publish').length;
  const both = async (shown?: { slug: string | null; chosen: boolean }) => [await requestPublishAction(ENTRY, 3, 3, shown), await schedulePublishAction(ENTRY, 3, at, 3, shown)];

  it('another one by now: nothing is requested and no time is set, and the page is told', async () => {
    for (const [slug, chosen, shown] of [
      ['valin', true, { slug: 'hofnin', chosen: false }],
      ['onnur', true, { slug: 'valin', chosen: true }],
      ['hofnin', false, { slug: 'valin', chosen: true }],
      // Chosen as it was: the title would no longer move it.
      ['hofnin', true, { slug: 'hofnin', chosen: false }],
      // Automatic both times, and the title doesn't explain it.
      ['hofnin', false, { slug: 'hofnin-2', chosen: false }],
    ] as const) {
      given(slug, chosen);
      expect(await both(shown), `${slug} ${shown.slug}`).toEqual([{ error: 'address_changed' }, { error: 'address_changed' }]);
    }
    expect(requested()).toBe(0);
  });

  it('the same one, or an automatic one that followed the title: both go through', async () => {
    for (const [slug, chosen, shown] of [
      ['valin', true, { slug: 'valin', chosen: true }],
      ['hofnin', false, { slug: 'eldri-titill', chosen: false }],
      ['hofnin', false, { slug: null, chosen: false }],
    ] as const) {
      given(slug, chosen);
      expect(await both(shown)).toEqual([{ requestId: REQUEST }, { at }]);
    }
    expect(requested()).toBe(6);
  });

  it('is compared for no entry that has been published, and where the page sent none', async () => {
    given('valin', true, { first_published_at: '2027-01-01T00:00:00Z' });
    expect(await both({ slug: 'annad', chosen: false })).toEqual([{ requestId: REQUEST }, { at }]);
    given('valin', true);
    expect(await both()).toEqual([{ requestId: REQUEST }, { at }]);
  });

  it('that can’t be read is no publication', async () => {
    given('valin', true);
    state.rpc.entry_detail_by_id = { error: { code: 'XX000', message: 'x' }, status: 500 };
    expect(await requestPublishAction(ENTRY, 3, 3, { slug: 'valin', chosen: true })).toEqual({ error: 'error' });
    expect(await requestPublishAction(ENTRY, 3, 3, { slug: 7, chosen: true } as never)).toEqual({ error: 'invalid' });
    expect(requested()).toBe(0);
  });
});
