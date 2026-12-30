// The UI level-up's screenshots: every screen and state of the approved canvas at 375, 768 and 1440
// px wide (full page), saved to the gitignored apps/cms/e2e-screenshots/ as `<name>-<width>.png`.
// Each screen at 375 px must not scroll sideways. Run as `pnpm --filter cms e2e design`.
//
// A state that passes too quickly to catch is held with a route; a state that needs an unusual
// answer gets it from one (`publish-*`: the publish panel's status read is answered with a row of
// api.publication_status, so all of §7.4's states can be shown without breaking anything).
//
// Three screens are not reached here: "Vefur óvirkur" (no seeded user belongs to a suspended tenant),
// the switch-account question (auth.spec.ts covers it, through a second sign-in), and the error page
// (nothing fails on demand). The empty entry list needs a database with no news entries: after
// `pnpm db:reset` it is the first thing shot here.
//
// The tenant overview's states (`home-overview-*`) are read on the server, where a route cannot
// reach. Its populated view is the demo tenant, published for real; the others are a fixture tenant
// on the local database, and the failed read is a real one: SELECT on api.publication_status is
// revoked from editors, on the local database only, and granted back in a `finally` (the seed heals
// a run killed in between).
//
// Every request is to a loopback address (support/test.ts aborts the rest). Besides the PNG files,
// the only things written are the local database's rows, through support/console-admin.ts.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, Route } from '@playwright/test';
import { DRAFT_OUTDATED } from '@litljomi/cms-schema/src/upcast.ts';
import { t } from '../src/i18n/is';
import { deriveBand, isSingular, summarizeStatus, type OverviewStatusRow } from '../src/editor/overview';
import { arrangePages, cleanPages, grantStatusRead, resetAdmin, retireSingleton, revokeStatusRead, setDemoSiteActive, supersedePublish } from './support/console-admin';
import { ensureDemoSite, newDemoEvent } from './support/demo-release';
import { createEvent, createNews } from './support/editor';
import { DEMO_SITE_URL } from './support/demo-site';
import { apiRows, editorHeadersOf } from './support/editor-api';
import { CMS_URL, requireLoopback, SUPABASE_URL } from './support/local';
import { PERSONA_EMAILS } from './support/personas';
import { openHistory, openVersion, RESTORED, unpublishFromBar } from './support/entry-bar';
import { rugbraud } from './support/pictures';
import { sessionState } from './support/session';
import { signIn, submitSignIn } from './support/sign-in';
import { expect, newLoopbackContext, test } from './support/test';
import { totp } from './support/totp';

const SHOTS = join(import.meta.dirname, '..', 'e2e-screenshots');
const WIDTHS = [375, 768, 1440] as const;
const SAVED = { timeout: 10_000 };
const CONFIRMED = { timeout: 150_000 };
const TITLE = 'Titill';
const state = (page: Page) => page.getByTestId('publish-state');

/** Saves `<name>-<width>.png` (full page) at each width; at 375 px the page must not scroll sideways. */
async function shoot(page: Page, name: string, widths: readonly number[] = WIDTHS): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    // Let fonts and the layout settle after the resize.
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (width === 375) {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${name} scrolls sideways at 375 px`).toBeLessThanOrEqual(0);
    }
    await page.screenshot({ path: join(SHOTS, `${name}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

/** Holds the next server action POSTs to the current page until the returned function is called. */
async function holdActions(page: Page): Promise<() => void> {
  let release = () => undefined as void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(page.url(), async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await released;
    await route.fallback().catch(() => undefined);
  });
  return release;
}

/** Fails every server action POST to the current page. */
const failActions = (page: Page) =>
  page.route(page.url(), (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));

