import { combineTransactionSteps, Extension, findChildrenInRange, getChangedRanges, getMarksBetween, Mark, markInputRule, markPasteRule, Node, PasteRule, type Editor, type Extensions, type JSONContent } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import Link, { type LinkOptions } from '@tiptap/extension-link';
import { OrderedList } from '@tiptap/extension-list';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { Fragment, Slice, type MarkType, type Node as ProseMirrorNode, type ResolvedPos, type Schema } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { addRowAfter, cellAround, CellSelection, goToNextCell, isInTable, nextCell, selectedRect, tableEditing, TableMap } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { find } from 'linkifyjs';
import { COMPONENT_CHOICE, RICH_TEXT_TABLE_MAX_CAPTION, RICH_TEXT_TABLE_MAX_COLUMNS, RICH_TEXT_TABLE_MAX_ROWS } from './doc-schema.ts';
import { canonicalHref, isSafeHref } from './safe-url.ts';

// Editor configuration for the v1 node set. Anything the schema does not allow is switched off,
// so pasted tables, colours, strike-through and the like are dropped by the parser (§5.4). Inline code,
// tables and components are added only for a field with the option (`extrasFor`).

/** A link mark's target: an external `href`, an `entry` reference or a file (`asset`) (§5.4). */
/**
 * Tiptap Link's `isAllowedUri`: asked for every href it parses, sets or renders. An entry link has
 * no href, and Tiptap's renderHTML still asks about it, so `undefined` is allowed (no href attribute
 * is rendered). Anything else must be a safe string: a non-string href from schema-invalid data is
 * refused without throwing, so the editor still mounts and renders href="" (Task 14 r2 security).
 */
export const isAllowedUri = (url: unknown): boolean => url === undefined || (typeof url === 'string' && isSafeHref(url));

const hasTarget = (attrs: unknown): boolean => {
  const { href, entry, asset } = (attrs ?? {}) as { href?: unknown; entry?: unknown; asset?: unknown };
  return (typeof href === 'string' && href !== '') || (typeof entry === 'object' && entry !== null) || (typeof asset === 'object' && asset !== null);
};

/**
 * The attributes with the other two targets cleared. Tiptap merges new attributes into a link's old
 * ones, so turning an address link into a file link would otherwise keep both, which the schema
 * refuses (and the text would no longer save).
 */
function oneTarget<T>(attrs: T): T {
  const a = (attrs ?? {}) as { href?: unknown; entry?: unknown; asset?: unknown };
  if (typeof a.asset === 'object' && a.asset !== null) return { ...attrs, href: undefined, entry: undefined };
  if (typeof a.entry === 'object' && a.entry !== null) return { ...attrs, href: undefined, asset: undefined };
  if (typeof a.href === 'string' && a.href !== '') return { ...attrs, entry: undefined, asset: undefined };
  return attrs;
}

// Addresses that are typed or pasted (WR-01). Tiptap finds them with linkifyjs, and so does this,
// but its own `autolink` and `linkOnPaste` stay off, since in the installed version (3.32.2) they
// would break four things. Both ask `isAllowedUri` about the text as it was matched (`www.x.is`),
// which the href rule refuses, and loosening that rule would loosen parsing and rendering with it.
// Link's `inclusive()` returns its `autolink` option, so with it on, typing after any link would
// extend it. `linkOnPaste`'s handler calls `setMark`, which merges attributes: an address pasted
// over an entry or a file link would keep that target beside the href, which the schema refuses,
// and the text would no longer save. And the paste rule's `find()` has no default protocol, so
// `www.x.is` would become `http://www.x.is`. Here the address is read with `https` as its default,
// and what is checked is the href a link would store (`canonicalHref`), the one rule for links.

/** An address in a text: where it stands, and the href a link to it stores. */
type FoundAddress = { start: number; end: number; value: string; href: string };

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const SLASHED_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

const WWW = /^www\./i;
const NOT_ASCII = /[^\u0000-\u007f]/;
const STARTS_WITH_CAPITAL = /^\p{Lu}/u;

/**
 * Whether an address is one to link. As Tiptap's own `shouldAutoLink` decides: one written with its
 * scheme always; without it, only a host with a dot in it that is not an IP number. Where the
 * address is `guessed` at in running text, typed or pasted, it is stricter than that, for a sentence
 * whose full stop has no space after it („það.Er“, „satt.Is“: `.er` and `.is` are top-level domains):
 * without a scheme or `www.`, a host that has letters beyond a to z, or whose last label starts with
 * a capital, is words and not an address. One written on purpose is not held to that.
 */
