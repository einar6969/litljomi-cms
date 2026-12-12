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
// The same input always gives the same output. Hostile input is bounded before it is read here
// (`boundedFirstRead`: time, heap, pages). A real file's cost grows with its size: measured on 10.9 MB
// (64 ms, ~165 MB) and on 48.9 MB of photographs (0.3 s, +230 MB), decision 90.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFString, PDFHexString, type PDFObject } from '@cantoo/pdf-lib';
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

/** Removed from every dictionary, nested ones included: XMP, application data, associated files. */
const META_KEYS = new Set(['/Metadata', '/PieceInfo', '/AF']);
/** What a page keeps (its own keys; inherited ones come from the page tree): what it draws, and its links. */
const PAGE_KEYS_KEPT = new Set(['/Type', '/Resources', '/MediaBox', '/CropBox', '/BleedBox', '/TrimBox', '/ArtBox', '/Rotate', '/Contents', '/Annots', '/Group', '/UserUnit']);
/** What an image or form XObject keeps: how it is drawn, nothing beside it. */
const XOBJECT_KEYS_KEPT = new Set([
  '/Type', '/Subtype', '/Length', '/Filter', '/DecodeParms',
  '/Width', '/Height', '/ColorSpace', '/BitsPerComponent', '/Intent', '/ImageMask', '/Mask', '/SMask', '/SMaskInData', '/Decode', '/Interpolate',
  '/FormType', '/BBox', '/Matrix', '/Resources', '/Group',
]);
/** What a resources dictionary keeps: the kinds of resource a page draws with. */
const RESOURCE_KEYS_KEPT = new Set(['/ExtGState', '/ColorSpace', '/Pattern', '/Shading', '/XObject', '/Font', '/ProcSet', '/Properties']);
/** What a font keeps: how its glyphs are drawn. */
const FONT_KEYS_KEPT = new Set([
  '/Type', '/Subtype', '/BaseFont', '/Name', '/FirstChar', '/LastChar', '/Widths', '/FontDescriptor', '/Encoding', '/ToUnicode',
  '/DescendantFonts', '/CIDSystemInfo', '/DW', '/W', '/DW2', '/W2', '/CIDToGIDMap', '/FontBBox', '/FontMatrix', '/CharProcs', '/Resources',
]);
const FONT_DESCRIPTOR_KEYS_KEPT = new Set([
  '/Type', '/FontName', '/FontFamily', '/FontStretch', '/FontWeight', '/Flags', '/FontBBox', '/ItalicAngle', '/Ascent', '/Descent', '/Leading',
  '/CapHeight', '/XHeight', '/StemV', '/StemH', '/AvgWidth', '/MaxWidth', '/MissingWidth', '/FontFile', '/FontFile2', '/FontFile3', '/CharSet',
  '/CIDSet', '/Style', '/Lang', '/FD',
]);
const EXT_G_STATE_KEYS_KEPT = new Set([
  '/Type', '/LW', '/LC', '/LJ', '/ML', '/D', '/RI', '/OP', '/op', '/OPM', '/Font', '/BG', '/BG2', '/UCR', '/UCR2', '/TR', '/TR2', '/HT', '/FL', '/SM',
  '/SA', '/BM', '/SMask', '/CA', '/ca', '/AIS', '/TK', '/UseBlackPtComp',
]);
/** What an optional-content group keeps: its name only (no creator or usage information). */
const OCG_KEYS_KEPT = new Set(['/Type', '/Name', '/Intent']);
/** A kept link's keys, each only as a direct value (a reference could carry anything). */
const LINK_ANNOT_KEYS_KEPT = new Set(['/Type', '/Subtype', '/Rect', '/Border', '/C', '/QuadPoints', '/H']);

/** The most pages a PDF may have (LB-32): far above a brochure, far below what slows the readers. */
export const MAX_PDF_PAGES = 2000;
/**
 * How long the bounded first reading may take. pdf-lib inflates every object stream when it reads a
 * file, with no limit of its own; a small file can inflate to gigabytes (about 10 s a gigabyte), or
 * hold tens of thousands of pages. A real PDF of 50 MB is read in well under a second.
 */
const FIRST_READ_MS = 8_000;
/**
 * How much more memory the process may hold during the first reading. The worker's heap limit
 * doesn't count the inflated streams' buffers, so the process's resident memory is watched and the
 * reading ended past this. A real 50 MB PDF stays well under it (about 230 MB, decision 90).
 */
const FIRST_READ_BYTES = 512 * 1024 * 1024;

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
  for (const [key, value] of a.entries()) if (LINK_ANNOT_KEYS_KEPT.has(key.toString()) && !holdsRef(value)) kept.set(key, value);
  kept.set(PDFName.of('A'), doc.context.obj({ Type: 'Action', S: 'URI', URI: PDFString.of(href) }));
  return kept;
}

/** Whether a direct value is, or holds, a reference to another object. */
function holdsRef(o: PDFObject): boolean {
  if (o instanceof PDFRef) return true;
  if (o instanceof PDFArray) return o.asArray().some(holdsRef);
  if (o instanceof PDFDict) return [...o.values()].some(holdsRef);
  return false;
}

