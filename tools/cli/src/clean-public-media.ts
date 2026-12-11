// `clean-public-media`: takes the metadata out of a tenant's files that were published before the
// worker did it (S35; docs/operations.md section 11). Run by Einar only, against production with his
// approval; the tests run it against a fake, and tests/integration against the local stack.
//
// For every file under `media-public/{tenant}/`: download it, make its public copy with the very
// code the worker uses (apps/cms/src/lib/public-image.ts), and, if they differ, put the copy in its
// place, at the same address. Without --apply it writes nothing and says what it would do.
//
// - A file is replaced only if its pixels, decoded before and after, are the same.
// - It never brings back a file that was withdrawn. Storage's update creates an object that is
//   gone, so a file deleted between the download and the update would return, with nothing left to
//   delete it. So only files the tenant's CURRENT release shows as an image are replaced: those the
//   release refers to, not an address an editor typed into a link. Retention deletes a
//   file no sooner than an hour after the second release that no longer needs it (§7.2), so a file
//   named by the release read at most RELEASE_AGE_MS ago cannot be deleted while it is replaced.
//   A file outside the current release is inspected and reported, never written: it belongs to the
//   previous release and leaves public storage by itself, or it is an orphan to look at.
// - Publishing goes on meanwhile. A build writes only files that aren't public yet, and for the same
//   original it writes the same bytes.
// - It can be stopped and run again at any time: a clean file is recognised and left alone.
// - The object keeps its type and its cache setting. The private original is never read or written.
//
// Keys and output follow ./hosted.ts. Output is paths, sizes and counts, never what a file said.
import { randomUUID } from 'node:crypto';
import { publicImage, UnreadableImage } from '../../../apps/cms/src/lib/public-image.ts';
import { Failure, UsageError, guardedFetch, parseArgs, readTarget, redactAll, requiredFlag, type ArgSpec, type FetchFn, type HttpRequest, type Target } from './hosted.ts';

export interface CleanPublicMediaDeps {
  fetch: FetchFn;
  /** The env file's text. */
  readTextFile: (path: string) => Promise<string>;
  /** Whether two image files decode to the same pixels, turned the same way, in the same colour profile. */
  samePixels: (a: Uint8Array, b: Uint8Array) => Promise<boolean>;
  now: () => number;
}

export interface CleanPublicMediaIo {
  log: (line: string) => void;
  error: (line: string) => void;
}

export const CLEAN_PUBLIC_MEDIA_USAGE =
  'usage: clean-public-media --tenant <slug> [--apply yes] (--expect-ref <ref> | --local) [--env-file=<absolute path>]';

const SPEC: ArgSpec = { positionals: 0, flags: ['--tenant', '--apply'], local: true };
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BUCKET = 'media-public';
const PAGE = 100;
/** The current release is read again when it was read longer ago than this; far below retention's hour. */
export const RELEASE_AGE_MS = 5 * 60_000;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

type Item = { path: string; type: string; cacheControl: string };

class Storage {
  constructor(
    private readonly target: Target,
    private readonly fetchFn: FetchFn,
    private readonly secrets: readonly string[],
  ) {}

  private async send(what: string, req: Omit<HttpRequest, 'headers'> & { headers?: Record<string, string> }) {
    const result = await guardedFetch(this.fetchFn, this.target.origin, this.secrets, {
      ...req,
      headers: { apikey: this.target.key, Authorization: `Bearer ${this.target.key}`, ...req.headers },
    });
    if (result.kind === 'network' || !result.ok) throw new Failure(`FAILED: ${what}: ${result.detail}`);
    return result;
  }

  private static path = (path: string) => path.split('/').map(encodeURIComponent).join('/');

