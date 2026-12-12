// PDF documents (spec §5.6; LB-32, Einar's decision of 2026-12-12): what the CMS server checks when
// a PDF is uploaded, and the public copy the worker publishes. No PDF parsing of our own: pdf-lib
// (the maintained fork `@cantoo/pdf-lib`, MIT) reads and writes, pdfjs (Mozilla's `pdfjs-dist`,
// Apache-2.0) is the second, independent reader. The one byte-level step, an embedded JPEG's
// metadata, is the images' own `publicImage`.
//
// The public copy:
//   1. Every object's `/Metadata` (XMP) and `/PieceInfo` (application private data) is removed, and
//      every JPEG image (a stream whose only filter is DCTDecode) loses its EXIF, GPS, XMP, IPTC and
//      comments through `publicImage`, with nothing compressed again. A JPEG it can't follow fails
//      the copy, so the file is refused (fail closed).
//   2. Each page loses its actions (`/AA`) and thumbnail (`/Thumb`); of its annotations only links
//      to an `https:`, `http:` or `mailto:` address that passes the Hub's link rule are kept, without
//      further actions. Form fields, comments, attachments, media and internal links are dropped.
//   3. The pages are copied into a new document: only what they draw comes along. The document's
//      information dictionary and XMP, earlier versions kept in the file (incremental updates),
//      document-level JavaScript and open actions, attachments, forms, bookmarks and signatures are
//      left behind. The output has no producer or dates of its own (`updateMetadata: false`).
//
// What it does not remove (documented, decision of 2026-12-12): metadata inside images that are not
// JPEG and inside fonts, the colour profiles, and data hidden on purpose in what a page draws.
//
// The same input always gives the same output. Work and memory grow with the file: about 15 times
// its size at the peak, measured on 10.9 MB (64 ms, ~165 MB) and on the 50 MB limit (see the tests).
import { createHash } from 'node:crypto';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString, PDFHexString, type PDFObject } from '@cantoo/pdf-lib';
import { canonicalHref } from '@litljomi/rich-text';
import { publicImage } from './public-image';

/** The largest PDF the library takes (decision D3, 2026-12-12): the Storage bucket's limit too. */
export const MAX_PDF_BYTES = 52_428_800;

export const PDF_MIME = 'application/pdf';

/** A PDF's metadata as the CMS records it: no width or height. */
export type PdfMetadata = { ok: true; mime: typeof PDF_MIME; bytes: number; width: null; height: null; sha256: string; pages: number };
/** `type`: not a PDF the readers agree on; `size`: empty or over the limit; `locked`: password protected. */
export type PdfRejection = { ok: false; reason: 'type' | 'size' | 'locked' };

/** A PDF starts with its header; one that doesn't (or is something else named .pdf) is refused. */
export const looksLikePdf = (bytes: Uint8Array): boolean =>
  bytes.byteLength >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d; // %PDF-

/** The file is password protected, or otherwise encrypted: it can't be rewritten. */
export class LockedPdf extends Error {}

const META_KEYS = [PDFName.of('Metadata'), PDFName.of('PieceInfo')];
const PAGE_KEYS = [PDFName.of('AA'), PDFName.of('Thumb')];
const LINK_ANNOT_KEYS_KEPT = new Set(['/Type', '/Subtype', '/Rect', '/Border', '/BS', '/C', '/QuadPoints', '/H', '/A']);

const dictOf = (o: PDFObject | undefined): PDFDict | undefined =>
  o instanceof PDFDict ? o : o instanceof PDFRawStream ? o.dict : undefined;

/** A string object's text, or undefined. */
const textOf = (o: PDFObject | undefined): string | undefined =>
  o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : undefined;

/**
 * A link annotation reduced to its rectangle, appearance keys and a URI action whose address passes
 * the Hub's link rule (an absolute https:, http: or mailto: address); null for anything else.
 */
function safeLink(doc: PDFDocument, annot: PDFObject): PDFDict | null {
  const a = dictOf(annot instanceof PDFDict ? annot : doc.context.lookup(annot as never));
  if (!a || a.get(PDFName.of('Subtype'))?.toString() !== '/Link') return null;
  const action = dictOf(doc.context.lookup(a.get(PDFName.of('A')) as never));
  if (!action || action.get(PDFName.of('S'))?.toString() !== '/URI') return null;
  const uri = textOf(doc.context.lookup(action.get(PDFName.of('URI')) as never));
  const href = uri === undefined ? null : canonicalHref(uri);
  if (href === null || href.startsWith('/')) return null;
  const kept = doc.context.obj({});
  for (const [key, value] of a.entries()) if (LINK_ANNOT_KEYS_KEPT.has(key.toString()) && key.toString() !== '/A') kept.set(key, value);
  kept.set(PDFName.of('A'), doc.context.obj({ Type: 'Action', S: 'URI', URI: PDFString.of(href) }));
  return kept;
}

