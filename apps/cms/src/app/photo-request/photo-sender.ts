import { errorOf, type LinkAnswer } from '@/lib/link-fetch';
import { PHOTO_MAX_BYTES, PHOTO_TYPES, type PhotoArrival, type PhotoPlace } from '@/lib/photo-request';

/** Why a photo was not taken. `refused`: the server doesn't say why a second time. `connection`: no answer, or none that says anything else; it can be tried again. */
/** `unsure`: the file was there when the link ended, before the server had said what became of it, and a link that has ended says nothing more. */
export type PhotoReason = 'type' | 'size' | 'unreadable' | 'refused' | 'full' | 'ended' | 'unsure' | 'connection';
export type PhotoState = 'waiting' | 'sending' | 'checking' | 'arrived' | 'failed';

export type PhotoLine = { readonly key: number; readonly name: string; readonly state: PhotoState; /** Of the file, in per cent. */ readonly progress: number; readonly reason: PhotoReason | null; /** „Reyna aftur“ is worth pressing. */ readonly again: boolean };

export type SenderView = {
  readonly lines: readonly PhotoLine[];
  /** How many more photos can be added, as far as this page knows: others may be sending by the same link. */
  readonly left: number;
  /** Photos left out of the last `add`, for which there was no place. */
  readonly dropped: number;
  /** The link stopped working while the page was open. */
  readonly ended: boolean;
  /** Something is on its way or waits its turn. */
  readonly busy: boolean;
};

