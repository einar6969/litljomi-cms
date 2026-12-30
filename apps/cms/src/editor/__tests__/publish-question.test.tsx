// @vitest-environment jsdom
// WR-17: a publish that asks first. The real usePublication with the question's dialog, as the bar,
// „Birting“, an introduction's frame and the start page all have them: what is asked, what each answer
// does, and above all that asking changes nothing and claims nothing: no request, no word of the site
// lost, no edits held back, and never an answer about an older draft publishing a newer one unasked.
// The dialog's focus and Escape are a browser's (e2e/placeholder.spec.ts): jsdom has no modal dialogs.
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskedPlace, PublishActionResult } from '@/app/(editor)/t/[tenant]/publish-actions';
import { t } from '@/i18n/is';
import type { PublishPreparation } from '../autosave';
import type { PublicationStatusRow } from '../publish/status';
import type { Publication, PublicationOptions } from '../publish/use-publication';

vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null) }));
vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));

const { AskFirst } = await import('../publish/AskFirst');
const { usePublication } = await import('../publish/use-publication');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const p = t.publish.placeholder;
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const REQUEST = '00000000-0000-4000-8000-0000000000d1';
const SENT = '00000000-0000-4000-8000-0000000000d9';
const TITLE: AskedPlace = { key: 'title', name: 'Titill', itemKeys: [], controlId: 'field-title', count: 1 };
const HEADING: AskedPlace = { key: 'programme', name: 'Dagskrá 2: Fyrirsögn', itemKeys: ['b'], controlId: 'field-programme-b-heading', count: 2 };

const live: PublicationStatusRow = {
  request_id: REQUEST,
  latest_request_id: REQUEST,
  latest_action: 'publish',
  tenant_id: '00000000-0000-4000-8000-0000000000f1',
  entry_id: ENTRY,
  action: 'publish',
  status: 'committed',
  error: null,
  requested_at: '2026-12-27T14:37:00Z',
  release_number: 3,
  release_status: 'delivered',
  omitted: false,
  missing_assets: null,
  site_count: 1,
  sites_notified: 1,
  sites_live_ok: 1,
  sites_not_confirmed: 0,
  retries_exhausted: false,
  live_retrying: false,
  nothing_checked: false,
  sites_check_pending: 0,
  sites_check_unconfirmed: 0,
} as PublicationStatusRow;

type Publish = NonNullable<PublicationOptions['publish']>;
type Setup = { publish: Publish; initialStatus?: PublicationStatusRow; loadStatus?: () => Promise<PublicationStatusRow>; prepare?: () => Promise<PublishPreparation>; version?: number; go?: (place: AskedPlace) => void; href?: string; onCopiedConfirmed?: () => void };

