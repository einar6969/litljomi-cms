// Uploading several files at once (docs-1.0:docs/plans/media-library.md section 6.2, slice L5), with no I/O
// of its own: the upload, the registration and the check before upload are given to it, so the
// states can be tested without a browser. Each file is checked first (type, size), then uploaded,
// `PARALLEL_UPLOADS` at a time, then registered; it holds its place until its registration answers.
//
// A file that fails is named on its own row with its reason, and the others continue. A retry
// prepares the file again, with a new asset id and path: an object a failed attempt left behind is
// never registered, and the orphan sweep removes it a day later. A lost session stops the queue:
// nothing new starts, every file that was refused for the session waits again, and `resume()` goes
// on, again with new ids. A batch ends when nothing waits or is on its way; its files that arrived
// leave the list (the library shows them), its failed ones stay.
//
// A file that is already in the library, the same to the byte, is not uploaded: its row says so and
// waits for the editor, who uploads it all the same (`uploadAnyway`), uses the one there is, or lets it
// go (SI-09: nothing is merged or replaced silently). Two copies in one batch are met the same way: the
// second waits until the first has settled, then finds it there. A file with something to say once it
// has arrived (a PDF without text) stays on the list as done, until it is taken off.
//
// Another file of the same name, not the same file, is a question of its own (MD-02), asked only once the
// file is known not to be there already: whether this one takes that one's place in the entries that use it.
// Either answer uploads it; `replace` then says so to the page (`onReplace`), which asks before any entry is changed.
import { isSvgMime, isSvgRefusal, type PreparedUpload, type SvgRefusal } from '../upload';

export const MAX_BATCH = 50;
export const PARALLEL_UPLOADS = 3;

export type UploadState = 'waiting' | 'uploading' | 'processing' | 'done' | 'failed' | 'identical' | 'sameName';
/**
 * Why a file failed: its type or size (from the check before upload, or the server's own), or
 * anything else; for a PDF (LB-32), its size, or the server could not open it (`pdf`: damaged or
 * password protected); for an SVG (decision 122.7), what its reader refused it for.
 */
export type UploadReason = 'type' | 'size' | 'pdfSize' | 'pdf' | 'error' | SvgRefusal;

/** The file in the library that is the same as one chosen, as the editor knows it. */
export type IdenticalFile = { readonly id: string; readonly filename: string };

export type UploadItem = {
  readonly key: number;
  readonly name: string;
  readonly state: UploadState;
  /** 0–100 while uploading. */
  readonly progress: number;
  readonly reason: UploadReason | null;
  /** 'identical': the file in the library that is the same. */
  readonly identical: IdenticalFile | null;
  /** 'sameName': the file in use whose name this one has. */
  readonly sameName: IdenticalFile | null;
  /** 'done': a PDF in which no text was found (MD-12). */
  readonly scanned: boolean;
};

/** How a batch ended; `asked`: files that wait for an answer about their name. */
export type BatchResult = { readonly done: number; readonly failed: number; readonly identical: number; readonly asked: number };

export type QueueSnapshot = {
  readonly items: readonly UploadItem[];
  /** The session was lost: nothing starts until `resume()`. */
  readonly signedOut: boolean;
  /** Files left out of the last `add`, beyond `MAX_BATCH`. */
  readonly dropped: number;
  /** How many files the current batch has, and how many of them have arrived (the live summary). */
  readonly progress: { readonly done: number; readonly total: number };
  /** The counts of the batch that ended last, until another starts. */
  readonly result: BatchResult | null;
};

export type UploadAnswer = 'ok' | 'auth' | 'error';
export type RegisterAnswer = { ok: true; scanned?: boolean } | { ok: false; code: string };
type Prepared = Extract<PreparedUpload, { ok: true }>;

export type UploadDeps = {
  /** The check before upload, and the file's id, name and path (editor/upload.ts `prepareUpload`). */
  prepare(file: File): PreparedUpload;
  /** The file's hash, and the file in the library with that hash; null when there is none, or it can't be told (identical.ts). */
  hash?(file: File): Promise<string | null>;
  identical?(hash: string): Promise<IdenticalFile | null>;
  /** The file in use with this file's name, of its kind; null when there is none, or it can't be told (identical.ts). */
  sameName?(prepared: Prepared, file: File): Promise<IdenticalFile | null>;
  /** A file has arrived that is to take another's place. */
  onReplace?(pair: { from: string; to: string }): void;
  /** Uploads the original; `onProgress` gets the fraction sent. */
  upload(path: string, file: File, onProgress: (fraction: number) => void): Promise<UploadAnswer>;
  /** Registers the uploaded original (`registerAssetAction`). */
  register(prepared: Prepared): Promise<RegisterAnswer>;
  onChange(snapshot: QueueSnapshot): void;
  onBatchEnd?(result: BatchResult): void;
};