// Sign-in: nobody is signed in.
test.describe('sign-in', () => {
  test('sign-in and confirm', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.login.title);
    // The self-hosted fonts must load before there is a session (the proxy must not redirect them).
    await page.evaluate(() => document.fonts.ready);
    const fontsLoaded = await page.evaluate(() => [document.fonts.check('16px "Geist"'), document.fonts.check('800 16px "Bricolage Grotesque"')]);
    expect(fontsLoaded, 'Geist and the wordmark\'s Bricolage Grotesque loaded signed out').toEqual([true, true]);
    // A face loads when something uses it, and the sign-in page has no monospace text.
    const faces = await page.evaluate(() => [...document.fonts].filter((f) => f.family.replaceAll('"', '') !== 'Geist Mono').map((f) => f.status));
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.every((s) => s === 'loaded'), `font faces: ${faces.join(',')}`).toBe(true);
    await shoot(page, 'login');

    // A refused sign-in: the neutral message.
    await submitSignIn(page, PERSONA_EMAILS.editor_demo, 'not-the-password');
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.login.failed);
    await shoot(page, 'login-failed');

    // Auth's rate limit, which local Auth never applies: its answer is replaced with a 429.
    await page.route(
      (url) => url.pathname === '/auth/v1/token',
      async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        // Auth's own headers (CORS above all), without the length of its own body.
        const headers = Object.fromEntries(Object.entries((await route.fetch()).headers()).filter(([name]) => name !== 'content-length'));
        await route.fulfill({ status: 429, headers, json: { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' } });
      },
    );
    await submitSignIn(page, PERSONA_EMAILS.editor_demo, 'not-the-password');
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.login.rateLimited);
    await shoot(page, 'login-rate-limited');
    await page.unrouteAll();

    await page.goto('/login?error=link');
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.login.linkInvalid);
    await shoot(page, 'login-link-invalid');

    await page.goto('/login?emailChange=waiting');
    await expect(page.getByText(t.login.emailChangeWaiting)).toBeVisible();
    await shoot(page, 'login-email-change-waiting');

    // The confirm page: one button. A made-up hash, never pressed.
    await page.goto(`/auth/confirm?token_hash=${'0'.repeat(56)}&type=recovery`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.confirm.title);
    await expect(page.getByRole('button', { name: t.confirm.submit })).toBeVisible();
    await shoot(page, 'confirm');

    await page.goto(`/auth/confirm?token_hash=${'0'.repeat(56)}&type=email_change`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.confirm.emailChangeTitle);
    await shoot(page, 'confirm-email-change');
  });

  test('a user with no tenant', async ({ page }) => {
    // The seeded outsider belongs to no tenant, so the page shows its empty state (a user with
    // exactly one tenant goes straight past it).
    await signIn(page, 'outsider@test.local');
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.tenants.title);
    await expect(page.getByText(t.tenants.none)).toBeVisible();
    await shoot(page, 'no-tenant');
  });
});

