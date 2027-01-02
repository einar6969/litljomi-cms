// How long real engines take to draw an SVG, for the bounds in src/lib/svg.ts. Run by hand from apps/cms, alone on the
// machine; it needs no stack. One engine at a time, and a new browser for every file, closed before the next:
//
//   ENGINE=chromium node e2e/svg-cost/measure.ts                 the recipes, and what the reader says of each
//   ENGINE=webkit   node e2e/svg-cost/measure.ts <folder> ...    the .svg files in those folders, as their public copies
//
// A time is from the picture's address being set to the page having been painted with it (a screenshot returned), less
// the same for an empty picture. What counts is the least of RUNS (3): other work on the machine can only make a
// drawing slower. Every run is shown after it, and the machine's load. A file that takes LIMIT_MS is given up, and not
// tried again. RUNS=1 and ONLY=<part of a name> take less.
import { readdirSync, readFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, type Browser } from '@playwright/test';
import { publicSvg, readSvg } from '../../src/lib/svg.ts';
import { measured } from './recipes.ts';

const RUNS = Number(process.env.RUNS ?? 3);
const LIMIT_MS = Number(process.env.LIMIT_MS ?? 20_000);
/** CSS pixels, on a screen of two to one: a large logo. */
const BOX = 300;
const engine = { chromium, webkit }[process.env.ENGINE ?? ''];
if (engine === undefined) throw new Error('ENGINE=chromium or ENGINE=webkit: one at a time');

async function once(browser: Browser, svg: string): Promise<number> {
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 600, height: 400 } });
  page.setDefaultTimeout(LIMIT_MS);
  await page.route('**/*', (route) =>
    route.fulfill(route.request().url().endsWith('.svg') ? { contentType: 'image/svg+xml', body: svg } : { contentType: 'text/html', body: `<body><img width="${BOX}" height="${BOX}">` }),
  );
  await page.goto('http://cost.test/');
  const began = performance.now();
  const drawn = (async () => {
    await page.evaluate(
      () =>
        new Promise<void>((done, failed) => {
          const img = document.querySelector('img')!;
          img.onload = () => done();
          img.onerror = () => failed(new Error('not drawn'));
          img.src = '/a.svg';
        }),
    );
    await page.screenshot({ timeout: LIMIT_MS });
    return performance.now() - began;
  })();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<number>((resolve) => (timer = setTimeout(() => resolve(Infinity), LIMIT_MS)));
  // Given up, the browser is closed under it, which ends it one way or another.
  drawn.catch(() => undefined);
  const time = await Promise.race([drawn, late]).finally(() => clearTimeout(timer));
  if (time !== Infinity) await page.close();
  return time;
}

/** Every run of one file, in a browser of its own, the fastest first. */
async function runs(svg: string): Promise<number[]> {
  const browser = await engine!.launch();
  try {
    const times: number[] = [];
    while (times.length < RUNS && !times.includes(Infinity)) times.push(await once(browser, svg));
    return times.sort((a, b) => a - b);
  } finally {
    await browser.close();
  }
}

const folders = process.argv.slice(2);
const files: [name: string, svg: string][] =
  folders.length === 0
    ? measured()
    : folders.flatMap((folder) =>
        readdirSync(folder, { recursive: true, encoding: 'utf8' })
          .filter((name) => name.endsWith('.svg'))
          .map((name): [string, string] => [name, readFileSync(join(folder, name), 'utf8')]),
      );

const [idle] = (await runs('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>')) as [number];
for (const [name, svg] of files.filter(([name]) => name.includes(process.env.ONLY ?? ''))) {
  const bytes = new TextEncoder().encode(svg);
  const read = readSvg(bytes);
  const drawn = read.ok ? new TextDecoder().decode(publicSvg(bytes)) : svg;
  const longest = Math.max(0, ...[...drawn.matchAll(/ d="([^"]*)"/g)].map((m) => m[1]!.length));
  const times = (await runs(drawn)).map((time) => (time === Infinity ? `over ${LIMIT_MS}` : String(Math.round(time - idle))));
  console.log([times[0], 'ms', `runs ${times.join(' ')}`, `load ${loadavg()[0]!.toFixed(1)}`, `${Math.round(svg.length / 1024)} KB`, `longest path ${longest}`, read.ok ? 'taken' : `refused (${read.reason}: ${read.detail})`, name].join('\t'));
}
