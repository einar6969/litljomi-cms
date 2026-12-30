// The pictures the specs upload. The library recognises a file it already has, to the byte (SI-09), and
// asks before it takes another copy, so a picture that is to be uploaded is made unlike every earlier one.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The same picture with this comment in its file, which is all that differs. */
export function withComment(jpeg: Buffer, text: string): Buffer {
  const comment = Buffer.from(text);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(comment.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xfe]), length, comment, jpeg.subarray(2)]);
}

/** The fixture itself, as a public copy of it is: without any upload's comment. */
export const RUGBRAUD = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'rugbraud.jpg'));

/** The fixture as a file no test or run has uploaded before; each call gives another. */
export const rugbraud = (): Buffer => withComment(RUGBRAUD, randomUUID());
