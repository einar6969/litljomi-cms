import 'server-only';
import { inBoundedWorker, resolvePackageFile } from './bounded-worker';

/** The text check is a courtesy: past either limit the answer is "not known", never a refusal. */
const TEXT_READ_MS = 5_000;
const TEXT_READ_BYTES = 256 * 1024 * 1024;

/**
 * Whether a PDF holds any text (MD-12, decision 116): true as soon as a page has a character that isn't
 * a space, false only when every page was read and none had, null when that isn't known (a page that
 * can't be read, or the limits reached). A scanned document has none. **It informs, and says nothing of
 * how accessible a document with text is.**
 *
 * `copy` is the public copy (`publicPdf`), never the upload itself, as for pdfjs elsewhere. Reading text
 * unpacks the pages' contents, which opening the file does not, so it is done in a worker thread with
 * limits of its own (lib/bounded-worker.ts). Nothing is drawn and no font is loaded.
 */
export async function pdfHasText(copy: Uint8Array, limit = { ms: TEXT_READ_MS, bytes: TEXT_READ_BYTES }): Promise<boolean | null> {
  // pdfjs reads in this thread's own handler, which its worker module sets when it is imported first
  // (lib/public-pdf.ts imports both by name, so that both are in the function's files).
  const code = `
    const { parentPort, workerData } = require('node:worker_threads');
    (async () => {
      await import(workerData.worker);
      const { getDocument } = await import(workerData.pdfjs);
      const doc = await getDocument({ data: workerData.copy, disableFontFace: true, useSystemFonts: false, stopAtErrors: true, verbosity: 0 }).promise;
      for (let n = 1; n <= doc.numPages; n += 1) {
        const page = await doc.getPage(n);
        const { items } = await page.getTextContent();
        if (items.some((item) => typeof item.str === 'string' && item.str.trim() !== '')) return true;
        page.cleanup();
      }
      return false;
    })().then((text) => parentPort.postMessage({ text }), () => parentPort.postMessage({ text: null }));`;
  try {
    const pdfjs = resolvePackageFile('pdfjs-dist', 'legacy/build/pdf.mjs');
    const worker = resolvePackageFile('pdfjs-dist', 'legacy/build/pdf.worker.mjs');
    return (await inBoundedWorker<{ text: boolean | null }>(code, { pdfjs, worker, copy }, limit)).text;
  } catch {
    return null;
  }
}