function worthLinking(value: string, guessed: boolean): boolean {
  if (SLASHED_SCHEME.test(value) || (SCHEME.test(value) && !value.includes('@'))) return true;
  const host = (value.includes('@') ? value.split('@').pop()! : value).split(/[/?#:]/)[0]!;
  if (!host.includes('.') || IPV4.test(host)) return false;
  if (!guessed || WWW.test(value)) return true;
  return !NOT_ASCII.test(host) && !STARTS_WITH_CAPITAL.test(host.split('.').pop()!);
}

/**
 * The addresses in a text, each with the href the one rule stores for it; one that rule refuses is
 * no address. `guessed`: the text is running text, where an address is guessed at (`worthLinking`).
 */
function addressesIn(text: string, guessed = true): FoundAddress[] {
  if (text === '') return [];
  return find(text, { defaultProtocol: 'https' }).flatMap((match) => {
    if (!match.isLink || !worthLinking(match.value, guessed)) return [];
    const href = canonicalHref(match.href);
    return href === null ? [] : [{ start: match.start, end: match.end, value: match.value, href }];
  });
}

/**
 * The href a link to a typed or pasted address stores, when the whole text is one address: with
 * `https://` where it has no scheme (`www.x.is`, `x.is`), `mailto:` for an email address, and in the
 * canonical form of the one rule for links (`canonicalHref`). Null for anything else: several words,
 * an address that rule refuses (credentials, another scheme), a host with no dot, an IP number, a
 * path on the site. `deliberate`: the text was written as an address on purpose (the link control's
 * address field), so it is not held to the care taken where an address is guessed at in running
 * text: `þjóðskrá.is` and `X.IS` are addresses there.
 */
export function addressHref(text: string, { deliberate = false }: { deliberate?: boolean } = {}): string | null {
  const [only, ...rest] = addressesIn(text, !deliberate);
  return only !== undefined && rest.length === 0 && only.value === text ? only.href : null;
}

// What may stand against a typed address in its word: an opening bracket or quote before it, and
// closing ones and a sentence's punctuation after it („x.is“, (x.is). Anything else, as the `1` of
// `example.com1`, and the word is not an address.
const BEFORE_ADDRESS = /^[([„“"'‚‘«»]*$/;
const AFTER_ADDRESS = /^[)\]“”"'‘’«».,;:!?]*$/;

/** The one address a typed word holds, by its place in the word; null when it holds none, or more than it. */
function addressInWord(word: string): FoundAddress | null {
  const [only, ...rest] = find(word, { defaultProtocol: 'https' }).filter((match) => match.isLink);
  if (only === undefined || rest.length > 0) return null;
  if (!BEFORE_ADDRESS.test(word.slice(0, only.start)) || !AFTER_ADDRESS.test(word.slice(only.end))) return null;
  const [address] = addressesIn(only.value);
  // The same address, read alone: its place is the one it has in the word.
  return address === undefined || address.value !== only.value ? null : { ...address, start: only.start, end: only.end };
}

// As Tiptap's (from DOMPurify): what ends a typed word.
const WHITESPACE = /[\u0000-\u0020\u00A0\u1680\u180E\u2000-\u2029\u205F\u3000]/;
const WHITESPACE_AT_END = new RegExp(`${WHITESPACE.source}$`);

const hasLink = (doc: ProseMirrorNode, from: number, to: number, type: MarkType): boolean =>
  getMarksBetween(from, to, doc).some((item) => item.mark.type === type);

const hasCode = (doc: ProseMirrorNode, from: number, to: number): boolean => getMarksBetween(from, to, doc).some((item) => item.mark.type.name === 'code');

/**
 * A typed address becomes a link once a space or Enter ends it: Tiptap's autolink plugin, with the
 * href checked as stored. It looks only at the word before the whitespace just typed, and never at a
 * word that has a link on any part of it, so an entry or a file link is not touched. Not after an undo
 * or redo, which bring back what was; not after a paste or a drop, whose addresses the paste rule
 * links; not after a command that set or removed a link (`preventAutolink`, Tiptap's own mark).
 */
function typedLinks(type: MarkType): Plugin {
  return new Plugin({
    key: new PluginKey('hubTypedLink'),
    appendTransaction: (transactions, oldState, newState) => {
      if (!transactions.some((transaction) => transaction.docChanged) || oldState.doc.eq(newState.doc)) return;
      const skipped = (transaction: (typeof transactions)[number]): boolean =>
        Boolean(transaction.getMeta('preventAutolink')) || isHistoryTransaction(transaction) || ['paste', 'drop'].includes(transaction.getMeta('uiEvent') as string);
      if (transactions.some(skipped)) return;
      const { tr, doc } = newState;
      const transform = combineTransactionSteps(oldState.doc, [...transactions]);
      for (const { newRange } of getChangedRanges(transform)) {
        const blocks = findChildrenInRange(doc, newRange, (node) => node.isTextblock);
        const block = blocks[0];
        if (!block) continue;
        // Enter splits a block in two: the first one's last word was ended. Otherwise the change must end in whitespace.
        const split = blocks.length > 1;
        if (!split && !WHITESPACE_AT_END.test(doc.textBetween(newRange.from, newRange.to, ' ', ' '))) continue;
        const before = doc.textBetween(block.pos, split ? block.pos + block.node.nodeSize : newRange.to, undefined, ' ');
        const word = before.split(WHITESPACE).filter(Boolean).at(-1);
        const found = word === undefined ? null : addressInWord(word);
        if (!word || !found) continue;
        const from = block.pos + before.lastIndexOf(word) + found.start + 1;
        const to = from + (found.end - found.start);
        // Nor is a word in code: it is literal, and was written as such.
        if (hasLink(doc, from, to, type) || hasCode(doc, from, to)) continue;
        tr.addMark(from, to, type.create({ href: found.href }));
      }
      return tr.steps.length > 0 ? tr : undefined;
    },
  });
}

/**
 * The link the words of a pasted slice carry: its href as stored when every word is under one and
 * the same address link, `null` when none of them has a link, and `false` for anything else (a link
 * on some of the words, several links, an address the link rule refuses).
 */
function linkOfSlice(slice: Slice, type: MarkType): string | null | false {
  const hrefs = new Set<unknown>();
  slice.content.descendants((node) => {
    if (node.isText) hrefs.add(type.isInSet(node.marks)?.attrs.href ?? null);
  });
  if (hrefs.size !== 1) return false;
  const [href] = hrefs;
  if (href === null) return null;
  return typeof href === 'string' ? (canonicalHref(href) ?? false) : false;
}

/**
 * The keys as ProseMirror keeps them: whether Shift was held at the last press of a key or of the
 * pointer, and which key was last (its `keyCode`). And whether what came in last was dropped.
 */
type PasteKeys = { shift: boolean; last: number; dropped: boolean };

/**
 * Whether a paste now is one „as plain text“ (⇧⌘V), by ProseMirror's own test (Shift held, and not
 * Shift+Insert, which is an ordinary paste). The clipboard may then hold HTML all the same, and the
 * pasted words carry the marks of where they land, as plain text does: no link on them is their own.
 */
const pastedAsPlainText = (keys: PasteKeys): boolean => keys.shift && keys.last !== 45;

/**
 * One address pasted over selected words links them, through `setLink`, so the link has that one
 * target whatever the words linked to before. A copied link whose words are an address (the
 * clipboard holds HTML, and its `<a>` reads `visir.is`) links them to where it led, never to an
 * address made of its words. Plain text has no link of its own: ProseMirror gives it the marks at
 * the selection's start, which are not looked at. Everything else is left to the paste itself: a
 * paste of anything but one address, a copied link on only some of its words, a selection that is
 * an image or holds no words, and a selection that is itself an address, which the pasted one
 * replaces (linked instead, its words would say one address and lead to another).
 */
function pasteOverSelection(editor: Editor, type: MarkType, keys: PasteKeys): Plugin {
  return new Plugin({
    key: new PluginKey('hubPasteLink'),
    props: {
      // The keys held at a paste, read as ProseMirror reads them for the same question. A press of
      // the pointer says again whether Shift is held: its release may have happened outside the text
      // (⇧Tab away). A drop is never „as plain text“.
      handleDOMEvents: {
        keydown: (_view, event) => {
          keys.shift = event.keyCode === 16 || event.shiftKey;
          keys.last = event.keyCode;
          return false;
        },
        keyup: (_view, event) => {
          if (event.keyCode === 16) keys.shift = false;
          return false;
        },
        mousedown: (_view, event) => {
          keys.shift = event.shiftKey;
          return false;
        },
        paste: () => {
          keys.dropped = false;
          return false;
        },
        drop: () => {
          keys.dropped = true;
          return false;
        },
      },
      handlePaste: (view, event, slice) => {
        const { selection, doc } = view.state;
        if (selection.empty || selection instanceof NodeSelection) return false;
        const written = addressHref(slice.content.textBetween(0, slice.content.size, '\n').trim());
        if (written === null) return false;
        const copied = !pastedAsPlainText(keys) && (event as Partial<ClipboardEvent>).clipboardData?.getData('text/html') ? linkOfSlice(slice, type) : null;
        if (copied === false) return false;
        const selected = doc.textBetween(selection.from, selection.to, ' ').trim();
        if (selected === '' || addressHref(selected) !== null) return false;
        return editor.commands.setLink({ href: copied ?? written });
      },
    },
  });
}

// `entry` and `asset` (a file of the library) are set by the editor's link dialog, never parsed
// from pasted HTML. `setLink` and
// `toggleLink` refuse a new link with neither target: the schema would reject it on save
// (Task 14 security r2). `toggleLink` without one still removes an existing link.
const HubLink = Link.extend<LinkOptions, { keys: PasteKeys }>({
  // Never inclusive, whatever `autolink` is: what is typed after a link is not part of it.
  inclusive() {
    return false;
  },
  addStorage() {
    return { keys: { shift: false, last: 0, dropped: false } };
  },
  addAttributes() {
    return {
      href: { default: undefined },
      entry: { default: undefined, parseHTML: () => undefined, renderHTML: () => ({}) },
      asset: { default: undefined, parseHTML: () => undefined, renderHTML: () => ({}) },
    };
  },
  addCommands() {
    const parent = this.parent?.() ?? {};
    const { setLink, toggleLink } = parent;
    if (!setLink || !toggleLink) throw new Error('HubLink: the Link extension has no setLink/toggleLink');
    return {
      ...parent,
      setLink: (attrs) => (props) => hasTarget(attrs) && setLink(oneTarget(attrs))(props),
      toggleLink: (attrs) => (props) => (hasTarget(attrs) || props.editor.isActive(this.name)) && toggleLink(oneTarget(attrs))(props),
    };
  },
  // The addresses in pasted or dropped text become links of themselves, in place of Tiptap's rule.
  // Words that came with a link of their own keep it: a copied `<a href="https://x.is/grein">x.is</a>`
  // leads where it did. That is told by the clipboard holding HTML; plain text has no links of its
  // own, so a link on it is the one it was pasted into (ProseMirror gives pasted plain text the
  // caret's marks), and the address takes its place there: its words never lead somewhere else.
  // The same for HTML pasted as plain text (⇧⌘V).
  addPasteRules() {
    const type = this.type;
    const { keys } = this.storage;
    return [
      new PasteRule({
        find: (text) => addressesIn(text).map(({ start, value, href }) => ({ index: start, text: value, data: { href } })),
        handler: ({ state, range, match, pasteEvent, dropEvent }) => {
          const href = (match.data as { href?: unknown } | undefined)?.href;
          if (typeof href !== 'string' || hasCode(state.doc, range.from, range.to)) return;
          const ownLinks = (keys.dropped || !pastedAsPlainText(keys)) && [pasteEvent?.clipboardData, dropEvent?.dataTransfer].some((data) => Boolean(data?.getData('text/html')));
          if (ownLinks && hasLink(state.doc, range.from, range.to, type)) return;
          state.tr.addMark(range.from, range.to, type.create({ href })).removeStoredMark(type);
        },
      }),
    ];
  },
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), typedLinks(this.type), pasteOverSelection(this.editor, this.type, this.storage.keys)];
  },
});

// Pasted list numbering: Tiptap parses `start` with parseInt and copies `type`, so `<ol start="0">`,
// a negative or non-numeric start, or `<ol type="a">` would give attributes the v1 schema rejects,
// and the whole pasted document with them (Task 14 r2). A start that is not a positive safe
// integer becomes 1; the list type (letters, Roman numerals) is not part of v1 and is dropped.
const HubOrderedList = OrderedList.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      start: {
        default: 1,
        parseHTML: (element: HTMLElement) => {
          const start = Number(element.getAttribute('start') ?? '1');
          return Number.isSafeInteger(start) && start >= 1 ? start : 1;
        },
      },
      type: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
    };
  },
});