type Entry = {
  key: number;
  file: File;
  state: UploadState;
  progress: number;
  reason: UploadReason | null;
  prepared: Prepared | null;
  identical: IdenticalFile | null;
  sameName: IdenticalFile | null;
  scanned: boolean;
  /** The editor has answered the question on the row: no further one. */
  anyway: boolean;
  /** The file this one is to take the place of, once it has arrived. */
  replaces: string | null;
};

const isPdfFile = (file: File) => file.type === 'application/pdf';

/** The server's refusal of a file the check before upload took (so a PDF only where the module takes them). */
const reasonOf = (code: string, file: File): UploadReason => {
  if (isPdfFile(file)) return code === 'size' ? 'pdfSize' : code === 'type' || code === 'locked' ? 'pdf' : 'error';
  return code === 'type' || code === 'size' || isSvgRefusal(code) ? code : 'error';
};

/** The call's answer, or `fallback` when it throws or rejects. */
function settled<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return call().catch(() => fallback);
  } catch {
    return Promise.resolve(fallback);
  }
}

export class UploadQueue {
  private entries: Entry[] = [];
  private nextKey = 1;
  private running = 0;
  private signedOut = false;
  private dropped = 0;
  /** The entries of the current batch (by key), including the ones that failed. */
  private batch = new Set<number>();
  /** Files of the current batch that arrived and were taken off the list before it ended: they count all the same. */
  private takenOff = 0;
  /** The files on their way, by hash: each settles once its file has arrived or not. */
  private readonly onTheWay = new Map<string, Promise<void>>();
  private result: QueueSnapshot['result'] = null;

  constructor(private readonly deps: UploadDeps) {}

  snapshot(): QueueSnapshot {
    const batch = this.entries.filter((e) => this.batch.has(e.key));
    return {
      items: this.entries.map(({ key, file, state, progress, reason, identical, sameName, scanned }) => ({ key, name: file.name, state, progress, reason, identical, sameName, scanned })),
      signedOut: this.signedOut,
      dropped: this.dropped,
      progress: { done: batch.filter((e) => e.state === 'done').length + this.takenOff, total: this.batch.size },
      result: this.result,
    };
  }

  /** Queues the files, up to `MAX_BATCH` in the current batch. A file refused by the check fails at once. */
  add(files: Iterable<File>): void {
    const all = [...files];
    const room = Math.max(0, MAX_BATCH - this.batch.size);
    this.dropped = Math.max(0, all.length - room);
    this.result = null;
    for (const file of all.slice(0, room)) {
      const entry: Entry = { key: this.nextKey++, file, state: 'waiting', progress: 0, reason: null, prepared: null, identical: null, sameName: null, scanned: false, anyway: false, replaces: null };
      this.check(entry);
      this.entries.push(entry);
      this.batch.add(entry.key);
    }
    this.changed();
    this.pump();
  }

  /** Tries a failed file again, with a new id and path. */
  retry(key: number): void {
    const entry = this.entries.find((e) => e.key === key);
    if (entry?.state === 'failed') this.again(entry);
  }

  /** Uploads a file although the library has the same one, or one of its name: the editor's answer to the question on its row. */
  uploadAnyway(key: number): void {
    const entry = this.entries.find((e) => e.key === key);
    if (entry?.state !== 'identical' && entry?.state !== 'sameName') return;
    entry.anyway = true;
    entry.identical = null;
    entry.sameName = null;
    this.again(entry);
  }

  /** Uploads a file to take the place of the one that has its name: the other answer. */
  replace(key: number): void {
    const entry = this.entries.find((e) => e.key === key);
    if (entry?.state !== 'sameName' || entry.sameName === null) return;
    entry.replaces = entry.sameName.id;
    this.uploadAnyway(key);
  }

  private again(entry: Entry): void {
    entry.state = 'waiting';
    entry.reason = null;
    entry.progress = 0;
    entry.prepared = null;
    this.check(entry);
    this.result = null;
    this.dropped = 0;
    this.batch.add(entry.key);
    this.changed();
    this.pump();
  }

  /** Takes a file that is not on its way off the list. */
  remove(key: number): void {
    const entry = this.entries.find((e) => e.key === key);
    if (!entry || entry.state === 'uploading' || entry.state === 'processing') return;
    this.entries = this.entries.filter((e) => e !== entry);
    // One that has arrived is in the library, listed or not: the batch still has it.
    if (entry.state === 'done' && this.batch.has(key)) this.takenOff += 1;
    else this.batch.delete(key);
    this.changed();
    this.pump();
  }

