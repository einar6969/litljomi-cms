// @vitest-environment jsdom
// The editor's "Forskoða" (spec §7.5, plan M3-12).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { PreviewButton, PreviewPages, usePreview, type PreviewOptions, type PreviewTab, type PreviewTokenAnswer } from '../publish/PreviewButton';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const URL_OK = 'https://demo.example/api/cms/preview?token=a.b&path=%2Fevents%2Fx';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const button = () => container.querySelector('button')!;
const alertText = () => container.querySelector('[role="alert"]')?.textContent ?? null;

const LABELS = { title: 'Titill', startDate: 'Upphaf', program: 'Dagskrá' };

async function render(o: { answer?: PreviewTokenAnswer | Error; unsaved?: boolean; disabled?: boolean; blocked?: boolean; version?: number } = {}) {
  const request = vi.fn(async () => {
    if (o.answer instanceof Error) throw o.answer;
    return o.answer ?? { status: 200, body: { token: 'a.b', expiresAt: 1, url: URL_OK } };
  });
  const navigate = vi.fn();
  const close = vi.fn();
  const openTab = vi.fn((): PreviewTab | null => (o.blocked ? null : { navigate, close }));
  const navigateHere = vi.fn();
  await act(async () =>
    root.render(
      <PreviewButton entryId={ENTRY} unsaved={() => o.unsaved ?? false} disabled={o.disabled} request={request} openTab={openTab} navigateHere={navigateHere} fieldLabels={LABELS} version={o.version} />,
    ),
  );
  return { request, navigate, close, openTab, navigateHere };
}

describe('PreviewButton', () => {
  it('tells assistive tech it opens a new tab, in the existing "(opnast í nýjum flipa)" wording', async () => {
    await render();
    expect(t.preview.openLabel).toBe(`${t.preview.open} (opnast í nýjum flipa)`);
    expect(button().getAttribute('aria-label')).toBe(t.preview.openLabel);
    // While it works, the label follows the visible text but keeps the hint.
    let release!: (a: PreviewTokenAnswer) => void;
    const request = vi.fn(() => new Promise<PreviewTokenAnswer>((r) => (release = r)));
    await act(async () =>
      root.render(<PreviewButton entryId={ENTRY} unsaved={() => false} request={request} openTab={() => ({ navigate: vi.fn(), close: vi.fn() })} />),
    );
    await act(async () => button().click());
    expect(button().getAttribute('aria-label')).toBe(t.preview.openingLabel);
    expect(t.preview.openingLabel).toBe(`${t.preview.opening} (opnast í nýjum flipa)`);
    await act(async () => release({ status: 500, body: null }));
  });

  it('opens the tab in the click, asks for a token, and sends only the new tab to the preview URL', async () => {
    const { request, navigate, close, openTab, navigateHere } = await render();
    expect(button().textContent).toBe(t.preview.open);
    await act(async () => button().click());
    expect(openTab).toHaveBeenCalledTimes(1);
    expect(openTab.mock.invocationCallOrder[0]).toBeLessThan(request.mock.invocationCallOrder[0]!);
    expect(request).toHaveBeenCalledWith(ENTRY);
    expect(navigate).toHaveBeenCalledWith(URL_OK);
    expect(close).not.toHaveBeenCalled();
    expect(navigateHere).not.toHaveBeenCalled();
    // The editor tab is free again: nothing is left busy.
    expect(button().textContent).toBe(t.preview.open);
    expect(button().disabled).toBe(false);
  });

  it('falls back to this tab when the browser blocks the new one', async () => {
    const { navigateHere, request } = await render({ blocked: true });
    await act(async () => button().click());
    expect(request).toHaveBeenCalledWith(ENTRY);
    expect(navigateHere).toHaveBeenCalledWith(URL_OK);
  });

  it('waits for unsaved edits: no token is asked for', async () => {
    const { request, navigate, openTab } = await render({ unsaved: true });
    await act(async () => button().click());
    expect(openTab).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(alertText()).toBe(t.preview.unsaved);
  });

  it('is disabled while the form cannot preview', async () => {
    await render({ disabled: true });
    expect(button().disabled).toBe(true);
  });

  it.each([
    [{ status: 401, body: { error: 'auth' } }, t.editor.signedOut],
    [{ status: 409, body: { error: 'preview_unavailable' } }, t.preview.unavailable],
    [{ status: 409, body: { error: 'site_required' } }, t.preview.unavailable],
    [{ status: 404, body: { error: 'not_found' } }, t.preview.failed],
    [{ status: 500, body: null }, t.preview.failed],
    [{ status: 200, body: { url: 'javascript:alert(1)' } }, t.preview.failed],
    [new Error('network'), t.preview.failed],
  ])('shows a plain failure in the editor tab and closes the new one: %o', async (answer, text) => {
    const { navigate, close, navigateHere } = await render({ answer });
    await act(async () => button().click());
    expect(navigate).not.toHaveBeenCalled();
    expect(navigateHere).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    expect(alertText()).toBe(text);
    expect(button().disabled).toBe(false);
  });

  describe('a draft that cannot be previewed (422 draft_invalid)', () => {
    const invalid = (fields: string[]): PreviewTokenAnswer => ({ status: 422, body: { error: 'draft_invalid', fields } });

    it('opens no preview: the blank tab is closed, nothing is navigated, and the editor tab names the fields by label', async () => {
      const { navigate, close, navigateHere } = await render({ answer: invalid(['title', 'startDate']) });
      await act(async () => button().click());
      expect(navigate).not.toHaveBeenCalled();
      expect(navigateHere).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(1);
      expect(alertText()).toBe('Ekki hægt að forskoða fyrr en þetta er lagað: Titill, Upphaf');
      expect(button().disabled).toBe(false);
    });

    it('names the fields as the publish refusal does: a key without a label as itself, generic when none is known', async () => {
      await render({ answer: invalid(['location']) });
      await act(async () => button().click());
      expect(alertText()).toBe('Ekki hægt að forskoða fyrr en þetta er lagað: location');
      await render({ answer: invalid([]) });
      await act(async () => button().click());
      expect(alertText()).toBe(`Ekki hægt að forskoða fyrr en þetta er lagað: ${t.publish.invalidGeneric}`);
    });

    it('with the browser blocking the new tab, still navigates nowhere', async () => {
      const { navigateHere, request } = await render({ blocked: true, answer: invalid(['title']) });
      await act(async () => button().click());
      expect(request).toHaveBeenCalledTimes(1);
      expect(navigateHere).not.toHaveBeenCalled();
      expect(alertText()).toContain('Titill');
    });

    it('is cleared when the draft changes', async () => {
      const mount = (version: number) =>
        act(async () =>
          root.render(
            <PreviewButton entryId={ENTRY} unsaved={() => false} fieldLabels={LABELS} version={version} request={async () => invalid(['title'])} openTab={() => ({ navigate: vi.fn(), close: vi.fn() })} />,
          ),
        );
      await mount(4);
      await act(async () => button().click());
      expect(alertText()).not.toBeNull();
      await mount(5);
      expect(alertText()).toBeNull();
    });

    it('is cleared when a later preview succeeds', async () => {
      const answers: PreviewTokenAnswer[] = [invalid(['title']), { status: 200, body: { token: 'a.b', expiresAt: 1, url: URL_OK } }];
      const navigate = vi.fn();
      await act(async () =>
        root.render(<PreviewButton entryId={ENTRY} unsaved={() => false} fieldLabels={LABELS} request={async () => answers.shift()!} openTab={() => ({ navigate, close: vi.fn() })} />),
      );
      await act(async () => button().click());
      expect(alertText()).not.toBeNull();
      await act(async () => button().click());
      expect(alertText()).toBeNull();
      expect(navigate).toHaveBeenCalledWith(URL_OK);
    });

    it('leaves the unsaved guard first: with unsaved edits no tab opens and no token is asked for', async () => {
      const { request, openTab } = await render({ unsaved: true, answer: invalid(['title']) });
      await act(async () => button().click());
      expect(openTab).not.toHaveBeenCalled();
      expect(request).not.toHaveBeenCalled();
      expect(alertText()).toBe(t.preview.unsaved);
    });
  });
});

