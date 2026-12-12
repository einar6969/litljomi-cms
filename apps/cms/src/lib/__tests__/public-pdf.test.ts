// @vitest-environment node
// The PDF checks and the public copy (lib/public-pdf.ts; LB-32). The PDFs are made here with
// pdf-lib, each carrying one thing the copy must leave out, and the copy is read back with pdf-lib
// and searched as bytes (object streams are decompressed by pdf-lib's own reader first).
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { inspectPdf, looksLikePdf, MAX_PDF_BYTES, pdfjsPages, publicPdf } from '../public-pdf';

const latin1 = (b: Uint8Array) => Buffer.from(b).toString('latin1');

/** Every string and stream of the PDF, decoded as far as pdf-lib decodes it, as one text. */
async function allText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const parts: string[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    parts.push(object.toString());
    const contents = (object as { contents?: Uint8Array }).contents;
    if (contents) parts.push(latin1(contents));
  }
  return parts.join('\n') + latin1(bytes);
}

/** A two-page PDF with every kind of thing the copy removes. */
async function loaded(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('SECRET-TITLE');
  doc.setAuthor('SECRET-AUTHOR');
  doc.setProducer('SECRET-PRODUCER');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } })
    .jpeg()
    .withExif({ IFD0: { Artist: 'SECRET-ARTIST', Copyright: 'SECRET-COPYRIGHT' } })
    .toBuffer();
  const image = await doc.embedJpg(jpeg);
  for (const n of [1, 2]) {
    const page = doc.addPage([200, 200]);
    page.drawText(`Page ${n}`, { x: 20, y: 150, size: 12, font });
    page.drawImage(image, { x: 20, y: 20, width: 40, height: 40 });
  }
  const page = doc.getPage(0);
  const ctx = doc.context;
  // Annotations: a safe address link, a JavaScript link, a file attachment.
  const safe = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'URI', URI: PDFString.of('https://example.com/a') } }));
  const js = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'JavaScript', JS: PDFString.of('app.alert("SECRET-JS-LINK")') } }));
  const bad = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'URI', URI: PDFString.of('javascript:alert(1)') } }));
  const file = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'FileAttachment', Rect: [0, 0, 10, 10], Contents: PDFString.of('SECRET-ATTACHMENT') }));
  page.node.set(PDFName.of('Annots'), ctx.obj([safe, js, bad, file]));
  page.node.set(PDFName.of('AA'), ctx.obj({ O: { S: 'JavaScript', JS: PDFString.of('SECRET-PAGE-ACTION') } }));
  // Document level: an open action, XMP, and an object nothing refers to (as an older version leaves).
  doc.catalog.set(PDFName.of('OpenAction'), ctx.obj({ S: 'JavaScript', JS: PDFString.of('SECRET-OPEN-ACTION') }));
  doc.catalog.set(PDFName.of('Metadata'), ctx.register(ctx.stream('<x:xmpmeta>SECRET-XMP</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })));
  ctx.register(ctx.obj({ Old: PDFString.of('SECRET-ORPHAN') }));
  return doc.save({ useObjectStreams: false });
}

describe('publicPdf', () => {
  it('leaves out the metadata, actions, attachments and unreferenced objects, and keeps the pages and the safe link', async () => {
    const original = await loaded();
    const before = await allText(original);
    for (const s of ['SECRET-ARTIST', 'SECRET-JS-LINK', 'SECRET-ATTACHMENT', 'SECRET-PAGE-ACTION', 'SECRET-OPEN-ACTION', 'SECRET-XMP', 'SECRET-ORPHAN']) {
      expect(before, s).toContain(s);
    }
    const source = await PDFDocument.load(original, { updateMetadata: false });
    expect([source.getTitle(), source.getAuthor(), source.getProducer()]).toEqual(['SECRET-TITLE', 'SECRET-AUTHOR', 'SECRET-PRODUCER']);
    const copy = await publicPdf(original);
    const read = await PDFDocument.load(copy, { updateMetadata: false });
    expect([read.getTitle(), read.getAuthor(), read.getProducer(), read.getCreationDate()]).toEqual([undefined, undefined, undefined, undefined]);
    const after = await allText(copy);
    for (const s of ['SECRET', 'JavaScript', 'FileAttachment', 'OpenAction', 'javascript:', 'Producer', 'CreationDate', 'Exif']) {
      expect(after, s).not.toContain(s);
    }
    expect(after).toContain('https://example.com/a');
    expect(await pdfjsPages(copy)).toBe(2);
    expect((await PDFDocument.load(copy)).getPage(0).node.Annots()?.size()).toBe(1);
  });

  it('gives the same bytes for the same input', async () => {
    const original = await loaded();
    expect(Buffer.from(await publicPdf(original)).equals(Buffer.from(await publicPdf(original)))).toBe(true);
  });

  it('refuses a password-protected PDF', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([100, 100]);
    doc.encrypt({ userPassword: 'a', ownerPassword: 'b' });
    const locked = await doc.save();
    await expect(inspectPdf(locked)).resolves.toEqual({ ok: false, reason: 'locked' });
  });
});

describe('inspectPdf', () => {
  it('takes a readable PDF: its size, hash and pages, no width or height', async () => {
    const original = await loaded();
    const r = await inspectPdf(original);
    expect(r).toMatchObject({ ok: true, mime: 'application/pdf', bytes: original.byteLength, width: null, height: null, pages: 2 });
    expect(r.ok && r.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses what is not a PDF, an empty file and one over 50 MB, before reading it', async () => {
    expect(looksLikePdf(new TextEncoder().encode('<html>%PDF-1.4'))).toBe(false);
    await expect(inspectPdf(new TextEncoder().encode('<html></html>'))).resolves.toEqual({ ok: false, reason: 'type' });
    await expect(inspectPdf(new Uint8Array())).resolves.toEqual({ ok: false, reason: 'size' });
    const big = new Uint8Array(MAX_PDF_BYTES + 1);
    big.set(new TextEncoder().encode('%PDF-1.7'));
    await expect(inspectPdf(big)).resolves.toEqual({ ok: false, reason: 'size' });
  });

  it('refuses a file with a PDF header that neither reader can open', async () => {
    await expect(inspectPdf(new TextEncoder().encode('%PDF-1.7\nnot really\n%%EOF'))).resolves.toEqual({ ok: false, reason: 'type' });
  });
});
