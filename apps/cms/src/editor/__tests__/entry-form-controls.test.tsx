// @vitest-environment jsdom
// Stage 6, B.2: the form tells the publishing controls the draft differs from what is published as
// soon as an edit is typed, not only once it is saved; a save that fails leaves it so; and an edit
// undone, once the database finds the saved content the published one again, reads „Engar óbirtar
// breytingar“ with „Opna á vef“ again (EntryForm: `publication.changed || pending || saving`).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { PublicationStatusRow } from '../publish/status';

const actions = vi.hoisted(() => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), setSlugAction: vi.fn(), restoreRevisionAction: vi.fn() }));
const db = vi.hoisted(() => ({ detail: { draft_version: 1, published_draft_version: 1, status: 'published' } as Record<string, unknown>, status: null as unknown }));
const rpc = vi.hoisted(() => vi.fn());
const requestUnpublishAction = vi.hoisted(() => vi.fn(async () => ({ requestId: '00000000-0000-4000-8000-0000000000d7' })));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => actions);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction, requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));
const sharePreviewAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/(editor)/t/[tenant]/share-actions', () => ({ sharePreviewAction, updateSharedPreviewAction: vi.fn(), closeSharedPreviewAction: vi.fn(), removePreviewAnswerAction: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) },
    rpc,
    from: (table: string) => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: table === 'entry_detail' ? db.detail : (db.status ?? ROW), error: null }) };
      return chain;
    },
  }),
}));

const { EntryForm } = await import('../form/EntryForm');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const SITE = 'https://vefur.example/frettir/frett';
const FIELDS = [
  { key: 'title', kind: 'text', label: 'Titill', required: true },
  { key: 'excerpt', kind: 'text', label: 'Inngangur', required: false, multiline: true },
];
const ROW = {
  request_id: 'q1', latest_request_id: 'q1', status: 'committed', tenant_id: TENANT.id, entry_id: ENTRY, action: 'publish', latest_action: 'publish', error: null,
  requested_at: '2026-12-27T14:37:00Z', release_number: 1, release_status: 'delivered', omitted: false, missing_assets: null, site_count: 1,
  sites_notified: 1, sites_live_ok: 1, sites_not_confirmed: 0, retries_exhausted: false, live_retrying: false, nothing_checked: false,
  sites_check_pending: 0, sites_check_unconfirmed: 0,
} as unknown as PublicationStatusRow;

let container: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.clearAllMocks();
  db.detail = { draft_version: 1, published_draft_version: 1, status: 'published' };
  db.status = null;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt', excerpt: 'Inngangur' }} initialVersion={1} published publishedVersion={1} initialStatus={ROW} siteUrl={SITE} />,
    ),
  );
  await pause(0);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const pause = (ms = 1600) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const draft = () => container.querySelector('[data-testid="pub-draft"] .pub-val')?.textContent;
const birta = () => [...container.querySelectorAll('button')].filter((b) => b.textContent === t.publish.publish);
const open = () => [...container.querySelectorAll('a')].filter((a) => a.textContent === t.publish.controls.open);
async function type(text: string) {
  const input = container.querySelector<HTMLTextAreaElement>('#field-excerpt')!;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('„Deila forskoðun“ (architecture §7.5)', () => {
  const shared = { link: null, answers: [{ id: 'a1', question: 'Rétt?', name: 'Jóna', verdict: 'ok' as const, comment: null, draft_version: 1, copy_replaced: false, link_open: false, answered_on: '2026-12-27', place: 1 }] };
  const form = async (over: object) => {
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<EntryForm schemaVersion={1} tenant={{ ...TENANT, sharesPreview: true }} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt', excerpt: 'Inngangur' }} initialVersion={1} published publishedVersion={1} initialStatus={ROW} initialShared={shared} {...over} />));
  };
  const card = () => container.querySelector('[data-testid="shared-card"]');

  it('has its card only where it can be shared, and not on an introduction above a list', async () => {
    await form({});
    expect(card()!.textContent).toContain('Jóna');
    await form({ tenant: TENANT });
    expect(card()).toBeNull();
    await form({ inline: { publish: 'Birta' }, frame: 'page', fixedHeading: 'Inngangur' });
    expect(card()).toBeNull();
    expect(container.innerHTML).not.toContain(t.sharedPreview.menu);
  });

  it('is there for an entry that waits to be published, whose form is locked', async () => {
    sharePreviewAction.mockResolvedValue({ ok: false, code: 'unavailable' });
    await form({ tenant: { ...TENANT, sharesPreview: true, publishLater: true }, initialSchedules: { publish: { at: new Date(Date.now() + 86_400_000).toISOString() }, unpublish: null } });
    expect(container.querySelector('#field-excerpt')!.matches(':disabled')).toBe(true);
    await act(async () => card()!.querySelector('button')!.click());
    const dialog = document.querySelector('[data-testid="share-dialog"]')!;
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === t.sharedPreview.make)!.click());
    await pause(0);
    expect(sharePreviewAction).toHaveBeenCalledExactlyOnceWith({ tenant: 'acme', userId: USER, entryId: ENTRY, version: 1, question: t.sharedPreview.questionDefault });
  });
});

