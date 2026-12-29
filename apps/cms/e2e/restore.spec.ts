// M2-16: restore from a revision (spec §5.5, §7.1), as editor_demo against the local CMS, the
// local stack and the demo site (see publish.spec.ts for the worker and site setup). A demo event
// is published, edited and published again; the history lists both versions, newest first, what
// changed in the second and the live one marked. Opening the first shows it beside the one on the site
// (decision 111.2); restoring it from there puts its title back in the form (a normal versioned save,
// nothing published yet), and publishing it delivers the first title under a new revision, which the
// history says was restored.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { demoPointer, ensureDemoSite, getJson, newDemoEvent, TITLE } from './support/demo-release';
import { DEMO_DELIVERY_BASE_URL } from './support/demo-site';
import { sessionState } from './support/session';
import { closeHistory, openHistory, openVersion, RESTORED, RESTORED_SAME, unpublishFromBar, untilHydrated } from './support/entry-bar';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const h = t.editor.history;
const SAVED = { timeout: 10_000 };
const CONFIRMED = { timeout: 150_000 };

type Bundle = { entries: Record<string, Array<{ id: string; revisionId: string; title: string | null }>> };

/** The entry as the demo tenant's current release delivers it, or null when it is absent. */
async function delivered(entryId: string) {
  const p = await demoPointer();
  if (!p) return null;
  const bundle = await getJson<Bundle>(`${DEMO_DELIVERY_BASE_URL}/demo/${p.bundle}`);
  return bundle?.entries['event']?.find((e) => e.id === entryId) ?? null;
}

const state = (page: Page) => page.getByTestId('publish-state');
// Phase C: the history is in its panel, behind the bar's clock.
const history = (page: Page) => page.getByTestId('history-panel').getByRole('region', { name: h.title });
const revisions = (page: Page) => history(page).getByTestId('revision');

async function publishAndWait(page: Page) {
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(state(page)).not.toHaveText(t.publish.live);
  await expect(state(page)).toHaveText(t.publish.live, CONFIRMED);
}

test('publish twice, restore the first publication, publish: the site gets the first title again', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);

  const first = `Fyrsti titill ${randomBytes(3).toString('hex')}`;
  const second = `Annar titill ${randomBytes(3).toString('hex')}`;
  const { entryId } = await newDemoEvent(page, first);
  await openHistory(page);
  await expect(history(page)).toContainText(h.empty);
  await closeHistory(page);
  await publishAndWait(page);
  const firstRevision = (await delivered(entryId))!.revisionId;

  await page.getByLabel(TITLE).fill(second);
  await expect(page.getByRole('status').filter({ hasText: t.editor.saved })).toHaveText(t.editor.saved, SAVED);
  await publishAndWait(page);
  expect(await delivered(entryId)).toMatchObject({ title: second });

  // The page lists both publications, newest first; the second is the one on the site.
  await page.reload();
  await openHistory(page);
  await expect(revisions(page)).toHaveCount(2);
  await expect(revisions(page).nth(0)).toContainText(h.current);
  await expect(revisions(page).nth(0)).toContainText(h.publishedByMe);
  await expect(revisions(page).nth(0)).toContainText(`${h.changed} Title`);
  await expect(revisions(page).nth(1)).not.toContainText(h.current);
  await expect(revisions(page).nth(1)).toContainText(h.first);

  // The way back from a version leads to its row.
  await openVersion(page, revisions(page).nth(1));
  await page.keyboard.press('Escape');
  await expect(revisions(page).nth(1).getByRole('button')).toBeFocused();

  // Open the first: its title beside the site's, and nothing the draft would lose. Restored from there, the
  // form shows its title; the site is unchanged.
  const comparison = (await openVersion(page, revisions(page).nth(1))).getByTestId('version-comparison');
  const titles = comparison.getByTestId('version-field').filter({ hasText: first });
  await expect(titles).toContainText(second);
  await expect(comparison.getByTestId('version-lost')).toHaveCount(0);
  await comparison.getByRole('button', { name: h.restore }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]restored=${firstRevision}$`));
  await expect(page.getByText(RESTORED)).toBeVisible();
  await expect(page.getByLabel(TITLE)).toHaveValue(first);
  expect(await delivered(entryId)).toMatchObject({ title: second });

  // A normal publish delivers the first title again, under a new revision.
  // The restore opened the page anew, so the press must wait for it.
  await untilHydrated(page);
  await publishAndWait(page);
  const after = (await delivered(entryId))!;
  expect(after.title).toBe(first);
  expect(after.revisionId).not.toBe(firstRevision);
  await page.reload();
  await openHistory(page);
  await expect(revisions(page)).toHaveCount(3);
  await expect(revisions(page).nth(0)).toContainText(h.restoredFrom.replace('{when}', '').trim());
  await closeHistory(page);

  // OB-01: an edit that is not published, then the version that is live restored over it. The draft is
  // then what is published: the line says there is nothing to publish, as the draft's line beside it
  // does, and never „Birtu til að setja hana á vefinn“.
  await page.getByLabel(TITLE).fill(`${first}, breytt`);
  await expect(page.getByRole('status').filter({ hasText: t.editor.saved })).toHaveText(t.editor.saved, SAVED);
  await expect(page.getByTestId('pub-draft').first()).toContainText(t.publish.changed);
  await openHistory(page);
  const live = (await openVersion(page, revisions(page).nth(0))).getByTestId('version-comparison');
  // It takes the edit from the draft, and says so first: the button reads „Skipta uppkastinu út“.
  await expect(live.getByTestId('version-lost')).toBeVisible();
  await live.getByRole('button', { name: h.replace }).click();
  await expect(page).toHaveURL(/[?&]restored=[0-9a-f-]+$/);
  await expect(page.getByText(RESTORED_SAME)).toBeVisible();
  await expect(page.getByText(RESTORED)).toHaveCount(0);
  await expect(page.getByLabel(TITLE)).toHaveValue(first);
  await expect(page.getByTestId('pub-draft').first()).toContainText(t.publish.controls.noChanges);
  await expect(page.getByRole('button', { name: t.publish.publish, exact: true })).toHaveCount(0);
  expect(await delivered(entryId)).toMatchObject({ title: first });

  // Taken down again, so later specs do not see it.
  await unpublishFromBar(page);
  await expect(state(page)).toHaveText(t.publish.removed, CONFIRMED);
});
