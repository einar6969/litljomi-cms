// TEMPORARY, not committed: the screenshots of Phase C workstream 3 for Einar's look, at 1440 and
// 375 px, into the gitignored e2e-screenshots/ws3/.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { sessionState } from './support/session';
import { signIn } from './support/sign-in';
import { expect, test } from './support/test';

const SHOTS = join(import.meta.dirname, '..', 'e2e-screenshots', 'ws3');

async function shoot(page: Page, name: string, fullPage = true): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: join(SHOTS, `${name}-${width}.png`), fullPage });
  }
}

test.describe('signed out', () => {
  test('sign-in and forgot', async ({ page }) => {
    await page.goto('/login');
    await shoot(page, '01-sign-in');
    await page.goto('/login/forgot');
    await shoot(page, '02-forgot');
  });

  test('no tenant and not found', async ({ page }) => {
    await signIn(page, 'outsider@test.local');
    await page.goto('/');
    await shoot(page, '09-chooser-empty');
    await page.goto('/t/no-such-tenant-xyz');
    await shoot(page, '10-not-found');
  });
});

test.describe('demo editor', () => {
  test.use({ storageState: sessionState('editor_demo') });

  test('home, account, trash, help', async ({ page }) => {
    await page.goto('/t/demo');
    await expect(page.locator('#site-state')).toBeVisible();
    await shoot(page, '03-home');

    await page.goto('/t/demo/account');
    await shoot(page, '04-account');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: t.account.changePassword }).click();
    await shoot(page, '05-account-form-open');

    await page.goto('/t/demo/trash');
    await shoot(page, '06-trash');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: t.trash.purge }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shoot(page, '07-trash-purge-question', false);
    await page.getByRole('button', { name: t.trash.cancel }).click();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('aside').getByRole('button', { name: t.app.help }).click();
    await expect(page.getByTestId('help-dialog')).toBeVisible();
    await page.screenshot({ path: join(SHOTS, '08-help-1440.png') });
  });
});
