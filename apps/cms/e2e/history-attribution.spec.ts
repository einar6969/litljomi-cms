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
const CONFIRMED = { timeout: 150_000 };

test('the history names each publisher under the date, read once as the panel opens', async ({ page }) => {
  test.setTimeout(6 * 60_000);
  await ensureDemoSite(page);
  const { entryId } = await newDemoEvent(page, `Sumarhátíð ${randomBytes(2).toString('hex')}`);
  await page.getByRole('button', { name: t.publish.publish }).click();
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
    await expect(by).toHaveText([h.byMe, 'Guðrún Aðalheiður Þorsteinsdóttir', h.byLitljomi, h.byOther, h.byOther]);
    await expect(panel.getByTestId('revision').first()).toContainText(h.current);
    const response = await answered;
    expect(response.headers()['cache-control']).toBe('private, no-store');
    const body = await response.text();
    expect(body).not.toContain('@');
    expect(body).not.toContain('Starfsmaður');

    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth), `at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.CMS_SHOTS) {
        mkdirSync(process.env.CMS_SHOTS, { recursive: true });
        await page.waitForTimeout(400); // the panel's entrance
        await page.screenshot({ path: join(process.env.CMS_SHOTS, `history-${width}.png`) });
      }
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    // Opened again: the names are there, and nothing more is asked.
    await closeHistory(page);
    await openHistory(page);
    await expect(by.nth(1)).toHaveText('Guðrún Aðalheiður Þorsteinsdóttir');
    expect(asked).toHaveLength(1);
    await closeHistory(page);
  } finally {
    for (const id of ids) await removeUser(id);
  }

  // Taken down again, so later specs do not see it.
  await unpublishFromBar(page);
  await expect(state).toHaveText(t.publish.removed, CONFIRMED);
});