  /** Goes on after the editor has signed in again. */
  resume(): void {
    this.signedOut = false;
    this.changed();
    this.pump();
  }

  /** Prepares a waiting entry: a file the check refuses fails with its reason. */
  private check(entry: Entry): void {
    const prepared = this.deps.prepare(entry.file);
    if (prepared.ok) entry.prepared = prepared;
    else {
      entry.state = 'failed';
      entry.reason = prepared.reason === 'size' && isPdfFile(entry.file) ? 'pdfSize' : prepared.reason === 'size' && isSvgMime(entry.file.type) ? 'svg-size' : prepared.reason;
    }
  }

  private pump(): void {
    while (!this.signedOut && this.running < PARALLEL_UPLOADS) {
      const next = this.entries.find((e) => e.state === 'waiting');
      if (!next) break;
      this.running += 1;
      void this.send(next).finally(() => {
        this.running -= 1;
        this.pump();
      });
    }
    this.endBatchIfIdle();
  }

  private async send(entry: Entry): Promise<void> {
    if (entry.prepared === null) this.check(entry);
    const prepared = entry.prepared;
    if (prepared === null) return this.changed();
    entry.state = 'uploading';
    entry.progress = 0;
    this.changed();
    const hash = entry.anyway || !this.deps.hash ? null : await settled(() => this.deps.hash!(entry.file), null);
    if (hash === null) return this.askOrDeliver(entry, prepared);
    // A copy of a file on its way waits for it, holding its own place: the other holds one too, so it ends.
    for (let twin = this.onTheWay.get(hash); twin !== undefined; twin = this.onTheWay.get(hash)) await twin;
    let arrived = () => {};
    this.onTheWay.set(hash, new Promise((resolve) => (arrived = resolve)));
    try {
      const identical = this.deps.identical ? await settled(() => this.deps.identical!(hash), null) : null;
      if (identical !== null) {
        entry.state = 'identical';
        entry.identical = identical;
        this.changed();
      } else await this.askOrDeliver(entry, prepared);
    } finally {
      this.onTheWay.delete(hash);
      arrived();
    }
  }

  /** The question about its name, when a file in use has it and it is not answered; else the upload. */
  private async askOrDeliver(entry: Entry, prepared: Prepared): Promise<void> {
    const named = entry.anyway || !this.deps.sameName ? null : await settled(() => this.deps.sameName!(prepared, entry.file), null);
    if (named === null) return this.deliver(entry, prepared);
    entry.state = 'sameName';
    entry.sameName = named;
    this.changed();
  }

  private async deliver(entry: Entry, prepared: Prepared): Promise<void> {
    const onProgress = (fraction: number) => {
      if (entry.state !== 'uploading') return;
      entry.progress = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
      this.changed();
    };
    const uploaded = await settled<UploadAnswer>(() => this.deps.upload(prepared.path, entry.file, onProgress), 'error');
    if (uploaded !== 'ok') return this.settle(entry, uploaded === 'auth' ? 'auth' : 'error');
    entry.state = 'processing';
    this.changed();
    const registered = await settled<RegisterAnswer>(() => this.deps.register(prepared), { ok: false, code: 'error' });
    if (registered.ok) {
      entry.state = 'done';
      entry.scanned = registered.scanned === true;
      entry.progress = 100;
      this.changed();
      if (entry.replaces !== null) this.deps.onReplace?.({ from: entry.replaces, to: prepared.assetId });
    } else this.settle(entry, registered.code);
  }

  /** A failed attempt: a lost session puts the file back to wait with a fresh id, anything else fails it. */
  private settle(entry: Entry, code: string): void {
    entry.prepared = null;
    entry.progress = 0;
    if (code === 'auth') {
      entry.state = 'waiting';
      this.signedOut = true;
    } else {
      entry.state = 'failed';
      entry.reason = reasonOf(code, entry.file);
    }
    this.changed();
  }

  private endBatchIfIdle(): void {
    if (this.batch.size === 0 || this.running > 0 || this.entries.some((e) => e.state === 'waiting' && this.batch.has(e.key))) return;
    const batch = this.entries.filter((e) => this.batch.has(e.key));
    const result = { done: batch.filter((e) => e.state === 'done').length + this.takenOff, failed: batch.filter((e) => e.state === 'failed').length, identical: batch.filter((e) => e.state === 'identical').length, asked: batch.filter((e) => e.state === 'sameName').length };
    this.entries = this.entries.filter((e) => e.state !== 'done' || e.scanned);
    this.batch.clear();
    this.takenOff = 0;
    this.result = result;
    this.changed();
    this.deps.onBatchEnd?.(result);
  }

  private changed(): void {
    this.deps.onChange(this.snapshot());
  }
}
