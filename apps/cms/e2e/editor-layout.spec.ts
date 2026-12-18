// Where the entry editor's publishing controls stand at each width (decision 103.1; EditorBar): a
// column beside the form from 1280 px, a bar over it below that, and below 1024 px divided between the
// top and the bottom. There is one set of them, always in view. Against the local CMS and stack.
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { createNews } from './support/editor';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const birta = (page: Page) => page.getByRole('button', { name: t.publish.publish, exact: true });
const forskoda = (page: Page) => page.getByRole('button', { name: t.preview.openLabel });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('one set of publishing controls, in view at every width and wherever the page is scrolled', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await createNews(page);
  await page.getByRole('textbox', { name: 'Titill' }).fill('Frétt með löngum titli sem ekki kemst allur fyrir í stikunni yfir forminu');
  await expect(page.getByRole('status')).toHaveText(t.editor.saved, { timeout: 10_000 });
  for (const width of [375, 768, 1023, 1024, 1100, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const to of [0, 1e6]) {
      await page.evaluate((y) => window.scrollTo(0, y), to);
      const at = `${width} px, ${to === 0 ? 'top' : 'bottom'}`;
      await expect.soft(birta(page), at).toHaveCount(1);
      for (const control of [birta(page), forskoda(page), page.getByRole('button', { name: t.entries.bar.history }), page.getByRole('button', { name: t.entries.bar.more })]) await expect.soft(control, at).toBeInViewport({ ratio: 1 });
      await expect.soft(page.getByRole('status'), at).toBeInViewport();
      // Over the form they are one row, whatever the title.
      if (width >= 1024 && width < 1280) expect.soft((await page.locator('.bar').boundingBox())!.height, at).toBeLessThanOrEqual(60);
    }
    expect.soft(await sideways(page), `${width} px`).toBeLessThanOrEqual(0);
    const form = (await page.locator('.ed-page').boundingBox())!;
    const button = (await birta(page).boundingBox())!;
    expect.soft(button.x > form.x + form.width, `beside the form at ${width} px`).toBe(width >= 1280);
  }
});

test('a long entry has a way around its sections beside it, and the title says it can be typed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await createNews(page);
  const nav = page.getByRole('navigation', { name: t.editor.sections });
  const sections = await nav.getByRole('link').allTextContents();
  expect(sections.length).toBeGreaterThanOrEqual(3);
  const last = sections.at(-1)!;
  await nav.getByRole('link', { name: last }).click();
  await expect(page.getByRole('region', { name: last })).toBeFocused();
  await expect(page.getByRole('region', { name: last })).toBeInViewport();
  await expect(page).not.toHaveURL(/#/);
  // A field named as its section is named once on the screen, by the section.
  const named = await page.getByRole('region', { name: 'Texti' }).getByText('Texti', { exact: true }).evaluateAll((all) => all.filter((el) => el.getBoundingClientRect().width > 1).length);
  expect(named).toBe(1);
  // The pencil is the title's own label.
  await page.locator('.ed-title-pen').click();
  await expect(page.getByRole('textbox', { name: 'Titill' })).toBeFocused();
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect(nav).toBeHidden();
});

// A phone's corners and home indicator can't be had here, so their insets are given to the page.
test('on a phone the pinned controls stand clear of the edges, and under a dialog', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await createNews(page);
  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(viewport).toContain('viewport-fit=cover');
  expect(viewport).toContain('interactive-widget=resizes-visual');

  await page.addStyleTag({ content: ':root { --safe-t: 20px; --safe-b: 34px; --safe-l: 47px; --safe-r: 47px; }' });
  const button = (await birta(page).boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(812 - 34);
  expect(button.x + button.width).toBeLessThanOrEqual(375 - 47);
  expect((await forskoda(page).boundingBox())!.x).toBeGreaterThanOrEqual(47);
  expect((await page.locator('.bar').boundingBox())!.x).toBeGreaterThanOrEqual(47);
  expect(await sideways(page)).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: t.entries.bar.history }).click();
  await expect(page.getByTestId('history-panel')).toBeVisible();
  const covered = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('dialog') !== null, { x: button.x + 10, y: button.y + 10 });
  expect(covered).toBe(true);
});
