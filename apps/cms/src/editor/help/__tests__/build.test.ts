import { defineModule, defineType, HELP_TOPICS, image, list, richText, structureItems, text, textOptions, type ContentType, type HelpTopic, type ModuleManifest } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { helpText, type HelpWhen } from '@/i18n/help';
import { is, PASSWORD_MIN_LENGTH } from '@/i18n/is';
import { modules } from '@/modules/registry';
import { buildHelp, fillHelp, helpHref, type HelpPage } from '../build';
import { helpFacts, quotedList } from '../facts';

// SV-02: what the help page says to which tenant. The page is decided from the module's manifest and
// the tenant's switches, by generic logic: nothing here knows a client.

const type = (name: string, fields: ContentType['fields'], orderBy = 'title'): ContentType =>
  defineType({ name, version: 1, label: name, fields: { title: text({ label: 'Title' }), ...fields }, preview: { title: 'title' }, orderBy });
const manifest = (over: Partial<ModuleManifest> = {}): ModuleManifest => defineModule({ tenant: 't', locale: 'is', branding: { name: 'T' }, types: [], structure: [], site: {}, ...over });

const ON = { autoReleases: true };
const OFF = { autoReleases: false };
const ids = (page: HelpPage) => page.tasks.map((task) => task.id);
const task = (page: HelpPage, id: HelpTopic) => page.tasks.find((t) => t.id === id)!;
const words = (page: HelpPage) => [page.lede, ...page.tasks.flatMap((t) => [t.title, ...t.lines, ...t.notes.flatMap((n) => [n.title ?? '', n.text])]), ...page.notes.flatMap((n) => [n.title ?? '', n.text]), page.contact.before, page.contact.after, ...page.included];

/** A portfolio: pictures, PDF documents in its text, two hand-ordered lists (a table with cards, and cards alone), single pages in tabs, a site and its figures. */
const portfolio = manifest({
  types: [
    type('work', { pictures: list(image({ label: 'Picture' }), { label: 'Pictures' }), body: richText({ label: 'Body', documents: true }) }, 'manual'),
    type('person', { portrait: image({ label: 'Portrait' }) }, 'manual'),
    type('home', {}),
    type('about', {}),
  ],
  structure: [
    { type: 'work', label: 'Verk', views: ['table', 'grid'] },
    { type: 'person', label: 'Starfsfólk', views: ['cards'] },
    {
      workspace: 'Uppsetning',
      items: [
        { type: 'home', label: 'Forsíða', singleton: true, words: { publish: 'Birta forsíðu', published: 'Forsíða hefur verið birt.', within: 'Forsíðu' } },
        { type: 'about', label: 'Um okkur', singleton: true, words: { publish: 'Birta um okkur', published: 'Um okkur hefur verið birt.', within: 'Um okkur' } },
      ],
    },
  ],
  site: { work: { checks: () => [] } },
  analytics: { umamiWebsiteId: '4ab8d9d1-4991-455d-bfa2-41afcc5a6219' },
});
/** A news site: a dated list whose text takes images, nothing ordered by hand, no figures. */
const news = manifest({
  types: [type('article', { body: richText({ label: 'Body', images: true }) })],
  structure: [{ type: 'article', label: 'Fréttir' }],
  site: { article: { checks: () => [] } },
});
/** One page of text and nothing else: no list, no picture, no site. */
const page = manifest({ types: [type('page', { body: richText({ label: 'Body' }) })], structure: [{ type: 'page', label: 'Síða', singleton: true }] });

describe('which tasks a tenant is shown', () => {
  it('shows a tenant without a module the tasks every editor has', () => {
    expect(ids(buildHelp(undefined, ON))).toEqual(['writing', 'publishing', 'site-status', 'unpublishing', 'history', 'library', 'trash', 'editors', 'password', 'keys']);
  });

  it('shows a portfolio everything but images in a text', () => {
    expect(ids(buildHelp(portfolio, ON))).toEqual(HELP_TOPICS.filter((topic) => topic !== 'text-images' && topic !== 'text-more' && topic !== 'photo-requests'));
  });

  it('shows a news site images in its text, and nothing on ordering, documents or the figures', () => {
    const shown = ids(buildHelp(news, ON));
    expect(shown).toContain('text-images');
    expect(shown).toContain('images');
    expect(shown).toContain('preview');
    for (const topic of ['ordering', 'documents', 'analytics'] as const) expect(shown).not.toContain(topic);
  });

  it('shows one page of text no pictures, no previewing and no ordering', () => {
    const shown = ids(buildHelp(page, ON));
    for (const topic of ['preview', 'images', 'text-images', 'documents', 'ordering', 'analytics'] as const) expect(shown).not.toContain(topic);
  });

  it('keeps the page\'s order, and gives every task its heading and three to six lines', () => {
    for (const m of [undefined, portfolio, news, page]) {
      for (const switches of [ON, OFF]) {
        const built = buildHelp(m, switches);
        expect(ids(built)).toEqual(HELP_TOPICS.filter((topic) => ids(built).includes(topic)));
        for (const t of built.tasks) {
          expect(t.title.trim(), t.id).not.toBe('');
          expect(t.lines.length, t.id).toBeGreaterThanOrEqual(3);
          expect(t.lines.length, t.id).toBeLessThanOrEqual(6);
        }
      }
    }
  });
});

