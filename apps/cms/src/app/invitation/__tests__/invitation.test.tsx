import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
const editors = vi.hoisted(() => ({ pendingInvitationsOfVisitor: vi.fn(), acceptInvitationAsVisitor: vi.fn(), inviteAsEditor: vi.fn(), cancelInvitationAsEditor: vi.fn() }));
vi.mock('@/privileged/editors/editors-route', () => editors);
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => ({})) }));
vi.mock('@/lib/auth/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u', email: 'x@example.is', name: null })) }));
vi.mock('@/app/login/actions', () => ({ signOut: vi.fn() }));
vi.mock('@/editor/unsaved', () => ({ onSignOut: () => () => undefined, announceSignOut: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: vi.fn() }));
vi.mock('@/ui/KeepSessionFresh', () => ({ KeepSessionFresh: () => null }));

const { default: InvitationPage } = await import('../page');
const { acceptInvitationAction } = await import('../actions');
const { inviteEditorAction, cancelInvitationAction } = await import('@/app/(editor)/t/[tenant]/editor-actions');

const ID = '00000000-0000-4000-8000-000000000001';
const post = (id?: string) => {
  const form = new FormData();
  if (id !== undefined) form.set('id', id);
  return acceptInvitationAction(form);
};
const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
beforeEach(() => {
  vi.clearAllMocks();
});

describe('the invitation page', () => {
  it('names the account and each site, with a button of its own for each', async () => {
    editors.pendingInvitationsOfVisitor.mockResolvedValue([{ id: ID, tenantName: 'Acme $& <b>' }, { id: 'i2', tenantName: 'Bolti' }]);
    const html = renderToStaticMarkup(await InvitationPage());
    expect(html).toContain('<strong>x@example.is</strong>');
    expect(html).toContain('gerast ritstjóri vefsins Acme $&amp; &lt;b&gt;.');
    expect(html.match(new RegExp(`>${t.invitation.accept}</button>`, 'g'))).toHaveLength(2);
    expect(editors.acceptInvitationAsVisitor).not.toHaveBeenCalled();
  });

  it('says that nothing waits for this account', async () => {
    editors.pendingInvitationsOfVisitor.mockResolvedValue([]);
    const html = renderToStaticMarkup(await InvitationPage());
    expect(html).toContain(t.invitation.none);
    expect(html).not.toContain(t.invitation.accept);
  });
});

describe('„Samþykkja boð“', () => {
  it.each([
    [{ result: 'accepted', slug: 'acme' }, '/t/acme'],
    [{ result: 'already_member', slug: 'acme' }, '/t/acme'],
    [{ result: 'not_found' }, '/invitation'],
    [{ result: 'auth' }, '/login?next=/invitation'],
  ])('%j goes to %s', async (answer, to) => {
    editors.acceptInvitationAsVisitor.mockResolvedValue(answer);
    await expect(post(ID)).rejects.toThrow(`REDIRECT ${to}`);
  });

  it('a failure comes back to the page; a malformed id is never passed on', async () => {
    editors.acceptInvitationAsVisitor.mockRejectedValue(new Error('invitation_accept: 23505'));
    await expect(post(ID)).rejects.toThrow('REDIRECT /invitation');
    expect(errors).toHaveBeenCalled();
    editors.acceptInvitationAsVisitor.mockClear();
    for (const id of [undefined, '', 'x']) await expect(post(id)).rejects.toThrow('REDIRECT /invitation');
    expect(editors.acceptInvitationAsVisitor).not.toHaveBeenCalled();
  });
});

describe("the editor's actions check their arguments", () => {
  it('passes the address on trimmed and lowercase', async () => {
    editors.inviteAsEditor.mockResolvedValue({ ok: true, result: 'sent' });
    await inviteEditorAction('acme', ' X.Y+z@Example.IS ');
    expect(editors.inviteAsEditor).toHaveBeenCalledExactlyOnceWith('acme', 'x.y+z@example.is');
  });

  it.each(['', 'x', 'x@y', 'x y@example.is', 'a@example.is, b@example.is', 'x@example.is\r\nBcc: y@example.is', 'þ@example.is', `${'x'.repeat(250)}@example.is`])('refuses %j', async (email) => {
    expect(await inviteEditorAction('acme', email)).toEqual({ ok: false, code: 'invalid' });
    expect(editors.inviteAsEditor).not.toHaveBeenCalled();
  });

  it('never passes a malformed invitation id on, nor an error to the browser', async () => {
    expect(await cancelInvitationAction('acme', 'x')).toEqual({ ok: false, code: 'error' });
    expect(editors.cancelInvitationAsEditor).not.toHaveBeenCalled();
    editors.cancelInvitationAsEditor.mockRejectedValue(new Error('invitation_cancel: XX000'));
    expect(await cancelInvitationAction('acme', ID)).toEqual({ ok: false, code: 'error' });
  });
});