  async list(prefix: string): Promise<Array<{ name: string; id: unknown; metadata: unknown }>> {
    const all: Array<{ name: string; id: unknown; metadata: unknown }> = [];
    for (;;) {
      const { body } = await this.send(`listing ${prefix}`, {
        method: 'POST',
        path: `/storage/v1/object/list/${BUCKET}`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix, limit: PAGE, offset: all.length, sortBy: { column: 'name', order: 'asc' } }),
      });
      if (!Array.isArray(body) || !body.every((x) => typeof (x as { name?: unknown } | null)?.name === 'string')) throw new Failure(`FAILED: listing ${prefix}: unexpected response`);
      all.push(...(body as typeof all));
      if (body.length < PAGE) return all;
    }
  }

  /** The object's bytes as they are stored now: the query makes it an address no cache has seen. */
  async read(bucket: string, path: string): Promise<Uint8Array> {
    return (await this.send(`reading ${path}`, { method: 'GET', path: `/storage/v1/object/authenticated/${bucket}/${Storage.path(path)}?cacheNonce=${randomUUID()}` })).bytes;
  }

  async replace(item: Item, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    await this.send(`replacing ${item.path}`, {
      method: 'PUT',
      path: `/storage/v1/object/${BUCKET}/${Storage.path(item.path)}`,
      headers: { 'Content-Type': item.type, 'cache-control': item.cacheControl },
      body: bytes,
    });
  }
}

/** Every object under the tenant's folder: `{slug}/{asset}/{filename}`, and anything lying beside them. */
async function listAll(storage: Storage, slug: string): Promise<Item[]> {
  const items: Item[] = [];
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const entry of await storage.list(`${folder}/`)) {
      const path = `${folder}/${entry.name}`;
      if (entry.id === null) {
        if (depth > 4) throw new Failure(`FAILED: ${path}: folders deeper than any the platform makes`);
        await walk(path, depth + 1);
        continue;
      }
      const metadata = (entry.metadata ?? {}) as { mimetype?: unknown; cacheControl?: unknown };
      items.push({
        path,
        type: typeof metadata.mimetype === 'string' ? metadata.mimetype : '',
        cacheControl: typeof metadata.cacheControl === 'string' && metadata.cacheControl !== '' ? metadata.cacheControl : 'max-age=3600',
      });
    }
  };
  await walk(slug, 0);
  return items;
}

/**
 * The tenant's current release: its number and the paths of the public files it refers to, which are
 * the ones retention keeps. Two shapes carry one: a delivered image (its own id beside its address)
 * and an image node in rich text, whose address the build writes. Any other string, a link's `href`
 * above all, may hold the address of a file nothing protects.
 */
