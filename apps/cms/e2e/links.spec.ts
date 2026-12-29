// A link to a path on the site itself (spec §5.2, §5.4; Einar, 2026-11-16), typed into both link
// inputs on the demo event type: the link field (Registration) and the rich-text link input
// (Description), as editor_demo against the local CMS and stack. A path is taken and saved, the help
// line sits under each input, and a protocol-relative address is refused with the error.
//
// Phase V, increment 2 (WR-01, WR-02): „Tengill“ opens by ⌘K only with words selected or the caret in
// a link, and the search opens everywhere else; an address that is typed or pasted becomes a link,
// and one pasted over selected words links them; and a link leads to another entry, chosen in the
// entries' picker, which reads only the types with a page of their own. The rules are unit-tested
// (packages/rich-text tiptap-links.test.ts; editor/__tests__/rich-text-link-field.test.tsx,
// link-targets.test.ts); here the keys, the focus and the paste are a browser's own.
import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { newDemoEvent } from './support/demo-release';
import { createEvent } from './support/editor';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 10_000 };
const r = t.editor.richText;

const description = (page: Page) => page.getByRole('textbox', { name: 'Description' });
const linkControl = (page: Page) => page.getByTestId('field-description-link');
const address = (page: Page) => page.getByLabel(r.linkUrl);
const linkButton = (page: Page) => page.getByRole('button', { name: r.link, exact: true });
const searchPalette = (page: Page) => page.getByTestId('search-palette');

/** A paste as a browser delivers it: plain text on the clipboard, into the text where the selection is. */
const pasteText = (into: Locator, text: string) =>
  into.evaluate((element, pasted) => {
    const data = new DataTransfer();
    data.setData('text/plain', pasted);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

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
    // Each step waits for what the one before it did (R6: the link was once not found in the text).
    const text = description(page);
    await text.click();
    await page.keyboard.type('Sjá verkin');
    await expect(text).toHaveText('Sjá verkin');
    await page.keyboard.press('ControlOrMeta+A');
    await linkButton(page).click();
    const url = address(page);
    // The control is open, and its address has the focus.
    await expect(linkButton(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(url).toBeFocused();
    await expect(page.locator('#field-description-link-help')).toHaveText(t.editor.linkHelp);
    await url.fill('//evil.example');
    await expect(url).toHaveValue('//evil.example');
    await page.getByRole('button', { name: r.setLink }).click();
    await expect(page.getByRole('alert').filter({ hasText: t.editor.invalidUrl })).toBeVisible();
    await expect(url).toHaveAttribute('aria-invalid', 'true');
    await url.fill('/verk/x');
    await expect(url).toHaveValue('/verk/x');
    await page.getByRole('button', { name: r.setLink }).click();
    // The link is set: the control has closed, and the words are the link.
    await expect(linkControl(page)).toHaveCount(0);
    await expect(text.locator('a[href="/verk/x"]')).toHaveText('Sjá verkin');
  });

  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  // The saved draft holds both paths: they come back after a reload.
  await page.reload();
  await expect(page.getByLabel('Registration')).toHaveValue('/verk/x');
  await expect(page.getByRole('textbox', { name: 'Description' }).locator('a[href="/verk/x"]')).toHaveText('Sjá verkin');
});

