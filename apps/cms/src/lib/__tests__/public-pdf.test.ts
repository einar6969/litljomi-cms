// @vitest-environment node
// The PDF checks and the public copy (lib/public-pdf.ts; LB-32). The PDFs are made here with
// pdf-lib, each carrying one thing the copy must leave out, and the copy is read back with pdf-lib
// and searched as bytes (object streams are decompressed by pdf-lib's own reader first).
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { inspectPdf, looksLikePdf, MAX_PDF_BYTES, MAX_PDF_PAGES, pdfjsPages, publicPdf } from '../public-pdf';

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

/** A PDF whose one object stream inflates to `mb` megabytes (the security review's probe). */
async function bomb(mb: number): Promise<Uint8Array> {
  const { createDeflate } = await import('node:zlib');
  const d = createDeflate({ level: 1 });
  const chunks: Buffer[] = [];
  d.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise((r) => d.on('end', r));
  d.write(Buffer.from('7 0 << /X 1 >>'));
  const block = Buffer.alloc(1024 * 1024, 0x20);
  for (let i = 0; i < mb; i++) if (!d.write(block)) await new Promise((r) => d.once('drain', r));
  d.end();
  await done;
  const comp = Buffer.concat(chunks);
  let buf = Buffer.from('%PDF-1.7\n');
  const offs: number[] = [];
  const add = (n: number, s: Buffer) => {
    offs[n] = buf.length;
    buf = Buffer.concat([buf, s]);
  };
  add(1, Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'));
  add(2, Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'));
  add(3, Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>\nendobj\n'));
  add(4, Buffer.concat([Buffer.from(`4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${comp.length} >>\nstream\n`), comp, Buffer.from('\nendstream\nendobj\n')]));
  const xref = buf.length;
  let x = 'xref\n0 5\n0000000000 65535 f \n';
  for (let n = 1; n <= 4; n++) x += String(offs[n]).padStart(10, '0') + ' 00000 n \n';
  x += `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.concat([buf, Buffer.from(x)]));
}

describe('bounds on hostile input (security review of #161)', () => {
  it('refuses a small file that inflates to gigabytes, within the first reading\'s time, before this thread reads it', { timeout: 60_000 }, async () => {
    const input = await bomb(2048);
    expect(input.byteLength).toBeLessThan(10_000_000);
    const started = performance.now();
    await expect(inspectPdf(input)).resolves.toEqual({ ok: false, reason: 'type' });
    expect(performance.now() - started).toBeLessThan(12_000);
  });

  it('refuses more than 2,000 pages', { timeout: 60_000 }, async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < MAX_PDF_PAGES + 1; i++) doc.addPage([10, 10]);
    await expect(inspectPdf(await doc.save())).resolves.toEqual({ ok: false, reason: 'type' });
  });

  it('leaves out associated files, nested XMP, an XObject\'s own keys, references from kept links and custom page keys', async () => {
    const doc = await PDFDocument.create();
    doc.setTitle('SECRET-TITLE');
    const page = doc.addPage([200, 200]);
    const ctx = doc.context;
    const ef = ctx.register(ctx.stream('SECRET-EMBEDDED-FILE-BODY', { Type: 'EmbeddedFile' }));
    const fs = ctx.register(ctx.obj({ Type: 'Filespec', F: PDFString.of('secret.txt'), EF: { F: ef } }));
    page.node.set(PDFName.of('AF'), ctx.obj([fs]));
    page.node.set(PDFName.of('Zref'), ctx.getObjectRef(doc.catalog)!);
    doc.catalog.set(PDFName.of('OpenAction'), ctx.obj({ S: 'JavaScript', JS: PDFString.of('SECRET-OPEN-JS') }));
    const bsRef = ctx.register(ctx.obj({ W: 1, Secret: PDFString.of('SECRET-IN-BS') }));
    const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], BS: bsRef, A: { S: 'URI', URI: PDFString.of('https://example.com/') } }));
    page.node.set(PDFName.of('Annots'), ctx.obj([link]));
    const xmp = ctx.register(ctx.stream('SECRET-NESTED-XMP', { Type: 'Metadata', Subtype: 'XML' }));
    const form = ctx.register(ctx.stream('q Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Info: { Author: PDFString.of('SECRET-FORM-INFO') }, Group: { S: 'Transparency', Nested: { Metadata: xmp } } }));
    page.node.set(PDFName.of('Resources'), ctx.obj({ XObject: { Fx: form } }));
    const copy = await publicPdf(await doc.save({ useObjectStreams: false }));
    const after = await allText(copy);
    for (const s of ['SECRET', 'OpenAction', 'JavaScript', '/EmbeddedFile', '/AF', '/Zref']) expect(after, s).not.toContain(s);
    expect(after).toContain('https://example.com/');
    expect(await pdfjsPages(copy)).toBe(1);
  });
});

/** The review's second probe: a stream pdf-lib never inflates (no /Type), reached by pdfjs through an xref stream. */
async function hiddenBomb(mb: number): Promise<Uint8Array> {
  const { createDeflate } = await import('node:zlib');
  const realCat = '<< /Type /Catalog /Pages 2 0 R >>';
  const head = `1 ${mb * 1024 * 1024} `;
  const d = createDeflate({ level: 1 });
  const chunks: Buffer[] = [];
  d.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise((r) => d.on('end', r));
  d.write(Buffer.from(head));
  const block = Buffer.alloc(1024 * 1024, 0x20);
  for (let i = 0; i < mb; i++) if (!d.write(block)) await new Promise((r) => d.once('drain', r));
  d.write(Buffer.from(realCat));
  d.end();
  await done;
  const comp = Buffer.concat(chunks);
  let buf = Buffer.from('%PDF-1.7\n');
  const offs: number[] = [];
  const add = (n: number, s: Buffer | string) => {
    offs[n] = buf.length;
    buf = Buffer.concat([buf, Buffer.isBuffer(s) ? s : Buffer.from(s)]);
  };
  add(1, `1 0 obj\n${realCat}\nendobj\n`);
  add(2, '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  add(3, '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>\nendobj\n');
  add(4, Buffer.concat([Buffer.from(`4 0 obj\n<< /N 1 /First ${head.length} /Filter /FlateDecode /Length ${comp.length} >>\nstream\n`), comp, Buffer.from('\nendstream\nendobj\n')]));
  const xrefOff = buf.length;
  const rows: Buffer[] = [];
  const row = (t: number, a: number, b: number) => {
    const r = Buffer.alloc(7);
    r[0] = t;
    r.writeUInt32BE(a, 1);
    r.writeUInt16BE(b, 5);
    rows.push(r);
  };
  row(0, 0, 65535);
  row(2, 4, 0);
  row(1, offs[2]!, 0);
  row(1, offs[3]!, 0);
  row(1, offs[4]!, 0);
  row(1, xrefOff, 0);
  const data = Buffer.concat(rows);
  add(5, Buffer.concat([Buffer.from(`5 0 obj\n<< /Type /XRef /Size 6 /W [1 4 2] /Root 1 0 R /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream\nendobj\n')]));
  return new Uint8Array(Buffer.concat([buf, Buffer.from(`startxref\n${xrefOff}\n%%EOF\n`)]));
}

describe('bounds and copy, second round of the review', () => {
  it('never lets pdfjs read the original: a stream only pdfjs would inflate costs nothing', { timeout: 60_000 }, async () => {
    const input = await hiddenBomb(1024);
    const started = performance.now();
    const before = process.memoryUsage.rss();
    await inspectPdf(input);
    expect(performance.now() - started).toBeLessThan(3_000);
    expect(process.memoryUsage.rss() - before).toBeLessThan(400 * 1024 * 1024);
  });

  it('leaves out what resource dictionaries carry beside what is drawn', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    const ctx = doc.context;
    doc.catalog.set(PDFName.of('OpenAction'), ctx.obj({ S: 'JavaScript', JS: PDFString.of('SECRET-OPEN-JS') }));
    const ef = ctx.register(ctx.stream('SECRET-EF-IN-RESOURCES', { Type: 'EmbeddedFile' }));
    const font = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Zx: ef }));
    const gs = ctx.register(ctx.obj({ Type: 'ExtGState', CA: 1, Zcat: ctx.getObjectRef(doc.catalog)! }));
    const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Layer'), Usage: { CreatorInfo: { Creator: PDFString.of('SECRET-CREATOR'), Subtype: 'Artwork' } } }));
    page.node.set(PDFName.of('Resources'), ctx.obj({ Font: { F1: font }, ExtGState: { G1: gs }, Properties: { P1: ocg }, Zsecret: ctx.register(ctx.stream('SECRET-CUSTOM-RES', {})) }));
    const after = await allText(await publicPdf(await doc.save({ useObjectStreams: false })));
    for (const s of ['SECRET', 'OpenAction', 'JavaScript', '/EmbeddedFile']) expect(after, s).not.toContain(s);
    expect(after).toContain('/Helvetica');
  });
});
