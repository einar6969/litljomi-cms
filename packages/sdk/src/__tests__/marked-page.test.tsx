// @vitest-environment jsdom
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CmsPreview } from '../CmsPreview.tsx';
import { fieldAddress, gapElement, markedTexts, textAt } from '../marked-page.ts';
import { fieldId, markedText } from '../marks.ts';

const page = (html: string): HTMLElement => {
  document.body.innerHTML = html;
  return document.body;
};
const T = markedText('Hús og garður', 'title');
const B = (words: string) => markedText(words, 'body');
const found = (html: string) => markedTexts(page(html)).map((t) => [t.field, t.element.id || t.element.tagName]);

describe('markedTexts', () => {
  it('takes the largest element that holds only that field', () => {
    expect(found(`<main><h1 id="h"><span>${T}</span></h1><div id="prose"><p>${B('Eitt')} <strong>${B('tvö')}</strong></p><p>${B('Þrjú')}</p></div></main>`)).toEqual([
      [fieldId('title'), 'h'],
      [fieldId('body'), 'prose'],
    ]);
  });

  it('stops where the site has text of its own, and finds a text that stands twice on the page twice', () => {
    expect(found(`<nav id="n">Heim / <a id="a">${T}</a></nav><main><p>Annað</p><h1 id="h">${T}</h1></main>`)).toEqual([
      [fieldId('title'), 'a'],
      [fieldId('title'), 'h'],
    ]);
  });

  it('a text split into letters is found by its last piece', () => {
    expect(found(`<h1 id="h">Hús og <em id="e">${markedText('garður', 'title')}</em></h1><p>x</p>`)).toEqual([[fieldId('title'), 'e']]);
  });

  it('two fields in one element are two, as React writes them, and one text made of both is the last one\'s', () => {
    const [a, b] = [markedText('Gata 1', 'a'), markedText('Bær', 'b')];
    expect(found(`<p id="p">${a}<!-- -->, <!-- -->${b}</p><p>x</p>`)).toEqual([[fieldId('a'), 'p'], [fieldId('b'), 'p']]);
    expect(found(`<p id="p">${a}, ${b}</p><p>x</p>`)).toEqual([[fieldId('b'), 'p']]);
  });

  it('reads no script, style, form field or title', () => {
    expect(found(`<script type="application/ld+json">${T}</script><style>/*${T}*/</style><textarea>${T}</textarea><p>x</p>`)).toEqual([]);
  });

  it('an element is led to from anything inside it, and nothing outside it', () => {
    const texts = markedTexts(page(`<main><h1><span id="s">${T}</span></h1><p id="own">Annað</p></main>`));
    expect(textAt(texts, document.getElementById('s'), 0, 0)?.field).toBe(fieldId('title'));
    expect(textAt(texts, document.getElementById('own'), 0, 0)).toBeNull();
  });
});

describe('gapElement', () => {
  const gap = (text: string, nth = 0) => ({ field: fieldId('x'), text, nth });
  it('by its mark, by a picture\'s alt text, by the words, or not at all', () => {
    const root = page(`<h1 id="t">${markedText('[Vantar: Titill]', 'x')}</h1><img id="i1" alt="[Vantar: Mynd]"><img id="i2" alt="[Vantar: Mynd]"><p id="w">Um [Vantar: Texti] hér</p>`);
    const texts = markedTexts(root);
    expect(gapElement(root, texts, gap('[Vantar: Titill]'))?.id).toBe('t');
    const other = (text: string, nth = 0) => gapElement(root, texts, { field: 1, text, nth })?.id;
    expect([other('[Vantar: Mynd]'), other('[Vantar: Mynd]', 1), other('[Vantar: Mynd]', 5)]).toEqual(['i1', 'i2', 'i1']);
    expect(other('[Vantar: Texti]')).toBe('w');
    expect(other('[Vantar: Annað]')).toBeUndefined();
  });
  it('passes over a picture that is not drawn', () => {
    const root = page('<img id="phone" alt="[Vantar: Mynd]"><img id="wide" alt="[Vantar: Mynd]">');
    expect(gapElement(root, [], gap('[Vantar: Mynd]'), (el) => el.id !== 'phone')?.id).toBe('wide');
  });
});

describe('fieldAddress', () => {
  it('is the entry\'s page with the field, encoded', () => {
    expect(fieldAddress('https://cms.example/t/demo/event/x', 'cv/@k1/heading')).toBe('https://cms.example/t/demo/event/x#reitur=cv%2F%40k1%2Fheading');
    expect(fieldAddress('http://localhost:3100/t/demo/event/x')).toBe('http://localhost:3100/t/demo/event/x');
  });
  it.each([undefined, '', 'javascript:alert(1)', 'data:text/html,x', '//evil.example/x', '/t/demo', 'https://u:p@cms.example/'])('refuses %j', (url) => {
    expect(fieldAddress(url, 'title')).toBeNull();
  });
});

describe('CmsPreview', () => {
  it('renders nothing on the server, in a preview or outside one', () => {
    expect(renderToString(<CmsPreview preview={undefined} />)).toBe('');
    expect(renderToString(<CmsPreview preview={{ entryId: 'x', draftVersion: 1, expiresAt: 1, entryUrl: 'https://cms.example/', gaps: [], fields: [] }} />)).toBe('');
  });
});
