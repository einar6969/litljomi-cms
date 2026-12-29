// @vitest-environment node
// Whether a PDF holds text (lib/pdf-text.ts; MD-12), read from the public copy as the upload does.
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { pdfHasText } from '../pdf-text';
import { inspectPdf } from '../public-pdf';

/** A PDF whose pages are a scan's (a picture alone), but those with a text. */
async function copyOf(pages: (string | null)[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const image = await doc.embedJpg(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#eee' } }).jpeg().toBuffer());
  for (const text of pages) {
    const page = doc.addPage([200, 200]);
    page.drawImage(image, { x: 0, y: 0, width: 200, height: 200 });
    if (text !== null) page.drawText(text, { x: 20, y: 100, size: 12, font });
  }
  const kept: { copy?: Uint8Array } = {};
  expect(await inspectPdf(await doc.save(), kept)).toMatchObject({ pages: pages.length });
  return kept.copy!;
}

describe('pdfHasText', () => {
  it('finds text on any page', async () => {
    await expect(pdfHasText(await copyOf([null, null, 'Fundargerd']))).resolves.toBe(true);
  });
  it('says none only when every page has none; spaces are none', async () => {
    await expect(pdfHasText(await copyOf([null, '   ']))).resolves.toBe(false);
  });
  it('answers that it is not known for a file it cannot read, or past its limit', async () => {
    await expect(pdfHasText(new TextEncoder().encode('%PDF-1.4 nothing'))).resolves.toBeNull();
    await expect(pdfHasText(await copyOf([null]), { ms: 1, bytes: 256 * 1024 * 1024 })).resolves.toBeNull();
  });
});
