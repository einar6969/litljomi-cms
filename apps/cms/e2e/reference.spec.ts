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

test('an entry shows the entries that refer to it, with a way there, and says so before it is deleted (ST-06)', async ({ page }) => {
  const run = randomBytes(4).toString('hex');
  const [target, referrer] = [`Markmið ${run}`, `Tilvísun ${run}`];
  await createEvent(page);
  await page.getByLabel(TITLE).fill(target);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  const address = page.url();
  // Nothing refers to it yet: no card, and no line that says so.
  await expect(page.getByTestId('entry-uses')).toHaveCount(0);

  await createEvent(page);
  await page.getByLabel(TITLE).fill(referrer);
  await referenceButton(page, RELATED).click();
  const picker = page.getByTestId('entry-picker');
  await picker.getByRole('searchbox').fill(run);
  await picker.getByRole('option', { name: target }).dblclick();
  // Gone with its own status: past 200 entries it is still asking the server as it closes.
  await expect(picker).toHaveCount(0);
  await expect(referenceButton(page, RELATED)).toContainText(target);
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await page.goto(address);
  const uses = page.getByRole('region', { name: t.entries.uses.title });
  await expect(uses.getByRole('listitem')).toHaveCount(1);
  await expect(uses.getByRole('listitem')).toContainText(t.entries.uses.draft);
  await expect(uses.getByRole('listitem')).not.toContainText(t.entries.uses.published);
  await page.getByRole('button', { name: new RegExp(`^${t.entries.bar.more}`) }).first().click();
  await page.getByRole('menuitem', { name: t.trash.entry.menu }).click();
  await expect(page.getByRole('dialog')).toContainText(t.entries.uses.askOne.replace('{n}', '1'));
  await page.getByRole('dialog').getByRole('button', { name: t.trash.cancel }).click();
  await uses.getByRole('link', { name: referrer }).click();
  await expect(page.getByLabel(TITLE)).toHaveValue(referrer);
});
