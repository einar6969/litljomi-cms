// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const actions = vi.hoisted(() => ({ inviteEditorAction: vi.fn(), cancelInvitationAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/editor-actions', () => actions);
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const { EditorsRow } = await import('../EditorsRow');
const { t } = await import('@/i18n/is');

const list = {
  editors: [
    { id: 'e1', email: 'dagny@example.is', name: 'Dagný Ósk' },
    { id: 'e2', email: 'nafnlaus@example.is', name: null },
  ],
  invitations: [
    { id: 'i1', email: 'sent@example.is', requestedAt: '2026-12-15T10:00:00Z', state: 'sent' as const },
    { id: 'i2', email: 'late@example.is', requestedAt: '2026-12-01T10:00:00Z', state: 'expired' as const },
    { id: 'i3', email: 'failed@example.is', requestedAt: '2026-12-15T10:00:00Z', state: 'failed' as const },
  ],
};

let root: Root | undefined;
let box: HTMLElement;
const button = (name: string, within: Element = box) => [...within.querySelectorAll('button')].find((b) => b.textContent === name)!;
const row = (email: string) => [...box.querySelectorAll('li')].find((li) => li.textContent!.includes(email))!;
const press = (b: HTMLElement) => act(async () => b.click());
const render = async (value: typeof list | null = list) => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () => root!.render(<EditorsRow tenant="acme" list={value} />));
};
async function submit(email: string) {
  await press(button(t.editors.invite));
  const input = box.querySelector<HTMLInputElement>('input[name="email"]')!;
  input.value = email;
  await act(async () => box.querySelector('form')!.requestSubmit());
  return input;
}

beforeEach(() => vi.resetAllMocks());
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
});

describe('the „Ritstjórar“ row', () => {
  it('shows each editor by name over address, or by address alone, and how each invitation stands', async () => {
    await render();
    expect([...box.querySelectorAll('li')].map((li) => [...li.querySelectorAll('span')].map((s) => s.textContent))).toEqual([
      ['Dagný Ósk', 'dagny@example.is'],
      ['nafnlaus@example.is'],
      ['sent@example.is', 'Boð sent 15. des.'],
      ['late@example.is', t.editors.pendingExpired],
      ['failed@example.is', t.editors.pendingFailed],
    ]);
    // Nothing offers to remove an editor.
    expect(row('dagny@example.is').querySelector('button')).toBeNull();
    for (const b of row('sent@example.is').querySelectorAll('button')) expect(document.getElementById(b.getAttribute('aria-describedby')!)!.textContent).toContain('sent@example.is');
  });

  it('says when the list could not be read, and then offers nothing', async () => {
    await render(null);
    expect(box.textContent).toContain(t.editors.loadFailed);
    expect(box.querySelector('button')).toBeNull();
  });

  it('invites by address alone, then closes the form, says so, and renders the page again', async () => {
    actions.inviteEditorAction.mockResolvedValue({ ok: true, result: 'sent' });
    await render();
    await submit(' Ny@Example.is ');
    expect(actions.inviteEditorAction.mock.calls).toEqual([['acme', 'ny@example.is']]);
    expect(box.querySelector('form')).toBeNull();
    expect(box.querySelector('[role="status"]')!.textContent).toBe('Boð sent á ny@example.is.');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button(t.editors.invite));
  });

  it.each([
    [{ ok: false, code: 'invalid' }, t.editors.invalidEmail],
    [{ ok: false, code: 'error' }, t.editors.sendFailed],
    [{ ok: true, result: 'already_editor' }, 'ny@example.is er nú þegar ritstjóri.'],
    [{ ok: true, result: 'revoked' }, t.editors.revoked],
    [{ ok: true, result: 'rate_limited' }, t.editors.rateLimited],
    [{ ok: true, result: 'send_failed' }, t.editors.sendFailed],
  ])('%j is said under the field, which keeps the address and takes the focus', async (answer, text) => {
    actions.inviteEditorAction.mockResolvedValue(answer);
    await render();
    const input = await submit('ny@example.is');
    expect(box.querySelector('[role="alert"]')!.textContent).toBe(text);
    expect(input.value).toBe('ny@example.is');
    expect(document.activeElement).toBe(input);
  });

  it('a server that does not answer is a failure, never a success', async () => {
    actions.inviteEditorAction.mockRejectedValue(new Error('network'));
    await render();
    await submit('ny@example.is');
    expect(box.querySelector('[role="alert"]')!.textContent).toBe(t.editors.sendFailed);
    expect(box.querySelector('[role="status"]')!.textContent).toBe('');
  });

  it.each([
    [{ ok: true, result: 'cancelled' }, t.editors.cancelled],
    [{ ok: true, result: 'accepted' }, t.editors.alreadyAccepted],
    [{ ok: false, code: 'error' }, t.editors.cancelFailed],
  ])('cancelling, answered %j', async (answer, text) => {
    actions.cancelInvitationAction.mockResolvedValue(answer);
    await render();
    await press(button(t.editors.cancel, row('late@example.is')));
    expect(actions.cancelInvitationAction.mock.calls).toEqual([['acme', 'i2']]);
    expect(box.querySelector('[role="status"]')!.textContent).toBe(text);
  });

  it('cancelling while the form is open moves the focus into it', async () => {
    actions.cancelInvitationAction.mockResolvedValue({ ok: true, result: 'cancelled' });
    await render();
    await press(button(t.editors.invite));
    await press(button(t.editors.cancel, row('late@example.is')));
    expect(document.activeElement).toBe(box.querySelector('input[name="email"]'));
  });

  it('sends an invitation again by its address', async () => {
    actions.inviteEditorAction.mockResolvedValue({ ok: true, result: 'sent' });
    await render();
    await press(button(t.editors.resend, row('late@example.is')));
    expect(actions.inviteEditorAction.mock.calls).toEqual([['acme', 'late@example.is']]);
    expect(box.querySelector('[role="status"]')!.textContent).toBe('Boð sent á late@example.is.');
  });
});