// Decision 117.8: the entry's other pages, beside the button that opens the first.
describe('PreviewPages', () => {
  const Beside = ({ disabled = false, ...options }: PreviewOptions & { disabled?: boolean }) => <PreviewPages preview={usePreview(options)} disabled={disabled} />;
  const mount = async (options: Partial<PreviewOptions> & { disabled?: boolean }) => {
    const request = vi.fn(async (): Promise<PreviewTokenAnswer> => ({ status: 200, body: { token: 'a.b', expiresAt: 1, url: URL_OK } }));
    const navigate = vi.fn();
    const openTab = vi.fn((): PreviewTab => ({ navigate, close: vi.fn() }));
    await act(async () => root.render(<Beside entryId={ENTRY} unsaved={() => false} request={request} openTab={openTab} {...options} />));
    return { request, navigate, openTab };
  };
  const items = async () => {
    await act(async () => void button().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };

  it('is not there when there is no other page', async () => {
    await mount({});
    expect(container.innerHTML).toBe('');
    await mount({ pages: [] });
    expect(container.innerHTML).toBe('');
  });

  it('names each page, the home page by its name, and previews the one chosen, its tab opened in the click', async () => {
    const { request, navigate, openTab } = await mount({ pages: ['/', '/um-okkur'] });
    expect(button().textContent).toBe(t.preview.otherPages);
    const [home, about] = await items();
    expect([home!.textContent, about!.textContent]).toEqual([t.home.frontPage, '/um-okkur']);
    await act(async () => about!.click());
    expect(openTab.mock.invocationCallOrder[0]).toBeLessThan(request.mock.invocationCallOrder[0]!);
    expect(request).toHaveBeenCalledWith(ENTRY, '/um-okkur');
    expect(navigate).toHaveBeenCalledWith(URL_OK);
  });

  it('is disabled with the button beside it', async () => {
    await mount({ pages: ['/'], disabled: true });
    expect(button().disabled).toBe(true);
  });
});
