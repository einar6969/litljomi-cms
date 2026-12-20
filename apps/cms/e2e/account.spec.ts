// The account page (Einar, 2026-11-17): the sidebar's account entry says who is signed in and opens
// it; it shows the account's address and tenant, changes the password and holds "Skrá út".
//
// The password form signs in with the current password from the browser, then sets the new one
// (src/account/ChangePasswordForm.tsx). A change ends the account's other sessions, which the fixed
// personas' stored sessions must keep, so every change here is made by a throwaway account
// (support/console-admin.ts); the personas only meet refusals, which change nothing.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { arrangeAccount, arrangeDemoAccount, arrangeTotpAdmin, removeUser, sessionCount } from './support/console-admin';
import { pressTab } from './support/keyboard';
import { CMS_URL } from './support/local';
import { confirmLinkOf, messageIds, waitForNewMessage } from './support/mailpit';
import { PERSONA_EMAILS, PERSONA_PASSWORD } from './support/personas';
import { openAccount, signIn, signOutFromEditor, submitSignIn } from './support/sign-in';
import { expect, newLoopbackContext, test } from './support/test';
import { totp, wrongCode } from './support/totp';

const newPassword = () => `nýtt ${randomBytes(6).toString('hex')}`;
const current = (page: Page) => page.getByLabel(t.account.currentPassword);
const next = (page: Page) => page.getByLabel(t.password.label);
const save = (page: Page) => page.getByRole('button', { name: t.password.submit });

/** Opens the password row's form in place (PasswordRow) unless it is open, its first field focused. */
async function openForm(page: Page): Promise<void> {
  if ((await current(page).count()) > 0) return;
  await page.getByRole('button', { name: t.account.changePassword }).click();
  await expect(current(page)).toBeFocused();
}

async function change(page: Page, from: string, to: string, code?: string): Promise<void> {
  await openForm(page);
  await current(page).fill(from);
  await next(page).fill(to);
  if (code !== undefined) await page.getByLabel(t.password.codeLabel).fill(code);
  await save(page).click();
}

for (const [name, viewport] of [
  ['beside the work', { width: 1280, height: 800 }],
  ['in the phone menu', { width: 375, height: 760 }],
] as const) {
  test(`the sidebar's account entry, ${name}: who is signed in, the account page, refusals said under their fields, "Skrá út"`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const email = PERSONA_EMAILS.editor_demo;
    await signIn(page, email);
    await page.goto('/t/demo/event');

    await test.step('the entry names the account, and „Skrá út“ waits in its menu', async () => {
      await expect(page.getByRole('button', { name: t.app.signOut })).toHaveCount(0);
      await openAccount(page);
      await expect(page).toHaveURL(`${CMS_URL}/t/demo/account`);
      await expect(page).toHaveTitle(new RegExp(`^${t.account.title} \\| `));
      await expect(page.getByTestId('account-entry')).toContainText(email);
      await expect(page.getByTestId('account-entry')).toHaveAttribute('aria-current', 'page');
      // The drawer closed with the navigation.
      if (viewport.width < 1024) await expect(page.getByTestId('account-entry')).toBeHidden();
    });

    await test.step('the details are shown, not edited', async () => {
      await expect(page.getByTestId('account-email')).toHaveText(email);
      // No field until the password row opens its form; then only the two passwords: the address is text.
      await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0);
      await openForm(page);
      await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(2);
      await expect(page.getByRole('main').locator('input:not([type="password"]):not([hidden])')).toHaveCount(0);
      // Nothing is wider than a phone's screen.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });

    await test.step('"Sýna lykilorð" shows what is typed in its own field only, and hides it again', async () => {
      const [showCurrent, showNew] = await page.getByRole('main').getByRole('button', { name: t.password.show }).all();
      await next(page).fill('sýnilegt');
      await expect(next(page)).toHaveAttribute('type', 'password');
      await showNew!.click();
      await expect(next(page)).toHaveAttribute('type', 'text');
      await expect(next(page)).toHaveValue('sýnilegt');
      await expect(current(page)).toHaveAttribute('type', 'password');
      await expect(showCurrent!).toHaveAttribute('aria-pressed', 'false');
      // The button sits inside the field's end, and submits nothing.
      const [field, button] = [await next(page).boundingBox(), await showNew!.boundingBox()];
      expect(button!.x + button!.width).toBeLessThanOrEqual(field!.x + field!.width);
      expect(button!.y).toBeGreaterThanOrEqual(field!.y);
      await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
      await showNew!.click();
      await expect(next(page)).toHaveAttribute('type', 'password');
    });

    await test.step('a wrong current password is said under that field, which takes the focus', async () => {
      await change(page, 'ekki rétta lykilorðið', newPassword());
      await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.account.wrongCurrent);
      await expect(current(page)).toBeFocused();
      await expect(current(page)).toHaveValue('');
      await expect(current(page)).toHaveAttribute('aria-invalid', 'true');
    });

    await test.step('a too-short new password is said under that field', async () => {
      await change(page, PERSONA_PASSWORD, 'abc');
      await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.password.tooShort);
      await expect(next(page)).toBeFocused();
      await expect(current(page)).toHaveValue(PERSONA_PASSWORD);
      await expect(page.getByRole('main').getByRole('status')).toBeHidden();
    });

    await test.step('nothing was changed: the editor is still signed in, and signs out from here', async () => {
      await page.reload();
      await expect(page).toHaveURL(`${CMS_URL}/t/demo/account`);
      await signOutFromEditor(page);
      expect((await signIn(page, email)).pathname).toBe('/t/demo');
    });
  });
}

