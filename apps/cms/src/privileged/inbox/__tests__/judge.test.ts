// @vitest-environment node
// The judging of a file somebody without an account has sent (architecture §5.6; decision 120.2): what is let in, what is
// refused and why, that it holds a file to what an upload is held to, and that no image library is ever within its reach.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp, { type Sharp } from 'sharp';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES } from '@/editor/upload';
import { inspectImage } from '@/editor/server/image-metadata';
import { PHOTO_MAX_BYTES } from '@/lib/photo-request';
import { judgePhoto } from '../judge';

const image = (width = 40, height = 30) => sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } });
const bytesOf = async (made: Sharp) => new Uint8Array(await made.toBuffer());
const latin = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const joined = (...parts: (Uint8Array | number[])[]) => new Uint8Array(Buffer.concat(parts.map((p) => Uint8Array.from(p))));
const at = (bytes: Uint8Array, find: number[] | string) => Buffer.from(bytes).indexOf(typeof find === 'string' ? Buffer.from(find, 'latin1') : Buffer.from(find));
/** A copy with some bytes written over. */
const over = (bytes: Uint8Array, position: number, ...values: number[]) => {
  const copy = Uint8Array.from(bytes);
  copy.set(values, position);
  return copy;
};
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];

const GOOD: [string, string, () => Sharp][] = [
  ['a baseline JPEG', 'image/jpeg', () => image().jpeg()],
  ['a progressive JPEG', 'image/jpeg', () => image().jpeg({ progressive: true })],
  ['a grey JPEG', 'image/jpeg', () => image().greyscale().jpeg()],
  ['a CMYK JPEG', 'image/jpeg', () => image().toColourspace('cmyk').jpeg()],
  ['a JPEG with EXIF and a profile', 'image/jpeg', () => image().withExif({ IFD0: { Copyright: 'Jóna' } }).withIccProfile('srgb').jpeg()],
  ['a PNG', 'image/png', () => image().png()],
  ['a PNG with EXIF', 'image/png', () => image().withExif({ IFD0: { Copyright: 'Jóna' } }).png()],
  ['a PNG with a palette', 'image/png', () => image().png({ palette: true })],
  ['a lossy WebP', 'image/webp', () => image().webp()],
  ['a lossless WebP', 'image/webp', () => image().webp({ lossless: true })],
  ['an extended WebP', 'image/webp', () => image().withExif({ IFD0: { Copyright: 'Jóna' } }).webp()],
];

describe('what is let in', () => {
  it.each(GOOD)('%s, with what the library would find in it', async (_name, mime, make) => {
    const bytes = await bytesOf(make());
    const facts = { mime, bytes: bytes.byteLength, width: 40, height: 30, sha256: createHash('sha256').update(bytes).digest('hex') };
    expect(judgePhoto(bytes)).toEqual({ ok: true, facts });
    expect(await inspectImage(bytes)).toEqual({ ok: true, ...facts });
  });
  it('an animated WebP, by its canvas', async () => {
    const frame = await bytesOf(image(8, 8).png());
    const bytes = await bytesOf(sharp([Buffer.from(frame), Buffer.from(await bytesOf(sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).png()))], { join: { animated: true } }).webp());
    expect(at(bytes, 'ANMF')).toBeGreaterThan(0);
    expect(judgePhoto(bytes)).toMatchObject({ ok: true, facts: { mime: 'image/webp', width: 8, height: 8 } });
  });
  it('gives the stored size: how the photo is turned is not read', async () => {
    const bytes = await bytesOf(image(40, 30).withMetadata({ orientation: 6 }).jpeg());
    expect(judgePhoto(bytes)).toMatchObject({ ok: true, facts: { width: 40, height: 30 } });
    expect(await inspectImage(bytes)).toMatchObject({ ok: true, width: 30, height: 40 });
  });
  it('reads a view into a larger buffer from its own start', async () => {
    for (const [, , make] of GOOD) {
      const bytes = await bytesOf(make());
      expect(judgePhoto(joined([1, 2, 3, 4, 5, 6, 7], bytes).subarray(7))).toEqual(judgePhoto(bytes));
    }
  });
});