// Images are inserted through the editor's media picker (attrs `asset`, `alt`, `caption`, `decorative`); a
// pasted <img> is never parsed into a node, because it has no asset to point at.
const HubImage = Image.extend({
  name: 'image',
  addAttributes() {
    return {
      asset: { default: undefined },
      alt: { default: '' },
      caption: { default: undefined },
      decorative: { default: undefined },
    };
  },
  parseHTML() {
    return [];
  },
  renderHTML({ node }) {
    const asset = node.attrs.asset as { _ref: string } | undefined;
    return ['img', { 'data-asset': asset?._ref ?? '', alt: node.attrs.alt as string }];
  },
});

// ==== The options of decision 122.4 ====
//
// The editor's side of the three options of decision 122.4: inline code, a standard table and
// „Innskot“. Each extension is in an editor only when its field has the option (`richTextExtensions`),
// so the editor of any other field has the schema, the keys and the paste it had before.
//
// The table is ProseMirror's own table editing (`@tiptap/pm/tables`) over nodes of our own, and not
// Tiptap's table extension, whose cells hold any blocks and whose headings are cells of another kind.
// Here a cell is one line of text, and the headings are two properties of the table.

/** What a paste or a drop has to say: a table that would be over the bounds was not put in, or words that stood in a table's cells gave way to copied ones. */
export type PasteSays = 'tooLarge' | 'replaced';

