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

/** What ./measure.ts times. */
export const measured = (): [string, string][] => [
  ['clip 500 x 500', clipOfShapes(500, 500)],
  ['clip 200 x 200', clipOfShapes(200, 200)],
  ['clip 100 x 100', clipOfShapes(100, 100)],
  ['clip 50 x 50', clipOfShapes(50, 50)],
  ['clip 2 x 2400', clipOfShapes(2, 2400)],
  ['clip 2400 x 2', clipOfShapes(2400, 2)],
  ['clip 1 x 4900', clipOfShapes(1, 4900)],
  ['clip 100, group of 2400', clipOfGroup(100, 2400)],
  ['clip 2400, group of 2400', clipOfGroup(2400, 2400)],
  ['30 nested groups, clip 20, 2000 under', clipsInGroups(30, 20, 2000)],
  ['clip scribble 20k x 200', clipOfPath(scribble(20_000), 200)],
  ['clip scribble 20k x 20', clipOfPath(scribble(20_000), 20)],
  ['clip scribble 20k x 2', clipOfPath(scribble(20_000), 2)],
  ['clip scribble 2k x 200', clipOfPath(scribble(2_000), 200)],
  ['clip scribble 2k x 20', clipOfPath(scribble(2_000), 20)],
  ['clip outlines 20k x 200', clipOfPath(outlines(20_000), 200)],
  ['clip outlines 20k x 20', clipOfPath(outlines(20_000), 20)],
  ['dashes 100', dashes(100)],
  ['gradient 2400 stops x 2400', gradientOfStops(2400, 2400)],
  ['gradient 2 stops x 4900', gradientOfStops(2, 4900)],
  ['gradient 2400 stops, chain 8, x 2400', gradientOfStops(2400, 2400, 8)],
  ['circles 4900', shapes(4900)],
  ['circles 4900, opacity', shapes(4900, ' opacity=".5"')],
  ['circles 4900, huge stroke', shapes(4900, ' stroke="red" stroke-width="1e6"')],
  ['circles 4900, stroke', shapes(4900, ' stroke="red" stroke-width="3"')],
  ['circles 4900, scaled up 1e6', shapes(4900, ' transform="scale(1000000)"')],
  ['circles 4900, scaled down then up', shapes(4900, ' transform="scale(1e6) scale(1e-6)"')],
  ['faded groups 4800, 30 deep', faded(4800, 30)],
  ['faded groups 2400, 1 deep', faded(2400, 1)],
  ['scribble 20k', onePath(scribble(20_000))],
  ['scribble 50k', onePath(scribble(50_000))],
  ['scribble 100k', onePath(scribble(100_000))],
  ['scribble 500k', onePath(scribble(500_000))],
  ['scribble 100k, round stroke', onePath(scribble(100_000), ' stroke="red" stroke-width="20" stroke-linejoin="round" stroke-linecap="round"')],
  ['outlines 100k', onePath(outlines(100_000))],
  ['outlines 500k', onePath(outlines(500_000))],
  ['outlines 500k, round stroke', onePath(outlines(500_000), ' stroke="red" stroke-width="2" stroke-linejoin="round"')],
  ['huge coordinates', onePath(scribble(20_000).replace(/\d+/g, (n) => `${n}e7`))],
];