describe('which lines of a task are said', () => {
  it('knows the facts of a module', () => {
    expect(helpFacts(portfolio, ON)).toEqual({ lists: true, workspace: true, singletons: true, orderedTable: true, orderedBoth: true, orderedCards: false, autoReleases: true, nextPublish: false, schedules: false, publishLater: false, linkCheck: false, sharesPreview: false, asksForPhotos: false, contactActions: true, namedActions: false, textCode: false, textTables: false, textComponents: false, choosesAddress: false });
    expect(helpFacts(news, OFF)).toEqual({ lists: true, workspace: false, singletons: false, orderedTable: false, orderedBoth: false, orderedCards: false, autoReleases: false, nextPublish: true, schedules: false, publishLater: false, linkCheck: false, sharesPreview: false, asksForPhotos: false, contactActions: true, namedActions: false, textCode: false, textTables: false, textComponents: false, choosesAddress: false });
    // Decision 122.8: a module that names the events „Tölfræði“ counts is told of those, not of the three contact actions.
    expect(helpFacts({ ...news, analytics: { umamiWebsiteId: '4ab8d9d1-4991-455d-bfa2-41afcc5a6219', events: [{ event: 'quote-started', label: 'Tilboðsferli hafið' }] } }, OFF)).toMatchObject({ contactActions: false, namedActions: true });
    expect(helpFacts(page, ON)).toMatchObject({ lists: false, workspace: false, singletons: true });
  });

  it('uses every fact it knows, and knows every fact the text uses', () => {
    const used = new Set(Object.values(helpText.tasks).flatMap((t) => t.lines.flatMap((line) => (typeof line === 'string' ? [] : [line.when]))));
    expect([...used].sort()).toEqual((Object.keys(helpFacts(page, ON)) as HelpWhen[]).sort());
  });

  // Decision 122.4.
  it('says of inline code, tables and „Innskot“ only what a text of the module takes, at any depth', () => {
    const r = is.editor.richText;
    const withText = (o: object) => buildHelp(manifest({ types: [type('a', { rows: list(richText({ label: 'Body', ...o }), { label: 'Rows' }) })], structure: [{ type: 'a', label: 'A' }], site: { a: { checks: () => [] } } }), ON);
    const lines = (o: object) => (withText(o).tasks.find((t) => t.id === 'text-more')?.lines ?? []).join(' ');
    const [code, tables, components] = [{ code: true }, { tables: true }, { components: [{ name: 'map', label: 'Kort' }] }];
    const named = (text: string) => [r.code, r.table, r.component].filter((name) => text.includes(`„${name}“`));
    expect(named(lines({}))).toEqual([]);
    expect(named(lines(code))).toEqual([r.code]);
    expect(named(lines(tables))).toEqual([r.table]);
    expect(named(lines(components))).toEqual([r.component]);
    expect(task(withText({ ...code, ...tables, ...components }), 'text-more').lines).toHaveLength(5);
    expect(ids(withText({}))).not.toContain('text-more');
  });

  it('a tenant whose texts take none of them reads nothing of them, and one whose texts do has the task', () => {
    const takesSome = (m: ModuleManifest) => Object.values(textOptions(m)).includes(true);
    const without = modules.filter((m) => !takesSome(m));
    const withSome = modules.filter(takesSome);
    expect(without).not.toHaveLength(0);
    expect(withSome).not.toHaveLength(0);
    for (const m of without) {
      const built = buildHelp(m, { ...ON, asksForPhotos: true });
      expect(ids(built), m.tenant).not.toContain('text-more');
      for (const name of ['code', 'table', 'component'] as const) expect(words(built).join(' '), m.tenant).not.toContain(`„${is.editor.richText[name]}“`);
    }
    for (const m of withSome) expect(ids(buildHelp(m, ON)), m.tenant).toContain('text-more');
  });

  it('tells of choosing an address only where the module allows it for one of its lists, and every other tenant’s page is as it was', () => {
    const site = { article: { path: () => '/a', checks: () => [] } };
    const allows = task(buildHelp({ ...news, site: { article: { ...site.article, chooseAddress: true } } }, ON), 'publishing').lines;
    const not = task(buildHelp({ ...news, site }, ON), 'publishing').lines;
    const line = allows.find((l) => l.includes(`„${is.address.change}“`))!;
    expect(allows.filter((l) => l !== line)).toEqual(not);
    const everySwitch = { autoReleases: true, schedules: true, publishLater: true, linkCheck: true, sharesPreview: true, asksForPhotos: true };
    for (const m of modules) {
      const shown = words(buildHelp(m, everySwitch)).filter((l) => l === line);
      // `choosesAddress` is the one thing of this change a page goes by; a module without it has no word of it.
      expect(shown, m.tenant).toHaveLength(Object.values(m.site).some((s) => s.chooseAddress) ? 1 : 0);
      if (shown.length === 0) expect(JSON.stringify(buildHelp(m, everySwitch)), m.tenant).not.toMatch(/slóð færslu/i);
    }
    expect(modules.some((m) => Object.values(m.site).some((s) => s.chooseAddress))).toBe(true);
  });

  it('has the photo requests as a task of their own only where photos can be asked for', () => {
    expect(ids(buildHelp(news, ON))).not.toContain('photo-requests');
    const lines = task(buildHelp(news, { ...ON, asksForPhotos: true }), 'photo-requests').lines;
    expect(lines).toHaveLength(3);
    // Decision 120.8: what may be unlawful is not declined, which deletes it, and Litljómi is told.
    expect(lines.at(-1)).toContain('hvorki taka hana í safnið né hafna henni');
    expect(lines.at(-1)).toContain(is.app.helpEmail);
  });

  it('says how an entry is made and titled only where there is a list', () => {
    expect(task(buildHelp(news, ON), 'writing').lines.join(' ')).toContain(`„${is.entries.new}“`);
    expect(task(buildHelp(page, ON), 'writing').lines.join(' ')).not.toContain(is.entries.new);
    expect(task(buildHelp(page, ON), 'writing').lines.join(' ')).not.toContain(is.entries.untitled);
  });

  // „Fyrir flesta lista“: a module may leave a list out of the start page's „Ný færsla“ (`createOnHome: false`).
  it('says of the start page\'s „Ný færsla“ what is true of every client: most of its lists are there', () => {
    expect(task(buildHelp(news, ON), 'writing').lines[0]).toContain(`Fyrir flesta lista er líka hægt að stofna færslu með „${is.entries.new}“`);
    for (const m of modules) {
      const lists = structureItems(m).filter((item) => item.singleton !== true);
      if (lists.length > 0) expect(lists.filter((item) => item.createOnHome !== false).length, m.tenant).toBeGreaterThan(lists.length / 2);
    }
  });

  // A withdrawal is asked for, delivered and proven like a publication (§7.4), and a deletion for good is
  // refused while a public copy may remain (`still_public`): the page promises neither at once.
  it('promises no instant withdrawal and no instant deletion for good, and quotes neither of the two refusals', () => {
    const lines = task(buildHelp(news, ON), 'trash').lines;
    expect(lines.join(' ')).toContain('Birt færsla verður líka tekin af vef.');
    // Which of the two the editor reads depends on how far the withdrawal has come.
    for (const refusal of [is.trash.page.stillPublic, is.trash.page.inFlight]) expect(lines.join(' ')).not.toContain(refusal);
    expect(lines.join(' ')).toContain('getur þurft að bíða og reyna aftur síðar');
    for (const line of lines) expect(line).not.toMatch(/strax|um leið/);
  });

  it('says that each page is published by itself only where pages are worked on in tabs', () => {
    const line = 'hver síða birt fyrir sig';
    expect(task(buildHelp(portfolio, ON), 'publishing').lines.join(' ')).toContain(line);
    expect(task(buildHelp(news, ON), 'publishing').lines.join(' ')).not.toContain(line);
  });

  it('says that a single page can\'t be deleted only where there is one', () => {
    expect(task(buildHelp(portfolio, ON), 'trash').lines.at(-1)).toMatch(/^Stökum síðum/);
    expect(task(buildHelp(news, ON), 'trash').lines.join(' ')).not.toContain('Stökum síðum');
  });

  it('names the hand-ordered lists by the module\'s words, and the jumps by the views those lists have', () => {
    const both = task(buildHelp(portfolio, ON), 'ordering').lines.join(' ');
    expect(both).toContain('Í „Verk“ og „Starfsfólk“ ræður þú röðinni');
    expect(both).toContain(`„${is.entries.order.toTop}“ og „${is.entries.order.toPlace}“`);
    expect(both).toContain(`heitir fyrri kosturinn „${is.entries.order.toFront}“`);

    const table = manifest({ types: [type('work', {}, 'manual')], structure: [{ type: 'work', label: 'Verk' }] });
    const tableOnly = task(buildHelp(table, ON), 'ordering').lines.join(' ');
    expect(tableOnly).toContain(`„${is.entries.order.toTop}“`);
    expect(tableOnly).not.toContain(is.entries.order.toFront);

    const cards = manifest({ types: [type('work', {}, 'manual')], structure: [{ type: 'work', label: 'Verk', views: ['cards'] }] });
    const cardsOnly = task(buildHelp(cards, ON), 'ordering').lines.join(' ');
    expect(cardsOnly).toContain(`„${is.entries.order.toFront}“ og „${is.entries.order.toPlace}“`);
    expect(cardsOnly).not.toContain(is.entries.order.toTop);
  });

  // The interface's own two sentences, so the page can't say otherwise than the library does.
  it('says how a file\'s details and a new order reach the site by the tenant\'s switch', () => {
    const on = buildHelp(portfolio, ON);
    const off = buildHelp(portfolio, OFF);
    expect(task(on, 'library').lines).toContain(is.library.detail.liveSoon);
    expect(task(on, 'library').lines).not.toContain(is.library.detail.nextPublish);
    expect(task(off, 'library').lines).toContain(is.library.detail.nextPublish);
    expect(task(off, 'library').lines).not.toContain(is.library.detail.liveSoon);
    expect(task(on, 'ordering').lines.at(-1)).toContain('innan fárra mínútna');
    expect(task(off, 'ordering').lines.at(-1)).toContain('næst þegar eitthvað er birt');
  });

  it('calls the library what the sidebar calls it', () => {
    expect(task(buildHelp(portfolio, ON), 'library').title).toBe(is.library.titleDocuments);
    expect(task(buildHelp(news, ON), 'library').title).toBe(is.library.title);
    expect(task(buildHelp(portfolio, ON), 'documents').lines[0]).toContain(`„${is.library.titleDocuments}“`);
  });
});

