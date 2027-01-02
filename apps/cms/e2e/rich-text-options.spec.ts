// Inline code, a table and „Innskot“ in a text (decision 122.4), as editor_demo in the demo event's „More about
// the event“, whose module turns the three on; and „Description“ beside it, which has none of them. What the
// unit tests can't see is here: real keys, the browser's own caret and selection, a drag, what fits at 375 px,
// and the way to the demo site. Also run in WebKit (docs/working.md, "Testing").
import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { ensureDemoSite, newDemoEvent, START, TITLE } from './support/demo-release';
import { DEMO_SITE_URL } from './support/demo-site';
import { createEvent } from './support/editor';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

const SAVED = { timeout: 15_000 };
const CONFIRMED = { timeout: 150_000 };
const r = t.editor.richText;
const text = (page: Page) => page.getByRole('textbox', { name: 'More about the event' });
const boxOf = (page: Page, body: Locator) => page.locator('.rt-box', { has: body });
const tools = (page: Page) => page.getByTestId('field-details-table');
const control = (page: Page, name: string) => boxOf(page, text(page)).getByRole('button', { name, exact: true });
const saved = (page: Page) => expect(page.getByRole('status')).toHaveText(t.editor.saved, SAVED);
const rows = (body: Locator) => body.locator('table tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));

/** A paste as a browser delivers it: HTML on the clipboard, into the text where the selection is. */
const paste = (body: Locator, html: string) =>
  body.evaluate((element, content) => {
    const data = new DataTransfer();
    data.setData('text/html', content);
    data.setData('text/plain', 'x');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, html);

test('a field without the options has no control for them, and types and pastes as before', async ({ page }) => {
  await createEvent(page);
  const plain = page.getByRole('textbox', { name: 'Description' });
  for (const name of [r.code, r.table, r.component]) await expect(boxOf(page, plain).getByRole('button', { name, exact: true })).toHaveCount(0);
  await plain.click();
  await page.keyboard.type('Settu `www` hér. ');
  await expect(plain).toContainText('`www`');
  await paste(plain, '<table><tr><td>a</td><td>b</td></tr></table>');
  await expect(plain.locator('table')).toHaveCount(0);
  await expect(page.getByTestId('field-description-paste-note')).toHaveText(r.droppedTables);
});

test('inline code: backticks as they are typed, and the button', async ({ page }) => {
  await createEvent(page);
  const body = text(page);
  await body.click();
  await page.keyboard.type('Settu `example.is` í reitinn ', { delay: 20 });
  await expect(body.locator('code')).toHaveText('example.is');
  // Literal: no link is made of it, and what is typed after it is not in it.
  await expect(body.locator('a')).toHaveCount(0);
  await control(page, r.code).click();
  await page.keyboard.type('npm test');
  await expect(body.locator('code')).toHaveText(['example.is', 'npm test']);
  await saved(page);
  await page.reload();
  await expect(text(page).locator('code')).toHaveText(['example.is', 'npm test']);
});

test('a table by the keyboard: cells, rows, headings, caption, removal and the way back', async ({ page }) => {
  await createEvent(page);
  const body = text(page);
  await body.click();
  await control(page, r.table).click();
  await expect(body).toBeFocused();
  await test.step('the caret is in the first cell, and Tab and Enter go between them', async () => {
    await page.keyboard.type('Dagur');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Tími');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Laugardagur');
    expect(await rows(body)).toEqual([['Dagur', 'Tími', ''], ['Laugardagur', '', ''], ['', '', '']]);
  });
  await test.step('a cell takes no block, and Shift+Enter puts no line break in it', async () => {
    for (const name of [r.heading2, r.bulletList, r.blockquote, r.hardBreak, r.table]) await expect(control(page, name)).toBeDisabled();
    await page.keyboard.press('Shift+Enter');
    // Home moves no caret on a Mac.
    for (const _ of 'Laugardagur') await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    expect((await rows(body))[1]).toEqual(['Laugardagur', '', '']);
  });
  await test.step('its controls', async () => {
    await expect(tools(page).getByText(r.tableCaptionHelp)).toBeVisible();
    await tools(page).getByLabel(r.tableCaption).fill('Opnunartímar');
    await expect(body.getByRole('table', { name: 'Opnunartímar' })).toBeVisible();
    await tools(page).getByRole('button', { name: r.removeColumn }).click();
    await expect(body).toBeFocused();
    await tools(page).getByRole('button', { name: r.addRow }).click();
    await expect(body.locator('table tr')).toHaveCount(4);
    await tools(page).getByRole('button', { name: r.headingColumn }).click();
    await expect(tools(page).getByRole('button', { name: r.headingColumn })).toHaveAttribute('aria-pressed', 'true');
    await saved(page);
  });
  await test.step('removed, and taken back whole', async () => {
    const before = await rows(body);
    await tools(page).getByRole('button', { name: r.removeTable }).click();
    await expect(body.locator('table')).toHaveCount(0);
    await page.getByTestId('undo-line').getByRole('button', { name: t.editor.list.undo }).click();
    expect(await rows(body)).toEqual(before);
    await saved(page);
  });
});

test('cells selected by a drag and with Shift and the arrows, emptied alone; the table is never torn', async ({ page }) => {
  await createEvent(page);
  const body = text(page);
  await body.click();
  await paste(body, '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>');
  const cell = (n: number) => body.locator('td').nth(n);
  await cell(0).hover();
  await page.mouse.down();
  await cell(1).hover();
  await page.mouse.up();
  await expect(body.locator('.selectedCell')).toHaveCount(2);
  await page.keyboard.press('Backspace');
  await expect.poll(() => rows(body)).toEqual([['', ''], ['c', 'd']]);
  await cell(2).click({ position: { x: 2, y: 10 } });
  // The caret is there: the cells of before are selected no more.
  await expect(body.locator('.selectedCell')).toHaveCount(0);
  // A letter, then the cell beside it, and at the table's edge no further.
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe('c');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(body.locator('.selectedCell')).toHaveCount(2);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(body.locator('.selectedCell')).toHaveCount(2);
  // Copied cells into two selected ones go in whole, and the table grows for them.
  await paste(body, '<table><tr><td>1</td><td>2</td><td>3</td></tr><tr><td>4</td><td>5</td><td>6</td></tr></table>');
  await expect.poll(() => rows(body)).toEqual([['', '', ''], ['1', '2', '3'], ['4', '5', '6']]);
  await expect(body.locator('table')).toHaveCount(1);
  await saved(page);
});

test('words dragged from the text into a cell become a line of it', async ({ page }) => {
  await createEvent(page);
  const body = text(page);
  await body.click();
  await paste(body, '<table><tr><td>a</td><td>b</td></tr></table><p>Orð</p>');
  // The paragraph is as wide as the text; the word is at its start.
  const word = (await body.getByText('Orð').boundingBox())!;
  const target = (await body.locator('td').first().boundingBox())!;
  await page.mouse.dblclick(word.x + 10, word.y + word.height / 2);
  await expect.poll(() => page.evaluate(() => getSelection()!.toString().trim())).toBe('Orð');
  // Longer than a third click of the same would be, and then a press that lasts: Chromium takes it for a drag only then.
  await page.waitForTimeout(700);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 8 });
  await page.mouse.move(target.x + 14, target.y + target.height / 2, { steps: 2 });
  await page.mouse.up();
  await expect(body.locator('table')).toHaveCount(1);
  await expect(body.locator('td').first()).toContainText('Orð');
  await expect(body.locator('td').first()).toContainText('a');
  await saved(page);
});

