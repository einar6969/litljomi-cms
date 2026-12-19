// The Tab key as a person presses it. Safari on a Mac passes over buttons and links with Tab alone and
// stops at them with Option+Tab (its default), and Playwright's WebKit does the same. So there the
// tests press Option+Tab, and the order of focus is checked in both engines instead of skipped in one.
import type { Page } from '@playwright/test';

export async function pressTab(page: Page, direction: 'forward' | 'back' = 'forward'): Promise<void> {
  const safari = process.platform === 'darwin' && page.context().browser()?.browserType().name() === 'webkit';
  await page.keyboard.press(`${safari ? 'Alt+' : ''}${direction === 'back' ? 'Shift+' : ''}Tab`);
}
