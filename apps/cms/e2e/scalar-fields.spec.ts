// M2-07: the editor inputs for the scalar kinds, on the demo event type (one optional field of each
// kind: capacity is a whole number from 0, free entry a boolean, category a select, doors open a
// datetime), as editor_demo against the local CMS and stack. Each input is operated by keyboard;
// the values are autosaved and come back after a reload.
//
// WR-07: a date and time is typed and shown in Icelandic time, wherever the computer is. So the
// browser here is abroad, in New York (UTC-5 in November, UTC-4 in summer): what is typed is stored
// as Reykjavík's hour, never the computer's.
import { t } from '../src/i18n/is';
import { createEvent } from './support/editor';
import { editorHeadersOf, entryDetail } from './support/editor-api';
import { SUPABASE_URL } from './support/local';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo'), timezoneId: 'America/New_York' });

const SAVED = { timeout: 10_000 };

test('number, boolean, select and datetime inputs are keyboard-operable and autosave typed values', async ({ page }) => {
  // The editor's own headers, from a read its page makes, to read the stored draft below.
  const statusRead = page.waitForRequest((r) => r.url().startsWith(`${SUPABASE_URL}/rest/v1/publication_status`));
  const entryId = await createEvent(page);
  const editor = await editorHeadersOf(await statusRead);
  await page.getByLabel('Title').fill('Tónleikar í Hörpu');
  // Every demo event field has a component, the program group's included (M2-15).
  await expect(page.getByText(t.editor.unsupportedField)).toHaveCount(0);

  await test.step('number: typing, the error for a refused value, and arrow-key steps', async () => {
    const capacity = page.getByLabel('Capacity');
    await expect(page.locator('#field-capacity-help')).toHaveText('Heil tala, minnst 0.');
    await capacity.focus();
    await page.keyboard.type('-1');
    await expect(page.getByRole('alert').filter({ hasText: t.editor.number.invalid })).toBeVisible();
    await expect(capacity).toHaveAttribute('aria-invalid', 'true');
    await capacity.fill('');
    await page.keyboard.type('119');
    await page.keyboard.press('ArrowUp');
    await expect(capacity).toHaveValue('120');
    await expect(page.getByRole('alert').filter({ hasText: t.editor.number.invalid })).toHaveCount(0);
  });

  await test.step('boolean: an optional yes/no is a switch named by its label, used with the keyboard', async () => {
    const toggle = page.getByRole('switch', { name: 'Free entry' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  await test.step('select: the empty choice first, then the options, chosen with the keyboard', async () => {
    const category = page.getByLabel('Category');
    await expect(category.locator('option')).toHaveText([t.editor.select.placeholder, 'Concert', 'Workshop', 'Talk']);
    await category.focus();
    // Typing, not an arrow key: an arrow key opens the native popup on macOS Chromium.
    await page.keyboard.type('Workshop');
    await expect(category).toHaveValue('workshop');
  });

  await test.step('datetime: entered in Icelandic time, as the help text says, with the weekday and how far away it is', async () => {
    const doors = page.getByLabel('Doors open');
    const help = page.locator('#field-doorsOpen-help');
    // Empty: the help says whose clock it is, and names no zone of the computer.
    await expect(help).toHaveText(t.editor.datetime.help);
    await doors.fill('2026-11-14T19:30');
    await expect(doors).toHaveValue('2026-11-14T19:30');
    // WR-08: 14 November 2026 is a Saturday; how far away depends on the day the test runs.
    await expect(help.locator('[data-far]')).toHaveText(/^laugardagur, (í dag|á morgun|í gær|(eftir|fyrir)( um)? \d+ \S+)$/);
    await expect(help).toContainText(t.editor.datetime.help);
  });

  await test.step('date: the weekday and how far away it is, under the field', async () => {
    const start = page.getByLabel('Start date');
    await expect(page.locator('#field-startDate-help')).toHaveCount(0);
    await start.fill('2026-12-01');
    // 1 December 2026 is a Tuesday.
    await expect(page.locator('#field-startDate-help [data-far]')).toHaveText(/^þriðjudagur, (í dag|á morgun|í gær|(eftir|fyrir)( um)? \d+ \S+)$/);
    await expect(start).toHaveAttribute('aria-describedby', 'field-startDate-help');
  });

  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  // Stored as Reykjavík's 19:30 (UTC+0), though the computer is five hours behind it.
  await expect.poll(() => entryDetail<{ data: { doorsOpen?: string } }>(editor, entryId).then((entry) => entry.data.doorsOpen), SAVED).toBe('2026-11-14T19:30+00:00');

  // The saved draft holds the typed values: they come back after a reload.
  await page.reload();
  await expect(page.getByLabel('Capacity')).toHaveValue('120');
  await expect(page.getByRole('switch', { name: 'Free entry' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByLabel('Category')).toHaveValue('workshop');
  await expect(page.getByLabel('Doors open')).toHaveValue('2026-11-14T19:30');
});

test('clearing the inputs saves an event without the values, and an optional yes/no as Nei', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Fyrirlestur');
  await page.getByLabel('Capacity').fill('30');
  await page.getByRole('switch', { name: 'Free entry' }).click();
  await page.getByLabel('Category').selectOption('talk');
  await page.getByLabel('Doors open').fill('2026-12-01T18:00');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await page.getByLabel('Capacity').fill('');
  // An optional yes/no is a switch (Phase C): off is Nei, and there is no „Ekki tilgreint“ any more.
  await page.getByRole('switch', { name: 'Free entry' }).click();
  await page.getByLabel('Category').selectOption('');
  await page.getByLabel('Doors open').fill('');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);

  await page.reload();
  await expect(page.getByLabel('Title')).toHaveValue('Fyrirlestur');
  await expect(page.getByLabel('Capacity')).toHaveValue('');
  await expect(page.getByRole('switch', { name: 'Free entry' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByLabel('Category')).toHaveValue('');
  await expect(page.getByLabel('Doors open')).toHaveValue('');
});
