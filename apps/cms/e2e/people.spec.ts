// Working together on the start page and in the lists (decision 117), against the local CMS and stack, on the
// demo tenant: what a colleague changed is listed and dotted, and gone once opened; „Allt er rétt“ takes a
// stale type's line away and asks for nothing to be published.
import { randomBytes } from 'node:crypto';
import { t } from '../src/i18n/is';
import { ageReview, arrangeDemoAccount, demoWrites, removeUser } from './support/console-admin';
import { PERSONA_PASSWORD } from './support/personas';
import { sessionState } from './support/session';
import { untilHydrated } from './support/entry-bar';
import { submitSignIn } from './support/sign-in';
import { expect, newLoopbackContext, test } from './support/test';

const run = randomBytes(3).toString('hex');
test.use({ storageState: sessionState('editor_demo') });

test('a colleague’s change is listed and dotted until it is opened, and „Allt er rétt“ publishes nothing', async ({ page, browser }) => {
  test.setTimeout(3 * 60_000);
  const title = `Samstarf ${run}`;
  const changes = page.getByRole('region', { name: t.people.changes.title });
  const listRow = page.getByRole('row').filter({ hasText: title });
  const second = `Samstarf tvö ${run}`;
  const secondRow = page.getByRole('row').filter({ hasText: second });
  // The entry's page says it is open: from then on nothing a colleague did before stands as unseen.
  const openedPost = () => page.waitForResponse((r) => r.url().endsWith('/t/demo/here') && (r.request().postData() ?? '').includes('"open"'));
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
      await theirs.getByLabel('Name').fill(second);
      await theirs.waitForURL(/\/t\/demo\/partner\/[0-9a-f-]{36}$/);
      await expect(theirs.getByRole('status').filter({ hasText: t.editor.saved })).toBeVisible();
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

    // Back shows the page Next kept, which is read again (editor/KeptPage.tsx).
    await test.step('once opened from the start page, not there after „back“', async () => {
      await page.goto('/t/demo');
      const opened = openedPost();
      await changes.getByRole('link', { name: title }).click();
      await opened;
      await page.goBack();
      await expect(page).toHaveURL(/\/t\/demo$/);
      await expect(changes.getByRole('link', { name: second })).toBeVisible();
      await expect(changes.getByRole('link', { name: title })).toHaveCount(0);
    });

    await test.step('once opened from the list, no dot after „back“', async () => {
      await page.goto('/t/demo/partner');
      await expect(secondRow.locator('.changed-dot')).toHaveCount(1);
      await expect(listRow.locator('.changed-dot')).toHaveCount(0);
      const opened = openedPost();
      await secondRow.getByRole('link', { name: second }).click();
      await opened;
      await page.goBack();
      await expect(secondRow).toBeVisible();
      await expect(secondRow.locator('.changed-dot')).toHaveCount(0);
    });

    await test.step('a note due before today stands on the start page until it is resolved', async () => {
      const words = `Hringja í prentsmiðjuna ${run}`;
      const due = page.locator('.home-work').getByText(words);
      const note = page.getByTestId('note').filter({ hasText: words });
      await page.goto(entryUrl);
      await untilHydrated(page);
      await page.getByTestId('entry-notes').getByRole('button', { name: t.people.notes.addNamed }).click();
      await page.getByTestId('note-form').getByRole('textbox', { name: t.people.notes.text }).fill(words);
      await page.getByTestId('note-form').getByLabel(t.people.notes.remindOn).fill('2001-02-03');
      await page.getByTestId('note-form').getByRole('button', { name: t.people.notes.save }).click();
      await expect(note).toBeVisible();
      await page.goto('/t/demo');
      await expect(due).toBeVisible();
      await page.goto(entryUrl);
      await untilHydrated(page);
      await note.getByRole('button', { name: t.people.notes.menu }).click();
      await page.getByRole('menuitem', { name: t.people.notes.remove, exact: true }).click();
      await expect(note).toHaveCount(0);
      await page.goto('/t/demo');
      await expect(page.locator('.home-head')).toBeVisible();
      await expect(due).toHaveCount(0);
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
    // Away by a link and „back“: the page kept is read again, and the type is not stale.
    await page.locator('a[href="/t/demo/partner"]:visible').first().click();
    await expect(page).toHaveURL(/\/t\/demo\/partner$/);
    await page.goBack();
    await expect(page.locator('.home-head')).toBeVisible();
    await expect(button).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(button).toHaveCount(0);
    await page.goto('/t/demo/partner');
    await expect(page.getByText(t.people.review.confirmed.replace('{when}', t.editor.date.today))).toBeVisible();
    expect(await demoWrites()).toEqual(before);
  });

  await test.step('on a single page the line goes once the draft is saved, and the focus is not lost', async () => {
    await page.goto('/t/demo/site-info');
    const field = page.getByLabel('Tagline');
    await expect(field).toBeVisible();
    await ageReview('site-info');
    await page.reload();
    await untilHydrated(page);
    const button = page.getByRole('button', { name: t.people.review.buttonFor.replace('{type}', 'Site info') });
    await expect(button).toBeVisible();
    await field.fill(`Kveðja ${run}`);
    await button.focus();
    await expect(button).toHaveCount(0);
    await expect(page.locator('.type-review')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });
});
