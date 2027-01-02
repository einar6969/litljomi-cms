// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bigCurves, clipOfGroup, clipOfPath, clipOfShapes, clipsInGroups, dashes, faded, gradientOfStops, manyClips, onePath, outlines, scribble, shapes } from '../../../e2e/svg-cost/recipes';
import { CLIP_CHARACTERS, MAX_ATTRIBUTES, MAX_CLIP_WORK, MAX_CROSSINGS, MAX_DEPTH, MAX_ELEMENTS, MAX_GRADIENT_PAINTS, MAX_GRADIENT_STEPS, MAX_LAYERS, MAX_PATH_LENGTH, MAX_SIDE, MAX_STOPS, MAX_SVG_BYTES, MAX_VALUE_LENGTH, publicSvg, readSvg, writeSvg, type SvgReason } from '../svg';

// The rule these hold is at the top of ../svg.ts. Every drawing here is made for the tests.

const NS = 'http://www.w3.org/2000/svg';
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (file: Uint8Array) => new TextDecoder().decode(file);
/** A picture around what is tested, and one whose root has more attributes. */
const around = (inside: string, root = '') => `<svg xmlns="${NS}" viewBox="0 0 24 24"${root}>${inside}</svg>`;
const DOT = '<path d="M1 1h4v4z"/>';

const reasonOf = (file: string | Uint8Array): SvgReason | 'taken' => {
  const read = readSvg(typeof file === 'string' ? bytes(file) : file);
  return read.ok ? 'taken' : read.reason;
};

/** As the common tools save with "presentation attributes". */
const EXPORTS: Record<string, string> = {
  plain: around(DOT),
  figma: `<svg width="120" height="40" viewBox="0 0 120 40" fill="none" xmlns="${NS}">
<g clip-path="url(#clip0_12_34)">
<path fill-rule="evenodd" clip-rule="evenodd" d="M10.5 2.25C4.7 2.25 0 6.95 0 12.75L21 12.75C21 6.95 16.3 2.25 10.5 2.25Z" fill="white" fill-opacity="0.9"/>
<rect id="Group 1" x="30" y="2" width="20" height="20" rx="4" fill="url(#paint0_linear_12_34)"/>
</g>
<defs>
<linearGradient id="paint0_linear_12_34" x1="30" y1="2" x2="50" y2="22" gradientUnits="userSpaceOnUse">
<stop stop-color="#FF8800"/>
<stop offset="1" stop-color="#F80" stop-opacity="0"/>
</linearGradient>
<clipPath id="clip0_12_34">
<rect width="120" height="40" fill="white"/>
</clipPath>
</defs>
</svg>
`,
  illustrator: `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<svg version="1.1" id="Layer_1" xmlns="${NS}" xmlns:xlink="http://www.w3.org/1999/xlink" x="0px" y="0px"
\t viewBox="0 0 200 100" enable-background="new 0 0 200 100" xml:space="preserve">
<g>
\t<polygon fill="#FFFFFF" points="10,10 20,10 15,20 \t"/>
\t<radialGradient id="SVGID_1_" cx="50" cy="50" r="12.5" gradientTransform="matrix(1 0 0 -1 0 100)" gradientUnits="userSpaceOnUse">
\t\t<stop  offset="0" stop-color="#FFFFFF"/>
\t\t<stop  offset="1" stop-color="#000000"/>
\t</radialGradient>
\t<circle fill="url(#SVGID_1_)" stroke="#231F20" stroke-width="0.5" stroke-miterlimit="10" cx="50" cy="50" r="12.5"/>
</g>
</svg>`,
  inkscape: `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<svg width="48mm" height="24mm" viewBox="0 0 48 24" version="1.1" id="svg5" inkscape:version="1.2" sodipodi:docname="merki.svg"
  xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
  xmlns:xlink="http://www.w3.org/1999/xlink" xmlns="${NS}" xmlns:svg="${NS}">
  <defs id="defs2">
    <linearGradient id="a"><stop offset="0%" stop-color="red"/><stop offset="100%" stop-color="blue"/></linearGradient>
    <linearGradient id="b" xlink:href="#a" x1="0" y1="0" x2="48" y2="0" gradientUnits="userSpaceOnUse"/>
  </defs>
  <g inkscape:label="Lag &#225; &amp; b" inkscape:groupmode="layer" id="layer1" transform="translate(-1.5,2) rotate(45)">
    <ellipse cx="10" cy="10" rx="8" ry="4" fill="url(#b)"/>
  </g>
</svg>`,
  sketch: `<?xml version="1.0" encoding="UTF-8"?>
<svg width="24px" height="24px" viewBox="0 0 24 24" version="1.1" xmlns="${NS}" xmlns:xlink="http://www.w3.org/1999/xlink">
    <title>Icon/Merki &amp; fleira</title>
    <desc>Created with a tool.</desc>
    <g id="Page-1" stroke="none" stroke-width="1" fill="none" fill-rule="evenodd">
        <polyline id="Line" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" points="1 1 5 9 9 1"></polyline>
        <line x1="1" y1="20" x2="23" y2="20" stroke="rgb(10, 20, 30)"></line>
    </g>
</svg>`,
  web: `<svg aria-label="Merki" role="img" class="logo" data-name="Layer 1" focusable="false" viewBox="0 0 101.5 33.4" xmlns="${NS}"><g transform="matrix(1 0 0-1 0 5)scale(.5)" fill="rgba(255,255,255,.5)"><path d="M.5.5l1e1-2 3,4a1 1 0 01.5.5z"/></g></svg>`,
};

