// Pasted HTML, tidied before the rich-text parser reads it (spec §5.4: the parser keeps only the v1
// node set; enhancement A10, from the editor probe). The parser itself is not changed: this only
// rewrites what Word and web pages put on the clipboard into the shapes the v1 schema already has.
//
// - Word writes a list as paragraphs marked `mso-list`, each with its bullet or number typed in a
//   span; they become real bullet and numbered lists, nested by Word's level. Paragraphs that start
//   with a typed bullet (•, ·, ▪) become a bullet list too.
// - A level-1 heading becomes level 2 (v1 has levels 2 and 3; the parser made it a paragraph).
// - A table's cells become one paragraph each (the parser ran bare cell text together), and images
//   are taken out. Both are reported, so the editor is told in one line.
//
// In a field whose `tables` option is on (decision 122.4), a table stays one, in the standard shape: a
// line of text in each cell, merged cells split (the first keeps the words), headings where the
// first row or column was marked as such. One over the bounds is taken out whole and reported, never cut.
import { RICH_TEXT_TABLE_MAX_CAPTION, RICH_TEXT_TABLE_MAX_COLUMNS, RICH_TEXT_TABLE_MAX_ROWS } from '@litljomi/rich-text';
import { COMPONENT_ATTRIBUTE, COMPONENT_KEY } from '@litljomi/rich-text/editor';
import { t } from '@/i18n/is';

/** What a paste lost. `tables`: tables whose text came as paragraphs, in a field without them. The rest are there only when they happened. */
export type Dropped = {
  images: boolean;
  tables: boolean;
  /** A table over the bounds, left out. */
  tooLarge?: true;
  /** A component („Innskot“) this field can't be given: another field's, or copied in another window. */
  components?: true;
  /** Words that stood in a table's cells gave way to copied cells. */
  replaced?: true;
};

/** What the field takes beyond the text every field does. */
export type Takes = { tables?: boolean; components?: readonly string[] };

