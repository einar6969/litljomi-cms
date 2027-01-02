// The CMS's own reader of SVG files (spec §5.6; decision 122.7): a strict subset, taken whole or refused
// whole. An SVG opened at its own address is a document that runs the script it holds, and the storage
// host sends nothing that would stop it, so this check is the whole protection. **Refusing is the default:**
// what the lists below don't name refuses the file, and nothing unknown is ever skipped or repaired.
//
// The upload, the worker and the import command read a file with this one piece of code. It imports nothing
// (a test holds that), takes time and memory linear in the file's size, and knows no more of XML than the
// subset needs. What must always hold:
//
//   1. no original the CMS registers and no public copy holds an element, attribute or value outside the lists;
//   2. a file is taken whole or refused whole;
//   3. the public copy of an accepted file, read again, is accepted and is the same picture;
//   4. what isn't positively recognised refuses.

export const SVG_MIME = 'image/svg+xml';

/** The largest file, looked at before anything is read. The database's check and the editor's are the same (a test holds them equal). */
export const MAX_SVG_BYTES = 1_048_576;
/** As large as the picture, half transparent and stroked, 1,000 shapes take WebKit 0.45 s; plain ones 0.1 s. The most of the marks this was first for has 39. */
export const MAX_ELEMENTS = 1_000;
/** How deep elements may stand in one another, the root counted. */
export const MAX_DEPTH = 32;
/** On one element. */
export const MAX_ATTRIBUTES = 64;
/** Characters in an attribute, a title or a description. */
export const MAX_VALUE_LENGTH = 4_096;
/** Characters in a path's `d` or a polygon's `points`. The longest of the marks this was first for has 176,325. */
export const MAX_PATH_LENGTH = 262_144;

// What multiplies the work of drawing is bounded below; the rest of a file's cost follows its size. Each bound is set
// from timings in Chromium and WebKit (docs/plans/svg-files.md), by the slower of the two, which is nearly always WebKit:
// it draws an SVG anew at every repaint of the page. A file at every bound at once takes it 0.6 s.

/**
 * The uses of clips, and the elements with an `opacity` of their own: each is drawn on a layer as large as the picture,
 * however little is in it. 32 take 0.1 s, and 512 take 0.5 to 1.3 s.
 */
export const MAX_LAYERS = 32;
/**
 * For each use of a clip, what is in the clip times the shapes drawn under that use; the sum over the file. A shape in
 * a clip counts 1, and 1 more for every CLIP_CHARACTERS of its path. At the bound 0.2 s, at four times it 0.6 s.
 */
export const MAX_CLIP_WORK = 2_500;
export const CLIP_CHARACTERS = 32;
/** Shapes drawn with a gradient, a fill and a stroke apart, each costing the gradient's area anew: 128 take 0.2 s, and 990 take 0.9 s. */
export const MAX_GRADIENT_PAINTS = 128;
/** In one gradient. So many make no difference that can be measured. */
export const MAX_STOPS = 64;
/**
 * Pairs of a path's lines and curves that may cross, by the boxes around them, the sum over the file, with a clip's
 * counted at each use. WebKit takes far more than twice as long for twice as many: 88,000 pairs take under 0.1 s, 358,000
 * take 0.4 s and 1,460,000 take 6.5 s, and a little over that it gives up after 15 s and shows nothing. An outline
 * hardly crosses itself: the most of any of those marks is 3,004.
 */
export const MAX_CROSSINGS = 50_000;
/** What counting those pairs may take, in pairs looked at: the most of any of those marks is 929,779. */
const MAX_COMPARISONS = 20_000_000;
/** Either side of the `viewBox`. */
export const MAX_SIDE = 100_000;
/** How many times a gradient may refer on to another, so that a circle of them is refused. */
export const MAX_GRADIENT_STEPS = 8;

/**
 * Why a file is refused, as an editor can be told: `size` its bytes, `limits` another bound, `style` a style
 * sheet or a `style` attribute, `text` letters that are still text, `picture` a picture inside it, `program` a
 * drawing program's own working format, `viewbox` no usable `viewBox`, `malformed` not the plain XML this reads, or a
 * value that isn't what its attribute takes, `content` anything else outside the lists.
 */
export type SvgReason = 'size' | 'limits' | 'style' | 'text' | 'picture' | 'program' | 'viewbox' | 'malformed' | 'content';

/** An element as it is drawn: its own attributes, in the order of the lists, and its children. */
export type SvgNode = { readonly name: string; readonly attributes: readonly (readonly [name: string, value: string])[]; readonly children: readonly SvgNode[] };
/** What was read. The size is the `viewBox`'s, in whole numbers, at least 1. */
export type SvgPicture = { readonly width: number; readonly height: number; readonly root: SvgNode };
/** `detail` is for logs, the import's report and tests, never for an editor. It holds names and numbers, no value from the file. */
export type SvgRead = { ok: true; picture: SvgPicture } | { ok: false; reason: SvgReason; detail: string };

