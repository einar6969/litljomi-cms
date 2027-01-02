// What the worker publishes of an original (spec §5.6; S35): the picture without its metadata, made
// by lib/public-image.ts. Before a request is committed (process-request.ts), a second reader,
// sharp, has to agree that the copy is still the same picture: same format, size, orientation,
// colour space, channels and profile. Only headers are read. An original with no such copy is
// refused there, so a build, which makes the same copy again from the same bytes, never meets one.
import type { Metadata } from 'sharp';
import { readImageHeader } from '../../editor/server/image-header';
import { publicImage } from '../../lib/public-image';
import { pdfjsPages, publicPdf } from '../../lib/public-pdf';
import { publicSvg } from '../../lib/svg';

/**
 * How long the CDN and browsers may keep a public file. What every browser upload has asked for and
 * the server-side copy carried over. Short on purpose: a withdrawn file outlives its deletion by
 * this long in a cache (§5.6).
 */
export const MEDIA_CACHE_CONTROL = 'max-age=3600';

const drawnAs = (m: Metadata) =>
  JSON.stringify([m.format, m.width, m.height, m.orientation ?? 1, m.space, m.channels, m.depth, m.pages ?? 1, m.icc?.toString('base64') ?? null]);

/** Whether the original has a public copy that is the same picture. */
export async function hasPublicCopy(original: Uint8Array): Promise<boolean> {
  try {
    const copy = publicImage(original);
    return drawnAs(await readImageHeader(original)) === drawnAs(await readImageHeader(copy));
  } catch {
    return false;
  }
}

/**
 * Whether an SVG original has a public copy (decision 122.7): written anew from what the CMS's own reader
 * took, and read back by it as the same picture (`publicSvg`). No library reads either.
 */
export function hasPublicSvgCopy(original: Uint8Array): boolean {
  try {
    publicSvg(original);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a PDF original has a public copy (LB-32): pdf-lib makes it after the bounded reading, pdfjs
 * opens the copy with the number of pages pdf-lib read, and every embedded JPEG's copy is the same picture by sharp's reading, as an
 * uploaded image's is.
 */
export async function hasPublicPdfCopy(original: Uint8Array): Promise<boolean> {
  try {
    const jpegs: Uint8Array[] = [];
    const read: { pages?: number } = {};
    const copy = await publicPdf(original, jpegs, read);
    // pdfjs reads only the copy (see inspectPdf): pdf-lib's page count of the original must match.
    const pages = read.pages ?? 0;
    if (pages < 1 || (await pdfjsPages(copy)) !== pages) return false;
    for (const jpeg of jpegs) if (!(await hasPublicCopy(jpeg))) return false;
    return true;
  } catch {
    return false;
  }
}
