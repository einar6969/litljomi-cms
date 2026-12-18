// The sidebar's "Hjálp" dialog returns focus to its trigger on every way of closing (Escape, "Loka",
// a click on the backdrop), at desktop width and from the mobile drawer. jsdom cannot show this: the
// native modal makes the rest of the page inert, so focus() from the close handler did nothing and
// focus fell to <body>. Below the drawer, Escape also closes the drawer, so the menu button takes it.
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_labak') });

const dialog = (page: Page) => page.getByTestId('help-dialog');
const activeName = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim() ?? document.activeElement?.tagName);

async function closeBy(page: Page, how: 'escape' | 'button' | 'backdrop') {
  if (how === 'escape') await page.keyboard.press('Escape');
  else if (how === 'button') await dialog(page).getByRole('button', { name: t.app.helpDialog.close }).click();
  else await page.mouse.click(2, 2);
  await expect(dialog(page)).toHaveCount(0);
}

const WAYS = ['escape', 'button', 'backdrop'] as const;

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  for (const how of WAYS) {
    test(`opened from the keyboard, closed by ${how}: focus is on "Hjálp"`, async ({ page }) => {
      await page.goto('/t/labak');
      const trigger = page.locator('aside').getByRole('button', { name: t.app.help });
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page).getByRole('button', { name: t.app.helpDialog.close })).toBeFocused();
      await closeBy(page, how);
      await expect(trigger).toBeFocused();
    });
  }
});

test('the address is copied with the button beside it, which says so', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Clipboard permissions are granted by name in Chromium alone.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/t/labak');
  await page.locator('aside').getByRole('button', { name: t.app.help }).click();
  await dialog(page).getByRole('button', { name: t.app.helpDialog.copy }).click();
  await expect(page.getByTestId('help-copied')).toHaveText(t.app.helpDialog.copied);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(t.app.helpEmail);
});

test.describe('mobile drawer', () => {
  test.use({ viewport: { width: 375, height: 800 } });
  const menu = (page: Page) => page.getByRole('button', { name: t.app.menu, exact: true }).first();

  async function openFromDrawer(page: Page) {
    await page.goto('/t/labak');
    await menu(page).focus();
    await page.keyboard.press('Enter');
    const trigger = page.locator('aside').getByRole('button', { name: t.app.help });
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    return trigger;
  }

  // Escape reaches the drawer's own handler too, so the drawer closes and "Hjálp" is hidden again.
  test('closed by Escape: the drawer closes with it and focus goes to the menu button', async ({ page }) => {
    await openFromDrawer(page);
    await closeBy(page, 'escape');
    await expect(menu(page)).toBeFocused();
  });

  for (const how of ['button', 'backdrop'] as const) {
    test(`closed by ${how}: the drawer is still open and focus is on "Hjálp"`, async ({ page }) => {
      const trigger = await openFromDrawer(page);
      await closeBy(page, how);
      await expect(trigger).toBeFocused();
      expect(await activeName(page)).toBe(t.app.help);
    });
  }
});
