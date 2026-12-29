// @vitest-environment jsdom
// H2: „Eyða" on an entry's page, published or not, after a question; then the entry's list.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('@/app/(editor)/t/[tenant]/trash-actions', () => ({ trashEntryAction: vi.fn() }));

const rpc = vi.hoisted(() => vi.fn(async () => ({ data: [{ entry_id: 'a' }, { entry_id: 'b' }], error: null })));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ rpc }) }));

const { TrashEntry } = await import('../form/TrashEntry');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const LIST = '/t/acme/news';
const d = t.trash;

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

const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name);
const alert = () => container.querySelector('[role="alert"]')?.textContent;

type TrashProps = Parameters<typeof TrashEntry>[0];
async function render(props: Partial<TrashProps> = {}) {
  const trash = vi.fn<NonNullable<TrashProps['trash']>>(async () => ({ ok: true, listPath: LIST }));
  const onTrashed = vi.fn();
  const beforeLeave = vi.fn();
  const cancel = vi.fn();
  await act(async () => root.render(<TrashEntry entryId={ENTRY} trash={trash} onTrashed={onTrashed} beforeLeave={beforeLeave} cancel={cancel} {...props} />));
  return { trash, onTrashed, beforeLeave, cancel };
}

describe('TrashEntry (H2), the question in its dialog', () => {
  it('asks, then moves the entry to the trash and goes to the list', async () => {
    const { trash, onTrashed, beforeLeave } = await render();
    expect(container.textContent).toContain(d.entry.confirm);
    expect(container.textContent).not.toContain(d.entry.confirmPublished);
    expect(trash).not.toHaveBeenCalled();
    await act(async () => button(d.confirmButton)!.click());
    expect(trash).toHaveBeenCalledExactlyOnceWith(ENTRY);
    expect(beforeLeave).toHaveBeenCalledOnce();
    expect(onTrashed).toHaveBeenCalledExactlyOnceWith(LIST);
  });

  it('for an entry on the site, the question says it is taken off the site', async () => {
    await render({ onSite: true });
    expect(container.textContent).toContain(d.entry.confirmPublished);
  });

  it('says how many entries refer to it, read as the question opens; and asks nothing where the page did not', async () => {
    await render();
    expect(rpc).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ askUses: true });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('entry_uses', { p_entry_id: ENTRY });
    expect(container.textContent).toContain('2 færslur vísa í þessa.');
  });

  it('"Hætta við" deletes nothing, and is the control that takes the focus', async () => {
    const { trash, cancel } = await render();
    expect(button(d.cancel)!.hasAttribute('data-autofocus')).toBe(true);
    await act(async () => button(d.cancel)!.click());
    expect(cancel).toHaveBeenCalledOnce();
    expect(trash).not.toHaveBeenCalled();
  });

  it('says so when the request fails or the session is gone, and stays on the page', async () => {
    const trash = vi.fn<NonNullable<TrashProps['trash']>>(async () => ({ ok: false, code: 'error' }));
    const { onTrashed, beforeLeave } = await render({ trash });
    await act(async () => button(d.confirmButton)!.click());
    expect(alert()).toBe(d.entry.failed);
    trash.mockRejectedValueOnce(new Error('offline'));
    await act(async () => button(d.confirmButton)!.click());
    expect(alert()).toBe(d.entry.failed);
    trash.mockResolvedValueOnce({ ok: false, code: 'auth' });
    await act(async () => button(d.confirmButton)!.click());
    expect(alert()).toBe(t.editor.signedOut);
    expect(onTrashed).not.toHaveBeenCalled();
    expect(beforeLeave).not.toHaveBeenCalled();
  });

  it('cannot be used while the form is blocked', async () => {
    await render({ disabled: true });
    expect(button(d.confirmButton)!.disabled).toBe(true);
  });
});
