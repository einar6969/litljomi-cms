// SDK 0.5.0 on the real demo site (architecture §7.5; NV-06, WR-05): from a text of the preview to its
// field in the CMS, from one gap to the next, and what a preview says when the site was deployed under it.
//
// The CMS and the site share the host `localhost` here, and so one cookie jar: the CMS clears a draft-mode
// cookie that isn't its own (preview.spec.ts), so it is put back before the site is read again.
import { randomBytes } from 'node:crypto';
import type { BrowserContext, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { temporarySlug } from '../src/lib/preview-pages';
import { ensureDemoSite, START } from './support/demo-release';
import { DEMO_SITE_URL } from './support/demo-site';
import { createEvent } from './support/editor';
import { CMS_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, newLoopbackContext, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const MARKS = /[\u200c\u200d]/;
const ENDED = `${DEMO_SITE_URL}/api/cms/preview?ended=1`;
const bar = (page: Page) => page.getByRole('region', { name: 'Forskoðun' });

/** An event with neither its title nor its video's, and a place and a description. */
async function unfinishedEvent(page: Page) {
  const entryId = await createEvent(page);
  const place = `Gamla gatan ${randomBytes(3).toString('hex')}`;
  await page.getByLabel(START).fill('2026-12-01');
  await page.getByLabel('Location').fill(place);
  await page.getByRole('textbox', { name: 'Description' }).fill('Hús og garður, opið öllum.');
  const videos = page.getByRole('group', { name: 'Program' }).getByRole('group', { name: 'Videos' });
  await videos.getByRole('button', { name: t.editor.list.add }).click();
  await videos.getByRole('textbox', { name: t.editor.video.url, exact: true }).fill('https://youtu.be/dQw4w9WgXcQ');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  return { entryId, place, path: `/events/${temporarySlug(entryId)}` };
}

async function openPreview(page: Page): Promise<{ preview: Page; again: () => Promise<void> }> {
  const opened = page.context().waitForEvent('page');
  await page.getByRole('button', { name: t.preview.openLabel }).click();
  const preview = await opened;
  await preview.waitForURL(`${DEMO_SITE_URL}/events/**`);
  await expect(bar(preview)).toBeVisible();
  const mine = (await page.context().cookies(DEMO_SITE_URL)).filter((c) => c.name === '__prerender_bypass');
  return { preview, again: () => page.context().addCookies(mine) };
}

/** Presses „Breyta“ and gives the CMS tab it opened. */
async function followed(context: BrowserContext, press: () => Promise<void>): Promise<Page> {
  const opened = context.waitForEvent('page');
  await press();
  const cms = await opened;
  await cms.waitForURL(`${CMS_URL}/t/demo/event/**`);
  return cms;
}

test('from a text in the preview to its field in the CMS, by pointer and by keyboard', async ({ page, browserName }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const { entryId, place, path } = await unfinishedEvent(page);
  const { preview, again } = await openPreview(page);
  const edit = (name: string) => preview.getByRole('link', { name: `Breyta: ${name}`, exact: true });

  await test.step('pointing at a text outlines it and offers its field', async () => {
    await preview.getByText(place).hover();
    await expect(edit('Location')).toBeInViewport();
    await expect(edit('Location')).toHaveAttribute('href', `${CMS_URL}/t/demo/event/${entryId}#reitur=location`);
    expect(await edit('Location').getAttribute('rel')).toBe('noopener noreferrer');
    const cms = await followed(page.context(), () => edit('Location').click());
    await expect(cms.getByLabel('Location')).toBeFocused();
    await expect(cms.getByLabel('Location')).toHaveValue(place);
    expect(new URL(cms.url()).hash).toBe('');
    expect(await cms.evaluate(() => window.opener)).toBeNull();
    await cms.close();
  });

  await test.step('Escape puts the control away, and so does leaving the text', async () => {
    await preview.getByText('Hús og garður').hover();
    await expect(edit('Description')).toHaveClass('edit on');
    await preview.keyboard.press('Escape');
    await expect(edit('Description')).toHaveClass('edit');
  });

  await test.step('a finger on a text offers its field until it is put elsewhere', async () => {
    const touch = (text: string) => preview.getByText(text).dispatchEvent('pointerdown', { pointerType: 'touch', bubbles: true });
    await touch(place);
    await expect(edit('Location')).toHaveClass('edit on');
    await touch('2026-12-01');
    await expect(edit('Location')).toHaveClass('edit');
  });

  await test.step('the keyboard reaches each text after the bar, and a rich text gets the caret', async () => {
    await bar(preview).getByRole('link', { name: 'Loka forskoðun' }).focus();
    for (const name of ['Title', 'Location', 'Description']) {
      // Safari goes from link to link with Option+Tab, unless its settings say otherwise.
      await preview.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
      await expect(edit(name)).toBeFocused();
      await expect(edit(name)).toBeInViewport();
    }
    const cms = await followed(page.context(), () => preview.keyboard.press('Enter'));
    await expect(cms.getByRole('textbox', { name: 'Description' })).toBeFocused();
    await cms.close();
  });

  await test.step('a text that is copied there is the editor\'s own words', async () => {
    await preview.getByText(place).selectText();
    await preview.keyboard.press('ControlOrMeta+c');
    expect(await preview.getByText(place).textContent()).toMatch(MARKS);
    await page.bringToFront();
    await page.getByLabel('Location').fill('');
    await page.getByLabel('Location').press('ControlOrMeta+v');
    await expect(page.getByLabel('Location')).toHaveValue(place);
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  });

  await test.step('a link of the site\'s is still a link, though its text is marked', async () => {
    await again();
    await preview.goto(`${DEMO_SITE_URL}/events`);
    await expect(bar(preview)).toBeVisible();
    const link = preview.locator(`a[href="${path}"]`);
    await link.hover();
    await expect(edit('Title')).toHaveClass('edit on');
    await link.click();
    await preview.waitForURL(`${DEMO_SITE_URL}${path}`);
  });
});

test('from one gap to the next, and the way out', async ({ page, browser }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const { path } = await unfinishedEvent(page);
  const { preview, again } = await openPreview(page);
  const said = bar(preview).getByRole('status');

  await expect(said).toHaveText('2 atriði vantar');
  await bar(preview).getByRole('button', { name: 'Sýna það sem vantar' }).click();
  await expect(said).toHaveText('1 af 2: Title');
  await expect(preview.getByRole('heading', { level: 1 })).toBeInViewport();
  const next = bar(preview).getByRole('button', { name: 'Sýna það næsta sem vantar' });
  await next.click();
  await expect(said).toHaveText(`2 af 2: ${t.editor.video.title}`);
  // A place the site may not mark (a video's title): found by its words, and led to like the rest.
  const cms = await followed(page.context(), () => bar(preview).getByRole('link', { name: `Breyta: ${t.editor.video.title}` }).click());
  await expect(cms.getByRole('textbox', { name: t.editor.video.title, exact: true })).toBeFocused();
  await cms.close();

  await test.step('a gap this page does not show is named all the same', async () => {
    await again();
    await preview.goto(`${DEMO_SITE_URL}/events`);
    await bar(preview).getByRole('button', { name: 'Sýna það sem vantar' }).click();
    await expect(said).toHaveText('1 af 2: Title');
    await next.click();
    await expect(said).toContainText('Sést ekki á þessari síðu.');
  });

  await test.step('it works under a strict policy for styles, and takes no room of its own from a phone', async () => {
    await preview.route(`${DEMO_SITE_URL}/events/**`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'; img-src * data:" } });
    });
    const refused: string[] = [];
    preview.on('console', (m) => void (m.type() === 'error' && refused.push(m.text())));
    await preview.setViewportSize({ width: 375, height: 700 });
    await again();
    await preview.goto(`${DEMO_SITE_URL}${path}`);
    await bar(preview).getByRole('button', { name: 'Sýna það sem vantar' }).click();
    // The entry has no title, and is called by its type. Its name stands there on a phone too.
    await expect(bar(preview).getByText('Event', { exact: true })).toBeVisible();
    const box = (await bar(preview).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(367);
    expect(box.y + box.height).toBeLessThanOrEqual(700);
    expect(await preview.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    expect(refused).toEqual([]);
    await preview.unroute(`${DEMO_SITE_URL}/events/**`);
  });

  await test.step('a visitor\'s page has none of it', async () => {
    const other = await newLoopbackContext(browser);
    try {
      const visitor = await other.newPage();
      const scripts: string[] = [];
      visitor.on('response', async (r) => { if (r.url().includes('.js')) scripts.push(await r.text().catch(() => '')); });
      await visitor.goto(`${DEMO_SITE_URL}/events`, { waitUntil: 'networkidle' });
      expect(await visitor.content()).not.toMatch(/data-cms-preview|[\u200c\u200d]{20}/);
      expect(scripts.length).toBeGreaterThan(0);
      expect(scripts.some((script) => script.includes('Sést ekki á þessari síðu'))).toBe(false);
    } finally {
      await other.close();
    }
  });

  await test.step('the way out leaves the preview in every tab', async () => {
    await again();
    await bar(preview).getByRole('link', { name: 'Loka forskoðun' }).click();
    await preview.waitForURL(`${DEMO_SITE_URL}/`);
    expect((await page.context().cookies(DEMO_SITE_URL)).map((c) => c.name).filter((name) => /^(cms-preview|__prerender)/.test(name))).toEqual([]);
    await preview.goto(`${DEMO_SITE_URL}/events`);
    await expect(preview.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(bar(preview)).toHaveCount(0);
  });
});

test('a site deployed under an open preview says that the preview has ended, not what is published', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  await unfinishedEvent(page);
  const { preview, again } = await openPreview(page);
  // A deploy gives Next.js another id for draft mode: the browser's own no longer counts.
  const deploy = async () => {
    // WebKit doesn't write over the server's own cookie.
    await page.context().clearCookies({ name: '__prerender_bypass' });
    await page.context().addCookies([{ name: '__prerender_bypass', value: 'of-the-build-before', url: DEMO_SITE_URL }]);
  };

  await deploy();
  await preview.goto(`${DEMO_SITE_URL}/events`);
  await preview.waitForURL(ENDED);
  await expect(preview.getByRole('heading', { name: 'Forskoðuninni er lokið' })).toBeVisible();

  await test.step('going back does not show the published page either', async () => {
    await preview.goBack();
    await preview.waitForURL(ENDED);
  });

  await test.step('a page the browser had kept from before is read again', async () => {
    await again();
    await preview.goto(`${DEMO_SITE_URL}/events`);
    await expect(bar(preview)).toBeVisible();
    await deploy();
    await page.context().clearCookies({ name: 'cms-preview-open' });
    const read = preview.waitForEvent('load');
    await preview.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await read;
    await expect(bar(preview)).toHaveCount(0);
  });

  await test.step('leaving makes the browser a visitor\'s', async () => {
    await preview.goto(`${DEMO_SITE_URL}/api/cms/preview?end=1`);
    await preview.goto(`${DEMO_SITE_URL}/events`);
    await expect(preview.getByRole('heading', { level: 1 })).toBeVisible();
    expect(preview.url()).toBe(`${DEMO_SITE_URL}/events`);
  });
});

test('an address that names no field of the form does nothing', async ({ page }) => {
  const entryId = await createEvent(page);
  for (const hash of ['#reitur=ekki-til', '#reitur=%', '#reitur=title%22%5D', `#reitur=${'a'.repeat(3000)}`]) {
    // A full load each time: only the hash differs.
    await page.goto('about:blank');
    await page.goto(`/t/demo/event/${entryId}${hash}`);
    await expect(page.getByLabel('Location')).toBeVisible();
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => [document.activeElement === document.body, window.scrollY])).toEqual([true, 0]);
  }
});
