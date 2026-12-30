import { combineTransactionSteps, findChildrenInRange, getChangedRanges, getMarksBetween, PasteRule, type Editor, type Extensions } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import Link, { type LinkOptions } from '@tiptap/extension-link';
import { OrderedList } from '@tiptap/extension-list';
import { isHistoryTransaction } from '@tiptap/pm/history';
import type { MarkType, Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { find } from 'linkifyjs';
import { canonicalHref, isSafeHref } from './safe-url.ts';

// Editor configuration for the v1 node set. Anything the schema does not allow is switched off,
// so pasted tables, colours, strike-through and the like are dropped by the parser (§5.4).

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
        if (hasLink(doc, from, to, type)) continue;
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
          if (typeof href !== 'string') return;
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

export function richTextExtensions(): Extensions {
  return [
    StarterKit.configure({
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
  ];
}
