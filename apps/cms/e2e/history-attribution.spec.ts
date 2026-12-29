// Who published, in the history panel (decision 95), as editor_demo on the local stack: the names are
// asked for when the panel opens and not before, once, and the answer holds no address and is never
// stored. Screenshots go where CMS_SHOTS says, if set.
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { t } from '../src/i18n/is';
import { arrangePublishers, removeUser } from './support/console-admin';
import { ensureDemoSite, newDemoEvent } from './support/demo-release';
import { closeHistory, openHistory, unpublishFromBar } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const h = t.editor.history;
// Long enough to wrap in the panel (console-admin.ts, arrange-publishers).
const NAME = 'Guðrún Aðalheiður Þorsteinsdóttir Briem Hafstein Thoroddsen';
const published = (name: string) => h.publishedBy.replace('{name}', name);
const CONFIRMED = { timeout: 150_000 };

test('the history names who published each version, read once as the panel opens', async ({ page }) => {
  test.setTimeout(6 * 60_000);
  await ensureDemoSite(page);
  const { entryId } = await newDemoEvent(page, `Sumarhátíð ${randomBytes(2).toString('hex')}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  const state = page.getByTestId('publish-state');
  await expect(state).toHaveText(t.publish.live, CONFIRMED);
  const { ids } = await arrangePublishers(entryId);
  try {
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/account/publishers')) asked.push(request.url());
    });
    await page.reload();
    await expect(state).toHaveText(t.publish.live);
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);

    const answered = page.waitForResponse((response) => response.url().includes('/account/publishers'));
    const panel = await openHistory(page);
    const by = panel.getByTestId('revision-by');
    await expect(by).toHaveText([h.publishedByMe, published(NAME), published(h.byLitljomi), published(h.byOther), published(h.byOther)]);
    await expect(panel.getByTestId('revision').first()).toContainText(h.current);
    const response = await answered;
    expect(response.headers()['cache-control']).toBe('private, no-store');
    const body = await response.text();
    expect(body).not.toContain('@');
    expect(body).not.toContain('Starfsmaður');

    const shoot = async (name: string) => {
      if (!process.env.CMS_SHOTS) return;
      mkdirSync(process.env.CMS_SHOTS, { recursive: true });
      await page.waitForTimeout(400); // the panel's entrance
      await page.screenshot({ path: join(process.env.CMS_SHOTS, `${name}.png`) });
    };
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth), `at ${width}`).toBeLessThanOrEqual(0);
      // Each version one button, at least 44 px high; the long name wraps, and widens nothing.
      const versions = panel.getByRole('button', { name: h.open.replace('{when}', '').trim() });
      const heights = await versions.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height));
      expect(heights).toHaveLength(5);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
      if (width === 375) expect((await by.nth(1).boundingBox())!.height).toBeGreaterThan((await by.nth(2).boundingBox())!.height);
      await shoot(`history-${width}`);
      await versions.nth(2).hover();
      await shoot(`history-hover-${width}`);
      // By keyboard: the version opens in the same panel, the focus on its heading; Escape leads back to its row.
      await versions.nth(1).focus();
      await page.keyboard.press('Enter');
      await expect(panel.getByRole('heading', { level: 2 })).toBeFocused();
      await expect(panel.getByRole('heading', { level: 2 })).toContainText(h.versionOf.replace('{when}', '').trim());
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth), `a version at ${width}`).toBeLessThanOrEqual(0);
      await shoot(`history-version-${width}`);
      await page.keyboard.press('Escape');
      await expect(versions.nth(1)).toBeFocused();
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    // Opened again: the names are there, and nothing more is asked.
    await closeHistory(page);
    await openHistory(page);
    await expect(by.nth(1)).toHaveText(published(NAME));
    expect(asked).toHaveLength(1);
    await closeHistory(page);
  } finally {
    for (const id of ids) await removeUser(id);
  }

  // Taken down again, so later specs do not see it.
  await unpublishFromBar(page);
  await expect(state).toHaveText(t.publish.removed, CONFIRMED);
});
