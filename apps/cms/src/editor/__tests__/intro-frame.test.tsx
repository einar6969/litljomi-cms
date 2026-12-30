// @vitest-environment jsdom
// The introduction of a list, edited above it: the entry's own form in a compact frame (IntroFrame). What
// the form itself does (saving, conflicts, the history, publishing) has its own tests.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { PublicationStatusRow } from '../publish/status';

const rows = vi.hoisted(() => ({ status: null as unknown, published: 1 }));
const refresh = vi.hoisted(() => vi.fn());
const openSingletonAction = vi.hoisted(() => vi.fn());
const requestPublishAction = vi.hoisted(() => vi.fn());
const requestUnpublishAction = vi.hoisted(() => vi.fn(async () => ({ requestId: '00000000-0000-4000-8000-0000000000d7' })));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ saveDraftAction: vi.fn(async (_id: string, version: number) => ({ ok: true, version: version + 1 })), loadDraftAction: vi.fn(), restoreRevisionAction: vi.fn(), openSingletonAction }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction, requestUnpublishAction, requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) },
    from: (table: string) => {
      const answer = table === 'publication_status' ? rows.status : { published_draft_version: rows.published, draft_version: 2, status: rows.published === 2 ? 'published' : 'changed' };
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: answer, error: null }) };
      return chain;
    },
  }),
}));

