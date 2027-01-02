// @vitest-environment jsdom
// An earlier version beside the site's, and the restore bound to what was shown (decision 111.2).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompareRevisionResult, RestoreRevisionResult } from '@/app/(editor)/t/[tenant]/actions';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import type { VersionComparisonProps } from '../form/VersionComparison';
import type { Compared, Data } from '../form/version-refs';

const actions = vi.hoisted(() => ({
  compare: vi.fn<(entryId: string, revisionId: string) => Promise<unknown>>(),
  restore: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ compareRevisionAction: actions.compare, restoreRevisionAction: actions.restore }));

const { VersionComparison } = await import('../form/VersionComparison');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = t.editor.history;
const field = (key: string, label: string, kind = 'text', over: Partial<FieldDescriptor> = {}): FieldDescriptor => ({ key, kind, label, required: false, ...over });
const FIELDS = [field('title', 'Titill'), field('intro', 'Inngangur'), field('images', 'Myndir', 'list', { of: field('images', 'Mynd', 'image') }), field('cover', 'Aðalmynd', 'image'), field('related', 'Tengd færsla', 'reference')];
const img = (ref: string, alt = '') => ({ _ref: ref, _kind: 'asset', alt });
const gallery = (...ids: string[]) => ids.map((ref) => ({ _key: `k-${ref}`, value: img(ref) }));

type Answer = Extract<CompareRevisionResult, { ok: true }>;
const answer = (version: Data, newest: Data, draft: Data = newest, over: Partial<Compared> = {}): Answer => ({
  ok: true,
  draftVersion: 7,
  schemaVersion: 3,
  dropsFields: false,
  version,
  newest: { revisionId: 'newest', published: true, data: newest },
  draft,
  files: {},
  entries: {},
  ...over,
});

let container: HTMLDivElement;
let root: Root;
let current: VersionComparisonProps;
// A day in the year of the dates below: a time is said without its year only in the year it is read (icelandic-date.ts).
const TODAY = new Date('2026-12-28T12:00:00Z');
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TODAY });
  actions.compare.mockReset();
  actions.restore.mockReset();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const props = (over: Partial<VersionComparisonProps> = {}): VersionComparisonProps => ({
  tenantSlug: 'acme',
  entryId: 'entry',
  version: { id: 'request', action: 'publish', revision_id: 'opened', at: '2026-12-21T16:31:00Z', actor: 'a', published: false, first: false, schema_changed: false, after_withdrawal: false, fields: ['title'], restored_from: null, confirmed_at: null },
  fields: FIELDS,
  site: 'proven',
  savedBy: null,
  settle: vi.fn(async () => true),
  unsaved: false,
  blocked: false,
  publishing: false,
  onRestored: vi.fn(),
  onBusyChange: vi.fn(),
  ...over,
});
const show = async (over: Partial<VersionComparisonProps> = {}) => {
  current = current && Object.keys(over).length > 0 && container.childElementCount > 0 ? { ...current, ...over } : props(over);
  await act(async () => root.render(<VersionComparison {...current} />));
};
const open = async (result: CompareRevisionResult, over: Partial<VersionComparisonProps> = {}) => {
  actions.compare.mockResolvedValue(result);
  await show(over);
};

const text = () => container.textContent ?? '';
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name);
const on = (name: string) => button(name) !== undefined && button(name)!.getAttribute('aria-disabled') !== 'true';
const click = async (name: string) => act(async () => button(name)!.click());
const alert = () => container.querySelector('[role="alert"]')?.textContent;
const field$ = (key: string) => container.querySelector<HTMLElement>(`[data-testid="version-field"][data-key="${key}"]`);
const lost = () => container.querySelector<HTMLElement>('[data-testid="version-lost"]');
const restoring = (result: RestoreRevisionResult) => actions.restore.mockResolvedValue(result);