describe('files it takes', () => {
  it.each(Object.entries(EXPORTS))('%s', (_, file) => {
    expect(readSvg(bytes(file))).toMatchObject({ ok: true });
    expect(text(publicSvg(bytes(file)))).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[^"]+"[^>]*>.*<\/svg>$/);
  });

  it('the size is the viewBox’s, in whole numbers and at least 1', () => {
    const size = (box: string) => {
      const read = readSvg(bytes(`<svg xmlns="${NS}" viewBox="${box}" width="7" height="7"/>`));
      return read.ok ? [read.picture.width, read.picture.height] : read.reason;
    };
    expect(size('0 0 101.5 33.4')).toEqual([102, 33]);
    expect(size('-5, -5, .2, 1e2')).toEqual([1, 100]);
    expect(size('0 0 0 10')).toBe('viewbox');
    expect(size('0 0 -4 10')).toBe('viewbox');
    expect(size('0 0 10')).toBe('viewbox');
    expect(size(`0 0 ${MAX_SIDE + 1} 10`)).toBe('viewbox');
    expect(size('0 0 1e999 10')).toBe('viewbox');
    expect(reasonOf(`<svg xmlns="${NS}" width="10" height="10"/>`)).toBe('viewbox');
  });
});

/** The lists of docs/plans/svg-files.md, each attribute with a value that must reach the public copy. */
const DRAWN = {
  transform: 'rotate(4)', 'clip-path': 'url(#c)', 'clip-rule': 'evenodd', color: 'red', display: 'inline', visibility: 'visible', opacity: '.5', fill: 'url(#l)', 'fill-opacity': '50%', 'fill-rule': 'evenodd',
  stroke: '#123', 'stroke-width': '2px', 'stroke-opacity': '.25', 'stroke-linecap': 'round', 'stroke-linejoin': 'bevel', 'stroke-miterlimit': '3', 'paint-order': 'stroke fill', 'vector-effect': 'non-scaling-stroke', 'shape-rendering': 'crispEdges',
};
const own = (...names: string[]) => Object.fromEntries(names.map((name) => [name, '1.5']));
const GRADIENT = { gradientUnits: 'userSpaceOnUse', gradientTransform: 'scale(2)', spreadMethod: 'reflect', href: '#l' };
const LISTED: Record<string, Record<string, string>> = {
  svg: { viewBox: '0 0 24 24', preserveAspectRatio: 'xMinYMax slice', ...own('x', 'y', 'width', 'height'), ...DRAWN },
  g: DRAWN,
  defs: DRAWN,
  // A clip has no clip of its own.
  clipPath: { clipPathUnits: 'objectBoundingBox', ...DRAWN, 'clip-path': 'none' },
  linearGradient: { ...own('x1', 'y1', 'x2', 'y2'), ...GRADIENT },
  radialGradient: { ...own('cx', 'cy', 'r', 'fx', 'fy', 'fr'), ...GRADIENT },
  stop: { offset: '50%', 'stop-color': 'blue', 'stop-opacity': '.5' },
  path: { d: 'M1 1h2', ...DRAWN },
  rect: { ...own('x', 'y', 'width', 'height', 'rx', 'ry'), ...DRAWN },
  circle: { ...own('cx', 'cy', 'r'), ...DRAWN },
  ellipse: { ...own('cx', 'cy', 'rx', 'ry'), ...DRAWN },
  line: { ...own('x1', 'y1', 'x2', 'y2'), ...DRAWN },
  polyline: { points: '1,2 3,4', ...DRAWN },
  polygon: { points: '1,2 3,4', ...DRAWN },
};
/** Every attribute of SVG 1.1 and 2 that is on no list for at least one element, and some of HTML's. */
const OTHERS = (
  'mask filter style marker marker-start marker-mid marker-end stroke-dasharray stroke-dashoffset clip overflow cursor pointer-events mix-blend-mode isolation image-rendering color-interpolation color-rendering color-profile ' +
  'flood-color flood-opacity lighting-color enable-src font font-family font-size text-anchor letter-spacing direction unicode-bidi writing-mode xlink:href xlink:type xlink:show xlink:title xml:base xml:lang lang tabindex target ' +
  'rel download ping src srcset srcdoc content externalResourcesRequired requiredFeatures requiredExtensions systemLanguage attributeName begin dur values from to by in result type media nonce crossorigin part slot is rotate refX refY ' +
  'markerUnits maskUnits patternUnits patternTransform filterUnits primitiveUnits contentScriptType contentStyleType zoomAndPan onload onclick transform-origin transform-box will-change'
).split(' ');

