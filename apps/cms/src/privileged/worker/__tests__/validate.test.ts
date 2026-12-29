// The publish validator's verdict moved to neutral code (Phase V, increment 3), so that the editor's
// routes can say what a draft still lacks with the very validator the worker refuses by. The worker and
// the preview token route still import it from `./validate`: this holds that to be the same functions,
// and what they answer to be what a request has always stored.
import { defineType, text } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import * as neutral from '@/lib/publish-validation';
import * as worker from '../validate';

const TYPE = defineType({
  name: 'note',
  label: 'Minnispunktur',
  version: 1,
  orderBy: 'title',
  preview: { title: 'title' },
  fields: { title: text({ label: 'Titill', required: true }), body: text({ label: 'Texti', max: 5 }) },
});

describe("the worker's validator", () => {
  it('is the neutral one: re-exported, not copied', () => {
    expect(worker.validate).toBe(neutral.validate);
    expect(worker.issuesOf).toBe(neutral.issuesOf);
    expect(worker.depthGuarded).toBe(neutral.depthGuarded);
    expect(Object.keys(worker).sort()).toEqual(['depthGuarded', 'issuesOf', 'validate']);
  });

  it('answers as it always has: null for a valid draft, else the code and the issues by code, path and message', () => {
    expect(worker.validate(TYPE, { title: 'x' })).toBeNull();
    const failure = worker.validate(TYPE, { body: 'of langur texti' });
    expect(failure).toEqual({
      code: 'invalid_data',
      issues: [
        expect.objectContaining({ code: 'invalid_type', path: ['title'] }),
        expect.objectContaining({ code: 'too_big', path: ['body'] }),
      ],
    });
    for (const issue of (failure as { issues: Record<string, unknown>[] }).issues) expect(Object.keys(issue).sort()).toEqual(['code', 'message', 'path']);
  });

  it('reads a validator that overflows the stack as a failed validation, not a crash', () => {
    expect(worker.depthGuarded(() => { throw new RangeError('Maximum call stack size exceeded'); })).toEqual({ code: 'too_deep' });
    expect(() => worker.depthGuarded(() => { throw new Error('other'); })).toThrow('other');
  });

  it('stores a symbol in a path as its text, so the issues stay JSON', () => {
    expect(worker.issuesOf([{ code: 'custom', path: ['a', 1, Symbol('s')], message: 'm' }])).toEqual([{ code: 'custom', path: ['a', 1, 'Symbol(s)'], message: 'm' }]);
  });
});
