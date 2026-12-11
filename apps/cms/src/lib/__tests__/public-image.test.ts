// @vitest-environment node
// The public copy of an image (S35): nothing it says about a person, a camera or a place survives,
// wherever in the file it stands, and the picture does not change. Files are made with sharp, then
// given metadata by hand where sharp can't write it.
import { createHash, randomBytes } from 'node:crypto';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { publicImage, UnreadableImage } from '../public-image';

const SECRET = 'GPS64.1466N';
const secretIn = (bytes: Uint8Array) => Buffer.from(bytes).includes(SECRET) || Buffer.from(bytes).includes(Buffer.from(SECRET, 'utf16le'));

const noise = (width: number, height: number, channels: 3 | 4) =>
  sharp(Buffer.from(Array.from({ length: width * height * channels }, (_, i) => (i * 37 + (i >> 3) * 11) % 256)), { raw: { width, height, channels } });
const pixels = async (bytes: Uint8Array) =>
  createHash('sha256').update(await sharp(bytes, { animated: true }).raw().toBuffer()).digest('hex');
const icc = async (bytes: Uint8Array) => (await sharp(bytes).metadata()).icc?.toString('base64') ?? null;

const EXIF = { IFD0: { Artist: SECRET, Copyright: SECRET, Make: SECRET, ImageDescription: SECRET }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '64/1 8/1 48/1', GPSAreaInformation: SECRET } };
const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:source="${SECRET}"/></rdf:RDF></x:xmpmeta>`;

type Kind = 'jpeg' | 'png' | 'webp';
const KINDS: Kind[] = ['jpeg', 'png', 'webp'];
/** A picture with EXIF, GPS, XMP, a Display P3 profile and an orientation. */
const tagged = (kind: Kind, orientation?: number, options: object = {}) =>
  noise(48, 32, 3).withIccProfile('p3').withExif(EXIF).withXmp(XMP).withMetadata({ ...(orientation ? { orientation } : {}), exif: EXIF } as never).toFormat(kind, options).toBuffer();

const u16 = (n: number) => Buffer.from([n >> 8, n & 255]);
const segment = (marker: number, body: Buffer | string) => Buffer.concat([Buffer.from([0xff, marker]), u16(Buffer.byteLength(body as string) + 2), Buffer.from(body as string)]);
const afterSoi = (jpeg: Buffer, ...segments: Buffer[]) => Buffer.concat([jpeg.subarray(0, 2), ...segments, jpeg.subarray(2)]);
const chunk = (type: string, body: Buffer | string) => {
  const named = Buffer.concat([Buffer.from(type, 'latin1'), Buffer.from(body as string)]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(named.length - 4);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(named));
  return Buffer.concat([size, named, sum]);
};
const riff = (type: string, body: Buffer) => {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from(type, 'latin1'), size, body, Buffer.alloc(body.length & 1)]);
};
const webpOf = (...chunks: Buffer[]) => riff('RIFF', Buffer.concat([Buffer.from('WEBP'), ...chunks]));

describe.each(KINDS)('%s', (kind) => {
  it('loses EXIF, GPS and XMP, and keeps the pixels and the colour profile', async () => {
    const before = await tagged(kind);
    expect(secretIn(before)).toBe(true);
    const meta = await sharp(before).metadata();
    expect([meta.exif, meta.xmp, meta.icc].map(Boolean)).toEqual([true, true, true]);

    const after = publicImage(before);
    expect(secretIn(after)).toBe(false);
    const left = await sharp(after).metadata();
    expect([left.exif, left.xmp, left.iptc]).toEqual([undefined, undefined, undefined]);
    expect(await pixels(after)).toBe(await pixels(before));
    expect(await icc(after)).toBe(await icc(before));
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('keeps orientation %i, and nothing else of its EXIF', async (orientation) => {
    const before = await tagged(kind, orientation);
    const after = publicImage(before);
    const meta = await sharp(after).metadata();
    expect(meta.orientation ?? 1).toBe(orientation);
    expect(meta.autoOrient).toEqual((await sharp(before).metadata()).autoOrient);
    expect(secretIn(after)).toBe(false);
    if (orientation > 1) expect(meta.exif!.byteLength).toBeLessThanOrEqual(6 + 26);
  });

  it('is the same the second time, and the same for the same file', async () => {
    const before = await tagged(kind, 6);
    const once = publicImage(before);
    expect(publicImage(once)).toEqual(once);
    expect(publicImage(before)).toEqual(once);
  });

  it('refuses a file that stops early or is empty, or is not an image', async () => {
    const whole = await tagged(kind);
    for (const size of [0, 1, 4, 11, 20, 60]) expect(() => publicImage(whole.subarray(0, size))).toThrow(UnreadableImage);
    expect(() => publicImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toThrow(UnreadableImage);
  });

  it('answers or refuses any damaged file, quickly, and never grows it', async () => {
    const whole = await tagged(kind, 6);
    const started = performance.now();
    for (let i = 0; i < 4000; i++) {
      const damaged = Buffer.from(whole);
      for (let n = 0; n <= i % 4; n++) damaged[(i * 7919 + n * 104729) % Math.min(damaged.length, i % 2 ? 800 : damaged.length)] = (i * 31 + n) & 255;
      const cut = i % 5 === 0 ? damaged.subarray(0, (i * 13) % damaged.length) : damaged;
      try {
        expect(publicImage(cut).length).toBeLessThanOrEqual(cut.length + 128);
      } catch (error) {
        if (!(error instanceof UnreadableImage)) throw error;
      }
    }
    expect(performance.now() - started).toBeLessThan(10_000);
  });
});

describe('a JPEG', () => {
  const plain = () => noise(64, 64, 3).jpeg().toBuffer();

  it('loses every kind of segment that is not the picture, unknown ones too', async () => {
    const before = afterSoi(
      await plain(),
      segment(0xed, `Photoshop 3.0\0${SECRET}`),
      segment(0xfe, SECRET),
      segment(0xe2, `MPF\0${SECRET}`),
      segment(0xe2, `FPXR\0${SECRET}`),
      segment(0xeb, `JP${SECRET}`),
      segment(0xe1, `http://ns.adobe.com/xmp/extension/\0${SECRET}`),
      ...[0xe3, 0xe4, 0xe5, 0xe9, 0xec, 0xee, 0xef].map((marker) => segment(marker, SECRET)),
    );
    const after = publicImage(before);
    expect(secretIn(after)).toBe(false);
    expect(await pixels(after)).toBe(await pixels(before));
  });

  it('loses the thumbnails a JFIF header can hold, and keeps its density', async () => {
    const body = await plain();
    const start = body[3] === 0xe0 ? 4 + body.readUInt16BE(4) : 2; // after any JFIF of sharp's own
    const thumbnail = Buffer.from(SECRET.padEnd(12, '.'));
    const jfif = segment(0xe0, Buffer.concat([Buffer.from('JFIF\0\x01\x02\x01'), u16(300), u16(300), Buffer.from([2, 2]), thumbnail]));
    const before = Buffer.concat([body.subarray(0, 2), jfif, segment(0xe0, `JFXX\0\x10${SECRET}`), body.subarray(start)]);
    const after = publicImage(before);
    expect(secretIn(after)).toBe(false);
    expect((await sharp(after).metadata()).density).toBe(300);
    expect(await pixels(after)).toBe(await pixels(before));
  });

  it('loses what follows the picture: a second image, a film, a maker’s own data', async () => {
    const body = await plain();
    const after = publicImage(Buffer.concat([body, await tagged('jpeg'), Buffer.from(SECRET)]));
    expect(Buffer.from(after).equals(Buffer.from(publicImage(body)))).toBe(true);
  });

  it('loses metadata placed between the scans of a progressive picture, an end marker inside it included', async () => {
    const before = await noise(64, 64, 3).jpeg({ progressive: true }).toBuffer();
    const scans: number[] = [];
    for (let i = before.indexOf(Buffer.from([0xff, 0xda])); i !== -1; i = before.indexOf(Buffer.from([0xff, 0xda]), i + 2)) scans.push(i);
    expect(scans.length).toBeGreaterThan(3);
    const hidden = segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from([0xff, 0xd9]), Buffer.from(SECRET)]));
    // Before the second scan's own tables: at the first marker that ends the first scan's data.
    let at = scans[0]! + 2 + before.readUInt16BE(scans[0]! + 2);
    while (!(before[at] === 0xff && before[at + 1] !== 0)) at++;
    const spoiled = Buffer.concat([before.subarray(0, at), hidden, segment(0xfe, SECRET), before.subarray(at)]);
    const after = publicImage(spoiled);
    expect(secretIn(after)).toBe(false);
    expect(await pixels(after)).toBe(await pixels(before));

    // A segment there with a size too small to count itself hides nothing that follows it.
    for (const empty of [Buffer.from([0xff, 0xfe, 0, 0]), Buffer.from([0xff, 0xe5, 0, 1])]) {
      const whole = publicImage(Buffer.concat([before.subarray(0, at), empty, before.subarray(at)]));
      expect(await pixels(whole)).toBe(await pixels(before));
    }
  });

  it.each(['cmyk', 'b-w'] as const)('keeps the pixels of a %s picture, whose colours the Adobe segment decides', async (space) => {
    const before = await noise(40, 40, 3).toColourspace(space).withIccProfile(space === 'cmyk' ? 'cmyk' : 'srgb').jpeg().toBuffer();
    const after = publicImage(before);
    expect((await sharp(after).metadata()).space).toBe((await sharp(before).metadata()).space);
    expect(await pixels(after)).toBe(await pixels(before));
  });

  it('keeps a profile split over several segments, and a picture with restart markers', async () => {
    const body = await plain();
    const part = (n: number) => segment(0xe2, Buffer.concat([Buffer.from('ICC_PROFILE\0'), Buffer.from([n, 2]), Buffer.alloc(500, n)]));
    const after = Buffer.from(publicImage(afterSoi(body, part(1), part(2))));
    expect(after.includes(part(1)) && after.includes(part(2))).toBe(true);

    const restarts = Buffer.concat([body.subarray(0, body.indexOf(Buffer.from([0xff, 0xda]))), Buffer.from([0xff, 0xdd, 0, 4, 0, 0]), body.subarray(body.indexOf(Buffer.from([0xff, 0xda])))]);
    expect(await pixels(publicImage(restarts))).toBe(await pixels(body));
  });

  it('turns the picture as a browser does: whatever the EXIF header’s sixth byte, and only for one value', async () => {
    const block = (sixth: number, count: number) =>
      segment(0xe1, Buffer.concat([Buffer.from('Exif\0'), Buffer.from([sixth]), Buffer.from('MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0', 'latin1'), Buffer.from([count, 0, 6, 0, 0, 0, 0, 0, 0])]));
    const turned = async (exif: Buffer) => (await sharp(publicImage(afterSoi(await plain(), exif))).metadata()).orientation ?? 1;
    expect(await turned(block(0, 1))).toBe(6);
    expect(await turned(block(0xff, 1))).toBe(6);
    expect(await turned(block(0, 2))).toBe(1);
  });

  it('keeps a number-of-lines segment only as long as one is', async () => {
    const body = await plain();
    const at = body.length - 2;
    const after = publicImage(Buffer.concat([body.subarray(0, at), segment(0xdc, SECRET), body.subarray(at)]));
    expect(secretIn(after)).toBe(false);
    expect(Buffer.from(publicImage(Buffer.concat([body.subarray(0, at), segment(0xdc, u16(64)), body.subarray(at)]))).includes(segment(0xdc, u16(64)))).toBe(true);
  });

  it('ends a picture where it turns to nonsense after its image data, and drops the rest', async () => {
    const body = await plain();
    for (const rest of [Buffer.from([0xff, 0x02, 0x41]), Buffer.from([0xff, 0xc4, 0xff, 0xff, 0x41]), Buffer.from([0xff, 0xdb])]) {
      expect(Buffer.from(publicImage(Buffer.concat([body.subarray(0, body.length - 2), rest, Buffer.from(SECRET)])))).toEqual(body);
    }
  });

  it('ends a picture that stops inside its image data', async () => {
    const body = await plain();
    const cut = body.subarray(0, body.length - 200);
    const after = Buffer.from(publicImage(cut));
    expect(after.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    const drawn = (b: Uint8Array) => sharp(b, { failOn: 'none' }).raw().toBuffer();
    expect((await drawn(after)).equals(await drawn(cut))).toBe(true);
  });

  it('uses memory for the file, not for its segments: 20 MB of the smallest there are', async () => {
    const body = await plain();
    const tiny = Buffer.alloc(19 * 1024 * 1024 - (19 * 1024 * 1024) % 4, Buffer.from([0xff, 0xfe, 0, 2]));
    const tables = Buffer.alloc(1024 * 1024 - ((1024 * 1024) % 6), Buffer.from([0xff, 0xdd, 0, 4, 0, 0]));
    const started = performance.now();
    const after = publicImage(afterSoi(body, tiny, tables));
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(after.length).toBeLessThan(body.length + tables.length + 128);
  });
});