test('⌘K in a text is „Tengill“ with words selected or the caret in a link, and the search everywhere else', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Flýtilykill tengils');
  const text = description(page);
  await text.click();
  await page.keyboard.type('Sjá verkin');
  await expect(text).toHaveText('Sjá verkin');

  await test.step('the caret in plain words: the search, as everywhere', async () => {
    await page.keyboard.press('ControlOrMeta+k');
    await expect(searchPalette(page)).toBeVisible();
    await expect(linkControl(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(searchPalette(page)).toHaveCount(0);
  });

  await test.step('words selected: „Tengill“, with the address focused; Enter sets the link and the text has the focus again', async () => {
    await text.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('ControlOrMeta+k');
    await expect(address(page)).toBeFocused();
    await expect(searchPalette(page)).toHaveCount(0);
    await expect(linkButton(page)).toHaveAttribute('aria-expanded', 'true');
    // An address written as it is said gets https.
    await page.keyboard.type('www.example.com');
    await expect(address(page)).toHaveValue('www.example.com');
    await page.keyboard.press('Enter');
    await expect(linkControl(page)).toHaveCount(0);
    await expect(text.locator('a[href="https://www.example.com/"]')).toHaveText('Sjá verkin');
    await expect(text).toBeFocused();
  });

  await test.step('the caret in the link: „Tengill“ with its address; Escape closes it and the text has the focus again', async () => {
    // From everything selected: to the start, then two letters into the link.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ControlOrMeta+k');
    await expect(address(page)).toBeFocused();
    await expect(address(page)).toHaveValue('https://www.example.com/');
    await expect(searchPalette(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(linkControl(page)).toHaveCount(0);
    await expect(text).toBeFocused();
    // Nothing changed.
    await expect(text.locator('a[href="https://www.example.com/"]')).toHaveText('Sjá verkin');
  });

  await test.step('in another field it is the search', async () => {
    await page.getByLabel('Title').click();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(searchPalette(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(searchPalette(page)).toHaveCount(0);
  });

  await test.step('„?“ lists the key among the text\'s', async () => {
    await linkButton(page).focus();
    await page.keyboard.press('?');
    await expect(page.getByTestId('keys-dialog').getByText(t.editor.keys.link, { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('keys-dialog')).toHaveCount(0);
  });
});

test('an address that is typed or pasted becomes a link, and one pasted over selected words links them', async ({ page }) => {
  await createEvent(page);
  await page.getByLabel('Title').fill('Tenglar með innslætti');
  const text = description(page);
  await text.click();

  await test.step('typed: a link once a space ends it, with https, and what is typed after it is not part of it', async () => {
    await page.keyboard.type('Sjá www.example.com');
    await expect(text.locator('a')).toHaveCount(0);
    await page.keyboard.type(' ');
    await expect(text.locator('a[href="https://www.example.com/"]')).toHaveText('www.example.com');
    await page.keyboard.type('og meira');
    await expect(text).toHaveText('Sjá www.example.com og meira');
    await expect(text.locator('a')).toHaveText('www.example.com');
  });

  await test.step('pasted over selected words: they are linked, and stay as they were', async () => {
    for (let i = 0; i < 'meira'.length; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await pasteText(text, 'https://example.org/meira');
    await expect(text.locator('a[href="https://example.org/meira"]')).toHaveText('meira');
    await expect(text).toHaveText('Sjá www.example.com og meira');
  });

  await test.step('pasted with nothing selected: the address is a link of itself', async () => {
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type(' ');
    await pasteText(text, 'example.net/a');
    await expect(text.locator('a[href="https://example.net/a"]')).toHaveText('example.net/a');
  });

  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();
  const again = description(page);
  await expect(again.locator('a[href="https://www.example.com/"]')).toHaveText('www.example.com');
  await expect(again.locator('a[href="https://example.org/meira"]')).toHaveText('meira');
  await expect(again.locator('a[href="https://example.net/a"]')).toHaveText('example.net/a');
});

test('a link from a text to another entry: chosen in the picker, named in the control, changed to an address and removed', async ({ page }) => {
  const token = randomBytes(3).toString('hex');
  const target = `Opið hús ${token}`;
  await newDemoEvent(page, target);
  await newDemoEvent(page, `Tengir í færslu ${token}`);
  const text = description(page);
  const entryLine = page.getByTestId('field-description-entry-link');
  const picker = page.getByTestId('entry-picker');
  await text.click();
  await page.keyboard.type('Sjá opna húsið');
  await expect(text).toHaveText('Sjá opna húsið');
  await page.keyboard.press('ControlOrMeta+A');

  await test.step('the picker reads only the types with a page of their own, and links the words', async () => {
    // The demo's events have a page each; its partners and its events page do not.
    const read = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith('/reference-options'));
    await page.keyboard.press('ControlOrMeta+k');
    expect(new URL((await read).url()).searchParams.get('types')).toBe('event');
    const choose = linkControl(page).getByRole('button', { name: r.linkEntry });
    await expect(choose).toBeEnabled();
    await choose.click();
    await expect(picker.getByRole('heading', { level: 2 })).toHaveText(r.linkEntry);
    await picker.getByRole('searchbox').fill(target);
    await picker.getByRole('option', { name: target }).click();
    await picker.getByRole('button', { name: t.editor.cards.words.choose }).click();
    await expect(picker).toHaveCount(0);
    await expect(linkControl(page)).toHaveCount(0);
    await expect(text.locator('a')).toHaveText('Sjá opna húsið');
    await expect(text).toBeFocused();
  });

  await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
  await page.reload();

  await test.step('after a reload the control names the entry, and says that it is not published', async () => {
    const again = description(page);
    await expect(again.locator('a')).toHaveText('Sjá opna húsið');
    await again.locator('a').click();
    await linkButton(page).click();
    await expect(entryLine).toHaveText(r.entryLinked.replace('{heiti}', `„${target}“`));
    await expect(linkControl(page)).toContainText(t.editor.reference.unpublished);
    await expect(address(page)).toHaveValue('');
  });

  await test.step('an address in its place: the link then leads there, and nowhere else', async () => {
    await address(page).fill('/verk/x');
    await expect(address(page)).toHaveValue('/verk/x');
    await page.keyboard.press('Enter');
    await expect(linkControl(page)).toHaveCount(0);
    await expect(description(page).locator('a[href="/verk/x"]')).toHaveText('Sjá opna húsið');
    await expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
    await description(page).locator('a').click();
    await linkButton(page).click();
    await expect(address(page)).toHaveValue('/verk/x');
    await expect(entryLine).toHaveCount(0);
  });

  await test.step('removed: the words stay, the link is gone', async () => {
    await linkControl(page).getByRole('button', { name: r.removeLink }).click();
    await expect(linkControl(page)).toHaveCount(0);
    await expect(description(page).locator('a')).toHaveCount(0);
    await expect(description(page)).toHaveText('Sjá opna húsið');
  });
});
