// The entry list's title at every width: it wraps between words, never between letters, and neither
// the list nor the page is wider than its place. As editor_demo against the local CMS and stack, on
// the demo module's hand-ordered `partner` and dated `event`. No type there has a picture, a
// contextual column and every status at once, so the real rows are given them in the page, in the
// markup EntryCells renders: what is tested is the layout, not the data.
import { expect, type Page } from '@playwright/test';
import { t } from '../src/i18n/is';
import { sessionState } from './support/session';
import { test } from './support/test';

test.use({ storageState: sessionState('editor_demo') });

/** Around each change of layout: 768 and 1024 px (the sidebar), and the list's own 970 px (1010 and 1342 px). */
const WIDTHS = [360, 375, 430, 767, 768, 800, 900, 980, 989, 1009, 1010, 1023, 1024, 1100, 1200, 1280, 1341, 1342, 1440];
const TITLES = ['Sigurbjörg Aðalheiður Þorvaldsdóttir', 'Kristín Ragnheiður Guðmundsdóttir', 'Ari Þór'];
/** The longest label on one line, the one a site-less tenant shows on every row, and a refusal, which wraps. */
const STATUSES = [
  [t.publish.notConfirmedRetrying, 'pill'],
  [t.publish.noSite, 'pill pill-warning'],
  [t.publish.superseded, 'pill pill-error'],
] as const;

/** Makes sure the list has a row to dress. */
async function ensureRow(page: Page, type: string): Promise<void> {
  await page.goto(`/t/demo/${type}`);
  if ((await page.locator('.entry-table tbody tr').count()) > 0) return;
  await page.getByRole('link', { name: type === 'partner' ? 'New partner' : 'New event' }).click();
  await page.waitForURL(/\/_new\?n=/);
  await page.getByLabel(type === 'partner' ? 'Name' : 'Title').fill('Röð');
  await page.waitForURL(new RegExp(`/t/demo/${type}/[0-9a-f-]{36}$`));
  await page.goto(`/t/demo/${type}`);
  await expect(page.locator('.entry-table tbody tr').first()).toBeVisible();
}

/** The longest time a row shows, an entry of another year: a row just made says only „í dag, …“. */
const TIME = '28. des. 2026, 13:12';

/** Gives the rows the widest content a list can have: picture, contextual fact under a heading that sorts, both quiet
    actions, title, status, time and, in a hand-ordered list, the menu after its buttons, which the page itself shows
    only from a few rows up. */
async function dress(page: Page, [label, pill]: (typeof STATUSES)[number]): Promise<void> {
  await page.evaluate(
    ({ titles, label, pill, time }) => {
      const table = document.querySelector('.entry-table')!;
      const make = (tag: string, className: string, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
      const body = table.querySelector('tbody')!;
      while (body.rows.length < titles.length) body.append(body.rows[0]!.cloneNode(true));
      if (!table.querySelector('.w-detail')) {
        // A heading that sorts is a link with a small chevron: the title's own, with another name.
        const heading = make('th', 'w-detail');
        const sort = table.querySelector('.th-sort')!.cloneNode(true) as Element;
        sort.firstChild!.textContent = 'Starfsheiti';
        heading.append(sort);
        table.querySelector('.w-status')!.before(heading);
      }
      if (table.classList.contains('ordered')) table.classList.add('jumps');
      [...body.rows].forEach((row, i) => {
        const tools = row.querySelector('.order-tools');
        if (tools && !tools.querySelector('.order-more')) tools.append(make('button', 'icbtn order-more'));
        const link = row.querySelector('a.t')!;
        link.replaceChildren(make('span', 'row-thumb'), make('span', '', titles[i % titles.length]));
        row.querySelectorAll('.c-detail, .row-detail').forEach((el) => el.remove());
        row.querySelector('.c-title')!.after(make('td', 'c-detail', 'Lögmaður og eigandi'));
        row.querySelector('.row-title')!.append(make('span', 'row-detail', 'Lögmaður og eigandi'));
        const acts = row.querySelector('.row-acts')!;
        if (acts.querySelectorAll('button').length < 2) acts.prepend(acts.querySelector('button')!.cloneNode(true));
        const status = row.querySelector('.c-status .pill')!;
        status.className = pill;
        status.lastElementChild!.textContent = label;
        row.querySelectorAll('.c-status time, .c-time time').forEach((el) => (el.textContent = time));
      });
    },
    { titles: TITLES, label, pill, time: TIME },
  );
}

/** Titles broken inside a word, and how far the list and the page reach past their width. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const broken: string[] = [];
    for (const span of document.querySelectorAll('.entry-table a.t > span:last-child')) {
      const text = span.firstChild as Text;
      for (const word of text.data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) broken.push(word[0]);
      }
    }
    const card = document.querySelector('.tbl-w')!;
    const edge = card.getBoundingClientRect().right;
    const cut = [...card.querySelectorAll('.order-tools, .pill, time')].filter((el) => el.getBoundingClientRect().right > edge).length;
    // A status that runs into the time or the order's menu: its box, and its words where they leave it.
    const met = [...card.querySelectorAll('tbody tr')].filter((row) => {
      const pill = row.querySelector('.c-status .pill')!;
      const status = [pill, pill.lastElementChild!].map((el) => el.getBoundingClientRect());
      return [...row.querySelectorAll('.c-status time, .c-time time, .order-more')].some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && status.some((s) => r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top);
      });
    }).length;
    const root = document.documentElement;
    return { broken, cut, met, listOver: card.scrollWidth - card.clientWidth, pageOver: root.scrollWidth - root.clientWidth };
  });

for (const type of ['partner', 'event']) {
  test(`${type}: a title never breaks inside a word, and nothing is cut off or scrolls sideways`, async ({ page }) => {
    await ensureRow(page, type);
    for (const status of STATUSES) {
      await page.goto(`/t/demo/${type}`);
      await page.waitForLoadState('networkidle');
      await dress(page, status);
      await page.evaluate(() => document.fonts.ready);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        // Polled: the layout settles after the resize. Soft: one run names every width that fails.
        await expect.soft.poll(() => measure(page), { message: `${status[0]} at ${width} px`, timeout: 2000 }).toEqual({ broken: [], cut: 0, met: 0, listOver: 0, pageOver: 0 });
      }
    }
  });

  test(`${type}: the time of the last change shows once at every width`, async ({ page }) => {
    await ensureRow(page, type);
    const row = page.locator('.entry-table tbody tr').first();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expect(row.locator('.c-status time, .c-time time').filter({ visible: true }), `at ${width} px`).toHaveCount(1);
    }
  });
}