test.describe('labak: shell, list and news form', () => {
  test.use({ storageState: sessionState('editor_labak') });

  test('tenant home, drawer, not found and the confirm page signed in', async ({ page }) => {
    await page.goto('/t/labak');
    // The start page's h1 is the seeded tenant name (tests/integration/src/seed.ts); the greeting is under it.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Landssamband bakarameistara');
    await expect(page.locator('.home-greet')).toHaveText(/^(Góðan daginn|Gott kvöld|Gaman að sjá þig)\.$/);
    await shoot(page, 'tenant-home');

    for (const width of [375, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.getByRole('button', { name: t.app.menu }).click();
      await expect(page.getByRole('button', { name: t.app.closeMenu })).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(SHOTS, `drawer-open-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: t.app.closeMenu })).toBeHidden();
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    await page.goto('/t/finnst-ekki');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.notFound.title);
    await shoot(page, 'not-found');

    await page.goto(`/auth/confirm?token_hash=${'0'.repeat(56)}&type=recovery`);
    await expect(page.getByText(t.confirm.signedIn)).toBeVisible();
    await shoot(page, 'confirm-signed-in');
  });

  test('entry list: empty, rows, filters, creating, create failed', async ({ page }) => {
    await page.goto('/t/labak/news');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fréttir');
    if (await page.getByText(t.entries.empty).isVisible()) await shoot(page, 'list-empty');

    await createNews(page);
    await page.getByLabel(TITLE).fill('Nýtt sýningarár hefst');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

    await page.goto('/t/labak/news');
    await expect(page.getByRole('table')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const time = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector('time.num')!);
      return [style.fontFamily, style.fontVariantNumeric];
    });
    expect(time[0], 'the list\'s times are in Geist').toContain('Geist');
    expect(time[1]).toBe('tabular-nums');
    await shoot(page, 'list');

    // `/` jumps to the search box; Esc leaves it.
    await page.keyboard.press('/');
    await expect(page.getByLabel(t.entries.filter.search)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByLabel(t.entries.filter.search)).not.toBeFocused();

    await page.goto('/t/labak/news?status=draft');
    await expect(page.getByRole('link', { name: t.entries.filter.clear })).toBeVisible();
    await shoot(page, 'list-filtered');

    await page.goto('/t/labak/news?q=finnst-alls-ekki');
    await expect(page.getByText(t.entries.filter.none)).toBeVisible();
    await shoot(page, 'list-no-match');

    // A new entry: nothing is made yet; then a save that fails, which is said where every failed save is.
    await page.goto('/t/labak/news');
    await page.getByRole('link', { name: 'Ný frétt' }).click();
    await page.waitForURL(/\/_new\?n=/);
    await expect(page.getByTestId('not-made')).toBeVisible();
    await shoot(page, 'form-new');
    await failActions(page);
    await page.getByLabel(TITLE).fill('Óvistuð frétt');
    await expect(page.getByRole('alert').filter({ hasText: t.editor.error })).toBeVisible(SAVED);
    await shoot(page, 'form-new-failed');
  });

  test('the news form: rich text, link, saving, save failed, copy restored', async ({ page }) => {
    await createNews(page);
    await page.getByLabel(TITLE).fill('Nýtt sýningarár hefst');
    await page.getByLabel('Inngangur').fill('Vetrardagskráin er kynnt.');
    await page.getByRole('textbox', { name: 'Meginmál' }).click();
    await page.keyboard.type('Fyrsta sýning vetrarins er í næstu viku.');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await shoot(page, 'form-saved');

    await page.getByRole('button', { name: t.editor.richText.link }).click();
    await expect(page.getByLabel(t.editor.richText.linkUrl)).toBeVisible();
    await shoot(page, 'form-rich-text-link');
    await page.getByRole('button', { name: t.editor.richText.link }).click();

    const release = await holdActions(page);
    await page.getByLabel(TITLE).fill('Nýtt sýningarár hefst, breytt');
    await expect(page.getByRole('status')).toHaveText(t.editor.saving, SAVED);
    await shoot(page, 'form-saving');
    release();
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    await failActions(page);
    await page.getByLabel(TITLE).fill('Nýtt sýningarár hefst, aftur');
    await expect(page.getByRole('alert').filter({ hasText: t.editor.error })).toBeVisible(SAVED);
    await shoot(page, 'form-save-failed');

    // The failed save is still in the tab's copy, so a reload brings it back with the notice.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.reload();
    await expect(page.getByRole('alert').filter({ hasText: t.editor.restoredCopy })).toBeVisible(SAVED);
    await shoot(page, 'form-copy-restored');
  });

  test('conflict: compare, cannot load, signed out', async ({ page, context }) => {
    await createNews(page);
    await page.getByLabel(TITLE).fill('Fyrsti flipi');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

    const second = await context.newPage();
    await second.goto(page.url());
    await second.getByLabel(TITLE).fill('Annar flipi');
    await expect(second.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await second.close();

    await page.getByLabel(TITLE).fill('Fyrsti flipi, meira');
    await expect(page.getByRole('alert').filter({ hasText: t.editor.conflict })).toBeVisible(SAVED);
    await expect(page.getByTestId('conflict-field')).toBeVisible(SAVED);
    await shoot(page, 'form-conflict');

    // The newer version cannot be read: only the save gets through.
    await createNews(page);
    await page.getByLabel(TITLE).fill('Fyrsti flipi');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    const third = await context.newPage();
    await third.goto(page.url());
    await third.getByLabel(TITLE).fill('Annar flipi');
    await expect(third.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await third.close();
    let posts = 0;
    await page.route(page.url(), (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      posts += 1;
      return posts === 1 ? route.fallback() : route.abort();
    });
    await page.getByLabel(TITLE).fill('Fyrsti flipi, meira');
    await expect(page.getByText(t.editor.resolve.loadError)).toBeVisible(SAVED);
    await shoot(page, 'form-conflict-cannot-load');
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // A fresh entry for the signed-out notice: the session ends while the editor is typing.
    await createNews(page);
    await page.getByLabel(TITLE).fill('Fyrir útskráningu');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await context.clearCookies();
    await page.getByLabel(TITLE).fill('Eftir útskráningu');
    await expect(page.getByRole('alert').filter({ hasText: t.editor.signedOut })).toBeVisible(SAVED);
    await shoot(page, 'form-signed-out');
  });

  test('image field, image page and "Enginn vefur tengdur" (labak has no site)', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await createNews(page);
    await page.getByLabel(TITLE).fill('Nýtt brauð í bakaríinu');
    await page.getByLabel('Dagsetning').fill('2026-11-14');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

    // A file of the wrong type: the field's error notice (checked in the browser, before any upload).
    await page.locator('#field-image').setInputFiles({ name: 'texti.txt', mimeType: 'text/plain', buffer: Buffer.from('ekki mynd') });
    await expect(page.getByTestId('field-image-notice')).toHaveText(t.editor.image.type);
    await shoot(page, 'image-field-error');

    // A real image, held on its way up first.
    let release = () => undefined as void;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/storage/v1/**', async (route) => {
      await released;
      await route.fallback().catch(() => undefined);
    });
    await page.locator('#field-image').setInputFiles({ name: 'Rúgbrauð.jpg', mimeType: 'image/jpeg', buffer: rugbraud() });
    await expect(page.getByTestId('field-image-notice')).toHaveText(t.editor.image.uploading, SAVED);
    await shoot(page, 'image-field-uploading');
    release();
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    const preview = page.getByTestId('field-image-preview');
    await expect(preview).toBeVisible(SAVED);
    await expect.poll(() => preview.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0)), SAVED).toBeGreaterThan(0);
    await page.locator('#field-image-alt').fill('Rúgbrauð á borði');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await shoot(page, 'image-field');

    const form = page.url();
    const details = await page.getByRole('link', { name: t.editor.image.details }).getAttribute('href');
    await page.goto(details!);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.asset.title);
    await shoot(page, 'image-page');
    await page.goto(form);

    // Publish in a tenant with no active site: nothing can confirm it, so it ends at "Enginn vefur tengdur".
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(state(page)).toHaveText(t.publish.noSite, CONFIRMED);
    await expect(state(page)).toHaveAttribute('data-tone', 'warning');
    // Stage 6: the site line says it is not confirmed, in the warning's colour (--warn), never an error's.
    await expect(page.getByTestId('pub-site').locator('.pub-mark')).toHaveText(t.publish.controls.notConfirmed);
    await expect(page.getByTestId('pub-site').locator('.pub-mark')).toHaveCSS('color', 'rgb(138, 83, 0)');
    await shoot(page, 'publish-no-site');
  });
});

test.describe('demo: groups, singleton, every field, publishing', () => {
  test.use({ storageState: sessionState('editor_demo') });

  async function newEvent(page: Page, title: string): Promise<void> {
    await createEvent(page);
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Start date').fill('2026-12-01');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  }

  test('tenant home with a group and a singleton, and the singleton opening', async ({ page }) => {
    await page.goto('/t/demo');
    await expect(page.locator('.home-greet')).toHaveText(/^(Góðan daginn|Gott kvöld|Gaman að sjá þig)\.$/);
    await shoot(page, 'tenant-home-groups');

    // The opening step is the first open only: a singleton that has its entry shows the entry's
    // form at this address at once. The demo tenant keeps its entries between runs, so the one an
    // earlier run or spec opened is retired first.
    await retireSingleton('site-info');

    // The failure first: its action is aborted, so nothing is created and the next open is still the first.
    await page.route('**/t/demo/site-info', (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
    await page.goto('/t/demo/site-info');
    await expect(page.getByRole('alert').filter({ hasText: t.singleton.openFailed })).toBeVisible(SAVED);
    await shoot(page, 'singleton-failed');
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    await page.route('**/t/demo/site-info', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await new Promise((resolve) => setTimeout(resolve, 8_000));
      await route.fallback().catch(() => undefined);
    });
    await page.goto('/t/demo/site-info');
    await expect(page.getByRole('status')).toHaveText(t.singleton.opening);
    await shoot(page, 'singleton-opening');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('every field kind, with list items', async ({ page }) => {
    await newEvent(page, 'Opnunarhátíð vorsins');
    // The event has several lists now (Highlights, Videos, Gallery), and the gallery also offers
    // "Bæta við úr safni": the items go into Highlights, the one list this screen first showed.
    const highlights = page.getByRole('group', { name: 'Program' }).getByRole('group', { name: 'Highlights' });
    await highlights.getByRole('button', { name: t.editor.list.add, exact: true }).click();
    await highlights.getByRole('button', { name: t.editor.list.add, exact: true }).click();
    await page.getByLabel('Capacity').fill('ekki tala');
    await expect(page.getByText(t.editor.number.invalid)).toBeVisible();
    await shoot(page, 'form-all-fields');
  });

  test('publishing for real, with history', async ({ page }) => {
    test.setTimeout(20 * 60_000);
    await ensureDemoSite(page);
    await newEvent(page, `Opnunarhátíð vorsins með tónlist og veitingum fyrir alla fjölskylduna ${Date.now()}`);
    await shoot(page, 'form-never-published');

    // In progress: the status read is held back so the "Í birtingu…" state stays on screen.
    await page.route('**/rest/v1/publication_status*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 8_000));
      // fallback, not continue: the context's loopback guard (support/test.ts) still applies.
      await route.fallback().catch(() => undefined);
    });
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(state(page)).toHaveText(t.publish.inProgress);
    await shoot(page, 'form-in-progress');
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
    await expect(state(page)).toHaveAttribute('data-tone', 'ok');
    await shoot(page, 'form-live');

    // A second publication, so there is an older one to restore.
    await page.getByLabel('Location').fill('Reykjavík');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    const revisions = page.getByTestId('revision');
    await expect
      .poll(async () => {
        await page.reload();
        await expect(state(page)).toBeVisible();
        await openHistory(page);
        return revisions.count();
      }, CONFIRMED)
      .toBe(2);
    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
    await shoot(page, 'history');

    const restore = (await openVersion(page, revisions.nth(1))).getByRole('button', { name: t.editor.history.restore });
    await expect(restore).toBeVisible();
    await shoot(page, 'history-version');
    await restore.click();
    await expect(page.getByText(RESTORED)).toBeVisible(SAVED);
    await shoot(page, 'form-restored');

    await unpublishFromBar(page);
    await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
    await expect(state(page)).toHaveAttribute('data-tone', 'neutral');
    await expect(state(page).locator('[class*="animate-pulse"]')).toHaveCount(0);
    await shoot(page, 'form-removed');
  });

  test('a publish error', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await createEvent(page);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(state(page)).toContainText(t.publish.invalid, CONFIRMED);
    await shoot(page, 'form-publish-error');
  });

  test('an outdated draft', async ({ page }) => {
    const statusRead = page.waitForRequest((r) => r.url().startsWith(`${SUPABASE_URL}/rest/v1/publication_status`));
    await createEvent(page);
    const editor = await editorHeadersOf(await statusRead);
    const [tenant] = await apiRows<{ id: string }>(editor, 'my_tenants?select=id&slug=eq.demo');
    const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
      const response = await fetch(requireLoopback(`${SUPABASE_URL}/rest/v1/rpc/${fn}`), {
        method: 'POST',
        headers: { ...editor, 'content-type': 'application/json', 'content-profile': 'api' },
        body: JSON.stringify(args),
        redirect: 'error',
      });
      return (await response.json()) as T;
    };
    const id = await call<string>('create_entry', { p_tenant_id: tenant!.id, p_type: 'notice', p_slug: null });
    await call('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: { heading: 'Eldra uppkast' }, p_schema_version: 1, p_title: 'Eldra uppkast', p_sort_at: null });
    await page.goto(`/t/demo/notice/${id}`);
    await expect(page.getByRole('alert').filter({ hasText: t.editor.outdated.title })).toBeVisible();
    await shoot(page, 'form-outdated');
  });

  test('every publish status (§7.4), from a status row', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await newEvent(page, 'Staða birtingar');
    const url = page.url();
    const delivered = {
      request_id: 'r1',
      tenant_id: 't1',
      entry_id: 'e1',
      action: 'publish',
      status: 'committed',
      error: null,
      requested_at: '2026-11-05T12:00:00Z',
      release_number: 1,
      release_status: 'delivered',
      omitted: false,
      missing_assets: null,
      site_count: 1,
      sites_notified: 1,
      sites_live_ok: 0,
      sites_not_confirmed: 0,
      retries_exhausted: false,
      live_retrying: false,
      latest_request_id: 'r1',
      latest_action: 'publish',
      nothing_checked: false,
      sites_check_pending: 0,
      sites_check_unconfirmed: 0,
    };
    const out = { action: 'unpublish', latest_action: 'unpublish' };
    const rows: Array<[name: string, label: string, row: Record<string, unknown>]> = [
      ['requested', t.publish.inProgress, { status: 'pending' }],
      ['waiting', t.publish.revalidated, {}],
      ['live', t.publish.live, { sites_live_ok: 1 }],
      ['removed', t.publish.removed, { ...out, sites_live_ok: 1 }],
      ['retrying', t.publish.notConfirmedRetrying, { sites_not_confirmed: 1, live_retrying: true }],
      ['retrying-unpublish', t.publish.notConfirmedRetrying, { ...out, sites_not_confirmed: 1, live_retrying: true }],
      ['not-confirmed', t.publish.notConfirmed, { sites_not_confirmed: 1 }],
      ['not-confirmed-unpublish', t.publish.notConfirmed, { ...out, sites_not_confirmed: 1 }],
      // Published before the site was connected: its check there pending, then run out.
      ['check-pending', t.publish.checkPending, { sites_notified: 0, sites_not_confirmed: 1, sites_check_pending: 1 }],
      ['check-final', t.publish.checkFinal, { sites_notified: 0, sites_not_confirmed: 1, sites_check_unconfirmed: 1 }],
      ['delivery-failed', t.publish.deliveryFailed, { retries_exhausted: true }],
      ['invalid-fields', t.publish.invalid, { status: 'failed_validation', error: { issues: [{ path: ['title'] }, { path: ['startDate'] }] } }],
      ['invalid-generic', t.publish.invalid, { status: 'failed_validation', error: {} }],
      ['missing-image', t.publish.invalid, { status: 'failed_validation', error: { code: 'asset_missing' }, missing_assets: ['mynd.jpg'] }],
      ['outdated', t.publish.invalid, { status: 'failed_validation', error: { code: DRAFT_OUTDATED } }],
      ['superseded', t.publish.superseded, { status: 'superseded' }],
      ['cancelled', t.publish.cancelled, { status: 'superseded', latest_action: 'unpublish' }],
      ['rejected', t.publish.rejected, { status: 'rejected' }],
      ['failed', t.publish.failed, { status: 'failed' }],
    ];
    for (const [name, label, row] of rows) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.route('**/rest/v1/publication_status*', (route: Route) => {
        const headers = {
          'access-control-allow-origin': CMS_URL,
          'access-control-allow-credentials': 'true',
          'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*',
          'access-control-allow-methods': 'GET, OPTIONS',
        };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify([{ ...delivered, ...row }]) });
      });
      await page.goto(url);
      await expect(state(page), name).toContainText(label, SAVED);
      await shoot(page, `publish-${name}`);
    }
  });
});

// A manually ordered list (demo's partners): the order column and the moves, no date column.
test.describe('the ordered list', () => {
  test.use({ storageState: sessionState('editor_demo') });

  test('two partners, in the site\'s order', async ({ page }) => {
    for (const name of ['Alfa', 'Beta']) {
      await page.goto('/t/demo/partner');
      await page.getByRole('link', { name: 'New partner' }).click();
      await page.waitForURL(/\/_new\?n=/);
      await page.getByLabel('Name').fill(`${name} ${Date.now()}`);
      await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    }
    await page.goto('/t/demo/partner');
    await expect(page.locator('table.entry-table.ordered tbody tr').first()).toBeVisible();
    await shoot(page, 'list-ordered');
  });
});

test.describe('the tenant overview', () => {
  test.use({ storageState: sessionState('editor_demo') });

  // I.2 (Einar, 2026-12-18): the band's sentence is the status line under the greeting, its dot green
  // only for the tag; what waits is the „Bíður þín" card, the unfinished drafts after it.
  const status = (page: Page) => page.locator('.home-status');
  const tag = (page: Page) => page.locator('.home-dot-live');
  const lastPublished = (page: Page) => status(page).getByText(t.overview.lastPublished);
  // Scoped to „Bíður þín“: „Breytingar frá síðustu heimsókn“ has its own link of the same name.
  const showAll = (page: Page) => page.locator('.home-work').getByRole('link', { name: t.overview.showAll });
  const draftRows = (page: Page) => page.locator('.home-work-row').filter({ has: page.locator('.home-tag-draft') });
  const viewSite = (page: Page) => page.getByRole('link', { name: new RegExp(`^${t.overview.viewSite}: `) });
  const waitingRows = (page: Page) => page.locator('.home-work-row').filter({ hasNot: page.locator('.home-tag-draft') });
  const clear = (page: Page) => page.locator('.home-work').getByRole('link', { name: t.overview.showFewer });
  /** The lines of „Virkni“ (decision 111.5): each a link, or a button that opens to its entries. */
  const activity = (page: Page) => page.locator('.home-activity');
  const activityLines = (page: Page) => activity(page).locator('[data-line] > :is(a, button, div)');

  /** Waits until „Sýna eldri“ has answered: lines were added, as many as it says, or the record had ended. */
  async function expectAdded(page: Page, before: number): Promise<number> {
    const end = activity(page).getByText(t.home.olderNone);
    await expect(activity(page).getByRole('status').filter({ hasText: /bætt/ }).or(end).first()).toBeAttached();
    const count = await activityLines(page).count();
    if (count === before) await expect(end).toBeFocused();
    else await expect(activity(page).getByRole('status')).toHaveText((isSingular(count - before) ? t.home.olderAddedOne : t.home.olderAddedMany).replace('{n}', String(count - before)));
    return count;
  }

  /** Every link and button of the start page at phone width: 44 px or taller. */
  async function expectTapTargets(page: Page): Promise<void> {
    await page.setViewportSize({ width: 375, height: 900 });
    // The layout height (offsetHeight), not a transformed box. A start-page line with one action is itself
    // the link on a phone (its ::before covers the line), so there what a finger hits is measured: the
    // link's own words are not its target.
    const short = await page.locator('main a, main button').evaluateAll((els) =>
      els
        .filter((el) => {
          if ((el as HTMLElement).offsetHeight >= 44) return false;
          if (!el.matches('.home-line-one .home-go')) return true;
          el.scrollIntoView({ block: 'center' });
          const line = el.closest('li')!.getBoundingClientRect();
          const middle = line.top + line.height / 2;
          return ![line.left + 1, line.left + line.width / 2, line.right - 1].every((x) => [middle - 21.5, middle, middle + 21.5].every((y) => el.contains(document.elementFromPoint(x, y))));
        })
        .map((el) => el.textContent),
    );
    expect(short, 'tap targets under 44 px').toEqual([]);
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  test('populated, and the waiting entries', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await ensureDemoSite(page);
    const statusRead = page.waitForRequest((r) => r.url().startsWith(`${SUPABASE_URL}/rest/v1/publication_status`));
    // Long enough to wrap in its row at 375 px.
    const title = `Yfirlit opnunarhátíðar vorsins með tónlist og veitingum fyrir alla fjölskylduna ${Date.now()}`;
    await newDemoEvent(page, title);
    const editor = await editorHeadersOf(await statusRead);
    await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
    await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
    // Published, then edited: a change that waits.
    await page.getByLabel('Location').fill('Reykjavík');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

    // The demo tenant keeps what earlier specs left, so what the band must say comes from the rows.
    // Computed with production `deriveBand`, so this checks the wiring; overview.test.ts pins the rules.
    const rows = await apiRows<OverviewStatusRow>(editor, 'publication_status');
    const changed = await apiRows<{ id: string }>(editor, 'entry_list?select=id&status=eq.changed');
    const abandoned = await apiRows<{ id: string }>(editor, 'entry_list?select=id&archived_at=not.is.null&first_published_at=is.null');
    const expected = deriveBand({
      site: { ok: true, value: { url: DEMO_SITE_URL } },
      changed: { ok: true, value: changed.map((row) => row.id) },
      status: { ok: true, value: summarizeStatus(rows, new Set(abandoned.map((row) => row.id))) },
      published: null,
      currentlyPublished: null,
    });
    expect(expected.viewChanges).toBe(true);

    await page.goto('/t/demo');
    await expect(status(page)).toHaveText(expected.heading);
    // Something waits, so the dot is the waiting one whatever the tag.
    await expect(tag(page)).toHaveCount(0);
    await expect(page.locator('.home-dot-wait')).toHaveCount(1);
    await expect(viewSite(page)).toHaveAttribute('href', DEMO_SITE_URL);
    // The waiting entries are listed right there, up to four; „Sýna allar" when more wait, or more drafts
    // than the two shown (what else it may be for, notes and stale types, home-view.test.tsx holds).
    const n = Number(expected.heading.match(/^\d+/)?.[0]);
    expect(n, 'n in the band heading').toBeGreaterThan(0);
    await expect(waitingRows(page)).toHaveCount(Math.min(n, 4));
    if (n > 4) await expect(showAll(page)).toHaveCount(1);
    else if ((await draftRows(page).count()) < 2) await expect(showAll(page)).toHaveCount(0);
    // The edited event is published and its change saved, so it waits. „Virkni“ leaves out the save of what
    // the page lists above it, and only that: the publication is there, the newest of its line, and proven.
    // With more than four waiting the event may be among those not listed, and then its save is there too.
    const listed = waitingRows(page).filter({ hasText: title });
    if (n <= 4) await expect(listed).toHaveCount(1);
    const published = activityLines(page).filter({ hasText: `${t.home.you} ${t.home.verbs.published.you}` }).filter({ hasText: title });
    await expect(published).toHaveCount(1);
    await expect(activityLines(page).filter({ hasText: `${t.home.you} ${t.home.verbs.saved.you}` }).filter({ hasText: title })).toHaveCount((await listed.count()) > 0 ? 0 : 1);
    await expect(clear(page)).toHaveCount(0);
    await expectTapTargets(page);
    await shoot(page, 'home-overview-populated');

    // „Sýna eldri“ adds older lines in place, says how many, and takes the focus to the first of them. The
    // tenant keeps every run's entries, so there is more than the page opens with, or the end is said.
    const older = activity(page).getByRole('button', { name: t.home.older });
    if (await older.isVisible()) {
      const before = await activityLines(page).count();
      await older.focus();
      await page.keyboard.press('Enter');
      const count = await expectAdded(page, before);
      const focused = await activity(page).evaluate((card) => {
        const at = document.activeElement;
        const line = at?.closest('[data-line]') ?? (at?.matches('h3') ? at.parentElement!.querySelector('[data-line]') : null);
        return line ? [...card.querySelectorAll('[data-line]')].indexOf(line) : -1;
      });
      expect(focused, 'the focus is at the first line added').toBe(count === before ? -1 : before);
      // No day is headed twice.
      const days = await activity(page).getByRole('heading', { level: 3 }).allTextContents();
      expect(new Set(days).size).toBe(days.length);
    } else await expect(activity(page)).toContainText(t.home.olderNone);

    // A line about several entries opens to them, and every row still has a finger's room at phone width.
    const several = activity(page).locator('[data-line] > button').first();
    if ((await several.count()) > 0) {
      await several.click();
      await expect(several).toHaveAttribute('aria-expanded', 'true');
      await expect(activity(page).locator('.home-ev-items a').first()).toBeVisible();
      await page.setViewportSize({ width: 375, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page scrolls sideways at 375 px').toBeLessThanOrEqual(0);
    }
    await expectTapTargets(page);

    // With more than four waiting, „Sýna allar" lists every one, up to the bound of the read.
    // The demo tenant keeps every run's entries, so more than four normally wait.
    if (n > 4) {
      await showAll(page).click();
      await page.waitForURL(/\/t\/demo\?breytingar=1$/);
      await expect(status(page)).toHaveText(expected.heading);
      await expect(clear(page)).toBeVisible();
      await expect(waitingRows(page)).toHaveCount(Math.min(n, 50));
      // `notice` is outside the structure: its rows show the module's label, never the key.
      const notices = waitingRows(page).filter({ has: page.locator('a.home-work-title[href*="/notice/"]') });
      await expect(notices.locator('.home-work-meta')).toHaveText(Array.from({ length: await notices.count() }, () => / · Notice · /));
      await expectTapTargets(page);
      await shoot(page, 'home-overview-changes');

      await clear(page).click();
      await page.waitForURL(/\/t\/demo$/);
      await expect(clear(page)).toHaveCount(0);
    }
  });

  // The states of a tenant with nothing waiting ("up to date", nothing published, nothing on the site)
  // can't be arranged on the demo tenant, which keeps every run's entries: overview.test.ts,
  // tenant-overview.test.ts and the page's test hold them.
  test('a failed status read, and no active site', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await ensureDemoSite(page); // so the tenant has a published entry
    await revokeStatusRead();
    try {
      await page.goto('/t/demo');
      await expect(status(page)).toHaveText(t.publish.statusUnavailable);
      await expect(tag(page)).toHaveCount(0);
      await expect(lastPublished(page)).toHaveCount(0);
      if ((await draftRows(page).count()) < 2) await expect(showAll(page)).toHaveCount(0);
      await expect(waitingRows(page)).toHaveCount(0);
      await expect(viewSite(page)).toBeVisible();
      await expectTapTargets(page);
      await shoot(page, 'home-overview-failed');
    } finally {
      await grantStatusRead();
    }

    await setDemoSiteActive(false);
    try {
      await page.goto('/t/demo');
      await expect(status(page)).toHaveText(t.publish.noSite);
      await expect(tag(page)).toHaveCount(0);
      await expect(lastPublished(page)).toHaveCount(0);
      await expect(viewSite(page)).toHaveCount(0);
      await expectTapTargets(page);
      await shoot(page, 'home-overview-no-site');
    } finally {
      await setDemoSiteActive(true);
    }
  });
});

// The longest message a waiting row can hold, in the tightest row: one with the entry's picture, which
// the demo tenant's types don't show. It wraps in its row, beside a title that keeps its room.
test.describe('the tenant overview, with a picture', () => {
  test.use({ storageState: sessionState('editor_labak') });

  test('a refused publish with the longest message', async ({ page }) => {
    const title = `Uppskeruhátíð félagsins með brauði og kökum ${Date.now()}`;
    const entryId = await createNews(page);
    await page.getByLabel(TITLE).fill(title);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await supersedePublish(entryId);
    // Every entry that waits, since a used database may hold more than the four the page shows first.
    await page.goto('/t/labak?breytingar=1');
    const row = page.locator('.home-work-row').filter({ hasText: title });
    await expect(row.locator('.home-tag')).toHaveText(t.publish.superseded);
    await expect(row.locator('.row-thumb')).toHaveCount(1);
    for (const width of [320, 375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const found = await row.evaluate((li) => {
        const box = (selector: string) => li.querySelector(selector)!.getBoundingClientRect();
        const { scrollWidth, clientWidth } = document.documentElement;
        return { sideways: scrollWidth - clientWidth, past: box('.home-work-meta').right - li.getBoundingClientRect().right, title: box('.home-work-main').width };
      });
      expect(found.sideways, `the page scrolls sideways at ${width} px`).toBeLessThanOrEqual(0);
      expect(found.past, `the message leaves its row at ${width} px`).toBeLessThanOrEqual(0.5);
      expect(found.title, `the title's room at ${width} px`).toBeGreaterThan(100);
    }
    await shoot(page, 'home-overview-refused', [320, ...WIDTHS]);
  });
});

test.describe('console', () => {
  test('enrolment, code, tenants, a tenant, the phone menu', async ({ browser }) => {
    test.setTimeout(5 * 60_000);
    await resetAdmin();
    await arrangePages();
    const context = await newLoopbackContext(browser);
    const page = await context.newPage();
    try {
      await signIn(page, PERSONA_EMAILS.platform_admin);
      await page.goto('/console');
      await expect(page).toHaveURL(`${CMS_URL}/console/mfa`);
      const secret = await page.getByRole('main').locator('code').innerText();
      await shoot(page, 'console-mfa-enrol');

      await page.getByLabel('Six-digit code').fill('000000');
      await page.getByRole('button', { name: 'Verify' }).click();
      await expect(page.getByRole('alert').filter({ hasText: "That code didn't work" })).toBeVisible(SAVED);
      await shoot(page, 'console-mfa-refused');

      await page.getByLabel('Six-digit code').fill(totp(secret));
      await page.getByRole('button', { name: 'Verify' }).click();
      await page.waitForURL(`${CMS_URL}/console`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Console');
      await shoot(page, 'console-tenants');

      await page.setViewportSize({ width: 375, height: 900 });
      await page.locator('.csl-menu summary').click();
      await expect(page.locator('.csl-menu').getByRole('link', { name: 'Tenants' })).toBeVisible();
      await page.screenshot({ path: join(SHOTS, 'console-menu-open-375.png') });
      await page.setViewportSize({ width: 1280, height: 720 });

      await page.goto('/console/t/console-fixture');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Console fixture');
      await shoot(page, 'console-tenant');

      await page.goto('/console/t/console-paused');
      await expect(page.getByText('No requests.')).toBeVisible();
      await shoot(page, 'console-tenant-empty');
    } finally {
      await context.close();
      await cleanPages();
    }
  });
});
