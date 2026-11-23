// A link to a path on the site itself (spec §5.2, §5.4; Einar, 2026-11-16), typed into both link
// inputs on the demo event type: the link field (Registration) and the rich-text link input
// (Description), as editor_demo against the local CMS and stack. A path is taken and saved, the help
// line sits under each input, and a protocol-relative address is refused with the error.
import { t } from '../src/i18n/is';
import { createEvent } from './support/editor';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };

test('a path on the site is taken by the link field and the rich-text link input, and saved', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Opið hús');

  await test.step('the link field', async () => {
    const registration = page.getByLabel('Registration');
    await expect(page.locator('#field-registration-help')).toHaveText(t.editor.linkHelp);
    await registration.fill('//evil.example');
    await expect(page.getByRole('alert').filter({ hasText: t.editor.invalidUrl })).toBeVisible();
    await expect(registration).toHaveAttribute('aria-invalid', 'true');
    await registration.fill('/verk/x');
    await expect(page.getByRole('alert').filter({ hasText: t.editor.invalidUrl })).toHaveCount(0);
    await expect(registration).toHaveAttribute('aria-invalid', 'false');
  });

  await test.step('the rich-text link input', async () => {
    const description = page.getByRole('textbox', { name: 'Description' });
    await description.click();
    await page.keyboard.type('Sjá verkin');
    await page.keyboard.press('ControlOrMeta+A');
    // The description's own toolbar: the browser suite's demo event has a second rich-text field
    // (src/modules/registry.ts).
    const toolbar = page.locator('.rt-box', { has: description }).getByRole('toolbar');
    await toolbar.getByRole('button', { name: t.editor.richText.link }).click();
    const url = toolbar.getByLabel(t.editor.richText.linkUrl);
    await expect(page.locator('#field-description-link-help')).toHaveText(t.editor.linkHelp);
    await url.fill('//evil.example');
    await toolbar.getByRole('button', { name: t.editor.richText.setLink }).click();
    await expect(page.getByRole('alert').filter({ hasText: t.editor.invalidUrl })).toBeVisible();
    await url.fill('/verk/x');
    await toolbar.getByRole('button', { name: t.editor.richText.setLink }).click();
    await expect(description.locator('a[href="/verk/x"]')).toHaveText('Sjá verkin');
  });

  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  // The saved draft holds both paths: they come back after a reload.
  await page.reload();
  await expect(page.getByLabel('Registration')).toHaveValue('/verk/x');
  await expect(page.getByRole('textbox', { name: 'Description' }).locator('a[href="/verk/x"]')).toHaveText('Sjá verkin');
});
