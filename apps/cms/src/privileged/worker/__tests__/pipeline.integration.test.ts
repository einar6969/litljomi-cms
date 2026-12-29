// Worker step 3 against the local stack (plan Task 21, decisions 34 and 35; spec §6.1, §7.3, §7.4).
// Runs on labak with one fake site (node:http on a fixed port), created idempotently; the tenant's
// other active sites are deactivated around the tests as owner and restored after, and the fake
// site is deactivated again (Task 21 quality r1, Minor 7). The ids deactivated are kept in a file
// until they are restored, so a run killed midway is healed by the next one. The fake site
// renders the labak bundle that the delivery bucket's pointer names, reloading it only when a
// correctly signed webhook arrives, as a site's revalidation would. Earlier labak content is in
// every build, so assertions are about the entries each test creates.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyWebhook, type Bundle, type BundleEntry, type Pointer } from '@litljomi/cms-sdk';
import { mailsTo, sleep, waitMail } from '../../../../../../tests/integration/src/auth-api.ts';
import { editorClient, publicUrl, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env, stack } from '../../../../../../tests/integration/src/env.ts';
import { TENANT } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, closeClient, ownerQuery, pgAs, withTx } from '../../../../../../tests/integration/src/sql.ts';
import { createAdminClient } from '../../admin-client';
import { buildRelease } from '../build-release';
import { deliverTenant } from '../deliver';
import { processAndDeliver, sweep } from '../pipeline';
import { STALE_RELEASE_SECONDS } from '../sweep';
import { PUBLICATION_STATUS_COLUMNS, displayState, type PublicationStatusRow } from '@/editor/publish/status';
import { t } from '@/i18n/is';
import { processPendingRequests, processRequestById } from '../process-request';
import { removeExpiredReleaseFiles } from '../retention';
import { entryMarker, html, releaseMeta, startFakeSite, type FakeSite } from './fake-site';
import { labakNewsPage, labakNewsPageOf } from './labak-pages';
import { prepareLabak, settleEntryChecks } from './labak-setup';
import { TEST_JPEG, TEST_JPEG_METADATA } from './test-image';

/** The fake site's port: the stack slot's (3198 on slot 1), so the two slots can run at once. */
const PORT = stack.ports.pipelineSite;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SECRET = 'pipeline-fake-site-secret';
const fast = { pollMs: 100, timeoutMs: 15_000 };
/**
 * For a live check that is meant to miss: the site never shows the release, so the check polls until
 * its window closes. The window's length isn't what these tests check, so it is short (still five
 * polls); a check meant to pass gets `fast`, and ends as soon as it passes.
 */
const miss = { pollMs: 100, timeoutMs: 500 };
/** For a miss whose failure reason is asserted: the first fetch must finish inside the window, so it is longer. */
const missWithReason = { pollMs: 100, timeoutMs: 1_000 };
/** The labak sites this file deactivated and has not restored yet (a run killed midway leaves it); one per slot. */
const DEACTIVATED_FILE = join(tmpdir(), `${stack.projectId}-pipeline-deactivated-sites.json`);

let editor: SupabaseClient;
let site: FakeSite;
let siteId: string;
let deactivated: string[] = [];
/** What the fake site renders: the bundle loaded at start and on each verified webhook. */
let rendered: Bundle | null = null;
/** When set, the fake site answers the webhook with this status and does not revalidate. */
let webhookStatus: number | null = null;
/** When false, the fake site acknowledges webhooks but never reloads (a stale site). */
let revalidates = true;
/**
 * Entries whose block the fake site keeps rendering with an old content hash, by id, while its
 * layout and every other entry follow the release it loaded (a page that regenerated only in part).
 */
const frozenHashes = new Map<string, string>();
/** Pages the fake site keeps serving as they are, whatever it loaded (a stale cached page; W1). */
const stalePages = new Map<string, string>();

const JPEG = TEST_JPEG;

async function loadBundle(): Promise<Bundle | null> {
  const p = await fetch(publicUrl('delivery', 'labak/current.json'), { cache: 'no-store' });
  if (!p.ok) return null;
  const pointer = (await p.json()) as Pointer;
  const b = await fetch(publicUrl('delivery', `labak/${pointer.bundle}`), { cache: 'no-store' });
  return b.ok ? ((await b.json()) as Bundle) : null;
}

const news = (): BundleEntry[] => rendered?.entries['news'] ?? [];
const hashOf = (e: BundleEntry) => frozenHashes.get(e.id) ?? e.contentHash;
const listing = (items: BundleEntry[] = news()) => html(releaseMeta(rendered?.release ?? 0), `<ul>${items.map((e) => `<li>${entryMarker(e.id, hashOf(e))}${e.title}</li>`).join('')}</ul>`);

async function startLabakSite(): Promise<FakeSite> {
  const s = await startFakeSite(PORT);
  s.handler = async (req) => {
    if (req.method === 'POST' && req.path === '/api/cms/revalidate') {
      const ok = verifyWebhook({
        body: req.body,
        signature: String(req.headers[SIGNATURE_HEADER] ?? ''),
        timestamp: Number(req.headers[TIMESTAMP_HEADER]),
        secrets: [SECRET],
        nowSeconds: Math.floor(Date.now() / 1000),
      });
      if (!ok) return { status: 401, html: '{}' };
      if (webhookStatus !== null) return { status: webhookStatus, html: '{}' };
      if (revalidates) rendered = await loadBundle();
      return { status: 200, html: '{"revalidated":true}' };
    }
    const stale = stalePages.get(req.path);
    if (stale !== undefined) return { status: 200, html: stale };
    if (req.path === '/') return { status: 200, html: listing() };
    // /frettir in pages, as the LABAK site lists it (the module checks the article's page).
    const listed = labakNewsPage(news(), req.path);
    if (listed) return { status: 200, html: listing(listed) };
    const slug = /^\/frettir\/([a-z0-9-]+)$/.exec(req.path)?.[1];
    const entry = slug ? news().find((e) => e.slug === slug) : undefined;
    if (entry) return { status: 200, html: html(releaseMeta(rendered!.release), `<article>${entryMarker(entry.id, hashOf(entry))}<h1>${entry.title}</h1></article>`) };
    return { status: 404, html: html('', '<h1>404</h1>') };
  };
  return s;
}

/** Fails with a clear message when something already listens on the fixed fake-site port. */
async function assertPortFree(port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', (e: NodeJS.ErrnoException) =>
      reject(new Error(e.code === 'EADDRINUSE' ? `port ${port} (the pipeline tests' fake site) is already in use; stop whatever runs there first` : `cannot probe port ${port}: ${e.message}`)),
    );
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve()));
  });
}

beforeAll(async () => {
  await assertPortFree(PORT); // before any setup writes to the database
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = await editorClient('editor_labak');
  await prepareLabak();

  const existing = await ownerQuery<{ id: string }>('select id from cms.sites where tenant_id = $1 and base_url = $2', [TENANT.labak, BASE_URL]);
  if (existing[0]) {
    siteId = existing[0].id;
  } else {
    const { data, error } = await secretClient()
      .schema('api')
      .rpc('admin_create_site', {
        p_tenant_id: TENANT.labak,
        p_base_url: BASE_URL,
        p_revalidate_url: `${BASE_URL}/api/cms/revalidate`,
        p_preview_url: null,
        p_webhook_secret: SECRET,
      });
    if (error) throw new Error(`admin_create_site: ${error.message}`);
    siteId = data as string;
  }
  // An earlier run that was killed left its list: those sites are restored first.
  const leftover = existsSync(DEACTIVATED_FILE) ? (JSON.parse(readFileSync(DEACTIVATED_FILE, 'utf8')) as string[]) : [];
  if (leftover.length > 0) await ownerQuery('update cms.sites set active = true where id = any($1::uuid[]) and id <> $2', [leftover, siteId]);
  deactivated = (
    await ownerQuery<{ id: string }>('update cms.sites set active = false where tenant_id = $1 and active and id <> $2 returning id', [TENANT.labak, siteId])
  ).map((r) => r.id);
  writeFileSync(DEACTIVATED_FILE, JSON.stringify(deactivated));
  await ownerQuery('update cms.sites set active = true where id = $1', [siteId]);

  // Earlier files leave labak requests pending or committed without a release (some of them for
  // entries a build omits). Each test's release must link only the requests it creates, so they
  // are processed and released here first (buildRelease alone notifies no site).
  await processPendingRequests(100);
  expect((await buildRelease(TENANT.labak)).status).toBe('delivered');
  // Earlier files' labak entries never reached this site: not this file's to check.
  await settleEntryChecks(TENANT.labak, siteId);

  site = await startLabakSite();
  rendered = await loadBundle();
});
afterAll(async () => {
  await site?.close();
  if (siteId) await ownerQuery('update cms.sites set active = false where id = $1', [siteId]);
  if (deactivated.length > 0) await ownerQuery('update cms.sites set active = true where id = any($1::uuid[])', [deactivated]);
  rmSync(DEACTIVATED_FILE, { force: true });
  vi.unstubAllEnvs();
  await closeAll();
});

const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await editor.schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
};

async function labakAsset(): Promise<string> {
  const id = randomUUID();
  const path = `${TENANT.labak}/${id}/mynd.jpg`;
  const { error } = await editor.storage.from('media-private').upload(path, JPEG, { contentType: 'image/jpeg' });
  if (error) throw error;
  await rpc('register_asset', {
    p_asset_id: id,
    p_tenant_id: TENANT.labak,
    p_original_path: path,
    p_filename: 'mynd.jpg',
    ...TEST_JPEG_METADATA,
  });
  return id;
}

const newsData = async (title: string) => ({
  title,
  date: '2026-11-02',
  excerpt: 'Inngangur.',
  image: { _ref: await labakAsset(), _kind: 'asset', alt: 'Brauð' },
  body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Meginmál.' }] }] },
});

/** A labak news entry with a draft, and a publish request for it (the fast path not run). */
async function requested(title: string): Promise<{ entryId: string; slug: string; requestId: string; version: number }> {
  const slug = `t21-${randomUUID().slice(0, 8)}`;
  const entryId = await rpc<string>('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news', p_slug: slug });
  const version = await rpc<number>('save_draft', {
    p_entry_id: entryId,
    p_expected_version: 1,
    p_data: await newsData(title),
    p_schema_version: 1,
    p_title: null,
    p_sort_at: null,
  });
  const requestId = await rpc<string>('request_publish', { p_entry_id: entryId, p_expected_draft_version: version });
  return { entryId, slug, requestId, version };
}