/** Removes the metadata keys from a dictionary and every direct dictionary or array inside it. */
function stripMeta(o: PDFObject | undefined): void {
  if (o instanceof PDFArray) for (const item of o.asArray()) stripMeta(item);
  const dict = dictOf(o);
  if (!dict) return;
  for (const key of [...dict.keys()]) if (META_KEYS.has(key.toString())) dict.delete(key);
  for (const value of dict.values()) if (!(value instanceof PDFRef)) stripMeta(value);
}

/** Keeps only the listed keys of a dictionary. */
function keepOnly(dict: PDFDict, keys: ReadonlySet<string>): void {
  for (const key of [...dict.keys()]) if (!keys.has(key.toString())) dict.delete(key);
}

/** A resources dictionary, direct or referenced, reduced to the kinds of resource. */
function keepResources(doc: PDFDocument, resources: PDFObject | undefined): void {
  const dict = dictOf(resources instanceof PDFRef ? doc.context.lookup(resources) : resources);
  if (dict) keepOnly(dict, RESOURCE_KEYS_KEPT);
}

/** The keys a dictionary keeps by what it is, or null when it is none of those. */
function keptKeysOf(dict: PDFDict): ReadonlySet<string> | null {
  const type = dict.get(PDFName.of('Type'))?.toString();
  const subtype = dict.get(PDFName.of('Subtype'))?.toString();
  if (type === '/XObject' || subtype === '/Image' || subtype === '/Form') return XOBJECT_KEYS_KEPT;
  if (type === '/Font') return FONT_KEYS_KEPT;
  if (type === '/FontDescriptor') return FONT_DESCRIPTOR_KEYS_KEPT;
  if (type === '/ExtGState') return EXT_G_STATE_KEYS_KEPT;
  if (type === '/OCG') return OCG_KEYS_KEPT;
  return null;
}

/**
 * pdf-lib's ES module entry, as a file URL, for the worker thread: the build the server imports, so
 * the one in the function's files (Vercel's file trace keeps the ES build only: a `require.resolve`,
 * which looks for the CommonJS entry, fails there). Looked for under `node_modules` in the working
 * directory and each folder above it, as a package folder or in pnpm's store, where the trace puts it.
 */
function resolvePdfLib(): string {
  const entry = join('@cantoo', 'pdf-lib', 'es', 'index.js');
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    const direct = join(dir, 'node_modules', entry);
    if (existsSync(direct)) return pathToFileURL(realpathSync(direct)).href;
    const store = join(dir, 'node_modules', '.pnpm');
    if (existsSync(store)) {
      for (const name of readdirSync(store)) {
        if (!name.startsWith('@cantoo+pdf-lib@')) continue;
        const stored = join(store, name, 'node_modules', entry);
        if (existsSync(stored)) return pathToFileURL(stored).href;
      }
    }
    if (dirname(dir) === dir) break;
  }
  throw new Error('pdf-lib not found');
}

/** Thrown when the bounded first reading runs out of time, or finds too many pages. */
export class PdfOverBudget extends Error {}

/**
 * The first reading, bounded: pdf-lib reads the file in a worker thread of its own, which is ended
 * after FIRST_READ_MS or once the process holds FIRST_READ_BYTES more memory (and has a heap limit
 * of its own); a file with more than MAX_PDF_PAGES pages is refused.
 * Only a file that passes is read in this thread. The thread loads pdf-lib from node_modules (a
 * server external package, next.config.ts); if it can't start, the PDF is refused (fail closed).
 */
async function boundedFirstRead(bytes: Uint8Array): Promise<number> {
  const pdfLib = resolvePdfLib();
  const code = `
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.pdfLib).then(({ PDFDocument }) => PDFDocument.load(workerData.bytes, { updateMetadata: false, throwOnInvalidObject: false })).then(
      (doc) => parentPort.postMessage({ ok: true, pages: doc.getPageCount(), encrypted: doc.isEncrypted }),
      (error) => parentPort.postMessage({ ok: false, name: error && error.constructor && error.constructor.name }),
    );`;
  const result = await new Promise<{ ok: boolean; pages?: number; encrypted?: boolean; name?: string }>((resolve, reject) => {
    const worker = new Worker(code, { eval: true, workerData: { pdfLib, bytes }, resourceLimits: { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64 } });
    // The process's resident memory: a worker's buffers count in it (not in this thread's figures).
    const baseline = process.memoryUsage.rss();
    const stop = (why: string) => {
      clearTimeout(timer);
      clearInterval(watch);
      void worker.terminate();
      reject(new PdfOverBudget(why));
    };
    const timer = setTimeout(() => stop('time'), FIRST_READ_MS);
    const watch = setInterval(() => {
      if (process.memoryUsage.rss() - baseline > FIRST_READ_BYTES) stop('memory');
    }, 20);
    worker.once('message', (m) => {
      clearInterval(watch);
      clearTimeout(timer);
      void worker.terminate();
      resolve(m);
    });
    worker.once('error', (e) => {
      clearInterval(watch);
      clearTimeout(timer);
      reject(e);
    });
    worker.once('exit', () => {
      clearInterval(watch);
      clearTimeout(timer);
      reject(new PdfOverBudget('exit'));
    });
  });
  if (!result.ok && result.name === 'EncryptedPDFError') throw new LockedPdf('encrypted');
  if (!result.ok) throw new Error('unreadable');
  if (result.encrypted) throw new LockedPdf('encrypted');
  if ((result.pages ?? 0) > MAX_PDF_PAGES) throw new PdfOverBudget('pages');
  return result.pages ?? 0;
}