describe('a set time that could not be read', () => {
  const again = async (initialSchedules: 'unread' | undefined) => {
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt' }} initialVersion={1} published publishedVersion={1} initialStatus={ROW} initialSchedules={initialSchedules} />));
    return container.querySelector('[data-testid="schedule-line"]')!.textContent;
  };
  it('is said, and never shown as nothing waiting', async () => {
    expect(await again('unread')).toBe(t.publish.schedule.notRead);
    expect(await again(undefined)).toBe('');
  });
});

describe('a form whose draft waits to be published', () => {
  const lockedForm = async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const at = new Date(Date.now() + 86_400_000).toISOString();
    await act(async () => root.render(<EntryForm schemaVersion={1} tenant={{ ...TENANT, publishLater: true }} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt', excerpt: 'Inngangur' }} initialVersion={1} published publishedVersion={1} initialStatus={ROW} initialSchedules={{ publish: { at }, unpublish: null }} />));
    return container.querySelector<HTMLTextAreaElement>('#field-excerpt')!;
  };

  it('is read, not changed: no control takes anything, and nothing is saved', async () => {
    const input = await lockedForm();
    expect(input.matches(':disabled')).toBe(true);
    expect(container.querySelector('#field-title')!.matches(':disabled')).toBe(true);
    expect(container.querySelector('[data-testid="locked"]')!.textContent).toContain(t.publish.schedule.publish.locked);
    await type('Annað');
    await pause(5_000);
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
  });

  it('opens again as soon as the publication is cancelled', async () => {
    const input = await lockedForm();
    vi.mocked((await import('@/app/(editor)/t/[tenant]/publish-actions')).unschedulePublishAction).mockResolvedValue({ cancelled: true });
    await act(async () => [...container.querySelectorAll('button')].find((b) => b.textContent === t.publish.schedule.publish.cancel)!.click());
    expect(input.matches(':disabled')).toBe(false);
    expect(container.querySelector('[data-testid="locked"]')).toBeNull();
  });
});

describe('the form and the publishing controls', () => {
  it('as published at first: „Engar óbirtar breytingar“ and „Opna á vef“', () => {
    expect(draft()).toBe(t.publish.controls.noChanges);
    expect(open().length).toBeGreaterThan(0);
    expect(birta()).toHaveLength(0);
  });

  it('an edit typed, before it is saved, already differs: „Óbirtar breytingar“ and „Birta“', async () => {
    actions.saveDraftAction.mockReturnValue(new Promise(() => {}));
    await type('Nýr inngangur');
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
    expect(draft()).toBe(t.publish.changed);
    expect(birta()).toHaveLength(1);
    expect(open()).toHaveLength(0);
  });

  it('a save that fails leaves it differing', async () => {
    actions.saveDraftAction.mockResolvedValue({ ok: false, code: 'error' });
    await type('Nýr inngangur');
    await pause();
    await pause();
    expect(actions.saveDraftAction).toHaveBeenCalled();
    expect(draft()).toBe(t.publish.changed);
    expect(birta()).toHaveLength(1);
  });

  it('an edit undone reads as published again once the database finds the saved content the published one', async () => {
    actions.saveDraftAction.mockResolvedValue({ ok: true, version: 2 });
    db.detail = { draft_version: 2, published_draft_version: 1, status: 'published' };
    await type('Nýr inngangur');
    await type('Inngangur');
    expect(draft()).toBe(t.publish.changed);
    await pause();
    await pause(100);
    expect(actions.saveDraftAction).toHaveBeenCalledOnce();
    expect(draft()).toBe(t.publish.controls.noChanges);
    expect(open().length).toBeGreaterThan(0);
  });
});

// WR-14: ⌘S in the form saves what was typed at once, and the save line answers it.
describe('⌘S in the form', () => {
  const save = () => container.querySelector<HTMLElement>('.bar-status .save')!;
  async function pressSave(on: Element = document.body): Promise<boolean> {
    const event = new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true });
    await act(async () => void on.dispatchEvent(event));
    return event.defaultPrevented;
  }

  it('sends what was typed without waiting for the pause, and „Vistað“ stands out once it has landed', async () => {
    let finish: (result: { ok: true; version: number }) => void = () => {};
    actions.saveDraftAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    db.detail = { draft_version: 2, published_draft_version: 1, status: 'changed' };
    await type('Nýr inngangur');
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
    expect(await pressSave(container.querySelector('#field-excerpt')!)).toBe(true);
    expect(actions.saveDraftAction).toHaveBeenCalledExactlyOnceWith(ENTRY, 1, { title: 'Frétt', excerpt: 'Nýr inngangur' }, USER, { schemaVersion: 1 });
    expect(save().textContent).toBe(t.editor.saving);
    expect(save().hasAttribute('data-asked')).toBe(false);
    await act(async () => finish({ ok: true, version: 2 }));
    await pause(0);
    expect(save().textContent).toBe(t.editor.saved);
    expect(save().hasAttribute('data-asked')).toBe(true);
    // The pause that would have sent it sends nothing more.
    await pause();
    expect(actions.saveDraftAction).toHaveBeenCalledTimes(1);
    await pause(2_000);
    expect(save().hasAttribute('data-asked')).toBe(false);
  });

  it('with nothing to save, sends nothing and says „Vistað“', async () => {
    expect(save().textContent).toBe('');
    expect(await pressSave()).toBe(true);
    expect(actions.saveDraftAction).not.toHaveBeenCalled();
    expect(save().textContent).toBe(t.editor.saved);
    expect(save().getAttribute('role')).toBe('status');
    expect(save().hasAttribute('data-asked')).toBe(true);
  });

  it('after a save that failed, tries again, and says „Vistað“ only if that lands', async () => {
    actions.saveDraftAction.mockResolvedValueOnce({ ok: false, code: 'error' }).mockResolvedValueOnce({ ok: false, code: 'error' }).mockResolvedValueOnce({ ok: true, version: 2 });
    db.detail = { draft_version: 2, published_draft_version: 1, status: 'changed' };
    await type('Nýr inngangur');
    await pause();
    expect(save().textContent).toBe(t.editor.notSaved);
    await pressSave();
    await pause(0);
    expect(actions.saveDraftAction).toHaveBeenCalledTimes(2);
    expect(save().textContent).toBe(t.editor.notSaved);
    expect(save().hasAttribute('data-asked')).toBe(false);
    await pressSave();
    await pause(0);
    expect(actions.saveDraftAction).toHaveBeenCalledTimes(3);
    expect(save().textContent).toBe(t.editor.saved);
    expect(save().hasAttribute('data-asked')).toBe(true);
  });

  it('never publishes: ⌘Enter is no key of the form', async () => {
    const { requestPublishAction } = await import('@/app/(editor)/t/[tenant]/publish-actions');
    actions.saveDraftAction.mockResolvedValue({ ok: true, version: 2 });
    db.detail = { draft_version: 2, published_draft_version: 1, status: 'changed' };
    await type('Nýr inngangur');
    const event = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true });
    await act(async () => void container.querySelector('#field-excerpt')!.dispatchEvent(event));
    await pause();
    expect(event.defaultPrevented).toBe(false);
    expect(requestPublishAction).not.toHaveBeenCalled();
    expect(birta()).toHaveLength(1);
  });
});

