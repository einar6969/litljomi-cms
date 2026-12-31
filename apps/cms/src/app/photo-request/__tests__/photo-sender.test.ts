// What a photo request's page sends and when (architecture §8.1): a place, the file, then that it has arrived; and what it does
// with every answer the three routes have.
import { describe, expect, it, vi } from 'vitest';
import type { LinkAnswer } from '@/lib/link-fetch';
import { PHOTO_MAX_BYTES } from '@/lib/photo-request';
import { PhotoSender, putPhoto, STILL_MS, type PutRequest, type SenderView } from '../photo-sender';

const KEY = 'k'.repeat(43);
const ok = (body: unknown): LinkAnswer => ({ status: 200, body });
const no = (status: number, error: string): LinkAnswer => ({ status, body: { error } });
const LOST: LinkAnswer = { status: 0, body: null };
const place = (n: number, url: string | null = `https://storage.example/${n}`) => ok({ place: `p${n}`, url });
const said = (result: string, reason?: string | null) => ok({ result, ...(reason === undefined ? {} : { reason }) });
const photo = (name = 'IMG_1.jpg', type = 'image/jpeg', size = 10) => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

/** The routes answer in this order; past the end, as a photo that goes well. */
function sender({ places = [], arrivals = [], puts = [], left = 40 }: { places?: LinkAnswer[]; arrivals?: LinkAnswer[]; puts?: boolean[]; left?: number } = {}) {
  let made = 100;
  const calls: string[] = [];
  const waits: number[] = [];
  const bodies: Record<string, unknown>[] = [];
  let view!: SenderView;
  const queue = new PhotoSender(KEY, left, {
    post: async (act, body) => {
      calls.push(act === 'place' ? `place ${(body.place as string | undefined) ?? 'new'}` : `arrived ${String(body.place)}`);
      bodies.push(body);
      return act === 'place' ? (places.shift() ?? place((made += 1))) : (arrivals.shift() ?? said('received'));
    },
    put: async (url) => {
      calls.push(`put ${url.split('/').pop()}`);
      return puts.shift() ?? true;
    },
    wait: async (ms) => void waits.push(ms),
    onChange: (next) => (view = next),
  });
  const send = async (files: File[] = [photo()], name = 'Jóna') => {
    queue.add(files, name);
    await vi.waitFor(() => expect(view.busy).toBe(false));
  };
  return { queue, send, calls, bodies, waits, arrivals, view: () => view, line: (i = 0) => view.lines[i]! };
}