/**
 * The public copy of a PDF (see the top of this file). Throws `LockedPdf` for an encrypted file,
 * and any other error for a file pdf-lib can't read or rewrite; then nothing is published. When
 * `jpegs` is given, each embedded JPEG's original bytes are pushed to it, for the worker's check that
 * its copy is the same picture.
 */
export async function publicPdf(bytes: Uint8Array, jpegs?: Uint8Array[], read?: { pages?: number }): Promise<Uint8Array> {
  if (!looksLikePdf(bytes)) throw new Error('not a PDF');
  const pages = await boundedFirstRead(bytes);
  if (read) read.pages = pages;
  let input: PDFDocument;
  try {
    input = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  } catch (error) {
    if ((error as Error)?.name === 'EncryptedPDFError') throw new LockedPdf('encrypted');
    throw error;
  }
  if (input.isEncrypted) throw new LockedPdf('encrypted');

  // 1. Metadata on every object and every dictionary inside it; images and forms keep only how they
  //    are drawn; JPEG images through publicImage.
  for (const [ref, object] of input.context.enumerateIndirectObjects()) {
    const dict = dictOf(object);
    if (!dict) continue;
    stripMeta(object);
    const kept = keptKeysOf(dict);
    if (kept !== null && (kept !== XOBJECT_KEYS_KEPT || object instanceof PDFRawStream)) keepOnly(dict, kept);
    if (kept === XOBJECT_KEYS_KEPT || kept === FONT_KEYS_KEPT) keepResources(input, dict.get(PDFName.of('Resources')));
    if (object instanceof PDFRawStream && dict.get(PDFName.of('Filter'))?.toString() === '/DCTDecode') {
      jpegs?.push(object.contents);
      input.context.assign(ref, PDFRawStream.of(dict, publicImage(object.contents)));
    }
  }

  // 2. Each page keeps only what it draws (no actions, thumbnail, associated files or keys of its
  //    own) and safe address links.
  for (const page of input.getPages()) {
    keepOnly(page.node, PAGE_KEYS_KEPT);
    keepResources(input, page.node.Resources());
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
/**
 * pdfjs, with its worker module loaded first: in Node pdfjs reads in this thread with the module's
 * handler (`globalThis.pdfjsWorker`), and would otherwise import the module itself at run time, which
 * Vercel's file trace doesn't see and so doesn't ship. Imported by name here, it is traced.
 */
const loadPdfJs = () =>
  (pdfjs ??= import('pdfjs-dist/legacy/build/pdf.worker.mjs').then(() => import('pdfjs-dist/legacy/build/pdf.mjs')));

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
    if (error instanceof PasswordException) return 'locked';
    // Name and message only, no content of the file: a reader that can't start shows here.
    console.error('pdf: pdfjs could not open the file', (error as Error)?.name, (error as Error)?.message);
    return null;
  } finally {
    await task.destroy();
  }
}

/**
 * A PDF upload's metadata, derived from its own bytes on the server (spec §5.6), or why it is
 * refused: the size first, then the header, then the public copy (after the bounded first
 * reading: time, memory and pages), then pdfjs, which must open the copy with the number of pages
 * pdf-lib read in the original. So a PDF
 * that is taken can be published.
 */
export async function inspectPdf(bytes: Uint8Array): Promise<PdfMetadata | PdfRejection> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PDF_BYTES) return { ok: false, reason: 'size' };
  if (!looksLikePdf(bytes)) return { ok: false, reason: 'type' };
  // The copy first: its bounded first reading is the only unbounded-input step, and pdfjs reads only
  // a file that passed it.
  let copy: Uint8Array;
  const read: { pages?: number } = {};
  try {
    copy = await publicPdf(bytes, undefined, read);
  } catch (error) {
    // A refusal for the file's own sake is silent; anything else (the reading could not start) is
    // logged with its name and message (no content of the file), so a refusal of every PDF is seen.
    if (!(error instanceof LockedPdf) && !(error instanceof PdfOverBudget) && (error as Error)?.message !== 'unreadable') {
      console.error('pdf: first reading failed', (error as Error)?.name, (error as Error)?.message);
    }
    return { ok: false, reason: error instanceof LockedPdf ? 'locked' : 'type' };
  }
  // pdfjs reads only the copy, which pdf-lib wrote after the bounded reading: the original is never
  // read outside that bound (pdfjs follows cross-reference streams pdf-lib's reading never meets).
  const pages = read.pages ?? 0;
  if (pages < 1 || (await pdfjsPages(copy)) !== pages) return { ok: false, reason: 'type' };
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { ok: true, mime: PDF_MIME, bytes: bytes.byteLength, width: null, height: null, sha256, pages };
}
