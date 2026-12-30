// @vitest-environment jsdom
// A set time to leave the site (decision 113.1), on the entry's page: the words, what the hook keeps as time
// passes and as the state changes, the dialog's choice, and the line with its two buttons.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn(), requestRedeliverAction: vi.fn(), entrySiteLinkAction: vi.fn() }));
const { aheadLine, aheadTime, scheduleOf } = await import('../publish/schedule');
const { useSchedule } = await import('../publish/use-schedule');
const { ScheduleLine, ScheduleSaid, UnpublishQuestion } = await import('../form/Unpublish');
const { PublishLaterQuestion, LockedNotice } = await import('../form/PublishLater');
type Scheduling = import('../publish/use-schedule').Scheduling;
type Publication = import('../publish/use-publication').Publication;
type Options = Parameters<typeof useSchedule>[0];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const s = t.publish.schedule;
const NOW = Date.parse('2027-01-04T12:00:00Z');
const AT = '2027-01-05T10:00+00:00';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const button = (words: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === words);
const click = (el: Element | undefined) => act(async () => (el as HTMLElement).click());
const line = () => container.querySelector('[data-testid="schedule-line"]')!;
const spoken = () => container.querySelector('[data-testid="schedule-said"]')!.textContent;

describe('the words', () => {
  const now = new Date(NOW);
  it('names the day as near as it is, and the year only when it is another', () => {
    expect(aheadTime('2027-01-04T18:30:00Z', now)).toBe('í dag kl. 18:30');
    expect(aheadTime(AT, now)).toBe('á morgun kl. 10:00');
    expect(aheadTime('2027-02-05T10:00:00Z', now)).toBe('5. feb. kl. 10:00');
    expect(aheadTime('2028-02-05T10:00:00Z', now)).toMatch(/2028 kl\. 10:00$/);
  });
  it('once the time has come promises minutes, and never says that the entry is gone', () => {
    expect(aheadLine('unpublish', AT, now)).toBe('Fer af vef á morgun kl. 10:00');
    expect(aheadLine('unpublish', '2027-01-04T12:00:00Z', now)).toBe(s.leaving);
    expect(aheadLine('publish', AT, now)).toBe('Birtist á morgun kl. 10:00');
    expect(aheadLine('publish', '2027-01-04T12:00:00Z', now)).toBe(s.publish.appearing);
  });
});

let state: Scheduling;
let setPublished: (published: boolean) => void;
const readAgain = vi.fn();
const schedule = vi.fn<NonNullable<Options['schedule']>>();
const unschedule = vi.fn<NonNullable<Options['unschedule']>>();
const load = vi.fn<NonNullable<Options['load']>>();
const unpublishNow = vi.fn(async () => undefined);
const close = vi.fn();
const lock = vi.fn();
beforeEach(() => {
  for (const mock of [readAgain, schedule, unschedule, load, unpublishNow, close, lock]) mock.mockReset();
});

type PageProps = Partial<Options> & { dialog?: boolean; appears?: { at: string } };
function Page({ dialog, appears, ...over }: PageProps) {
  const [published, set] = useState(true);
  setPublished = set;
  const publication = { published, readAgain, publishing: false, unpublishNow } as unknown as Publication;
  const scheduling = useSchedule({ entryId: ENTRY, tenantId: 't', offered: true, initial: null, publication, schedule, unschedule, load, ...over });
  state = scheduling;
  return (
    <>
      <ScheduleLine scheduling={scheduling} blocked={false} onChange={() => undefined} />
      <ScheduleSaid said={scheduling.said} />
      {dialog ? <UnpublishQuestion publication={publication} scheduling={scheduling} appears={appears ?? null} usesOf={null} usesKnown={false} blocked={false} close={close} lock={lock} /> : null}
    </>
  );
}
const show = (over: PageProps = {}) => act(async () => root.render(<Page {...over} />));

