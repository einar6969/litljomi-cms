// WR-16 (decision 113.7): a draft that something else replaced is kept, listed above the versions in „Fyrri
// útgáfur“ and taken back from there, as editor_labak. The entry is never published: what is kept is what
// no version holds.
import { t } from '../src/i18n/is';
import { createNews } from './support/editor';
import { closeHistory, openHistory, untilHydrated } from './support/entry-bar';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const TITLE = 'Titill';
const SAVED = { timeout: 10_000 };
const r = t.editor.history.replaced;

test('„Halda minni útgáfu“ keeps the other version: it is listed, taken back, and what it replaced is kept in its turn', async ({ page, context }) => {
  await createNews(page);
  await page.getByLabel(TITLE).fill('Upphaf');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  // Nothing has been replaced by ordinary saves.
  await openHistory(page);
  await expect(page.getByTestId('replaced-draft')).toHaveCount(0);
  await closeHistory(page);

  const second = await context.newPage();
  await second.goto(page.url());
  // Text put in before React has taken over the page is seen by nobody, and WebKit is quick to get here.
  await untilHydrated(second);
  await second.getByLabel(TITLE).fill('Annar flipi');
  await expect(second.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.getByLabel(TITLE).fill('Mín útgáfa');
  const notice = page.getByRole('alert').filter({ hasText: t.editor.conflict });
  await expect(notice).toContainText(t.editor.resolve.keepMineHint, SAVED);
  await notice.getByRole('button', { name: t.editor.resolve.keepMine }).click();
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await expect(page.getByTestId('kept-over')).toHaveText(r.kept);

  // The other tab learns of it as its history opens, with no reload.
  const others = await openHistory(second);
  await expect(others.getByTestId('replaced-draft')).toHaveCount(1);
  await closeHistory(second);

  const panel = await openHistory(page);
  const row = panel.getByTestId('replaced-draft');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(r.byConflict);
  await row.getByRole('button').click();
  const comparison = panel.getByTestId('replaced-comparison');
  await expect(comparison.getByTestId('version-field')).toHaveCount(1);
  await expect(comparison).toContainText('Annar flipi');
  await expect(comparison).toContainText(r.safe);
  // The way back leads to its row.
  await page.keyboard.press('Escape');
  await expect(row.getByRole('button')).toBeFocused();
  await row.getByRole('button').click();
  await comparison.getByRole('button', { name: r.take }).click();

  const said = page.getByRole('status').filter({ hasText: r.taken.slice(r.taken.indexOf('{when}') + '{when}'.length).trim() });
  await expect(said).toContainText(r.kept, SAVED);
  await expect(page.getByLabel(TITLE)).toHaveValue('Annar flipi');
  // Taking it back loads the page anew, and what is read above comes with it: a press before React is lost.
  await untilHydrated(page);
  await openHistory(page);
  await expect(row).toHaveCount(2);
  await expect(row.first()).toContainText(r.byTakeBack);
  // Nothing says that it was restored from a version: there is none.
  await expect(panel).toContainText(t.editor.history.empty);
});
