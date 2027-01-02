// How long real engines take to draw an SVG, for the bounds in src/lib/svg.ts. Run by hand from apps/cms, on a quiet
// machine; it needs no stack:
//
//   node e2e/svg-cost/measure.ts                 the recipes, and what the reader says of each
//   node e2e/svg-cost/measure.ts <folder> ...    the .svg files in those folders (their public copies), slowest first
//
// A time is from the picture's address being set to the page having been painted with it (a screenshot returned),
// less the same for an empty picture: the median of RUNS, each in a new page.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit, type Browser } from '@playwright/test';
import { publicSvg, readSvg } from '../../src/lib/svg.ts';
import * as recipe from './recipes.ts';

const RUNS = Number(process.env.RUNS ?? 3);
const LIMIT_MS = 60_000;
/** CSS pixels, on a screen of two to one. */
const BOX = 300;

async function once(browser: Browser, svg: string): Promise<number> {
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 600, height: 400 } });
  try {
    await page.route('**/*', (route) => (route.request().url().endsWith('.svg') ? route.fulfill({ contentType: 'image/svg+xml', body: svg }) : route.fulfill({ contentType: 'text/html', body: `<body><img width="${BOX}" height="${BOX}">` })));
    await page.goto('http://cost.test/');
    const began = performance.now();
    await page.evaluate(() => new Promise<void>((done, failed) => {
      const img = document.querySelector('img')!;
      img.onload = () => done();
      img.onerror = () => failed(new Error('not drawn'));
      img.src = '/a.svg';
    }));
    await page.screenshot({ timeout: LIMIT_MS });
    return performance.now() - began;
  } catch (error) {
    if (error instanceof Error && /Timeout/.test(error.message)) return Infinity;
    throw error;
  } finally {
    await page.close().catch(() => undefined);
  }
}

async function median(browser: Browser, svg: string): Promise<number> {
  const times: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    times.push(await once(browser, svg));
    // A file as slow as this needs no second opinion.
    if (times[0]! > 20_000) break;
  }
  return times.sort((a, b) => a - b)[Math.floor(times.length / 2)]!;
}

const files: [string, string][] = [];
const folders = process.argv.slice(2);
if (folders.length === 0) for (const [name, svg] of recipe.measured()) files.push([name, svg]);
for (const folder of folders)
  for (const name of readdirSync(folder, { recursive: true, encoding: 'utf8' }))
    if (name.endsWith('.svg')) files.push([join(folder, name), readFileSync(join(folder, name), 'utf8')]);

const engines = await Promise.all([chromium.launch(), webkit.launch()]);
const empty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>';
const idle = [await median(engines[0], empty), await median(engines[1], empty)];
const rows = [];
for (const [name, svg] of files) {
  const read = readSvg(new TextEncoder().encode(svg));
  const drawn = read.ok ? new TextDecoder().decode(publicSvg(new TextEncoder().encode(svg))) : svg;
  if (folders.length > 0 && !read.ok) {
    console.log(`refused (${read.reason}: ${read.detail}): ${name}`);
    continue;
  }
  const times = [(await median(engines[0], drawn)) - idle[0]!, (await median(engines[1], drawn)) - idle[1]!];
  const longest = Math.max(0, ...[...drawn.matchAll(/ d="([^"]*)"/g)].map((m) => m[1]!.length));
  const row = { name, kb: Math.round(svg.length / 1024), longest, chromium: Math.round(times[0]!), webkit: Math.round(times[1]!), reader: read.ok ? 'taken' : `${read.reason}: ${read.detail}` };
  rows.push(row);
  if (folders.length === 0) console.log(JSON.stringify(row));
}
if (folders.length > 0) console.table(rows.sort((a, b) => Math.max(b.chromium, b.webkit) - Math.max(a.chromium, a.webkit)));
await Promise.all(engines.map((engine) => engine.close()));