describe('one photo', () => {
  it('asks for a place, puts the file there and says that it has arrived', async () => {
    const s = sender({ places: [place(1)] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'put 1', 'arrived p1']);
    expect(s.bodies).toEqual([
      { key: KEY, name: 'Jóna', file: { name: 'IMG_1.jpg', type: 'image/jpeg', size: 10 } },
      { key: KEY, place: 'p1' },
    ]);
    expect(s.line()).toMatchObject({ name: 'IMG_1.jpg', state: 'arrived' });
    expect(s.view().left).toBe(39);
  });

  // `pending` says only that the server has not judged it, perhaps without looking whether it is there.
  const pending = (n: number) => Array.from({ length: n }, () => said('pending'));

  it('that the server has not judged yet is asked about again, until it has', async () => {
    const s = sender({ places: [place(1)], arrivals: [...pending(2), said('received')] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'put 1', 'arrived p1', 'arrived p1', 'arrived p1']);
    expect(s.waits).toEqual([2000, 4000]);
    expect(s.line().state).toBe('arrived');
  });

  it('that is refused after a wait says why, and was never said to have come', async () => {
    const states: string[] = [];
    const arrivals = [...pending(1), said('refused', 'type')];
    const queue = new PhotoSender(KEY, 40, { post: async (act) => (act === 'place' ? place(1) : arrivals.shift()!), put: async () => true, wait: async () => undefined, onChange: ({ lines }) => void states.push(lines[0]!.state) });
    queue.add([photo()], 'Jóna');
    await vi.waitFor(() => expect(queue.view().busy).toBe(false));
    expect(queue.view().lines[0]).toMatchObject({ state: 'failed', reason: 'type', again: false });
    expect(states).not.toContain('arrived');
  });

  it('that is known to be there has arrived when half a minute brings no verdict', async () => {
    const s = sender({ arrivals: pending(5) });
    await s.send();
    expect(s.waits).toEqual([2000, 4000, 8000, 16000]);
    expect(s.line().state).toBe('arrived');
    const there = sender({ places: [place(1, null)], arrivals: pending(5) });
    await there.send();
    expect(there.line().state).toBe('arrived');
  });

  it('whose sending failed is never said to have come on „pending“ alone', async () => {
    const s = sender({ puts: [false], arrivals: pending(5) });
    await s.send();
    expect(s.line()).toMatchObject({ state: 'failed', reason: 'connection', again: true });
    // Nor when tried again, which asks first whether it came.
    s.arrivals.push(...pending(5));
    s.queue.again(s.line().key);
    await vi.waitFor(() => expect(s.arrivals).toEqual([]));
    await vi.waitFor(() => expect(s.view().busy).toBe(false));
    expect(s.line()).toMatchObject({ state: 'failed', reason: 'connection' });
  });

  it('whose sending failed goes again when the wait ends in that it is missing', async () => {
    const s = sender({ places: [place(1), place(1)], puts: [false], arrivals: [...pending(1), said('missing')] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'put 1', 'arrived p1', 'arrived p1', 'place p1', 'put 1', 'arrived p1']);
    expect(s.line().state).toBe('arrived');
  });

  it('that was there and is missing after all is known to be there no more', async () => {
    const s = sender({ places: [place(1), place(1)], puts: [true, false], arrivals: [said('missing'), ...pending(5)] });
    await s.send();
    expect(s.line()).toMatchObject({ state: 'failed', reason: 'connection' });
  });

  it('is not sent again where the place has its file already', async () => {
    const s = sender({ places: [place(1, null)] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'arrived p1']);
    expect(s.line().state).toBe('arrived');
  });

  it('whose sending failed is asked about, and goes to the same place again', async () => {
    const s = sender({ places: [place(1), place(1)], puts: [false], arrivals: [said('missing')] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'put 1', 'arrived p1', 'place p1', 'put 1', 'arrived p1']);
    expect(s.line().state).toBe('arrived');
    // One place, however often it was sent.
    expect(s.view().left).toBe(39);
  });

  it('that came although the answer to its sending was lost is not sent twice', async () => {
    const s = sender({ places: [place(1)], puts: [false] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'put 1', 'arrived p1']);
    expect(s.line().state).toBe('arrived');
  });

  it('gets a new place when its own takes no file any more', async () => {
    const s = sender({ places: [place(1), no(409, 'gone'), place(2)], puts: [false], arrivals: [said('missing')] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'put 1', 'arrived p1', 'place p1', 'place new', 'put 2', 'arrived p2']);
    expect(s.line().state).toBe('arrived');
    expect(s.view().left).toBe(38);
  });

  it('gets a new place when the arrival says that the place is gone', async () => {
    const s = sender({ places: [place(1), place(2)], arrivals: [said('gone')] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'put 1', 'arrived p1', 'place new', 'put 2', 'arrived p2']);
    expect(s.line().state).toBe('arrived');
  });

  it('is asked about again when the answer about its arrival is lost', async () => {
    const s = sender({ places: [place(1)], arrivals: [LOST] });
    await s.send();
    expect(s.calls).toEqual(['place new', 'put 1', 'arrived p1', 'arrived p1']);
    expect(s.line().state).toBe('arrived');
  });

  it.each([
    ['the arrival is never answered', { arrivals: [LOST, LOST] }],
    ['the server failed', { arrivals: [no(500, 'error'), no(500, 'error')] }],
    ['no place was given', { places: [LOST] }],
    ['the file never comes', { puts: [false, false], arrivals: [said('missing'), said('missing')] }],
    ['every place is gone', { places: [place(1), place(2), place(3)], arrivals: [said('gone'), said('gone'), said('gone')] }],
    ['the answer is none we know', { places: [ok({ hm: 1 })] }],
    ['the place says there is a file and the arrival that there is none, without end', { places: Array.from({ length: 30 }, () => place(1, null)), arrivals: Array.from({ length: 30 }, () => said('missing')) }],
  ])('fails, and can be tried again, when %s', async (_name, answers) => {
    const s = sender(answers);
    await s.send();
    expect(s.line()).toMatchObject({ state: 'failed', reason: 'connection', again: true });
    expect(s.calls.length).toBeLessThan(12);
  });

  it('tried again asks first whether the file came, and keeps its place', async () => {
    const s = sender({ places: [place(1), place(1)], puts: [false, false], arrivals: [said('missing'), said('missing')] });
    await s.send();
    const before = s.calls.length;
    s.queue.again(s.line().key);
    await vi.waitFor(() => expect(s.line().state).toBe('arrived'));
    expect(s.calls.slice(before)).toEqual(['arrived p1']);
  });

  it.each([
    ['type', 'type'],
    ['size', 'size'],
    ['unreadable', 'unreadable'],
    // Told a second time, the reason is not given, and nothing is said of it that may be untrue.
    [null, 'refused'],
  ])('that was refused (%s) says why, and is not offered again', async (reason, words) => {
    const s = sender({ arrivals: [said('refused', reason)] });
    await s.send();
    expect(s.line()).toMatchObject({ state: 'failed', reason: words, again: false });
  });

  it.each(['type', 'size'] as const)('that the server says can\'t be taken (%s) says why', async (reason) => {
    const s = sender({ places: [no(422, reason)] });
    await s.send();
    expect(s.line()).toMatchObject({ state: 'failed', reason, again: false });
  });
});