test('„Innskot“: chosen from the menu, its choice, copied, removed and taken back', async ({ page }) => {
  await createEvent(page);
  const body = text(page);
  const card = body.locator('.rt-comp');
  await body.click();
  await control(page, r.component).click();
  await page.getByRole('menuitem', { name: 'Attendance, chart' }).click();
  await expect(card).toHaveAttribute('data-selected', 'true');
  await expect(body).toBeFocused();
  await card.getByRole('combobox').selectOption('line');
  await saved(page);
  await page.reload();
  await expect(card.getByRole('combobox')).toHaveValue('line');

  await card.getByText('Attendance, chart').click();
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(card).toHaveCount(2);
  await page.getByTestId('field-details-component').getByRole('button', { name: r.removeComponent }).click();
  await expect(card).toHaveCount(1);
  await page.getByTestId('undo-line').getByRole('button', { name: t.editor.list.undo }).click();
  await expect(card).toHaveCount(2);
  await saved(page);
});

test('a component put in from a table’s cell goes after the table, and is the one selected', async ({ page }) => {
  await createEvent(page);
  const body = text(page);
  await body.click();
  await paste(body, '<p>orð</p><table><caption>Heiti</caption><tr><td>a</td><td>b</td></tr></table>');
  await expect(tools(page)).toBeVisible();
  await control(page, r.component).click();
  await page.getByRole('menuitem', { name: 'Attendance, chart' }).click();
  await expect(body).toBeFocused();
  await expect(body.locator('.rt-comp')).toHaveAttribute('data-selected', 'true');
  await expect(tools(page)).toHaveCount(0);
  // And stays so: drawing the page anew once took the selection back into the table, when its caption was
  // an element in the text.
  await page.screenshot();
  await page.waitForTimeout(200);
  await expect(body.locator('.rt-comp')).toHaveAttribute('data-selected', 'true');
  await expect(tools(page)).toHaveCount(0);
});

