// Self-service editor invitations in the browser (decision 94): an editor invites from the account
// page; a new person follows Auth's mail, chooses a name and password and accepts; an existing account
// follows the CMS's own mail; cancelling, an expired invitation, and the refusals an inviter meets. The
// rules are the database's (supabase/tests/database/126). Screenshots go where CMS_SHOTS says, if set.
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { arrangeAccount, arrangeDemoAccount, expireInvitation, removeUser, resetInvitations } from './support/console-admin';
import { CMS_URL, PLATFORM_ADMIN_MAILBOX, requireLoopback } from './support/local';
import { confirmLinkOf, messageIds, waitForNewMessage } from './support/mailpit';
import { openLink, signIn, submitSignIn } from './support/sign-in';
import { expect, newLoopbackContext, test } from './support/test';

const address = () => `invited-${randomBytes(5).toString('hex')}@test.local`;
const editors = (page: Page) => page.getByTestId('editors');
const invitation = (page: Page, email: string) => page.getByTestId('invitation').filter({ hasText: email });
const field = (page: Page) => page.getByRole('textbox', { name: t.login.emailLabel, exact: true });
const said = (page: Page, text: string): Locator => page.getByRole('main').getByRole('status').filter({ hasText: text });
const withEmail = (text: string, email: string) => text.replace('{email}', email);