/** A new draft of an entry, saved over draft `version`, and a publish request for it. */
async function rerequested(entryId: string, version: number, title: string): Promise<string> {
  const next = await rpc<number>('save_draft', {
    p_entry_id: entryId,
    p_expected_version: version,
    p_data: await newsData(title),
    p_schema_version: 1,
    p_title: null,
    p_sort_at: null,
  });
  return rpc<string>('request_publish', { p_entry_id: entryId, p_expected_draft_version: next });
}

type Delivery = { notify_status: string; notify_attempts: number; live_status: string; last_error: unknown; number: number };
async function deliveryOf(requestId: string): Promise<Delivery & { status: string; release_id: string | null }> {
  const [row] = await ownerQuery<Delivery & { status: string; release_id: string | null }>(
    `select pr.status, pr.release_id, r.number, sd.notify_status, sd.notify_attempts, sd.live_status, sd.last_error
     from cms.publish_requests pr
     left join cms.releases r on r.id = pr.release_id
     left join cms.site_deliveries sd on sd.release_id = pr.release_id and sd.site_id = $2
     where pr.id = $1`,
    [requestId, siteId],
  );
  return row!;
}
const webhooks = () => site.requests.filter((r) => r.path === '/api/cms/revalidate');

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The retry schedule of a request's delivery to the fake site, in epoch ms (M3-02). */
async function scheduleOf(requestId: string): Promise<{ first_failed_at: number | null; next_attempt_at: number | null }> {
  const [row] = await ownerQuery<{ first_failed_at: Date | null; next_attempt_at: Date | null }>(
    `select sd.first_failed_at, sd.next_attempt_at
     from cms.publish_requests pr
     join cms.site_deliveries sd on sd.release_id = pr.release_id and sd.site_id = $2
     where pr.id = $1`,
    [requestId, siteId],
  );
  return { first_failed_at: row?.first_failed_at?.getTime() ?? null, next_attempt_at: row?.next_attempt_at?.getTime() ?? null };
}

describe('processAndDeliver', () => {
  it('committed → delivered → notify_status ok → live_status ok against the fake site', async () => {
    const published = await requested('Fljótleiðin');
    const before = webhooks().length;

    await processAndDeliver(published.requestId, fast);

    const d = await deliveryOf(published.requestId);
    expect(d).toMatchObject({ status: 'committed', notify_status: 'ok', notify_attempts: 1, live_status: 'ok', last_error: null });
    expect(d.release_id).not.toBeNull();
    // The site received signed webhooks for that release and now renders the entry with its hash.
    // Phase 1b: the origin route named the release, so the site was notified at once; it does not
    // answer "pointer": "origin", so after the CDN poll it was notified again (§4.5).
    const sent = webhooks().slice(before);
    expect(sent).toHaveLength(2);
    for (const hook of sent) expect(JSON.parse(hook.body.toString('utf8'))).toEqual({ tenant: 'labak', release: d.number });
    const entry = news().find((e) => e.id === published.entryId);
    expect(entry?.slug).toBe(published.slug);
    expect(rendered?.release).toBe(d.number);
    expect(site.hits(`/frettir/${published.slug}`)).toBeGreaterThan(0);
    // The page that lists it: with a day's other news from earlier runs on the stack, not always the first.
    const listPage = labakNewsPageOf(news(), published.entryId);
    expect(listPage).not.toBeNull();
    expect(site.hits(listPage!)).toBeGreaterThan(0);
    // M3-08: the release records its pointer lag. The local stack has no CDN in front of Storage,
    // so the public pointer serves the release within the bound (fresh).
    const [lag] = await ownerQuery<{ pointer_lag_ms: number | null; pointer_fresh: boolean | null }>(
      'select pointer_lag_ms, pointer_fresh from cms.releases where id = $1',
      [d.release_id],
    );
    expect(lag?.pointer_fresh).toBe(true);
    expect(lag?.pointer_lag_ms).toBeGreaterThanOrEqual(0);
    expect(lag?.pointer_lag_ms).toBeLessThan(120_000);
  });

  it('an unpublish is live when the own path is 404 and no listing carries the marker', async () => {
    const published = await requested('Afturkallað');
    await processAndDeliver(published.requestId, fast);
    expect(await deliveryOf(published.requestId)).toMatchObject({ live_status: 'ok' });

    const requestId = await rpc<string>('request_unpublish', { p_entry_id: published.entryId });
    await processAndDeliver(requestId, fast);
    expect(await deliveryOf(requestId)).toMatchObject({ status: 'committed', notify_status: 'ok', live_status: 'ok' });
    expect(news().some((e) => e.id === published.entryId)).toBe(false);
  });

  it('a site that does not revalidate is live not_confirmed, with the entry in last_error', async () => {
    revalidates = false;
    try {
      const r = await requested('Gömul síða');
      const before = webhooks().length;
      await processAndDeliver(r.requestId, miss);
      const d = await deliveryOf(r.requestId);
      expect(d).toMatchObject({ notify_status: 'ok', live_status: 'not_confirmed' });
      expect(d.last_error).toMatchObject({ code: 'live_not_confirmed' });
      expect(JSON.stringify(d.last_error)).toContain(r.entryId);
      // The stale site shows no marker for the new entry at all. Phase 1b: notified at once, then
      // again after the CDN poll (§4.5); the next resend is due 10 s after that, past this window.
      expect(webhooks().length - before).toBe(2);
    } finally {
      revalidates = true;
      rendered = await loadBundle();
    }
  });

  it("a present check fails while the page shows the old hash, even when the layout's release marker is newer", async () => {
    const r = await requested('Fyrri útgáfa');
    await processAndDeliver(r.requestId, fast);
    expect(await deliveryOf(r.requestId)).toMatchObject({ live_status: 'ok' });
    const oldHash = news().find((e) => e.id === r.entryId)!.contentHash;

    // The site revalidates and renders the new release in its layout, but the entry's block keeps
    // the old content hash: on the entry's own page and in the listing.
    frozenHashes.set(r.entryId, oldHash);
    try {
      const requestId = await rerequested(r.entryId, r.version, 'Seinni útgáfa');
      await processAndDeliver(requestId, missWithReason);

      const d = await deliveryOf(requestId);
      expect(d).toMatchObject({ status: 'committed', notify_status: 'ok', live_status: 'not_confirmed', last_error: { code: 'live_not_confirmed' } });
      // What the worker saw: the layout's marker names the new release, newer than the one that
      // carried the old hash, and the entry's block still shows the old hash.
      expect(rendered?.release).toBe(d.number);
      expect(news().find((e) => e.id === r.entryId)!.contentHash).not.toBe(oldHash);
      const own = await (await fetch(`${BASE_URL}/frettir/${r.slug}`)).text();
      expect(own).toContain(releaseMeta(d.number));
      expect(own).toContain(entryMarker(r.entryId, oldHash));
      expect((d.last_error as { failures: unknown[] }).failures).toContainEqual(
        expect.objectContaining({ entryId: r.entryId, path: `/frettir/${r.slug}`, reason: 'stale_hash' }),
      );
    } finally {
      frozenHashes.delete(r.entryId);
    }
  });
});