test('at 375 px a wide table scrolls in its own frame, and every control is within the form', async ({ page }) => {
  await createEvent(page);
  await page.setViewportSize({ width: 375, height: 800 });
  const body = text(page);
  await body.click();
  await paste(body, `<table><tr>${'<td>Langt orð</td>'.repeat(8)}</tr></table>`);
  const frame = body.locator('.rt-table');
  expect(await frame.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await frame.locator('td').first().click();
  const box = (await boxOf(page, body).boundingBox())!;
  for (const button of await tools(page).getByRole('button').all()) {
    const b = (await button.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(box.x);
    expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
  }
});

test('a table without a caption is previewed with the gap marked and refused on publish; with one, all three reach the site', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const { slug } = await newDemoEvent(page, `Viðburður með töflu ${randomBytes(3).toString('hex')}`);
  await expect(page.getByLabel(TITLE)).toBeVisible();
  await expect(page.getByLabel(START)).not.toHaveValue('');
  const body = text(page);
  await body.click();
  await page.keyboard.type('Settu `www` hér. ', { delay: 20 });
  await control(page, r.component).click();
  await page.getByRole('menuitem', { name: 'Countdown to the event' }).click();
  await page.keyboard.press('ArrowRight');
  await control(page, r.table).click();
  await page.keyboard.type('Dagur');
  await saved(page);

  const opened = page.context().waitForEvent('page');
  await page.getByRole('button', { name: t.preview.openLabel }).click();
  const preview = await opened;
  await expect(preview.locator('.cms-table caption')).toContainText(t.preview.gap.replace('{reitur}', r.tableCaption));
  // No invisible mark is in the code, which is there to be copied; the words beside it have theirs.
  expect(await preview.locator('code').textContent()).toBe('www');
  await preview.close();

  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByText(t.publish.refusal.tableCaption).first()).toBeVisible(CONFIRMED);
  await body.locator('td').first().click();
  await tools(page).getByLabel(r.tableCaption).fill('Opnunartímar');
  await saved(page);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.live, CONFIRMED);
  const html = await (await fetch(`${DEMO_SITE_URL}/events/${slug}`, { cache: 'no-store' })).text();
  expect(html).toContain('<code>www</code>');
  expect(html).toContain('<caption>Opnunartímar</caption>');
  expect(html).toContain('<th scope="col">Dagur</th>');
  expect(html).toContain('data-insert="countdown"');
});