class Refused extends Error {
  readonly reason: SvgReason;
  constructor(reason: SvgReason, detail: string) {
    super(detail);
    this.reason = reason;
  }
}
function refuse(reason: SvgReason, detail: string): never {
  throw new Refused(reason, detail);
}

// ---------------------------------------------------------------------------------------------
// Values. Each grammar reads a value whose character references are resolved and whose whitespace is
// single spaces. None can name anything but an element of the same file, by `url(#id)` or `#id`, and
// none lets through `<`, `>`, `&` or a quote.

type Grammar = (value: string) => boolean;
const matching =
  (pattern: RegExp): Grammar =>
  (value) =>
    pattern.test(value);
const oneOf = (...words: string[]): Grammar => {
  const known = new Set(words);
  return (value) => known.has(value);
};

const NUMBER = '[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?';
const LENGTH = `${NUMBER}(?:px|pt|pc|mm|cm|in|em|ex|%)?`;
const SEPARATOR = '(?: ?, ?| )';
const ID = '[A-Za-z_][A-Za-z0-9_.:-]*';

const number = matching(new RegExp(`^${NUMBER}$`));
const length = matching(new RegExp(`^${LENGTH}$`));
const share = matching(new RegExp(`^${NUMBER}%?$`));
const VIEW_BOX = new RegExp(`^(${NUMBER})${SEPARATOR}(${NUMBER})${SEPARATOR}(${NUMBER})${SEPARATOR}(${NUMBER})$`);
const viewBox = matching(VIEW_BOX);

const COLOUR_NAMES = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
    'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
    'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
    'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green ' +
    'greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey ' +
    'lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
    'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive ' +
    'olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
    'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey ' +
    'snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor inherit'
  ).split(' '),
);
const HEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB = new RegExp(`^rgba?\\( ?${NUMBER}%?(?: ?, ?${NUMBER}%?){2,3} ?\\)$`);
/** ASCII first: other letters have a lower case among these too, as the Kelvin sign has `k`. */
const NAME_OF_COLOUR = /^[A-Za-z]+$/;
const colour: Grammar = (value) => (NAME_OF_COLOUR.test(value) && COLOUR_NAMES.has(value.toLowerCase())) || HEX.test(value) || RGB.test(value);
const LOCAL_URL = new RegExp(`^url\\(#(${ID})\\)$`);
const LOCAL_HREF = new RegExp(`^#(${ID})$`);
const paint: Grammar = (value) => value === 'none' || colour(value) || LOCAL_URL.test(value);
const clip: Grammar = (value) => value === 'none' || LOCAL_URL.test(value);

/** The numbers each of a path's letters takes, over and over. */
const PATH_NUMBERS: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const PATH_LETTER = / ?([MmZzLlHhVvCcSsQqTtAa])/y;
const PATH_NUMBER = new RegExp(`(?: ?, ?| )?(${NUMBER})`, 'y');
/** The fourth and fifth number of an arc: one digit, which the next number may follow at once. */
const PATH_FLAG = /(?: ?, ?| )?([01])/y;

/** The boxes around what is drawn from point to point, four numbers each: left, right, top, bottom. */
type Boxes = number[];
function addBox(boxes: Boxes, xs: readonly number[], ys: readonly number[], margin = 0): void {
  boxes.push(Math.min(...xs) - margin, Math.max(...xs) + margin, Math.min(...ys) - margin, Math.max(...ys) + margin);
}

/**
 * Reads a path's data: the boxes around its lines and curves, or null for what is not path data to its end. A curve's
 * box holds the points it is drawn by, and an arc's is as wide as the arc can reach.
 */