// R13 (docs-1.0:docs/king/OPEN-ISSUES.md; docs-1.0:docs/plans/2026-12-04-phase5-plan.md §7.2): a release links only
// the committed requests its snapshot saw, so a publish committed while its tenant's build runs
// found the tenant busy and waited for the per-minute sweep (53 s on production, 2026-12-04). The
// worker whose build was running now looks again once it has delivered, and builds once more. No
// test here runs the sweep.
describe('a publish committed while its tenant builds (R13: the follow-on build)', () => {
  type ReleaseRow = { id: string; number: number; status: string; requests: number };
  /** labak's newest release number. */
  const latestNumber = async () =>
    (await ownerQuery<{ n: number }>('select coalesce(max(number), 0)::int as n from cms.releases where tenant_id = $1', [TENANT.labak]))[0]!.n;
  /** labak's releases numbered above `n`, each with how many requests it links. */
  const releasesAfter = (n: number) =>
    ownerQuery<ReleaseRow>(
      `select r.id, r.number, r.status, (select count(*)::int from cms.publish_requests pr where pr.release_id = r.id) as requests
       from cms.releases r where r.tenant_id = $1 and r.number > $2 order by r.number`,
      [TENANT.labak, n],
    );
  const unreleased = async () =>
    (
      await ownerQuery<{ n: number }>(
        `select count(*)::int as n from cms.publish_requests where tenant_id = $1 and status = 'committed' and release_id is null`,
        [TENANT.labak],
      )
    )[0]!.n;
  /** Waits until labak has a building release numbered above `after`, and returns it. */
  async function buildingAfter(after: number): Promise<{ id: string; number: number }> {
    const until = Date.now() + 30_000;
    for (;;) {
      const [row] = await ownerQuery<{ id: string; number: number }>(
        `select id, number from cms.releases where tenant_id = $1 and status = 'building' and number > $2`,
        [TENANT.labak, after],
      );
      if (row) return row;
      if (Date.now() > until) throw new Error('no labak build began');
      await sleep(5);
    }
  }
  const notifiedOf = (release: number, from: number) =>
    webhooks()
      .slice(from)
      .filter((hook) => (JSON.parse(hook.body.toString('utf8')) as { release: number }).release === release);

  it('a publish whose worker found the build busy goes live through the running build’s worker, without the sweep', async () => {
    expect(await unreleased()).toBe(0);
    const before = await latestNumber();
    const r1 = await requested('Fyrri í hrinu');
    const r2 = await requested('Seinni í hrinu');
    const hooks = webhooks().length;

    // R1's run, held inside its build: this transaction locks the building release's row, which the
    // build locks only after its snapshot (worker_record_release_media, then worker_finish_release).
    const first = processAndDeliver(r1.requestId, fast);
    let firstEnded = false;
    void first.finally(() => (firstEnded = true)).catch(() => {});
    const running = await buildingAfter(before);
    const gate = await pgAs('owner');
    try {
      const held = await gate.query<{ status: string }>('select status from cms.releases where id = $1 for update', [running.id]);
      expect(held.rows[0]?.status, 'the gate must close while R1 still builds').toBe('building');

      // R2 commits while that build runs: its worker finds the tenant busy, and its run ends.
      await processAndDeliver(r2.requestId, fast);
      expect(await deliveryOf(r2.requestId)).toMatchObject({ status: 'committed', release_id: null });
      expect(firstEnded).toBe(false);
      expect((await releasesAfter(before)).map((r) => r.number)).toEqual([running.number]);
    } finally {
      await closeClient(gate);
    }
    await first;

    // R1's release carried R1 only; the same run then built R2's release and confirmed it live.
    const d1 = await deliveryOf(r1.requestId);
    expect(d1).toMatchObject({ status: 'committed', number: running.number, notify_status: 'ok', live_status: 'ok' });
    const d2 = await deliveryOf(r2.requestId);
    expect(d2).toMatchObject({ status: 'committed', number: running.number + 1, notify_status: 'ok', live_status: 'ok' });
    expect(await releasesAfter(before)).toEqual([
      { id: running.id, number: running.number, status: 'delivered', requests: 1 },
      { id: d2.release_id, number: running.number + 1, status: 'delivered', requests: 1 },
    ]);
    expect(notifiedOf(d2.number, hooks).length).toBeGreaterThan(0);
    expect(news().some((e) => e.id === r2.entryId)).toBe(true);
    expect(await unreleased()).toBe(0);
  });

  it('a publish committed after a build finished, before its worker looks again, is carried by exactly one release', async () => {
    expect(await unreleased()).toBe(0);
    const before = await latestNumber();
    const r1 = await requested('Fyrri á eftir');
    const r2 = await requested('Seinni á eftir');
    const hooks = webhooks().length;

    // R1's first notification comes after its build finished and before its worker looks for
    // anything unreleased: R2's worker starts then, and the webhook is answered once R2 committed.
    let second: Promise<void> | null = null;
    const handler = site.handler!;
    site.handler = async (req, res) => {
      if (second === null && req.method === 'POST' && req.path === '/api/cms/revalidate') {
        second = processAndDeliver(r2.requestId, fast);
        const until = Date.now() + 30_000;
        while ((await deliveryOf(r2.requestId)).status !== 'committed') {
          if (Date.now() > until) throw new Error('R2 never committed');
          await sleep(5);
        }
      }
      return handler(req, res);
    };
    try {
      await processAndDeliver(r1.requestId, fast);
      expect(second).not.toBeNull();
      await second;
    } finally {
      site.handler = handler;
    }

    // Whichever began first (R2's worker, or R1's follow-on build), the other found the tenant
    // busy: two consecutive releases, each linking one request, both live.
    const d1 = await deliveryOf(r1.requestId);
    const d2 = await deliveryOf(r2.requestId);
    expect(d1).toMatchObject({ status: 'committed', number: before + 1, live_status: 'ok' });
    expect(d2).toMatchObject({ status: 'committed', number: before + 2, live_status: 'ok' });
    expect(await releasesAfter(before)).toEqual([
      { id: d1.release_id, number: before + 1, status: 'delivered', requests: 1 },
      { id: d2.release_id, number: before + 2, status: 'delivered', requests: 1 },
    ]);
    expect(notifiedOf(d2.number, hooks).length).toBeGreaterThan(0);
    expect(await unreleased()).toBe(0);
  });

  it('a single publish makes exactly one release: nothing is left to follow on', async () => {
    expect(await unreleased()).toBe(0);
    const before = await latestNumber();
    const r = await requested('Ein ein');

    await processAndDeliver(r.requestId, fast);

    const d = await deliveryOf(r.requestId);
    expect(d).toMatchObject({ status: 'committed', number: before + 1, live_status: 'ok' });
    expect(await releasesAfter(before)).toEqual([{ id: d.release_id, number: before + 1, status: 'delivered', requests: 1 }]);
  });
});

describe('sweep', () => {
  it('picks up a request whose fast path never ran: commit, release, notify ok, live ok', async () => {
    const r = await requested('Sópurinn');
    expect((await deliveryOf(r.requestId)).status).toBe('pending');

    await sweep(fast);

    const d = await deliveryOf(r.requestId);
    expect(d).toMatchObject({ status: 'committed', notify_status: 'ok', notify_attempts: 1, live_status: 'ok' });
    expect(d.release_id).not.toBeNull();
  });

  // M3-02: the schedule is kept by the database at the worker's clock; the tests move that clock
  // (the functions' p_now) instead of waiting.
  it('retries a failed notification when its next attempt is due (1 minute later), then confirms live', async () => {
    const r = await requested('Endurtekning');
    const t0 = Date.now();
    webhookStatus = 500;
    try {
      await processAndDeliver(r.requestId, { ...fast, now: () => t0 });
    } finally {
      webhookStatus = null;
    }
    expect(await deliveryOf(r.requestId)).toMatchObject({
      status: 'committed',
      notify_status: 'failed',
      notify_attempts: 1,
      live_status: 'pending',
      last_error: { code: 'notify_failed', status: 500 },
    });
    expect(await scheduleOf(r.requestId)).toEqual({ first_failed_at: t0, next_attempt_at: t0 + MINUTE });

    // Not due yet: a sweep 30 seconds later leaves it alone.
    const before = webhooks().length;
    await sweep({ ...fast, now: () => t0 + 30_000 });
    expect(await deliveryOf(r.requestId)).toMatchObject({ notify_status: 'failed', notify_attempts: 1 });
    expect(webhooks().length).toBe(before);

    await sweep({ ...fast, now: () => t0 + MINUTE });

    expect(await deliveryOf(r.requestId)).toMatchObject({ notify_status: 'ok', notify_attempts: 2, live_status: 'ok', last_error: null });
    expect(await scheduleOf(r.requestId)).toEqual({ first_failed_at: t0, next_attempt_at: null });
  });

  // M3-03: a missed live check is retried on the same schedule: the sweep notifies the site again
  // and runs the full live check.
  it('a site serving a stale pointer for the first check is not_confirmed, then retried 1 minute later and live ok', async () => {
    const r = await requested('Gamall vísir');
    const t0 = Date.now();
    // The first check: the site acknowledges the webhook but keeps rendering the previous pointer's
    // bundle (a stale current.json), through the notification and the §7.4 resend.
    revalidates = false;
    try {
      await processAndDeliver(r.requestId, { ...miss, now: () => t0 });
    } finally {
      revalidates = true;
    }
    expect(await deliveryOf(r.requestId)).toMatchObject({ notify_status: 'ok', notify_attempts: 1, live_status: 'not_confirmed', last_error: { code: 'live_not_confirmed' } });
    expect(await scheduleOf(r.requestId)).toEqual({ first_failed_at: t0, next_attempt_at: t0 + MINUTE });
    const status = await editor.schema('api').from('publication_status').select('sites_not_confirmed, retries_exhausted, live_retrying').eq('entry_id', r.entryId).single();
    expect(status.data).toEqual({ sites_not_confirmed: 1, retries_exhausted: false, live_retrying: true });

    // Not due 30 seconds later.
    const before = webhooks().length;
    await sweep({ ...fast, now: () => t0 + 30_000 });
    expect(webhooks().length).toBe(before);

    // Due: notified again; the site now reads the current pointer, and the full live check passes.
    await sweep({ ...fast, now: () => t0 + MINUTE });
    const sent = webhooks().slice(before);
    expect(sent).toHaveLength(1);
    const d = await deliveryOf(r.requestId);
    expect(JSON.parse(sent[0]!.body.toString('utf8'))).toEqual({ tenant: 'labak', release: d.number });
    expect(d).toMatchObject({ notify_status: 'ok', notify_attempts: 2, live_status: 'ok', last_error: null });
    expect(await scheduleOf(r.requestId)).toEqual({ first_failed_at: t0, next_attempt_at: null });
    expect(news().find((e) => e.id === r.entryId)).toBeDefined();
    const after = await editor.schema('api').from('publication_status').select('sites_live_ok, site_count, live_retrying').eq('entry_id', r.entryId).single();
    expect(after.data).toEqual({ sites_live_ok: 1, site_count: 1, live_retrying: false });
  });

  it('a newer delivered release stops the retries of an older not_confirmed one', async () => {
    const older = await requested('Eldri útgáfa');
    const t0 = Date.now();
    revalidates = false;
    try {
      await processAndDeliver(older.requestId, { ...miss, now: () => t0 });
    } finally {
      revalidates = true;
    }
    expect(await deliveryOf(older.requestId)).toMatchObject({ live_status: 'not_confirmed', notify_attempts: 1 });
    expect((await scheduleOf(older.requestId)).next_attempt_at).toBe(t0 + MINUTE);

    // A newer publish is delivered and confirmed before the older one's retry is due.
    const newer = await requested('Nýrri útgáfa');
    await processAndDeliver(newer.requestId, { ...fast, now: () => t0 + 10_000 });
    const n = await deliveryOf(newer.requestId);
    expect(n).toMatchObject({ live_status: 'ok' });
    expect(n.number).toBeGreaterThan((await deliveryOf(older.requestId)).number);

    // The older release's retry is due, but it is superseded: the sweep does not notify for it.
    const before = webhooks().length;
    await sweep({ ...fast, now: () => t0 + MINUTE });
    expect(webhooks().length).toBe(before);
    expect(await deliveryOf(older.requestId)).toMatchObject({ live_status: 'not_confirmed', notify_attempts: 1 });
    const status = await editor.schema('api').from('publication_status').select('live_retrying').eq('entry_id', older.entryId).single();
    expect(status.data).toEqual({ live_retrying: false });
  });

  it('a site answering 500 is retried on schedule and marked failed after 24 hours, with one alert and one email', { timeout: 180_000 }, async () => {
    const r = await requested('Sólarhringur');
    const t0 = Date.now();
    const due: number[] = [];
    // M3-04: alert emails go to the local stack's Mailpit through the hosted SMTP code path.
    const adminEmail = `alerts-${randomUUID().slice(0, 8)}@test.local`;
    vi.stubEnv('CMS_ALERT_SMTP_HOST', '127.0.0.1');
    vi.stubEnv('CMS_ALERT_SMTP_PORT', String(stack.ports.smtp));
    vi.stubEnv('CMS_ALERT_EMAIL_FROM', 'cms-alerts@test.local');
    vi.stubEnv('CMS_ALERT_EMAIL_TO', adminEmail);
    webhookStatus = 500;
    try {
      await processAndDeliver(r.requestId, { ...fast, now: () => t0 });
      for (let i = 0; i < 20; i++) {
        const { next_attempt_at: next } = await scheduleOf(r.requestId);
        if (next === null) break;
        due.push((next - t0) / MINUTE);
        const { notify_attempts: attempts } = await deliveryOf(r.requestId);
        // A second before it is due, the sweep does not retry; at its time, it does.
        await sweep({ ...fast, now: () => next - 1_000 });
        expect((await deliveryOf(r.requestId)).notify_attempts).toBe(attempts);
        await sweep({ ...fast, now: () => next });
        expect((await deliveryOf(r.requestId)).notify_attempts).toBe(attempts + 1);
      }
    } finally {
      webhookStatus = null;
    }

    // Attempts at 0, 1, 3, 7 … 1023 minutes and at 24 hours; that failure ends the retries.
    expect(due).toEqual([1, 3, 7, 15, 31, 63, 127, 255, 511, 1023, 1440]);
    const d = await deliveryOf(r.requestId);
    expect(d).toMatchObject({ notify_status: 'failed', notify_attempts: 12, live_status: 'pending', last_error: { code: 'notify_failed', status: 500 } });
    expect(await scheduleOf(r.requestId)).toEqual({ first_failed_at: t0, next_attempt_at: null });
    const alerts = await ownerQuery<{ details: Record<string, unknown> }>(
      'select details from cms.audit_log where action = $1 and details ->> $2 = $3',
      ['system.alert.delivery.retries_exhausted', 'releaseId', d.release_id],
    );
    expect(alerts.map((a) => a.details)).toEqual([expect.objectContaining({ siteId, attempts: 12, code: 'notify_failed', status: 500 })]);

    // Never retried again, even days later; the site now answers, but nothing calls it.
    const before = webhooks().length;
    try {
      await sweep({ ...fast, now: () => t0 + 3 * DAY });
    } finally {
      vi.stubEnv('CMS_ALERT_SMTP_HOST', '');
    }
    expect(await deliveryOf(r.requestId)).toMatchObject({ notify_status: 'failed', notify_attempts: 12 });
    expect(webhooks().length).toBe(before);

    // Exactly one email for this delivery's exhaustion (twelve failed notifications and the later
    // sweep): the tenant, the release and the reason, and no secret or content. Other alerts raised
    // meanwhile (other fixtures' work in the shared database) are other incidents, emailed apart.
    await waitMail(adminEmail, 1);
    await sleep(1_000);
    const all = (await mailsTo(adminEmail)).map((m) => ({ ...m, Text: m.Text.replace(/\r\n/g, '\n') }));
    const mails = all.filter((m) => m.Subject.includes('delivery.retries_exhausted') && m.Text.includes(d.release_id!));
    expect(mails).toHaveLength(1);
    const mail = mails[0]!;
    expect(mail.Subject).toBe(`[Litljómi CMS] delivery.retries_exhausted (tenant ${TENANT.labak})`);
    expect(mail.Text).toContain(`Tenant: ${TENANT.labak}\n`);
    expect(mail.Text).toMatch(new RegExp(`Release: \\d+ \\(${d.release_id}\\)\n`));
    expect(mail.Text).toContain('Reason: notify_failed\n');
    expect(mail.Text).toContain(`siteId: ${siteId}\n`);
    for (const m of all) {
      for (const leaked of [SECRET, 'Sólarhringur', 'Meginmál', 'Inngangur', r.slug]) {
        expect(m.Text).not.toContain(leaked);
        expect(m.Subject).not.toContain(leaked);
      }
    }
  });

  // Plan Task 30 (decision 36.2): a worker killed mid-build no longer blocks the tenant.
  it('fails a stale building release first, then builds the tenant in the same sweep (n+1), notified and live', async () => {
    const stale = await withTx('service', async (w) => (await w.query('select r.id, r.number from api.worker_begin_release($1) as r', [TENANT.labak])).rows[0] as { id: string; number: number });
    await ownerQuery(`update cms.releases set created_at = now() - interval '421 seconds' where id = $1`, [stale.id]);
    const r = await requested('Eftir stöðvun');

    await sweep(fast);

    const [row] = await ownerQuery<{ status: string; error: unknown }>('select status, error from cms.releases where id = $1', [stale.id]);
    expect(row).toEqual({ status: 'failed', error: { code: 'stale_building', maxAgeSeconds: STALE_RELEASE_SECONDS } });
    const alerts = await ownerQuery('select 1 from cms.audit_log where action = $1 and details ->> $2 = $3', ['system.alert.release.stale_failed', 'releaseId', stale.id]);
    expect(alerts).toHaveLength(1);
    const d = await deliveryOf(r.requestId);
    expect(d).toMatchObject({ status: 'committed', number: stale.number + 1, notify_status: 'ok', live_status: 'ok' });
  });
});

