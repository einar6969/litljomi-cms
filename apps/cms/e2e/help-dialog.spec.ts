// The sidebar's "Hjálp" dialog returns focus to its trigger on every way of closing (Escape, "Loka",
// a click on the backdrop), at desktop width and from the mobile drawer. jsdom cannot show this: the
// native modal makes the rest of the page inert, so focus() from the close handler did nothing and
// focus fell to <body>. Below the drawer, Escape also closes the drawer, so the menu button takes it.
//
// The request for help in it (SV-01; decision 113.3): with the tenant's switch `help_request` off, as it
// is for every spec above, the dialog has no form; with it on, a request goes to Litljómi's help address
// with the editor as Reply-To and the page it was written on, the editor gets a receipt, a failure is said
// in place with the words kept, and the address stays. The mails are read from the slot's Mailpit.
import type { Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { clearHelpRequests, setSwitch } from './support/console-admin';
import { CMS_URL, MAILPIT_URL, requireLoopback } from './support/local';
import { PERSONA_EMAILS } from './support/personas';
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

// ---------------------------------------------------------------------------
// The request for help (SV-01).
const r = t.app.helpDialog.request;
const form = (page: Page) => dialog(page).getByTestId('help-request');
const box = (page: Page) => form(page).getByLabel(r.label);
const openHelp = async (page: Page, path = '/t/labak') => {
  await page.goto(path);
  await page.locator('aside').getByRole('button', { name: t.app.help }).click();
  await expect(dialog(page)).toBeVisible();
};

type Mail = { ID: string; To: { Address: string }[]; ReplyTo: { Address: string }[]; Subject: string; Text: string };
/** Every mail in the slot's Mailpit whose text holds `mark`, a word of this run's own. */
async function mailsWith(mark: string): Promise<Mail[]> {
  const list = (await (await fetch(requireLoopback(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`"${mark}"`)}&limit=50`))).json()) as { messages?: { ID: string }[] };
  return Promise.all((list.messages ?? []).map(async (m) => (await (await fetch(requireLoopback(`${MAILPIT_URL}/api/v1/message/${m.ID}`))).json()) as Mail));
}
const receipts = async (): Promise<number> => {
  const query = encodeURIComponent(`to:"${PERSONA_EMAILS.editor_labak}" subject:"Beiðnin þín er komin til Litljóma"`);
  const list = (await (await fetch(requireLoopback(`${MAILPIT_URL}/api/v1/search?query=${query}&limit=200`))).json()) as { messages?: unknown[] };
  return (list.messages ?? []).length;
};

test('with the switch off the dialog has no form: the address, its copy button and the mail link, as before', async ({ page }) => {
  await setSwitch('labak', 'help_request', false);
  await openHelp(page);
  await expect(dialog(page).locator('code')).toHaveText(t.app.helpEmail);
  await expect(dialog(page).getByRole('link', { name: t.app.helpDialog.send })).toHaveAttribute('href', `mailto:${t.app.helpEmail}`);
  await expect(form(page)).toHaveCount(0);
  await expect(dialog(page).locator('textarea')).toHaveCount(0);
  await expect(dialog(page).getByText(r.or)).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeAll(async () => {
    await clearHelpRequests('labak');
    await setSwitch('labak', 'help_request', true);
  });
  test.afterAll(async () => {
    await setSwitch('labak', 'help_request', false);
    await clearHelpRequests('labak');
  });

  test('a request reaches Litljómi with its context and can be answered, and the editor gets a receipt', async ({ page }) => {
    const mark = `hjalp-${Date.now()}`;
    const had = await receipts();
    await openHelp(page, '/t/labak/assets');
    await expect(form(page)).toBeVisible();
    // The address stays, under the form, as the other way.
    await expect(dialog(page).getByText(r.attached)).toBeVisible();
    await expect(dialog(page).getByText(r.or)).toBeVisible();
    await expect(dialog(page).locator('code')).toHaveText(t.app.helpEmail);
    const send = form(page).getByRole('button', { name: r.send });
    await expect(send).toBeDisabled();
    await box(page).fill(`Myndin birtist ekki. ${mark}`);
    await send.click();
    await expect(dialog(page).getByTestId('help-request-sent')).toHaveText(r.sent);
    await expect(form(page)).toHaveCount(0);
    await expect(dialog(page).locator('code')).toHaveText(t.app.helpEmail);

    await expect.poll(async () => (await mailsWith(mark)).length).toBe(1);
    const [mail] = await mailsWith(mark);
    expect(mail!.To.map((x) => x.Address)).toEqual([t.app.helpEmail]);
    expect(mail!.ReplyTo.map((x) => x.Address)).toEqual([PERSONA_EMAILS.editor_labak]);
    expect(mail!.Subject).toMatch(/^Beiðni um aðstoð: /);
    expect(mail!.Text).toContain(`Myndin birtist ekki. ${mark}`);
    expect(mail!.Text).toContain(`Síða: ${CMS_URL}/t/labak/assets`);
    expect(mail!.Text).toContain('Gluggi: 1440 × 900');
    expect(mail!.Text).toMatch(/Vafri: Mozilla\/5\.0 /);
    // One receipt, to the editor, which quotes nothing of the request.
    await expect.poll(receipts).toBe(had + 1);
  });

  test('while a request is on its way nothing closes the dialog, and a failure is then said with the words still there', async ({ page }) => {
    await openHelp(page);
    const words = `Bíður ${Date.now()}`;
    await box(page).fill(words);
    // The server action's answer is held until every way out has been tried, and is then lost.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/t/labak', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      await held;
      await route.abort();
    });
    await form(page).getByRole('button', { name: r.send }).click();
    await expect(form(page).getByRole('button', { name: r.sending })).toBeDisabled();
    await expect(box(page)).not.toBeEditable();
    // The button that was pressed is disabled now, so the focus has left it for the page, where the dialog's
    // own key handler hears nothing; and Chromium lets a second Escape through a page that refused the first.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    for (let n = 0; n < 3; n++) await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeVisible();
    await page.mouse.click(2, 2);
    await expect(dialog(page).getByRole('button', { name: t.app.helpDialog.close })).toBeDisabled();
    await dialog(page).getByTestId('help-guide').click({ force: true });
    await page.waitForTimeout(400);
    await expect(dialog(page)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/t/labak');
    release();
    await expect(dialog(page).getByRole('alert')).toHaveText(r.failed);
    await expect(box(page)).toHaveValue(words);
    await closeBy(page, 'escape');
    await page.unroute('**/t/labak');
  });

  test('from the start page\'s own line at a phone\'s width, the form is there and fits', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/t/labak');
    await page.getByRole('button', { name: t.home.helpLink }).click();
    await expect(form(page)).toBeVisible();
    await expect(box(page)).toBeInViewport();
    expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await closeBy(page, 'escape');
  });

  test('over the limit the form says so in place, keeps the words and still shows the address', async ({ page }) => {
    const mark = `mork-${Date.now()}`;
    await openHelp(page);
    // The first test sent one; four more are within the editor's hour.
    for (let n = 2; n <= 5; n++) {
      await box(page).fill(`Beiðni ${n} ${mark}`);
      await form(page).getByRole('button', { name: r.send }).click();
      await expect(dialog(page).getByTestId('help-request-sent')).toBeVisible();
      await closeBy(page, 'button');
      await page.locator('aside').getByRole('button', { name: t.app.help }).click();
      await expect(form(page)).toBeVisible();
    }
    await box(page).fill(`Sú sjötta ${mark}`);
    await form(page).getByRole('button', { name: r.send }).click();
    await expect(dialog(page).getByRole('alert')).toHaveText(r.rateLimited);
    await expect(box(page)).toHaveValue(`Sú sjötta ${mark}`);
    await expect(dialog(page).getByTestId('help-request-sent')).toHaveCount(0);
    await expect(dialog(page).locator('code')).toHaveText(t.app.helpEmail);
    await expect(dialog(page).getByRole('link', { name: t.app.helpDialog.send })).toBeVisible();
    await expect.poll(async () => (await mailsWith(mark)).filter((m) => m.To.some((x) => x.Address === t.app.helpEmail)).length).toBe(4);
    expect((await mailsWith(`Sú sjötta ${mark}`)).length).toBe(0);
  });

  test('the switch taken back while the dialog is open: the request is refused, said in place, and the words are kept', async ({ page }) => {
    await clearHelpRequests('labak');
    const mark = `slokkt-${Date.now()}`;
    await openHelp(page);
    await box(page).fill(`Kemst ekki ${mark}`);
    await setSwitch('labak', 'help_request', false);
    await form(page).getByRole('button', { name: r.send }).click();
    await expect(dialog(page).getByRole('alert')).toHaveText(r.unavailable);
    await expect(box(page)).toHaveValue(`Kemst ekki ${mark}`);
    expect((await mailsWith(mark)).length).toBe(0);
    await setSwitch('labak', 'help_request', true);
  });
});
