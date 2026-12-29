// @vitest-environment jsdom
import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const actions = vi.hoisted(() => ({ assetPreviewAction: vi.fn(), saveAssetDetailsAction: vi.fn(), restoreAssetDetailsAction: vi.fn(), renameAssetAction: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => actions);
/** The browser's reads (stage 6): api.asset_publication's row for the file, publication_status, and asset_list after a conflict. */
const browser = vi.hoisted(() => ({
  rows: [] as unknown[],
  status: [] as unknown[],
  stored: null as unknown,
  calls: [] as { name: string; args: unknown }[],
  /** asset_list's answer after a broken chain or a conflict; by default the stored row. */
  single: null as null | (() => Promise<{ data: unknown; error: unknown }>),
  /** api.asset_publication's answer; by default the rows. */
  publication: null as null | (() => Promise<{ data: unknown; error: unknown }>),
}));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({
    rpc: (name: string, args: unknown) => ({
      select: async () => (browser.calls.push({ name, args }), browser.publication ? browser.publication() : { data: browser.rows, error: null }),
    }),
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        then: (resolve: (a: unknown) => unknown) => (browser.calls.push({ name: table, args: null }), Promise.resolve({ data: browser.status, error: null }).then(resolve)),
        maybeSingle: async () => (browser.calls.push({ name: table, args: null }), browser.single ? browser.single() : { data: browser.stored, error: null }),
      };
      for (const m of ['select', 'eq', 'in']) chain[m] = () => chain;
      return chain;
    },
  }),
}));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const { AssetDetail } = await import('../media/AssetDetail');
type DetailProps = Parameters<typeof AssetDetail>[0];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ASSET = '00000000-0000-4000-8000-0000000000a1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  browser.rows = [];
  browser.status = [];
  browser.stored = null;
  browser.calls = [];
  browser.single = null;
  browser.publication = null;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = async (element: ReactElement) => act(async () => root.render(element));
const $ = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name)!;
const link = (name: string) => [...container.querySelectorAll('a')].find((a) => a.textContent?.includes(name) || a.getAttribute('aria-label') === name);

async function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const FILE: DetailProps['file'] = {
  id: ASSET,
  filename: 'rugbraud.jpg',
  ownName: 'rugbraud.jpg',
  pages: null,
  hasText: null,
  mime: 'image/jpeg',
  width: 2048,
  height: 716,
  bytes: 61_952,
  createdAt: '2026-10-04T12:00:00Z',
  uploaded: '4. okt. 2026',
  focal: null,
  defaultAlt: 'Brauð',
  caption: null,
  credit: 'Þóra',
};

const detail = (o: Partial<DetailProps> = {}) => (
  <AssetDetail file={FILE} url="http://127.0.0.1:54321/thumb" usage={[]} originalHref={`/t/demo/assets/${ASSET}/original`} autoReleases={false} {...o} />
);