export type SenderDeps = {
  /** One of the page's routes (`/api/photo-request/…`), answered as `lib/photo-request.ts` says. */
  post(act: 'place' | 'arrived', body: Record<string, unknown>): Promise<LinkAnswer>;
  /** Puts the file at its address. True: it is there. False: it failed, or may have, and the server knows. */
  put(url: string, file: File, type: string, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<boolean>;
  wait(ms: number): Promise<void>;
  onChange(view: SenderView): void;
};

/** On a phone's connection more at once makes each slower, and loses more when it breaks. */
const AT_ONCE = 2;
/** Without a press on „Reyna aftur“: how often a file is sent, how often a new place is asked for, and an answer that was lost. */
const SENDINGS = 2;
const NEW_PLACES = 2;
const LOST_ANSWERS = 2;
/** How long to wait before asking again of a file the server has not judged: half a minute in all. */
const PENDING_MS = [2_000, 4_000, 8_000, 16_000];
/** The most steps of one attempt, whatever the answers; asking again after `pending` is bounded by itself. */
const STEPS = 10;
const PAUSE_MS = 1500;

const TYPE_BY_ENDING: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
/** The file's type as the browser says; by its name where the browser knows none, as some phones' do. */
const typeOf = (file: File): string => file.type || (TYPE_BY_ENDING[/\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? ''] ?? '');

type Entry = { key: number; file: File; type: string; sender: string; state: PhotoState; progress: number; reason: PhotoReason | null; place: string | null; /** The file is known to have come to its place. */ there: boolean };

const isActive = ({ state }: Entry) => state === 'waiting' || state === 'sending' || state === 'checking';

/**
 * The photos of a photo request's page on their way (architecture §8.1): for each a place, the file to its address, and then
 * that it has arrived, which is what the server judges it on. Whatever became of the sending, it is the server that is
 * asked whether the file came; one that didn't goes to the same place again, and to a new one only when that takes no file
 * any more, since every place counts towards the request's forty. `pending` says nothing of whether the file came, so a
 * line is „Komin“ after it only where the page knows that by itself (`there`).
 */
export class PhotoSender {
  private entries: Entry[] = [];
  private nextKey = 1;
  private running = 0;
  private dropped = 0;
  private ended = false;
  private readonly cancelled = new AbortController();

  constructor(
    private readonly linkKey: string,
    /** The places nobody has taken. */
    private free: number,
    private readonly deps: SenderDeps,
  ) {}

  view(): SenderView {
    return {
      lines: this.entries.map(({ key, file, state, progress, reason }) => ({ key, name: file.name, state, progress, reason, again: state === 'failed' && reason === 'connection' && !this.ended })),
      left: this.left(),
      dropped: this.dropped,
      ended: this.ended,
      busy: this.entries.some(isActive),
    };
  }

  /** Chosen photos, sent in somebody's name. One that says itself that it can't be taken is refused here, and takes no place. */
  add(files: Iterable<File>, sender: string): void {
    this.dropped = 0;
    let room = this.left();
    for (const file of files) {
      const type = typeOf(file);
      const reason: PhotoReason | null = !(PHOTO_TYPES as readonly string[]).includes(type) ? 'type' : file.size > PHOTO_MAX_BYTES ? 'size' : file.size === 0 ? 'unreadable' : null;
      if (reason === null && room === 0) {
        this.dropped += 1;
        continue;
      }
      if (reason === null) room -= 1;
      this.entries.push({ key: this.nextKey++, file, type, sender, state: reason ? 'failed' : 'waiting', progress: 0, reason, place: null, there: false });
    }
    this.pump();
    this.changed();
  }

  /** „Reyna aftur“. */
  again(key: number): void {
    const entry = this.entries.find((e) => e.key === key);
    if (entry?.state !== 'failed' || entry.reason !== 'connection' || this.ended) return;
    Object.assign(entry, { state: 'waiting', reason: null, progress: 0 });
    this.pump();
    this.changed();
  }

  /** Nobody looks at this page's lines any more: what is on its way stops, and nothing more is sent or said. */
  cancel(): void {
    this.cancelled.abort();
  }

  private get over(): boolean {
    return this.ended || this.cancelled.signal.aborted;
  }

  /** Those without a place that are to have one are counted with those that have. */
  private left(): number {
    return this.ended ? 0 : Math.max(0, this.free - this.entries.filter((e) => isActive(e) && e.place === null).length);
  }

  private pump(): void {
    while (this.running < AT_ONCE && !this.cancelled.signal.aborted) {
      const next = this.entries.find((e) => e.state === 'waiting');
      if (!next) return;
      this.running += 1;
      next.state = 'sending';
      void this.send(next)
        .catch((): PhotoReason => 'connection')
        .then((reason) => {
          // Settled already where the link ended or the places ran out meanwhile, unless it came all the same.
          if (reason === null || isActive(next)) Object.assign(next, { state: reason === null ? 'arrived' : 'failed', reason });
          this.running -= 1;
          this.pump();
          this.changed();
        });
    }
  }

  /** One attempt: null when it arrived, else why it didn't. */
  private async send(entry: Entry): Promise<PhotoReason | null> {
    let sendings = 0;
    let newPlaces = 0;
    let lost = 0;
    let pending = 0;
    const newPlace = () => {
      entry.place = null;
      entry.there = false;
      newPlaces += 1;
    };
    // One that has a place may be there already, sent by an attempt whose answer was lost.
    let arrived = entry.place !== null;
    for (let step = 0; step < STEPS && !this.over; step += 1) {
      if (!arrived) {
        if (sendings === SENDINGS || newPlaces > NEW_PLACES) return 'connection';
        if (sendings > 0) await this.deps.wait(PAUSE_MS);
        if (this.over) break;
        const answer = await this.deps.post('place', { key: this.linkKey, name: entry.sender, file: { name: entry.file.name.slice(-1000), type: entry.type, size: entry.file.size }, ...(entry.place === null ? {} : { place: entry.place }) });
        const given = answer.status === 200 ? (answer.body as Partial<PhotoPlace> | null) : null;
        if (typeof given?.place === 'string' && (given.url === null || typeof given.url === 'string')) {
          if (entry.place === null) this.free -= 1;
          entry.place = given.place;
          entry.there = given.url === null;
          if (given.url !== null) {
            sendings += 1;
            this.show(entry, 'sending');
            const onProgress = (fraction: number) => {
              entry.progress = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
              this.changed();
            };
            entry.there = await this.deps.put(given.url, entry.file, entry.type, onProgress, this.cancelled.signal);
            if (this.over) break;
          }
          arrived = true;
          continue;
        }
        const code = errorOf(answer);
        if (code === 'gone' && entry.place !== null) {
          newPlace();
          continue;
        }
        if (code === 'ended') return this.stop('ended');
        if (code === 'full') return this.stop('full');
        return code === 'type' || code === 'size' ? code : 'connection';
      }
      this.show(entry, 'checking');
      const answer = await this.deps.post('arrived', { key: this.linkKey, place: entry.place });
      if (errorOf(answer) === 'ended') {
        this.stop('ended');
        return entry.there ? 'unsure' : 'ended';
      }
      const said = answer.status === 200 ? (answer.body as PhotoArrival | null) : null;
      switch (said?.result) {
        case 'received':
          return null;
        case 'pending':
          if (pending === PENDING_MS.length) return entry.there ? null : 'connection';
          await this.deps.wait(PENDING_MS[pending]!);
          pending += 1;
          step -= 1;
          break;
        case 'refused':
          return said.reason ?? 'refused';
        case 'gone':
          newPlace();
          arrived = false;
          break;
        case 'missing':
          entry.there = false;
          arrived = false;
          break;
        default:
          lost += 1;
          // With the link ended meanwhile there is no trying again: of a file that is there, nothing more can be known.
          if (lost === LOST_ANSWERS) return this.ended && entry.there ? 'unsure' : 'connection';
          await this.deps.wait(PAUSE_MS);
      }
    }
    return this.ended ? (entry.there ? 'unsure' : 'ended') : 'connection';
  }

  /** The link has ended, or has no place left: nothing that has none gets one. */
  private stop(reason: 'ended' | 'full'): PhotoReason {
    if (reason === 'ended') this.ended = true;
    this.free = 0;
    for (const entry of this.entries) {
      // One that was put by an earlier attempt may be with the editors: with the link ended, nothing says.
      const why: PhotoReason = reason === 'ended' && entry.there ? 'unsure' : reason;
      if (entry.state === 'waiting' && (reason === 'ended' || entry.place === null)) Object.assign(entry, { state: 'failed', reason: why });
      else if (reason === 'ended' && entry.state === 'failed' && entry.reason === 'connection' && entry.there) entry.reason = 'unsure';
    }
    this.changed();
    return reason;
  }

  private show(entry: Entry, state: PhotoState): void {
    entry.state = state;
    entry.progress = 0;
    this.changed();
  }

  private changed(): void {
    if (!this.cancelled.signal.aborted) this.deps.onChange(this.view());
  }
}

/** The part of `XMLHttpRequest` that is used: `fetch` can't say how much has been sent. */
export type PutRequest = Pick<XMLHttpRequest, 'open' | 'setRequestHeader' | 'send' | 'abort' | 'status' | 'upload' | 'onload' | 'onerror' | 'onabort' | 'ontimeout'>;

/**
 * How long a sending may stand still. Not how long it may take: 20 MB on a poor connection is many minutes. Long, since
 * what the phone has taken in but not yet sent counts as sent, and the end of a file can be on its way without a word.
 */
export const STILL_MS = 120_000;

/** The file and its type to its address, and nothing else: the address is what gives leave. True once Storage has said that it has it. */
export const putPhoto = (url: string, file: File, type: string, onProgress: (fraction: number) => void, signal?: AbortSignal, createRequest: () => PutRequest = () => new XMLHttpRequest()): Promise<boolean> =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve(false);
    const request = createRequest();
    const stop = () => request.abort();
    let still = setTimeout(stop, STILL_MS);
    const done = (there: boolean) => {
      clearTimeout(still);
      signal?.removeEventListener('abort', stop);
      resolve(there);
    };
    signal?.addEventListener('abort', stop);
    request.open('PUT', url);
    request.setRequestHeader('content-type', type);
    request.upload.onprogress = (event) => {
      clearTimeout(still);
      still = setTimeout(stop, STILL_MS);
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    request.onload = () => done(request.status >= 200 && request.status < 300);
    request.onerror = request.onabort = request.ontimeout = () => done(false);
    request.send(file);
  });