describe('a PNG', () => {
  it('loses text, time, EXIF and any chunk that is not on the list, and what follows the end', async () => {
    const body = await noise(32, 32, 4).png().toBuffer();
    const end = body.length - 12;
    const extra = ['tEXt', 'zTXt', 'iTXt', 'tIME', 'eXIf', 'sPLT', 'iDOT', 'caBX', 'prVt'].map((type) => chunk(type, `Comment\0${SECRET}`));
    const before = Buffer.concat([body.subarray(0, 33), ...extra, body.subarray(33, end), ...extra, body.subarray(end), Buffer.from(SECRET)]);
    const after = publicImage(before);
    expect(secretIn(after)).toBe(false);
    expect(await pixels(after)).toBe(await pixels(body));
  });

  it('keeps frames only of an animation', async () => {
    const body = await noise(16, 16, 3).png().toBuffer();
    const end = body.length - 12;
    expect(secretIn(publicImage(Buffer.concat([body.subarray(0, end), chunk('fdAT', SECRET), body.subarray(end)])))).toBe(false);
    const animated = Buffer.concat([body.subarray(0, 33), chunk('acTL', 'x'.repeat(8)), body.subarray(33, end), chunk('fdAT', SECRET), body.subarray(end)]);
    expect(secretIn(publicImage(animated))).toBe(true);
  });

  it('keeps a palette, its transparency, 16 bits and an interlaced picture', async () => {
    for (const [space, options] of [['srgb', { palette: true }], ['srgb', { progressive: true }], ['rgb16', {}]] as const) {
      const before = await noise(32, 32, 4).toColourspace(space).png(options).toBuffer();
      const after = publicImage(before);
      expect(await pixels(after)).toBe(await pixels(before));
      expect((await sharp(after).metadata()).depth).toBe((await sharp(before).metadata()).depth);
    }
  });

  it('refuses a critical chunk it does not know, a missing header and a missing end', async () => {
    const body = await noise(8, 8, 3).png().toBuffer();
    expect(() => publicImage(Buffer.concat([body.subarray(0, 33), chunk('CgBI', 'x'), body.subarray(33)]))).toThrow(UnreadableImage);
    expect(() => publicImage(Buffer.concat([body.subarray(0, 8), body.subarray(33)]))).toThrow(UnreadableImage);
    expect(() => publicImage(body.subarray(0, body.length - 12))).toThrow(UnreadableImage);
  });
});

