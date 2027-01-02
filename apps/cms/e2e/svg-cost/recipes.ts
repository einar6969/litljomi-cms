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
/** `n` curves from side to side, each crossing the others several times, in one path. */
export function bigCurves(n: number, seed = 122): string {
  const next = numbers(seed);
  const spot = () => `${Math.floor(next() * SIDE)} ${Math.floor(next() * SIDE)}`;
  return onePath(`M${spot()}${many(n, () => `C${spot()} ${spot()} ${spot()}`)}`);
}
/** `n` groups, each faded by itself, `deep` in one another. */
export const faded = (n: number, deep: number) => file(many(Math.floor(n / deep), () => `${'<g opacity=".9">'.repeat(deep)}${circle}${'</g>'.repeat(deep)}`));

const painted = ' stroke="red" stroke-width="3" opacity=".5"';
/** As `outlines`, in paths of `each` characters: a whole file of them. */
export const sheet = (paths: number, each: number) => file(many(paths, (i) => `<path d="${outlines(each, i + 1)}"/>`));

/** Every bound nearly reached in one file. */
const everything = file(
  `<clipPath id="a">${circle.repeat(77)}</clipPath><linearGradient id="g"><stop stop-color="red"/><stop offset="1"/></linearGradient>` +
    plate(' clip-path="url(#a)" fill="url(#g)"').repeat(31) + plate(' fill="url(#g)"').repeat(95) + `<path d="${scribble(3_500)}"/>` +
    '<circle cx="500" cy="500" r="400" stroke="red" stroke-width="3" fill-opacity=".5" stroke-opacity=".5"/>'.repeat(780),
);

/** What ./measure.ts times: at each bound, and some way over it, so that the margin is seen. */
export const measured = (): [name: string, svg: string][] => [
  ['layers: clip of 2, used 32 times', clipOfShapes(2, 32)],
  ['layers: clip of 2, used 512 times', clipOfShapes(2, 512)],
  ['layers: 32 faded groups side by side', faded(32, 1)],
  ['layers: 30 faded groups, 30 deep', faded(30, 30)],
  ['layers: 512 faded groups side by side', faded(512, 1)],
  ['layers: 32 shapes, stroked and faded', shapes(32, painted)],
  ['layers: 512 shapes, stroked and faded', shapes(512, painted)],
  ['clips: 78 circles x 32 uses', clipOfShapes(78, 32)],
  ['clips: 312 circles x 32 uses', clipOfShapes(312, 32)],
  ['clips: 990 circles x 2 uses', clipOfShapes(990, 2)],
  ['clips: 2 circles around a group of 990', clipOfGroup(2, 990)],
  ['clips: 30 groups deep, 2 circles each, 40 shapes', clipsInGroups(30, 2, 40)],
  ['clips: 2,400 characters across, 2 uses', clipOfPath(scribble(2_400), 2)],
  ['clips: 2,400 characters across, 32 uses', clipOfPath(scribble(2_400), 32)],
  ['clips: 78,000 characters of outlines, 2 uses', clipOfPath(outlines(78_000), 2)],
  ['gradients: 2 stops, 128 shapes', gradientOfStops(2, 128)],
  ['gradients: 64 stops through 8 others, 128 shapes', gradientOfStops(64, 128, 8)],
  ['gradients: 2 stops, 990 shapes', gradientOfStops(2, 990)],
  ['crossings: 3,500 characters across', onePath(scribble(3_500))],
  ['crossings: 10,000 characters across', onePath(scribble(10_000))],
  ['crossings: 20,000 characters across', onePath(scribble(20_000))],
  ['crossings: 250 curves across', bigCurves(250)],
  ['crossings: 1,000 curves across', bigCurves(1_000)],
  ['size: 990 circles', shapes(990)],
  ['size: 990 circles, half-filled and stroked', shapes(990, ' stroke="red" stroke-width="3" fill-opacity=".5" stroke-opacity=".5"')],
  ['size: 990 circles, a stroke of 1e6', shapes(990, ' stroke="red" stroke-width="1e6"')],
  ['size: 990 circles, scaled up and down again', shapes(990, ' transform="scale(1e6) scale(1e-6)"')],
  ['size: 260,000 characters of outlines', onePath(outlines(260_000))],
  ['size: 260,000 characters of outlines, round stroke', onePath(outlines(260_000), ' stroke="red" stroke-width="2" stroke-linejoin="round"')],
  ['all: every bound nearly reached at once', everything],
  ['size: 500 KB of outlines in five paths', sheet(5, 100_000)],
];