// OB-01: the line after a restore agrees with the draft's line beside it.
describe('the line after a restore', () => {
  const h = t.editor.history;
  const AT = '2026-12-21T16:31:00Z';
  /** A sentence of the copy without the version's time before it. */
  const said = (words: string) => words.slice(words.indexOf('{when}') + '{when}'.length).trim();
  /** The line's text: the one status that says the version is in the draft (both sentences open so). */
  const notice = () => [...container.querySelectorAll('[role="status"]')].map((el) => el.textContent ?? '').find((text) => text.includes(said(h.restored).split('.')[0]!)) ?? null;
  const open_ = async (props: { initialVersion: number; sameAsPublished?: boolean; published?: boolean }) => {
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () =>
      root.render(
        <EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt', excerpt: 'Inngangur' }} published publishedVersion={1} initialStatus={ROW} siteUrl={SITE} restored={AT} {...props} />,
      ),
    );
    await pause(0);
  };

  it('restoring the version that is published: nothing to publish, as the draft\'s line says', async () => {
    db.detail = { draft_version: 2, published_draft_version: 1, status: 'published' };
    await open_({ initialVersion: 2, sameAsPublished: true });
    expect(draft()).toBe(t.publish.controls.noChanges);
    expect(notice()).toContain(said(h.restoredSame));
    expect(notice()).not.toContain(said(h.restored));
    expect(birta()).toHaveLength(0);
  });

  it('restoring an older version: publish to put it on the site', async () => {
    db.detail = { draft_version: 2, published_draft_version: 1, status: 'changed' };
    await open_({ initialVersion: 2 });
    expect(draft()).toBe(t.publish.changed);
    expect(notice()).toContain(said(h.restored));
    expect(birta()).toHaveLength(1);
  });

  it('once an edit is typed on top of it, there is something to publish again', async () => {
    db.detail = { draft_version: 2, published_draft_version: 1, status: 'published' };
    await open_({ initialVersion: 2, sameAsPublished: true });
    actions.saveDraftAction.mockReturnValue(new Promise(() => {}));
    await type('Nýr inngangur');
    expect(draft()).toBe(t.publish.changed);
    expect(notice()).toContain(said(h.restored));
  });
});

