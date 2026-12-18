// @vitest-environment jsdom
// The entry's revision history and restore (plan M2-16; spec §5.5): published revisions newest
// first with when and who, the one on the site marked; restore asks first, waits for unsaved
// edits, sends the version the editor saw, and reopens the page after a restore.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { RestoreRevisionResult } from '@/app/(editor)/t/[tenant]/actions';
import type { Publisher, RevisionSummary } from '../revisions';

vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ restoreRevisionAction: vi.fn() }));

const { RevisionHistory } = await import('../form/RevisionHistory');
type PublisherNames = import('../form/RevisionHistory').PublisherNames;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = t.editor.history;
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const NEWER: RevisionSummary = { id: '00000000-0000-4000-8000-0000000000d2', committedAt: '2026-11-02T14:30:00Z', by: 'jona', mine: false, current: true };
const OLDER: RevisionSummary = { id: '00000000-0000-4000-8000-0000000000d1', committedAt: '2026-11-01T09:05:00Z', by: 'me', mine: true, current: false };

const BOTH = [NEWER, OLDER];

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

// The restore buttons' names say which publication as well; their title is the same for all.
const buttons = (name: string) => [...container.querySelectorAll('button')].filter((b) => (b.title || (b.getAttribute('aria-label') ?? b.textContent)) === name);
const items = () => [...container.querySelectorAll('[data-testid="revision"]')];
const by = (item: Element) => item.querySelector('[data-testid="revision-by"]')!.textContent;
const text = () => container.textContent ?? '';

type Options = { revisions?: RevisionSummary[]; unsaved?: boolean; disabled?: boolean; names?: PublisherNames; readPublishers?: () => Promise<Publisher[] | null> };

