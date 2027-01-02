// Files that cost a browser far more to draw than to fetch, as recipes: nothing large is kept here. The unit tests
// hold what the reader (src/lib/svg.ts) says of each, and ./measure.ts times them in real engines, by hand.

const SIDE = 1_000;
const file = (inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIDE} ${SIDE}">${inside}</svg>`;
const many = (n: number, of: (i: number) => string) => Array.from({ length: n }, (_, i) => of(i)).join('');

/** The same numbers every time. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => (state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff) / 0x7fffffff;
}

/** About `length` characters of lines from anywhere to anywhere: every one crosses most of the others. */
export function scribble(length: number, seed = 122): string {
  const next = numbers(seed);
  const spot = () => `${Math.floor(next() * SIDE)} ${Math.floor(next() * SIDE)}`;
  let d = `M${spot()}`;
  while (d.length < length) d += `L${spot()}`;
  return d.slice(0, d.lastIndexOf('L'));
}

/** About `length` characters as a drawing program writes an outline: small closed shapes of short curves, side by side. */
export function outlines(length: number, seed = 122): string {
  const next = numbers(seed);
  const step = () => (next() * 8 - 4).toFixed(2);
  let d = '';
  while (d.length < length) {
    d += `M${(next() * SIDE).toFixed(2)},${(next() * SIDE).toFixed(2)}`;
    for (let i = 0; i < 20; i++) d += `c${step()},${step()},${step()},${step()},${step()},${step()}`;
    d += 'z';
  }
  return d;
}

const circle = '<circle cx="500" cy="500" r="400"/>';
const plate = (more = '') => `<rect width="${SIDE}" height="${SIDE}"${more}/>`;

/** One clip of `shapes` circles, used by `uses` shapes. */
export const clipOfShapes = (shapes: number, uses: number) => file(`<clipPath id="a">${circle.repeat(shapes)}</clipPath>${plate(' clip-path="url(#a)"').repeat(uses)}`);
/** One clip of one path, used by `uses` shapes. */
export const clipOfPath = (d: string, uses: number) => file(`<clipPath id="a"><path d="${d}"/></clipPath>${plate(' clip-path="url(#a)"').repeat(uses)}`);
/** One clip used once, by a group of `uses` shapes. */
export const clipOfGroup = (shapes: number, uses: number) => file(`<clipPath id="a">${circle.repeat(shapes)}</clipPath><g clip-path="url(#a)">${plate().repeat(uses)}</g>`);
/** `each` clips of `shapes` circles, each used by `uses` shapes: small products that add up. */
export const manyClips = (each: number, shapes: number, uses: number) =>
  file(many(each, (i) => `<clipPath id="a${i}">${circle.repeat(shapes)}</clipPath>${plate(` clip-path="url(#a${i})"`).repeat(uses)}`));
/** `groups` groups in one another, each with a clip of its own, around `uses` shapes. */
export const clipsInGroups = (groups: number, shapes: number, uses: number) =>
  file(`${many(groups, (i) => `<clipPath id="a${i}">${circle.repeat(shapes)}</clipPath>`)}${many(groups, (i) => `<g clip-path="url(#a${i})">`)}${plate().repeat(uses)}${'</g>'.repeat(groups)}`);
export const dashes = (lines: number) => file(`<path stroke="red" stroke-dasharray=".001" d="M0 0L${SIDE} ${SIDE}"/>`.repeat(lines));
/** One gradient of `stops`, used by `uses` shapes, through a chain of `chain` others. */
export const gradientOfStops = (stops: number, uses: number, chain = 0) =>
  file(
    `<linearGradient id="g0">${many(stops, (i) => `<stop offset="${(i / stops).toFixed(4)}" stop-color="${i % 2 ? 'red' : 'blue'}"/>`)}</linearGradient>` +
      many(chain, (i) => `<linearGradient id="g${i + 1}" href="#g${i}"/>`) +
      plate(` fill="url(#g${chain})"`).repeat(uses),
  );