function readPath(data: string): Boxes | null {
  const boxes: Boxes = [];
  let position = 0;
  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = position;
    const found = pattern.exec(data);
    if (found !== null) position = pattern.lastIndex;
    return found?.[1];
  };
  let [x, y, startX, startY, controlX, controlY] = [0, 0, 0, 0, 0, 0];
  let before = '';
  while (position < data.length) {
    const letter = take(PATH_LETTER);
    const command = letter?.toUpperCase() ?? '';
    if (letter === undefined || (before === '' && command !== 'M')) return null;
    const relative = letter !== command;
    if (command === 'Z') {
      addBox(boxes, [x, startX], [y, startY]);
      [x, y, before] = [startX, startY, command];
      continue;
    }
    for (let round = 0; ; round++) {
      const numbers: number[] = [];
      while (numbers.length < PATH_NUMBERS[command]!) {
        const next = take(command === 'A' && (numbers.length === 3 || numbers.length === 4) ? PATH_FLAG : PATH_NUMBER);
        if (next === undefined) break;
        numbers.push(Number(next));
      }
      if (numbers.length === 0 && round > 0) break;
      if (numbers.length < PATH_NUMBERS[command]! || !numbers.every(Number.isFinite)) return null;
      const [fromX, fromY] = relative ? [x, y] : [0, 0];
      const xs = [x];
      const ys = [y];
      let margin = 0;
      if (command === 'H') xs.push(fromX + numbers[0]!), ys.push(y);
      else if (command === 'V') xs.push(x), ys.push(fromY + numbers[0]!);
      else if (command === 'A') {
        xs.push(fromX + numbers[5]!);
        ys.push(fromY + numbers[6]!);
        // The short way round stays within its chord's length of its ends; the long way, within the whole ellipse too.
        margin = Math.hypot(xs[1]! - x, ys[1]! - y) + (numbers[3] === 1 ? 2 * Math.max(Math.abs(numbers[0]!), Math.abs(numbers[1]!)) : 0);
      } else {
        // The first point of a smooth curve mirrors the last one of the curve before it.
        if (command === 'S' || command === 'T') {
          const follows = (command === 'S' ? 'CS' : 'QT').includes(before);
          xs.push(follows ? 2 * x - controlX : x);
          ys.push(follows ? 2 * y - controlY : y);
        }
        for (let i = 0; i < numbers.length; i += 2) xs.push(fromX + numbers[i]!), ys.push(fromY + numbers[i + 1]!);
      }
      [x, y] = [xs.at(-1)!, ys.at(-1)!];
      if (command === 'M' && round === 0) [startX, startY] = [x, y];
      else addBox(boxes, xs, ys, margin);
      [controlX, controlY] = 'CSQT'.includes(command) ? [xs.at(-2)!, ys.at(-2)!] : [x, y];
      before = command;
    }
  }
  return before === '' ? null : boxes;
}

/** As `readPath`, for a polygon's points: pairs of numbers. */
function readPoints(data: string): Boxes | null {
  return /^[0-9+\-.][0-9eE+\-., ]*$/.test(data) ? readPath(`M${data}`) : null;
}

const path: Grammar = (value) => readPath(value) !== null;
const points: Grammar = (value) => readPoints(value) !== null;
const TRANSFORM_STEP = /(?:matrix|translate|scale|rotate|skewX|skewY) ?\([0-9eE+\-., ]+\)(?: ?, ?| |$|(?=[a-z]))/y;
const transform: Grammar = (value) => {
  TRANSFORM_STEP.lastIndex = 0;
  while (TRANSFORM_STEP.lastIndex < value.length) if (!TRANSFORM_STEP.test(value)) return false;
  return value !== '';
};

const fillRule = oneOf('nonzero', 'evenodd', 'inherit');
const units = oneOf('userSpaceOnUse', 'objectBoundingBox');

// ---------------------------------------------------------------------------------------------
// The lists. An attribute's place here is its place in the public copy.

/** What a shape, a group or the picture is drawn with. */
const DRAWN_WITH: Record<string, Grammar> = {
  transform,
  'clip-path': clip,
  'clip-rule': fillRule,
  color: colour,
  display: oneOf('none', 'inline', 'block', 'inherit'),
  visibility: oneOf('visible', 'hidden', 'collapse', 'inherit'),
  opacity: share,
  fill: paint,
  'fill-opacity': share,
  'fill-rule': fillRule,
  stroke: paint,
  'stroke-width': length,
  'stroke-opacity': share,
  'stroke-linecap': oneOf('butt', 'round', 'square', 'inherit'),
  'stroke-linejoin': oneOf('miter', 'round', 'bevel', 'inherit'),
  'stroke-miterlimit': number,
  'paint-order': matching(/^(?:normal|(?:fill|stroke|markers)(?: (?:fill|stroke|markers)){0,2})$/),
  'vector-effect': oneOf('none', 'non-scaling-stroke'),
  'shape-rendering': oneOf('auto', 'optimizeSpeed', 'crispEdges', 'geometricPrecision'),
};
const lengths = (...names: string[]): Record<string, Grammar> => Object.fromEntries(names.map((name) => [name, length]));
const GRADIENT: Record<string, Grammar> = { gradientUnits: units, gradientTransform: transform, spreadMethod: oneOf('pad', 'reflect', 'repeat'), href: matching(LOCAL_HREF) };