const { EntryForm } = await import('../form/EntryForm');
const { StartIntro } = await import('../form/StartIntro');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const LIVE = {
  request_id: 'q1', latest_request_id: 'q1', status: 'committed', tenant_id: TENANT.id, entry_id: ENTRY, action: 'publish', latest_action: 'publish', error: null,
  requested_at: '2026-12-16T12:00:00Z', release_number: 1, release_status: 'delivered', omitted: false, missing_assets: null, site_count: 1,
  sites_notified: 1, sites_live_ok: 1, sites_not_confirmed: 0, retries_exhausted: false, live_retrying: false, nothing_checked: false, sites_check_pending: 0, sites_check_unconfirmed: 0,
} as unknown as PublicationStatusRow;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  rows.published = 1;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const wait = async (ms = 60) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const render = async (over: Partial<React.ComponentProps<typeof EntryForm>> = {}) => {
  rows.status = over.initialStatus === undefined ? LIVE : over.initialStatus;
  await act(async () =>
    root.render(
      <EntryForm schemaVersion={1} tenant={TENANT} userId="00000000-0000-4000-8000-0000000000b1" entryId={ENTRY} fields={[{ key: 'text', kind: 'text', label: 'Inngangur', required: true, multiline: true }]} titleKey="text" initialData={{ text: 'Við hjálpum' }} initialVersion={1} published publishedVersion={1} initialStatus={LIVE} fixedHeading="Inngangur að starfssviðum" inline={{ publish: 'Birta inngang' }} {...over} />,
    ),
  );
  await wait();
};
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name);
const type = (value: string) =>
  act(async () => {
    const box = container.querySelector('textarea')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('an introduction in its frame', () => {
  it('is a section under its own name, with no page heading and no bar of its own', async () => {
    await render();
    const section = container.querySelector('section')!;
    expect(document.getElementById(section.getAttribute('aria-labelledby')!)!.textContent).toBe('Inngangur að starfssviðum');
    expect(container.querySelector('h1, header')).toBeNull();
    // The field keeps its label for a screen reader, and the pencil is only a sign.
    expect(container.querySelector('label')!.textContent).toContain('Inngangur');
    expect(container.querySelector('.intro-pencil svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows its actions only while it holds what the site does not', async () => {
    await render();
    expect(button('Birta inngang')).toBeUndefined();
    await type('Við hjálpum þér');
    expect(button('Birta inngang')).toBeDefined();
    expect(button(t.preview.open)).toBeDefined();
  });

  it.each([
    ['there is no site', { site_count: 0, sites_notified: 0, sites_live_ok: 0 }],
    ['the site has not confirmed the last one', { sites_live_ok: 0, sites_not_confirmed: 1, retries_exhausted: true }],
  ])('shows them for a saved change also while %s', async (_case, over) => {
    const status = { ...LIVE, ...over } as PublicationStatusRow;
    await render({ initialVersion: 2, initialStatus: status });
    expect(button('Birta inngang')).toBeDefined();
  });

  it('a delivery committed and retried is a state: no second „Birta“ for the same content, and a change can be published meanwhile', async () => {
    const retrying = { ...LIVE, sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true } as PublicationStatusRow;
    await render({ initialStatus: retrying });
    expect(button('Birta inngang')).toBeUndefined();
    await type('Við hjálpum þér');
    const birta = button('Birta inngang')!;
    expect(birta.getAttribute('aria-disabled')).toBeNull();
  });

  it('„Taka af vef…“ in its „Meira“ can be asked and confirmed while a delivery is retried', async () => {
    const retrying = { ...LIVE, sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true } as PublicationStatusRow;
    await render({ initialStatus: retrying });
    const more = [...container.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? '').startsWith(t.entries.bar.more))!;
    await act(async () => void more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await wait();
    const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent?.includes(t.publish.unpublishMenu))!;
    expect(item.hasAttribute('data-disabled')).toBe(false);
    await act(async () => item.click());
    await wait();
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>('[data-testid="unpublish-dialog"] button')].find((b) => b.textContent === t.publish.unpublishConfirmButton)!;
    expect(confirm.disabled).toBe(false);
    await act(async () => confirm.click());
    await wait();
    expect(requestUnpublishAction).toHaveBeenCalledWith(ENTRY);
  });

  it('hides them with no site, once everything is published', async () => {
    await render({ initialStatus: { ...LIVE, site_count: 0, sites_notified: 0, sites_live_ok: 0 } as PublicationStatusRow });
    expect(button('Birta inngang')).toBeUndefined();
  });

  it('shows them for a draft never published', async () => {
    await render({ published: false, publishedVersion: null, initialStatus: null });
    expect(button('Birta inngang')).toBeDefined();
  });

  it('stops saying in red that it cannot be published once the text it was refused for fits', async () => {
    const refused = { ...LIVE, status: 'failed_validation', release_number: null, release_status: null, error: { code: 'invalid_data', issues: [{ code: 'too_big', path: ['text'] }] } } as unknown as PublicationStatusRow;
    await render({ fields: [{ key: 'text', kind: 'text', label: 'Inngangur', required: true, multiline: true, max: 10 }], initialData: { text: 'a'.repeat(12) }, initialStatus: refused });
    const pill = () => container.querySelector('[data-testid="publish-state"]')!;
    expect(pill().getAttribute('data-tone')).toBe('error');
    expect(pill().textContent).toContain(t.publish.invalid.replace(/:\s*$/, ''));
    await type('a'.repeat(10));
    expect(pill().getAttribute('data-tone')).not.toBe('error');
    expect(pill().textContent).not.toContain(t.publish.invalid.replace(/:\s*$/, ''));
    // Over it again: the refusal is true again.
    await type('a'.repeat(11));
    expect(pill().getAttribute('data-tone')).toBe('error');
  });

  it('publishes by itself, and gives the focus to its menu when the actions go', async () => {
    requestPublishAction.mockImplementation(async () => {
      rows.published = 2;
      rows.status = { ...LIVE, request_id: 'q2', latest_request_id: 'q2' };
      return { requestId: 'q2' };
    });
    await render();
    await type('Við hjálpum þér');
    button('Birta inngang')!.focus();
    await act(async () => button('Birta inngang')!.click());
    // Pressed twice, one request: it stays focusable while the first is decided.
    const pressed = button(t.publish.publishing);
    if (pressed) await act(async () => pressed.click());
    for (let i = 0; i < 60 && container.querySelector('.intro-acts'); i++) await wait(50);
    expect(requestPublishAction).toHaveBeenCalledExactlyOnceWith(ENTRY, 2);
    expect(container.querySelector('.intro-acts')).toBeNull();
    expect(document.activeElement).toBe(container.querySelector('.intro-menu button'));
  });

  it('a refusal is said at the field, not twice', async () => {
    const refused = { ...LIVE, status: 'failed_validation', error: { code: 'invalid_data', issues: [{ code: 'invalid_type', path: ['text'], message: 'x' }] } } as unknown as PublicationStatusRow;
    await render({ published: false, publishedVersion: null, initialData: {}, initialStatus: refused });
    expect(container.querySelector('[data-testid="refusal-text"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="publish-refusal"]')).toBeNull();
  });
});

describe('an introduction with no entry yet', () => {
  const start = () => act(async () => void button(t.intro.start)!.click());
  it('is created when asked for, and the page is read again', async () => {
    openSingletonAction.mockResolvedValue({ ok: true, entryId: ENTRY });
    await act(async () => root.render(<StartIntro tenantSlug="acme" type="lead" label="Inngangur" />));
    expect(openSingletonAction).not.toHaveBeenCalled();
    await start();
    expect(openSingletonAction).toHaveBeenCalledExactlyOnceWith('acme', 'lead');
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('says so when that fails, and can be asked again', async () => {
    openSingletonAction.mockResolvedValue({ ok: false, code: 'error' });
    await act(async () => root.render(<StartIntro tenantSlug="acme" type="lead" label="Inngangur" />));
    await start();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(t.singleton.openFailed);
    expect(refresh).not.toHaveBeenCalled();
    expect(button(t.intro.start)!.disabled).toBe(false);
  });
});