/**
 * The public copy of a PDF (see the top of this file). Throws `LockedPdf` for an encrypted file,
 * and any other error for a file pdf-lib can't read or rewrite; then nothing is published. When
 * `jpegs` is given, each embedded JPEG's original bytes are pushed to it, for the worker's check that
 * its copy is the same picture.
 */
export async function publicPdf(bytes: Uint8Array, jpegs?: Uint8Array[]): Promise<Uint8Array> {
  if (!looksLikePdf(bytes)) throw new Error('not a PDF');
  let input: PDFDocument;
  try {
    input = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  } catch (error) {
    if ((error as Error)?.name === 'EncryptedPDFError') throw new LockedPdf('encrypted');
    throw error;
  }
  if (input.isEncrypted) throw new LockedPdf('encrypted');

  // 1. Metadata on every object; JPEG images through publicImage.
  for (const [ref, object] of input.context.enumerateIndirectObjects()) {
    const dict = dictOf(object);
    if (!dict) continue;
    for (const key of META_KEYS) dict.delete(key);
    if (object instanceof PDFRawStream && dict.get(PDFName.of('Filter'))?.toString() === '/DCTDecode') {
      jpegs?.push(object.contents);
      input.context.assign(ref, PDFRawStream.of(dict, publicImage(object.contents)));
    }
  }

  // 2. Each page: no actions or thumbnail; safe address links only.
  for (const page of input.getPages()) {
    for (const key of PAGE_KEYS) page.node.delete(key);
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) continue;
    const links = annots.asArray().flatMap((a) => safeLink(input, a) ?? []);
    if (links.length === 0) page.node.delete(PDFName.of('Annots'));
    else page.node.set(PDFName.of('Annots'), input.context.obj(links.map((l) => input.context.register(l))));
  }

  // 3. The pages, and what they draw, in a new document.
  const output = await PDFDocument.create({ updateMetadata: false });
  for (const page of await output.copyPages(input, input.getPageIndices())) output.addPage(page);
  return await output.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
}

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjs: Promise<PdfJs> | null = null;
const loadPdfJs = () => (pdfjs ??= import('pdfjs-dist/legacy/build/pdf.mjs'));

/**
 * The page count pdfjs reads, the second reader: null when it can't open the file; `locked` when
 * the file needs a password. Nothing is drawn, no font is loaded and no script runs (pdfjs runs none outside a viewer).
 */
export async function pdfjsPages(bytes: Uint8Array): Promise<number | 'locked' | null> {
  const { getDocument, PasswordException } = await loadPdfJs();
  const task = getDocument({
    data: bytes.slice(),
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: true,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    return doc.numPages;
  } catch (error) {
    return error instanceof PasswordException ? 'locked' : null;
  } finally {
    await task.destroy();
  }
}

/**
 * A PDF upload's metadata, derived from its own bytes on the server (spec §5.6), or why it is
 * refused: the size first, then the header, then both readers: pdfjs must open the original, the
 * public copy must be made, and pdfjs must open the copy with the same number of pages. So a PDF
 * that is taken can be published.
 */
export async function inspectPdf(bytes: Uint8Array): Promise<PdfMetadata | PdfRejection> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PDF_BYTES) return { ok: false, reason: 'size' };
  if (!looksLikePdf(bytes)) return { ok: false, reason: 'type' };
  const pages = await pdfjsPages(bytes);
  if (pages === 'locked') return { ok: false, reason: 'locked' };
  if (pages === null || pages < 1) return { ok: false, reason: 'type' };
  let copy: Uint8Array;
  try {
    copy = await publicPdf(bytes);
  } catch (error) {
    return { ok: false, reason: error instanceof LockedPdf ? 'locked' : 'type' };
  }
  if ((await pdfjsPages(copy)) !== pages) return { ok: false, reason: 'type' };
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { ok: true, mime: PDF_MIME, bytes: bytes.byteLength, width: null, height: null, sha256, pages };
}
