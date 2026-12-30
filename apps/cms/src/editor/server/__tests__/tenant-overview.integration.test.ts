// The start page's reads against the local stack (spec §4.5): `loadTenantOverview` exactly as the
// page runs it, with a client of the `api` schema carrying the persona's own session. RLS alone
// decides what comes back, so an editor of tenant B asking for tenant A gets no rows, not even the
// fact that A has a site. (What `api.tenant_activity` answers is the database suite's, 141.)
import { randomUUID } from 'node:crypto';
import type { StructureNode } from '@litljomi/cms-schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { editorApiClient, editorClient } from '../../../../../../tests/integration/src/clients.ts';
import { DEMO_SITE, PERSONAS, TENANT } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import { t } from '@/i18n/is';
import type { ActivityRow } from '../../history';
import { loadOlderActivity, loadTenantOverview } from '../tenant-overview';

const STRUCTURE: Record<'labak' | 'demo', StructureNode[]> = {
  labak: [{ type: 'news', label: 'Fréttir' }],
  demo: [
    { group: 'Content', items: [{ type: 'event', label: 'Events' }] },
    { type: 'site-info', label: 'Site info', singleton: true },
  ],
};

const created: string[] = [];
let request: string;
let labakNews: string;
let demoEvent: string;

async function entry(tenant: 'demo' | 'labak', type: string, title: string): Promise<string> {
  const client = await editorClient(tenant === 'demo' ? 'editor_demo' : 'editor_labak');
  const api = client.schema('api');
  const { data: id, error } = await api.rpc('create_entry', { p_tenant_id: TENANT[tenant], p_type: type, p_slug: `overview-${randomUUID().slice(0, 8)}` });
  if (error) throw new Error(`create_entry: ${error.code} ${error.message}`);
  const saved = await api.rpc('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: { title }, p_schema_version: 1, p_title: title, p_sort_at: null });
  if (saved.error) throw new Error(`save_draft: ${saved.error.code} ${saved.error.message}`);
  created.push(id as string);
  return id as string;
}

const load = async (persona: 'editor_labak' | 'editor_demo' | 'outsider', tenant: 'labak' | 'demo', showWaiting = false) =>
  loadTenantOverview(await editorApiClient(persona), { tenantId: TENANT[tenant], structure: STRUCTURE[tenant], showWaiting });

const loadOlder = async (persona: 'editor_labak' | 'editor_demo' | 'outsider', tenant: 'labak' | 'demo') =>
  loadOlderActivity(await editorApiClient(persona), { tenantId: TENANT[tenant], structure: STRUCTURE[tenant], showWaiting: false, mediaPathOf: () => null, before: null });
type Activity = Awaited<ReturnType<typeof loadOlder>>;
const events = (activity: Activity): ActivityRow[] => (activity.ok ? activity.value.groups.flatMap((g) => g.rows) : []);
const EMPTY = { ok: true, value: { groups: [], next: null } };

beforeAll(async () => {
  labakNews = await entry('labak', 'news', 'Yfirlit frétt');
  demoEvent = await entry('demo', 'event', 'Yfirlit viðburður');
  const [row] = await ownerQuery<{ id: string }>(
    `insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by) values ($1, $2, 'publish', 1, $3) returning id`,
    [TENANT.demo, demoEvent, PERSONAS.editor_demo.id],
  );
  request = row!.id;
});

afterAll(async () => {
  // Nothing left waiting or listed, so later specs see the tenants as before.
  await ownerQuery(`update cms.publish_requests set status = 'failed' where id = $1`, [request]);
  await ownerQuery('update cms.entries set archived_at = now() where id = any($1::uuid[]) and archived_at is null', [created]);
  await closeAll();
});

const ENTRY_KEYS = ['archived_at', 'draft_version', 'first_published_at', 'id', 'published_draft_version', 'slug', 'status', 'title', 'type', 'updated_at', 'updated_by'];

describe('loadTenantOverview under RLS', () => {
  it("shows the tenant's own editor its own rows, and leaves out the save of what it lists", async () => {
    const own = await load('editor_demo', 'demo');
    // It waits (its first publish is not proven), so it is listed once, there, and not again as a draft.
    expect(own.drafts.ok && own.drafts.value.map((row) => row.id)).not.toContain(demoEvent);
    const listed = new Set([...(own.waiting.ok ? own.waiting.value : []), ...(own.drafts.ok ? own.drafts.value : [])].map((row) => row.id));
    expect(own.activity).toMatchObject({ ok: true });
    expect(events(own.activity).filter((row) => row.kind === 'saved' && listed.has(row.entry_id!))).toEqual([]);
    expect(own.status.ok && [...own.status.value.unproven.keys()]).toContain(demoEvent);
    expect(own.band.siteUrl).toBe(DEMO_SITE.baseUrl);

    const labak = await load('editor_labak', 'labak');
    expect(labak.drafts.ok && labak.drafts.value.map((row) => row.id)).toContain(labakNews);
  });

  // `slug` and its two dates make the entry's address (editor/entry-url.ts), `updated_by` names who
  // saved, the two versions allow publishing in place; `data` stays out.
  it('leaves the columns the overview does not use out of its rows', async () => {
    const own = await load('editor_labak', 'labak');
    expect(own.drafts.ok && Object.keys(own.drafts.value[0]!).sort()).toEqual(ENTRY_KEYS);
  });

  it('gives an editor of tenant B no rows of tenant A, in either direction', async () => {
    for (const [persona, tenant] of [
      ['editor_demo', 'labak'],
      ['editor_labak', 'demo'],
    ] as const) {
      for (const showWaiting of [false, true]) {
        const other = await load(persona, tenant, showWaiting);
        for (const read of [other.drafts, other.waiting]) expect(read).toEqual({ ok: true, value: [] });
        expect(other.activity).toMatchObject(EMPTY);
        expect(other.showingWaiting).toBe(false);
        expect(other.thumbs.size).toBe(0);
        expect(other.trashSoon).toEqual({ ok: true, value: { count: 0, soonest: null } });
        expect(other.status.ok && other.status.value.unproven.size + other.status.value.proven.size).toBe(0);
        // Every read answered, with nothing: the tenant's site is not visible either.
        expect(other.band).toEqual({ heading: t.publish.noSite, tag: false, lastPublished: null, viewChanges: false, siteUrl: null });
      }
    }
  });

  it('gives a non-member none of either tenant', async () => {
    for (const tenant of ['labak', 'demo'] as const) {
      const other = await load('outsider', tenant);
      for (const read of [other.drafts, other.waiting]) expect(read).toEqual({ ok: true, value: [] });
      expect(other.activity).toMatchObject(EMPTY);
      expect(other.band.heading).toBe(t.publish.noSite);
    }
  });

  it('gives older activity to the tenant\'s own editor alone', async () => {
    expect(await loadOlder('editor_demo', 'demo')).toMatchObject({ ok: true });
    expect(await loadOlder('editor_demo', 'labak')).toMatchObject(EMPTY);
    expect(await loadOlder('outsider', 'demo')).toMatchObject(EMPTY);
  });
});
