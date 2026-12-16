// M2-08: the reference picker, as editor_demo (the session saved by the editor-session setup
// project), against the local CMS and stack. The demo event's optional `related` field refers to
// another event (modules/demo).
import { randomBytes } from 'node:crypto';
import { t } from '../src/i18n/is';
import { createEvent, referenceButton } from './support/editor';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const TITLE = 'Title';
const RELATED = 'Related event';
const SAVED = { timeout: 10_000 };

test('picks another event in the picker, saves the reference and clears it again', async ({ page }) => {
  // Fresh titles per run: the local database keeps earlier runs' entries.
  const run = randomBytes(4).toString('hex');
  const targetTitle = `Markmið ${run}`;
  await createEvent(page);
  await page.getByLabel(TITLE).fill(targetTitle);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await createEvent(page);
  await page.getByLabel(TITLE).fill(`Tilvísun ${run}`);
  const related = referenceButton(page, RELATED);
  // With the keyboard: Enter on the field opens the picker, and Enter on an entry chooses it.
  await expect(related).toBeEnabled();
  await related.focus();
  await page.keyboard.press('Enter');
  const picker = page.getByTestId('entry-picker');
  await expect(picker.getByRole('searchbox')).toBeFocused();
  await page.keyboard.type(run);
  // The target has never been published, and neither has this entry itself.
  const option = picker.getByRole('option', { name: targetTitle });
  await expect(option).toContainText(t.editor.cards.unpublished);
  await option.focus();
  await page.keyboard.press('Enter');
  await expect(picker).toHaveCount(0);
  await expect(related).toBeFocused();
  await expect(related).toContainText(targetTitle);
  await expect(page.getByText(t.editor.reference.unpublished)).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await page.reload();
  await expect(related).toContainText(targetTitle);

  await page.getByRole('button', { name: `${t.editor.cards.words.remove}: ${RELATED}` }).click();
  await expect(related).toHaveText(t.editor.cards.words.choose);
  await expect(related).toBeFocused();
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();
  await expect(related).toBeEnabled();
  await expect(related).toHaveText(t.editor.cards.words.choose);
});
