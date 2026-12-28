import { describe, expect, it } from 'vitest';
import { diffWords, excerpt, type Segment } from '../form/word-diff';

const marks = (parts: readonly Segment[]) => parts.filter((s) => s.changed).map((s) => s.text);
const whole = (parts: readonly Segment[]) => parts.map((s) => s.text).join('');

describe('diffWords', () => {
  it('marks on each side the words the other does not have, in runs that begin and end at a word', () => {
    const a = 'Hús sem snýr að bryggjunni. Tólf íbúðir á jarðhæð.';
    const b = 'Hús sem snýr að bryggjunni og skýlir fyrir norðanáttinni.';
    const d = diffWords(a, b);
    expect(marks(d.a)).toEqual(['Tólf íbúðir á jarðhæð']);
    expect(marks(d.b)).toEqual(['og skýlir fyrir norðanáttinni']);
    expect([whole(d.a), whole(d.b)]).toEqual([a, b]);
    expect(d.first).toBe('Hús sem snýr að bryggjunni'.length);
  });

  it('keeps what lies between two changes unmarked, and Icelandic letters inside their words', () => {
    const d = diffWords('Þrír gulir bátar við höfnina', 'Fjórir gulir bátar við bryggjuna');
    expect(marks(d.a)).toEqual(['Þrír', 'höfnina']);
    expect(marks(d.b)).toEqual(['Fjórir', 'bryggjuna']);
  });

  it('marks nothing in equal texts, and nothing on the side that only lost words', () => {
    expect(marks(diffWords('eitt tvö', 'eitt tvö').a)).toEqual([]);
    const d = diffWords('eitt', 'eitt tvö');
    expect([marks(d.a), marks(d.b)]).toEqual([[], ['tvö']]);
  });

  it('marks punctuation when it is all that changed, and nothing beside an empty text', () => {
    expect(marks(diffWords('Halló.', 'Halló!').b)).toEqual(['!']);
    expect([marks(diffWords('nýtt', '').a), diffWords('nýtt', '').b]).toEqual([[], []]);
  });

  it('stays bounded: two long texts with nothing in common are marked whole', () => {
    const long = (word: string) => Array.from({ length: 20_000 }, (_, i) => `${word}${i}`).join(' ');
    const [a, b] = [`Upphaf ${long('a')} endir`, `Upphaf ${long('b')} endir`];
    const start = performance.now();
    const d = diffWords(a, b);
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(marks(d.a)).toEqual([long('a')]);
    expect(whole(d.b)).toBe(b);
  });
});

describe('excerpt', () => {
  it('leaves a short text whole', () => {
    expect(excerpt([{ text: 'x'.repeat(300), changed: false }], 0)).toBeNull();
  });

  it('is cut around the first difference, so two long texts never read alike', () => {
    const same = 'orð '.repeat(200);
    const d = diffWords(`${same}mitt`, `${same}þitt`);
    const [a, b] = [excerpt(d.a, d.first)!, excerpt(d.b, d.first)!];
    expect(whole(a)).toMatch(/^….*mitt$/);
    expect(marks(b)).toEqual(['þitt']);
  });
});