describe('a WebP', () => {
  const parts = (webp: Buffer) => {
    const found: Buffer[] = [];
    for (let p = 12; p + 8 <= webp.length; ) {
      const size = webp.readUInt32LE(p + 4);
      found.push(webp.subarray(p, p + 8 + size + (size & 1)));
      p += 8 + size + (size & 1);
    }
    return found;
  };

  it('loses chunks that are not on the list, with or without an extended header, and clears its flags', async () => {
    for (const before of [await noise(32, 32, 3).webp().toBuffer(), await tagged('webp'), await noise(32, 32, 4).webp({ lossless: true }).toBuffer()]) {
      const spoiled = Buffer.concat([webpOf(...parts(before), riff('C2PA', Buffer.from(SECRET)), riff('prvt', Buffer.from(SECRET))), Buffer.from(SECRET)]);
      const after = Buffer.from(publicImage(spoiled));
      expect(secretIn(after)).toBe(false);
      expect(after.readUInt32LE(4)).toBe(after.length - 8);
      if (after.includes('VP8X')) expect(after[20]! & 0x0c).toBe(0);
      expect(await pixels(after)).toBe(await pixels(before));
    }
  });

  it('loses a second picture no reader draws', async () => {
    const before = await noise(32, 32, 3).webp().toBuffer();
    const after = publicImage(webpOf(...parts(before), riff('VP8 ', Buffer.from(SECRET))));
    expect(secretIn(after)).toBe(false);
    expect(await pixels(after)).toBe(await pixels(before));
  });

  it('keeps every frame of an animation, and loses what is hidden inside one', async () => {
    const frames = await Promise.all([1, 2, 3].map((n) => sharp({ create: { width: 24, height: 24, channels: 4, background: { r: 60 * n, g: 10, b: 90, alpha: 0.5 } } }).png().toBuffer()));
    const before = await sharp(frames, { join: { animated: true } }).webp({ lossless: true, loop: 0, delay: [100, 100, 100] }).toBuffer();
    expect((await sharp(before, { animated: true }).metadata()).pages).toBe(3);
    const spoiled = webpOf(...parts(before).map((part) => (part.toString('latin1', 0, 4) === 'ANMF' ? riff('ANMF', Buffer.concat([part.subarray(8), riff('prvt', Buffer.from(SECRET))])) : part)));
    const after = publicImage(spoiled);
    expect(secretIn(after)).toBe(false);
    expect((await sharp(after, { animated: true }).metadata()).delay).toEqual([100, 100, 100]);
    expect(await pixels(after)).toBe(await pixels(before));
  });
});

it('random bytes behind each signature are refused, never anything else', () => {
  for (const start of [Buffer.from([0xff, 0xd8]), Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('RIFF\xff\0\0\0WEBP', 'latin1')]) {
    for (let i = 0; i < 300; i++) {
      try {
        publicImage(Buffer.concat([start, randomBytes(600)]));
      } catch (error) {
        expect(error).toBeInstanceOf(UnreadableImage);
      }
    }
  }
});