// Thread E (spec §7.2 "Housekeeping release", §7.4; migration 20261104160000): a withdrawal whose
// first live check missed keeps M3-03's retry. The housekeeping release waits while the withdrawing
// release D has a site with a retry scheduled, for at most an hour after D's delivery; when the hour
// runs out with the site still unconfirmed, the housekeeping release is built and one alert names
// D and the site. Both kinds of withdrawal: an unpublish, and a publish that replaces the image.
describe('housekeeping hold: a withdrawal whose first live check missed', () => {
  type Kind = 'unpublish' | 'image';
  const SLOW = miss;

  /** Whether the sweep's build selection lists labak at `now` (epoch ms), with its unconfirmed sites. */
  async function labakListed(now: number): Promise<{ listed: boolean; unconfirmed: string[] | null }> {
    const rows = await withTx('service', async (w) =>
      (
        await w.query("select * from api.worker_tenants_to_release_v3($1, '30 seconds', '120 seconds', '60 seconds') where tenant_id = $2", [
          new Date(now).toISOString(),
          TENANT.labak,
        ])
      ).rows,
    );
    return { listed: rows.length > 0, unconfirmed: (rows[0]?.unconfirmed_site_ids as string[] | null | undefined) ?? null };
  }

  const latestRelease = async () =>
    (await ownerQuery<{ id: string; number: number; status: string }>(
      'select id, number, status from cms.releases where tenant_id = $1 order by number desc limit 1',
      [TENANT.labak],
    ))[0]!;

  const linkedRequests = async (releaseId: string) =>
    Number((await ownerQuery<{ n: string }>('select count(*) as n from cms.publish_requests where release_id = $1', [releaseId]))[0]!.n);

  const withdrawalAlerts = (releaseId: string) =>
    ownerQuery<{ details: Record<string, unknown> }>('select details from cms.audit_log where action = $1 and details ->> $2 = $3', [
      'system.alert.delivery.withdrawal_unconfirmed',
      'releaseId',
      releaseId,
    ]);

  /** The public path of the image the entry's published revision references. */
  const publishedImage = async (entryId: string) =>
    (await ownerQuery<{ id: string; public_path: string | null }>(
      `select a.id, a.public_path from cms.assets a
       join cms.revision_refs rr on rr.tenant_id = a.tenant_id and rr.target_asset_id = a.id
       join cms.entries e on e.tenant_id = rr.tenant_id and e.published_rev_id = rr.revision_id
       where e.id = $1`,
      [entryId],
    ))[0]!;

  /** The status of a public object; the local Storage API's missing-object answer is reported as 404. */
  async function statusOf(bucket: 'delivery' | 'media-public', path: string): Promise<number> {
    const res = await fetch(publicUrl(bucket, path));
    if (res.status !== 400) {
      await res.body?.cancel();
      return res.status;
    }
    const body = (await res.json()) as { statusCode?: string; code?: string };
    return body.statusCode === '404' && body.code === 'NoSuchKey' ? 404 : 400;
  }

  /**
   * A published, confirmed news item, then its withdrawal delivered at `t0` to a site that does not
   * revalidate, so the first live check misses (not_confirmed, retry 1 minute later).
   */
  async function missedWithdrawal(kind: Kind, t0: number) {
    const r = await requested(kind === 'unpublish' ? 'Dregin til baka' : 'Mynd skipt út');
    await processAndDeliver(r.requestId, fast);
    expect(await deliveryOf(r.requestId)).toMatchObject({ live_status: 'ok' });
    const image = await publishedImage(r.entryId);
    expect(image.public_path).not.toBeNull();
    revalidates = false;
    let requestId: string;
    try {
      requestId =
        kind === 'unpublish'
          ? await rpc<string>('request_unpublish', { p_entry_id: r.entryId })
          : await rerequested(r.entryId, r.version, 'Ný mynd');
      await processAndDeliver(requestId, { ...SLOW, now: () => t0 });
    } catch (error) {
      revalidates = true;
      throw error;
    }
    const d = await deliveryOf(requestId);
    expect(d).toMatchObject({ notify_status: 'ok', notify_attempts: 1, live_status: 'not_confirmed', last_error: { code: 'live_not_confirmed' } });
    expect(await scheduleOf(requestId)).toEqual({ first_failed_at: t0, next_attempt_at: t0 + MINUTE });
    const withdrawing = await latestRelease();
    expect(withdrawing).toMatchObject({ status: 'delivered', number: d.number });
    return { entryId: r.entryId, slug: r.slug, requestId, release: withdrawing, image: image.public_path! };
  }

  for (const kind of ['unpublish', 'image'] as const) {
    it(`${kind}: the housekeeping release waits, the retry runs and confirms, then the housekeeping release is built`, async () => {
      const t0 = Date.now();
      const w = await missedWithdrawal(kind, t0);
      try {
        // Held: without the hold, labak was listed at once and the next sweep superseded the delivery.
        expect(await labakListed(t0 + 30_000)).toEqual({ listed: false, unconfirmed: null });

        // The retry is due: the site is notified again, now reloads, and the full live check passes.
        revalidates = true;
        const before = webhooks().length;
        await sweep({ ...fast, now: () => t0 + MINUTE });
        expect(webhooks().length - before).toBe(1);
        expect(await deliveryOf(w.requestId)).toMatchObject({ notify_attempts: 2, live_status: 'ok', last_error: null });
        expect(await latestRelease()).toMatchObject({ id: w.release.id });
        const status = await editor.schema('api').from('publication_status').select('sites_live_ok, site_count, live_retrying').eq('entry_id', w.entryId).single();
        expect(status.data).toEqual({ sites_live_ok: 1, site_count: 1, live_retrying: false });
        if (kind === 'unpublish') expect(news().some((e) => e.id === w.entryId)).toBe(false);

        // Settled: the next sweep builds the housekeeping release, with nothing to alert.
        expect(await labakListed(t0 + MINUTE + 1_000)).toEqual({ listed: true, unconfirmed: null });
        await sweep({ ...fast, now: () => t0 + MINUTE + 1_000 });
        const h = await latestRelease();
        expect(h).toMatchObject({ status: 'delivered', number: w.release.number + 1 });
        expect(await linkedRequests(h.id)).toBe(0);
        expect(await withdrawalAlerts(w.release.id)).toEqual([]);
      } finally {
        revalidates = true;
        rendered = await loadBundle();
      }
    });

    it(`${kind}: a miss lasting past the hour builds the housekeeping release, alerts once, and the withdrawn image still leaves`, async () => {
      const t0 = Date.now();
      const w = await missedWithdrawal(kind, t0);
      revalidates = false;
      try {
        // Within the hour the retries keep running and missing; nothing supersedes the release.
        await sweep({ ...SLOW, now: () => t0 + 59 * MINUTE });
        expect(await deliveryOf(w.requestId)).toMatchObject({ notify_attempts: 2, live_status: 'not_confirmed' });
        expect(await latestRelease()).toMatchObject({ id: w.release.id });
        expect((await labakListed(t0 + 59 * MINUTE)).listed).toBe(false);

        // An hour after the delivery (recorded a few seconds after t0) the hold ends: listed,
        // naming the unconfirmed site.
        const hourLater = t0 + 60 * MINUTE + 30_000;
        expect(await labakListed(hourLater)).toEqual({ listed: true, unconfirmed: [siteId] });
        await sweep({ ...SLOW, now: () => hourLater });
        const h = await latestRelease();
        expect(h).toMatchObject({ status: 'delivered', number: w.release.number + 1 });
        expect(await linkedRequests(h.id)).toBe(0);
        const alerts = await withdrawalAlerts(w.release.id);
        expect(alerts.map((a) => a.details)).toEqual([
          { tenantId: TENANT.labak, releaseId: w.release.id, number: w.release.number, siteId },
        ]);
        // The withdrawal is superseded but still not confirmed, and no second alert. An unpublish
        // stays checked (W1): the view reads the hour from the database's real clock, and the
        // release was really delivered seconds ago, so it still shows the retry; past the hour it
        // shows "not confirmed" (112_withdrawal_confirmation). An image replacement is not
        // re-checked once superseded.
        const status = await editor.schema('api').from('publication_status').select('sites_not_confirmed, live_retrying').eq('entry_id', w.entryId).single();
        expect(status.data).toEqual({ sites_not_confirmed: 1, live_retrying: kind === 'unpublish' });
        await sweep({ ...SLOW, now: () => t0 + 62 * MINUTE });
        expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
        expect((await latestRelease()).id).toBe(h.id);
      } finally {
        revalidates = true;
        rendered = await loadBundle();
      }

      // The tenant never publishes again; an hour after the housekeeping release, the withdrawn
      // image leaves public storage (about two hours after the withdrawal).
      const db = createAdminClient();
      const later = new Date(Date.now() + 61 * MINUTE);
      for (let i = 0; i < 100 && (await removeExpiredReleaseFiles(db, { now: () => later })).releaseIds.length > 0; i++);
      expect(await statusOf('media-public', w.image)).toBe(404);
      expect(await statusOf('delivery', `labak/releases/${w.release.number}.json`)).toBe(200);
    });
  }

  // W1 (spec §5.6, §7.2, §7.4; migration 20261104180000): the withdrawal is checked again after its
  // release is superseded, from the checks its delivery stored, on the same schedule.
  describe('an unconfirmed withdrawal after its release is superseded (W1)', () => {
    /** What the editor sees for the entry. */
    const panel = async (entryId: string) => {
      const { data, error } = await editor.schema('api').from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('entry_id', entryId).single();
      if (error) throw new Error(error.message);
      return { row: data as unknown as PublicationStatusRow, label: displayState(data as unknown as PublicationStatusRow).label };
    };
    const d_rows = async (releaseId: string, now: number) =>
      withTx('service', async (w) =>
        (await w.query('select site_id, notify_release_number, bundle_path, withdrawal from api.worker_deliveries_to_retry($1) where release_id = $2', [new Date(now).toISOString(), releaseId])).rows,
      );
    /** A stale copy of the withdrawn entry's own page, which the site keeps serving. */
    const keepPage = (w: { entryId: string; slug: string }) =>
      stalePages.set(`/frettir/${w.slug}`, html(releaseMeta(1), `<article>${entryMarker(w.entryId, 'gamalt')}<h1>Gamalt</h1></article>`));

    /** Another news item published and confirmed at `at`: a release that supersedes the withdrawal's. */
    async function supersede(at: number, title = 'Önnur frétt'): Promise<{ id: string; number: number }> {
      const other = await requested(title);
      await processAndDeliver(other.requestId, { ...fast, now: () => at });
      const d = await deliveryOf(other.requestId);
      expect(d).toMatchObject({ status: 'committed', live_status: 'ok' });
      return { id: d.release_id!, number: d.number };
    }

    const cleanup = async () => {
      revalidates = true;
      stalePages.clear();
      rendered = await loadBundle();
    };

    it('1. a miss, then the hour ends, then housekeeping, then confirmation: "Tekið af vef"; housekeeping and cleanup at their usual times', async () => {
      const t0 = Date.now();
      const w = await missedWithdrawal('unpublish', t0);
      revalidates = false;
      try {
        // 7. The hold and the housekeeping release keep their times.
        expect((await labakListed(t0 + 59 * MINUTE)).listed).toBe(false);
        const hourLater = t0 + 60 * MINUTE + 30_000;
        expect(await labakListed(hourLater)).toEqual({ listed: true, unconfirmed: [siteId] });
        await sweep({ ...SLOW, now: () => hourLater });
        const h = await latestRelease();
        expect(h).toMatchObject({ status: 'delivered', number: w.release.number + 1 });
        expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
        expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);

        // Superseded, D's delivery is still checked when its next attempt is due; the site now
        // reloads, so the entry is confirmed gone.
        revalidates = true;
        const [row] = await d_rows(w.release.id, t0 + 3 * 60 * MINUTE);
        expect(row).toMatchObject({ site_id: siteId, notify_release_number: h.number, bundle_path: null });
        const before = webhooks().length;
        await sweep({ ...fast, now: () => t0 + 3 * 60 * MINUTE });
        expect(webhooks().slice(before).map((r) => JSON.parse(r.body.toString()).release)).toContain(h.number);
        expect(await deliveryOf(w.requestId)).toMatchObject({ live_status: 'ok', last_error: null });
        expect((await panel(w.entryId)).label).toBe(t.publish.removed);
        expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
        // Nothing more is checked or built.
        expect(await d_rows(w.release.id, t0 + 5 * 60 * MINUTE)).toEqual([]);
        expect((await latestRelease()).id).toBe(h.id);

        // 7. Cleanup: the release before D leaves an hour after H, not sooner.
        const db = createAdminClient();
        const claimed: string[] = [];
        const at = (n: number) => new Date(Date.now() + n * MINUTE);
        for (let i = 0; i < 100; i++) {
          const { releaseIds } = await removeExpiredReleaseFiles(db, { now: () => at(55) });
          if (releaseIds.length === 0) break;
          claimed.push(...releaseIds);
        }
        expect(claimed).not.toContain(w.release.id);
        const [beforeD] = await ownerQuery<{ id: string }>('select id from cms.releases where tenant_id = $1 and number = $2', [TENANT.labak, w.release.number - 1]);
        expect(claimed).not.toContain(beforeD!.id);
        for (let i = 0; i < 100 && (await removeExpiredReleaseFiles(db, { now: () => at(61) })).releaseIds.length > 0; i++);
        const [cleaned] = await ownerQuery<{ cleaned_at: Date | null }>('select cleaned_at from cms.releases where id = $1', [beforeD!.id]);
        expect(cleaned!.cleaned_at).not.toBeNull();
      } finally {
        await cleanup();
      }
    });

    /** A withdrawal that missed, superseded during the hold by a committed request, its own page left stale on the site. */
    async function supersededDuringHold(t0: number) {
      const w = await missedWithdrawal('unpublish', t0);
      keepPage(w);
      revalidates = true;
      const newer = await supersede(t0 + 5 * MINUTE);
      expect(newer.number).toBe(w.release.number + 1);
      return { ...w, newer };
    }

    it('2. a request committed during the hold: the withdrawal is still checked, and one alert when it never confirms', async () => {
      const t0 = Date.now();
      try {
        const w = await supersededDuringHold(t0);
        expect((await labakListed(t0 + 6 * MINUTE)).listed).toBe(false);

        // Due within the hour: checked (the site is told about the newer release), still there, no alert.
        const before = webhooks().length;
        await sweep({ ...SLOW, now: () => t0 + 10 * MINUTE });
        expect(webhooks().slice(before).map((r) => JSON.parse(r.body.toString()))).toContainEqual({ tenant: 'labak', release: w.newer.number });
        expect(await deliveryOf(w.requestId)).toMatchObject({ notify_attempts: 2, live_status: 'not_confirmed' });
        expect(await withdrawalAlerts(w.release.id)).toEqual([]);
        expect((await panel(w.entryId)).row).toMatchObject({ live_retrying: true });

        // The hour ends: listed at once, checked, still there: exactly one alert.
        await sweep({ ...SLOW, now: () => t0 + 61 * MINUTE });
        const alerts = await withdrawalAlerts(w.release.id);
        expect(alerts.map((a) => a.details)).toEqual([{ tenantId: TENANT.labak, releaseId: w.release.id, number: w.release.number, siteId }]);
        await sweep({ ...SLOW, now: () => t0 + 63 * MINUTE });
        await sweep({ ...SLOW, now: () => t0 + 4 * 60 * MINUTE });
        expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
        expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);
        // Nothing withdrawn came back, and the live release is still the newer one.
        expect((await latestRelease()).id).toBe(w.newer.id);
        expect(news().some((e) => e.id === w.entryId)).toBe(false);
      } finally {
        await cleanup();
      }
    });

    it('3. publishing the entry again stops the checks at once and raises no alert', async () => {
      const t0 = Date.now();
      try {
        const w = await missedWithdrawal('unpublish', t0);
        revalidates = true;
        const [{ version }] = (await ownerQuery<{ version: number }>('select version from cms.drafts where entry_id = $1', [w.entryId])) as [{ version: number }];
        const again = await rerequested(w.entryId, version, 'Birt aftur');
        await processAndDeliver(again, { ...fast, now: () => t0 + 5 * MINUTE });
        expect(await deliveryOf(again)).toMatchObject({ status: 'committed', live_status: 'ok' });

        expect(await d_rows(w.release.id, t0 + 10 * MINUTE)).toEqual([]);
        expect(await d_rows(w.release.id, t0 + 2 * 60 * MINUTE)).toEqual([]);
        const attempts = (await deliveryOf(w.requestId)).notify_attempts;
        await sweep({ ...fast, now: () => t0 + 61 * MINUTE });
        expect((await deliveryOf(w.requestId)).notify_attempts).toBe(attempts);
        expect(await withdrawalAlerts(w.release.id)).toEqual([]);
        expect((await panel(w.entryId)).label).toBe(t.publish.live);
      } finally {
        await cleanup();
      }
    });

    it('4. retries running out: the delivery fails for the editor, with the one alert, and is never checked again', { timeout: 120_000 }, async () => {
      const t0 = Date.now();
      try {
        const w = await supersededDuringHold(t0);
        await sweep({ ...SLOW, now: () => t0 + 61 * MINUTE });
        expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
        await sweep({ ...SLOW, now: () => t0 + DAY + 5 * MINUTE });
        expect(await scheduleOf(w.requestId)).toMatchObject({ next_attempt_at: null });
        const { row, label } = await panel(w.entryId);
        expect(row.retries_exhausted).toBe(true);
        expect(label).toBe(t.publish.deliveryFailed);
        expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
        const exhausted = await ownerQuery('select 1 from cms.audit_log where action = $1 and details ->> $2 = $3', ['system.alert.delivery.retries_exhausted', 'releaseId', w.release.id]);
        expect(exhausted).toEqual([]);
        const before = webhooks().length;
        expect(await d_rows(w.release.id, t0 + 3 * DAY)).toEqual([]);
        await sweep({ ...SLOW, now: () => t0 + 3 * DAY });
        expect(webhooks().length).toBe(before);
      } finally {
        await cleanup();
      }
    });

    it('5. two sites, one confirmed and one not: only the unconfirmed one is checked again', async () => {
      const t0 = Date.now();
      // A second site that always revalidates, so it confirms the withdrawal at once.
      let second: Bundle | null = await loadBundle();
      const other = await startFakeSite();
      other.handler = async (req) => {
        if (req.method === 'POST' && req.path === '/api/cms/revalidate') {
          second = await loadBundle();
          return { status: 200, html: '{}' };
        }
        const items = second?.entries['news'] ?? [];
        const listed = req.path === '/' ? items : labakNewsPage(items, req.path);
        if (listed) return { status: 200, html: html(releaseMeta(second?.release ?? 0), listed.map((e) => entryMarker(e.id, e.contentHash)).join('')) };
        const slug = /^\/frettir\/([a-z0-9-]+)$/.exec(req.path)?.[1];
        const e = slug ? items.find((x) => x.slug === slug) : undefined;
        return e ? { status: 200, html: html(releaseMeta(second!.release), entryMarker(e.id, e.contentHash)) } : { status: 404, html: '' };
      };
      const { data: otherId, error } = await secretClient()
        .schema('api')
        .rpc('admin_create_site', { p_tenant_id: TENANT.labak, p_base_url: other.origin, p_revalidate_url: `${other.origin}/api/cms/revalidate`, p_preview_url: null, p_webhook_secret: 'annar-vefur' });
      if (error) throw new Error(error.message);
      try {
        const w = await supersededDuringHold(t0);
        const [confirmed] = await ownerQuery<{ live_status: string }>('select live_status from cms.site_deliveries where release_id = $1 and site_id = $2', [w.release.id, otherId]);
        expect(confirmed!.live_status).toBe('ok');
        expect((await d_rows(w.release.id, t0 + 10 * MINUTE)).map((r) => r.site_id)).toEqual([siteId]);
        expect((await panel(w.entryId)).row).toMatchObject({ site_count: 2, sites_live_ok: 1 });

        stalePages.clear();
        const otherBefore = other.requests.length;
        await sweep({ ...fast, now: () => t0 + 10 * MINUTE });
        // The withdrawn entry's page; the newer article's may get its proof's second look (proof-checks.ts).
        const again = other.requests.slice(otherBefore).map((r) => r.path);
        expect(again).not.toContain(`/frettir/${w.slug}`);
        // Its list page may be a later one: the articles share a day, so their ids decide the order.
        for (const path of again.filter((p) => p.startsWith('/frettir/') && !p.startsWith('/frettir/sida/'))) {
          expect(Object.values(second!.entries).flat().map((e) => `/frettir/${e.slug}`)).toContain(path);
        }
        expect((await panel(w.entryId)).row).toMatchObject({ site_count: 2, sites_live_ok: 2 });
        expect((await panel(w.entryId)).label).toBe(t.publish.removed);
      } finally {
        await ownerQuery('update cms.sites set active = false where id = $1', [otherId]);
        await other.close();
        await cleanup();
      }
    });

    it('6. the first check after the old bundles were removed still runs, from the stored paths', async () => {
      const t0 = Date.now();
      try {
        const w = await supersededDuringHold(t0);
        await supersede(t0 + 6 * MINUTE, 'Þriðja frétt');
        // Retention removes the release before D and D itself (an hour after the newer releases).
        const db = createAdminClient();
        const later = new Date(Date.now() + 61 * MINUTE);
        for (let i = 0; i < 100 && (await removeExpiredReleaseFiles(db, { now: () => later })).releaseIds.length > 0; i++);
        expect(await statusOf('delivery', `labak/releases/${w.release.number}.json`)).toBe(404);
        expect(await statusOf('delivery', `labak/releases/${w.release.number - 1}.json`)).toBe(404);

        stalePages.clear();
        await sweep({ ...fast, now: () => t0 + 10 * MINUTE });
        expect(await deliveryOf(w.requestId)).toMatchObject({ live_status: 'ok' });
        expect((await panel(w.entryId)).label).toBe(t.publish.removed);
      } finally {
        await cleanup();
      }
    });

    /** The admin client with its RPCs passed through `wrap` (Storage and the rest as they are). */
    const interceptRpc = (wrap: (fn: string, args: Record<string, unknown>, call: () => unknown) => unknown) => {
      const admin = createAdminClient();
      return new Proxy(admin, {
        get: (target, key) =>
          key === 'rpc' ? (fn: string, args: Record<string, unknown>) => wrap(fn, args, () => target.rpc(fn as never, args as never)) : Reflect.get(target, key),
      });
    };

    // M5-01, finding 1: a second unpublish must not end the first one's checks, nor be confirmed
    // with nothing checked.
    describe('a repeat unpublish (M5-01)', () => {
      const draftVersion = async (entryId: string) =>
        (await ownerQuery<{ version: number }>('select version from cms.drafts where entry_id = $1', [entryId]))[0]!.version;

      it('7. from a stale panel: refused, the status unchanged, still checked, and "Tekið af vef" only after a check passed', async () => {
        const t0 = Date.now();
        try {
          const w = await supersededDuringHold(t0);
          const before = await panel(w.entryId);
          const requests = async () => (await ownerQuery('select id from cms.publish_requests where entry_id = $1', [w.entryId])).length;
          const count = await requests();

          const { error } = await editor.schema('api').rpc('request_unpublish', { p_entry_id: w.entryId });

          expect(error).toMatchObject({ code: 'P0001', message: 'not_published' });
          expect(await requests()).toBe(count);
          expect(await panel(w.entryId)).toEqual(before);
          expect(await d_rows(w.release.id, t0 + 10 * MINUTE)).toHaveLength(1);

          await sweep({ ...SLOW, now: () => t0 + 10 * MINUTE });
          expect(await deliveryOf(w.requestId)).toMatchObject({ live_status: 'not_confirmed' });
          expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);

          stalePages.clear();
          await sweep({ ...fast, now: () => t0 + 20 * MINUTE });
          expect((await panel(w.entryId)).label).toBe(t.publish.removed);
        } finally {
          await cleanup();
        }
      });

      it('8. two requests accepted before either ran: the repeat ends superseded in no release, stops nothing, and hides nothing', async () => {
        const t0 = Date.now();
        try {
          const r = await requested('Tvisvar tekin af vef');
          await processAndDeliver(r.requestId, fast);
          revalidates = false;
          const first = await rpc<string>('request_unpublish', { p_entry_id: r.entryId });
          const repeat = await rpc<string>('request_unpublish', { p_entry_id: r.entryId });
          await processAndDeliver(first, { ...SLOW, now: () => t0 });
          const withdrawing = await latestRelease();
          keepPage(r);
          revalidates = true;

          await processAndDeliver(repeat, { ...fast, now: () => t0 + 2 * MINUTE });

          expect(await deliveryOf(repeat)).toMatchObject({ status: 'superseded', release_id: null });
          expect((await latestRelease()).id).toBe(withdrawing.id);
          // The editor sees the first unpublish's state; the repeat's "nothing was done" is never stored.
          expect(await panel(r.entryId)).toMatchObject({ label: t.publish.notConfirmedRetrying, row: { request_id: first, latest_request_id: repeat } });
          // A later release links nothing of it, and the first unpublish is still checked.
          const newer = await supersede(t0 + 3 * MINUTE);
          expect(await linkedRequests(newer.id)).toBe(1);
          expect(await d_rows(withdrawing.id, t0 + 10 * MINUTE)).toHaveLength(1);
          await sweep({ ...SLOW, now: () => t0 + 10 * MINUTE });
          expect(await panel(r.entryId)).toMatchObject({ label: t.publish.notConfirmedRetrying, row: { request_id: first } });
          expect(await deliveryOf(first)).toMatchObject({ live_status: 'not_confirmed' });

          stalePages.clear();
          await sweep({ ...fast, now: () => t0 + 20 * MINUTE });
          expect(await panel(r.entryId)).toMatchObject({ label: t.publish.removed, row: { request_id: first } });
        } finally {
          await cleanup();
        }
      });

      // Review item 1: withdrawal outranks a publish in flight, whichever the worker reaches first.
      describe('an unpublish accepted during an in-flight publish', () => {
        it('13. the unpublish first: it commits, the publish ends superseded, and the entry never reaches the site', async () => {
          const t0 = Date.now();
          try {
            const r = await requested('Í flugi');
            const u = await rpc<string>('request_unpublish', { p_entry_id: r.entryId });
            await ownerQuery(`update cms.releases set created_at = now() - interval '1 hour' where tenant_id = $1 and status = 'failed'`, [TENANT.labak]);

            await processAndDeliver(u, { ...fast, now: () => t0 });
            await processAndDeliver(r.requestId, { ...fast, now: () => t0 });

            expect(await deliveryOf(u)).toMatchObject({ status: 'committed', live_status: 'ok' });
            expect(await deliveryOf(r.requestId)).toMatchObject({ status: 'superseded', release_id: null });
            expect((await ownerQuery('select 1 from cms.entries where id = $1 and published_rev_id is null', [r.entryId])).length).toBe(1);
            expect(news().some((e) => e.id === r.entryId)).toBe(false);
            expect((await panel(r.entryId)).row.request_id).toBe(u);
          } finally {
            await cleanup();
          }
        });

        it('14. the publish first: both end superseded, and the editor is told the publish was cancelled', async () => {
          const t0 = Date.now();
          try {
            const r = await requested('Í flugi, fyrst');
            const u = await rpc<string>('request_unpublish', { p_entry_id: r.entryId });

            await processAndDeliver(r.requestId, { ...fast, now: () => t0 });
            await processAndDeliver(u, { ...fast, now: () => t0 });

            expect(await deliveryOf(r.requestId)).toMatchObject({ status: 'superseded', release_id: null });
            expect(await deliveryOf(u)).toMatchObject({ status: 'superseded', release_id: null });
            expect((await ownerQuery('select 1 from cms.entries where id = $1 and published_rev_id is null', [r.entryId])).length).toBe(1);
            expect(await panel(r.entryId)).toMatchObject({ label: t.publish.cancelled, row: { request_id: r.requestId, latest_request_id: u } });
          } finally {
            await cleanup();
          }
        });

        it('15. after a missed withdrawal: the commit moves the latest committed request, so the checks stop; the new delivery alerts, unconfirmed', async () => {
          const t0 = Date.now();
          try {
            const w = await missedWithdrawal('unpublish', t0);
            keepPage(w);
            revalidates = true;
            const again = await rerequested(w.entryId, await draftVersion(w.entryId), 'Í flugi aftur');
            const u = await rpc<string>('request_unpublish', { p_entry_id: w.entryId });
            await processAndDeliver(u, { ...SLOW, now: () => t0 + 2 * MINUTE });
            await processAndDeliver(again, { ...fast, now: () => t0 + 2 * MINUTE });

            expect(await deliveryOf(again)).toMatchObject({ status: 'superseded' });
            const d = await deliveryOf(u);
            expect(d).toMatchObject({ status: 'committed', live_status: 'not_confirmed', last_error: { withdrawals: [{ entryId: w.entryId, unchecked: true }] } });
            expect(await d_rows(w.release.id, t0 + 10 * MINUTE)).toEqual([]);
            expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);

            await sweep({ ...SLOW, now: () => t0 + 66 * MINUTE });
            expect(await withdrawalAlerts(d.release_id!)).toHaveLength(1);
            expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);
          } finally {
            await cleanup();
          }
        });

        it('17. after a missed withdrawal, the publish first: both end superseded, and the first unpublish stays shown and checked', async () => {
          const t0 = Date.now();
          try {
            const w = await missedWithdrawal('unpublish', t0);
            keepPage(w);
            revalidates = true;
            const again = await rerequested(w.entryId, await draftVersion(w.entryId), 'Í flugi aftur');
            const u = await rpc<string>('request_unpublish', { p_entry_id: w.entryId });

            await processAndDeliver(again, { ...fast, now: () => t0 + 2 * MINUTE });
            await processAndDeliver(u, { ...fast, now: () => t0 + 2 * MINUTE });

            expect(await deliveryOf(again)).toMatchObject({ status: 'superseded', release_id: null });
            expect(await deliveryOf(u)).toMatchObject({ status: 'superseded', release_id: null });
            expect(await panel(w.entryId)).toMatchObject({ label: t.publish.notConfirmedRetrying, row: { request_id: w.requestId, latest_request_id: u } });

            await supersede(t0 + 3 * MINUTE);
            expect(await d_rows(w.release.id, t0 + 10 * MINUTE)).toHaveLength(1);
            stalePages.clear();
            await sweep({ ...fast, now: () => t0 + 10 * MINUTE });
            expect(await panel(w.entryId)).toMatchObject({ label: t.publish.removed, row: { request_id: w.requestId } });
          } finally {
            await cleanup();
          }
        });
      });

      it('9. a publish and an unpublish coalesced into one build after a missed withdrawal stay unconfirmed, and alert', async () => {
        const t0 = Date.now();
        try {
          const w = await missedWithdrawal('unpublish', t0);
          keepPage(w);
          revalidates = true;
          const again = await rerequested(w.entryId, await draftVersion(w.entryId), 'Birt aftur í bili');
          expect((await processRequestById(again)).status).toBe('committed');
          const withdrawn = await rpc<string>('request_unpublish', { p_entry_id: w.entryId });
          expect((await processRequestById(withdrawn)).status).toBe('committed');

          expect((await deliverTenant(TENANT.labak, { ...missWithReason, now: () => t0 + 5 * MINUTE })).status).toBe('delivered');

          const coalesced = await deliveryOf(withdrawn);
          expect(coalesced).toMatchObject({ live_status: 'not_confirmed', last_error: { code: 'live_not_confirmed', failures: [{ entryId: w.entryId, reason: 'withdrawal_unchecked' }] } });
          expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);

          // Retried while it is the latest release: the same answer, never confirmed.
          await sweep({ ...SLOW, now: () => t0 + 7 * MINUTE });
          expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);
          // The hold ends unconfirmed: one alert, and the housekeeping release does not confirm it.
          await sweep({ ...SLOW, now: () => t0 + 66 * MINUTE });
          expect(await withdrawalAlerts(coalesced.release_id!)).toHaveLength(1);
          await sweep({ ...SLOW, now: () => t0 + 68 * MINUTE });
          expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);
        } finally {
          await cleanup();
        }
      });

      it('10. a failed release whose pointer was written: an entry only it held stays unconfirmed once withdrawn', async () => {
        const t0 = Date.now();
        try {
          // The bundle and the pointer are written; finishing the release fails.
          const r = await requested('Í misheppnaðri útgáfu');
          expect((await processRequestById(r.requestId)).status).toBe('committed');
          const refuseDelivered = interceptRpc((fn, args, call) =>
            fn === 'worker_finish_release' && args.p_status === 'delivered' ? { data: null, error: { code: 'XX000', message: 'finish failed' } } : call(),
          );
          const failed = await buildRelease(TENANT.labak, { db: refuseDelivered });
          expect(failed.status).toBe('failed');
          const pointer = (await loadBundle())!;
          expect(pointer.release).toBe(failed.number);
          expect(pointer.entries['news']?.some((e) => e.id === r.entryId)).toBe(true);
          // The site regenerated from that pointer, and keeps the page.
          keepPage(r);

          const withdrawn = await rpc<string>('request_unpublish', { p_entry_id: r.entryId });
          expect((await processRequestById(withdrawn)).status).toBe('committed');
          expect((await deliverTenant(TENANT.labak, { ...missWithReason, now: () => t0 })).status).toBe('delivered');

          expect(await deliveryOf(withdrawn)).toMatchObject({ live_status: 'not_confirmed', last_error: { failures: [{ entryId: r.entryId, reason: 'withdrawal_unchecked' }] } });
          expect((await panel(r.entryId)).label).not.toBe(t.publish.removed);
        } finally {
          await cleanup();
        }
      });

      // Review item 3: nothing can check it, so it alerts as a withdrawal once, then stops.
      it('16. a withdrawal that cannot be checked, superseded during the hold: one alert, no further run, never confirmed', async () => {
        const t0 = Date.now();
        try {
          const w = await missedWithdrawal('unpublish', t0);
          revalidates = true;
          const again = await rerequested(w.entryId, await draftVersion(w.entryId), 'Birt aftur í bili');
          expect((await processRequestById(again)).status).toBe('committed');
          const withdrawn = await rpc<string>('request_unpublish', { p_entry_id: w.entryId });
          expect((await processRequestById(withdrawn)).status).toBe('committed');
          expect((await deliverTenant(TENANT.labak, { ...SLOW, now: () => t0 + 5 * MINUTE })).status).toBe('delivered');
          const d = await deliveryOf(withdrawn);
          expect(d).toMatchObject({ live_status: 'not_confirmed', last_error: { withdrawals: [{ entryId: w.entryId, unchecked: true }], withdrawals_others: true } });
          await supersede(t0 + 6 * MINUTE);

          await sweep({ ...fast, now: () => t0 + 66 * MINUTE });
          expect(await withdrawalAlerts(d.release_id!)).toHaveLength(1);

          const before = webhooks().length;
          expect(await d_rows(d.release_id!, t0 + 2 * 60 * MINUTE)).toEqual([]);
          await sweep({ ...fast, now: () => t0 + 2 * 60 * MINUTE });
          expect(webhooks().length).toBe(before);
          expect(await withdrawalAlerts(d.release_id!)).toHaveLength(1);
          // The view reads the real clock: the hour after the release has ended by any alert.
          await ownerQuery(`update cms.releases set delivered_at = delivered_at - interval '2 hours' where id = $1`, [d.release_id]);
          expect((await panel(w.entryId)).label).toBe(t.publish.notConfirmed);
        } finally {
          await cleanup();
        }
      });

      // §7.4: confirmed with nothing to check only when no delivered release ever held the entry.
      describe('a publish and an unpublish coalesced into one build', () => {
        const coalesced = async (entryId: string, publishRequest: string, t0: number) => {
          expect((await processRequestById(publishRequest)).status).toBe('committed');
          const withdrawn = await rpc<string>('request_unpublish', { p_entry_id: entryId });
          expect((await processRequestById(withdrawn)).status).toBe('committed');
          expect((await deliverTenant(TENANT.labak, { ...SLOW, now: () => t0 })).status).toBe('delivered');
          return deliveryOf(withdrawn);
        };

        it('11. no delivered release ever held the entry: confirmed with nothing to check, and no alert', async () => {
          const t0 = Date.now();
          try {
            // Failed builds of earlier tests are older than this entry, not within a build's 420 s of it
            // (a publish that close to one counts as delivered: worker_entry_was_delivered).
            await ownerQuery(`update cms.releases set created_at = now() - interval '1 hour' where tenant_id = $1 and status = 'failed'`, [TENANT.labak]);
            const r = await requested('Aldrei á vef');
            const d = await coalesced(r.entryId, r.requestId, t0);
            expect(d).toMatchObject({ notify_status: 'ok', live_status: 'ok', last_error: null });
            expect((await panel(r.entryId)).label).toBe(t.publish.removed);
            await sweep({ ...fast, now: () => t0 + 61 * MINUTE });
            expect(await withdrawalAlerts(d.release_id!)).toEqual([]);
            expect((await panel(r.entryId)).label).toBe(t.publish.removed);
          } finally {
            await cleanup();
          }
        });

        it('12. a delivered release held the entry: unconfirmed, even on a site with nothing left to find', async () => {
          const t0 = Date.now();
          try {
            const r = await requested('Var á vef');
            await processAndDeliver(r.requestId, fast);
            const first = await rpc<string>('request_unpublish', { p_entry_id: r.entryId });
            await processAndDeliver(first, fast);
            expect(await deliveryOf(first)).toMatchObject({ live_status: 'ok' });
            await supersede(Date.now(), 'Þriðja frétt');

            const again = await rerequested(r.entryId, await draftVersion(r.entryId), 'Aftur í bili');
            const d = await coalesced(r.entryId, again, t0);

            expect(d).toMatchObject({ live_status: 'not_confirmed', last_error: { failures: [{ entryId: r.entryId, reason: 'withdrawal_unchecked' }] } });
            expect((await panel(r.entryId)).label).not.toBe(t.publish.removed);
          } finally {
            await cleanup();
          }
        });
      });
    });

    // M5-01, finding 2: the run is killed after the release was delivered. Killed in the poll: the
    // poll's pause rejects. Killed in the live window: the run's last record never reaches the database.
    describe('a run killed before it recorded the live check (M5-01)', () => {
      type Window = 'pointer poll' | 'CDN wait after notifying' | 'live window';
      // Phase 1b: in the 'pointer poll' window the origin route names no release (a delivery in
      // today's order: killed before any notification); in 'CDN wait after notifying' it names the
      // release, so the site was notified at once and the run is killed waiting for the CDN.
      const originNotFresh = () => {
        let t = Date.now();
        return { fetch: (async () => new Response('{}')) as unknown as typeof fetch, now: () => (t += 1_000), sleep: async () => {} };
      };

      async function killedRun(window: Window, t0: number) {
        const r = await requested('Keyrsla stöðvuð');
        await processAndDeliver(r.requestId, fast);
        expect(await deliveryOf(r.requestId)).toMatchObject({ live_status: 'ok' });
        const requestId = await rpc<string>('request_unpublish', { p_entry_id: r.entryId });
        expect((await processRequestById(requestId)).status).toBe('committed');
        keepPage(r);
        const killed = new Error('killed');
        if (window !== 'live window') {
          const stale = async () => new Response('{}');
          const run = deliverTenant(TENANT.labak, {
            ...SLOW,
            now: () => t0,
            pointer: { fetch: stale as unknown as typeof fetch, sleep: async () => Promise.reject(killed) },
            ...(window === 'pointer poll' ? { origin: originNotFresh() } : {}),
          });
          await expect(run).rejects.toBe(killed);
        } else {
          const db = interceptRpc((fn, args, call) =>
            fn === 'worker_record_delivery' && args.p_live_status !== null ? { data: null, error: { code: 'XX000', message: 'killed' } } : call(),
          );
          await deliverTenant(TENANT.labak, { ...SLOW, db, now: () => t0 });
        }
        const d = await deliveryOf(requestId);
        expect(d).toMatchObject({ live_status: 'pending', notify_status: window === 'pointer poll' ? 'pending' : 'ok', last_error: { withdrawals: [{ entryId: r.entryId }] } });
        expect((await panel(r.entryId)).label).not.toBe(t.publish.removed);
        return { entryId: r.entryId, slug: r.slug, requestId, release: { id: d.release_id!, number: d.number } };
      }

      it('a withdrawal that cannot be checked, killed in the pointer poll and superseded: one alert after the hour', { timeout: 60_000 }, async () => {
        const t0 = Date.now();
        try {
          const w = await missedWithdrawal('unpublish', t0);
          revalidates = true;
          const again = await rerequested(w.entryId, (await ownerQuery<{ version: number }>('select version from cms.drafts where entry_id = $1', [w.entryId]))[0]!.version, 'Aftur');
          expect((await processRequestById(again)).status).toBe('committed');
          const withdrawn = await rpc<string>('request_unpublish', { p_entry_id: w.entryId });
          expect((await processRequestById(withdrawn)).status).toBe('committed');
          const killed = new Error('killed');
          const run = deliverTenant(TENANT.labak, {
            ...SLOW,
            now: () => t0,
            pointer: { fetch: (async () => new Response('{}')) as unknown as typeof fetch, sleep: async () => Promise.reject(killed) },
            origin: originNotFresh(),
          });
          await expect(run).rejects.toBe(killed);
          const d = await deliveryOf(withdrawn);
          expect(d).toMatchObject({ notify_status: 'pending', last_error: { withdrawals: [{ entryId: w.entryId, unchecked: true }] } });

          await supersede(t0 + MINUTE);
          await sweep({ ...fast, now: () => t0 + 61 * MINUTE });
          expect(await withdrawalAlerts(d.release_id!)).toHaveLength(1);
          expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);
        } finally {
          await cleanup();
        }
      });

      // Review item 4: killed runs record no miss, so only the stored bound ends them.
      it('a run killed every time ends when the 24 hours run out, with one alert', { timeout: 60_000 }, async () => {
        const t0 = Date.now();
        try {
          const w = await killedRun('pointer poll', t0);
          await supersede(t0 + MINUTE);
          const before = webhooks().length;

          await sweep({ ...fast, now: () => t0 + DAY + MINUTE });

          expect(webhooks().length).toBe(before);
          expect(await scheduleOf(w.requestId)).toEqual({ first_failed_at: t0, next_attempt_at: null });
          expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
          expect((await panel(w.entryId)).label).toBe(t.publish.deliveryFailed);
          expect(await d_rows(w.release.id, t0 + 2 * DAY)).toEqual([]);
        } finally {
          await cleanup();
        }
      });

      for (const window of ['pointer poll', 'CDN wait after notifying', 'live window'] as const) {
        it(`${window}, superseded: the withdrawal is left alone while the run can be alive, then checked, alerted once, and confirmed`, { timeout: 60_000 }, async () => {
          const t0 = Date.now();
          try {
            const w = await killedRun(window, t0);
            await supersede(t0 + MINUTE);
            expect(await d_rows(w.release.id, t0 + 2 * MINUTE)).toEqual([]);

            await sweep({ ...SLOW, now: () => t0 + 6 * MINUTE });
            expect(await deliveryOf(w.requestId)).toMatchObject({ notify_status: 'ok', live_status: 'not_confirmed' });
            expect(await withdrawalAlerts(w.release.id)).toEqual([]);

            await sweep({ ...SLOW, now: () => t0 + 61 * MINUTE });
            expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
            expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);

            stalePages.clear();
            await sweep({ ...fast, now: () => t0 + 3 * 60 * MINUTE });
            expect((await panel(w.entryId)).label).toBe(t.publish.removed);
            expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
          } finally {
            await cleanup();
          }
        });

        it(`${window}, still the latest release: retried, then alerted when the hold ends`, { timeout: 60_000 }, async () => {
          const t0 = Date.now();
          try {
            const w = await killedRun(window, t0);
            expect(await d_rows(w.release.id, t0 + 2 * MINUTE)).toEqual([]);
            expect((await labakListed(t0 + 2 * MINUTE)).listed).toBe(false);

            await sweep({ ...SLOW, now: () => t0 + 6 * MINUTE });
            expect(await deliveryOf(w.requestId)).toMatchObject({ notify_status: 'ok', live_status: 'not_confirmed' });

            await sweep({ ...SLOW, now: () => t0 + 61 * MINUTE });
            expect(await withdrawalAlerts(w.release.id)).toHaveLength(1);
            expect((await panel(w.entryId)).label).not.toBe(t.publish.removed);
          } finally {
            await cleanup();
          }
        });
      }
    });
  });
});