describe('what is refused', () => {
  it('by its size: nothing at all, and more than 20 MB', async () => {
    expect(PHOTO_MAX_BYTES).toBe(MAX_UPLOAD_BYTES);
    const jpeg = await bytesOf(image().jpeg());
    const padded = new Uint8Array(PHOTO_MAX_BYTES + 1);
    padded.set(jpeg);
    expect(judgePhoto(new Uint8Array())).toEqual({ ok: false, reason: 'size' });
    expect(judgePhoto(padded)).toEqual({ ok: false, reason: 'size' });
    expect(judgePhoto(padded.subarray(0, PHOTO_MAX_BYTES))).toMatchObject({ ok: true });
  });
  it.each<[string, () => Promise<Uint8Array> | Uint8Array]>([
    ['a page of HTML', () => latin('<!doctype html><script>alert(1)</script>')],
    ['an SVG', () => latin('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>')],
    ['a PDF', () => latin('%PDF-1.7\n')],
    ['a GIF', () => bytesOf(image().gif())],
    ['a TIFF', () => bytesOf(image().tiff())],
    ['an AVIF', () => bytesOf(image().avif())],
    ['a RIFF that is a sound', () => latin('RIFF\x24\x00\x00\x00WAVEfmt ')],
    ['a script', () => latin('#!/bin/sh\n')],
    ['two bytes of a JPEG', () => Uint8Array.from([0xff, 0xd8])],
  ])('%s, as another type, whatever it calls itself', async (_name, make) => {
    expect(judgePhoto(await make())).toEqual({ ok: false, reason: 'type' });
  });
  it('every beginning of a photo that ends before its picture does', async () => {
    for (const [name, , make] of GOOD) {
      const bytes = await bytesOf(make());
      const mime = GOOD.find((g) => g[0] === name)![1];
      // To where the picture's data begins: a JPEG's scan, a PNG's data chunk, a WebP's image chunk.
      const picture = mime === 'image/jpeg' ? at(bytes, [0xff, 0xda]) : mime === 'image/png' ? at(bytes, 'IDAT') : Math.max(at(bytes, 'VP8 '), at(bytes, 'VP8L'));
      expect(picture).toBeGreaterThan(0);
      for (let length = 0; length < picture; length++) expect(judgePhoto(bytes.slice(0, length)).ok, `${name}, ${length} bytes`).toBe(false);
    }
  });
  const jpeg = () => bytesOf(image().jpeg());
  const png = () => bytesOf(image().png());
  const frame = (bytes: Uint8Array) => at(bytes, [0xff, 0xc0]);
  it.each<[string, () => Promise<Uint8Array>]>([
    ['a page of HTML behind the first bytes of a JPEG', async () => joined([0xff, 0xd8, 0xff, 0xe0], latin('<!doctype html><script>alert(1)</script>'))],
    ['a JPEG without a frame', async () => joined([0xff, 0xd8, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 1, 2, 3, 0xff, 0xd9])],
    ['a JPEG of no width', async () => { const b = await jpeg(); return over(b, frame(b) + 7, 0, 0); }],
    ['a JPEG of no height', async () => { const b = await jpeg(); return over(b, frame(b) + 5, 0, 0); }],
    ['a JPEG of more pixels than an upload may have', async () => { const b = await jpeg(); return over(b, frame(b) + 5, ...u16(16_384), ...u16(16_384)); }],
    ['a JPEG longer than any reader takes', async () => { const b = await jpeg(); return over(b, frame(b) + 5, ...u16(10), ...u16(65_501)); }],
    ['a JPEG whose frame lies about its length', async () => { const b = await jpeg(); return over(b, frame(b) + 2, 0, 9); }],
    ['a JPEG with two frames', async () => { const b = await jpeg(); const f = frame(b); return joined(b.slice(0, f), b.slice(f, f + 19), b.slice(f)); }],
    ['a lossless JPEG', async () => { const b = await jpeg(); return over(b, frame(b) + 1, 0xc3); }],
    ['a JPEG of too many segments', async () => { const b = await jpeg(); return joined([0xff, 0xd8], Uint8Array.from({ length: 4 * 5_001 }, (_, i) => [0xff, 0xfe, 0, 2][i % 4]!), b.slice(2)); }],
    ['a PNG of no width', async () => over(await png(), 16, ...u32(0))],
    ['a PNG of more pixels than an upload may have', async () => over(await png(), 16, ...u32(16_384), ...u32(16_384))],
    ['a PNG of the most a header can say', async () => over(await png(), 16, ...u32(0x7fffffff), ...u32(0x7fffffff))],
    ['a PNG whose header is not first', async () => { const b = await png(); return joined(b.slice(0, 8), u32(0), latin('tEXt'), u32(0), b.slice(8)); }],
    ['a PNG of a header alone', async () => (await png()).slice(0, 33)],
    ['a PNG with an unknown chunk it says it can not be drawn without', async () => { const b = await png(); return joined(b.slice(0, 33), u32(0), latin('HACK'), u32(0), b.slice(33)); }],
    ['a WebP over 100 megapixels', async () => { const b = await bytesOf(image().withExif({ IFD0: { Copyright: 'x' } }).webp()); return over(b, 24, 0xff, 0xff, 0, 0xff, 0xff, 0); }],
    ['a WebP that opens with another chunk', async () => over(await bytesOf(image().webp()), 12, ...latin('JUNK'))],
    ['an extended WebP over nothing', async () => joined(latin('RIFF'), [22, 0, 0, 0], latin('WEBPVP8X'), [10, 0, 0, 0, 0, 0, 0, 0, 39, 0, 0, 29, 0, 0])],
    ['a WebP of too many frames', async () => { const b = await bytesOf(image().withExif({ IFD0: { Copyright: 'x' } }).webp()); return joined(b, ...Array.from({ length: 5_001 }, () => latin('ANMF\0\0\0\0'))); }],
    ['a WebP without its start code', async () => over(await bytesOf(image().webp()), 23, 0, 0, 0)],
  ])('%s, as a broken file', async (_name, make) => {
    expect(judgePhoto(await make())).toEqual({ ok: false, reason: 'unreadable' });
  });
  it('and lets in as many pixels as an upload may have, by its header', async () => {
    const b = await jpeg();
    const most = over(b, frame(b) + 5, ...u16(16_383), ...u16(16_383));
    expect(judgePhoto(most)).toMatchObject({ ok: true, facts: { width: 16_383, height: 16_383 } });
    expect(await inspectImage(most)).toMatchObject({ ok: true, width: 16_383, height: 16_383 });
    expect(await inspectImage(over(b, frame(b) + 5, ...u16(16_384), ...u16(16_384)))).toEqual({ ok: false, reason: 'type' });
  });
  it('in time that follows the size of the file, whatever its structure', async () => {
    const fill = (head: Uint8Array | number[], part: number[]) => {
      const bytes = new Uint8Array(PHOTO_MAX_BYTES);
      for (let i = 0; i < bytes.length; i++) bytes[i] = part[i % part.length]!;
      bytes.set(Uint8Array.from(head));
      return bytes;
    };
    const head = (await png()).slice(0, 33);
    const webp = joined(latin('RIFF'), [0, 0, 0, 1], latin('WEBPVP8X'), [10, 0, 0, 0, 0, 0, 0, 0, 39, 0, 0, 29, 0, 0]);
    for (const bytes of [fill([0xff, 0xd8, 0xff], [0xff]), fill([0xff, 0xd8, 0xff], [0xff, 0]), fill([0xff, 0xd8, 0xff], [0xff, 0xd0]), fill(head, [0, 0, 0, 0, 0x74, 0x45, 0x58, 0x74, 0, 0, 0, 0]), fill(webp, [0, 0])]) {
      const began = performance.now();
      expect(judgePhoto(bytes).ok).toBe(false);
      expect(performance.now() - began).toBeLessThan(5_000);
    }
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------
// The one thing that would undo all of it: an import, however far away, that brings in an image library.

const SRC = fileURLToPath(new URL('../../../', import.meta.url));

/** Everything a module brings with it when it runs: our own files, by what they import, and the packages. Types bring nothing. */
function graphOf(entry: string): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
      const ours = fileName.startsWith('.') ? resolve(dirname(file), fileName) : fileName.startsWith('@/') ? resolve(SRC, fileName.slice(2)) : null;
      if (ours === null) {
        packages.add(fileName);
        continue;
      }
      const found = [ours, `${ours}.ts`, `${ours}.tsx`, `${ours}/index.ts`].find((path) => existsSync(path) && !path.endsWith('/') && /\.tsx?$/.test(path));
      if (!found) throw new Error(`${file}: can't find ${fileName}`);
      visit(found);
    }
  };
  visit(resolve(SRC, entry));
  return { files: [...files].map((file) => file.slice(SRC.length)).sort(), packages: [...packages].sort() };
}

describe('no image library is within reach', () => {
  it('of the judging, which brings four files of ours and two of Node itself', () => {
    expect(graphOf('privileged/inbox/judge.ts')).toEqual({
      files: ['editor/server/image-structure.ts', 'lib/photo-request.ts', 'lib/public-image.ts', 'privileged/inbox/judge.ts'],
      packages: ['node:crypto', 'node:zlib'],
    });
  });
  it.each(['privileged/inbox/sender-route.ts', 'privileged/inbox/tend.ts'])('of %s, through which every file nobody has taken is judged', (entry) => {
    const { files, packages } = graphOf(entry);
    expect(files).toContain('privileged/inbox/judge.ts');
    expect(packages).not.toContain('sharp');
    expect(packages.filter((name) => !['@litljomi/cms-schema/src/slugify.ts', '@supabase/supabase-js', 'node:crypto', 'node:zlib', 'server-only', 'zod'].includes(name))).toEqual([]);
  });
  it('and the test would see one: the tray, which registers what an editor has taken, has it', () => {
    expect(graphOf('editor/server/image-header.ts').packages).toContain('sharp');
    expect(graphOf('privileged/inbox/tray.ts').packages).toContain('sharp');
  });
});