test('the „Nafn“ row: a name given here shows at once in the sidebar and the start page\'s greeting', async ({ page }) => {
  const { id, email } = await arrangeDemoAccount();
  try {
    await signIn(page, email, PERSONA_PASSWORD);
    await page.goto('/t/demo');
    await expect(page.locator('.greet')).toHaveText(/^(Góðan daginn|Gott kvöld|Gaman að sjá þig)\.$/);
    await expect(page.getByTestId('account-name')).toHaveText(t.account.title);

    await page.goto('/t/demo/account');
    await expect(page.getByTestId('account-name-value')).toHaveText(t.account.nameNone);
    await page.getByRole('button', { name: t.account.changeName }).click();
    const field = page.getByRole('textbox', { name: t.account.name });
    await expect(field).toBeFocused();

    await test.step('a name with no letter is refused under the field', async () => {
      await field.fill('   ');
      await page.getByRole('button', { name: t.account.saveName }).click();
      await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.account.nameRequired);
      await expect(field).toBeFocused();
    });

    await test.step('„Hætta við“ closes the field and gives the focus back', async () => {
      await page.getByRole('button', { name: t.trash.cancel }).click();
      await expect(page.getByRole('button', { name: t.account.changeName })).toBeFocused();
      await expect(page.getByTestId('account-name-value')).toHaveText(t.account.nameNone);
    });

    await test.step('a saved name shows in the row and the sidebar without reloading, and is said', async () => {
      await page.getByRole('button', { name: t.account.changeName }).click();
      await field.fill('  Jón-Gunnar   Ólafsson ');
      await page.getByRole('button', { name: t.account.saveName }).click();
      await expect(page.getByRole('main').getByRole('status')).toHaveText(t.account.nameChanged);
      await expect(page.getByTestId('account-name-value')).toHaveText('Jón-Gunnar Ólafsson');
      await expect(page.getByTestId('account-name')).toHaveText('Jón-Gunnar Ólafsson');
      await expect(page.getByRole('button', { name: t.account.changeName })).toBeFocused();
    });

    await test.step('the start page greets by the first word of the name, and it lasts', async () => {
      await page.goto('/t/demo');
      await expect(page.locator('.greet')).toHaveText(/^(Góðan daginn|Gott kvöld|Gaman að sjá þig), Jón-Gunnar\.$/);
      await expect(page.locator('h1.kicker')).toBeVisible();
      await page.reload();
      await expect(page.getByTestId('account-name')).toHaveText('Jón-Gunnar Ólafsson');
    });
  } finally {
    await removeUser(id);
  }
});