export const shapes = (n: number, more = '') => file(`<circle cx="500" cy="500" r="400"${more}/>`.repeat(n));
export const onePath = (d: string, more = '') => file(`<path d="${d}"${more}/>`);
/** `n` groups, each faded by itself, `deep` in one another. */
export const faded = (n: number, deep: number) => file(many(Math.floor(n / deep), () => `${'<g opacity=".9">'.repeat(deep)}${circle}${'</g>'.repeat(deep)}`));

const painted = ' stroke="red" stroke-width="3" opacity=".5"';
/** As `outlines`, in paths of `each` characters: a whole file of them. */
const sheet = (paths: number, each: number) => file(many(paths, (i) => `<path d="${outlines(each, i + 1)}"/>`));

/**
 * What ./measure.ts times, in the order the questions stand in docs/plans/svg-files.md. None is meant to take
 * minutes: the ones that did (a clip of 500 used 500 times, dashes of .001) are refused, and known.
 */
export const measured = (): [name: string, svg: string][] => [
  // What one layer costs, and whether 64 of them are well under a second.
  ['layers: clip of 2, used 32 times', clipOfShapes(2, 32)],
  ['layers: clip of 2, used 64 times', clipOfShapes(2, 64)],
  ['layers: clip of 2, used 128 times', clipOfShapes(2, 128)],
  ['layers: 64 faded groups side by side', faded(64, 1)],
  ['layers: 60 faded groups, 30 deep', faded(60, 30)],
  ['layers: 512 faded groups side by side', faded(512, 1)],
  // The work of clips, at the bound of 5,000 and at four times it.
  ['clips: 78 circles x 64 uses', clipOfShapes(78, 64)],
  ['clips: 312 circles x 64 uses', clipOfShapes(312, 64)],
  ['clips: 2,500 circles x 2 uses', clipOfShapes(2_450, 2)],
  ['clips: 2 circles around a group of 2,450', clipOfGroup(2, 2_450)],
  ['clips: 30 groups deep, 5 circles each, 33 shapes', clipsInGroups(30, 5, 33)],
  ['clips: 30 groups deep, 5 circles each, 133 shapes', clipsInGroups(30, 5, 133)],
  ['clips: 2,400 characters across, 64 uses', clipOfPath(scribble(2_400), 64)],
  ['clips: 9,600 characters across, 64 uses', clipOfPath(scribble(9_600), 64)],
  ['clips: 78,000 characters of outlines, 2 uses', clipOfPath(outlines(78_000), 2)],
  // What should follow the file's size, at the most the size allows.
  ['size: 4,900 circles', shapes(4_900)],
  ['size: 4,900 circles, stroked and faded', shapes(4_900, painted)],
  ['size: 4,900 circles, a stroke of 1e6', shapes(4_900, ' stroke="red" stroke-width="1e6"')],
  ['size: 4,900 circles, scaled by 1e6', shapes(4_900, ' transform="scale(1000000)"')],
  ['size: 4,900 circles, scaled up and down again', shapes(4_900, ' transform="scale(1e6) scale(1e-6)"')],
  ['size: a gradient of 64 stops, 4,800 shapes', gradientOfStops(64, 4_800)],
  ['size: a gradient of 64 stops through 8 others, 4,800 shapes', gradientOfStops(64, 4_800, 8)],
  ['size: coordinates of 1e9', onePath(scribble(20_000).replace(/\d+/g, (n) => `${n}e6`))],
  // The length of a path: as drawn, and at random.
  ['path: 100,000 characters of outlines', onePath(outlines(100_000))],
  ['path: 260,000 characters of outlines', onePath(outlines(260_000))],
  ['path: 260,000 characters of outlines, round stroke', onePath(outlines(260_000), ' stroke="red" stroke-width="2" stroke-linejoin="round"')],
  ['path: 1 MB of outlines in ten paths', sheet(10, 100_000)],
  ['path: 10,000 characters across', onePath(scribble(10_000))],
  ['path: 20,000 characters across', onePath(scribble(20_000))],
  ['path: 50,000 characters across', onePath(scribble(50_000))],
  ['path: 100,000 characters across', onePath(scribble(100_000))],
  ['path: 260,000 characters across', onePath(scribble(260_000))],
];