describe('the text, filled in', () => {
  it('names controls as the interface does', () => {
    const built = buildHelp(portfolio, ON);
    expect(task(built, 'publishing').title).toBe(is.publish.publish);
    expect(task(built, 'publishing').lines[0]).toBe('Veldu „Birta“ þegar færslan er tilbúin. Það sem þú varst að skrifa vistast fyrst og fer með.');
    expect(task(built, 'site-status').lines[2]).toMatch(/^„Staðfest“ merkir/);
    expect(task(built, 'password').lines[2]).toContain(`að minnsta kosti ${PASSWORD_MIN_LENGTH} stafir`);
    expect(built.contact.email).toBe(is.app.helpEmail);
  });

  it('leaves no brace on the page, for any module and either switch', () => {
    for (const m of [undefined, portfolio, news, page, ...modules]) {
      for (const switches of [ON, OFF]) for (const text of words(buildHelp(m, switches))) expect(text).not.toMatch(/[{}]/);
    }
  });

  it('refuses a name that is neither a key of is.ts nor one of the page\'s values', () => {
    const values = { library: 'Myndasafn', orderedLists: '', passwordMin: '10', email: 'x' };
    expect(fillHelp('„{publish.publish}“ í „{library}“', values)).toBe('„Birta“ í „Myndasafn“');
    expect(() => fillHelp('{publish.nope}', values)).toThrow('help: "{publish.nope}" names no text');
    expect(() => fillHelp('{publish.controls}', values)).toThrow('names no text');
    expect(() => fillHelp('{toString}', values)).toThrow('names no text');
    expect(() => fillHelp('{nope}', values)).toThrow('help: "{nope}" names no text');
  });

  it('lists names as a sentence does', () => {
    expect(quotedList([])).toBe('');
    expect(quotedList(['A'])).toBe('„A“');
    expect(quotedList(['A', 'B'])).toBe('„A“ og „B“');
    expect(quotedList(['A', 'B', 'C'])).toBe('„A“, „B“ og „C“');
  });
});