describe('before anything is sent', () => {
  it.each([
    ['a photo of an iPhone', photo('IMG_1.HEIC', 'image/heic'), 'type'],
    ['a document', photo('a.pdf', 'application/pdf'), 'type'],
    ['a file the browser has no type for', photo('a', ''), 'type'],
    ['one over 20 MB', photo('a.jpg', 'image/jpeg', PHOTO_MAX_BYTES + 1), 'size'],
    ['an empty one', photo('a.jpg', 'image/jpeg', 0), 'unreadable'],
  ])('%s is refused with its reason, and takes no place', async (_name, file, reason) => {
    const s = sender();
    await s.send([file, photo()]);
    expect(s.line()).toMatchObject({ state: 'failed', reason, again: false });
    expect(s.line(1).state).toBe('arrived');
    expect(s.view().left).toBe(39);
  });

  it('takes one of exactly 20 MB, and one whose type only its name tells', async () => {
    const s = sender();
    await s.send([photo('a.jpg', 'image/jpeg', PHOTO_MAX_BYTES), photo('B.JPEG', '')]);
    expect(s.view().lines.map((l) => l.state)).toEqual(['arrived', 'arrived']);
    expect((s.bodies.find((b) => (b.file as { name?: string } | undefined)?.name === 'B.JPEG')!.file as { type: string }).type).toBe('image/jpeg');
  });
});

