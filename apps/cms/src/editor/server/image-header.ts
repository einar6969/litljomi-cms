// What sharp is given of an uploaded image, and the reading of its header (spec §5.6): the type, size
// and orientation of a JPEG, PNG or WebP. The upload, the worker and the import command read a file's
// header here; the thumbnail maker (./thumbnail-maker.ts) takes the same bytes, `readable`, in a turn
// of its own. What `readable` lets through is in ./image-structure.ts, which loads no library. Like the
// maker, this imports nothing else of the app and is not marked server-only. It loads sharp, a native
// library: import it from server code or from Node, never from a client component.
import sharp, { type Metadata } from 'sharp';
import { readable } from './image-structure';

export { MAX_IMAGE_PARTS, MAX_WEBP_PIXELS, readable } from './image-structure';

// libvips caches the operations it has run, and a cached load keeps its decoder's memory: each
// progressive JPEG a thumbnail was made of stayed held (three 100 MP ones in turn peaked at 1.75 GB).
// The server never decodes the same image twice, so the cache is off for the whole process.
sharp.cache(false);

// One header at a time on this server instance. `readable` bounds what a turn takes, so everyone waits for
// theirs and nobody is turned away. Decoding has a turn of its own (./thumbnail-maker.ts), where one may
// take seconds: an upload and a publication don't wait for those.
let lastRead: Promise<unknown> = Promise.resolve();

function inTurn<T>(read: () => Promise<T>): Promise<T> {
  const mine = lastRead.then(read);
  lastRead = mine.catch(() => undefined);
  return mine;
}

/** The header of a JPEG, PNG or WebP. Rejects for a file the server does not read (`readable`). */
export function readImageHeader(bytes: Uint8Array): Promise<Metadata> {
  return inTurn(async () => {
    const image = readable(bytes);
    if (image === null) throw new Error('not an image the server reads');
    return sharp(image).metadata();
  });
}