describe('the line', () => {
  it('is empty while nothing waits, and says so when it could not be read', async () => {
    await show();
    expect(line().textContent).toBe('');
    await act(async () => root.unmount());
    root = createRoot(container);
    await show({ initial: undefined });
    expect(line().textContent).toBe(s.notRead);
  });

  it('says when, and cancels in one press; the button names what it cancels, and the focus stays in the line', async () => {
    unschedule.mockResolvedValue({ cancelled: true });
    await show({ initial: { at: AT } });
    expect(line().textContent).toContain('Fer af vef á morgun kl. 10:00');
    const cancel = button(s.cancel)!;
    expect(cancel.getAttribute('aria-label')).toBe('Hætta við að taka færsluna af vef á morgun kl. 10:00');
    cancel.focus();
    await click(cancel);
    await pass(50);
    expect(unschedule).toHaveBeenCalledExactlyOnceWith(ENTRY);
    expect(state.waiting).toBeNull();
    expect(spoken()).toBe(s.cancelledSaid);
    expect(document.activeElement).toBe(line());
  });

  it('a cancelling that failed leaves the time and says so; one that found nothing reads the state again and claims nothing', async () => {
    await show({ initial: { at: AT } });
    unschedule.mockResolvedValue({ error: 'error' });
    await click(button(s.cancel));
    expect(state.waiting).toEqual({ at: AT });
    expect(line().querySelector('[role="alert"]')!.textContent).toContain(s.cancelFailed);
    unschedule.mockResolvedValue({ cancelled: false });
    await click(button(s.cancel));
    expect(state.waiting).toBeNull();
    expect(spoken()).toBe('');
    expect(readAgain).toHaveBeenCalledTimes(1);
  });

  it('with the switch off a time can still be cancelled, not changed', async () => {
    await show({ offered: false, initial: { at: AT } });
    expect(button(s.change)).toBeUndefined();
    expect(button(s.cancel)).toBeDefined();
  });
});

describe('as time passes', () => {
  it('a page left open over midnight says the day as it is then', async () => {
    await show({ initial: { at: AT } });
    expect(line().textContent).toContain('Fer af vef á morgun kl. 10:00');
    await pass(12 * 60 * 60_000 + 1_000);
    expect(line().textContent).toContain('Fer af vef í dag kl. 10:00');
  });

  it('when it comes, asks what waits until nothing does, and then reads the entry\'s state', async () => {
    load.mockResolvedValue({ at: AT });
    await show({ initial: { at: AT } });
    await pass(60 * 60_000);
    load.mockClear();
    await pass(21 * 60 * 60_000 + 1_000);
    expect(line().textContent).toContain(s.leaving);
    expect(readAgain).not.toHaveBeenCalled();
    load.mockResolvedValue(null);
    await pass(5 * 60_000);
    expect(load).toHaveBeenCalled();
    expect(state.waiting).toBeNull();
    expect(readAgain).toHaveBeenCalledTimes(1);
  });

  it('a time that somebody moved meanwhile is the one shown', async () => {
    load.mockResolvedValue({ at: '2027-01-09T10:00:00+00:00' });
    await show({ initial: { at: AT } });
    await pass(22 * 60 * 60_000 + 5 * 60_000);
    expect(state.waiting).toEqual({ at: '2027-01-09T10:00:00+00:00' });
    expect(readAgain).not.toHaveBeenCalled();
  });

  it('a publication that is not carried out takes the withdrawal that was to follow it, once none is still to come', async () => {
    const publication = (status: string) => ({ published: false, readAgain, publishing: false, unpublishNow, answering: { request_id: 'q', status, action: 'publish' } }) as unknown as Publication;
    await show({ initial: { at: AT }, follows: true, publication: publication('rejected') });
    expect(state.waiting).toEqual({ at: AT });
    await show({ initial: { at: AT }, follows: false, publication: publication('validating') });
    expect(state.waiting).toEqual({ at: AT });
    await show({ initial: { at: AT }, follows: false, publication: publication('failed_validation') });
    expect(state.waiting).toBeNull();
  });

  it('an entry that leaves the site in any other way takes the time with it, and it is not back when it is published again', async () => {
    await show({ initial: { at: AT } });
    await act(async () => setPublished(false));
    expect(state.waiting).toBeNull();
    await act(async () => setPublished(true));
    expect(state.waiting).toBeNull();
  });
});