describe('several photos', () => {
  it('go two at a time', async () => {
    let now = 0;
    let most = 0;
    let view!: SenderView;
    const queue = new PhotoSender(KEY, 40, {
      post: async (act) => (act === 'place' ? place(1) : said('received')),
      put: async () => {
        most = Math.max(most, (now += 1));
        await new Promise((done) => setTimeout(done, 2));
        now -= 1;
        return true;
      },
      wait: async () => undefined,
      onChange: (next) => (view = next),
    });
    queue.add(Array.from({ length: 7 }, () => photo()), 'Jóna');
    expect(view.lines.filter((l) => l.state === 'waiting')).toHaveLength(5);
    await vi.waitFor(() => expect(view.lines.every((l) => l.state === 'arrived')).toBe(true));
    expect(most).toBe(2);
  });

  it('beyond the places that are left are left out, and counted', async () => {
    const s = sender({ left: 3 });
    await s.send(Array.from({ length: 5 }, () => photo()));
    expect(s.view()).toMatchObject({ dropped: 2, left: 0 });
    expect(s.view().lines).toHaveLength(3);
    s.queue.add([photo()], 'Jóna');
    expect(s.view()).toMatchObject({ dropped: 1 });
  });

  it('stop when somebody else has taken the last place', async () => {
    const s = sender({ places: [place(1), no(409, 'full')] });
    await s.send([photo(), photo(), photo(), photo()]);
    expect(s.line().state).toBe('arrived');
    for (const i of [1, 2, 3]) expect(s.line(i)).toMatchObject({ state: 'failed', reason: 'full', again: false });
    expect(s.view().left).toBe(0);
    expect(s.calls.filter((c) => c.startsWith('place')).length).toBeLessThanOrEqual(3);
  });

  it('stop when the link ends, wherever the next answer says so', async () => {
    for (const answers of [{ places: [no(404, 'ended')] }, { arrivals: [no(404, 'ended')] }]) {
      const s = sender(answers);
      await s.send([photo(), photo(), photo()]);
      expect(s.view().ended).toBe(true);
      expect(s.line(2)).toMatchObject({ state: 'failed', reason: 'ended', again: false });
    }
  });

  it('say that it is not known what became of a photo that was there when the link ended, and never that it was not sent', async () => {
    const s = sender({ arrivals: [no(404, 'ended')] });
    await s.send([photo(), photo(), photo()]);
    expect(s.view().ended).toBe(true);
    // The first was put, and its answer was that the link has ended; the last never had a place, and was not sent.
    expect(s.line(0)).toMatchObject({ state: 'failed', reason: 'unsure', again: false });
    expect(s.line(2)).toMatchObject({ state: 'failed', reason: 'ended', again: false });
  });

  it('say the same of one that was put, failed for want of an answer, and stands so when the link ends', async () => {
    const s = sender({ places: [place(1), no(404, 'ended')], arrivals: [LOST, LOST] });
    await s.send();
    expect(s.line()).toMatchObject({ state: 'failed', reason: 'connection' });
    await s.send();
    expect(s.view().ended).toBe(true);
    expect(s.line(0)).toMatchObject({ state: 'failed', reason: 'unsure', again: false });
    expect(s.line(1)).toMatchObject({ state: 'failed', reason: 'ended', again: false });
  });

  it('say it too of one whose answers were lost on both sides of the link ending, in whichever order they came', async () => {
    let view!: SenderView;
    let made = 0;
    const first = { place: '', asked: 0 };
    const queue = new PhotoSender(KEY, 40, {
      post: async (act, body) => {
        if (act === 'place') return place((made += 1));
        if (first.place === '') first.place = String(body.place);
        // The first photo's answers never come; the second's is that the link has ended.
        return body.place === first.place ? ((first.asked += 1), LOST) : no(404, 'ended');
      },
      put: async () => true,
      wait: async () => {},
      onChange: (next) => (view = next),
    });
    queue.add([photo(), photo()], 'Jóna');
    await vi.waitFor(() => expect(view.busy).toBe(false));
    expect(first.asked).toBeGreaterThan(0);
    expect(view.ended).toBe(true);
    for (const line of view.lines) expect(line).toMatchObject({ state: 'failed', reason: 'unsure', again: false });
  });

  it('say how much of each has been sent', async () => {
    const seen: number[] = [];
    const queue = new PhotoSender(KEY, 40, {
      post: async (act) => (act === 'place' ? place(1) : said('received')),
      put: async (_url, _file, _type, onProgress) => {
        onProgress(0.25);
        onProgress(2);
        return true;
      },
      wait: async () => undefined,
      onChange: ({ lines }) => void (lines[0]!.state === 'sending' && seen.push(lines[0]!.progress)),
    });
    queue.add([photo()], 'Jóna');
    await vi.waitFor(() => expect(queue.view().busy).toBe(false));
    expect([...new Set(seen)]).toEqual([0, 25, 100]);
  });
});