describe('the lists', () => {
  /** A picture with one of the element, with these attributes, and the targets they refer to. */
  const withOne = (name: string, attributes: Record<string, string>) => {
    const given = Object.entries(attributes).map(([key, value]) => ` ${key}="${value}"`).join('');
    const targets = '<clipPath id="c"/><linearGradient id="l"/>';
    if (name === 'svg') return `<svg xmlns="${NS}"${'viewBox' in attributes ? '' : ' viewBox="0 0 1 1"'}${given}>${targets}</svg>`;
    return around(`${targets}${name === 'stop' ? `<linearGradient><stop${given}/></linearGradient>` : `<${name}${given}/>`}`);
  };

  it.each(Object.entries(LISTED))('%s: every attribute of its list reaches the copy, and no other is taken', (name, attributes) => {
    for (const [key, value] of Object.entries(attributes)) {
      const copy = text(publicSvg(bytes(withOne(name, { [key]: value }))));
      const tags = [...copy.matchAll(new RegExp(`<${name}[ />][^>]*`, 'g'))].map((m) => m[0]);
      expect(tags.some((tag) => tag.includes(` ${key}="${value}"`)), `${key} on ${name}: ${copy}`).toBe(true);
    }
    const every = new Set([...Object.values(LISTED).flatMap((listed) => Object.keys(listed)), ...OTHERS]);
    for (const key of every) if (!(key in attributes)) expect(reasonOf(withOne(name, { [key]: Object.values(LISTED).find((listed) => key in listed)?.[key] ?? 'none' })), `${key} on ${name}`).not.toBe('taken');
  });

  it('the attributes left out of the copy are these, and no others', () => {
    const left = ['version', 'baseProfile', 'class', 'enable-background', 'role', 'aria-label', 'aria-labelledby', 'aria-hidden', 'focusable', 'pathLength', 'data-a', 'id'];
    for (const key of left) expect(text(publicSvg(bytes(around(`<path d="M1 1" ${key}="a"/>`))))).toBe(text(publicSvg(bytes(around('<path d="M1 1"/>')))));
    expect(text(publicSvg(bytes(around(DOT, ' xml:space="preserve"'))))).toBe(text(publicSvg(bytes(around(DOT)))));
  });
});

describe('the public copy', () => {
  it('can be made of whatever is accepted: every character, in every attribute', () => {
    const characters = [...Array.from({ length: 0x250 }, (_, i) => i + 1), 0x17f, 0x131, 0x1e9e, 0x2028, 0x212a, 0x212b, 0x3000, 0xfeff, 0xff11, 0xff41, 0x1d400];
    // Each attribute on one element that has it: an attribute has one grammar, wherever it stands.
    const each = new Map(Object.entries(LISTED).flatMap(([name, listed]) => (name === 'svg' || name === 'stop' ? [] : Object.entries(listed).map(([key, value]) => [key, [name, value]] as const))));
    for (const [key, [name, value]] of each)
      for (const code of characters) {
        // At the start, at the end, and in the place of the first letter it could be folded to.
        const c = `&#${code};`;
        for (const odd of [`${c}${value}`, `${value}${c}`, value.replace(/[a-z]/i, c)]) {
          const file = bytes(`<svg xmlns="${NS}" viewBox="0 0 1 1"><clipPath id="c"/><linearGradient id="l"/><${name} ${key}="${odd}"/></svg>`);
          if (readSvg(file).ok) expect(() => publicSvg(file), `${key}="${odd}"`).not.toThrow();
        }
      }
  });

  it('keeps what is hidden and what is only defined, as they are', () => {
    const hidden = '<defs><path d="M1 1h1"/></defs><g display="none"><path d="M2 2h2"/></g>';
    expect(text(publicSvg(bytes(around(hidden))))).toBe(around(hidden));
  });

  it('holds what is drawn, in one form, and nothing else', () => {
    expect(text(publicSvg(bytes(EXPORTS.inkscape!)))).toBe(
      `<svg xmlns="${NS}" viewBox="0 0 48 24" width="48mm" height="24mm"><defs>` +
        '<linearGradient id="a"><stop offset="0%" stop-color="red"/><stop offset="100%" stop-color="blue"/></linearGradient>' +
        '<linearGradient id="b" x1="0" y1="0" x2="48" y2="0" gradientUnits="userSpaceOnUse" href="#a"/></defs>' +
        '<g transform="translate(-1.5,2) rotate(45)"><ellipse cx="10" cy="10" rx="8" ry="4" fill="url(#b)"/></g></svg>',
    );
  });

  it('leaves out titles, comments, names, and attributes that carry nothing', () => {
    for (const file of Object.values(EXPORTS)) expect(text(publicSvg(bytes(file)))).not.toMatch(/title|desc|<!|<\?|class|data-|aria|role|xmlns:|inkscape|sodipodi|version|Generator|merki/i);
  });

  it('the order attributes were written in, quotes and whitespace make no difference', () => {
    const one = around('<path d="M1 1\n\t h4" fill="red"/>');
    const other = `<!-- a -->\n${around(" <path  fill = 'red'\n d='  M1&#x20;1 h4 '  ></path >  ")}\n`;
    expect(text(publicSvg(bytes(other)))).toBe(text(publicSvg(bytes(one))));
  });

  it('refuses to be made of a refused file', () => {
    expect(() => publicSvg(bytes(around('<script/>')))).toThrow('refused');
  });
});