async function shoot(page: Page, name: string): Promise<void> {
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} at ${width}`).toBeLessThanOrEqual(0);
    if (process.env.CMS_SHOTS) {
      mkdirSync(process.env.CMS_SHOTS, { recursive: true });
      await page.screenshot({ path: join(process.env.CMS_SHOTS, `${name}-${width}.png`), fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

/** Opens an invitation's menu with the keyboard and chooses from it. */
async function choose(page: Page, email: string, item: string): Promise<void> {
  await invitation(page, email).getByRole('button', { name: withEmail(t.editors.more, email) }).press('Enter');
  await page.getByRole('menuitem', { name: item }).press('Enter');
}

/** Opens the form with the keyboard, types the address and sends it with Enter. */
async function invite(page: Page, email: string): Promise<void> {
  if ((await field(page).count()) === 0) {
    await page.getByRole('button', { name: t.editors.invite }).press('Enter');
    await expect(field(page)).toBeFocused();
  }
  await field(page).fill(email);
  await field(page).press('Enter');
}

let inviter: { id: string; email: string };
test.beforeEach(async ({ page }) => {
  test.setTimeout(90_000);
  await resetInvitations();
  inviter = await arrangeDemoAccount();
  await signIn(page, inviter.email);
  await page.goto('/t/demo/account');
  await expect(editors(page)).toContainText(inviter.email);
});
test.afterEach(async () => {
  await removeUser(inviter.id);
  await resetInvitations();
});

test('a new person: invited by address, sets a name and password, accepts, and both see each other', async ({ page, browser }) => {
  const email = address();
  await shoot(page, 'editors');

  await test.step('the form, and an address that is none', async () => {
    await invite(page, 'ekki netfang');
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(t.editors.invalidEmail);
    await expect(field(page)).toBeFocused();
    await shoot(page, 'editors-form-error');
  });

  await test.step('sent: said, listed, and the focus is back on the button', async () => {
    await invite(page, email.toUpperCase());
    await expect(said(page, withEmail(t.editors.sent, email))).toBeVisible();
    await expect(page.getByRole('button', { name: t.editors.invite })).toBeFocused();
    await expect(invitation(page, email)).toContainText('Boð sent');
    // One that was sent needs nothing: „Senda aftur“ waits in its menu.
    await expect(invitation(page, email).getByRole('button', { name: t.editors.resend })).toHaveCount(0);
    await shoot(page, 'editors-sent');
  });

  const context = await newLoopbackContext(browser);
  const guest = await context.newPage();
  try {
    const link = confirmLinkOf((await waitForNewMessage(email, new Set()))!);
    await openLink(guest, link);
    await guest.getByRole('button', { name: t.confirm.submit }).click();
    await expect(guest.getByRole('heading', { level: 1 })).toHaveText(t.password.titleInvite);
    await guest.getByLabel(t.account.name).fill('Guðrún Ýr Þórsdóttir');
    await guest.getByLabel(t.password.label).fill(`nýtt ${randomBytes(6).toString('hex')}`);
    await guest.getByRole('button', { name: t.password.submitInvite, exact: true }).click();

    await test.step('the invitation names the site, and gives nothing until it is accepted', async () => {
      await guest.waitForURL(`${CMS_URL}/invitation`);
      await expect(guest.getByText(t.invitation.text.replace('{site}', 'Demo'))).toBeVisible();
      expect((await context.request.get(`${CMS_URL}/t/demo`)).status()).toBe(404);
      await shoot(guest, 'invitation');
    });

    const before = await messageIds(PLATFORM_ADMIN_MAILBOX);
    await guest.getByRole('button', { name: t.invitation.accept }).press('Enter');
    await guest.waitForURL(`${CMS_URL}/t/demo`);

    await test.step('the platform admin is told once', async () => {
      const notice = (await waitForNewMessage(PLATFORM_ADMIN_MAILBOX, before))!;
      expect(notice.Subject).toBe('[Litljómi CMS] New editor: Demo');
      await guest.waitForTimeout(500);
      expect((await messageIds(PLATFORM_ADMIN_MAILBOX)).size).toBe(before.size + 1);
    });

    await guest.goto('/t/demo/account');
    await expect(editors(guest)).toContainText(inviter.email);
    await page.reload();
    await expect(editors(page)).toContainText('Guðrún Ýr Þórsdóttir');
    await expect(editors(page)).toContainText(email);
    await expect(invitation(page, email)).toHaveCount(0);
    await shoot(page, 'editors-accepted');

    await invite(page, email);
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(withEmail(t.editors.alreadyEditor, email));
  } finally {
    await context.close();
  }
});

test('an existing account: the mail leads through sign-in to the invitation; another account sees none', async ({ page, browser }) => {
  const person = await arrangeAccount();
  const context = await newLoopbackContext(browser);
  try {
    const seen = await messageIds(person.email);
    await invite(page, person.email);
    await expect(said(page, withEmail(t.editors.sent, person.email))).toBeVisible();
    const mail = (await waitForNewMessage(person.email, seen))!;
    const links = [...mail.HTML.matchAll(/href="([^"]+)"/g)].map((m) => requireLoopback(m[1]!));
    expect(links.map((l) => `${l.pathname}${l.search}`)).toEqual(['/login?next=/invitation', '/login?next=/invitation']);

    // The inviter, signed in, opens the same address: nothing waits for that account.
    await page.goto('/invitation');
    await expect(page.getByRole('main')).toContainText(t.invitation.none);
    await expect(page.getByRole('main')).toContainText(inviter.email);
    await shoot(page, 'invitation-none');

    const guest = await context.newPage();
    if (process.env.CMS_SHOTS) {
      const reader = await context.newPage();
      await reader.setContent(mail.HTML);
      await shoot(reader, 'email-existing-account');
      await reader.close();
    }
    expect((await signIn(guest, person.email, undefined, '?next=/invitation')).pathname).toBe('/invitation');
    await guest.getByRole('button', { name: t.invitation.accept }).click();
    await guest.waitForURL(`${CMS_URL}/t/demo`);
  } finally {
    await context.close();
    await removeUser(person.id);
  }
});

test('cancelled, expired and sent again', async ({ page, browser }) => {
  const [cancelled, late] = [address(), address()];
  await invite(page, cancelled);
  await expect(invitation(page, cancelled)).toBeVisible();
  await invite(page, late);
  await expect(invitation(page, late)).toBeVisible();
  await expireInvitation(late);
  await page.reload();
  await expect(invitation(page, late)).toContainText(t.editors.pendingExpired);
  await shoot(page, 'editors-pending');

  await test.step('within a minute of the last mail, another is refused and said so', async () => {
    await invitation(page, late).getByRole('button', { name: t.editors.resend }).click();
    await expect(said(page, t.editors.rateLimited)).toBeVisible();
    await expect(invitation(page, late)).toBeVisible();
    await expect(invitation(page, late).getByRole('button', { name: withEmail(t.editors.more, late) })).toBeFocused();
  });

  await test.step('„Afturkalla boð“ acts at once and keeps the focus in the section', async () => {
    await choose(page, cancelled, t.editors.cancel);
    await expect(said(page, t.editors.cancelled)).toBeVisible();
    await expect(invitation(page, cancelled)).toHaveCount(0);
    await expect(page.getByRole('button', { name: t.editors.invite })).toBeFocused();
    await shoot(page, 'editors-cancelled');
  });

  await test.step("the cancelled invitation's link makes an account with no site", async () => {
    const context = await newLoopbackContext(browser);
    try {
      const guest = await context.newPage();
      await openLink(guest, confirmLinkOf((await waitForNewMessage(cancelled, new Set()))!));
      await guest.getByRole('button', { name: t.confirm.submit }).click();
      await guest.getByLabel(t.account.name).fill('Of Seinn');
      await guest.getByLabel(t.password.label).fill('of seint 123');
      await guest.getByRole('button', { name: t.password.submitInvite, exact: true }).click();
      await guest.waitForURL(`${CMS_URL}/`);
      await expect(guest.getByText(t.tenants.none)).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

test('signed out, the invitation page asks for a sign-in', async ({ browser }) => {
  const context = await newLoopbackContext(browser);
  try {
    const guest = await context.newPage();
    await guest.goto('/invitation');
    await expect(guest).toHaveURL(`${CMS_URL}/login`);
    await submitSignIn(guest, inviter.email, 'rangt lykilorð', '?next=/invitation');
    await expect(guest.getByRole('main').getByRole('alert')).toHaveText(t.login.failed);
  } finally {
    await context.close();
  }
});