describe('AssetDetail', () => {
  it("shows the file's name, type, size, dimensions and upload date, and links its original in a new tab", async () => {
    await render(detail());
    expect($('[data-testid="asset-filename"]')?.textContent).toBe('rugbraud.jpg');
    expect($('[data-testid="asset-type"]')?.textContent).toBe('JPEG');
    expect($('[data-testid="asset-size"]')?.textContent).toBe('60,5 KB');
    expect($('[data-testid="asset-dimensions"]')?.textContent).toBe('2048 × 716 px');
    expect($('[data-testid="asset-uploaded"]')?.textContent).toBe('4. okt. 2026');
    const original = link(t.library.detail.original)!;
    expect(original.getAttribute('href')).toBe(`/t/demo/assets/${ASSET}/original`);
    expect(original.getAttribute('target')).toBe('_blank');
  });

  it('shows alt text, caption and credit with their help, and one save button that waits for a change', async () => {
    await render(detail());
    const alt = $<HTMLInputElement>('#asset-alt')!;
    const caption = $<HTMLTextAreaElement>('#asset-caption')!;
    const credit = $<HTMLInputElement>('#asset-credit')!;
    expect([alt.value, caption.value, credit.value]).toEqual(['Brauð', '', 'Þóra']);
    expect([alt.maxLength, caption.maxLength, credit.maxLength]).toEqual([1000, 1000, 300]);
    const help = (el: Element) => document.getElementById(el.getAttribute('aria-describedby')!)?.textContent;
    expect([help(alt), help(caption), help(credit)]).toEqual([t.library.detail.altHelp, t.library.detail.captionHelp, t.library.detail.creditHelp]);
    expect(button(t.library.detail.save).disabled).toBe(true);
    await type(caption, 'Nýbakað');
    expect(button(t.library.detail.save).disabled).toBe(false);
    await type(caption, '');
    expect(button(t.library.detail.save).disabled).toBe(true);
  });

  const savedAs = (o: Partial<{ focal: { x: number; y: number } | null; defaultAlt: string | null; caption: string | null; credit: string | null }>, version: number | null = 2) => ({
    ok: true,
    version,
    // The action answers with the fields it wrote, only.
    saved: o,
  });

  it('saves the texts that changed, trimmed, and says „Vistað“ in a polite line', async () => {
    actions.saveAssetDetailsAction.mockResolvedValue(savedAs({ defaultAlt: 'Rúgbrauð á borði', caption: 'Nýbakað', credit: null }));
    await render(detail());
    await type($<HTMLInputElement>('#asset-alt')!, '  Rúgbrauð á borði ');
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað');
    await type($<HTMLInputElement>('#asset-credit')!, '');
    await act(async () => button(t.library.detail.save).click());
    expect(actions.saveAssetDetailsAction).toHaveBeenCalledWith(ASSET, { defaultAlt: 'Rúgbrauð á borði', caption: 'Nýbakað', credit: null });
    expect($('[data-testid="asset-line"]')?.textContent).toBe(t.editor.saved);
    expect($('[data-testid="asset-line"]')?.getAttribute('role')).toBe('status');
    expect($<HTMLInputElement>('#asset-alt')!.value).toBe('Rúgbrauð á borði');
    expect(button(t.library.detail.save).disabled).toBe(true);
    // Only what changed is sent: the server keeps the rest as stored.
    actions.saveAssetDetailsAction.mockResolvedValue(savedAs({ credit: 'Jón' }, 3));
    await type($<HTMLInputElement>('#asset-credit')!, 'Jón');
    await act(async () => button(t.library.detail.save).click());
    expect(actions.saveAssetDetailsAction).toHaveBeenLastCalledWith(ASSET, { credit: 'Jón' });
  });

  it('renames the file, with the texts under the one button: the CMS\'s name alone, and the files beside it are read again (MD-07)', async () => {
    actions.renameAssetAction.mockResolvedValue({ ok: true, name: 'Rúgbrauð á borði' });
    await render(detail());
    expect($('[data-testid="asset-own-name"]')).toBeNull();
    await type($<HTMLInputElement>('#asset-name')!, ' Rúgbrauð á borði ');
    await act(async () => button(t.library.detail.save).click());
    expect(actions.renameAssetAction).toHaveBeenCalledWith(ASSET, ' Rúgbrauð á borði ');
    expect(actions.saveAssetDetailsAction).not.toHaveBeenCalled();
    expect($('[data-testid="asset-filename"]')?.textContent).toBe('Rúgbrauð á borði');
    expect($('[data-testid="asset-own-name"]')?.textContent).toBe('rugbraud.jpg');
    expect($('[data-testid="asset-line"]')?.textContent).toBe(t.editor.saved);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(button(t.library.detail.save).disabled).toBe(true);
    // An empty name gives the file its own back.
    actions.renameAssetAction.mockResolvedValue({ ok: true, name: 'rugbraud.jpg' });
    await type($<HTMLInputElement>('#asset-name')!, '');
    await act(async () => button(t.library.detail.save).click());
    expect($<HTMLInputElement>('#asset-name')!.value).toBe('rugbraud.jpg');
    expect($('[data-testid="asset-own-name"]')).toBeNull();
  });

  it('keeps what is typed on in the name while it is saved', async () => {
    let answer = (_: unknown) => {};
    actions.renameAssetAction.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render(detail());
    await type($<HTMLInputElement>('#asset-name')!, 'Nýtt');
    await act(async () => button(t.library.detail.save).click());
    await type($<HTMLInputElement>('#asset-name')!, 'Nýtt heiti');
    await act(async () => answer({ ok: true, name: 'Nýtt' }));
    expect($('[data-testid="asset-filename"]')?.textContent).toBe('Nýtt');
    expect($<HTMLInputElement>('#asset-name')!.value).toBe('Nýtt heiti');
    expect(button(t.library.detail.save).disabled).toBe(false);
  });

  it('does not say „Vistað“ when the name was saved and the texts were refused', async () => {
    actions.renameAssetAction.mockResolvedValue({ ok: true, name: 'Nýtt' });
    actions.saveAssetDetailsAction.mockResolvedValue({ ok: false, code: 'error' });
    await render(detail());
    await type($<HTMLInputElement>('#asset-name')!, 'Nýtt');
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað');
    await act(async () => button(t.library.detail.save).click());
    expect($('[role="alert"]')?.textContent).toBe(t.editor.image.updateError);
    expect($('[data-testid="asset-line"]')?.textContent ?? '').toBe('');
  });

  it('keeps a typed name whose save fails, says why, and does not go on to the texts', async () => {
    actions.renameAssetAction.mockResolvedValue({ ok: false, code: 'error' });
    await render(detail());
    await type($<HTMLInputElement>('#asset-name')!, 'Nýtt heiti');
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað');
    await act(async () => button(t.library.detail.save).click());
    expect($('[role="alert"]')?.textContent).toBe(t.editor.image.updateError);
    expect($<HTMLInputElement>('#asset-name')!.value).toBe('Nýtt heiti');
    expect(actions.saveAssetDetailsAction).not.toHaveBeenCalled();
  });

  it('shows a PDF its name, its pages, and that no text was found in it; nothing where that is not known (MD-12)', async () => {
    const pdf = { ...FILE, filename: 'skyrsla.pdf', ownName: 'skyrsla.pdf', mime: 'application/pdf', width: null, height: null, pages: 18 };
    await render(detail({ file: { ...pdf, hasText: false } }));
    expect($('#asset-name')).not.toBeNull();
    expect($('#asset-alt')).toBeNull();
    expect($('[data-testid="asset-pages"]')?.textContent).toBe('18');
    expect($('[data-testid="asset-scanned"]')?.textContent).toBe(t.library.scanned);
    for (const [i, hasText] of [true, null].entries()) {
      await render(detail({ key: i, file: { ...pdf, hasText } } as Partial<DetailProps>));
      expect($('[data-testid="asset-scanned"]')).toBeNull();
    }
  });

  it('never names a field whose stored value differs from what is shown only by whitespace', async () => {
    actions.saveAssetDetailsAction.mockResolvedValue(savedAs({ caption: 'Nýbakað' }));
    await render(detail({ file: { ...FILE, credit: ' Þóra ' } }));
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað');
    await act(async () => button(t.library.detail.save).click());
    expect(actions.saveAssetDetailsAction).toHaveBeenCalledWith(ASSET, { caption: 'Nýbakað' });
  });

  it('keeps the typed text when a save fails, and says why as an alert', async () => {
    actions.saveAssetDetailsAction.mockResolvedValue({ ok: false, code: 'error' });
    await render(detail());
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað');
    await act(async () => button(t.library.detail.save).click());
    expect($('[data-testid="asset-notice"]')?.textContent).toBe(t.editor.image.updateError);
    expect($('[data-testid="asset-notice"]')?.getAttribute('role')).toBe('alert');
    expect($<HTMLTextAreaElement>('#asset-caption')!.value).toBe('Nýbakað');
    expect(button(t.library.detail.save).disabled).toBe(false);

    actions.saveAssetDetailsAction.mockResolvedValue({ ok: false, code: 'auth' });
    await act(async () => button(t.library.detail.save).click());
    expect($('[data-testid="asset-notice"]')?.textContent).toContain(t.editor.signedOut);

    actions.saveAssetDetailsAction.mockRejectedValue(new Error('network'));
    await act(async () => button(t.library.detail.save).click());
    expect($('[data-testid="asset-notice"]')?.textContent).toBe(t.editor.image.updateError);
  });

  it('saves the focal point alone, and shows a refusal as an alert', async () => {
    actions.saveAssetDetailsAction.mockResolvedValue(savedAs({ focal: { x: 0.1, y: 0.9 } }));
    await render(detail());
    const picker = $<HTMLButtonElement>('#asset-focal')!;
    picker.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    await act(async () => picker.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 10, clientY: 90 })));
    expect(actions.saveAssetDetailsAction).toHaveBeenLastCalledWith(ASSET, { focal: { x: 0.1, y: 0.9 } });
    expect($('[data-testid="asset-focal-value"]')?.textContent).toContain('10 % frá vinstri, 90 % ofan frá');
    expect($('[data-testid="asset-line"]')?.textContent).toBe(t.editor.saved);

    // A caption being typed is kept through a save of the focal point.
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Hálfskrifað');
    actions.saveAssetDetailsAction.mockResolvedValue(savedAs({ focal: { x: 0.2, y: 0.2 } }, 3));
    await act(async () => picker.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 20, clientY: 20 })));
    expect(actions.saveAssetDetailsAction).toHaveBeenLastCalledWith(ASSET, { focal: { x: 0.2, y: 0.2 } });
    expect($<HTMLTextAreaElement>('#asset-caption')!.value).toBe('Hálfskrifað');

    actions.saveAssetDetailsAction.mockResolvedValue({ ok: false, code: 'error' });
    await act(async () => picker.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 10, clientY: 90 })));
    expect($('[data-testid="asset-notice"]')?.textContent).toBe(t.editor.image.updateError);
    expect($('[data-testid="asset-notice"]')?.getAttribute('role')).toBe('alert');
    expect($('[data-testid="asset-focal-value"]')?.textContent).toContain('20 % frá vinstri, 20 % ofan frá');
  });

  it('lists where the file is used, each entry a link with its type and state, and the publish note only for a file on the site', async () => {
    const draftOnly = [{ entryId: ENTRY, href: `/t/demo/news/${ENTRY}`, title: 'Frétt', typeLabel: 'Fréttir', live: false, state: { label: t.library.usage.draft, tone: 'neutral' as const } }];
    await render(detail({ usage: draftOnly }));
    const usage = $('[data-testid="asset-usage"]')!;
    expect(usage.querySelector('h3')?.textContent).toBe(`${t.library.usage.title} 1`);
    const entry = usage.querySelector('a')!;
    expect(entry.getAttribute('href')).toBe(`/t/demo/news/${ENTRY}`);
    expect(entry.textContent).toBe('Frétt');
    expect(usage.textContent).toContain('Fréttir');
    expect(usage.textContent).toContain(t.library.usage.draft);
    expect(container.textContent).not.toContain(t.library.detail.nextPublish);

    await render(detail({ usage: [{ ...draftOnly[0]!, title: null, live: true, state: { label: t.library.usage.live, tone: 'ok' as const } }] }));
    expect($('[data-testid="asset-usage"] a')?.textContent).toBe(t.entries.untitled);
    expect($('[data-testid="asset-usage"]')?.textContent).toContain(t.library.usage.live);
    expect(container.textContent).toContain(t.library.detail.nextPublish);

    // Published but not yet proven live: the panel shows the state it is given, and the note stays.
    await render(detail({ usage: [{ ...draftOnly[0]!, live: true, state: { label: t.publish.revalidated, tone: 'pending' as const } }] }));
    expect($('[data-testid="asset-usage"]')?.textContent).toContain(t.publish.revalidated);
    expect($('[data-testid="asset-usage"]')?.textContent).not.toContain(t.library.usage.live);
    expect(container.textContent).toContain(t.library.detail.nextPublish);
    expect(container.textContent).not.toContain(t.library.detail.liveSoon);
  });

  it("with the tenant's automatic releases on, says a change reaches the site within minutes, and not the next publish", async () => {
    const live = [{ entryId: ENTRY, href: `/t/demo/news/${ENTRY}`, title: 'Frétt', typeLabel: 'Fréttir', live: true, state: { label: t.library.usage.live, tone: 'ok' as const } }];
    await render(detail({ usage: live, autoReleases: true }));
    expect(container.textContent).toContain(t.library.detail.liveSoon);
    expect(container.textContent).not.toContain(t.library.detail.nextPublish);

    await render(detail({ usage: live, autoReleases: false }));
    expect(container.textContent).toContain(t.library.detail.nextPublish);
    expect(container.textContent).not.toContain(t.library.detail.liveSoon);

    // A file on no published entry: neither sentence, as before.
    await render(detail({ usage: [{ ...live[0]!, live: false }], autoReleases: true }));
    expect(container.textContent).not.toContain(t.library.detail.liveSoon);
    expect(container.textContent).not.toContain(t.library.detail.nextPublish);
  });

  it('says when the file is used nowhere', async () => {
    await render(detail());
    expect($('[data-testid="asset-usage"]')?.textContent).toContain(t.library.usage.none);
  });

  it('in the library, takes focus on its heading and closes with its link, Escape included, but not from a text field', async () => {
    await render(detail({ closeHref: '/t/demo/assets' }));
    const heading = $('#asset-panel-title')!;
    expect(document.activeElement).toBe(heading);
    // The panel is headed by the file's name (Phase C, M1).
    expect(heading.textContent).toBe($('[data-testid="asset-filename"]')!.textContent);
    const close = link(t.library.detail.close)!;
    expect(close.getAttribute('href')).toBe('/t/demo/assets');
    const clicks = vi.fn((e: Event) => e.preventDefault());
    close.addEventListener('click', clicks);
    await act(async () => $<HTMLInputElement>('#asset-alt')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(clicks).not.toHaveBeenCalled();
    await act(async () => heading.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it('on its own page, takes no focus and has no close link', async () => {
    await render(detail());
    expect(document.activeElement).toBe(document.body);
    expect(link(t.library.detail.close)).toBeUndefined();
  });

  it('asks for the preview of a file the page had no thumbnail for, and signs it again when it fails to load', async () => {
    actions.assetPreviewAction.mockResolvedValue({ ok: true, url: 'http://127.0.0.1:54321/y', thumbnail: true, defaultAlt: null, focalX: null, focalY: null });
    await render(detail({ url: null }));
    expect(actions.assetPreviewAction).toHaveBeenCalledWith(ASSET);
    expect($<HTMLImageElement>('[data-testid="asset-preview"]')!.src).toBe('http://127.0.0.1:54321/y');
    for (let i = 2; i <= 4; i++) {
      await act(async () => $('[data-testid="asset-preview"]')!.dispatchEvent(new Event('error')));
      expect(actions.assetPreviewAction).toHaveBeenCalledTimes(i);
    }
    expect($('[data-testid="asset-notice"]')).toBeNull();
    await act(async () => $('[data-testid="asset-preview"]')!.dispatchEvent(new Event('error')));
    expect($('[data-testid="asset-notice"]')?.textContent).toBe(t.editor.image.previewError);
  });
});

describe('AssetDetail, stage 6: the line (I) and the undo beside the field (U2)', () => {
  const TENANT = '00000000-0000-4000-8000-0000000000f1';
  const pub = (o: Record<string, unknown> = {}) => ({ version: 1, tracked: true, state: null, changed_at: null, read_at: null, confirmed_at: null, ...o });
  const saved = (o: Record<string, unknown>, version: number | null) => ({ ok: true, version, saved: o });
  const LIVE = [{ entryId: ENTRY, href: `/t/demo/news/${ENTRY}`, title: 'Frétt', typeLabel: 'Fréttir', live: true, state: { label: t.library.usage.live, tone: 'ok' as const } }];
  const line = () => $('[data-testid="asset-line"]')?.textContent;
  const undo = (field: string) => $<HTMLButtonElement>(`[data-testid="asset-undo-${field}"]`);
  const saveCaption = async (text: string) => {
    await type($<HTMLTextAreaElement>('#asset-caption')!, text);
    await act(async () => button(t.library.detail.save).click());
  };
  const later = async (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  // A panel opened anew (the library keys it by the file).
  const reopen = async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
  };

  afterEach(() => vi.useRealTimers());

  it('follows a change to the site: on its way, then „Komið á vefinn“ at its time only once read so; „Notkun“ beside it', async () => {
    vi.useFakeTimers();
    actions.saveAssetDetailsAction.mockResolvedValue(saved({ caption: 'Nýbakað' }, 2));
    await render(detail({ autoReleases: true, tenantId: TENANT, publication: pub(), usage: LIVE }));
    await saveCaption('Nýbakað');
    expect(line()).toBe(`${t.editor.saved}·${t.library.publication.onTheWay}`);
    expect($('[data-testid="asset-usage"]')?.textContent).toContain(t.library.usage.pending);
    // The file's row says the change waits; the entry's status says nothing of it yet.
    browser.rows = [pub({ version: 2, state: 'pending', changed_at: '2026-12-28T09:30:00Z' })];
    await later(3_000);
    expect(browser.calls.some((c) => c.name === 'asset_publication' && (c.args as { p_asset_id: string }).p_asset_id === ASSET)).toBe(true);
    expect(line()).toBe(`${t.editor.saved}·${t.library.publication.onTheWay}`);
    expect($('[data-testid="asset-usage"]')?.textContent).toContain(t.library.usage.pending);
    // Read by a delivered release, the entry's new content not yet proven: still on its way.
    browser.rows = [pub({ version: 2, state: 'pending', read_at: '2026-12-28T09:31:00Z' })];
    browser.status = [{ entry_id: ENTRY, action: 'publish', status: 'committed', requested_at: '2026-11-01T10:00:00Z', release_status: 'delivered', omitted: false, site_count: 1, sites_notified: 1, sites_live_ok: 1, sites_not_confirmed: 0, retries_exhausted: false, live_retrying: false, latest_action: 'publish', nothing_checked: false, sites_check_pending: 0, sites_check_unconfirmed: 0, content_proof: 'pending' }];
    await later(1_000);
    expect(line()).toBe(`${t.editor.saved}·${t.library.publication.onTheWay}`);
    expect($('[data-testid="asset-usage"]')?.textContent).toContain(t.library.usage.pending);
    // Proven.
    browser.rows = [pub({ version: 2, state: null, read_at: '2026-12-28T09:31:00Z', confirmed_at: '2026-12-28T09:32:00Z' })];
    browser.status = [{ ...(browser.status[0] as object), content_proof: null }];
    await later(1_000);
    expect(line()).toBe(`${t.library.publication.arrived} kl. 09:32`);
    expect($('[data-testid="asset-usage"]')?.textContent).toContain(t.library.usage.live);
    // Arrived: nothing more is read.
    const reads = browser.calls.length;
    await later(60_000);
    expect(browser.calls.length).toBe(reads);
  });

  it('says it has not been seen on the site for a problem, and is the save alone where the releases are off or nothing on the site uses the file', async () => {
    vi.useFakeTimers();
    actions.saveAssetDetailsAction.mockResolvedValue(saved({ caption: 'Nýbakað' }, 2));
    browser.rows = [pub({ version: 2, state: 'problem' })];
    await render(detail({ autoReleases: true, tenantId: TENANT, publication: pub() }));
    await saveCaption('Nýbakað');
    await later(3_000);
    expect(line()).toBe(t.library.publication.notSeen);

    browser.calls = [];
    await reopen();
    await render(detail({ autoReleases: false, tenantId: TENANT, publication: pub(), file: { ...FILE, id: '00000000-0000-4000-8000-0000000000a2' } }));
    await saveCaption('Annað');
    await later(5_000);
    expect(line()).toBe(t.editor.saved);
    expect(browser.calls).toEqual([]);
  });

  it('offers „Afturkalla“ beside each changed field, restoring that field alone with the others as last saved, guarded by the latest version', async () => {
    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Nýbakað' }, 2)).mockResolvedValueOnce(saved({ caption: 'Nýbakað', credit: 'Jón' }, 3));
    await render(detail({ undo: true, publication: pub({ tracked: false }) }));
    expect(undo('caption')).toBeNull();
    await saveCaption('Nýbakað');
    expect(undo('caption')?.getAttribute('aria-label')).toBe(`${t.library.undo.undo}: ${t.library.detail.caption}`);
    expect(undo('caption')?.textContent).toBe(t.library.undo.undo);
    expect(undo('credit')).toBeNull();
    // Typing in the field again hides its undo; putting the text back shows it.
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað og meira');
    expect(undo('caption')).toBeNull();
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað');
    expect(undo('caption')).not.toBeNull();
    // Another field's change: each keeps its own undo.
    await type($<HTMLInputElement>('#asset-credit')!, 'Jón');
    await act(async () => button(t.library.detail.save).click());
    expect(undo('caption')).not.toBeNull();
    expect(undo('credit')).not.toBeNull();
    actions.restoreAssetDetailsAction.mockResolvedValue({ ok: true, version: 4 });
    await act(async () => undo('caption')!.click());
    expect(actions.restoreAssetDetailsAction).toHaveBeenCalledWith(ASSET, 3, { focal: null, defaultAlt: 'Brauð', caption: null, credit: 'Jón' });
    expect($<HTMLTextAreaElement>('#asset-caption')!.value).toBe('');
    expect(undo('caption')).toBeNull();
    expect(line()).toBe(t.library.undo.undone);
    expect(document.activeElement).toBe($('#asset-caption'));
    // A rename after it is a save, and says so.
    actions.renameAssetAction.mockResolvedValue({ ok: true, name: 'Nýtt' });
    await type($<HTMLInputElement>('#asset-name')!, 'Nýtt');
    await act(async () => button(t.library.detail.save).click());
    expect(line()).toBe(t.editor.saved);
    // The credit's undo goes on, guarded by the undo's version.
    await act(async () => undo('credit')!.click());
    expect(actions.restoreAssetDetailsAction).toHaveBeenLastCalledWith(ASSET, 4, { focal: null, defaultAlt: 'Brauð', caption: null, credit: 'Þóra' });
  });

  it('withdraws every undo after a save that skipped a version or changed nothing, and offers none where the switch is off', async () => {
    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Nýbakað' }, 5));
    await render(detail({ undo: true, publication: pub({ version: 1, tracked: false }) }));
    await saveCaption('Nýbakað');
    expect(undo('caption')).toBeNull();

    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Nýbakað' }, 2)).mockResolvedValueOnce(saved({ caption: 'Nýbakað', credit: 'Jón' }, null));
    await reopen();
    await render(detail({ undo: true, publication: pub({ version: 1, tracked: false }), file: { ...FILE, id: '00000000-0000-4000-8000-0000000000a3' } }));
    await saveCaption('Nýbakað');
    expect(undo('caption')).not.toBeNull();
    await type($<HTMLInputElement>('#asset-credit')!, 'Jón');
    await act(async () => button(t.library.detail.save).click());
    expect(undo('caption')).toBeNull();
    expect(undo('credit')).toBeNull();

    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Nýbakað' }, 2));
    await reopen();
    await render(detail({ undo: false, publication: pub({ version: 1, tracked: false }), file: { ...FILE, id: '00000000-0000-4000-8000-0000000000a4' } }));
    await saveCaption('Nýbakað');
    expect(undo('caption')).toBeNull();
    // An unknown opening version (its read failed): no undo for the first save.
    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Nýbakað' }, 2));
    await reopen();
    await render(detail({ undo: true, publication: undefined, file: { ...FILE, id: '00000000-0000-4000-8000-0000000000a5' } }));
    await saveCaption('Nýbakað');
    expect(undo('caption')).toBeNull();
  });

  it('on a conflict changes nothing, withdraws every undo, says so in Einar\'s words, and reads the file again', async () => {
    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Nýbakað', credit: 'Jón' }, 2));
    actions.restoreAssetDetailsAction.mockResolvedValue({ ok: false, code: 'version_conflict' });
    browser.rows = [pub({ version: 3, tracked: false })];
    browser.stored = { focal_x: null, focal_y: null, default_alt: 'Brauð', caption: 'Annars', credit: 'Jón' };
    await render(detail({ undo: true, tenantId: TENANT, publication: pub({ version: 1, tracked: false }) }));
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað');
    await type($<HTMLInputElement>('#asset-credit')!, 'Jón');
    await act(async () => button(t.library.detail.save).click());
    await act(async () => undo('caption')!.click());
    expect($('[data-testid="asset-notice"]')?.textContent).toBe(t.library.undo.conflict);
    expect($('[data-testid="asset-notice"]')?.getAttribute('role')).toBe('alert');
    expect(undo('caption')).toBeNull();
    expect(undo('credit')).toBeNull();
    // Read again, the version first: the other editor's caption shows.
    expect(browser.calls.map((c) => c.name)).toEqual(['asset_publication', 'asset_list']);
    expect($<HTMLTextAreaElement>('#asset-caption')!.value).toBe('Annars');
  });

  // A promise the test settles itself, to order what lands when.
  const deferred = <T,>() => {
    let resolve: (v: T) => void = () => {};
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };
  const stored = (caption: string, credit = 'Þóra') => ({ focal_x: null, focal_y: null, default_alt: 'Brauð', caption, credit });

  it('offers no undo while any save is in flight, and both once both have landed in order', async () => {
    const text = deferred<unknown>();
    const point = deferred<unknown>();
    actions.saveAssetDetailsAction.mockReturnValueOnce(text.promise).mockReturnValueOnce(point.promise);
    await render(detail({ undo: true, publication: pub({ version: 1, tracked: false }) }));
    await type($<HTMLTextAreaElement>('#asset-caption')!, 'Nýbakað');
    await act(async () => void button(t.library.detail.save).click());
    const picker = $<HTMLButtonElement>('#asset-focal')!;
    picker.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    await act(async () => void picker.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 30, clientY: 30 })));
    await act(async () => text.resolve(saved({ caption: 'Nýbakað' }, 2)));
    // The caption's save has landed, the focal point's has not: no undo yet.
    expect(undo('caption')).toBeNull();
    expect(undo('focal')).toBeNull();
    await act(async () => point.resolve(saved({ focal: { x: 0.3, y: 0.3 } }, 3)));
    expect(undo('caption')).not.toBeNull();
    expect(undo('focal')).not.toBeNull();
  });

  it('after a version gap reads the file again, and an undo then never sends what the panel held before', async () => {
    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Minn' }, 5)).mockResolvedValueOnce(saved({ caption: 'Minn aftur' }, 6));
    actions.restoreAssetDetailsAction.mockResolvedValue({ ok: true, version: 7 });
    // Someone else changed the credit meanwhile; the read finds it at version 5.
    browser.rows = [pub({ version: 5, tracked: false })];
    browser.stored = stored('Minn', 'Annar ljósmyndari');
    await render(detail({ undo: true, tenantId: TENANT, publication: pub({ version: 1, tracked: false }) }));
    await saveCaption('Minn');
    expect(browser.calls.map((c) => c.name)).toEqual(['asset_publication', 'asset_list']);
    expect(undo('caption')).toBeNull();
    expect($<HTMLInputElement>('#asset-credit')!.value).toBe('Annar ljósmyndari');
    await saveCaption('Minn aftur');
    await act(async () => undo('caption')!.click());
    expect(actions.restoreAssetDetailsAction).toHaveBeenCalledWith(ASSET, 6, { focal: null, defaultAlt: 'Brauð', caption: 'Minn', credit: 'Annar ljósmyndari' });
  });

  it('never applies a read begun before a later save', async () => {
    const first = deferred<{ data: unknown; error: unknown }>();
    const second = deferred<{ data: unknown; error: unknown }>();
    const reads = [first, second];
    browser.single = () => reads.shift()!.promise;
    browser.rows = [pub({ version: 5, tracked: false })];
    actions.saveAssetDetailsAction.mockReset();
    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Fyrsti' }, 5)).mockResolvedValueOnce(saved({ focal: { x: 0.3, y: 0.3 } }, 9));
    await render(detail({ undo: true, tenantId: TENANT, publication: pub({ version: 1, tracked: false }) }));
    // The caption's save skips a version, so the file is read again (the first read, held)...
    await saveCaption('Fyrsti');
    expect(reads).toHaveLength(1);
    // ...and a focal point is saved meanwhile, skipping again: a second read.
    const picker = $<HTMLButtonElement>('#asset-focal')!;
    picker.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    await act(async () => void picker.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 30, clientY: 30 })));
    expect(actions.saveAssetDetailsAction).toHaveBeenCalledTimes(2);
    expect(reads).toHaveLength(0);
    // The newer read answers first, then the older one, late: it is not applied.
    await act(async () => second.resolve({ data: stored('Nýrri'), error: null }));
    expect($<HTMLTextAreaElement>('#asset-caption')!.value).toBe('Nýrri');
    await act(async () => first.resolve({ data: stored('Gamalt'), error: null }));
    expect($<HTMLTextAreaElement>('#asset-caption')!.value).toBe('Nýrri');
  });

  it('says a failed read again with the existing words, and keeps a conflict\'s notice over it', async () => {
    browser.single = async () => ({ data: null, error: { code: 'XX' } });
    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Minn' }, 5));
    await render(detail({ undo: true, tenantId: TENANT, publication: pub({ version: 1, tracked: false }) }));
    await saveCaption('Minn');
    expect($('[data-testid="asset-notice"]')?.textContent).toBe(t.picker.loadError);

    await reopen();
    actions.saveAssetDetailsAction.mockResolvedValueOnce(saved({ caption: 'Minn' }, 2));
    actions.restoreAssetDetailsAction.mockResolvedValue({ ok: false, code: 'version_conflict' });
    await render(detail({ undo: true, tenantId: TENANT, publication: pub({ version: 1, tracked: false }) }));
    await saveCaption('Minn');
    await act(async () => undo('caption')!.click());
    expect($('[data-testid="asset-notice"]')?.textContent).toBe(t.library.undo.conflict);
  });

  it('shows the page\'s „Notkun“ pills as they are where the automatic releases are off', async () => {
    await render(detail({ autoReleases: false, tenantId: TENANT, publication: pub({ version: 2, state: 'pending' }), usage: LIVE }));
    expect($('[data-testid="asset-usage"]')?.textContent).toContain(t.library.usage.live);
    expect($('[data-testid="asset-usage"]')?.textContent).not.toContain(t.library.usage.pending);
  });

  it('says a change tried no more has not been seen, without „Kerfið reynir aftur“', async () => {
    vi.useFakeTimers();
    actions.saveAssetDetailsAction.mockResolvedValue(saved({ caption: 'Nýbakað' }, 2));
    browser.rows = [pub({ version: 2, state: 'unconfirmed' })];
    await render(detail({ autoReleases: true, tenantId: TENANT, publication: pub() }));
    await saveCaption('Nýbakað');
    await later(3_000);
    expect(line()).toBe(t.library.publication.badgeProblem);
    expect(line()).not.toContain('Kerfið reynir aftur');
  });
});