/** The elements that draw, or hold what draws, with the attributes each may have beside `id`. */
const ATTRIBUTES: Record<string, Record<string, Grammar>> = {
  svg: { viewBox, preserveAspectRatio: matching(/^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max))(?: (?:meet|slice))?$/), ...lengths('x', 'y', 'width', 'height'), ...DRAWN_WITH },
  g: DRAWN_WITH,
  defs: DRAWN_WITH,
  clipPath: { clipPathUnits: units, ...DRAWN_WITH },
  linearGradient: { ...lengths('x1', 'y1', 'x2', 'y2'), ...GRADIENT },
  radialGradient: { ...lengths('cx', 'cy', 'r', 'fx', 'fy', 'fr'), ...GRADIENT },
  stop: { offset: share, 'stop-color': colour, 'stop-opacity': share },
  path: { d: path, ...DRAWN_WITH },
  rect: { ...lengths('x', 'y', 'width', 'height', 'rx', 'ry'), ...DRAWN_WITH },
  circle: { ...lengths('cx', 'cy', 'r'), ...DRAWN_WITH },
  ellipse: { ...lengths('cx', 'cy', 'rx', 'ry'), ...DRAWN_WITH },
  line: { ...lengths('x1', 'y1', 'x2', 'y2'), ...DRAWN_WITH },
  polyline: { points, ...DRAWN_WITH },
  polygon: { points, ...DRAWN_WITH },
};
/** A title and a description: text alone, in any element but each other, and in no public copy. */
const WORDS = new Set(['title', 'desc']);
const SHAPES = ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'];
const CONTAINED = new Set(['g', 'defs', 'clipPath', 'linearGradient', 'radialGradient', ...SHAPES]);
const NOTHING: ReadonlySet<string> = new Set();
/** What may stand in each element, beside a title and a description. */
const CHILDREN = new Map<string, ReadonlySet<string>>([
  ...['svg', 'g', 'defs'].map((name) => [name, CONTAINED] as const),
  ['clipPath', new Set(SHAPES)],
  ...['linearGradient', 'radialGradient'].map((name) => [name, new Set(['stop'])] as const),
  ...['stop', ...SHAPES].map((name) => [name, NOTHING] as const),
]);

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** The prefixes the root may declare, each with the one address it may have. */
const PREFIXES = new Map([
  ['xlink', 'http://www.w3.org/1999/xlink'],
  ['svg', SVG_NAMESPACE],
  ['rdf', 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'],
  ['cc', 'http://creativecommons.org/ns#'],
  ['dc', 'http://purl.org/dc/elements/1.1/'],
  ['inkscape', 'http://www.inkscape.org/namespaces/inkscape'],
  ['sodipodi', 'http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd'],
  ['sketch', 'http://www.bohemiancoding.com/sketch/ns'],
  ['serif', 'http://www.serif.com/'],
  ['figma', 'http://www.figma.com/figma/ns'],
  ['bx', 'https://boxy-svg.com'],
  ['vectornator', 'http://vectornator.io'],
  ['i', 'http://ns.adobe.com/AdobeIllustrator/10.0/'],
  ['x', 'http://ns.adobe.com/Extensibility/1.0/'],
  ['graph', 'http://ns.adobe.com/Graphs/1.0/'],
]);
/** Of those, the drawing programs' own: an attribute with one of them carries nothing that is drawn. */
const PROGRAMS = new Set(['inkscape', 'sodipodi', 'sketch', 'serif', 'figma', 'bx', 'vectornator', 'i', 'x', 'graph']);
/** Attributes without a prefix that carry nothing that is drawn (`pathLength` measures dashes, which aren't taken). With `data-*`, they are left out of the copy. */
const LEFT_OUT = new Set(['version', 'baseProfile', 'class', 'enable-background', 'role', 'aria-label', 'aria-labelledby', 'aria-hidden', 'focusable', 'pathLength']);
/**
 * Attributes a browser compares as they are written, where others may have whitespace around their value: a
 * namespace with a space at its end is another one, and `id=" a "` is no target of `#a`.
 */
const AS_WRITTEN = new Set(['id', 'href', 'xlink:href', 'gradientUnits', 'clipPathUnits', 'spreadMethod']);
const isAsWritten = (attribute: string): boolean => AS_WRITTEN.has(attribute) || attribute === 'xmlns' || attribute.startsWith('xmlns:');
/** What letters are set with, which an editor knows as text. */
const OF_TEXT = /^(?:font(?:-.*)?|text-.*|letter-spacing|word-spacing|writing-mode|dominant-baseline|alignment-baseline|baseline-shift|kerning)$/;

// ---------------------------------------------------------------------------------------------
// The reader.

const WHITESPACE = /^[ \t\r\n]*$/;
const DECLARATION =
  /<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"1\.0"|'1\.0')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"[Uu][Tt][Ff]-8"|'[Uu][Tt][Ff]-8'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)'))?[ \t\r\n]*\?>/y;
