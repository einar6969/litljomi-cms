// ST-01: „Svona birtist færslan“ against the local CMS, the local stack and the real demo site: an event's draft, its
// card and search result as the server reads them from the site's own preview page, with the switch on for this file
// only. The demo site's event page names the title, the words and the first photo (app/events/[slug]/page.tsx).
import { randomBytes } from 'node:crypto';
import { t } from '../src/i18n/is';
import { setSwitch } from './support/console-admin';
import { ensureDemoSite, newDemoEvent, TITLE } from './support/demo-release';
import { chooseFromMenu } from './support/entry-bar';
import { rugbraud } from './support/pictures';
import { sessionState } from './support/session';
import { expect, test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => setSwitch('demo', 'share_card', true));
test.afterAll(() => setSwitch('demo', 'share_card', false));

const s = t.shareCard;

test('shows how a shared link and a search result will look, from the draft on the site\'s preview', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  const tag = randomBytes(3).toString('hex');
  const title = `Deildur viðburður ${tag}`;
  const { slug } = await newDemoEvent(page, title);
  const open = () => chooseFromMenu(page, s.title);
  const card = page.getByTestId('share-card');

  // Nothing but a title and a date: no picture and no description, and it says so.
  await open();
  await expect(card.getByRole('heading', { name: s.sharedHeading })).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText(title);
  await expect(card).toContainText(`/events/${slug}`);
  await expect(card).toContainText(s.noPicture);
  await expect(card).toContainText(s.noDescription);
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);

  // What is typed just before is saved first and shown: the words, and a small photo.
  const gallery = page.getByRole('group', { name: 'Gallery' });
  await gallery.getByRole('button', { name: t.editor.gallery.add }).click();
  const picker = page.getByTestId('library-picker');
  await picker.locator('input[type="file"]').setInputFiles({ name: `Deild ${tag}.jpg`, mimeType: 'image/jpeg', buffer: rugbraud() });
  await picker.getByTestId('picker-confirm').click();
  await expect(picker).toHaveCount(0);
  const changed = `Breyttur viðburður ${tag}`;
  await page.getByLabel(TITLE).fill(changed);
  await open();
  await expect(card.getByRole('img', { name: s.pictureAlt })).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText(changed);
  await expect(card).not.toContainText(s.noPicture);
  await expect(card).toContainText('1200 × 630');
  // An event has a page of its own.
  await expect(card).not.toContainText(s.sharedPage);
});

test('says so where the site shows the entry only on a page it shares', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await ensureDemoSite(page);
  await page.goto('/t/demo/events-page');
  await chooseFromMenu(page, s.title);
  const card = page.getByTestId('share-card');
  await expect(card.getByText(s.sharedPage)).toBeVisible({ timeout: 30_000 });
  await expect(card.getByRole('heading', { name: s.sharedHeading })).toBeVisible();
  await expect(card).toContainText('/events');
});
