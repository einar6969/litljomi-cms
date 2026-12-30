// One use of an image in an entry's document (spec §4.5, §5.2; decision 116): finding it by the path the
// database recorded, answering it, and comparing two documents by everything else. No I/O. A use is a
// field's `{ _ref, _kind: 'asset', alt, decorative? }`, or the attributes of an image in a text, which
// hold the reference in `asset` with `alt` and `decorative` beside it. Nothing here changes what it is given.

type Data = Record<string, unknown>;

/** What an editor says of one use: a text, or that the image is decoration there. */
export type AltAnswer = { alt: string } | { decorative: true };

const isObject = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (value: Data, key: string): unknown => (Object.hasOwn(value, key) ? value[key] : undefined);

const isFile = (value: unknown): value is Data & { _ref: string } => isObject(value) && own(value, '_kind') === 'asset' && typeof own(value, '_ref') === 'string';

/** `$."body"."content"[3]."attrs"."asset"` as `['body', 'content', 3, 'attrs', 'asset']`; null for anything else. */
export function stepsOf(path: string): (string | number)[] | null {
  if (!path.startsWith('$')) return null;
  const token = /\."((?:[^"\\]|\\.)*)"|\[(\d{1,9})\]/y;
  token.lastIndex = 1;
  const steps: (string | number)[] = [];
  while (token.lastIndex < path.length) {
    const found = token.exec(path);
    if (found === null) return null;
    if (found[2] !== undefined) steps.push(Number(found[2]));
    else {
      try {
        steps.push(JSON.parse(`"${found[1]}"`) as string);
      } catch {
        return null;
      }
    }
  }
  return steps.length > 0 ? steps : null;
}

const childOf = (value: unknown, step: string | number): unknown =>
  typeof step === 'number' ? (Array.isArray(value) ? value[step] : undefined) : isObject(value) ? own(value, step) : undefined;

/** `value` with what stands at `steps` replaced; only what is on the way there is copied. */
function replaceAt(value: unknown, steps: readonly (string | number)[], change: (found: Data) => Data): unknown {
  const [step, ...rest] = steps;
  if (step === undefined) return change(value as Data);
  if (typeof step === 'number') return (value as unknown[]).map((item, i) => (i === step ? replaceAt(item, rest, change) : item));
  return { ...(value as Data), [step]: replaceAt((value as Data)[step], rest, change) };
}

/** The object that holds a use's alt text, and the way to it: the field's own value, or the attributes of an image in a text. */
function holderAt(data: Data, path: string, assetId: string): { steps: (string | number)[]; holder: Data } | null {
  const steps = stepsOf(path);
  if (steps === null) return null;
  let value: unknown = data;
  const passed: unknown[] = [data];
  for (const step of steps) {
    value = childOf(value, step);
    passed.push(value);
  }
  if (!isFile(value) || value._ref !== assetId) return null;
  if (typeof own(value, 'alt') === 'string') return { steps, holder: value };
  const attrs = passed.at(-2);
  const node = passed.at(-3);
  return isObject(node) && node.type === 'image' && isObject(attrs) ? { steps: steps.slice(0, -1), holder: attrs } : null;
}

const answered = (holder: Data): boolean => (typeof own(holder, 'alt') === 'string' && (holder.alt as string).trim() !== '') || own(holder, 'decorative') === true;

/**
 * The document with the answer at the use the path leads to. `gone`: no such image stands there now, or it
 * has been answered since, by somebody else or in another tab, whose words are kept. `same`: it has this very
 * answer, as when the save went through and only its reply was lost.
 */
export function answerUse(data: Data, path: string, assetId: string, answer: AltAnswer): Data | 'gone' | 'same' {
  const found = holderAt(data, path, assetId);
  if (found === null) return 'gone';
  if (answered(found.holder)) {
    const { alt, decorative } = found.holder;
    return ('alt' in answer ? alt === answer.alt : alt === '' && decorative === true) ? 'same' : 'gone';
  }
  return replaceAt(data, found.steps, ({ decorative: _was, ...holder }) => ('alt' in answer ? { ...holder, alt: answer.alt } : { ...holder, alt: '', decorative: true })) as Data;
}

/** Every value of a document through `change`, the innermost first. */
function rebuild(value: unknown, change: (value: Data) => Data): unknown {
  if (Array.isArray(value)) return value.map((item) => rebuild(item, change));
  if (!isObject(value)) return value;
  return change(Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rebuild(child, change)])));
}

const withoutAnswer = ({ alt: _alt, decorative: _decorative, ...rest }: Data): Data => rest;

/**
 * The document without what its images say to a screen reader. Two documents that are the same without it
 * differ in nothing else, so publishing one over the other changes only that. A key called `alt` anywhere
 * else is a field of its own and stays.
 */
export const withoutAlts = (data: Data): Data =>
  rebuild(data, (value) => {
    if (isFile(value)) return withoutAnswer(value);
    return value.type === 'image' && isObject(value.attrs) ? { ...value, attrs: withoutAnswer(value.attrs) } : value;
  }) as Data;

/** The document with one file in another's place, wherever it stands, and how many places that was. Everything beside it stays. */
export function withFile(data: Data, from: string, to: string): { data: Data; places: number } {
  let places = 0;
  const swapped = rebuild(data, (value) => {
    if (!isFile(value) || value._ref !== from) return value;
    places += 1;
    return { ...value, _ref: to };
  }) as Data;
  return { data: swapped, places };
}
