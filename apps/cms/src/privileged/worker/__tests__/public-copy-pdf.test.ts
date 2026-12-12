// @vitest-environment node
// The worker's check of a PDF original before the commit (LB-32): the copy is made, both readers
// open it with the same pages, and its JPEGs are the same pictures by sharp's reading.
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { PDFDocument } from '@cantoo/pdf-lib';
import { hasPublicPdfCopy } from '../public-copy';

async function withJpeg(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).jpeg().withExif({ IFD0: { Artist: 'x' } }).toBuffer();
  doc.addPage([100, 100]).drawImage(await doc.embedJpg(jpeg), { x: 0, y: 0, width: 50, height: 50 });
  return doc.save();
}

describe('hasPublicPdfCopy', () => {
  it('passes a readable PDF with a JPEG', async () => {
    expect(await hasPublicPdfCopy(await withJpeg())).toBe(true);
  });

  it('fails a locked PDF and bytes that are not a PDF', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([100, 100]);
    doc.encrypt({ userPassword: 'a', ownerPassword: 'b' });
    expect(await hasPublicPdfCopy(await doc.save())).toBe(false);
    expect(await hasPublicPdfCopy(new TextEncoder().encode('%PDF-1.7 broken'))).toBe(false);
  });
});
