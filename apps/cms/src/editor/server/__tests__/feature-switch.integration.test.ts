// The library's note under a file on the site, against the local stack (stage 4b's preparation;
// docs/plans/publishing-architecture.md, section 6): the editor's own session asks
// api.feature_enabled for `shared_releases`, as the library's pages do, and the panel says
// „within minutes“ only when the switch is on for that tenant or for all, and „the next publish“
// otherwise, a refused question included.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { editorApiClient } from '../../../../../../tests/integration/src/clients.ts';
import { TENANT } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import { t } from '@/i18n/is';
import type { SupabaseClient as ApiClient } from '@/lib/supabase/types';
import { AssetDetail, type AssetUse } from '../../media/AssetDetail';
import { featureEnabled } from '../feature-switch';

// The panel reads the files beside it again after a rename; rendered here alone, it has no router.
vi.mock('next/navigation', async (importOriginal) => ({ ...(await importOriginal<typeof import('next/navigation')>()), useRouter: () => ({ refresh: () => {} }) }));

const ASSET = '00000000-0000-4000-8000-0000000000a1';
const LIVE: AssetUse[] = [{ entryId: ASSET, href: '/t/demo/news/x', title: 'Frétt', typeLabel: 'Fréttir', live: true, state: { label: t.library.usage.live, tone: 'ok' } }];

let editor: ApiClient;
// A switch is the database owner's statement; no API role can write one.
const switchOff = () => ownerQuery(`delete from cms.feature_switches where feature = 'shared_releases'`);

/** What the panel says under a file on the site, for the tenant, as the library's page asks it. */
async function noteFor(tenantId: string) {
  const autoReleases = await featureEnabled(editor, 'shared_releases', tenantId);
  // createElement, not JSX: the integration suite collects `.ts` files only.
  const html = renderToStaticMarkup(
    createElement(AssetDetail, {
      file: { id: ASSET, filename: 'mynd.jpg', ownName: 'mynd.jpg', pages: null, hasText: null, mime: 'image/jpeg', width: 10, height: 10, bytes: 1, createdAt: '2026-12-21T12:00:00Z', uploaded: '21. des. 2026', focal: null, defaultAlt: null, caption: null, credit: null },
      url: 'http://127.0.0.1/thumb',
      usage: LIVE,
      originalHref: '/original',
      autoReleases,
    }),
  );
  const sentences = [t.library.detail.liveSoon, t.library.detail.nextPublish].filter((s) => html.includes(s));
  expect(sentences).toHaveLength(1);
  return sentences[0];
}

beforeAll(async () => {
  // The `api` schema with the editor's session, as the CMS's server client sends it.
  editor = await editorApiClient('editor_demo');
});
beforeEach(switchOff);
afterAll(async () => {
  await switchOff();
  await closeAll();
});

describe("the library's note follows the switch for automatic releases", () => {
  it('says the next publish while no switch row exists', async () => {
    expect(await noteFor(TENANT.demo)).toBe(t.library.detail.nextPublish);
  });

  it("says within minutes for the tenant whose switch is on, and the next publish for another tenant's editor", async () => {
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', $1)`, [TENANT.demo]);
    expect(await noteFor(TENANT.demo)).toBe(t.library.detail.liveSoon);
    // A tenant the editor is no member of, with no switch of its own: off.
    expect(await noteFor(TENANT.labak)).toBe(t.library.detail.nextPublish);
  });

  it('says within minutes for every tenant when the switch is on for all', async () => {
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', null)`);
    expect(await noteFor(TENANT.demo)).toBe(t.library.detail.liveSoon);
    expect(await noteFor(TENANT.labak)).toBe(t.library.detail.liveSoon);
  });

  it('says the next publish again once the row is deleted (the rollback), and for a refused question', async () => {
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', $1)`, [TENANT.demo]);
    expect(await noteFor(TENANT.demo)).toBe(t.library.detail.liveSoon);
    await switchOff();
    expect(await noteFor(TENANT.demo)).toBe(t.library.detail.nextPublish);

    // The database refuses the question (not a uuid): an error, so off, even with the switch on for all.
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', null)`);
    const refused = await editor.rpc('feature_enabled', { p_feature: 'shared_releases', p_tenant_id: 'not-a-uuid' });
    expect(refused.error).not.toBeNull();
    expect(await noteFor('not-a-uuid')).toBe(t.library.detail.nextPublish);
  });
});