let current!: Publication;
function Harness(setup: Setup) {
  const ref = useRef(setup);
  ref.current = setup;
  const [fns] = useState(() => ({
    loadStatus: setup.loadStatus ?? (async () => live),
    loadPublishedVersion: async () => 4,
    loadDraftStatus: async () => ({ draftVersion: 5, status: 'changed' }),
    // The arguments as the hook gives them: an unconfirmed publish names no third one.
    publish: ((...args: Parameters<Publish>) => ref.current.publish(...args)) as Publish,
    prepare: setup.prepare && (() => ref.current.prepare!()),
  }));
  const publication = usePublication({ entryId: ENTRY, version: setup.version ?? 5, initiallyPublished: true, publishedVersion: 4, fieldLabels: {}, initialStatus: setup.initialStatus ?? live, onCopiedConfirmed: setup.onCopiedConfirmed, ...fns });
  current = publication;
  return (
    <>
      <button type="button" data-testid="publish" onClick={() => void publication.publishNow()}>
        {t.publish.publish}
      </button>
      <AskFirst publication={publication} go={setup.go} href={setup.href} />
    </>
  );
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const render = (setup: Setup) => act(async () => root.render(<Harness {...setup} />));
const press = () => act(async () => container.querySelector<HTMLButtonElement>('[data-testid="publish"]')!.click());
const dialog = () => document.querySelector<HTMLElement>('[data-testid="ask-first"]');
const button = (name: string) => [...(dialog()?.querySelectorAll<HTMLElement>('button, a') ?? [])].find((b) => b.textContent === name)!;
const ask = (version: number, ...places: AskedPlace[]): PublishActionResult => ({ ask: true, version, placeholder: { places, more: 0 }, copied: null });

describe('a publish that asks first (WR-17)', () => {
  it('asks in a dialog that names the fields, and has requested nothing', async () => {
    const publish = vi.fn<Publish>(async () => ask(5, TITLE, HEADING));
    await render({ publish });
    await press();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(ENTRY, 5);
    expect(dialog()?.textContent).toContain(p.title);
    expect(dialog()?.textContent).toContain(p.bodyMany);
    expect([...dialog()!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Titill', 'Dagskrá 2: Fyrirsögn']);
    // Nothing is on its way, nothing failed, and no notice says a request could not be sent.
    expect(current.publishing).toBe(false);
    expect(current.inFlight).toBe(false);
    expect(current.notice).toBeNull();
  });

  it('says one field in the singular, and offers to go to it', async () => {
    await render({ publish: async () => ask(5, TITLE) });
    await press();
    expect(dialog()?.textContent).toContain(p.bodyOne);
    expect(button(p.goOne)).toBeDefined();
  });

  it('says how many places it does not name', async () => {
    await render({ publish: async () => ({ ask: true, version: 5, placeholder: { places: [TITLE], more: 12 }, copied: null }) });
    await press();
    expect(dialog()?.textContent).toContain(p.more.replace('{n}', '12'));
    // More than the one named: the plural, and the way to the first.
    expect(dialog()?.textContent).toContain(p.bodyMany);
    expect(button(p.goMany)).toBeDefined();
  });

  it('confirm publishes, naming the version the editor was asked about', async () => {
    const publish = vi.fn<Publish>(async (_id, _version, confirmed) => (confirmed === 5 ? { requestId: SENT } : ask(5, TITLE)));
    await render({ publish });
    await press();
    await act(async () => button(p.confirm).click());
    expect(publish).toHaveBeenLastCalledWith(ENTRY, 5, 5);
    expect(dialog()).toBeNull();
    // Now it is a request like any other.
    expect(current.publishing).toBe(true);
  });

  it('the other choice goes to the first place, and publishes nothing', async () => {
    const publish = vi.fn<Publish>(async () => ask(5, HEADING, TITLE));
    const go = vi.fn();
    await render({ publish, go });
    await press();
    await act(async () => button(p.goMany).click());
    expect(go).toHaveBeenCalledWith(HEADING);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
    expect(current.publishing).toBe(false);
  });

  it('where there is no form, the other choice opens the entry at the first place', async () => {
    await render({ publish: async () => ask(5, HEADING), href: '/t/acme/news/abc' });
    await press();
    expect(button(p.open).getAttribute('href')).toBe('/t/acme/news/abc#field-programme');
  });

  it('asking loses no word of the site: what was known before the press is known after it', async () => {
    await render({ publish: async () => ask(5, TITLE) });
    // The page opened on a confirmed publication.
    expect(current.siteRow).toBe(live);
    await press();
    expect(dialog()).not.toBeNull();
    expect(current.siteRow).toBe(live);
    expect(current.published).toBe(true);
  });

  it('keeps a newer word of the site that a read brought while the question was out', async () => {
    // Published and on its way to the site, so the page still reads; the site confirms during the call.
    const onItsWay = { ...live, release_status: 'building', sites_notified: 0, sites_live_ok: 0 } as PublicationStatusRow;
    let read = onItsWay;
    let answer!: (result: PublishActionResult) => void;
    const publish = vi.fn<Publish>(() => new Promise((resolve) => (answer = resolve)));
    await render({ publish, initialStatus: onItsWay, loadStatus: async () => read });
    await press();
    read = live;
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(current.siteRow).toEqual(live);
    await act(async () => answer(ask(5, TITLE)));
    expect(dialog()).not.toBeNull();
    expect(current.siteRow).toEqual(live);
  });

  it('holds back no edits after asking: the autosave is released, and each press saves first', async () => {
    const release = vi.fn();
    const prepare = vi.fn(async (): Promise<PublishPreparation> => ({ ok: true, version: 6, entryId: ENTRY, release }));
    const publish = vi.fn<Publish>(async (_id, version, confirmed) => (confirmed === version ? { requestId: SENT } : ask(version, TITLE)));
    await render({ publish, prepare });
    await press();
    expect(publish).toHaveBeenCalledWith(ENTRY, 6);
    expect(release).toHaveBeenCalledTimes(1);
    await act(async () => button(p.confirm).click());
    // The confirm saves what waits too, and publishes the version that save answered.
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenLastCalledWith(ENTRY, 6, 6);
    // Held now for the request that was made, until it is decided.
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('a draft saved since the question is asked about afresh: the answer to the older one publishes nothing unasked', async () => {
    const versions = [6, 7];
    const prepare = async (): Promise<PublishPreparation> => ({ ok: true, version: versions.shift()!, entryId: ENTRY, release: () => undefined });
    // As the server does: only a confirmation of this very version skips the question.
    const publish = vi.fn<Publish>(async (_id, version, confirmed) => (confirmed === version ? { requestId: SENT } : ask(version, version === 7 ? HEADING : TITLE)));
    await render({ publish, prepare });
    await press();
    expect([...dialog()!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Titill']);
    await act(async () => button(p.confirm).click());
    // Version 7 was saved in between: the confirmation of 6 went with the request and was not taken.
    expect(publish).toHaveBeenLastCalledWith(ENTRY, 7, 6);
    expect(current.publishing).toBe(false);
    expect([...dialog()!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Dagskrá 2: Fyrirsögn']);
  });

  it('a save that fails before the confirm publishes nothing', async () => {
    const answers: PublishPreparation[] = [{ ok: true, version: 6, entryId: ENTRY, release: () => undefined }, { ok: false }];
    const publish = vi.fn<Publish>(async () => ask(6, TITLE));
    await render({ publish, prepare: async () => answers.shift()! });
    await press();
    await act(async () => button(p.confirm).click());
    expect(publish).toHaveBeenCalledTimes(1);
    expect(current.publishing).toBe(false);
  });

  it('a new press asks anew, and a question closed late does not close the next one', async () => {
    await render({ publish: async () => ask(5, TITLE) });
    await press();
    const first = current.question!.id;
    await press();
    expect(current.question!.id).not.toBe(first);
    await act(async () => current.dismissQuestion(first));
    expect(current.question).not.toBeNull();
    await act(async () => current.dismissQuestion(current.question!.id));
    expect(current.question).toBeNull();
  });

  // WR-10: what a copied entry still holds from its source, in the same dialog.
  describe('about a copied entry', () => {
    const START: AskedPlace = { key: 'startDate', name: 'Upphaf', itemKeys: [], controlId: 'field-startDate', count: 1 };
    const cp = t.publish.copied;

    it('names what nobody has looked over, and one press confirms it all and publishes', async () => {
      const settled = vi.fn();
      const publish = vi.fn<Publish>(async (_id, version, confirmed) => (confirmed === version ? { requestId: SENT, copiedConfirmed: true } : { ask: true, version, placeholder: null, copied: { places: [TITLE, START], more: 3 } }));
      await render({ publish, onCopiedConfirmed: settled });
      await press();
      const text = dialog()!.textContent!;
      for (const words of [cp.title, cp.bodyMany, p.more.replace('{n}', '3')]) expect(text).toContain(words);
      for (const words of [p.title, p.about, p.bodyMany]) expect(text).not.toContain(words);
      expect([...dialog()!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Titill', 'Upphaf']);
      expect(settled).not.toHaveBeenCalled();
      await act(async () => button(cp.confirm).click());
      expect(publish).toHaveBeenLastCalledWith(ENTRY, 5, 5);
      expect(settled).toHaveBeenCalledTimes(1);
      expect(current.publishing).toBe(true);
    });

    it('is asked together with „XX“, under one heading, and goes to the first of all', async () => {
      const go = vi.fn();
      await render({ publish: async () => ({ ask: true, version: 5, placeholder: { places: [HEADING], more: 0 }, copied: { places: [START], more: 0 } }), go });
      await press();
      const text = dialog()!.textContent!;
      for (const words of [t.publish.askBoth, p.bodyOne, cp.bodyOne, p.about]) expect(text).toContain(words);
      expect(button(cp.confirm)).toBeDefined();
      expect(button(p.confirm)).toBeUndefined();
      await act(async () => button(p.goMany).click());
      expect(go).toHaveBeenCalledWith(HEADING);
    });

    it('is not said to be settled when the request was refused, or when settling it failed', async () => {
      const settled = vi.fn();
      const answers: PublishActionResult[] = [{ ask: true, version: 5, placeholder: null, copied: { places: [START], more: 0 } }, { error: 'version_conflict' }, { ask: true, version: 5, placeholder: null, copied: { places: [START], more: 0 } }, { requestId: SENT }];
      await render({ publish: async () => answers.shift()!, onCopiedConfirmed: settled });
      await press();
      await act(async () => button(cp.confirm).click());
      await press();
      await act(async () => button(cp.confirm).click());
      expect(answers).toEqual([]);
      expect(settled).not.toHaveBeenCalled();
    });
  });

  it('a publish with nothing to ask about goes on as it always has', async () => {
    const publish = vi.fn<Publish>(async () => ({ requestId: SENT }));
    await render({ publish });
    await press();
    expect(dialog()).toBeNull();
    expect(current.question).toBeNull();
    expect(current.publishing).toBe(true);
  });
});