describe('a tenant suspended with work in flight (M4-01, review focus 4)', () => {
  const setStatus = async (status: 'active' | 'suspended') => {
    const { error } = await secretClient().schema('api').rpc('admin_set_tenant_status', { p_tenant_id: TENANT.labak, p_status: status });
    if (error) throw new Error(`admin_set_tenant_status: ${error.code} ${error.message}`);
  };
  const currentJson = async () => (await fetch(publicUrl('delivery', 'labak/current.json'), { cache: 'no-store' })).text();
  const releaseCount = async () => (await ownerQuery<{ n: number }>('select count(*)::int as n from cms.releases where tenant_id = $1', [TENANT.labak]))[0]!.n;

  it('refuses the pending request, keeps the last release public, and publishes a new request after reactivation', async () => {
    const pending = await requested('Beiðni í bið við lokun');
    const pointer = await currentJson();
    const releases = await releaseCount();
    const hooks = webhooks().length;

    await setStatus('suspended');
    try {
      await processAndDeliver(pending.requestId, fast);
      await sweep(fast);

      expect(await ownerQuery('select status, error from cms.publish_requests where id = $1', [pending.requestId])).toEqual([{ status: 'rejected', error: { code: 'tenant_inactive' } }]);
      expect(await ownerQuery('select published_rev_id from cms.entries where id = $1', [pending.entryId])).toEqual([{ published_rev_id: null }]);
      expect(await currentJson()).toBe(pointer);
      expect(await releaseCount()).toBe(releases);
      expect(webhooks().length).toBe(hooks);
      expect(news().some((e) => e.id === pending.entryId)).toBe(false);
    } finally {
      await setStatus('active');
    }

    const requestId = await rpc<string>('request_publish', { p_entry_id: pending.entryId, p_expected_draft_version: pending.version });
    await processAndDeliver(requestId, fast);

    expect(await deliveryOf(requestId)).toMatchObject({ status: 'committed', notify_status: 'ok', live_status: 'ok' });
    expect(await currentJson()).not.toBe(pointer);
    expect(news().some((e) => e.id === pending.entryId)).toBe(true);
  });
});