describe('a module\'s own notes', () => {
  const noted = manifest({
    types: [type('work', {}, 'manual')],
    structure: [{ type: 'work', label: 'Verk' }],
    help: {
      notes: [
        { topic: 'ordering', text: 'Röðin í listanum er röðin á síðunni Verk.' },
        { title: 'Fyrirsagnir', text: 'Fyrirsagnir síðna eru hluti af vefnum sjálfum.' },
        { topic: 'trash', title: 'Myndir', text: 'Mynd í notkun er ekki hægt að eyða.' },
      ],
    },
  });

  it('stand beside the task they name, and the rest in the part that is the site\'s own', () => {
    const built = buildHelp(noted, ON);
    expect(task(built, 'ordering').notes).toEqual([{ text: 'Röðin í listanum er röðin á síðunni Verk.' }]);
    expect(task(built, 'trash').notes).toEqual([{ title: 'Myndir', text: 'Mynd í notkun er ekki hægt að eyða.' }]);
    expect(task(built, 'writing').notes).toEqual([]);
    expect(built.notes).toEqual([{ title: 'Fyrirsagnir', text: 'Fyrirsagnir síðna eru hluti af vefnum sjálfum.' }]);
  });

  it('are none for a module that says nothing', () => {
    const built = buildHelp(news, ON);
    expect(built.notes).toEqual([]);
    expect(built.tasks.every((t) => t.notes.length === 0)).toBe(true);
  });
});

