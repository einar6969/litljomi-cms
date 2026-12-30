// ST-03: what the weekly link check found, in a browser: the start page's line, the list it opens, and the phone. The
// sweep doesn't run under the e2e, so nothing is fetched and what it would have found is put there: how it is found is
// link-check.integration.test.ts's. As editor_demo, with the switch on for this file only.
import { randomBytes } from 'node:crypto';
import { t } from '../src/i18n/is';
import { arrangeLinks, setSwitch } from './support/console-admin';
import { newDemoEvent } from './support/demo-release';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => setSwitch('demo', 'link_check', true));
test.afterAll(async () => {
  await arrangeLinks('demo', []);
  await setSwitch('demo', 'link_check', false);
});

const l = t.links;

test('the start page says how many links don\'t work, and the list says which and where', async ({ page }) => {
  const run = randomBytes(3).toString('hex');
  const [one, two] = [`Tenglar A ${run}`, `Tenglar B ${run}`];
  const a = await newDemoEvent(page, one);
  const b = await newDemoEvent(page, two);
  const line = page.getByRole('listitem').filter({ hasText: /virkar? ekki|í lag/ });

  // Only what couldn't be judged: nothing waits, and nothing is said.
  await arrangeLinks('demo', [{ address: 'https://unsure.example/', state: 'uncertain', entries: [a.entryId], days: 1 }]);
  await page.goto('/t/demo');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(line).toHaveCount(0);

  await arrangeLinks('demo', [
    { address: `https://gone.example/${run}`, state: 'broken', entries: [a.entryId, b.entryId], days: 9 },
    { address: 'https://gone.example/2', state: 'broken', entries: [b.entryId], days: 2 },
    { address: 'https://back.example/', state: 'repaired', entries: [a.entryId], days: 1 },
    { address: 'https://unsure.example/', state: 'uncertain', entries: [a.entryId], days: 1 },
  ]);
  await page.reload();
  await expect(line).toContainText('2 tenglar virka ekki');
  await expect(line).toContainText('1 tengill er kominn í lag');
  await line.getByRole('link', { name: t.people.review.look }).click();

  await expect(page).toHaveURL(/\/t\/demo\/links$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(l.title);
  const broken = page.getByRole('region', { name: l.broken.title });
  await expect(broken.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('region', { name: l.repaired.title }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('region', { name: l.uncertain.title }).getByRole('listitem')).toHaveCount(1);
  const row = broken.getByRole('listitem').filter({ hasText: `gone.example/${run}` });
  await expect(row.getByRole('link')).toHaveText([`gone.example/${run}`, one, two]);
  await row.getByRole('link', { name: two }).click();
  // Never published, so its address is its id.
  await expect(page).toHaveURL(new RegExp(`/event/${b.entryId}$`));

  // A phone: nothing on the list reaches past the screen.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/t/demo');
  await line.getByRole('link', { name: t.people.review.look }).click();
  await expect(page).toHaveURL(/\/t\/demo\/links$/);
  await expect(broken).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // Put away, it stays away in this browser until something new is found. The list is whole meanwhile.
  await page.goto('/t/demo');
  await line.getByRole('button', { name: l.putAway }).click();
  await expect(line).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(line).toHaveCount(0);
  await page.goto('/t/demo/links');
  await expect(broken.getByRole('listitem')).toHaveCount(2);
  await arrangeLinks('demo', [
    { address: `https://gone.example/${run}`, state: 'broken', entries: [a.entryId, b.entryId], days: 9 },
    { address: 'https://new.example/', state: 'broken', entries: [b.entryId], days: 0 },
  ]);
  await page.goto('/t/demo');
  await expect(line).toContainText('2 tenglar virka ekki');
});

test('without the switch there is no line and no page', async ({ page }) => {
  await setSwitch('demo', 'link_check', false);
  await page.goto('/t/demo');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(/tenglar? virka/)).toHaveCount(0);
  expect((await page.goto('/t/demo/links'))?.status()).toBe(404);
  await setSwitch('demo', 'link_check', true);
});
