// @vitest-environment jsdom
// „Svona birtist færslan“ (editor/form/ShareCardDialog.tsx; ST-01): what it says of the card the server read, and of
// what it could not read.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ShareCard } from '@/editor/share-card';
import { t } from '@/i18n/is';

const { ShareCardDialog } = await import('../form/ShareCardDialog');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const s = t.shareCard;
const picture = { state: 'ok' as const, width: 1600, height: 900, src: 'data:image/jpeg;base64,AA==' };
const CARD: ShareCard = {
  siteName: 'Félagið',
  title: 'Vorfundur',
  description: 'Fundur um vorið.',
  picture,
  search: { title: 'Vorfundur | Félagið', description: 'Lýsing í leit.', address: 'https://felag.example/vidburdir/vorfundur' },
};

let root: Root;
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

async function open({ status = 200, body = { card: CARD } as unknown, save = async () => true, ownPage = true, request = vi.fn(async () => ({ status, body })) } = {}) {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<ShareCardDialog entryId="e1" save={save} ownPage={ownPage} fieldLabels={{ startDate: 'Dagsetning' }} onClosed={() => {}} request={request} />));
  await act(async () => {});
  return { request, dialog: document.querySelector('dialog')! };
}
const said = () => document.querySelector('dialog')!.textContent!;

describe('ShareCardDialog', () => {
  it('saves what is on the screen before the page is read', async () => {
    const order: string[] = [];
    await open({ save: async () => (order.push('saved'), true), request: vi.fn(async () => (order.push('asked'), { status: 200, body: { card: CARD } })) });
    expect(order).toEqual(['saved', 'asked']);
  });

  it('reads nothing when it could not be saved, and says so', async () => {
    const { request } = await open({ save: async () => false });
    expect(request).not.toHaveBeenCalled();
    expect(said()).toContain(t.preview.unsaved);
  });

  it('shows the shared link with its picture, and the search result', async () => {
    const { dialog } = await open();
    for (const text of [s.sharedHeading, s.searchHeading, 'Félagið', 'Vorfundur', 'Fundur um vorið.', 'Vorfundur | Félagið', 'Lýsing í leit.', CARD.search.address, s.inexact]) expect(said()).toContain(text);
    expect(dialog.querySelector('img')!.getAttribute('src')).toBe(picture.src);
    expect(said()).not.toContain(s.noPicture);
    expect(said()).not.toContain(s.noDescription);
    expect(said()).not.toContain('1200');
  });

  it('says whose page it is where the entry has none of its own, and only there', async () => {
    await open({ ownPage: false });
    expect(said()).toContain(s.sharedPage);
    expect(said()).toContain('Vorfundur');
    await act(async () => root.unmount());
    document.body.innerHTML = '';
    await open();
    expect(said()).not.toContain(s.sharedPage);
  });

  it('says plainly that there is no picture', async () => {
    const { dialog } = await open({ body: { card: { ...CARD, picture: { state: 'none' } } } });
    expect(said()).toContain(s.noPicture);
    expect(dialog.querySelector('img')).toBeNull();
  });

  it('says that the picture could not be read, not that there is none', async () => {
    await open({ body: { card: { ...CARD, picture: { state: 'unread' } } } });
    expect(said()).toContain(s.pictureUnread);
    expect(said()).not.toContain(s.noPicture);
  });

  it.each([
    [1199, 630, true],
    [1200, 629, true],
    [1200, 630, false],
  ])('at %i × %i says it is too small for a large card: %s', async (width, height, small) => {
    await open({ body: { card: { ...CARD, picture: { ...picture, width, height } } } });
    expect(said().includes(s.smallPicture.replace('{w}', String(width)).replace('{h}', String(height)))).toBe(small);
  });

  it('says that there is no description, once, and where only the search result lacks it', async () => {
    await open({ body: { card: { ...CARD, description: null, search: { ...CARD.search, description: null } } } });
    expect(said().split(s.noDescription)).toHaveLength(2);
    await act(async () => root.unmount());
    document.body.innerHTML = '';
    await open({ body: { card: { ...CARD, search: { ...CARD.search, description: null } } } });
    expect(said().split(s.noSearchDescription)).toHaveLength(2);
    expect(said()).not.toContain(s.noDescription);
  });

  it('says a page with no title has none', async () => {
    await open({ body: { card: { ...CARD, title: null, search: { ...CARD.search, title: null } } } });
    expect(said().split(s.untitled)).toHaveLength(3);
  });

  it.each<[number, unknown, string]>([
    [502, { error: 'page_unread' }, s.failed],
    [500, null, s.failed],
    [200, { card: null }, s.failed],
    [401, { error: 'auth' }, t.editor.signedOut],
    [409, { error: 'preview_unavailable' }, t.preview.unavailable],
    [422, { error: 'draft_invalid', fields: ['startDate'] }, t.preview.invalid.replace('{reitir}', 'Dagsetning')],
  ])('says on %i why nothing is shown, and offers to try again', async (status, body, message) => {
    const { dialog } = await open({ status, body });
    expect(dialog.querySelector('[role="alert"]')!.textContent).toContain(message);
    expect([...dialog.querySelectorAll('button')].some((b) => b.textContent === t.people.retry)).toBe(true);
    expect(said()).not.toContain(s.sharedHeading);
  });

  it('reads again when asked to', async () => {
    const request = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ status: 200, body: { card: CARD } });
    const { dialog } = await open({ request });
    expect(said()).toContain(s.failed);
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === t.people.retry)!.click());
    expect(said()).toContain('Vorfundur');
  });
});
