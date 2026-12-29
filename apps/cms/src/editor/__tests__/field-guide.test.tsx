// @vitest-environment jsdom
// Phase V, increment 3 (F1): the one frame. Help and notices under every field kind, help that
// applies only when it applies, a text typed past its limit, a format notice that waits for the
// typing to pause, text a paste had no room for, and a picture too small for its place.
import { act, useState, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { fieldHelpId, fieldNoticeId } from '@/ui/Field';
import type { FieldDescriptor } from '../form/descriptors';

vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/editor/form/reference-loader', () => ({ loadReferenceOptions: vi.fn(async () => ({ ok: true, options: [], truncated: false })) }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn(), saveAssetDetailsAction: vi.fn(), pickerFilesAction: vi.fn(), ensureThumbnailAction: vi.fn() }));
const loader = vi.hoisted(() => ({ loadAssetPreview: vi.fn() }));
vi.mock('@/editor/media/preview-loader', () => loader);

const { FieldInput } = await import('../form/FieldInput');
const { TitleInput } = await import('../form/TitleInput');
const { EditorTenantProvider } = await import('../form/tenant-context');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ASSET = '00000000-0000-4000-8000-0000000000a1';
const g = t.editor.guide;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  loader.loadAssetPreview.mockResolvedValue({ ok: true, url: 'https://x.test/a.webp', thumbnail: true, defaultAlt: null, focalX: null, focalY: null, width: 800, height: 600 });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const render = async (element: ReactElement) => act(async () => root.render(<EditorTenantProvider value={TENANT}>{element}</EditorTenantProvider>));
const $ = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string) => [...container.querySelectorAll<T>(selector)];
const until = (assertion: () => void) => act(async () => vi.waitFor(assertion));