/** What could run, load or hide something, by where it stands. Each is refused, whatever the reason. */
const HOSTILE: Record<string, (string | Uint8Array)[]> = {
  'script, in every place and namespace': [
    around('<script>alert(1)</script>'),
    around('<script/>'),
    around(`<g>${DOT}<defs><script href="https://example.com/a.js"/></defs></g>`),
    around('<svg:script>alert(1)</svg:script>', ` xmlns:svg="${NS}"`),
    around('<h:script>alert(1)</h:script>', ' xmlns:h="http://www.w3.org/1999/xhtml"'),
    around('<script xmlns="http://www.w3.org/1999/xhtml">alert(1)</script>'),
    around('<g xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></g>'),
    around('<inkscape:g><script/></inkscape:g>', ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"'),
    around('<title><script>alert(1)</script></title>'),
    around('<desc><g/></desc>'),
    around('<path d="M1 1"><script/></path>'),
    around('<metadata><script/></metadata>'),
    around('<!-- <script>alert(1)</script> -->'),
    around('<SCRIPT/>'),
    around('<Script/>'),
    around('<scr\u0000ipt/>'),
    around('<\u017fcript/>'),
    around('< script/>'),
    around('<script\n/>'),
    `${around(DOT)}<script xmlns="${NS}">alert(1)</script>`,
    `<html xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></html>`,
  ],
  'elements outside the list': [
    ...['foreignObject', 'image', 'use', 'a', 'text', 'tspan', 'textPath', 'style', 'animate', 'animateTransform', 'animateMotion', 'set', 'discard', 'iframe', 'embed', 'object', 'audio', 'video', 'canvas'],
    ...['metadata', 'switch', 'symbol', 'marker', 'mask', 'pattern', 'filter', 'feImage', 'view', 'handler', 'listener', 'solidcolor', 'font', 'cursor', 'html', 'body', 'link', 'meta', 'base', 'constructor', '__proto__', 'toString'],
  ].map((name) => around(`<${name}/>`)),
  'a nested svg, and elements where they have no place': [around(around(DOT)), around('<stop/>'), around('<clipPath><g/></clipPath>'), around('<linearGradient><path d="M1 1"/></linearGradient>'), around('<rect><rect/></rect>')],
  'event attributes and style': [
    ...['onload', 'onclick', 'onbegin', 'onerror', 'ONLOAD', 'OnLoad', 'onfocusin', 'on', 'onx'].flatMap((name) => [around(DOT, ` ${name}="alert(1)"`), around(`<path d="M1 1" ${name}="alert(1)"/>`), around(`<title ${name}="alert(1)">a</title>`)]),
    around(DOT, ' style="fill:red"'),
    around('<g style="background:url(https://example.com/a)"/>'),
    around(DOT, ' xmlns:ev="http://www.w3.org/2001/xml-events" ev:event="load"'),
    around(DOT, ' inkscape:onload="alert(1)"'),
    around(DOT, ' data-="a"'),
    around(DOT, ' xlink:href="#a"'),
    around(DOT, ' tabindex="0"'),
    around(DOT, ' xml:base="https://example.com/"'),
    around(DOT, ' requiredExtensions="a"'),
    around(DOT, ' constructor="a"'),
  ],
  'references out of the file, in every attribute that takes one': ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java&#10;script:alert(1)', '&#106;avascript:alert(1)', 'data:text/html,a', 'data:image/svg+xml,a', 'https://example.com/a.svg#a', '//example.com/a#a', 'a.svg#a', '/a#a', '#', '# a', '#a b', '']
    .flatMap((target) => [
      ...['fill', 'stroke', 'clip-path', 'color'].flatMap((name) => [around(`<path d="M1 1" ${name}="url(${target})"/>`), around(`<path d="M1 1" ${name}="url('${target}')"/>`), around(`<path d="M1 1" ${name}="${target}"/>`)]),
      around(`<linearGradient id="a"/><linearGradient href="${target}"/>`),
      around(`<linearGradient id="a"/><radialGradient xlink:href="${target}"/>`, ' xmlns:xlink="http://www.w3.org/1999/xlink"'),
      around(`<stop stop-color="url(${target})"/>`),
      around(`<g mask="url(${target})"/>`),
      around(`<g filter="url(${target})"/>`),
    ])
    // A colour's one legal empty neighbour is no value at all, which no list has.
    .concat(around(DOT, ' href="#a"'), around('<path d="M1 1" href="#a"/>'), around('<path d="M1 1" src="a"/>')),
  'values that are more than they say': [
    around('<path d="M1 1" fill="url(#a) url(https://example.com)"/><linearGradient id="a"/>'),
    around('<path d="M1 1" fill="red;stroke:url(https://example.com)"/>'),
    around('<path d="M1 1" fill="var(--a)"/>'),
    around('<path d="M1 1" fill="expression(alert(1))"/>'),
    around('<path d="M1 1" fill="u\\72l(https://example.com)"/>'),
    around('<path d="M1 1" fill="red/**/"/>'),
    around('<path d="path(1)"/>'),
    around('<path d="1 1"/>'),
    around('<path d="M1 1&#34; onload=&#34;alert(1)"/>'),
    around('<path d="M1 1&quot;/&gt;&lt;script&gt;"/>'),
    around('<polygon points="1,1 url(#a)"/>'),
    around('<rect width="calc(1px)"/>'),
    around('<rect width="1\u00a0px"/>'),
    around('<g transform="translate(1) url(#a)"/>'),
    around('<g transform="translate()"/>'),
    around('<g transform="perspective(1)"/>'),
    around('<g stroke-dasharray="1 2"/>'),
    around('<g stroke-dasharray="none"/>'),
    around('<g stroke-dashoffset="0"/>'),
    around('<g fill="blac\u212a"/>'),
    around('<g fill="blac&#x212A;"/>'),
    around('<g fill="\u017filver"/>'),
    around('<g fill="p\u0131nk"/>'),
    around('<g fill="\uff52\uff45\uff44"/>'),
    around('<g opacity="\u0661"/>'),
    around('<g opacity="NaN"/>'),
    around('<g display="a"/>'),
    around('<g fill="constructor"/>'),
  ],
  'declarations that turn a name into another': [
    around(DOT, ` xmlns:inkscape="${NS}"`),
    around(DOT, ' xmlns:inkscape="http://www.w3.org/1999/xlink"'),
    around(DOT, ' xmlns:xlink="http://www.w3.org/1999/xhtml"'),
    around(DOT, ' xmlns:a="http://www.w3.org/1999/xlink"'),
    around(DOT, ' xmlns:="a"'),
    around('<g xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"/>'),
    around(`<g xmlns="${NS}"/>`),
    around('<g sketch:type="a"/>'),
    around('<g inkscape:a:b="c"/>', ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"'),
    `<svg viewBox="0 0 1 1"/>`,
    `<svg xmlns="http://www.w3.org/1999/xhtml" viewBox="0 0 1 1"/>`,
    `<svg xmlns="" viewBox="0 0 1 1"/>`,
    // A browser compares these as they are written.
    `<svg xmlns=" ${NS}" viewBox="0 0 1 1"/>`,
    `<svg xmlns="${NS}\n" viewBox="0 0 1 1"/>`,
    around(DOT, ' xmlns:xlink="http://www.w3.org/1999/xlink "'),
    around('<linearGradient id=" a "/><path d="M1 1" fill="url(#a)"/>'),
    around('<linearGradient id="a"/><linearGradient href=" #a"/>'),
    around('<linearGradient gradientUnits="userSpaceOnUse "/>'),
    around('<linearGradient spreadMethod=" pad"/>'),
    around('<clipPath clipPathUnits=" userSpaceOnUse"/>'),
    `<svg:svg xmlns:svg="${NS}" viewBox="0 0 1 1"/>`,
    `<g xmlns="${NS}" viewBox="0 0 1 1"/>`,
  ],
  'entities, DOCTYPE, CDATA and instructions': [
    `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">${around(DOT)}`,
    `<!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]>${around('<title>&b;</title>')}`,
    `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>${around('<title>&x;</title>')}`,
    `<!doctype html>${around(DOT)}`,
    around('<title>&b;</title>'),
    around('<title>&nbsp;</title>'),
    around('<title>a & b</title>'),
    around('<title>&#0;</title>'),
    around('<title>&#xD800;</title>'),
    around('<title>&#x110000;</title>'),
    around('<title>&#;</title>'),
    around('<title>]]></title>'),
    around('<title><![CDATA[<script>]]></title>'),
    around('<![CDATA[<script>alert(1)</script>]]>'),
    `<?xml-stylesheet href="https://example.com/a.css"?>${around(DOT)}`,
    `<?xml version="1.0"?><?xml-stylesheet href="a.xsl" type="text/xsl"?>${around(DOT)}`,
    around('<?php echo 1 ?>'),
    `<?xml version="1.1"?>${around(DOT)}`,
    `<?xml version="1.0" encoding="UTF-7"?>${around(DOT)}`,
    `<?xml version="1.0" encoding="iso-8859-1"?>${around(DOT)}`,
    ` <?xml version="1.0"?>${around(DOT)}`,
    `<?xml version="1.0"?><?xml version="1.0"?>${around(DOT)}`,
  ],
  'bytes that are read one way here and another there': [
    `\ufeff${around(DOT)}`,
    new Uint8Array([0xff, 0xfe, ...[...around(DOT)].flatMap((c) => [c.charCodeAt(0), 0])]),
    new Uint8Array([0xfe, 0xff, ...[...around(DOT)].flatMap((c) => [0, c.charCodeAt(0)])]),
    new Uint8Array([...around(DOT)].flatMap((c) => [c.charCodeAt(0), 0])),
    new Uint8Array([...bytes(around(DOT)), 0]),
    new Uint8Array([...bytes(around('<title>')).slice(0, -6), 0xc0, 0xbc, ...bytes('</title></svg>')]),
    around('<title>\u000b</title>'),
    around('<title>\uffff</title>'),
    around('\u00a0'),
    around('<path\u00a0d="M1 1"/>'),
    around('<path\u000bd="M1 1"/>'),
    '',
    ' ',
    'GIF89a',
    '%PDF-1.7',
  ],
  'malformed XML': [
    `<svg xmlns="${NS}" viewBox="0 0 1 1">`,
    `<svg xmlns="${NS}" viewBox="0 0 1 1"></g>`,
    `<svg xmlns="${NS}" viewBox="0 0 1 1"><g></svg></g>`,
    `${around(DOT)}</svg>`,
    `${around(DOT)}a`,
    `a${around(DOT)}`,
    `${around(DOT)}${around(DOT)}`,
    around('<g'),
    around('<g/'),
    around('<g / >'),
    around('<g a>'),
    around('<g fill=red/>'),
    around('<g fill="red"stroke="red"/>'),
    around('<g fill="red" fill="blue"/>'),
    around('<g fill="<"/>'),
    around("<g fill='red\"/>"),
    around('a'),
    around('&#32;'),
    around('<!-- a -- b -->'),
    around('<!-->'),
    around('<!--->'),
    around('<!-- a --'),
    around('<!- a ->'),
    around('</ g>'),
    around('<>'),
    around('<1/>'),
  ],
  'references that lead nowhere, twice, astray or in a circle': [
    around('<path d="M1 1" fill="url(#a)"/>'),
    around('<path d="M1 1" fill="url(#a)"/><linearGradient id="a"/><linearGradient id="a"/>'),
    around('<path id="a" d="M1 1" fill="url(#a)"/>'),
    around('<g clip-path="url(#a)"/><linearGradient id="a"/>'),
    around('<path d="M1 1" fill="url(#a)"/><clipPath id="a"/>'),
    around('<linearGradient id="a" href="#a"/>'),
    around('<linearGradient href="#b" id="a"/><linearGradient id="b" href="#a"/>'),
    gradientOfStops(2, 1, MAX_GRADIENT_STEPS + 1),
    around('<linearGradient id="a"/><linearGradient href="#a" xlink:href="#a"/>', ' xmlns:xlink="http://www.w3.org/1999/xlink"'),
    around('<clipPath id="a"><rect clip-path="url(#b)"/></clipPath><clipPath id="b"/>'),
    around('<clipPath id="a" clip-path="url(#b)"/><clipPath id="b"/>'),
  ],
};

describe('files it refuses', () => {
  it.each(Object.entries(HOSTILE))('%s', (_, files) => {
    const taken = files.filter((file) => reasonOf(file) === 'taken').map((file) => (typeof file === 'string' ? file : text(file)));
    expect(taken).toEqual([]);
  });

  it('says which bound a file is over, and takes one at the bound', () => {
    const many = (n: number) => around('<g/>'.repeat(n - 1));
    const deep = (n: number) => around('<g>'.repeat(n - 1) + '</g>'.repeat(n - 1));
    const attributes = (n: number) => around(`<g ${Array.from({ length: n }, (_, i) => `data-${i}="a"`).join(' ')}/>`);
    const value = (n: number) => around(`<g class="${'a'.repeat(n)}"/>`);
    const line = (n: number) => around(`<path d="M1 1h${'1'.repeat(200)}${' '.repeat(n - 206)}1"/>`);
    const pad = (n: number) => `${around(DOT)}${' '.repeat(n - around(DOT).length)}`;
    for (const [make, bound, reason] of [
      [many, MAX_ELEMENTS, 'limits'],
      [deep, MAX_DEPTH, 'limits'],
      [attributes, MAX_ATTRIBUTES, 'limits'],
      [value, MAX_VALUE_LENGTH, 'limits'],
      [(n: number) => around(`<title>${'a'.repeat(n)}</title>`), MAX_VALUE_LENGTH, 'limits'],
      [line, MAX_PATH_LENGTH, 'limits'],
      [pad, MAX_SVG_BYTES, 'size'],
      [(n: number) => gradientOfStops(n, 1), MAX_STOPS, 'limits'],
      [(n: number) => gradientOfStops(2, 1, n), MAX_GRADIENT_STEPS, 'limits'],
      [(n: number) => clipOfShapes(1, n), MAX_LAYERS, 'limits'],
      [(n: number) => faded(n, 1), MAX_LAYERS, 'limits'],
      [(n: number) => shapes(n, ' opacity=".5"'), MAX_LAYERS, 'limits'],
      [(n: number) => gradientOfStops(2, n), MAX_GRADIENT_PAINTS, 'limits'],
    ] as const) {
      expect(reasonOf(make(bound))).toBe('taken');
      expect(reasonOf(make(bound + 1))).toBe(reason);
    }
  });

  it('tells apart what an editor can do something about', () => {
    expect(reasonOf(around('<style>.a{fill:red}</style>'))).toBe('style');
    expect(reasonOf(around('<g style="fill:red"/>'))).toBe('style');
    expect(reasonOf(around('<text>a</text>'))).toBe('text');
    expect(reasonOf(around('<g font-family="Geist"><text>a</text></g>'))).toBe('text');
    expect(reasonOf(around('<image href="a.png"/>'))).toBe('picture');
    expect(reasonOf(around('<defs><pattern id="a"><image href="a.png"/></pattern></defs>'))).toBe('picture');
    expect(reasonOf(around('<defs><pattern id="a"><path d="M1 1"/></pattern></defs>'))).toBe('content');
    expect(reasonOf(around('<metadata/>'))).toBe('program');
    expect(reasonOf(around('<sodipodi:namedview/>'))).toBe('program');
    expect(reasonOf(around('<path d="Layer_1"/>'))).toBe('malformed');
    expect(reasonOf(around('<path d="M1 1" stroke-dasharray="2"/>'))).toBe('content');
    expect(reasonOf(around('<use href="#a"/>'))).toBe('content');
    expect(reasonOf('<!DOCTYPE svg>')).toBe('malformed');
    expect(reasonOf('ekki mynd')).toBe('malformed');
  });

  it('bounds what multiplies the work of drawing, and not a clip around a whole picture', () => {
    // A clip's shapes and the characters of its paths, times the shapes it is drawn over, summed over the file.
    for (const costly of [
      clipOfShapes(500, 500), clipOfShapes(2_400, 2_400), clipOfShapes(2, MAX_LAYERS + 1), clipOfShapes(MAX_CLIP_WORK / 25 + 1, 25),
      clipOfPath(scribble(20_000), 20), clipOfPath(scribble(CLIP_CHARACTERS * 200), 50),
      manyClips(20, 20, 20), manyClips(MAX_LAYERS, 80, 1), clipOfGroup(100, 2_400), clipsInGroups(30, 20, 2_000), clipsInGroups(30, 5, 50),
      faded(MAX_LAYERS * 2, 1), faded(300, 30), gradientOfStops(2_400, 2_400),
      // A group's gradient is each of its shapes'.
      around(`<linearGradient id="a"/><g stroke="url(#a)">${DOT.repeat(MAX_GRADIENT_PAINTS + 1)}</g>`),
      // A path that crosses itself, by itself, in parts, as a polygon and in a clip; and one that only looks long side by side.
      onePath(scribble(10_000)), around(`<path d="${scribble(3_000)}"/>`.repeat(4)), around(`<polygon points="${scribble(10_000).replace(/[ML]/g, ' ').trim()}"/>`), clipOfPath(scribble(2_400), 10), bigCurves(1_000),
      around(`<path d="M0 0${'h1000M0 0'.repeat(9_000)}"/>`),
    ])
      expect(reasonOf(costly)).toBe('limits');
    for (const costly of [dashes(1), around('<g stroke-dasharray=".001" stroke="red"><path d="M0 0h9"/></g>')]) expect(reasonOf(costly)).toBe('content');
    for (const ordinary of [clipOfGroup(1, MAX_ELEMENTS - 4), clipOfShapes(MAX_CLIP_WORK / 25, 25), clipOfPath(outlines(6_000), 10), shapes(MAX_ELEMENTS - 1, ' fill-opacity=".5"'), onePath(outlines(MAX_PATH_LENGTH - 2_000)), onePath(scribble(3_000))]) expect(reasonOf(ordinary)).toBe('taken');
    // What is only defined is not drawn, and a clip nobody uses costs nothing.
    expect(reasonOf(around(`<defs>${'<g clip-path="url(#a)"/>'.repeat(MAX_LAYERS + 1)}<clipPath id="a"><rect/></clipPath></defs>`))).toBe('taken');
  });

  it('reads a path’s data to its end, as it may be written', () => {
    for (const d of ['M1 1', 'm1,1', 'M1 1 2 2', 'M1-1.5.5.5', 'M1 1zm2 2z', 'M1 1Zl1 1', 'M0 0h1 2v1,2', 'M0 0c1 1 2 2 3 3 4 4 5 5 6 6s1 1 2 2', 'M0 0q1 1 2 2t3 3 4 4', 'M0 0a1 1 0 01.5.5', 'M0 0A1 1 30 1,0 5 5 1 1 0 00 6 6', 'M0 0L1e1 1E-1'])
      expect(reasonOf(around(`<path d="${d}"/>`)), d).toBe('taken');
    for (const d of ['', 'z', 'M1-1.5.5', 'L1 1', 'M', 'M1', 'M1 1 2', 'M1 1L', 'M1 1z1 1', 'M1 1c1 1 2 2 3', 'M0 0a1 1 0 2 0 1 1', 'M0 0a1 1 0 0', 'M1 1b2 2', 'M1,,1', 'M1 1,', 'M1e999 1', 'M1 1 L 1 1 x', 'M.  1', 'M1 1h+'])
      expect(reasonOf(around(`<path d="${d}"/>`)), d).toBe('malformed');
    for (const [points, reason] of [['1 1', 'taken'], ['1,1 2,2', 'taken'], ['1 1 2', 'malformed'], ['', 'malformed'], ['1 1L2 2', 'malformed'], ['M1 1', 'malformed'], ['1 1z', 'malformed']] as const) expect(reasonOf(around(`<polygon points="${points}"/>`)), points).toBe(reason);
  });

  it('takes time in proportion to the file, whatever it holds', () => {
    const fill = (unit: string, before = '', after = '') => bytes(around(before + unit.repeat(Math.floor((MAX_SVG_BYTES - 200) / unit.length)) + after));
    const files = [
      fill('<'), fill(' '), fill('&'), fill('<!--a-->'), fill('<!--'), fill('-', '<!--'), fill('<g>'), fill('<g/>'), fill('a', '<'), fill(' ', '<g'), fill(' a="', '<g'), fill('&amp;', '<title>'), fill('"', '<g a='),
      fill('1', '<g stroke-width="', '"/>'), fill('1 ', '<path d="M', '"/>'), fill(' ', '<path d="', '"/>'),
      bytes(around(`<g stroke-width="${'1'.repeat(4000)}a" />`)), bytes(around(`<g transform="${'scale(1)'.repeat(500)}a"/>`)), bytes(`<?xml${' '.repeat(1_000_000)}`), bytes(`<?xml version="1.0"${' '.repeat(1_000_000)}`),
    ];
    for (const file of files) {
      const began = performance.now();
      readSvg(file);
      expect(performance.now() - began).toBeLessThan(1_000);
    }
  });
});

describe('the code itself', () => {
  it('imports nothing: no library reads a file for it', () => {
    const source = readFileSync(resolve(__dirname, '../svg.ts'), 'utf8');
    expect(source).not.toMatch(/^\s*(?:import|export\s.*\sfrom)\b|\bimport\s*\(|\brequire\s*\(|DOMParser|\beval\b/m);
  });
});

// ---------------------------------------------------------------------------------------------
// A second reader, a library's, judges what ours accepts: whatever the file, the tree a browser would
// build holds only what the lists name.

const ELEMENTS = new Set(['svg', 'g', 'defs', 'clipPath', 'linearGradient', 'radialGradient', 'stop', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'title', 'desc']);

function assertHarmless(file: string): void {
  const document = new DOMParser().parseFromString(file, 'image/svg+xml');
  expect(document.doctype).toBeNull();
  const walk = (node: Element) => {
    expect([node.namespaceURI, node.prefix, ELEMENTS.has(node.localName)], file).toEqual([NS, null, true]);
    for (const { name, value } of [...node.attributes]) {
      expect(name, file).not.toMatch(/^on|^style$|^src$|^xml:base$/i);
      if (/href$/i.test(name) && !name.startsWith('data-')) expect(value, file).toMatch(/^\s*#[\w.:-]+\s*$/);
      // What nothing draws from may say anything.
      if (/^(?:id|class|data-.*|aria-.*|role|xmlns.*|(?:inkscape|sodipodi):.*|version|baseProfile|enable-background|focusable|pathLength)$/.test(name)) continue;
      expect(value.replace(/url\(#[\w.:-]+\)/g, ''), file).not.toMatch(/url|[:;<>"'\\]|\/\//i);
    }
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 1) walk(child as Element);
      else expect([3, 8], file).toContain(child.nodeType);
    }
  };
  walk(document.documentElement);
}

/** The same numbers every time, so a failure can be found again. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), state | 1) + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('whatever it accepts', () => {
  const taken = Object.values(EXPORTS);

  it('is harmless to a second reader, as it was given and as it is published', () => {
    for (const file of taken) {
      assertHarmless(file);
      assertHarmless(text(publicSvg(bytes(file))));
    }
  });

  it('is published as the same picture, through 60,000 files made by mutation', () => {
    const next = random(122);
    const pick = <T,>(of: readonly T[]): T => of[Math.floor(next() * of.length)]!;
    const scraps = [
      ...['<', '>', '/', '"', "'", '&', ';', '=', ' ', '\n', '\t', ':', '#', '--', '<!--', '-->', '<g>', '</g>', '<g/>', '/>', '&#x41;', '&lt;', '&#10;', '\u0000', '\ufeff', '\u00a0', 'á', '1e9', '-', '.', ',', '\u212a', '\u017f', '\u0131', '\uff52', '&#x212A;'],
      ...['<script/>', '<style>', '<use href="#a"/>', '<a>', ' onload="a"', ' style="a"', ' href="#a"', ' id="a"', ' fill="url(#a)"', ' clip-path="url(#a)"', ' stroke-dasharray=".001"', ' opacity=".5"', ' pathLength="1"', ' fill="blac\u212a"', ' fill="javascript:a"', ' data-a="<"', ' class="a"', ' xmlns="a"', ` xmlns:xlink="${NS}"`, '<![CDATA[', ']]>', '<?a?>', '<!DOCTYPE a>'],
      ...['<title>a</title>', '<linearGradient id="a"/>', '<clipPath id="a"/>', '<path d="M1 1"/>', '<g clip-path="url(#a)">', '<stop/>', 'red', 'none', 'url(#a)', 'url(//a)'],
    ];
    let accepted = 0;
    for (let round = 0; round < 60_000; round++) {
      let file = pick(taken);
      for (let edits = 1 + Math.floor(next() * 3); edits > 0; edits--) {
        const from = Math.floor(next() * file.length);
        const to = from + Math.floor(next() * next() * 30);
        const kind = next();
        if (kind < 0.35) file = file.slice(0, from) + pick(scraps) + file.slice(from);
        else if (kind < 0.55) file = file.slice(0, from) + file.slice(to);
        else if (kind < 0.7) file = file.slice(0, from) + pick(scraps) + file.slice(to);
        else if (kind < 0.85) file = file.slice(0, to) + file.slice(from);
        else {
          // A piece of another file, tag for tag: what stays well-formed is what reaches the lists.
          const other = pick(taken).match(/<[^>]*>/g)!;
          const own = [...file.matchAll(/>/g)].map((m) => m.index + 1);
          const place = own.length === 0 ? 0 : pick(own);
          file = file.slice(0, place) + pick(other) + file.slice(place);
        }
      }
      const read = readSvg(bytes(file));
      if (!read.ok) continue;
      accepted++;
      const copy = publicSvg(bytes(file));
      const again = readSvg(copy);
      expect(again, file).toEqual(read);
      expect(writeSvg(read.picture), file).toEqual(copy);
      assertHarmless(file);
      assertHarmless(text(copy));
    }
    // Enough of them for the property to have been tried.
    expect(accepted).toBeGreaterThan(2_000);
  }, 120_000);
});
