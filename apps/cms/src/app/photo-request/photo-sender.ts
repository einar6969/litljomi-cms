import { errorOf, type LinkAnswer } from '@/lib/link-fetch';
import { PHOTO_MAX_BYTES, PHOTO_TYPES, type PhotoArrival, type PhotoPlace } from '@/lib/photo-request';

/** Why a photo was not taken. `connection`: no answer, or none that says anything else; it can be tried again. */
export type PhotoReason = 'type' | 'size' | 'unreadable' | 'full' | 'ended' | 'connection';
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
  /** Puts the file at its address. False when it failed, or may have: the server knows whether the file came. */
  put(url: string, file: File, type: string, onProgress: (fraction: number) => void): Promise<boolean>;
  wait(ms: number): Promise<void>;
  onChange(view: SenderView): void;
};

/** On a phone's connection more at once makes each slower, and loses more when it breaks. */
const AT_ONCE = 2;
/** Without a press on „Reyna aftur“: how often a file is sent, how often a new place is asked for, and an answer that was lost. */
const SENDINGS = 2;
const NEW_PLACES = 2;
const LOST_ANSWERS = 2;
/** The most steps of one attempt, whatever the answers. */
const STEPS = 10;
const PAUSE_MS = 1500;

const TYPE_BY_ENDING: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
/** The file's type as the browser says; by its name where the browser knows none, as some phones' do. */
const typeOf = (file: File): string => file.type || (TYPE_BY_ENDING[/\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? ''] ?? '');

type Entry = { key: number; file: File; type: string; sender: string; state: PhotoState; progress: number; reason: PhotoReason | null; place: string | null };

const isActive = ({ state }: Entry) => state === 'waiting' || state === 'sending' || state === 'checking';

/**
 * The photos of a photo request's page on their way (architecture §8.1): for each a place, the file to its address, and then
 * that it has arrived, which is what the server judges it on. Whatever became of the sending, it is the server that is
 * asked whether the file came; one that didn't goes to the same place again, and to a new one only when that takes no file
 * any more, since every place counts towards the request's forty.
 */
export class PhotoSender {
  private entries: Entry[] = [];
  private nextKey = 1;
  private running = 0;
  private dropped = 0;
  private ended = false;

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
      this.entries.push({ key: this.nextKey++, file, type, sender, state: reason ? 'failed' : 'waiting', progress: 0, reason, place: null });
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

  /** Those without a place that are to have one are counted with those that have. */
  private left(): number {
    return this.ended ? 0 : Math.max(0, this.free - this.entries.filter((e) => isActive(e) && e.place === null).length);
  }

  private pump(): void {
    while (this.running < AT_ONCE) {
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
    // One that has a place may be there already, sent by an attempt whose answer was lost.
    let arrived = entry.place !== null;
    for (let step = 0; step < STEPS && !this.ended; step += 1) {
      if (!arrived) {
        if (sendings === SENDINGS || newPlaces > NEW_PLACES) return 'connection';
        if (sendings > 0) await this.deps.wait(PAUSE_MS);
        const answer = await this.deps.post('place', { key: this.linkKey, name: entry.sender, file: { name: entry.file.name.slice(-1000), type: entry.type, size: entry.file.size }, ...(entry.place === null ? {} : { place: entry.place }) });
        const given = answer.status === 200 ? (answer.body as Partial<PhotoPlace> | null) : null;
        if (typeof given?.place === 'string' && (given.url === null || typeof given.url === 'string')) {
          if (entry.place === null) this.free -= 1;
          entry.place = given.place;
          if (given.url !== null) {
            sendings += 1;
            this.show(entry, 'sending');
            await this.deps.put(given.url, entry.file, entry.type, (fraction) => {
              entry.progress = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
              this.changed();
            });
          }
          arrived = true;
          continue;
        }
        const code = errorOf(answer);
        if (code === 'gone' && entry.place !== null) {
          entry.place = null;
          newPlaces += 1;
          continue;
        }
        if (code === 'ended') return this.stop('ended');
        if (code === 'full') return this.stop('full');
        return code === 'type' || code === 'size' ? code : 'connection';
      }
      this.show(entry, 'checking');
      const answer = await this.deps.post('arrived', { key: this.linkKey, place: entry.place });
      if (errorOf(answer) === 'ended') return this.stop('ended');
      const said = answer.status === 200 ? (answer.body as PhotoArrival | null) : null;
      switch (said?.result) {
        case 'received':
        case 'pending':
          return null;
        case 'refused':
          return said.reason ?? 'unreadable';
        case 'gone':
          entry.place = null;
          newPlaces += 1;
          arrived = false;
          break;
        case 'missing':
          arrived = false;
          break;
        default:
          lost += 1;
          if (lost === LOST_ANSWERS) return 'connection';
          await this.deps.wait(PAUSE_MS);
      }
    }
    return this.ended ? 'ended' : 'connection';
  }

  /** The link has ended, or has no place left: nothing that has none gets one. */
  private stop(reason: 'ended' | 'full'): PhotoReason {
    if (reason === 'ended') this.ended = true;
    this.free = 0;
    for (const entry of this.entries) if (entry.state === 'waiting' && (reason === 'ended' || entry.place === null)) Object.assign(entry, { state: 'failed', reason });
    this.changed();
    return reason;
  }

  private show(entry: Entry, state: PhotoState): void {
    entry.state = state;
    entry.progress = 0;
    this.changed();
  }

  private changed(): void {
    this.deps.onChange(this.view());
  }
}

/** The part of `XMLHttpRequest` that is used: `fetch` can't say how much has been sent. */
export type PutRequest = Pick<XMLHttpRequest, 'open' | 'setRequestHeader' | 'send' | 'status' | 'upload' | 'onload' | 'onerror' | 'onabort' | 'ontimeout'>;

/** The file and its type to its address, and nothing else: the address is what gives leave. */
export const putPhoto = (url: string, file: File, type: string, onProgress: (fraction: number) => void, createRequest: () => PutRequest = () => new XMLHttpRequest()): Promise<boolean> =>
  new Promise((resolve) => {
    const request = createRequest();
    request.open('PUT', url);
    request.setRequestHeader('content-type', type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    request.onload = () => resolve(request.status >= 200 && request.status < 300);
    request.onerror = request.onabort = request.ontimeout = () => resolve(false);
    request.send(file);
  });