async function type(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** One field through the registry, holding its own value as the form would. */
function Held({ field, initial, siblings }: { field: FieldDescriptor; initial?: unknown; siblings?: Record<string, unknown> }) {
  const [value, setValue] = useState(initial);
  return <FieldInput field={field} id={`field-${field.key}`} value={value} siblings={siblings} onChange={setValue} />;
}

const base = { label: 'Reitur', required: false };
const HELP = 'Sést efst á síðunni.';
const KINDS: FieldDescriptor[] = [
  { ...base, key: 'text', kind: 'text' },
  { ...base, key: 'long', kind: 'text', multiline: true },
  { ...base, key: 'number', kind: 'number', integer: true },
  { ...base, key: 'switch', kind: 'boolean' },
  { ...base, key: 'yesno', kind: 'boolean', required: true },
  { ...base, key: 'date', kind: 'date' },
  { ...base, key: 'datetime', kind: 'datetime' },
  { ...base, key: 'select', kind: 'select', options: [{ value: 'a', label: 'A' }] },
  { ...base, key: 'link', kind: 'link' },
  { ...base, key: 'image', kind: 'image' },
  { ...base, key: 'slot', kind: 'image', slot: { page: 'Forsíða', empty: 'Sjálfgefin mynd.' } },
  { ...base, key: 'video', kind: 'video', still: 'optional' },
  { ...base, key: 'rich', kind: 'richText' },
  { ...base, key: 'reference', kind: 'reference', to: ['news'] },
  { ...base, key: 'group', kind: 'group', fields: [{ ...base, key: 'a', kind: 'text' }] },
  { ...base, key: 'boxes', kind: 'list', of: { ...base, key: 'boxes', kind: 'group', fields: [{ ...base, key: 'a', kind: 'text' }] } },
  { ...base, key: 'lines', kind: 'list', view: 'lines', of: { ...base, key: 'lines', kind: 'text' } },
  { ...base, key: 'gallery', kind: 'list', view: 'gallery', of: { ...base, key: 'gallery', kind: 'image' } },
  { ...base, key: 'cards', kind: 'list', view: 'cards', of: { ...base, key: 'cards', kind: 'reference', to: ['news'] } },
];

describe('one frame for every field kind', () => {
  it.each(KINDS.map((field) => [field.key, field] as const))('%s: the module’s help stands under the field, in view, as its description', async (_key, field) => {
    await render(<Held field={{ ...field, help: HELP }} />);
    const id = `field-${field.key}`;
    const help = document.getElementById(fieldHelpId(id));
    expect(help, 'the help element').not.toBeNull();
    expect(help!.textContent).toContain(HELP);
    expect(help!.classList.contains('sr-only')).toBe(false);
    expect(help!.querySelector('[data-help]')?.closest('.sr-only')).toBeNull();
    // Something of the field is described by it.
    expect($(`[aria-describedby~="${fieldHelpId(id)}"]`), 'described by the help').not.toBeNull();
    // The region its notices are heard from is in the page before there is one.
    expect($('[data-notice-live]')?.getAttribute('aria-live')).toBe('polite');
    expect($('.fnote')).toBeNull();
  });

  it('a field without help has no help element of the module’s, and its built-in line stands as before', async () => {
    await render(<Held field={{ ...base, key: 'link', kind: 'link' }} />);
    expect($('[data-help]')).toBeNull();
    expect(document.getElementById(fieldHelpId('field-link'))!.textContent).toBe(t.editor.linkHelp);
  });

  it('the module’s help sits with a kind’s own line, after it, never in its place', async () => {
    await render(<Held field={{ ...base, key: 'n', kind: 'number', integer: true, min: 0, help: HELP }} />);
    const lines = [...document.getElementById(fieldHelpId('field-n'))!.querySelectorAll('.help-line')].map((line) => line.textContent);
    expect(lines).toEqual(['Heil tala, minnst 0.', HELP]);
    await render(<Held field={{ ...base, key: 'd', kind: 'datetime', help: HELP }} />);
    expect(document.getElementById(fieldHelpId('field-d'))!.textContent).toBe(t.editor.datetime.help + HELP);
  });
});

describe('help that applies only when it applies (WR-04)', () => {
  const ends: FieldDescriptor = { ...base, key: 'ends', kind: 'date', helpWhen: [{ field: 'kind', equals: 'event', help: 'Þú valdir viðburð: bættu við lokatíma.' }] };

  it('stands while the sibling holds the value, and goes when it does not', async () => {
    await render(<Held field={ends} siblings={{ kind: 'news' }} />);
    expect($('[data-help]')).toBeNull();
    await render(<Held field={ends} siblings={{ kind: 'event' }} />);
    expect($('[data-help]')?.textContent).toBe('Þú valdir viðburð: bættu við lokatíma.');
  });

  it('inside a group the siblings are the group’s own fields, never the entry’s', async () => {
    const group: FieldDescriptor = {
      ...base,
      key: 'when',
      kind: 'group',
      fields: [
        { ...base, key: 'kind', kind: 'select', options: [{ value: 'event', label: 'Viðburður' }, { value: 'news', label: 'Frétt' }] },
        { ...ends },
      ],
    };
    await render(<Held field={group} initial={{ kind: 'news' }} siblings={{ kind: 'event' }} />);
    expect($('[data-help]')).toBeNull();
    const select = $<HTMLSelectElement>('#field-when-kind')!;
    await act(async () => {
      select.value = 'event';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect($('[data-help]')?.textContent).toBe('Þú valdir viðburð: bættu við lokatíma.');
  });
});

describe('a text typed past its limit is kept, counted and marked (WR-03)', () => {
  const title: FieldDescriptor = { ...base, key: 'title', kind: 'text', max: 10 };

  it('the input no longer cuts at the limit: the counter stands in the last fifth, then the notice says by how much', async () => {
    await render(<Held field={title} initial="1234567" />);
    const input = $<HTMLInputElement>('#field-title')!;
    expect(input.maxLength).toBe(2000);
    expect($('[data-count]')).toBeNull();
    await type(input, '12345678');
    expect($('[data-count]')?.textContent).toBe('8 af 10');
    expect($('.fnote')).toBeNull();
    await type(input, '1234567890123');
    expect(input.value).toBe('1234567890123');
    expect($('[data-count]')).toBeNull();
    const notice = document.getElementById(fieldNoticeId('field-title'))!;
    expect(notice.textContent).toBe(g.overMany.replace('{n}', '3').replace('{max}', '10'));
    // A notice, never an error: no alert, no invalid mark; announced politely, by a stable sentence.
    expect($('[role="alert"]')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect($('[data-notice-live]')!.textContent).toBe(g.overSaid);
    expect(input.getAttribute('aria-describedby')).toBe(fieldNoticeId('field-title'));
  });

  it('the title, drawn apart as the page’s heading, has the same frame', async () => {
    function Title() {
      const [value, setValue] = useState<unknown>('1234567890123');
      return <TitleInput field={{ ...title, help: HELP }} value={value} siblings={{}} onChange={setValue} />;
    }
    await render(<Title />);
    const input = $<HTMLTextAreaElement>('#field-title')!;
    expect(input.maxLength).toBe(2000);
    expect(document.getElementById(fieldHelpId('field-title'))!.textContent).toBe(HELP);
    expect($('.fnote')?.textContent).toBe(g.overMany.replace('{n}', '3').replace('{max}', '10'));
    expect(input.getAttribute('aria-describedby')).toBe(`${fieldHelpId('field-title')} ${fieldNoticeId('field-title')}`);
  });

  it('a line of a list over its limit is named under the list, and its figure is marked', async () => {
    const lines: FieldDescriptor = { ...base, key: 'slogans', label: 'Slagorð á forsíðu', kind: 'list', view: 'lines', empty: 'Engin slagorð enn.', of: { ...base, key: 'slogans', label: 'Slagorð', kind: 'text', max: 10 } };
    await render(<Held field={lines} />);
    expect($('p.help')?.textContent).toBe('Engin slagorð enn.');
    await render(<Held key="filled" field={lines} initial={[{ _key: 'a', value: 'stutt' }, { _key: 'b', value: '1234567890123' }]} />);
    expect($$('.line-text').map((line) => (line as HTMLTextAreaElement).maxLength)).toEqual([2000, 2000]);
    expect($$('.line-left').map((left) => [left.textContent, left.hasAttribute('data-over')])).toEqual([['13/10', true]]);
    expect($('.fnote')?.textContent).toBe(`Slagorð 2: ${g.overMany.replace('{n}', '3').replace('{max}', '10')}`);
  });

  it('a soft target is quiet text over a bar, and never a notice', async () => {
    await render(<Held field={{ ...base, key: 'lead', kind: 'text', multiline: true, target: { words: 4 } }} initial="eitt tvö" />);
    expect($('[data-target]')?.textContent).toBe(g.targetWords.replace('{n}', '4').replace('{count}', '2'));
    expect($<HTMLElement>('.help-bar > span')!.style.transform).toBe('scaleX(0.5)');
    expect($('.fnote')).toBeNull();
  });

  it('a paste past the draft’s own bound is cut by the field, and what did not fit is shown to copy', async () => {
    await render(<Held field={title} initial="abc" />);
    const input = $<HTMLInputElement>('#field-title')!;
    input.setSelectionRange(3, 3);
    const pasted = 'x'.repeat(2000);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => pasted } });
    await act(async () => input.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(input.value).toBe('abc' + 'x'.repeat(1997));
    const lost = $('[data-testid="field-title-lost"]')!;
    expect(lost.querySelector('.fnote')!.textContent).toBe(g.cutMany.replace('{n}', '3'));
    expect(lost.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('xxx');
    // A paste that fits is the browser's own: nothing is prevented, and the line goes.
    const small = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(small, 'clipboardData', { value: { getData: () => 'y' } });
    await type(input, 'abc');
    await act(async () => input.dispatchEvent(small));
    expect(small.defaultPrevented).toBe(false);
    expect($('[data-testid="field-title-lost"]')).toBeNull();
  });
});

describe('formats and rules notify (WR-06)', () => {
  it('a value that looks wrong for its format gets its notice once the typing has paused, never while typing', async () => {
    vi.useFakeTimers();
    await render(<Held field={{ ...base, key: 'email', kind: 'text', format: 'email' }} />);
    const input = $<HTMLInputElement>('#field-email')!;
    await type(input, 'jon@');
    expect($('.fnote')).toBeNull();
    await act(async () => vi.advanceTimersByTime(800));
    expect($('.fnote')?.textContent).toBe(g.email);
    expect($('[role="alert"]')).toBeNull();
    await type(input, 'jon@example.is');
    await act(async () => vi.advanceTimersByTime(800));
    expect($('.fnote')).toBeNull();
  });

  it('a stored value that looks wrong says so as the form opens', async () => {
    await render(<Held field={{ ...base, key: 'phone', kind: 'text', format: 'phone' }} initial="555 12" />);
    expect($('.fnote')?.textContent).toBe(g.phone);
  });

  it('an end date before its start is said at the end date', async () => {
    const ends: FieldDescriptor = { ...base, key: 'ends', kind: 'date', rules: [{ kind: 'notBefore', other: 'starts', otherLabel: 'Byrjar' }] };
    await render(<Held field={ends} initial="2027-03-01" siblings={{ starts: '2027-03-02' }} />);
    expect($('.fnote')?.textContent).toBe('Þessi dagsetning er á undan reitnum „Byrjar“.');
    await render(<Held key="ok" field={ends} initial="2027-03-02" siblings={{ starts: '2027-03-02' }} />);
    expect($('.fnote')).toBeNull();
  });
});

describe('a picture too small for its place (MD-13)', () => {
  const value = { _ref: ASSET, _kind: 'asset', alt: 'Mynd' };
  const said = g.smallBoth.replace('{width}', '800').replace('{height}', '600').replace('{minWidth}', '1600').replace('{minHeight}', '900');

  it('an image field says so under the picture once the library has told its size, and blocks nothing', async () => {
    await render(<Held field={{ ...base, key: 'picture', kind: 'image', minWidth: 1600, minHeight: 900 }} initial={value} />);
    await until(() => expect($('.fnote')?.textContent).toBe(said));
    expect($('[role="alert"]')).toBeNull();
  });

  it('says nothing for a picture large enough, one whose size is not known, or a place that names no size', async () => {
    loader.loadAssetPreview.mockResolvedValue({ ok: true, url: 'https://x.test/a.webp', thumbnail: true, defaultAlt: null, focalX: null, focalY: null, width: 2400, height: 1600 });
    await render(<Held field={{ ...base, key: 'picture', kind: 'image', minWidth: 1600, minHeight: 900 }} initial={value} />);
    await until(() => expect($('img')).not.toBeNull());
    expect($('.fnote')).toBeNull();
    loader.loadAssetPreview.mockResolvedValue({ ok: true, url: 'https://x.test/a.webp', thumbnail: true, defaultAlt: null, focalX: null, focalY: null });
    await render(<Held key="unknown" field={{ ...base, key: 'picture', kind: 'image', minWidth: 1600 }} initial={value} />);
    await until(() => expect($('img')).not.toBeNull());
    expect($('.fnote')).toBeNull();
  });

  it('a card with a fixed place says so at the slot', async () => {
    await render(<Held field={{ ...base, key: 'hero', kind: 'image', minWidth: 1600, minHeight: 900, slot: { page: 'Forsíða', empty: 'Sjálfgefin mynd.' } }} initial={value} />);
    await until(() => expect($('.slot .fnote')?.textContent).toBe(said));
  });

  it('a gallery counts the pictures that are too small beside its heading, and marks each', async () => {
    const gallery: FieldDescriptor = { ...base, key: 'slides', kind: 'list', view: 'gallery', of: { ...base, key: 'slides', label: 'Mynd', kind: 'image', minWidth: 1600 } };
    await render(<Held field={gallery} initial={[{ _key: 'a', value }]} />);
    await until(() => expect($('[data-too-small].alt-missing')?.textContent).toBe(g.gallerySmallOne.replace('{n}', '1')));
    // The picture keeps its name; that it is too small is its description.
    expect($('.pic')!.getAttribute('aria-label')).toBe('Mynd 1: Mynd');
    expect(document.getElementById($('.pic')!.getAttribute('aria-describedby')!)!.textContent).toBe(g.smallShort);
    expect($('.pic-alt[data-too-small]')).not.toBeNull();
  });

  it('a gallery whose place names no size asks for no sizes', async () => {
    const gallery: FieldDescriptor = { ...base, key: 'slides', kind: 'list', view: 'gallery', of: { ...base, key: 'slides', label: 'Mynd', kind: 'image' } };
    await render(<Held field={gallery} initial={[{ _key: 'a', value }]} />);
    await until(() => expect($('img')).not.toBeNull());
    // One ask: the picture's own thumbnail.
    expect(loader.loadAssetPreview).toHaveBeenCalledTimes(1);
    expect($('[data-too-small]')).toBeNull();
  });
});