it('a page nobody looks at any more sends nothing more, stops what is on its way, and says nothing', async () => {
  const signals: AbortSignal[] = [];
  const posted: string[] = [];
  const onChange = vi.fn();
  const queue = new PhotoSender(KEY, 40, {
    post: async (act) => (posted.push(act), act === 'place' ? place(1) : said('received')),
    put: (_url, _file, _type, _onProgress, signal) => new Promise((done) => (signals.push(signal), signal.addEventListener('abort', () => done(false)))),
    wait: async () => undefined,
    onChange,
  });
  queue.add([photo(), photo(), photo()], 'Jóna');
  await vi.waitFor(() => expect(signals).toHaveLength(2));
  onChange.mockClear();
  queue.cancel();
  await new Promise((done) => setTimeout(done, 5));
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  expect(posted).toEqual(['place', 'place']);
  expect(onChange).not.toHaveBeenCalled();
});

describe('putPhoto', () => {
  const start = (signal?: AbortSignal) => {
    const request = { open: vi.fn(), setRequestHeader: vi.fn(), send: vi.fn(), abort: vi.fn(() => request.onabort!()), status: 200, upload: {} as { onprogress: (e: object) => void }, onload: () => {}, onabort: () => {}, onerror: () => {}, ontimeout: () => {} };
    const onProgress = vi.fn();
    const file = photo();
    const there = putPhoto('https://storage.example/1?token=a', file, 'image/jpeg', onProgress, signal, () => request as unknown as PutRequest);
    return { request, onProgress, file, there, progress: (loaded: number, total = 100) => request.upload.onprogress({ lengthComputable: true, loaded, total }) };
  };

  it('puts the file, with its type and nothing else, and says how much has gone', async () => {
    const { request, onProgress, file, there, progress } = start();
    expect(request.open.mock.calls).toEqual([['PUT', 'https://storage.example/1?token=a']]);
    expect(request.setRequestHeader.mock.calls).toEqual([['content-type', 'image/jpeg']]);
    expect(request.send.mock.calls).toEqual([[file]]);
    progress(25);
    expect(onProgress).toHaveBeenCalledWith(0.25);
    request.onload();
    expect(await there).toBe(true);
  });

  it.each([400, 403, 409, 413, 500])('is not there when Storage answers %i', async (status) => {
    const { request, there } = start();
    request.status = status;
    request.onload();
    expect(await there).toBe(false);
  });

  it('is not known to be there when the connection breaks', async () => {
    const { request, there } = start();
    request.onerror();
    expect(await there).toBe(false);
  });

  it('gives up when nothing moves, and never while something does', async () => {
    vi.useFakeTimers();
    try {
      const { request, there, progress } = start();
      for (let i = 1; i <= 20; i += 1) {
        vi.advanceTimersByTime(STILL_MS - 1);
        progress(i);
      }
      expect(request.abort).not.toHaveBeenCalled();
      vi.advanceTimersByTime(STILL_MS);
      expect(request.abort).toHaveBeenCalledOnce();
      expect(await there).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops when it is told to, and does not begin after that', async () => {
    const stop = new AbortController();
    const { request, there } = start(stop.signal);
    stop.abort();
    expect(request.abort).toHaveBeenCalledOnce();
    expect(await there).toBe(false);
    const late = start(stop.signal);
    expect(await late.there).toBe(false);
    expect(late.request.open).not.toHaveBeenCalled();
  });
});
