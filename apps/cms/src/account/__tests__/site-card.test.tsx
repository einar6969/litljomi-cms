// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const actions = vi.hoisted(() => ({ inviteEditorAction: vi.fn(), cancelInvitationAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/editor-actions', () => actions);
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const { SiteCard } = await import('../SiteCard');
const { t } = await import('@/i18n/is');

const YOU = 'sigga@example.is';
const list = {
  editors: [
    { id: 'e1', email: 'dagny@example.is', name: 'Dagný Ósk' },
    { id: 'e2', email: 'nafnlaus@example.is', name: null },
    { id: 'e3', email: YOU, name: 'Sigga Jóns' },
  ],
  invitations: [
    { id: 'i1', email: 'sent@example.is', requestedAt: '2026-12-15T10:00:00Z', state: 'sent' as const },
    { id: 'i2', email: 'late@example.is', requestedAt: '2026-12-01T10:00:00Z', state: 'expired' as const },
    { id: 'i3', email: 'failed@example.is', requestedAt: '2026-12-15T10:00:00Z', state: 'failed' as const },
    { id: 'i4', email: 'going@example.is', requestedAt: '2026-12-15T10:00:00Z', state: 'sending' as const },
  ],
};

let root: Root | undefined;
let box: HTMLElement;
const button = (name: string, within: Element = box) => [...within.querySelectorAll('button')].find((b) => b.textContent === name)!;
const row = (email: string) => [...box.querySelectorAll('li')].find((li) => li.textContent!.includes(email))!;
const press = (b: HTMLElement) => act(async () => b.click());
/** Opens an invitation's menu with the keyboard, as Radix listens for it, and gives its items. */
const menuOf = async (email: string) => {
  const trigger = row(email).querySelector<HTMLElement>('[aria-haspopup="menu"]')!;
  await act(async () => {
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
};
const choose = async (email: string, item: string) => press((await menuOf(email)).find((m) => m.textContent === item)!);
/** What is said in the card: one message at a time, under its header or under its lists. */
const said = () => [...box.querySelectorAll('[role="status"]')].map((s) => s.textContent).join('');
type List = { editors: (typeof list)['editors']; invitations: (typeof list)['invitations'] };
const render = async (value: List | null = list, you = YOU) => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () => root!.render(<SiteCard tenant="acme" name="Acme" url="https://acme.example" you={you} list={value} />));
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

describe('the website\'s card', () => {
  it('shows each editor by name over address, or by address alone, the reader first, and how each invitation stands', async () => {
    await render();
    expect([...box.querySelectorAll('li')].map((li) => [...li.querySelectorAll('p')].map((p) => p.textContent))).toEqual([
      ['Sigga Jóns (þú)', YOU],
      ['Dagný Ósk', 'dagny@example.is'],
      ['nafnlaus@example.is'],
      ['sent@example.is', 'Boð sent 15. des.'],
      ['late@example.is', 'Boð útrunnið'],
      ['failed@example.is', t.editors.pendingFailed],
      ['going@example.is', t.editors.sending],
    ]);
    expect([...box.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([t.editors.title, t.editors.waiting]);
    // Nothing offers to remove an editor.
    expect(row('dagny@example.is').querySelector('button')).toBeNull();
    expect(box.textContent).not.toContain(t.editors.only);
  });

  it('has „Senda aftur“ in view only where an invitation needs it, else in its menu; each can be cancelled', async () => {
    await render();
    for (const [email, inView, items] of [
      ['sent@example.is', false, [t.editors.resend, t.editors.cancel]],
      ['going@example.is', false, [t.editors.resend, t.editors.cancel]],
      ['late@example.is', true, [t.editors.cancel]],
      ['failed@example.is', true, [t.editors.cancel]],
    ] as const) {
      const resend = button(t.editors.resend, row(email));
      expect(Boolean(resend), email).toBe(inView);
      if (resend) expect(document.getElementById(resend.getAttribute('aria-describedby')!)!.textContent).toContain(email);
      expect(row(email).querySelector('[aria-haspopup="menu"]')!.getAttribute('aria-label')).toContain(email);
      expect((await menuOf(email)).map((m) => m.textContent)).toEqual(items);
      await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    }
  });

  it('has no heading for invitations where none waits', async () => {
    await render({ ...list, invitations: [] });
    expect([...box.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([t.editors.title]);
    expect(box.querySelectorAll('.acct-lists > div')).toHaveLength(1);
  });

  it('tells an only editor so, whatever the case of the address; never beside an invitation, or of somebody else', async () => {
    const [dagny, , you] = list.editors;
    await render({ editors: [you!], invitations: [] }, 'Sigga@Example.is');
    expect(box.textContent).toContain(t.editors.only);
    expect(box.querySelector('li')).toBeNull();
    await act(async () => root!.render(<SiteCard tenant="acme" name="Acme" url={null} you={YOU} list={{ editors: [you!], invitations: [list.invitations[1]!] }} />));
    expect(box.textContent).not.toContain(t.editors.only);
    expect(row(YOU)).toBeTruthy();
    // An account marked as Litljómi's reads the page: it is not listed, so nothing is said of the one who is.
    await act(async () => root!.render(<SiteCard tenant="acme" name="Acme" url={null} you="hidden@example.is" list={{ editors: [dagny!], invitations: [] }} />));
    expect(box.textContent).not.toContain(t.editors.only);
    expect(row('dagny@example.is')).toBeTruthy();
    await act(async () => root!.render(<SiteCard tenant="acme" name="Acme" url={null} you="hidden@example.is" list={{ editors: [], invitations: [] }} />));
    expect(box.textContent).not.toContain(t.editors.only);
    expect(button(t.editors.invite)).toBeTruthy();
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
    expect(said()).toBe('Boð sent á ny@example.is.');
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
    expect(said()).toBe('');
  });

  it.each([
    [{ ok: true, result: 'cancelled' }, t.editors.cancelled],
    [{ ok: true, result: 'accepted' }, t.editors.alreadyAccepted],
    [{ ok: false, code: 'error' }, t.editors.cancelFailed],
  ])('cancelling, answered %j', async (answer, text) => {
    actions.cancelInvitationAction.mockResolvedValue(answer);
    await render();
    await choose('late@example.is', t.editors.cancel);
    expect(actions.cancelInvitationAction.mock.calls).toEqual([['acme', 'i2']]);
    expect(said()).toBe(text);
  });

  it.each([
    ['the header\'s button', false],
    ['the form\'s field, while it is open', true],
  ])('a cancelled invitation\'s row goes, and the focus to %s', async (_, open) => {
    actions.cancelInvitationAction.mockResolvedValue({ ok: true, result: 'cancelled' });
    await render();
    if (open) await press(button(t.editors.invite));
    await choose('late@example.is', t.editors.cancel);
    const again = (invitations: List['invitations']) => act(async () => root!.render(<SiteCard tenant="acme" name="Acme" url={null} you={YOU} list={{ ...list, invitations }} />));
    // A list that still has it: the focus waits in the row.
    await again([...list.invitations]);
    expect(row('late@example.is').contains(document.activeElement)).toBe(true);
    await again(list.invitations.filter((i) => i.id !== 'i2'));
    expect(row('late@example.is')).toBeUndefined();
    expect(document.activeElement).toBe(open ? box.querySelector('input[name="email"]') : button(t.editors.invite));
  });

  it('leaves the focus where the reader moved it before the cancelled row went', async () => {
    actions.cancelInvitationAction.mockResolvedValue({ ok: true, result: 'cancelled' });
    await render();
    await choose('late@example.is', t.editors.cancel);
    const elsewhere = row('sent@example.is').querySelector<HTMLElement>('[aria-haspopup="menu"]')!;
    elsewhere.focus();
    await act(async () => root!.render(<SiteCard tenant="acme" name="Acme" url={null} you={YOU} list={{ ...list, invitations: list.invitations.filter((i) => i.id !== 'i2') }} />));
    expect(document.activeElement).toBe(elsewhere);
  });

  it('sends an invitation again by its address, from its button or its menu, and keeps the focus in its row', async () => {
    actions.inviteEditorAction.mockResolvedValue({ ok: true, result: 'sent' });
    await render();
    await press(button(t.editors.resend, row('late@example.is')));
    expect(said()).toBe('Boð sent á late@example.is.');
    expect(document.activeElement).toBe(row('late@example.is').querySelector('[aria-haspopup="menu"]'));
    await choose('sent@example.is', t.editors.resend);
    expect(said()).toBe('Boð sent á sent@example.is.');
    expect(actions.inviteEditorAction.mock.calls).toEqual([['acme', 'late@example.is'], ['acme', 'sent@example.is']]);
  });
});