describe('anchors', () => {
  it('lead to a task by its topic, on the tenant\'s own page', () => {
    expect(helpHref('acme')).toBe('/t/acme/help');
    expect(helpHref('acme', 'ordering')).toBe('/t/acme/help#ordering');
  });

  it('are topics that are also plain fragments, apart from the page\'s other parts', () => {
    for (const topic of HELP_TOPICS) expect(topic).toMatch(/^[a-z]+(-[a-z]+)*$/);
    for (const part of ['site', 'contact', 'included']) expect(HELP_TOPICS).not.toContain(part);
  });
});

// The modules there are. A screen's link names a task; where the screen is, the task must be too.
describe('the registered modules', () => {
  /** Every label an editor of the module meets: its navigation, its types, their fields at any depth, their sections and their options. */
  const labelsOf = (m: ModuleManifest): Set<string> => {
    const found = new Set<string>();
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node === null || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if ((key === 'label' || key === 'workspace' || key === 'group') && typeof value === 'string') found.add(value);
        else walk(value);
      }
    };
    walk(m.structure);
    walk(m.types.map((t) => [t.label, t.fields, t.sections]));
    for (const t of m.types) found.add(t.label);
    return found;
  };

  it.each(modules.map((m) => [m.tenant, m] as const))('%s: every name its notes put in „ “ is a label its editors meet', (_tenant, m) => {
    const labels = labelsOf(m);
    for (const note of m.help?.notes ?? []) {
      for (const [, quoted] of `${note.title ?? ''} ${note.text}`.matchAll(/„([^“]*)“/g)) expect([...labels], `${note.text}`).toContain(quoted);
    }
  });

  it.each(modules.map((m) => [m.tenant, m] as const))('%s: its notes speak in the product\'s voice', (_tenant, m) => {
    for (const note of m.help?.notes ?? []) {
      expect(note.text).not.toContain('!');
      expect(note.text).toMatch(/\.$/);
      expect(note.text).not.toMatch(/["”]/);
    }
  });

  it.each(modules.map((m) => [m.tenant, m] as const))('%s: the tasks its screens link to are on its page', (_tenant, m) => {
    const shown = ids(buildHelp(m, ON));
    // Every tenant has an entry's controls and history, the library, the trash and the account page.
    for (const topic of ['publishing', 'history', 'library', 'trash', 'editors'] as const) expect(shown).toContain(topic);
    // „Tölfræði“ is a page only where the module names its website, and a list has its order's line only where it is ordered by hand.
    expect(shown.includes('analytics')).toBe(m.analytics !== undefined);
    const ordered = m.structure.length > 0 && m.types.some((t) => t.orderBy === 'manual');
    expect(shown.includes('ordering')).toBe(ordered);
  });
});
