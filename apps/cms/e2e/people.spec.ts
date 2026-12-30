// Working together on the start page and in the lists (decision 117), against the local CMS and stack, on the
// demo tenant: what a colleague changed is listed and dotted, and gone once opened; „Allt er rétt“ takes a
// stale type's line away and asks for nothing to be published.
import { randomBytes } from 'node:crypto';
import { t } from '../src/i18n/is';
import { ageReview, arrangeDemoAccount, demoWrites, removeUser } from './support/console-admin';
import { PERSONA_PASSWORD } from './support/personas';
import { sessionState } from './support/session';
import { submitSignIn } from './support/sign-in';
import { expect, newLoopbackContext, test } from './support/test';

const run = randomBytes(3).toString('hex');
test.use({ storageState: sessionState('editor_demo') });

test('a colleague’s change is listed and dotted until it is opened, and „Allt er rétt“ publishes nothing', async ({ page, browser }) => {
  test.setTimeout(3 * 60_000);
  const title = `Samstarf ${run}`;
  const changes = page.getByRole('region', { name: t.people.changes.title });
  const listRow = page.getByRole('row').filter({ hasText: title });
  // A visit is noted by the page, so that what comes after it is new to this editor.
  const visit = async (path: string) => {
    const noted = page.waitForResponse((r) => r.url().endsWith('/t/demo/here') && r.request().method() === 'POST');
    await page.goto(path);
    await noted;
  };
  await visit('/t/demo');

  const colleague = await arrangeDemoAccount();
  let entryUrl = '';
  try {
    await test.step('a colleague makes a partner', async () => {
      const context = await newLoopbackContext(browser, { storageState: { cookies: [], origins: [] } });
      const theirs = await context.newPage();
      await submitSignIn(theirs, colleague.email, PERSONA_PASSWORD);
      await theirs.waitForURL('**/t/demo');
      await theirs.goto('/t/demo/partner');
      await theirs.getByRole('link', { name: 'New partner' }).click();
      await theirs.waitForURL(/\/_new\?n=/);
      await theirs.getByLabel('Name').fill(title);
      await theirs.waitForURL(/\/t\/demo\/partner\/[0-9a-f-]{36}$/);
      await expect(theirs.getByRole('status').filter({ hasText: t.editor.saved })).toBeVisible();
      entryUrl = new URL(theirs.url()).pathname;
      await context.close();
    });

    await test.step('it is listed on the start page and dotted in its list', async () => {
      await page.goto('/t/demo');
      await expect(changes.getByRole('link', { name: title })).toBeVisible();
      await page.goto('/t/demo/partner');
      await expect(listRow.locator('.changed-dot')).toHaveCount(1);
    });

    await test.step('once opened, neither', async () => {
      const opened = page.waitForResponse((r) => r.url().endsWith('/t/demo/here') && (r.request().postData() ?? '').includes('"open"'));
      await page.goto(entryUrl);
      await opened;
      await page.goto('/t/demo');
      await expect(changes.getByRole('link', { name: title })).toHaveCount(0);
      await page.goto('/t/demo/partner');
      await expect(listRow).toBeVisible();
      await expect(listRow.locator('.changed-dot')).toHaveCount(0);
    });
  } finally {
    await removeUser(colleague.id);
  }

  await test.step('„Allt er rétt“ takes the line away and asks for no publish', async () => {
    await ageReview('partner');
    const before = await demoWrites();
    await page.goto('/t/demo');
    const button = page.getByRole('button', { name: t.people.review.buttonFor.replace('{type}', 'Partners') });
    await button.click();
    await expect(button).toHaveCount(0);
    await expect(page.getByTestId('confirmed')).toHaveText(t.people.review.done);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(button).toHaveCount(0);
    await page.goto('/t/demo/partner');
    await expect(page.getByText(t.people.review.confirmed.replace('{when}', t.editor.date.today))).toBeVisible();
    expect(await demoWrites()).toEqual(before);
  });
});