describe('the dialog', () => {
  const type = (value: string) =>
    act(async () => {
      const input = container.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const radio = (words: string) => [...container.querySelectorAll('label')].find((l) => l.textContent === words)!.querySelector('input')!;

  it('with the switch off is the question it was: no choice, and one way to take it down', async () => {
    await show({ dialog: true, offered: false });
    expect(container.querySelector('input')).toBeNull();
    await click(button(t.publish.unpublishConfirmButton));
    expect(unpublishNow).toHaveBeenCalledTimes(1);
  });

  it('says that a publication that waits is cancelled too, only of taking it down now', async () => {
    const ends = s.publish.endsToo.replace('{when}', 'á morgun kl. 10:00');
    await show({ dialog: true });
    expect(container.textContent).not.toContain(s.publish.endsToo.slice(0, 20));
    await show({ dialog: true, appears: { at: AT } });
    expect(container.textContent).toContain(ends);
    await click(radio(s.later));
    expect(container.textContent).not.toContain(ends);
  });

  it('„Síðar“ sets the time and closes; nothing is taken down', async () => {
    schedule.mockResolvedValue({ at: AT });
    await show({ dialog: true });
    expect(radio(s.now).checked).toBe(true);
    await click(radio(s.later));
    expect(button(t.publish.unpublishConfirmButton)).toBeUndefined();
    await type('2027-01-05T10:00');
    await click(button(s.set));
    expect(schedule).toHaveBeenCalledExactlyOnceWith(ENTRY, '2027-01-05T10:00+00:00');
    expect(close).toHaveBeenCalledTimes(1);
    expect(lock.mock.calls).toEqual([[true], [false]]);
    expect(state.waiting).toEqual({ at: AT });
    expect(unpublishNow).not.toHaveBeenCalled();
    await pass(500);
    expect(spoken()).toBe('Færslan fer af vef á morgun kl. 10:00.');
  });

  it('without a time, and with one the database refuses, stays open and says why under the field', async () => {
    await show({ dialog: true });
    await click(radio(s.later));
    await click(button(s.set));
    expect(schedule).not.toHaveBeenCalled();
    expect(container.textContent).toContain(s.empty);
    schedule.mockResolvedValue({ error: 'past' });
    await type('2027-01-01T10:00');
    expect(container.textContent).not.toContain(s.empty);
    await click(button(s.set));
    expect(container.textContent).toContain(s.past);
    expect(container.querySelector('input[type="datetime-local"]')!.getAttribute('aria-invalid')).toBe('true');
    expect(close).not.toHaveBeenCalled();
  });

  it('opens at the time that waits, to change it', async () => {
    await show({ dialog: true, initial: { at: AT } });
    expect(radio(s.later).checked).toBe(true);
    expect(container.querySelector<HTMLInputElement>('input[type="datetime-local"]')!.value).toBe('2027-01-05T10:00');
  });

  it('saves the time it opened at, also as the database writes one, with seconds', async () => {
    schedule.mockResolvedValue({ at: '2027-01-05T10:00:00+00:00' });
    await show({ dialog: true, initial: scheduleOf({ action: 'unpublish', due_at: '2027-01-05T10:00:00+00:00' }) });
    await click(button(s.set));
    expect(schedule).toHaveBeenCalledExactlyOnceWith(ENTRY, '2027-01-05T10:00+00:00');
    expect(state.waiting).toEqual({ at: '2027-01-05T10:00+00:00' });
  });
});

// The other way: a time to be published at.
describe('a publication that waits', () => {
  let answer: (row: { request_id: string; status: string; action: string }) => void;
  function Later({ dialog, ...over }: Partial<Options> & { dialog?: boolean }) {
    const [answering, set] = useState<{ request_id: string; status: string; action: string } | null>(null);
    answer = set;
    const publication = { published: false, readAgain, publishing: false, answering } as unknown as Publication;
    const scheduling = useSchedule({ action: 'publish', entryId: ENTRY, tenantId: 't', offered: true, initial: null, publication, schedule, unschedule, load, ...over });
    state = scheduling;
    return (
      <>
        <ScheduleLine scheduling={scheduling} blocked={false} onChange={() => undefined} />
        <LockedNotice scheduling={scheduling} leaves={null} />
        {dialog ? <PublishLaterQuestion scheduling={scheduling} blocked={false} close={close} lock={lock} /> : null}
      </>
    );
  }
  const later = (over: Partial<Options> & { dialog?: boolean } = {}) => act(async () => root.render(<Later {...over} />));
  const ahead = () => container.querySelector('[data-testid="schedule-line-publish"]')!.textContent;

  it('is said of an entry that is not on the site, and asked about by its own name', async () => {
    load.mockResolvedValue({ at: AT });
    await later({ initial: { at: AT } });
    expect(ahead()).toContain('Birtist á morgun kl. 10:00');
    await pass(22 * 60 * 60_000 + 1_000);
    expect(ahead()).toContain(s.publish.appearing);
    expect(load.mock.lastCall?.[2]).toBe('publish');
  });

  it('once its time has come the form stays held until the request is decided, whatever the page knew before', async () => {
    load.mockResolvedValue(null);
    await later({ initial: { at: AT } });
    await pass(22 * 60 * 60_000 + 60_000);
    expect(state.waiting).toBeNull();
    expect(state.fired).toBe(true);
    await act(async () => answer({ request_id: 'q', status: 'validating', action: 'publish' }));
    await pass(60_000);
    expect(state.fired).toBe(true);
    await act(async () => answer({ request_id: 'q', status: 'committed', action: 'publish' }));
    expect(state.fired).toBe(false);
  });

  it('also where the page had read the request before it found the time gone, and where cancelling came too late', async () => {
    load.mockResolvedValue(null);
    await later({ initial: { at: AT } });
    await act(async () => answer({ request_id: 'q', status: 'pending', action: 'publish' }));
    await pass(22 * 60 * 60_000 + 60_000);
    expect(state.fired).toBe(true);
    await act(async () => answer({ request_id: 'q', status: 'failed', action: 'publish' }));
    expect(state.fired).toBe(false);
    await act(async () => root.unmount());
    root = createRoot(container);
    unschedule.mockResolvedValue({ cancelled: false });
    await later({ initial: { at: '2027-02-05T10:00+00:00' } });
    await click(button(s.publish.cancel));
    expect(state.fired).toBe(true);
    await act(async () => answer({ request_id: 'r', status: 'validating', action: 'publish' }));
    await pass(20_000);
    expect(state.fired).toBe(true);
  });

  it('and is let go when no request comes: somebody cancelled it', async () => {
    load.mockResolvedValue(null);
    await later({ initial: { at: AT } });
    await pass(22 * 60 * 60_000 + 60_000);
    await pass(20_000);
    expect(state.fired).toBe(false);
  });

  it('a publish that is committed meanwhile takes the time with it', async () => {
    await later({ initial: { at: AT } });
    await act(async () => answer({ request_id: 'q', status: 'committed', action: 'publish' }));
    expect(state.waiting).toBeNull();
    expect(state.fired).toBe(false);
  });

  it('the dialog asks what a publish asks first, and the second press answers it for that version', async () => {
    schedule.mockResolvedValueOnce({ ask: true, version: 7, placeholder: { count: 1, places: [] }, copied: null } as never).mockResolvedValueOnce({ at: AT });
    await later({ dialog: true });
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '2027-01-05T10:00');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(button(s.set));
    expect(state.waiting).toBeNull();
    expect(close).not.toHaveBeenCalled();
    await click(button(s.publish.setAnyway));
    expect(schedule.mock.calls).toEqual([[ENTRY, AT], [ENTRY, AT, 7]]);
    expect(state.waiting).toEqual({ at: AT });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('the notice over the form has the way out of it', async () => {
    unschedule.mockResolvedValue({ cancelled: true });
    await later({ initial: { at: AT } });
    await click(button(s.publish.cancel));
    expect(unschedule).toHaveBeenCalledExactlyOnceWith(ENTRY);
    expect(state.waiting).toBeNull();
  });
});