async function currentRelease(storage: Storage, origin: string, slug: string): Promise<{ number: number; names: Set<string> }> {
  const json = async (path: string) => {
    try {
      return JSON.parse(new TextDecoder().decode(await storage.read('delivery', path))) as Record<string, unknown>;
    } catch (e) {
      if (e instanceof Failure) throw e;
      throw new Failure(`FAILED: ${path} is not JSON`);
    }
  };
  const pointer = await json(`${slug}/current.json`);
  const number = pointer.release;
  if (pointer.tenant !== slug || typeof number !== 'number' || !Number.isSafeInteger(number)) throw new Failure(`FAILED: ${slug}/current.json is not this tenant's pointer`);
  const bundle = await json(`${slug}/releases/${number}.json`);
  if (bundle.tenant !== slug || bundle.release !== number) throw new Failure(`FAILED: release ${number} is not this tenant's bundle`);
  const prefix = `${origin}/storage/v1/object/public/${BUCKET}/`;
  const names = new Set<string>();
  const add = (url: unknown, id?: unknown): void => {
    if (typeof url !== 'string' || !url.startsWith(prefix)) return;
    let path: string[];
    try {
      path = url.slice(prefix.length).split('/').map(decodeURIComponent);
    } catch {
      return; // not an address the build writes
    }
    if (path.length === 3 && path[0] === slug && (id === undefined || id === path[1])) names.add(path.join('/'));
  };
  const visit = (value: unknown): void => {
    if (value === null || typeof value !== 'object') return;
    const { id, mime, url, type, attrs } = value as Record<string, unknown>;
    if (typeof id === 'string' && typeof mime === 'string') add(url, id);
    if (type === 'image' && attrs !== null && typeof attrs === 'object') add((attrs as { src?: unknown }).src);
    for (const inner of Object.values(value)) visit(inner);
  };
  visit(bundle.entries);
  return { number, names };
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

async function clean(storage: Storage, target: Target, slug: string, apply: boolean, io: CleanPublicMediaIo, deps: CleanPublicMediaDeps): Promise<number> {
  let release = await currentRelease(storage, target.origin, slug);
  let readAt = deps.now();
  const items = await listAll(storage, slug);
  io.log(`${slug}: release ${release.number} names ${release.names.size} files; public storage holds ${items.length}`);

  const count = { clean: 0, changed: 0, failed: 0, outside: 0 };
  for (const item of items) {
    const leave = (why: string) => {
      count.failed += 1;
      io.error(`LEFT ALONE ${item.path}: ${why}`);
    };
    try {
      const before = await storage.read(BUCKET, item.path);
      let after: Uint8Array<ArrayBuffer>;
      try {
        after = publicImage(before);
      } catch (e) {
        if (!(e instanceof UnreadableImage)) throw e;
        if (release.names.has(item.path)) leave(e.message);
        else {
          count.outside += 1;
          io.log(`outside the release ${item.path}: ${before.length} bytes, not an image`);
        }
        continue;
      }
      const dirty = !sameBytes(before, after);
      if (dirty && deps.now() - readAt > RELEASE_AGE_MS) {
        release = await currentRelease(storage, target.origin, slug);
        readAt = deps.now();
      }
      if (!release.names.has(item.path)) {
        count.outside += 1;
        io.log(`outside the release ${item.path}: ${dirty ? 'holds metadata' : 'clean'}`);
        continue;
      }
      if (!dirty) {
        count.clean += 1;
        continue;
      }
      if (!IMAGE_TYPES.has(item.type)) {
        leave(`stored as ${JSON.stringify(item.type)}`);
        continue;
      }
      if (!(await deps.samePixels(before, after))) {
        leave('its picture would change');
        continue;
      }
      if (apply) {
        // samePixels can take a while on a large file; the release must still be a recent one.
        if (deps.now() - readAt > RELEASE_AGE_MS * 2) {
          leave('took too long to compare; run the command again');
          continue;
        }
        await storage.replace(item, after);
        if (!sameBytes(await storage.read(BUCKET, item.path), after)) {
          leave('reads back as something else');
          continue;
        }
      }
      count.changed += 1;
      io.log(`${apply ? 'cleaned' : 'would clean'} ${item.path}: ${before.length} -> ${after.length} bytes`);
    } catch (e) {
      // One file never stops the others. An unexpected error is named by its kind only.
      leave(e instanceof Failure ? e.message : `could not be compared (${e instanceof Error ? e.name : 'unknown error'})`);
    }
  }
  io.log(`${slug}: ${count.clean} already clean, ${count.changed} ${apply ? 'cleaned' : 'to clean'}, ${count.outside} outside the release, ${count.failed} left alone`);
  if (!apply && count.changed > 0) io.log('nothing was written; --apply yes replaces them');
  return count.failed === 0 ? 0 : 1;
}

/** Runs `clean-public-media ...`; returns the exit code (0 done, 1 refused, failed or a file left alone, 2 usage). */
export async function runCleanPublicMedia(args: string[], io: CleanPublicMediaIo, deps: CleanPublicMediaDeps): Promise<number> {
  const secrets: string[] = [];
  const out: CleanPublicMediaIo = { log: (line) => io.log(redactAll(line, secrets)), error: (line) => io.error(redactAll(line, secrets)) };
  try {
    const parsed = parseArgs(args, SPEC);
    const slug = requiredFlag(parsed, '--tenant', SLUG_RE);
    const apply = parsed.flags.has('--apply') && requiredFlag(parsed, '--apply', /^yes$/) === 'yes';
    const target = await readTarget(parsed, deps.readTextFile);
    secrets.push(target.key);
    out.log(`target: ${target.local ? `${new URL(target.origin).host} (local stack)` : `${target.ref}.supabase.co`}${apply ? '' : ' (dry run)'}`);
    return await clean(new Storage(target, deps.fetch, secrets), target, slug, apply, out, deps);
  } catch (e) {
    if (e instanceof UsageError) {
      out.error(`clean-public-media: ${e.message}`);
      out.error(CLEAN_PUBLIC_MEDIA_USAGE);
      return 2;
    }
    if (e instanceof Failure) {
      out.error(e.message);
      return 1;
    }
    throw e;
  }
}
