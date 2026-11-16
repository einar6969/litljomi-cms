// @vitest-environment jsdom
// The editor's "Forskoða" (spec §7.5, plan M3-12).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { PreviewButton, type PreviewTab, type PreviewTokenAnswer } from '../publish/PreviewButton';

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

async function render(o: { answer?: PreviewTokenAnswer | Error; unsaved?: boolean; disabled?: boolean; blocked?: boolean } = {}) {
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
      <PreviewButton entryId={ENTRY} unsaved={() => o.unsaved ?? false} disabled={o.disabled} request={request} openTab={openTab} navigateHere={navigateHere} />,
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
});