const BULLET = /^[\s ]*[•·▪◦‣⁃]+[\s ]+/;
const ORDERED_MARKER = /^\(?(\d{1,6}|[a-z]{1,5}|[A-Z]{1,5})[.)]$/;
const MSO_LIST = /mso-list:\s*[^;\s'"]+\s+level(\d{1,2})/i;
const MSO_IGNORE = /mso-list:\s*ignore/i;
/** Elements whose children are paragraphs, where a run of list paragraphs can be. */
const CONTAINERS = new Set(['BODY', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'BLOCKQUOTE']);

type Item = { level: number; ordered: boolean; start: number };

function rename(el: Element, tag: string): Element {
  const next = el.ownerDocument.createElement(tag);
  next.append(...el.childNodes);
  el.replaceWith(next);
  return next;
}

/** The first text node inside `el`, in document order. */
function firstText(el: Element): Text | null {
  const walker = el.ownerDocument.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  return walker.nextNode() as Text | null;
}

/** A Word list paragraph's level and kind, with its typed marker removed; null for any other element. */
function listItemOf(el: Element): Item | null {
  if (el.tagName !== 'P') return null;
  const level = MSO_LIST.exec(el.getAttribute('style') ?? '');
  if (level || /\bMsoListParagraph/i.test(el.getAttribute('class') ?? '')) {
    const marker = [...el.querySelectorAll('span')].find((span) => MSO_IGNORE.test(span.getAttribute('style') ?? ''));
    const text = (marker?.textContent ?? '').replace(/[\s ]+/g, '');
    marker?.remove();
    const ordered = ORDERED_MARKER.test(text);
    const number = ordered ? /^\(?(\d+)/.exec(text) : null;
    if (!marker) stripBullet(el);
    return { level: level ? Math.max(1, Number(level[1])) : 1, ordered, start: number ? Number(number[1]) : 1 };
  }
  return stripBullet(el) ? { level: 1, ordered: false, start: 1 } : null;
}

/** Removes a typed bullet at the start of the paragraph's text; false when there is none. */
function stripBullet(el: Element): boolean {
  const text = firstText(el);
  if (!text || !BULLET.test(text.data)) return false;
  text.data = text.data.replace(BULLET, '');
  return true;
}

type Open = { level: number; ordered: boolean; list: Element };

/** Turns each run of list paragraphs among `container`'s children into a nested list. */
function listify(container: Element): void {
  const doc = container.ownerDocument;
  let open: Open[] = [];
  for (const child of [...container.childNodes]) {
    if (child.nodeType === 8 /* comment */ || (child.nodeType === 3 && (child.textContent ?? '').trim() === '')) continue;
    if (child.nodeType !== 1) {
      open = [];
      continue;
    }
    const el = child as Element;
    const item = listItemOf(el);
    if (!item) {
      open = [];
      if (CONTAINERS.has(el.tagName)) listify(el);
      continue;
    }
    while (open.length > 0 && open.at(-1)!.level > item.level) open.pop();
    if (open.length > 0 && open.at(-1)!.level === item.level && open.at(-1)!.ordered !== item.ordered) open.pop();
    let top = open.at(-1);
    if (!top || top.level < item.level) {
      const list = doc.createElement(item.ordered ? 'ol' : 'ul');
      if (item.ordered && item.start > 1) list.setAttribute('start', String(item.start));
      if (top) {
        const last = top.list.lastElementChild ?? top.list.appendChild(doc.createElement('li'));
        last.append(list);
      } else {
        el.before(list);
      }
      top = { level: item.level, ordered: item.ordered, list };
      open.push(top);
    }
    const li = doc.createElement('li');
    const p = doc.createElement('p');
    p.append(...el.childNodes);
    li.append(p);
    top.list.append(li);
    el.remove();
  }
}

/** Replaces a table with its caption and its cells, each its own block, in reading order. */
function flattenTable(table: Element): void {
  const doc = table.ownerDocument;
  const cells = [...table.querySelectorAll(':scope > caption'), ...[...table.querySelectorAll('td, th')].filter((cell) => cell.closest('table') === table)];
  const blocks: Element[] = [];
  for (const cell of cells) {
    if ((cell.textContent ?? '').trim() === '') continue;
    const block = doc.createElement('div');
    block.append(...cell.childNodes);
    blocks.push(block);
  }
  table.replaceWith(...blocks);
}

/** Takes an image out, and the paragraph it leaves empty. */
function removeImage(img: Element): void {
  const parent = img.parentElement;
  img.remove();
  if (parent && parent.tagName === 'P' && (parent.textContent ?? '').trim() === '' && parent.querySelector('img, br') === null) parent.remove();
}

// ---- Tables, in a field that takes them ---------------------------------------------------------

const BLOCKS = 'address, article, aside, blockquote, caption, center, dd, div, dl, dt, figure, figcaption, footer, h1, h2, h3, h4, h5, h6, header, hr, li, main, nav, ol, p, pre, section, table, tbody, td, tfoot, th, thead, tr, ul';
const isHidden = (el: Element): boolean => /display:\s*none/i.test(el.getAttribute('style') ?? '');
const oneLine = (text: string | null | undefined): string => (text ?? '').replace(/[\s\u00a0]+/g, ' ').trim();

/** A cell's words as one line with their marks: what ended a block or a line is a space. */
function lineOf(cell: Element): Node[] {
  const doc = cell.ownerDocument;
  if (oneLine(cell.textContent) === '') return [];
  for (const br of cell.querySelectorAll('br')) br.replaceWith(' ');
  for (const block of cell.querySelectorAll(BLOCKS)) block.replaceWith(' ', ...block.childNodes, ' ');
  for (const text of textsOf(cell)) text.data = text.data.replace(/[\u2028\u2029]/g, ' ');
  // A spreadsheet sets bold and italic on the cell itself.
  const style = cell.getAttribute('style') ?? '';
  let nodes: Node[] = [...cell.childNodes];
  for (const [tag, on] of [['b', /font-weight:\s*(bold|[6-9]00)/i.test(style)], ['i', /font-style:\s*italic/i.test(style)]] as const) {
    if (!on) continue;
    const mark = doc.createElement(tag);
    mark.append(...nodes);
    nodes = [mark];
  }
  return nodes;
}

function textsOf(el: Element): Text[] {
  const walker = el.ownerDocument.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  const out: Text[] = [];
  while (walker.nextNode()) out.push(walker.currentNode as Text);
  return out;
}

const span = (cell: Element, name: 'colspan' | 'rowspan'): number => {
  const n = Number(cell.getAttribute(name) ?? '1');
  return Number.isSafeInteger(n) && n > 1 ? n : 1;
};

const cellsOf = (row: Element): Element[] => [...row.children].filter((child) => child.tagName === 'TD' || child.tagName === 'TH');
/** A row that is there for its measures alone, as Excel's last one: hidden, with no words. One with words is a row, hidden or not. */
const isBlankHidden = (row: Element): boolean => isHidden(row) && oneLine(row.textContent) === '';
/** How many rows are looked at, those that are no rows included. */
const ROWS_LOOKED_AT = 10 * RICH_TEXT_TABLE_MAX_ROWS;

/**
 * The table's cells by row and column, each merged cell at its first place and nothing at the others;
 * null when it is over the bounds. It is laid out over every row, since a cell merged downwards counts
 * those without cells of their own too; only then are the rows left out that hold nothing at all.
 */
function gridOf(rows: readonly Element[]): (Element | null)[][] | null {
  if (rows.length > ROWS_LOOKED_AT) return null;
  const grid: (Element | null)[][] = rows.map(() => []);
  for (const [r, row] of rows.entries()) {
    let c = 0;
    for (const cell of cellsOf(row)) {
      while (grid[r]![c] !== undefined) c += 1;
      const width = span(cell, 'colspan');
      if (c + width > RICH_TEXT_TABLE_MAX_COLUMNS) return null;
      // A cell that is said to reach past the last row ends there.
      for (let down = 0; down < span(cell, 'rowspan') && r + down < rows.length; down += 1) {
        for (let across = 0; across < width; across += 1) grid[r + down]![c + across] ??= down === 0 && across === 0 ? cell : null;
      }
      c += width;
    }
  }
  const kept = grid.filter((row, r) => row.length > 0 && !isBlankHidden(rows[r]!));
  if (kept.length > RICH_TEXT_TABLE_MAX_ROWS) return null;
  const width = Math.max(...kept.map((row) => row.length));
  return kept.map((row) => Array.from({ length: width }, (_, c) => row[c] ?? null));
}

/** Puts a table into the standard shape where it stands. False: it is over the bounds and was taken out. */
function standardTable(table: Element, fromEditor: boolean): boolean {
  const doc = table.ownerDocument;
  const rows = [...table.querySelectorAll('tr')].filter((row) => row.closest('table') === table);
  if (!rows.some((row) => cellsOf(row).length > 0 && !isBlankHidden(row))) {
    // No cells: what words there are (a caption's) are a paragraph.
    const words = doc.createElement('p');
    words.textContent = oneLine(table.textContent);
    if (words.textContent === '') table.remove();
    else table.replaceWith(words);
    return true;
  }
  const grid = gridOf(rows);
  if (grid === null) {
    table.remove();
    return false;
  }
  const caption = oneLine([...table.querySelectorAll(':scope > caption')].map((each) => each.textContent).join(' '));
  // One cell copied from a spreadsheet is words, not a table.
  if (!fromEditor && grid.length === 1 && grid[0]!.length === 1 && caption === '') {
    const words = doc.createElement('div');
    words.append(...lineOf(grid[0]![0]!));
    table.replaceWith(words);
    return true;
  }
  const isHeading = (cell: Element | null | undefined): boolean => cell === null || cell?.tagName === 'TH';
  const headingRow = table.getAttribute('data-heading-row') ?? String(grid[0]![0]?.closest('thead') != null || grid[0]!.every(isHeading));
  const headingColumn = table.getAttribute('data-heading-column') ?? String(grid.length > 1 && grid.slice(1).every((row) => isHeading(row[0])) && grid.slice(1).some((row) => row[0] !== null));
  const body = doc.createElement('tbody');
  for (const row of grid) {
    const tr = doc.createElement('tr');
    for (const cell of row) {
      const td = doc.createElement('td');
      if (cell) td.append(...lineOf(cell));
      tr.append(td);
    }
    body.append(tr);
  }
  table.replaceChildren(body);
  // A caption that is too long to be one is a paragraph above the table: nothing is cut.
  if (caption !== '' && caption.length <= RICH_TEXT_TABLE_MAX_CAPTION) {
    const title = doc.createElement('caption');
    title.textContent = caption;
    table.prepend(title);
  } else if (caption !== '') {
    const above = doc.createElement('p');
    above.textContent = caption;
    table.before(above);
  }
  table.setAttribute('data-heading-row', headingRow);
  table.setAttribute('data-heading-column', headingColumn);
  return true;
}

/** The blocks a copy of words alone can have been inside of (`serializeForClipboard`): those that hold blocks. */
const AROUND_WORDS = new Set(['blockquote', 'bulletList', 'orderedList', 'listItem']);

/** Names and attributes in turn, as ProseMirror writes them: the names `AROUND_WORDS` has, and of their attributes only the number a list starts at. Nothing at all when it is anything else. */
function cleanSurroundings(around: unknown): unknown[] {
  if (!Array.isArray(around) || around.length % 2 !== 0) return [];
  const clean: unknown[] = [];
  for (let i = 0; i < around.length; i += 2) {
    const name: unknown = around[i];
    if (typeof name !== 'string' || !AROUND_WORDS.has(name)) return [];
    const start: unknown = (around[i + 1] as { start?: unknown } | null)?.start;
    clean.push(name, name === 'orderedList' && Number.isSafeInteger(start) && (start as number) >= 1 ? { start } : null);
  }
  return clean;
}

/**
 * `data-pm-slice` is how ProseMirror tells itself what stood around a copy: names of nodes, and their
 * attributes, which it makes without asking the parser. Any page can write it, so it is held to the
 * lists and quotes a copy of words comes from, and to attributes the format takes (`cleanSurroundings`); one that names anything else (a component, a table, an
 * image) keeps its words and loses that. The editor's own copies lose nothing: what stands around
 * theirs is a list or a quote, or a table's cell, whose words are the same without it.
 */
function plainSurroundings(body: HTMLElement): void {
  for (const el of body.querySelectorAll('[data-pm-slice]')) {
    const [, open, context] = /^(\d+ \d+(?: -\d+)?) (.*)$/s.exec(el.getAttribute('data-pm-slice') ?? '') ?? [];
    let around: unknown = null;
    try {
      around = JSON.parse(context ?? '');
    } catch {
      // No context that can be read: taken off below.
    }
    if (open === undefined) el.removeAttribute('data-pm-slice');
    else el.setAttribute('data-pm-slice', `${open} ${JSON.stringify(cleanSurroundings(around))}`);
  }
}

/** The pasted HTML in the shapes the v1 parser keeps, and those the field `takes` besides, and what was left out. */
export function normalizePastedHtml(html: string, takes: Takes = {}): { html: string; dropped: Dropped } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body;
  plainSurroundings(body);
  const images = [...body.querySelectorAll('img, picture, svg'), ...body.getElementsByTagName('v:imagedata')];
  const tables = [...body.querySelectorAll('table')];
  const dropped: Dropped = { images: images.length > 0, tables: takes.tables !== true && tables.length > 0 };
  for (const component of body.querySelectorAll(`[${COMPONENT_ATTRIBUTE}]`)) {
    // Only the editor writes these, and the parser takes only this page's own, of this field's.
    if (component.getAttribute('data-key') === COMPONENT_KEY && takes.components?.includes(component.getAttribute(COMPONENT_ATTRIBUTE)!)) continue;
    component.remove();
    dropped.components = true;
  }
  for (const image of body.querySelectorAll('img, picture, svg')) if (image.isConnected) removeImage(image);
  if (takes.tables === true) {
    const fromEditor = body.querySelector('[data-pm-slice]') !== null;
    // A table inside a cell is part of its words.
    for (const table of tables.filter((one) => one.parentElement?.closest('table') == null)) if (!standardTable(table, fromEditor)) dropped.tooLarge = true;
  } else for (const table of tables) flattenTable(table);
  for (const h1 of [...body.querySelectorAll('h1')]) rename(h1, 'h2');
  listify(body);
  return { html: body.innerHTML, dropped };
}

/** The one line that tells the editor what a paste left out, or null. */
export function droppedNotice(dropped: Dropped): string | null {
  const r = t.editor.richText;
  const lines = [
    dropped.images && dropped.tables ? r.droppedBoth : dropped.images ? r.droppedImages : dropped.tables ? r.droppedTables : null,
    dropped.tooLarge ? r.tableTooLarge.replace('{columns}', String(RICH_TEXT_TABLE_MAX_COLUMNS)).replace('{rows}', String(RICH_TEXT_TABLE_MAX_ROWS)) : null,
    dropped.components ? r.droppedComponent : null,
    dropped.replaced ? r.cellsReplaced : null,
  ].filter((line) => line !== null);
  return lines.length > 0 ? lines.join(' ') : null;
}