async function render(restore: (entryId: string, revisionId: string, version: number) => Promise<RestoreRevisionResult>, o: Options = {}) {
  const spy = vi.fn(restore);
  const onRestored = vi.fn();
  const unsaved = { value: o.unsaved ?? false };
  const readPublishers = vi.fn(o.readPublishers ?? (async () => [{ id: 'jona', name: 'Jóna Jónsdóttir', litljomi: false }]));
  // The form keeps the names, outside the panel.
  const Panel = () => {
    const [names, setNames] = useState<PublisherNames>(o.names ?? new Map());
    const [open, setOpen] = useState(true);
    return (
      <>
        <button data-testid="toggle" onClick={() => setOpen(!open)} />
        {open ? (
          <RevisionHistory
            tenantSlug="acme"
            entryId={ENTRY}
            revisions={o.revisions ?? BOTH}
            names={names}
            onNames={setNames}
            version={7}
            disabled={o.disabled ?? false}
            hasUnsaved={() => unsaved.value}
            restore={spy}
            onRestored={onRestored}
            readPublishers={readPublishers}
          />
        ) : null}
      </>
    );
  };
  await act(async () => root.render(<Panel />));
  return { restore: spy, onRestored, unsaved, readPublishers };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Closes the panel, or opens it. */
const toggle = () => act(async () => container.querySelector<HTMLButtonElement>('[data-testid="toggle"]')!.click());

/** Clicks "restore" on the older revision, then confirms. */
async function restoreOlder() {
  await act(async () => items()[1]!.querySelector('button')!.click());
  await act(async () => buttons(h.confirmRestore)[0]!.click());
}

describe('RevisionHistory', () => {
  it('lists the published revisions newest first, with when, who, and the one on the site', async () => {
    await render(async () => ({ ok: true, version: 8 }));
    expect(container.querySelector('section')?.getAttribute('aria-label')).toBe(h.title);
    const [first, second] = items();
    expect(by(first!)).toBe('Jóna Jónsdóttir');
    expect(first!.textContent).toContain(h.current);
    expect(first!.querySelector('time')!.getAttribute('dateTime')).toBe(NEWER.committedAt);
    expect(by(second!)).toBe(h.byMe);
    expect(second!.textContent).not.toContain(h.current);
    // Reykjavik time, Icelandic format, written the same in a browser without Icelandic locale data.
    expect([...container.querySelectorAll('h3')].map((d) => d.textContent)).toEqual(['2. nóv. 2026', '1. nóv. 2026']);
    expect(first!.querySelector('time')!.textContent).toBe('14:30');
    expect(second!.querySelector('time')!.textContent).toBe('09:05');
    expect(buttons(h.restore)).toHaveLength(2);
    expect(buttons(h.restore).every((b) => b.title === 'Endurheimta útgáfu')).toBe(true);
    // Each says which publication it restores.
    expect(buttons(h.restore).map((b) => b.getAttribute('aria-label'))).toEqual([`${h.restore}: 2. nóv. 2026, 14:30`, `${h.restore}: 1. nóv. 2026, 09:05`]);
  });

  it('names a day once over the publications of that day, by the Reykjavík calendar', async () => {
    const at = (id: string, committedAt: string) => ({ ...OLDER, id, committedAt });
    await render(async () => ({ ok: true, version: 8 }), {
      revisions: [at('c', '2026-11-03T00:05:00Z'), at('b', '2026-11-02T23:55:00Z'), at('a', '2026-11-02T08:00:00Z')],
    });
    expect([...container.querySelectorAll('.hist-day')].map((d) => [d.querySelector('h3')!.textContent, d.querySelectorAll('li').length])).toEqual([
      ['3. nóv. 2026', 1],
      ['2. nóv. 2026', 2],
    ]);
  });

  it("names each publisher: the reader, Litljómi, a name, and „Annar ritstjóri“ for one without a name or no longer an editor", async () => {
    const revisions = ['me', 'own', 'jona', 'nameless', 'gone'].map((id) => ({ ...OLDER, id, by: id, mine: id === 'me' }));
    const { readPublishers } = await render(async () => ({ ok: true, version: 8 }), {
      revisions,
      readPublishers: async () => [
        { id: 'own', name: null, litljomi: true },
        { id: 'jona', name: 'Jóna Jónsdóttir', litljomi: false },
        { id: 'nameless', name: null, litljomi: false },
      ],
    });
    expect(items().map(by)).toEqual(['Þú', 'Litljómi', 'Jóna Jónsdóttir', 'Annar ritstjóri', 'Annar ritstjóri']);
    expect(readPublishers).toHaveBeenCalledExactlyOnceWith('acme', ENTRY);
  });

  it('keeps the line empty until the names are read, and does not ask again when the panel is opened again', async () => {
    const pending = deferred<Publisher[] | null>();
    const { readPublishers } = await render(async () => ({ ok: true, version: 8 }), { readPublishers: () => pending.promise });
    expect(items().map(by)).toEqual(['\u00a0', h.byMe]);
    await act(async () => pending.resolve([{ id: 'jona', name: 'Jóna Jónsdóttir', litljomi: false }]));
    expect(by(items()[0]!)).toBe('Jóna Jónsdóttir');
    await toggle();
    expect(items()).toHaveLength(0);
    await toggle();
    expect(by(items()[0]!)).toBe('Jóna Jónsdóttir');
    expect(readPublishers).toHaveBeenCalledOnce();
  });

  it('says „Annar ritstjóri“ when the names cannot be read, and asks again at the next opening', async () => {
    let answer: Publisher[] | null = null;
    const { readPublishers } = await render(async () => ({ ok: true, version: 8 }), { readPublishers: async () => answer });
    expect(by(items()[0]!)).toBe(h.byOther);
    answer = [{ id: 'jona', name: 'Jóna Jónsdóttir', litljomi: false }];
    await toggle();
    await toggle();
    expect(by(items()[0]!)).toBe('Jóna Jónsdóttir');
    expect(readPublishers).toHaveBeenCalledTimes(2);
  });

  it('asks nothing when the reader published every revision', async () => {
    const { readPublishers } = await render(async () => ({ ok: true, version: 8 }), { revisions: [OLDER] });
    expect(by(items()[0]!)).toBe(h.byMe);
    expect(readPublishers).not.toHaveBeenCalled();
  });

  it('says so when the entry has never been published', async () => {
    await render(async () => ({ ok: true, version: 8 }), { revisions: [] });
    expect(text()).toContain(h.empty);
    expect(items()).toHaveLength(0);
  });

  it('asks before restoring; cancel restores nothing', async () => {
    const { restore } = await render(async () => ({ ok: true, version: 8 }));
    await act(async () => items()[1]!.querySelector('button')!.click());
    expect(text()).toContain(h.confirm);
    expect(restore).not.toHaveBeenCalled();
    await act(async () => buttons(h.cancel)[0]!.click());
    expect(text()).not.toContain(h.confirm);
    expect(restore).not.toHaveBeenCalled();
  });

  it('restores the chosen revision at the version the editor saw, then reopens the page', async () => {
    const pending = deferred<RestoreRevisionResult>();
    const { restore, onRestored } = await render(() => pending.promise);
    await restoreOlder();
    expect(restore).toHaveBeenCalledWith(ENTRY, OLDER.id, 7);
    expect(items()[1]!.textContent).toContain(h.restoring);
    expect(buttons(h.restore).every((b) => b.disabled)).toBe(true);
    expect(onRestored).not.toHaveBeenCalled();
    await act(async () => pending.resolve({ ok: true, version: 8 }));
    expect(onRestored).toHaveBeenCalledTimes(1);
    expect(buttons(h.restore).every((b) => b.disabled)).toBe(true);
  });

  it('waits for unsaved edits: no restore while an edit is not saved yet', async () => {
    const { restore, unsaved } = await render(async () => ({ ok: true, version: 8 }), { unsaved: true });
    await act(async () => items()[1]!.querySelector('button')!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(h.unsaved);
    expect(restore).not.toHaveBeenCalled();
    // An edit made after the question was asked is caught at the confirm too.
    unsaved.value = false;
    await act(async () => items()[1]!.querySelector('button')!.click());
    unsaved.value = true;
    await act(async () => buttons(h.confirmRestore)[0]!.click());
    expect(restore).not.toHaveBeenCalled();
    expect(text()).toContain(h.unsaved);
  });

  it('is disabled while the form is in a conflict or signed out', async () => {
    await render(async () => ({ ok: true, version: 8 }), { disabled: true });
    expect(buttons(h.restore).every((b) => b.disabled)).toBe(true);
  });

  it.each([
    ['version_conflict', t.editor.conflict],
    ['auth', t.editor.signedOut],
    ['upcast_failed', h.cannot],
    ['invalid', h.cannot],
    ['error', h.failed],
  ] as const)('a %s answer shows its message and does not reopen the page', async (code, message) => {
    const { onRestored } = await render(async () => ({ ok: false, code }));
    await restoreOlder();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(onRestored).not.toHaveBeenCalled();
  });

  it('a thrown action is the generic failure', async () => {
    await render(async () => {
      throw new Error('network');
    });
    await restoreOlder();
    expect(text()).toContain(h.failed);
  });
});