test('a password change: this browser stays signed in, another device is signed out, and only the new password signs in', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const { id, email } = await arrangeAccount();
  const password = newPassword();
  const otherDevice = await newLoopbackContext(browser);
  try {
    const other = await otherDevice.newPage();
    expect((await signIn(other, email)).pathname).toBe('/');
    // No tenant: the account page outside one, from the tenant picker's sidebar.
    expect((await signIn(page, email)).pathname).toBe('/');
    await openAccount(page);
    await expect(page).toHaveURL(`${CMS_URL}/account`);
    // A second tab of this browser, open before the change.
    const tab = await page.context().newPage();
    await tab.goto('/account');

    // The form signs in with the current password, which makes a session, and ends the one the
    // browser held before: a refused new password leaves Auth with as many sessions as before.
    await test.step('a refused new password after a right current one leaves no extra session in Auth', async () => {
      const before = await sessionCount(id);
      expect(before).toBe(2);
      await change(page, PERSONA_PASSWORD, 'abc');
      await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.password.tooShort);
      expect(await sessionCount(id)).toBe(before);
    });

    await change(page, PERSONA_PASSWORD, password);
    await expect(page.getByRole('main').getByRole('status')).toHaveText(t.account.changed);
    // The form closes with the change, and its button takes the focus back.
    await expect(current(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: t.account.changePassword })).toBeFocused();

    await test.step('this browser stays signed in, in both tabs', async () => {
      await page.reload();
      await expect(page.getByTestId('account-email')).toHaveText(email);
      await tab.reload();
      await expect(tab.getByTestId('account-email')).toHaveText(email);
      await tab.close();
    });

    await test.step('the other device is signed out', async () => {
      await other.goto('/account');
      await expect(other).toHaveURL(new RegExp(`^${CMS_URL}/login`));
    });

    await test.step('the same password again is refused', async () => {
      await change(page, password, password);
      await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.password.same);
    });

    await test.step('after signing out, the new password signs in and the old one no longer', async () => {
      await signOutFromEditor(page);
      await submitSignIn(page, email, PERSONA_PASSWORD);
      await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.login.failed);
      expect((await signIn(page, email, password)).pathname).toBe('/');
    });
  } finally {
    await otherDevice.close();
    await removeUser(id);
  }
});

// Auth sets the password of an account with a verified factor only from an aal2 session (§4.4).
test('an account with an authenticator gives its code with the passwords', async ({ page }) => {
  test.setTimeout(60_000);
  const { id, email, secret } = await arrangeTotpAdmin();
  const password = newPassword();
  try {
    await signIn(page, email);
    await page.goto('/account');
    await openForm(page);
    await expect(page.getByLabel(t.password.codeLabel)).toBeVisible();

    await change(page, PERSONA_PASSWORD, password, wrongCode(secret));
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.password.codeRefused);
    await expect(page.getByLabel(t.password.codeLabel)).toBeFocused();

    await page.getByLabel(t.password.codeLabel).fill(totp(secret));
    await save(page).click();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(t.account.changed);

    await signOutFromEditor(page);
    await submitSignIn(page, email, PERSONA_PASSWORD);
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.login.failed);
  } finally {
    await removeUser(id);
  }
});