export type RichTextEditorOptions = {
  /** The field's `code` option. */
  code?: boolean;
  /** The field's `tables` option. */
  tables?: boolean;
  /** The names of the field's `components`. */
  components?: readonly string[];
  /** Called when a paste or a drop left something out or replaced something, so that the field can say so. */
  onSays?: (what: PasteSays) => void;
};

// ---- Inline code ----------------------------------------------------------------------------------

const oneTick = (text: string, index: number): boolean => text[index - 1] !== '`';

/**
 * As Tiptap's Code, but for what it may stand with: Tiptap's excludes every mark, and a link whose
 * words are code is one the format takes. Backticks around words make it, typed or pasted.
 */
const HubCode = Mark.create({
  name: 'code',
  excludes: 'bold italic',
  code: true,
  exitable: true,
  parseHTML() {
    return [{ tag: 'code' }];
  },
  renderHTML() {
    return ['code', 0];
  },
  addKeyboardShortcuts() {
    return { 'Mod-e': () => this.editor.commands.toggleMark(this.name) };
  },
  addInputRules() {
    return [
      markInputRule({
        type: this.type,
        find: (text) => {
          const match = /`([^`]+)`$/.exec(text);
          return match && oneTick(text, match.index) ? { index: match.index, text: match[0], replaceWith: match[1]! } : null;
        },
      }),
    ];
  },
  addPasteRules() {
    return [
      markPasteRule({
        type: this.type,
        find: (text) => [...text.matchAll(/`([^`]+)`(?!`)/g)].filter((match) => oneTick(text, match.index)).map((match) => ({ index: match.index, text: match[0], replaceWith: match[1]! })),
      }),
    ];
  },
});

// ---- Blocks that stand directly in the document ---------------------------------------------------

/** The group of the blocks that are never inside a list or a quote, whose content is `block`. */
const TOP_BLOCK = 'topBlock';

const HubDocument = Node.create({ name: 'doc', topNode: true, content: `(block | ${TOP_BLOCK})+` });

/**
 * Puts whole blocks in at the transaction's selection: in place of an empty paragraph, between the two
 * halves of one that is divided, or after the whole list, quote or table that the caret is in, which
 * can't hold them. Where they begin, or null when the document can't take them (the transaction is then
 * of no use).
 */
export function insertBlocks(tr: Transaction, blocks: Fragment): number | null {
  const { selection } = tr;
  // After a selected block (an image, a component) or the table the caret is in; words that are selected are replaced.
  const $beside = selection instanceof NodeSelection ? selection.$to : cellAround(selection.$from);
  if (!$beside && !selection.empty) tr.deleteSelection();
  const { $from } = tr.selection;
  let at: number;
  if ($beside) at = $beside.depth === 0 ? $beside.pos : $beside.after(1);
  else if ($from.depth === 0) at = $from.pos;
  else if ($from.depth > 1) at = $from.after(1);
  else if ($from.parent.content.size === 0) {
    const index = $from.index(0);
    if (!tr.doc.canReplace(index, index + 1, blocks)) return null;
    at = $from.before(1);
    tr.replaceWith(at, $from.after(1), blocks);
    return at;
  } else if ($from.parentOffset === 0) at = $from.before(1);
  else if ($from.parentOffset === $from.parent.content.size) at = $from.after(1);
  else {
    at = $from.pos + 1;
    tr.split($from.pos);
  }
  const index = tr.doc.resolve(at).index(0);
  if (!tr.doc.canReplace(index, index, blocks)) return null;
  tr.insert(at, blocks);
  return at;
}

const holds = (fragment: Fragment, names: readonly string[]): boolean => {
  let found = false;
  fragment.descendants((node) => {
    found ||= names.includes(node.type.name);
    return !found;
  });
  return found;
};

// ---- The table ------------------------------------------------------------------------------------

const isTable = (node: ProseMirrorNode): boolean => node.type.name === 'table';

const overBounds = (table: ProseMirrorNode): boolean => {
  let columns = 0;
  table.forEach((row) => {
    columns = Math.max(columns, row.childCount);
  });
  return table.childCount > RICH_TEXT_TABLE_MAX_ROWS || columns > RICH_TEXT_TABLE_MAX_COLUMNS;
};

/** A slice as one line of text: its words with their marks, a space where a block or a line ended. */
function asLine(slice: Slice, schema: Schema): Fragment {
  const nodes: ProseMirrorNode[] = [];
  let gap = false;
  slice.content.descendants((node) => {
    if (node.isText) {
      const words = node.text!.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ');
      if (gap && nodes.length > 0) nodes.push(schema.text(' '));
      nodes.push(schema.text(words, node.marks));
      gap = false;
    } else if (!node.isInline || node.type.name === 'hardBreak') gap = true;
    return true;
  });
  return Fragment.from(nodes);
}

/** A copy that was cut through a block leaves it without what it must hold (a list with no item): it is given that, and what can't be is left as its words. */
function completed(content: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = [];
  content.forEach((node) => {
    const inner = node.isText ? node.content : completed(node.content);
    const whole = node.isText || node.type.validContent(inner) ? (node.isText ? node : node.copy(inner)) : node.type.createAndFill(node.attrs, inner, node.marks);
    if (whole) nodes.push(whole);
    else inner.forEach((child) => void nodes.push(child));
  });
  return Fragment.from(nodes);
}

type Cells = { width: number; height: number; rows: Fragment[] };

/**
 * The cells of a slice that is nothing but cells, as a rectangle; null for any other, and for words
 * copied from inside one cell. (ProseMirror's own reading of it fails on a slice with nothing in it.)
 */
function wholeCells(slice: Slice, schema: Schema): Cells | null {
  let { content } = slice;
  /** How deep the slice is open once it is open inside a cell. */
  let inside = 1;
  for (const name of ['table', 'tableRow']) {
    if (content.childCount === 1 && content.firstChild!.type.name === name) {
      content = content.firstChild!.content;
      inside += 1;
    }
  }
  const only = (name: string): boolean => {
    let all = content.childCount > 0;
    content.forEach((node) => {
      all &&= node.type.name === name;
    });
    return all;
  };
  const rows: Fragment[] = [];
  if (only('tableRow')) content.forEach((row) => void rows.push(row.content));
  else if (only('tableCell') && !(content.childCount === 1 && slice.openStart >= inside && slice.openEnd >= inside)) rows.push(content);
  const width = Math.max(0, ...rows.map((row) => row.childCount));
  if (width === 0) return null;
  const empty = (n: number) => Fragment.from(Array.from({ length: n }, () => schema.nodes.tableCell!.create()));
  return { width, height: rows.length, rows: rows.map((row) => row.append(empty(width - row.childCount))) };
}

/** A change made by a paste says so, as ProseMirror's own does: the paste rules (an address becomes a link) go by it. */
const asPaste = (tr: Transaction): Transaction => tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste');

/** What is no words, and so never becomes a line in a cell. */
const BEYOND_LINE = ['image', 'component', 'table'];

const captionOfCopied = (slice: Slice): string => (slice.content.childCount === 1 && isTable(slice.content.firstChild!) ? (slice.content.firstChild!.attrs.caption as string) : '');

/**
 * Puts copied cells into a table, from the cell at `$cell` on: the table grows for them, within its
 * bounds, and what stood in the cells they come to gives way, as in a spreadsheet. Cells that were
 * selected are meant to; words in any other are said to have been replaced. Over the bounds nothing is
 * put in, and that is said.
 */
function putCells(tr: Transaction, $cell: ResolvedPos, cells: Cells, says: (what: PasteSays) => void): boolean {
  const { selection } = tr;
  const table = $cell.node(-1);
  const at = $cell.before(-1);
  const selected = (row: number, column: number): boolean => {
    if (!(selection instanceof CellSelection)) return false;
    const [a, b] = [selection.$anchorCell, selection.$headCell];
    const between = (n: number, x: number, y: number) => n >= Math.min(x, y) && n <= Math.max(x, y);
    return between(row, a.index(-1), b.index(-1)) && between(column, a.index(), b.index());
  };
  const [top, left] = selection instanceof CellSelection ? [Math.min(selection.$anchorCell.index(-1), selection.$headCell.index(-1)), Math.min(selection.$anchorCell.index(), selection.$headCell.index())] : [$cell.index(-1), $cell.index()];
  const height = Math.max(table.childCount, top + cells.height);
  const width = Math.max(table.firstChild!.childCount, left + cells.width);
  if (height > RICH_TEXT_TABLE_MAX_ROWS || width > RICH_TEXT_TABLE_MAX_COLUMNS) {
    says('tooLarge');
    return false;
  }
  const { tableRow, tableCell } = tr.doc.type.schema.nodes;
  let replaced = false;
  const rows = Array.from({ length: height }, (_, r) =>
    tableRow!.create(
      null,
      Array.from({ length: width }, (_cell, c) => {
        const stood = table.maybeChild(r)?.maybeChild(c);
        const comes = cells.rows[r - top]?.maybeChild(c - left);
        if (!comes) return stood ?? tableCell!.create();
        replaced ||= stood != null && stood.content.size > 0 && !selected(r, c);
        return comes;
      }),
    ),
  );
  const grown = table.copy(Fragment.from(rows));
  tr.replaceWith(at, at + table.nodeSize, grown);
  const map = TableMap.get(grown);
  tr.setSelection(CellSelection.create(tr.doc, at + 1 + map.positionAt(top, left, grown), at + 1 + map.positionAt(top + cells.height - 1, left + cells.width - 1, grown)));
  if (replaced) says('replaced');
  return true;
}

/**
 * Puts what was pasted or dropped in at the transaction's selection, where a table or a component is
 * part of it or a table is where it goes. One rule for both:
 * - in a cell, copied cells go into the cells from there on, and words become one line of text;
 * - anything a line can't hold (an image, a component, a table among other blocks or with a caption)
 *   goes in whole, after the table, list or quote the caret is in;
 * - elsewhere, copied cells become a table of their own.
 * Nothing is cut, and no table is divided. 'ordinary': it is none of these, and ProseMirror's own to
 * do. 'nothing': it was not put in, and `says` has said why.
 */
function put(tr: Transaction, slice: Slice, says: (what: PasteSays) => void): 'done' | 'nothing' | 'ordinary' {
  const { schema } = tr.doc.type;
  const cells = schema.nodes.table ? wholeCells(slice, schema) : null;
  // A table that is alone and no whole cells is the words of one cell.
  const wordsOfCell = cells === null && slice.content.childCount === 1 && isTable(slice.content.firstChild!);
  const $cell = tr.selection instanceof CellSelection ? tr.selection.$anchorCell : cellAround(tr.selection.$from);
  const captioned = cells !== null && captionOfCopied(slice) !== '';
  if ($cell && !captioned) {
    // One cell at a caret is its words; into selected cells it is a cell.
    if (cells !== null && (cells.width * cells.height > 1 || tr.selection instanceof CellSelection)) return putCells(tr, $cell, cells, says) ? 'done' : 'nothing';
    if (cells !== null || wordsOfCell || !holds(slice.content, BEYOND_LINE)) {
      const line = asLine(slice, schema);
      if (line.size > 0) tr.replaceSelection(new Slice(line, 0, 0));
      return 'done';
    }
  }
  let blocks: Fragment;
  if (cells !== null) {
    const copied = slice.content.firstChild!;
    blocks = Fragment.from(schema.nodes.table!.create(isTable(copied) ? copied.attrs : null, cells.rows.map((row) => schema.nodes.tableRow!.create(null, row))));
  } else if (!wordsOfCell && ($cell || holds(slice.content, ['table', 'component']))) blocks = completed(slice.content);
  else return 'ordinary';
  let tooLarge = false;
  blocks.forEach((node) => {
    tooLarge ||= isTable(node) && overBounds(node);
  });
  if (tooLarge) {
    says('tooLarge');
    return 'nothing';
  }
  const at = insertBlocks(tr, blocks);
  if (at === null) return 'ordinary';
  const only = blocks.childCount === 1 ? blocks.firstChild! : null;
  tr.setSelection(only?.type.name === 'component' ? NodeSelection.create(tr.doc, at) : Selection.near(tr.doc.resolve(at + blocks.size), -1));
  return 'done';
}

function handlePaste(view: EditorView, slice: Slice, says: (what: PasteSays) => void): boolean {
  const { tr } = view.state;
  const result = put(tr, slice, says);
  if (result === 'done') view.dispatch(asPaste(tr));
  return result !== 'ordinary';
}

const isInsideTable = ($pos: ResolvedPos): boolean => $pos.depth > 0 && isTable($pos.node(1));

/** A drop goes by the paste's rule, at the place it was dropped on. */
function handleDrop(view: EditorView, event: DragEvent, slice: Slice, moved: boolean, says: (what: PasteSays) => void): boolean {
  const found = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!found) return false;
  const { state } = view;
  const { selection, tr } = state;
  // One image or component goes beside the block, or the table, it was dropped on: ProseMirror's own way.
  if (slice.content.childCount === 1 && slice.content.firstChild!.isAtom) return false;
  if (!isInsideTable(state.doc.resolve(found.pos)) && !holds(slice.content, ['table', 'component', 'tableCell'])) return false;
  if (moved) {
    // Dropped on itself, or with a part of a table in it: that would divide the table, so nothing moves.
    const [from, to] = [cellAround(selection.$from), cellAround(selection.$to)];
    if (selection.ranges.some(({ $from, $to }) => found.pos >= $from.pos && found.pos <= $to.pos) || from?.before(1) !== to?.before(1)) return true;
    // A whole table that is moved leaves nothing behind; cells of one leave it with those empty.
    if (selection instanceof CellSelection && selection.isRowSelection() && selection.isColSelection()) tr.delete(selection.$anchorCell.before(-1), selection.$anchorCell.after(-1));
    else tr.deleteSelection();
  }
  tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(found.pos))));
  const result = put(tr, slice, says);
  if (result === 'done') {
    view.dispatch(tr.scrollIntoView().setMeta('uiEvent', 'drop'));
    view.focus();
  }
  return result !== 'ordinary';
}

/** The selection as whole cells, when it is words that reach from one cell into another of the same table. */
function acrossCells(state: EditorState): Transaction | undefined {
  const { selection, doc, tr } = state;
  if (!(selection instanceof TextSelection) || selection.empty) return;
  const [anchor, head] = [cellAround(selection.$anchor), cellAround(selection.$head)];
  if (!anchor || !head || anchor.pos === head.pos || anchor.before(1) !== head.before(1)) return;
  return tr.setSelection(CellSelection.create(doc, anchor.pos, head.pos));
}

/** Enter in a cell: the cell below, or out of the table, to the text after it. */
function enter(state: EditorState, dispatch: (tr: Transaction) => void): boolean {
  if (!isInTable(state)) return false;
  if (state.selection instanceof CellSelection) return true;
  const { map, table, tableStart, left, bottom } = selectedRect(state);
  const { tr } = state;
  if (bottom < map.height) tr.setSelection(Selection.near(tr.doc.resolve(tableStart + map.positionAt(bottom, left, table) + 1)));
  else {
    const after = tableStart - 1 + table.nodeSize;
    if (!tr.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, state.schema.nodes.paragraph!.create());
    tr.setSelection(Selection.near(tr.doc.resolve(after + 1)));
  }
  dispatch(tr.scrollIntoView());
  return true;
}

const inCell = { colspan: 1, rowspan: 1, colwidth: null } as const;

const HubTableCell = Node.create({
  name: 'tableCell',
  content: 'text*',
  isolating: true,
  // What ProseMirror's table editing reads of a cell; it is always the same here, whatever was
  // pasted, and never saved (`richTextJSON`).
  addAttributes() {
    return Object.fromEntries(Object.entries(inCell).map(([name, value]) => [name, { default: value, rendered: false, parseHTML: () => value }]));
  },
  parseHTML() {
    return [{ tag: 'td' }, { tag: 'th' }];
  },
  renderHTML() {
    return ['td', 0];
  },
  extendNodeSchema(extension) {
    const role = ({ table: 'table', tableRow: 'row', tableCell: 'cell' } as Record<string, string>)[extension.name];
    return role === undefined ? {} : { tableRole: role };
  },
});

const HubTableRow = Node.create({
  name: 'tableRow',
  content: 'tableCell+',
  parseHTML() {
    return [{ tag: 'tr' }];
  },
  renderHTML() {
    return ['tr', 0];
  },
});

type TableAttributes = { caption: string; headingRow: boolean; headingColumn: boolean };
const headingMarks = (table: ProseMirrorNode): Record<string, string> => ({ 'data-heading-row': String(table.attrs.headingRow), 'data-heading-column': String(table.attrs.headingColumn) });

const captionOf = (table: HTMLElement): string => (table.querySelector(':scope > caption')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, RICH_TEXT_TABLE_MAX_CAPTION);

const HubTable = Node.create({
  name: 'table',
  // Before the keys of the lists and of the line break; after the links' paste.
  priority: 200,
  group: TOP_BLOCK,
  content: 'tableRow+',
  isolating: true,
  addAttributes() {
    return {
      caption: { default: '', rendered: false, parseHTML: captionOf },
      headingRow: { default: false, rendered: false, parseHTML: (table: HTMLElement) => table.getAttribute('data-heading-row') === 'true' },
      headingColumn: { default: false, rendered: false, parseHTML: (table: HTMLElement) => table.getAttribute('data-heading-column') === 'true' },
    };
  },
  parseHTML() {
    return [{ tag: 'table' }, { tag: 'caption', ignore: true }];
  },
  // What a copy carries: the caption as HTML has it.
  renderHTML({ node }) {
    const { caption } = node.attrs as TableAttributes;
    return ['table', headingMarks(node), ...(caption === '' ? [] : [['caption', caption]]), ['tbody', 0]];
  },
  // In the text, the caption is the table's name and is drawn by the style sheet, never an element that
  // can't be edited in the middle of one that can: with one, Chromium could take the selection from the
  // block after the table into its last cell. And the table stays the same one as its caption is
  // written, so it stays where it was scrolled to.
  addNodeView() {
    return ({ node }) => {
      // The frame is what scrolls when the table is wider than the text.
      const dom = document.createElement('div');
      dom.className = 'rt-table';
      const table = dom.appendChild(document.createElement('table'));
      const contentDOM = table.appendChild(document.createElement('tbody'));
      const show = (shown: ProseMirrorNode) => {
        const { caption } = shown.attrs as TableAttributes;
        for (const [name, value] of Object.entries({ ...headingMarks(shown), 'data-caption': caption, 'aria-label': caption })) {
          if (value === '') table.removeAttribute(name);
          else table.setAttribute(name, value);
        }
      };
      show(node);
      return {
        dom,
        contentDOM,
        update: (next) => {
          if (next.type !== node.type) return false;
          show(next);
          return true;
        },
      };
    };
  },
  addKeyboardShortcuts() {
    const run = (command: (state: EditorState, dispatch: (tr: Transaction) => void) => boolean) => () => command(this.editor.state, this.editor.view.dispatch.bind(this.editor.view));
    const swallow = () => isInTable(this.editor.state);
    /** At the edge of a cell there is nothing to join. */
    const edge = (end: boolean) => () => {
      const { selection } = this.editor.state;
      if (!selection.empty || cellAround(selection.$from) === null) return false;
      return selection.$from.parentOffset === (end ? selection.$from.parent.content.size : 0);
    };
    /** Shift and an arrow at the table's edge, with cells selected: they stay selected. The browser would take the caret out of the table. */
    const noFurther = (axis: 'horiz' | 'vert', dir: 1 | -1) => () => {
      const { selection } = this.editor.state;
      return selection instanceof CellSelection && nextCell(selection.$headCell, axis, dir) === null;
    };
    return {
      'Shift-ArrowLeft': noFurther('horiz', -1),
      'Shift-ArrowRight': noFurther('horiz', 1),
      'Shift-ArrowUp': noFurther('vert', -1),
      'Shift-ArrowDown': noFurther('vert', 1),
      Tab: () => {
        const { state } = this.editor;
        if (!isInTable(state)) return false;
        if (run(goToNextCell(1))()) return true;
        // From the last cell a new row, as in a word processor. In a full table the key moves the focus on.
        if (selectedRect(state).map.height >= RICH_TEXT_TABLE_MAX_ROWS) return false;
        return run(addRowAfter)() && run(goToNextCell(1))();
      },
      'Shift-Tab': run(goToNextCell(-1)),
      Enter: run(enter),
      'Shift-Enter': swallow,
      'Mod-Enter': swallow,
      Backspace: edge(false),
      'Mod-Backspace': edge(false),
      'Alt-Backspace': edge(false),
      Delete: edge(true),
      'Mod-Delete': edge(true),
      'Alt-Delete': edge(true),
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('hubTable'),
        // The bounds hold for every table there is, however it came about. Each way an editor has of
        // passing them is stopped before this, with words.
        filterTransaction: (tr) => {
          if (!tr.docChanged) return true;
          let over = false;
          tr.doc.forEach((node) => {
            over ||= isTable(node) && overBounds(node);
          });
          return !over;
        },
        appendTransaction: (_transactions, _before, state) => acrossCells(state),
      }),
      tableEditing(),
    ];
  },
});

// ---- „Innskot“ ------------------------------------------------------------------------------------

/**
 * A component copied in the editor carries this, which is made anew with each page and is in no
 * document: HTML from anywhere else can't name it, so a paste from outside never makes one.
 */
export const COMPONENT_KEY: string = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('');
export const COMPONENT_ATTRIBUTE = 'data-rt-component';

const HubComponent = Node.create<{ names: readonly string[] }>({
  name: 'component',
  group: TOP_BLOCK,
  atom: true,
  draggable: true,
  addOptions() {
    return { names: [] };
  },
  addAttributes() {
    return {
      name: { default: undefined, rendered: false, parseHTML: (element: HTMLElement) => element.getAttribute(COMPONENT_ATTRIBUTE) },
      choice: {
        default: undefined,
        rendered: false,
        parseHTML: (element: HTMLElement) => {
          const choice = element.getAttribute('data-choice');
          return choice !== null && COMPONENT_CHOICE.test(choice) ? choice : undefined;
        },
      },
    };
  },
  parseHTML() {
    return [
      {
        tag: `div[${COMPONENT_ATTRIBUTE}]`,
        getAttrs: (element: HTMLElement) => (element.getAttribute('data-key') === COMPONENT_KEY && this.options.names.includes(element.getAttribute(COMPONENT_ATTRIBUTE)!) ? null : false),
      },
    ];
  },
  renderHTML({ node }) {
    const { name, choice } = node.attrs as { name: string; choice?: string };
    return ['div', { [COMPONENT_ATTRIBUTE]: name, 'data-key': COMPONENT_KEY, ...(choice === undefined ? {} : { 'data-choice': choice }) }];
  },
});

// ---- Together -------------------------------------------------------------------------------------

/** The paste and the drop of blocks that stand only in the document itself. */
const topBlockPaste = (onSays: (what: PasteSays) => void) =>
  Extension.create({
    name: 'topBlockPaste',
    priority: 300,
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey('hubTopBlocks'),
          props: {
            handlePaste: (view, _event, slice) => handlePaste(view, slice, onSays),
            handleDrop: (view, event, slice, moved) => handleDrop(view, event, slice, moved, onSays),
          },
        }),
      ];
    },
  });

/** The extensions of the options that are on, and whether the document is one that holds top-level blocks. */
export function extrasFor({ code = false, tables = false, components = [], onSays = () => {} }: RichTextEditorOptions): { extensions: Extensions; topBlocks: boolean } {
  const topBlocks = tables || components.length > 0;
  return {
    topBlocks,
    extensions: [
      ...(code ? [HubCode] : []),
      ...(topBlocks ? [HubDocument, topBlockPaste(onSays)] : []),
      ...(tables ? [HubTable, HubTableRow, HubTableCell] : []),
      ...(components.length > 0 ? [HubComponent.configure({ names: [...components] })] : []),
    ],
  };
}

/**
 * The editor's document as it is stored. Two things it holds are left out, which the format refuses:
 * the mark on a line break (bold, italic or a link set over words on both sides of one is set on the
 * break too, where it means nothing), and what the table editing keeps on each cell.
 */
export function richTextJSON(editor: { getJSON(): JSONContent }): JSONContent {
  const stored = (node: JSONContent): JSONContent => {
    const whole = node.content ? { ...node, content: node.content.map(stored) } : { ...node };
    if (node.type === 'hardBreak') delete whole.marks;
    if (node.type === 'tableCell') delete whole.attrs;
    return whole;
  };
  return stored(editor.getJSON());
}

/** The editor's extensions. Without an option, exactly those of a field that has none (decision 122.2). */
export function richTextExtensions(options: RichTextEditorOptions = {}): Extensions {
  const extras = extrasFor(options);
  return [
    StarterKit.configure({
      // A document that holds tables or components has a node of its own for it.
      ...(extras.topBlocks ? { document: false as const } : {}),
      code: false,
      codeBlock: false,
      horizontalRule: false,
      strike: false,
      underline: false,
      link: false,
      orderedList: false,
      heading: { levels: [2, 3] },
    }),
    HubLink.configure({
      openOnClick: false,
      // Both stay off: `HubLink` links typed and pasted addresses itself (see `addressHref`).
      autolink: false,
      linkOnPaste: false,
      defaultProtocol: 'https',
      isAllowedUri,
      HTMLAttributes: {},
    }),
    HubOrderedList,
    HubImage,
    ...extras.extensions,
  ];
}
