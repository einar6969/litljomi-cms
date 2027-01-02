import 'server-only';
import { createHash } from 'node:crypto';
import type { Metadata } from 'sharp';
import { readSvg, SVG_MIME, type SvgReason } from '../../lib/svg';
import { MAX_UPLOAD_BYTES, type AcceptedMime } from '../upload';
import { readImageHeader } from './image-header';

export type ImageMetadata = { ok: true; mime: AcceptedMime; bytes: number; width: number; height: number; sha256: string };
export type ImageRejection = { ok: false; reason: 'type' | 'size' };

// sharp's names for the accepted formats (§5.6). Anything else sharp can read (GIF, SVG, HEIF,
// AVIF, TIFF, ...) or cannot read at all is refused.
const MIME_BY_FORMAT: Record<string, AcceptedMime> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const isPositiveInt = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

/**
 * The metadata of an uploaded original, derived on the server from the object's own bytes (spec
 * §5.6): the type sharp detects from the content (never the name or the client's content type),
 * the byte size, the displayed width and height (after any EXIF rotation) and the SHA-256. Only
 * the header is read (./image-header.ts, which also says which files are over its limits: they are
 * refused as files that can't be used). The size is checked first.
 */
export async function inspectImage(bytes: Uint8Array): Promise<ImageMetadata | ImageRejection> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_BYTES) return { ok: false, reason: 'size' };
  let meta: Metadata;
  try {
    meta = await readImageHeader(bytes);
  } catch {
    return { ok: false, reason: 'type' };
  }
  const mime = meta.format ? MIME_BY_FORMAT[meta.format] : undefined;
  const width = meta.autoOrient?.width ?? meta.width;
  const height = meta.autoOrient?.height ?? meta.height;
  if (!mime || !isPositiveInt(width) || !isPositiveInt(height)) return { ok: false, reason: 'type' };
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { ok: true, mime, bytes: bytes.byteLength, width, height, sha256 };
}

export type SvgMetadata = { ok: true; mime: typeof SVG_MIME; bytes: number; width: number; height: number; sha256: string };

/**
 * The metadata of an uploaded SVG (decision 122.7), derived as an image's is, by the CMS's own reader
 * (lib/svg.ts) and no library: sharp is never given one. A file outside the reader's strict subset is
 * refused with its reason. The size is the `viewBox`'s.
 */
export function inspectSvg(bytes: Uint8Array): SvgMetadata | { ok: false; reason: SvgReason } {
  const read = readSvg(bytes);
  if (!read.ok) return { ok: false, reason: read.reason };
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { ok: true, mime: SVG_MIME, bytes: bytes.byteLength, width: read.picture.width, height: read.picture.height, sha256 };
}