const NAME = /[A-Za-z_][A-Za-z0-9_.:-]*/y;
const GAP = /[ \t\r\n]*/y;
const ATTRIBUTE = /([A-Za-z_][A-Za-z0-9_.:-]*)[ \t\r\n]*=[ \t\r\n]*(["'])/y;
/** Anything but the characters XML allows. */
const NOT_XML = /[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;
const ENTITIES = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"]]);

/** A pattern at exactly one place in the text. */
const at = (pattern: RegExp, text: string, position: number): RegExpExecArray | null => {
  pattern.lastIndex = position;
  return pattern.exec(text);
};
/** A name from the file, for `detail`. */
const named = (name: string): string => name.slice(0, 40);

/** The text with its character references resolved. One that isn't of the five or numeric, or that names no XML character, refuses. */
function resolved(text: string): string {
  let out = '';
  let from = 0;
  for (let next = text.indexOf('&'); next !== -1; next = text.indexOf('&', from)) {
    const reference = /^&(?:#([0-9]{1,7})|#x([0-9a-fA-F]{1,6})|([a-z]{2,4}));/.exec(text.slice(next, next + 12));
    if (reference === null) return refuse('malformed', 'an unknown character reference');
    const [whole, decimal, hex, name] = reference;
    const code = decimal !== undefined ? Number(decimal) : parseInt(hex ?? '0', 16);
    const character = name !== undefined ? ENTITIES.get(name) : code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : undefined;
    if (character === undefined || NOT_XML.test(character)) return refuse('malformed', 'an unknown character reference');
    out += text.slice(from, next) + character;
    from = next + whole.length;
  }
  return out + text.slice(from);
}

type Open = { name: string; attributes: (readonly [string, string])[]; children: SvgNode[]; id: string | null };
type Reference = { id: string; to: 'gradient' | 'clipPath' };

/** What one reading gathers beside the tree, to settle once the whole file is read. */
type Gathered = {
  prefixes: Set<string>;
  /** The elements by `id`, for those whose `id` can be referred to; null for one that stands twice. */
  ids: Map<string, string | null>;
  references: Reference[];
  /** A gradient's own reference to another, by its `id`. */
  gradients: Map<string, string>;
};

/** What an editor is best told of an element outside the lists. `rest` is what follows it: a pattern is often only a picture's wrapping. */
function reasonOf(name: string, rest: () => string): SvgReason {
  if (name === 'style') return 'style';
  if (['text', 'tspan', 'textPath'].includes(name)) return 'text';
  if (name === 'image' || (name === 'pattern' && /<image[ \t\r\n/>]/.test(rest()))) return 'picture';
  return name === 'metadata' || name.includes(':') ? 'program' : 'content';
}

/** The element, if it is on the list and may stand where it does. */
function assertPlace(name: string, parent: Open | undefined, rest: () => string): void {
  if (!Object.hasOwn(ATTRIBUTES, name) && !WORDS.has(name)) refuse(reasonOf(name, rest), `the element ${named(name)}`);
  if (parent === undefined) {
    if (name !== 'svg') refuse('malformed', `the root is ${named(name)}`);
  } else if (WORDS.has(parent.name) || !(WORDS.has(name) || CHILDREN.get(parent.name)!.has(name))) refuse('content', `the element ${name} in ${parent.name}`);
}

/** An element's attributes as it is drawn with them, in the order of the lists, and its `id`. */
function drawnAttributes(name: string, given: ReadonlyMap<string, string>, clipped: boolean, gathered: Gathered): Pick<Open, 'attributes' | 'id'> {
  const root = name === 'svg';
  if (root) {
    if (given.get('xmlns') !== SVG_NAMESPACE) refuse('malformed', 'the root is not in the SVG namespace');
    for (const [attribute, value] of given) {
      if (!attribute.startsWith('xmlns:')) continue;
      const prefix = attribute.slice('xmlns:'.length);
      if (PREFIXES.get(prefix) !== value) refuse('content', `the declaration ${named(attribute)}`);
      gathered.prefixes.add(prefix);
    }
  }
  const grammars: Record<string, Grammar> = ATTRIBUTES[name] ?? {};
  const drawn = new Map<string, string>();
  let id: string | null = null;
  for (const [attribute, value] of given) {
    if (attribute === 'xmlns' || attribute.startsWith('xmlns:')) {
      if (!root) refuse('content', 'a declaration inside the picture');
      continue;
    }
    if (attribute === 'id') {
      id = value;
      continue;
    }
    if (attribute === 'style') refuse('style', 'the attribute style');
    if (attribute === 'xml:space' && (value === 'preserve' || value === 'default')) continue;
    if (LEFT_OUT.has(attribute) || /^data-[a-zA-Z0-9_.-]+$/.test(attribute)) continue;
    const [prefix, local, more] = attribute.split(':');
    if (local !== undefined && local !== '' && more === undefined && PROGRAMS.has(prefix!) && gathered.prefixes.has(prefix!)) continue;
    // The older spelling of a gradient's reference. It is read, and written, as the newer one.
    const own = attribute === 'xlink:href' && gathered.prefixes.has('xlink') ? 'href' : attribute;
    if (!Object.hasOwn(grammars, own)) refuse(OF_TEXT.test(own) ? 'text' : 'content', `the attribute ${named(attribute)} on ${name}`);
    if (drawn.has(own)) refuse('content', `${own} twice on ${name}`);
    if (!grammars[own]!(value)) refuse(own === 'viewBox' ? 'viewbox' : 'malformed', `the value of ${own} on ${name}`);
    drawn.set(own, value);
    const target = (own === 'href' ? LOCAL_HREF : LOCAL_URL).exec(value)?.[1];
    if (target === undefined) continue;
    // Each level of clips within clips would draw every level under it again.
    if (own === 'clip-path' && clipped) refuse('limits', 'a clip inside a clipPath');
    gathered.references.push({ id: target, to: own === 'clip-path' ? 'clipPath' : 'gradient' });
    if (own === 'href' && id === null) id = given.get('id') ?? null;
    if (own === 'href' && id !== null) gathered.gradients.set(id, target);
  }
  if (id !== null && LOCAL_HREF.test(`#${id}`)) gathered.ids.set(id, gathered.ids.has(id) ? null : name);
  return { id, attributes: Object.keys(grammars).flatMap((key) => (drawn.has(key) ? [[key, drawn.get(key)!] as const] : [])) };
}

/** The start tag at `position`, just past its `<`: its name, its attributes as written, and where it ends. */
function readTag(text: string, position: number): { name: string; given: Map<string, string>; closed: boolean; end: number } {
  const name = at(NAME, text, position)?.[0] ?? refuse('malformed', 'a tag without a name');
  const given = new Map<string, string>();
  for (let here = position + name.length; ; ) {
    const gap = at(GAP, text, here)![0].length;
    here += gap;
    if (text[here] === '>') return { name, given, closed: false, end: here + 1 };
    if (text[here] === '/' && text[here + 1] === '>') return { name, given, closed: true, end: here + 2 };
    const attribute = gap === 0 ? null : at(ATTRIBUTE, text, here);
    if (attribute === null) return refuse('malformed', `the tag ${named(name)}`);
    const key = attribute[1]!;
    const from = here + attribute[0].length;
    const to = text.indexOf(attribute[2]!, from);
    if (to === -1) return refuse('malformed', `the tag ${named(name)}`);
    const limit = (key === 'd' && name === 'path') || key === 'points' ? MAX_PATH_LENGTH : MAX_VALUE_LENGTH;
    if (to - from > limit) refuse('limits', `${named(key)} on ${named(name)} is longer than ${limit} characters`);
    const raw = text.slice(from, to);
    if (raw.includes('<')) refuse('malformed', `the tag ${named(name)}`);
    if (given.has(key)) refuse('malformed', `${named(key)} twice on ${named(name)}`);
    if (given.size === MAX_ATTRIBUTES) refuse('limits', `more than ${MAX_ATTRIBUTES} attributes on ${named(name)}`);
    const value = resolved(raw);
    given.set(key, isAsWritten(key) ? value : value.replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, ''));
    here = to + 1;
  }
}

/** Shapes, and the characters of their paths, as the work of drawing a clip once. */
const workOf = (clipPath: SvgNode): number =>
  clipPath.children.reduce((sum, shape) => sum + 1 + Math.floor((shape.attributes.find(([name]) => name === 'd' || name === 'points')?.[1].length ?? 0) / CLIP_CHARACTERS), 0);

/** What counting the crossings has found and looked at so far, in the whole file. */
type Counted = { pairs: number; looks: number };

/** Counts the pairs of a shape's lines and curves whose boxes overlap, `times` over, and stops at the bound. */
function countCrossings(shape: SvgNode, times: number, counted: Counted): void {
  const data = shape.attributes.find(([name]) => name === 'd' || name === 'points');
  if (data === undefined) return;
  const boxes = (data[0] === 'd' ? readPath(data[1]) : readPoints(data[1])) ?? [];
  // From left to right, each against those that reach as far as it starts.
  const order = Array.from({ length: boxes.length / 4 }, (_, i) => i * 4).sort((a, b) => boxes[a]! - boxes[b]!);
  let open: number[] = [];
  for (const box of order) {
    counted.looks += open.length;
    if (counted.looks > MAX_COMPARISONS) refuse('limits', 'paths with too much side by side');
    open = open.filter((other) => boxes[other + 1]! > boxes[box]!);
    for (const other of open) if (boxes[other + 2]! < boxes[box + 3]! && boxes[other + 3]! > boxes[box + 2]!) counted.pairs += times;
    if (counted.pairs > MAX_CROSSINGS) refuse('limits', `paths that cross themselves more than ${MAX_CROSSINGS} times`);
    open.push(box);
  }
}

/**
 * Holds what multiplies to its bounds: the layers, each clip's work times the shapes it is drawn over, the shapes
 * drawn with a gradient, and the crossings in paths. One walk of the tree. What is only defined draws nothing by
 * itself. What is hidden counts as if it were shown.
 */
function boundDrawing(root: SvgNode, clips: ReadonlyMap<string, SvgNode>): void {
  const works = new Map([...clips].map(([id, clipPath]) => [id, workOf(clipPath)]));
  const uses = new Map<string, number>();
  const counted: Counted = { pairs: 0, looks: 0 };
  let layers = 0;
  let total = 0;
  let paints = 0;
  /** The shapes drawn by a node. */
  const drawnBy = (node: SvgNode): number => {
    if (node.name === 'defs' || node.name === 'clipPath' || node.name.endsWith('Gradient')) return 0;
    const isShape = CHILDREN.get(node.name) === NOTHING;
    const drawn = isShape ? 1 : node.children.reduce((sum, child) => sum + drawnBy(child), 0);
    for (const [name, value] of node.attributes) {
      if (name === 'opacity') layers++;
      const used = name === 'clip-path' || name === 'fill' || name === 'stroke' ? LOCAL_URL.exec(value)?.[1] : undefined;
      if (used === undefined) continue;
      if (name === 'clip-path') {
        layers++;
        total += works.get(used)! * Math.max(1, drawn);
        uses.set(used, (uses.get(used) ?? 0) + 1);
        // A group's paint is inherited by what is in it.
      } else paints += Math.max(1, drawn);
    }
    if (isShape) countCrossings(node, 1, counted);
    return drawn;
  };
  drawnBy(root);
  if (layers > MAX_LAYERS) refuse('limits', `more than ${MAX_LAYERS} clips used and elements faded`);
  if (paints > MAX_GRADIENT_PAINTS) refuse('limits', `more than ${MAX_GRADIENT_PAINTS} shapes drawn with a gradient`);
  if (total > MAX_CLIP_WORK) refuse('limits', `clips that take more than ${MAX_CLIP_WORK} to draw`);
  for (const [id, times] of uses) for (const shape of clips.get(id)!.children) countCrossings(shape, times, counted);
}

/** Every reference leads to one element of its kind, and no gradient refers on for ever. */
function settleReferences({ ids, references, gradients }: Gathered): void {
  for (const { id, to } of references) {
    const target = ids.get(id);
    const right = to === 'clipPath' ? target === 'clipPath' : target === 'linearGradient' || target === 'radialGradient';
    if (!right) refuse('malformed', `a reference to a ${to} that is not there once`);
  }
  for (const start of gradients.keys()) {
    let here: string | undefined = start;
    for (let steps = 0; here !== undefined; steps++) {
      if (steps > MAX_GRADIENT_STEPS) refuse('limits', 'gradients that refer on too far');
      here = gradients.get(here);
    }
  }
}

function read(bytes: Uint8Array): SvgPicture {
  if (bytes.byteLength > MAX_SVG_BYTES) refuse('size', `larger than ${MAX_SVG_BYTES} bytes`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return refuse('malformed', 'not UTF-8');
  }
  if (NOT_XML.test(text)) refuse('malformed', 'a character XML does not allow');

  const gathered: Gathered = { prefixes: new Set(), ids: new Map(), references: [], gradients: new Map() };
  const open: Open[] = [];
  const identified: { node: Open; id: string }[] = [];
  let root: Open | null = null;
  let elements = 0;
  let clips = 0;

  const close = () => {
    const done = open.pop()!;
    if (done.name === 'clipPath') clips--;
    // A title and a description were read, and are no part of the picture.
    if (WORDS.has(done.name)) return;
    if (done.id !== null) identified.push({ node: done, id: done.id });
    const parent = open.at(-1);
    if (parent !== undefined) parent.children.push(done);
  };

  for (let position = at(DECLARATION, text, 0)?.[0].length ?? 0; position < text.length; ) {
    const next = text.indexOf('<', position);
    const between = text.slice(position, next === -1 ? text.length : next);
    const inWords = WORDS.has(open.at(-1)?.name ?? '');
    if (inWords) {
      if (between.length > MAX_VALUE_LENGTH) refuse('limits', `a title longer than ${MAX_VALUE_LENGTH} characters`);
      if (between.includes(']]>')) refuse('malformed', 'text that is not XML');
      resolved(between);
    } else if (!WHITESPACE.test(between)) refuse('malformed', 'text between the elements');
    if (next === -1) break;

    if (text.startsWith('<!--', next)) {
      const end = text.indexOf('--', next + 4);
      if (end === -1 || text[end + 2] !== '>' || /[<>]/.test(text.slice(next + 4, end))) refuse('malformed', 'a comment');
      position = end + 3;
    } else if (text[next + 1] === '!' || text[next + 1] === '?') {
      refuse('malformed', 'a DOCTYPE, CDATA or a processing instruction');
    } else if (text[next + 1] === '/') {
      const name = at(NAME, text, next + 2)?.[0] ?? '';
      const end = next + 2 + name.length + at(GAP, text, next + 2 + name.length)![0].length;
      if (name === '' || name !== open.at(-1)?.name || text[end] !== '>') refuse('malformed', 'a closing tag');
      close();
      position = end + 1;
    } else {
      const tag = readTag(text, next + 1);
      const parent = open.at(-1);
      if (parent === undefined && root !== null) refuse('malformed', 'more than one root');
      assertPlace(tag.name, parent, () => text.slice(tag.end));
      if (++elements > MAX_ELEMENTS) refuse('limits', `more than ${MAX_ELEMENTS} elements`);
      if (open.length === MAX_DEPTH) refuse('limits', `elements more than ${MAX_DEPTH} deep`);
      if (tag.name === 'clipPath') clips++;
      if (tag.name === 'stop' && parent!.children.length === MAX_STOPS) refuse('limits', `more than ${MAX_STOPS} stops in a gradient`);
      const element: Open = { name: tag.name, children: [], ...drawnAttributes(tag.name, tag.given, clips > 0, gathered) };
      root ??= element;
      open.push(element);
      if (tag.closed) close();
      position = tag.end;
    }
  }
  if (root === null || open.length > 0) return refuse('malformed', 'no whole picture');

  settleReferences(gathered);
  const wanted = new Set(gathered.references.map((reference) => reference.id));
  for (const { node, id } of identified) if (wanted.has(id)) node.attributes.unshift(['id', id]);
  boundDrawing(root, new Map(identified.filter(({ node }) => node.name === 'clipPath').map(({ node, id }) => [id, node])));

  const box = VIEW_BOX.exec(root.attributes.find(([name]) => name === 'viewBox')?.[1] ?? '');
  const sides = box === null ? [] : [Number(box[3]), Number(box[4])];
  if (sides.length === 0 || sides.some((side) => !(side > 0 && side <= MAX_SIDE))) return refuse('viewbox', 'no viewBox with a width and a height');
  const [width, height] = sides.map((side) => Math.max(1, Math.round(side))) as [number, number];
  return { width, height, root: drawing(root) };
}

/** The tree without what only the reading needed. */
const drawing = ({ name, attributes, children }: SvgNode): SvgNode => ({ name, attributes, children: children.map(drawing) });

/** Reads a file: the picture in it, or why it is refused. Never throws for what a file holds. */
export function readSvg(bytes: Uint8Array): SvgRead {
  try {
    return { ok: true, picture: read(bytes) };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason, detail: error.message };
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// The public copy.

/** What a value in the copy may be made of. Every grammar above lets through less; this holds also if one were loosened. */
const WRITABLE = /^[A-Za-z0-9 #%()+,.:_-]*$/;

function written(node: SvgNode): string {
  const attributes = node.attributes.map(([name, value]) => {
    if (!WRITABLE.test(value)) throw new Error(`svg: the value of ${name} can't be written`);
    return ` ${name}="${value}"`;
  });
  const start = `<${node.name}${node.name === 'svg' ? ` xmlns="${SVG_NAMESPACE}"` : ''}${attributes.join('')}`;
  return node.children.length === 0 ? `${start}/>` : `${start}>${node.children.map(written).join('')}</${node.name}>`;
}

/** The picture as a file of its own: what was read and nothing else, so equal pictures give equal bytes. */
export const writeSvg = (picture: SvgPicture): Uint8Array<ArrayBuffer> => new TextEncoder().encode(written(picture.root));

/**
 * The public copy of an SVG (§5.6): written anew from what was read in the original, then read back by the
 * same reader, which must find the same picture. Throws for a file the reader refuses, and for a copy it
 * refuses or reads otherwise: such a file is never published.
 */
export function publicSvg(original: Uint8Array): Uint8Array<ArrayBuffer> {
  const first = readSvg(original);
  if (!first.ok) throw new Error(`svg: refused (${first.reason}: ${first.detail})`);
  const copy = writeSvg(first.picture);
  const again = readSvg(copy);
  if (!again.ok || again.picture.width !== first.picture.width || again.picture.height !== first.picture.height) throw new Error('svg: the copy is not the picture');
  const twice = writeSvg(again.picture);
  if (twice.byteLength !== copy.byteLength || twice.some((byte, i) => byte !== copy[i])) throw new Error('svg: the copy is not the picture');
  return copy;
}