describe("the entry's address on the site after its first publish", () => {
  it('is read once the page sees the publish committed, and tried once more when the read fails', async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const url = 'https://vefur.example/frettir/frett-um-vorid';
    const readSiteLink = vi.fn<(id: string) => Promise<string | null>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(url);
    // Opened before its first publish: nothing published, the publish already committed when read.
    await act(async () =>
      root.render(
        <EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt', excerpt: 'Inngangur' }} initialVersion={1} published={false} publishedVersion={null} initialStatus={ROW} siteUrl={null} readSiteLink={readSiteLink} />,
      ),
    );
    for (let i = 0; i < 5; i++) await pause(10);
    expect(readSiteLink).toHaveBeenCalledTimes(2);
    expect(readSiteLink).toHaveBeenCalledWith(ENTRY);
    expect(open()[0]?.getAttribute('href')).toBe(url);
    // Read once it answered: no more reads.
    await pause(5_000);
    expect(readSiteLink).toHaveBeenCalledTimes(2);
  });

  it('a read that answers nothing is tried once more, then left', async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const readSiteLink = vi.fn<(id: string) => Promise<string | null>>().mockResolvedValue(null);
    await act(async () =>
      root.render(
        <EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt', excerpt: 'Inngangur' }} initialVersion={1} published={false} publishedVersion={null} initialStatus={ROW} siteUrl={null} readSiteLink={readSiteLink} />,
      ),
    );
    for (let i = 0; i < 5; i++) await pause(10);
    await pause(5_000);
    expect(readSiteLink).toHaveBeenCalledTimes(2);
  });
});

describe('„Taka af vef…“ while a delivery is retried', () => {
  it('says how many entries refer to this one now, not when the page was read, each time it is asked (ST-06)', async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const use = (n: number) => ({ entryId: `u${n}`, href: `/t/acme/news/u${n}`, title: `Frétt ${n}`, typeLabel: 'Frétt', published: true, draft: true });
    await act(async () =>
      root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt', excerpt: 'Inngangur' }} initialVersion={1} published publishedVersion={1} initialStatus={ROW} siteUrl={SITE} uses={[use(1), use(2), use(3)]} />),
    );
    await pause(0);
    const dialog = () => document.body.querySelector('[data-testid="unpublish-dialog"]');
    const ask = async () => {
      const more = [...document.body.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === t.entries.bar.more || b.textContent === t.entries.bar.more)!;
      await act(async () => void more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
      await pause(0);
      await act(async () => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent?.includes(t.publish.unpublishMenu))!.click());
      await pause(0);
    };
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: [{ entry_id: 'u1' }], error: null });
    await ask();
    expect(rpc).toHaveBeenCalledExactlyOnceWith('entry_uses', { p_entry_id: ENTRY });
    expect(dialog()!.textContent).toContain('1 færsla vísar í þessa.');
    await act(async () => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.publish.cancel)!.click());
    await pause(500);
    expect(dialog()).toBeNull();
    // Read again, and failing this time: nothing is said, least of all an old number.
    rpc.mockResolvedValueOnce({ data: null, error: { code: '57014' } });
    await ask();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(dialog()!.textContent).toContain(t.publish.unpublishConfirm);
    expect(dialog()!.textContent).not.toMatch(/í þessa|vísa hingað/);
  });

  it('can be asked and confirmed: the database takes a withdrawal then', async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const retrying = { ...ROW, sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true } as PublicationStatusRow;
    db.status = retrying;
    await act(async () =>
      root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt', excerpt: 'Inngangur' }} initialVersion={1} published publishedVersion={1} initialStatus={retrying} siteUrl={SITE} />),
    );
    await pause(0);
    const more = [...document.body.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === t.entries.bar.more || b.textContent === t.entries.bar.more)!;
    await act(async () => void more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await pause(0);
    const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent?.includes(t.publish.unpublishMenu))!;
    expect(item.hasAttribute('data-disabled')).toBe(false);
    await act(async () => item.click());
    await pause(0);
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>('[data-testid="unpublish-dialog"] button')].find((b) => b.textContent === t.publish.unpublishConfirmButton)!;
    expect(confirm.disabled).toBe(false);
    await act(async () => confirm.click());
    await pause(0);
    expect(requestUnpublishAction).toHaveBeenCalledWith(ENTRY);
  });
});
