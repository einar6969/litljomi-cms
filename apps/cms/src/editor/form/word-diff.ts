// A small comparison of two texts by their words, for the version beside the site's (decision 111.2).

export type Segment = { text: string; changed: boolean };

export type WordDiff = {
  a: Segment[];
  b: Segment[];
  /** Where the two first differ, in characters: the same place in both. */
  first: number;
};

/** The most the comparison weighs, words times words: past it the whole stretch that differs is marked as one. */
const MAX_CELLS = 1_000_000;

/** Words, the space between them, and every other character by itself. */
const tokensOf = (text: string): string[] => text.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];

const isSpace = (token: string): boolean => /^\s/.test(token);
const isWord = (token: string): boolean => /^[\p{L}\p{N}]/u.test(token);

/**
 * What differs between two texts, on both sides: the longest run of words they share, in order, is
 * unmarked and the rest is `changed`. What they begin and end with alike is set aside first, so a small
 * change in a long text costs little; where the middle is still too long, all of it is marked. Beside no
 * text at all, nothing is: every word would be.
 */
export function diffWords(a: string, b: string): WordDiff {
  if (a === '' || b === '') return { a: whole(a), b: whole(b), first: 0 };
  const as = tokensOf(a);
  const bs = tokensOf(b);
  let start = 0;
  while (start < as.length && start < bs.length && as[start] === bs[start]) start += 1;
  let end = 0;
  while (end < as.length - start && end < bs.length - start && as[as.length - 1 - end] === bs[bs.length - 1 - end]) end += 1;

  const n = as.length - start - end;
  const m = bs.length - start - end;
  const changedA = as.map((_, i) => i >= start && i < start + n);
  const changedB = bs.map((_, i) => i >= start && i < start + m);
  if (n * m <= MAX_CELLS) {
    // The longest common subsequence of the middles, from their ends.
    const width = m + 1;
    const longest = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1)
      for (let j = m - 1; j >= 0; j -= 1)
        longest[i * width + j] = as[start + i] === bs[start + j] ? longest[(i + 1) * width + j + 1]! + 1 : Math.max(longest[(i + 1) * width + j]!, longest[i * width + j + 1]!);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (as[start + i] === bs[start + j]) {
        changedA[start + i] = false;
        changedB[start + j] = false;
        i += 1;
        j += 1;
      } else if (longest[(i + 1) * width + j]! >= longest[i * width + j + 1]!) i += 1;
      else j += 1;
    }
  }
  return { a: segments(as, changedA), b: segments(bs, changedB), first: as.slice(0, start).join('').length };
}

const whole = (text: string): Segment[] => (text === '' ? [] : [{ text, changed: false }]);

/**
 * The tokens in runs. A space is marked only between two marked tokens, and the punctuation before the
 * first marked word isn't, so a mark begins at a word (unless punctuation is all that changed).
 */
function segments(tokens: readonly string[], changed: readonly boolean[]): Segment[] {
  const marked = tokens.map((text, i) => (isSpace(text) ? changed[i - 1] === true && changed[i + 1] === true : changed[i]!));
  for (let i = 0; i < tokens.length; i += 1) {
    if (!marked[i] || marked[i - 1]) continue;
    let word = i;
    while (marked[word] && !isWord(tokens[word]!)) word += 1;
    if (marked[word]) marked.fill(false, i, word);
  }
  const out: Segment[] = [];
  tokens.forEach((text, i) => {
    const last = out.at(-1);
    if (last?.changed === marked[i]) last!.text += text;
    else out.push({ text, changed: marked[i]! });
  });
  return out;
}

/** The characters shown of a long text, and those before its first difference. */
const EXCERPT = 300;
const LEAD = 40;

/**
 * A long text cut to EXCERPT characters, around `first` when that lies past them, so that two sides
 * never read alike because of the cut. Null when the text is short enough to stand whole.
 */
export function excerpt(parts: readonly Segment[], first: number): Segment[] | null {
  const length = parts.reduce((sum, s) => sum + s.text.length, 0);
  if (length <= EXCERPT) return null;
  const from = first > EXCERPT - LEAD ? Math.min(first, length) - LEAD : 0;
  const out: Segment[] = from > 0 ? [{ text: '…', changed: false }] : [];
  let at = 0;
  for (const s of parts) {
    const text = s.text.slice(Math.max(0, from - at), Math.max(0, from + EXCERPT - at));
    if (text !== '') out.push({ text, changed: s.changed });
    at += s.text.length;
  }
  if (from + EXCERPT < length) out.push({ text: '…', changed: false });
  return out;
}