/** Asks for a reset from the open account page, by keyboard alone, and gives the mailed link. */
async function askForReset(page: Page, email: string): Promise<URL> {
  const seen = await messageIds(email);
  await openForm(page);
  // After the field and its "Sýna lykilorð".
  await pressTab(page);
  await pressTab(page);
  await expect(page.getByRole('button', { name: t.login.forgotLink })).toBeFocused();
  await page.keyboard.press('Enter');
  const ask = page.getByRole('group', { name: t.account.resetTitle });
  await expect(ask).toBeFocused();
  await expect(ask).toHaveAccessibleDescription(t.account.resetText.replace('{email}', email));
  await pressTab(page);
  await expect(page.getByRole('button', { name: t.account.resetSend })).toBeFocused();
  await page.keyboard.press('Enter');
  const asked = page.getByRole('group', { name: t.account.resetAskedTitle });
  await expect(asked).toBeFocused();
  await expect(asked).toHaveAccessibleDescription(t.account.resetAsked);
  const message = await waitForNewMessage(email, seen);
  if (!message) throw new Error(`no mail arrived for ${email}`);
  const link = confirmLinkOf(message);
  expect(link.searchParams.get('type')).toBe('recovery');
  return link;
}

test('a forgotten password, from the account page: the link is mailed while signed in, and sets a new one', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const { id, email } = await arrangeAccount();
  const password = newPassword();
  const otherDevice = await newLoopbackContext(browser);
  try {
    const other = await otherDevice.newPage();
    await signIn(other, email);
    await signIn(page, email);
    await page.goto('/account');

    await test.step('„Hætta við“ goes back to the form and sends nothing', async () => {
      const seen = await messageIds(email);
      await openForm(page);
      await page.getByRole('button', { name: t.login.forgotLink }).click();
      await expect(current(page)).toHaveCount(0);
      await page.getByRole('button', { name: t.trash.cancel }).click();
      await expect(page.getByRole('button', { name: t.login.forgotLink })).toBeFocused();
      expect(await waitForNewMessage(email, seen, 1_000)).toBeNull();
      await page.reload();
    });

    const link = await askForReset(page, email);
    await test.step('asking ends no session, here or elsewhere; „Til baka“ closes the row', async () => {
      await page.getByRole('button', { name: t.account.resetBack }).click();
      await expect(page.getByRole('button', { name: t.account.changePassword })).toBeFocused();
      await page.reload();
      await expect(page.getByTestId('account-email')).toHaveText(email);
      await other.reload();
      await expect(other).not.toHaveURL(/login/);
      expect(await sessionCount(id)).toBe(2);
    });

    await test.step('the link, opened in this browser, sets the new password without asking for the old one', async () => {
      await page.goto(link.href);
      await page.getByRole('button', { name: t.confirm.submit }).click();
      await page.waitForURL(`${CMS_URL}/auth/password`);
      await next(page).fill(password);
      await save(page).click();
      await page.waitForURL(`${CMS_URL}/`);
      await other.goto('/account');
      await expect(other).toHaveURL(new RegExp(`^${CMS_URL}/login`));
    });

    await test.step('the new password signs in and the old one no longer', async () => {
      await signOutFromEditor(page);
      await submitSignIn(page, email, PERSONA_PASSWORD);
      await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.login.failed);
      expect((await signIn(page, email, password)).pathname).toBe('/');
    });
  } finally {
    await otherDevice.close();
    await removeUser(id);
  }
});

// The reset is no way round the authenticator: its link's session is aal1, also in a signed-in browser.
test('a forgotten password, from the account page of an account with an authenticator: the code comes before the new password', async ({ page }) => {
  test.setTimeout(60_000);
  const { id, email, secret } = await arrangeTotpAdmin();
  try {
    await signIn(page, email);
    await page.goto('/account');
    await page.goto((await askForReset(page, email)).href);
    await page.getByRole('button', { name: t.confirm.submit }).click();
    await page.waitForURL(`${CMS_URL}/auth/password`);
    await expect(next(page)).toHaveCount(0);
    await page.getByLabel(t.password.codeLabel).fill(totp(secret));
    await page.getByRole('button', { name: t.password.codeSubmit }).click();
    await next(page).fill(newPassword());
    await save(page).click();
    await page.waitForURL(`${CMS_URL}/`);
  } finally {
    await removeUser(id);
  }
});