describe('the comparison', () => {
  it('shows only the fields that differ, marked on both sides, and names the rest', async () => {
    await open(answer({ title: 'Hús við höfn', intro: 'x' }, { title: 'Hús við á', intro: 'x' }));
    expect(field$('title')!.textContent).toBe(`Titill${h.inThis}Hús við höfn${h.onSite}Hús við á`);
    expect([...field$('title')!.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['höfn', 'á']);
    expect(field$('intro')).toBeNull();
    expect(text()).toContain(h.sameInBoth.replace('{fields}', 'Inngangur, Myndir, Aðalmynd, Tengd færsla'));
    expect(lost()).toBeNull();
    expect(on(h.restore)).toBe(true);
  });

  it('says „Á vefnum núna“ only of the version the site is proven to show', async () => {
    const c = answer({ title: 'a' }, { title: 'b' });
    await open(c, { site: 'unproven' });
    expect(field$('title')!.textContent).toContain(h.inNewest);
    // The history spoke of another version than the one read now.
    await show({ site: 'proven', siteRevision: 'an-earlier-one' });
    expect(text()).not.toContain(h.onSite);
    await show({ siteRevision: 'newest' });
    expect(field$('title')!.textContent).toContain(h.onSite);
    await show({ site: 'withdrawn' });
    expect(field$('title')!.textContent).toContain(h.inDraft);
  });

  it('puts what the draft would lose first, warns at the button and changes its name', async () => {
    await open(answer({ title: 'old', intro: 'x' }, { title: 'new', intro: 'x' }, { title: 'mine', intro: 'y' }));
    expect(container.querySelector('[data-testid="version-comparison"]')!.firstElementChild).toBe(lost());
    expect([...lost()!.querySelectorAll('dt')].map((e) => e.textContent)).toEqual(['Titill', 'Inngangur']);
    expect(lost()!.textContent).toContain('mine');
    expect(text()).toContain(h.againstSite);
    expect(text()).toContain(h.lostWarningMany.replace('{n}', '2'));
    expect([on(h.replace), button(h.restore)]).toEqual([true, undefined]);
  });

  it('names who saved last only while the draft is still the one they saved', async () => {
    const draft = { version: 7, saved_at: '2026-11-02T09:14:00Z' };
    const c = answer({ title: 'old' }, { title: 'new' }, { title: 'mine' });
    await open(c, { savedBy: 'Birkir Valsson', draft });
    expect(lost()!.textContent).toContain('Birkir Valsson vistaði síðast, 2. nóv. kl. 09:14.');
    await show({ draft: { ...draft, version: 6 } });
    expect(text()).not.toContain('Birkir');
  });

  it('has no button where the draft is the version already', async () => {
    await open(answer({ title: 'a' }, { title: 'b' }, { title: 'a' }));
    expect(text()).toContain(h.nothingToRestore);
    expect(container.querySelector('button')).toBeNull();
    // The version on the site: beside itself there is nothing to compare.
    await act(async () => root.unmount());
    root = createRoot(container);
    await open(answer({ title: 'a' }, { title: 'a' }, { title: 'a' }, { newest: { revisionId: 'opened', published: true, data: { title: 'a' } } }));
    expect(text()).toBe(h.sameAsDraft);
  });

  it('cuts a long text and shows it whole on request, with the focus on it', async () => {
    const long = 'orð '.repeat(200);
    await open(answer({ title: `${long}mitt` }, { title: `${long}þitt` }));
    expect(field$('title')!.textContent!.length).toBeLessThan(300);
    expect([...field$('title')!.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['mitt', 'þitt']);
    await click(h.wholeText);
    expect(field$('title')!.textContent).toContain(`${long}mitt`);
    expect(document.activeElement?.textContent).toContain('mitt');
  });
});

describe('pictures', () => {
  const live = (url: string | null = 'https://signed/x') => ({ state: 'live' as const, url });
  const names = () => [...field$('images')!.querySelectorAll('[role="img"]')].map((e) => e.getAttribute('aria-label'));

  it('counts them, and rings and names those that are not on the site', async () => {
    await open(answer({ images: gallery('a', 'b') }, { images: gallery('a') }, undefined, { files: { a: live(), b: live() } }));
    expect(field$('images')!.textContent).toBe(`Myndir${h.imagesMany.replace('{n}', '2').replace('{m}', '1')} ${h.imagesMarked}`);
    expect(names()).toEqual(['Mynd 1', `Mynd 2. ${h.notOnSite}`]);
    expect([...field$('images')!.querySelectorAll('li')].map((li) => li.dataset.ringed)).toEqual([undefined, 'true']);
  });

  it('says when only the order differs', async () => {
    await open(answer({ images: gallery('b', 'a') }, { images: gallery('a', 'b') }, undefined, { files: { a: live(), b: live() } }));
    expect(field$('images')!.textContent).toBe(`Myndir${h.imagesReordered}`);
  });

  it('never says „á vefnum“ of what is not proven to be there', async () => {
    await open(answer({ images: gallery('a', 'b') }, { images: gallery('a') }, undefined, { files: { a: live(), b: live() } }), { site: 'unproven' });
    expect(field$('images')!.textContent).toBe(`Myndir${h.inThis}${h.inNewest}`);
    expect(names().join()).not.toContain(h.notOnSite);
  });

  it('tells gone, in the trash and not shown just now apart, and counts only the first two', async () => {
    const files = { a: live(null), b: { state: 'trashed' as const, url: 'https://signed/b', purgeAfter: '2099-01-14T10:00:00Z' }, c: { state: 'gone' as const } };
    await open(answer({ images: gallery('a', 'b', 'c') }, {}, undefined, { files }));
    expect(names().map((n) => n!.split('.')[0])).toEqual(['Mynd 1', h.imageTrashedLabel.replace('{n}', '2'), h.imageGoneLabel.replace('{n}', '3')]);
    expect(field$('images')!.textContent).toContain(t.editor.image.previewError);
    expect(text()).toContain(h.trashedOne.replace('{n}', '1').replace('{day}', '14. jan'));
    expect(text()).toContain(h.goneOne.replace('{n}', '1'));
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/t/acme/trash');
    expect(on(h.restore)).toBe(true);
  });

  it('a picture that does not load is said not to show, not to be gone', async () => {
    await open(answer({ images: gallery('a') }, {}, undefined, { files: { a: live() } }));
    expect(text()).not.toContain(t.editor.image.previewError);
    await act(async () => container.querySelector('img')!.dispatchEvent(new Event('error')));
    expect(field$('images')!.textContent).toContain(t.editor.image.previewError);
    expect(text()).not.toContain(h.goneOne.replace('{n}', '1'));
  });

  it('says that links and formatting differ where the words are the same, and that a linked document is in the trash', async () => {
    const body = (attrs: object) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Skýrslan', marks: [{ type: 'link', attrs }] }] }] });
    const old = body({ asset: { _ref: 'd', _kind: 'asset' } });
    const site = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Skýrslan' }] }] };
    await open(answer({ body: old }, { body: site }, { body: body({ href: 'https://a.is' }) }, { files: { d: { state: 'trashed', url: null, purgeAfter: '2099-01-14T10:00:00Z' } } }), { fields: [...FIELDS, field('body', 'Texti', 'richText')] });
    expect(field$('body')!.textContent).toContain(h.linksDiffer);
    expect(field$('body')!.textContent).not.toContain(h.formatDiffers);
    expect(field$('body')!.textContent).toContain(h.fileTrashed);
    expect(container.querySelector('[data-testid="version-lost"]')!.textContent).toContain(h.linksChanged);
    expect(text()).toContain('1 skjal er í ruslakörfunni og eyðist 14. jan.');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/t/acme/trash');
  });

  // MD-06: a caption is all that differs. The field is named as changed, so what differs must be shown and named.
  it('shows a caption that differs on an image of a text, named, with both sides, and among what a restore takes', async () => {
    const file = '00000000-0000-4000-8000-0000000000a1';
    const body = (caption?: string) => ({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Sagan' }] },
        { type: 'image', attrs: { asset: { _ref: file, _kind: 'asset' }, alt: 'Hús', ...(caption === undefined ? {} : { caption }) } },
      ],
    });
    await open(answer({ body: body('Gamli textinn') }, { body: body() }, { body: body('Nýi textinn') }, { files: { [file]: live() } }), { fields: [...FIELDS, field('body', 'Texti', 'richText')] });
    const shown = field$('body')!;
    expect(shown.textContent).toContain(`${t.editor.caption.label}, ${t.editor.resolve.image} 1`);
    expect(shown.textContent).toContain('Gamli textinn');
    // The other side has none.
    expect(shown.querySelector('.vc-alt .vc-empty')?.textContent).toBe(t.editor.resolve.empty);
    // The words of the text are the same on both sides, and are not shown as if they differed.
    expect(shown.textContent).not.toContain('Sagan');
    expect(shown.textContent).not.toContain(t.editor.alt.label);
    // What a restore would take from the draft: the caption written since.
    expect(lost()!.textContent).toContain(`${t.editor.caption.label}: Nýi textinn`);
  });

  it('says it in words of a single image and an entry that are gone', async () => {
    await open(answer({ cover: img('a'), related: { _ref: 'e', _kind: 'entry' } }, { cover: img('b') }, undefined, { files: { a: { state: 'gone' }, b: live() }, entries: { e: { state: 'gone' } } }));
    expect(field$('cover')!.textContent).toContain(h.imageGone);
    expect(field$('related')!.textContent).toContain(h.entryGone);
    expect(text()).toContain('1 mynd og 1 færsla eru ekki lengur til.');
  });
});

describe('reading it', () => {
  it('saves pending edits first, waits for them, and reads again when they are saved', async () => {
    const order: string[] = [];
    const settle = vi.fn(async () => (order.push('settle'), true));
    actions.compare.mockImplementation(async () => (order.push('compare'), answer({ title: 'a' }, { title: 'b' })));
    await show({ settle });
    expect(order).toEqual(['settle', 'compare']);
    // An edit starts to be saved while it is open.
    let saved!: (ok: boolean) => void;
    await show({ unsaved: true, settle: vi.fn(() => new Promise<boolean>((resolve) => (saved = resolve))) });
    expect(on(h.saving)).toBe(false);
    expect(text()).toContain(h.savingDetail);
    actions.compare.mockResolvedValue(answer({ title: 'a' }, { title: 'b' }, { title: 'typed' }, { draftVersion: 8 }));
    await show({ unsaved: false, settle });
    await act(async () => saved(true));
    expect(lost()!.textContent).toContain('typed');
    restoring({ ok: true, version: 9 });
    await click(h.replace);
    expect(actions.restore).toHaveBeenCalledWith('entry', 'opened', 8, 3);
  });

  it('offers no restore on top of edits that could not be saved', async () => {
    await open(answer({ title: 'a' }, { title: 'b' }), { settle: async () => false, unsaved: true });
    expect(alert()).toBe(t.editor.error);
    expect(button(h.restore)).toBeUndefined();
    await show({ settle: async () => true, unsaved: false });
    expect(on(h.restore)).toBe(true);
    await show({ blocked: true });
    expect(button(h.restore)).toBeUndefined();
  });

  it('waits for a publication before its commit, and then reads again', async () => {
    await open(answer({ title: 'a' }, { title: 'b' }), { publishing: true });
    expect([on(h.restore), text().includes(h.publishing)]).toEqual([false, true]);
    await click(h.restore);
    expect(actions.restore).not.toHaveBeenCalled();
    const before = actions.compare.mock.calls.length;
    await show({ publishing: false });
    expect(actions.compare.mock.calls.length).toBe(before + 1);
    expect(on(h.restore)).toBe(true);
  });

  it('a failed read says so, restores nothing and can be tried again', async () => {
    actions.compare.mockRejectedValueOnce(new Error('network'));
    await show();
    expect(alert()).toBe(h.loadFailed);
    expect(button(h.restore)).toBeUndefined();
    actions.compare.mockResolvedValue(answer({ title: 'a' }, { title: 'b' }));
    await click(h.retry);
    expect(on(h.restore)).toBe(true);
  });

  it('a version that cannot be brought to the current schema has no button', async () => {
    await open({ ok: false, code: 'cannot' });
    expect(alert()).toBe(h.cannot);
    expect(container.querySelector('button')).toBeNull();
  });

  it('says that dropped fields do not come along', async () => {
    await open(answer({ title: 'a' }, { title: 'b' }, undefined, { dropsFields: true }));
    expect(text()).toContain(h.olderSchema);
  });
});

describe('the restore', () => {
  const shown = answer({ title: 'a' }, { title: 'b' });

  it('sends the versions the comparison was made at, and hands over the version restored', async () => {
    await open(shown);
    let done!: (r: RestoreRevisionResult) => void;
    actions.restore.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await click(h.restore);
    expect(actions.restore).toHaveBeenCalledWith('entry', 'opened', 7, 3);
    expect(on(h.restoring)).toBe(false);
    expect(current.onBusyChange).toHaveBeenLastCalledWith(true);
    await click(h.restoring);
    expect(actions.restore).toHaveBeenCalledTimes(1);
    await act(async () => done({ ok: true, version: 8 }));
    expect(current.onRestored).toHaveBeenCalledWith('opened');
  });

  it('a conflict restores nothing, and „Hlaða aftur“ reads the comparison again', async () => {
    await open(shown);
    restoring({ ok: false, code: 'version_conflict' });
    await click(h.restore);
    expect(alert()).toBe(h.conflict);
    expect(current.onRestored).not.toHaveBeenCalled();
    expect(current.onBusyChange).toHaveBeenLastCalledWith(false);
    actions.compare.mockResolvedValue(answer({ title: 'a' }, { title: 'b' }, { title: 'theirs' }, { draftVersion: 9 }));
    await click(h.conflictReload);
    expect(lost()!.textContent).toContain('theirs');
    restoring({ ok: true, version: 10 });
    await click(h.replace);
    expect(actions.restore).toHaveBeenLastCalledWith('entry', 'opened', 9, 3);
  });

  it('a lost session leads to sign-in, and coming back reads the comparison again', async () => {
    await open(shown);
    restoring({ ok: false, code: 'auth' });
    button(h.restore)!.focus();
    await click(h.restore);
    expect(alert()).toBe(h.signedOut);
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/login');
    expect(document.activeElement).toBe(container.querySelector('a'));
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(on(h.restore)).toBe(true);
  });

  it('a version its rules refuse at the restore loses its button', async () => {
    await open(shown);
    restoring({ ok: false, code: 'upcast_failed' });
    await click(h.restore);
    expect(alert()).toBe(h.cannot);
    expect(container.querySelector('button')).toBeNull();
  });

  describe('when the answer never came', () => {
    beforeEach(async () => {
      await open(shown);
      actions.restore.mockRejectedValueOnce(new Error('network'));
      await click(h.restore);
      expect(alert()).toBe(h.failed);
      expect(text()).toContain(h.failedDetail);
    });

    it('„Reyna aftur“ restores again when the draft is as it was shown', async () => {
      restoring({ ok: true, version: 8 });
      await click(h.retry);
      expect(actions.restore).toHaveBeenCalledTimes(2);
      expect(current.onRestored).toHaveBeenCalledWith('opened');
    });

    it('does not restore twice when the first one was made after all', async () => {
      actions.compare.mockResolvedValue(answer({ title: 'a' }, { title: 'b' }, { title: 'a' }, { draftVersion: 8 }));
      await click(h.retry);
      expect(actions.restore).toHaveBeenCalledTimes(1);
      expect(current.onRestored).toHaveBeenCalledWith('opened');
    });

    it('shows the draft first when someone else changed it meanwhile', async () => {
      actions.compare.mockResolvedValue(answer({ title: 'a' }, { title: 'b' }, { title: 'theirs' }, { draftVersion: 8 }));
      await click(h.retry);
      expect(actions.restore).toHaveBeenCalledTimes(1);
      expect(current.onRestored).not.toHaveBeenCalled();
      expect(lost()!.textContent).toContain('theirs');
      expect(on(h.replace)).toBe(true);
    });
  });
});

describe('one field of the version, by itself (TM-13)', () => {
  const fetchButton = (key: string) => (field$(key) ?? container.querySelector<HTMLElement>(`[data-testid="version-lost-field"][data-key="${key}"]`))?.querySelector<HTMLButtonElement>('[data-testid="field-fetch"]') ?? null;
  const ready = (key: string) => fetchButton(key) !== null && fetchButton(key)!.getAttribute('aria-disabled') !== 'true';

  it('is offered for a field that differs from the draft, and gives the form the version\'s own value with its line', async () => {
    const onFetchField = vi.fn();
    await open(answer({ title: 'Hús við höfn', intro: 'x' }, { title: 'Hús við á', intro: 'x' }), { onFetchField });
    expect(fetchButton('title')?.textContent).toBe(h.fetchField);
    expect(fetchButton('title')?.getAttribute('aria-label')).toBe(`${h.fetchField}: Titill`);
    await act(async () => fetchButton('title')!.click());
    expect(onFetchField).toHaveBeenCalledOnce();
    const [key, value, line] = onFetchField.mock.calls[0]!;
    expect([key, value]).toEqual(['title', 'Hús við höfn']);
    // Said beside the field in the form, by the version's own time.
    expect(line).toBe(h.fetchedLine.replace('{when}', '21. des. kl. 16:31'));
    // Nothing was sent to the server: it is an edit of the open form.
    expect(actions.restore).not.toHaveBeenCalled();
  });

  it('compares with the draft, not only the site: what the draft already holds is not offered, what only the draft changed is', async () => {
    const onFetchField = vi.fn();
    // The title differs from the site but the draft already holds it; the intro is as on the site, but the draft changed it.
    await open(answer({ title: 'Nýtt', intro: 'Upprunalegt' }, { title: 'Gamalt', intro: 'Upprunalegt' }, { title: 'Nýtt', intro: 'Breytt í uppkasti' }), { onFetchField });
    expect(field$('title')).not.toBeNull();
    expect(fetchButton('title')).toBeNull();
    // Shown once, with what a restore would take from the draft.
    expect(field$('intro')).toBeNull();
    expect(ready('intro')).toBe(true);
    await act(async () => fetchButton('intro')!.click());
    expect(onFetchField).toHaveBeenCalledWith('intro', 'Upprunalegt', expect.any(String));
  });

  it('once pressed says so, stays where it is, and cannot be pressed twice, also after the comparison is read again', async () => {
    const onFetchField = vi.fn();
    await open(answer({ title: 'a' }, { title: 'b' }), { onFetchField });
    await act(async () => fetchButton('title')!.click());
    expect(fetchButton('title')?.textContent).toBe(h.fetched);
    expect(container.querySelector('[data-testid="field-fetched"]')?.textContent).toBe(`${h.fetched}: Titill`);
    // The form saves it, and the comparison reads the draft again: the draft now holds the version's value.
    actions.compare.mockResolvedValue(answer({ title: 'a' }, { title: 'b' }, { title: 'a' }));
    await show({ unsaved: true });
    await show({ unsaved: false });
    expect(fetchButton('title')?.textContent).toBe(h.fetched);
    await act(async () => fetchButton('title')!.click());
    expect(onFetchField).toHaveBeenCalledOnce();
  });

  it('waits while edits are being saved or could not be, and while the form cannot save', async () => {
    const onFetchField = vi.fn();
    await open(answer({ title: 'a' }, { title: 'b' }), { onFetchField, blocked: true });
    expect(fetchButton('title')).not.toBeNull();
    expect(ready('title')).toBe(false);
    await act(async () => fetchButton('title')!.click());
    expect(onFetchField).not.toHaveBeenCalled();
    // Typing meanwhile: off until the comparison has read the saved draft again.
    let read!: (result: CompareRevisionResult) => void;
    actions.compare.mockReturnValue(new Promise((resolve) => (read = resolve)));
    await show({ blocked: false, unsaved: true });
    expect(ready('title')).toBe(false);
    await show({ unsaved: false });
    expect(ready('title')).toBe(false);
    await act(async () => read(answer({ title: 'a' }, { title: 'b' })));
    expect(ready('title')).toBe(true);
  });

  it('is off on top of edits that could not be saved', async () => {
    await open(answer({ title: 'a' }, { title: 'b' }), { onFetchField: vi.fn(), settle: vi.fn(async () => false) });
    expect(fetchButton('title')).not.toBeNull();
    expect(ready('title')).toBe(false);
  });

  it('is not offered for a field that refers to something deleted, and says why; one in the trash is, as the comparison says of it', async () => {
    const onFetchField = vi.fn();
    const files = { gone: { state: 'gone' as const }, binned: { state: 'trashed' as const, url: null, purgeAfter: '2027-01-14T00:00:00Z' } };
    await open(answer({ cover: img('gone'), images: gallery('binned') }, { cover: img('other') }, { cover: img('other') }, { files: { ...files, other: { state: 'live', url: null } } }), { onFetchField });
    expect(fetchButton('cover')).toBeNull();
    expect(field$('cover')!.querySelector('[data-testid="field-fetch-gone"]')?.textContent).toBe(h.fetchGone);
    expect(ready('images')).toBe(true);
  });

  it('nor for a field that refers to an entry that is deleted', async () => {
    await open(answer({ related: { _ref: 'e1', _kind: 'entry' } }, {}, {}, { entries: { e1: { state: 'gone' } } }), { onFetchField: vi.fn() });
    expect(fetchButton('related')).toBeNull();
    expect(field$('related')!.textContent).toContain(h.fetchGone);
  });

  it('is not there at all where the form gives no way to set a field', async () => {
    await open(answer({ title: 'a' }, { title: 'b' }));
    expect(container.querySelector('[data-testid="field-fetch"]')).toBeNull();
  });
});
