// @vitest-environment jsdom
// WR-17 while writing: a standalone „XX“ is marked in a text where it stands, and said in one quiet
// line under a field that cannot mark it. What is marked is what the publish will ask about (the same
// reading as `publish/checks.ts`), and marking changes nothing that is saved.
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';

const loader = vi.hoisted(() => ({ loadAssetPreview: vi.fn(async () => ({ ok: false, code: 'error' })) }));
vi.mock('@/editor/media/preview-loader', () => loader);
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn(), saveAssetDetailsAction: vi.fn(), pickerFilesAction: vi.fn(), ensureThumbnailAction: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));

const { RichTextField } = await import('../form/fields/RichTextField');
const { FieldInput } = await import('../form/FieldInput');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { PLACEHOLDER_CLASS, PLACEHOLDER_IMAGE_CLASS, placeholderRanges } = await import('../form/placeholder-marks');
const { fieldNotices } = await import('../form/guide');
const { placeholdersInRichText } = await import('../publish/checks');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const A = '00000000-0000-4000-8000-0000000000a1';
const p = t.publish.placeholder;
const para = (...content: unknown[]) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });
const img = (alt: string, caption?: string) => ({ type: 'image', attrs: { asset: { _ref: A, _kind: 'asset' }, alt, ...(caption === undefined ? {} : { caption }) } });
const doc = (...content: unknown[]) => ({ type: 'doc', content });

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = (element: ReactElement) => act(async () => root.render(<EditorTenantProvider value={TENANT}>{element}</EditorTenantProvider>));
const until = (assertion: () => void) => act(async () => vi.waitFor(assertion));
type TiptapElement = HTMLElement & { editor: import('@tiptap/react').Editor };
const editorOf = () => (container.querySelector('.ProseMirror') as TiptapElement).editor;
const marked = () => [...container.querySelectorAll(`.ProseMirror .${PLACEHOLDER_CLASS}`)].map((el) => el.textContent);

describe('„XX“ in a text', () => {
  it('is marked where it stands, each one, and nothing else is', async () => {
    const value = doc(para('Opnar XX, kl. XX:XX. Ekki XXX, XXI eða https://x.is/XX'), para('ekkert hér'));
    await render(<RichTextField id="field-x" label="Reitur" required={false} value={value} onChange={vi.fn()} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    expect(marked()).toEqual(['XX', 'XX', 'XX']);
  });

  it('is marked as it is typed, and no more once it is gone', async () => {
    const onChange = vi.fn();
    await render(<RichTextField id="field-x" label="Reitur" required={false} value={doc(para('Verð'))} onChange={onChange} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    expect(marked()).toEqual([]);
    await act(async () => editorOf().commands.insertContentAt(5, ' XX'));
    expect(marked()).toEqual(['XX']);
    // The mark is drawn, not saved: the document is the text alone.
    expect(JSON.stringify(onChange.mock.lastCall?.[0])).not.toContain(PLACEHOLDER_CLASS);
    expect(onChange.mock.lastCall?.[0]).toEqual(doc(para('Verð XX')));
    await act(async () => editorOf().commands.insertContentAt(8, 'X'));
    expect(marked()).toEqual([]);
  });

  it('draws nothing into what is saved, and makes no edit of a document it only opened', async () => {
    const onChange = vi.fn();
    await render(<RichTextField id="field-x" label="Reitur" required={false} value={doc(para('Opnar XX'))} onChange={onChange} />);
    await until(() => expect(marked()).toEqual(['XX']));
    await act(async () => editorOf().commands.focus());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('marks an image whose alt text or caption holds one', async () => {
    const value = doc(img('XX'), img('Hús', 'Ljósmynd: XX'), img('Hús'));
    await render(<RichTextField id="field-x" label="Reitur" required={false} images value={value} onChange={vi.fn()} />);
    await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    await until(() => expect(container.querySelectorAll(`.ProseMirror .${PLACEHOLDER_IMAGE_CLASS}`)).toHaveLength(2));
  });

  it('marks what the publish will ask about: the same count as the check, also across marks and line breaks', async () => {
    const bold = (text: string) => ({ type: 'text', text, marks: [{ type: 'bold' }] });
    const cases = [
      doc(para('verð ', bold('X'), 'X kr.')),
      doc(para(bold('foo'), 'XX')),
      doc(para('foo', { type: 'hardBreak' }, 'XX')),
      doc(para('XX', { type: 'hardBreak' }, 'XX og XX')),
      doc({ type: 'bulletList', content: [{ type: 'listItem', content: [para('XX')] }] }, { type: 'blockquote', content: [para('XX.XX.2027')] }),
    ];
    for (const value of cases) {
      await render(<RichTextField key={JSON.stringify(value)} id="field-x" label="Reitur" required={false} value={value} onChange={vi.fn()} />);
      await until(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
      const ranges = placeholderRanges(editorOf().state.doc);
      expect(ranges.inline.length, JSON.stringify(value)).toBe(placeholdersInRichText(value));
      // Each range is the two letters themselves.
      for (const { from, to } of ranges.inline) expect(editorOf().state.doc.textBetween(from, to)).toBe('XX');
    }
  });
});

describe('„XX“ in a field that cannot mark it', () => {
  const TEXT: FieldDescriptor = { key: 'title', kind: 'text', label: 'Titill', required: true };
  const note = () => container.querySelector('.fnote[data-notice="placeholder"]')?.textContent ?? null;
  /** What the field's notices say of „XX“. */
  const placeholderNote = (field: FieldDescriptor, value: unknown) => fieldNotices(field, value).find((n) => n.code === 'placeholder')?.text ?? null;

  it('gets one notice under it, only while one stands there', async () => {
    const show = (value: unknown) => render(<FieldInput field={TEXT} id="field-title" value={value} onChange={vi.fn()} />);
    await show('Opnar XX');
    expect(note()).toBe(p.note);
    // The one notice of every field: what the control is described by, and announced politely.
    expect(container.querySelector('#field-title')!.getAttribute('aria-describedby')).toBe('field-title-notice');
    expect(container.querySelector('[data-notice-live]')!.textContent).toBe(p.note);
    await show('Opnar XXI');
    expect(note()).toBeNull();
    await show(undefined);
    expect(note()).toBeNull();
  });

  it('waits for the typing to pause, so „XXI“ never flashes it, and one that stands stays while more is typed', async () => {
    vi.useFakeTimers();
    try {
      const show = (value: unknown) => render(<FieldInput field={TEXT} id="field-title" value={value} onChange={vi.fn()} />);
      const live = () => container.querySelector('[data-notice-live]')!.textContent;
      await show('Opnar');
      await show('Opnar XX');
      expect([note(), live()]).toEqual([null, '']);
      await show('Opnar XXI');
      await act(async () => vi.advanceTimersByTime(800));
      expect(note()).toBeNull();
      await show('Opnar XX');
      await act(async () => vi.advanceTimersByTime(800));
      expect(note()).toBe(p.note);
      await show('Opnar XX k');
      expect(note()).toBe(p.note);
      await show('Opnar k');
      expect(note()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses and blocks nothing: the field is as it was, and takes what is typed', async () => {
    const onChange = vi.fn();
    await render(<FieldInput field={TEXT} id="field-title" value="XX" onChange={onChange} />);
    const input = container.querySelector<HTMLInputElement>('#field-title')!;
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.disabled).toBe(false);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('says it of an image by its alt text and of a video by its title, never by an address', () => {
    expect(placeholderNote({ key: 'i', kind: 'image', label: 'Mynd', required: false }, { _ref: A, _kind: 'asset', alt: 'XX' })).toBe(p.note);
    expect(placeholderNote({ key: 'v', kind: 'video', label: 'Myndband', required: false }, { url: 'https://vimeo.com/1', title: 'XX', still: null })).toBe(p.note);
    expect(placeholderNote({ key: 'v', kind: 'video', label: 'Myndband', required: false }, { url: 'https://vimeo.com/XX', title: 'Mynd', still: null })).toBeNull();
    expect(placeholderNote({ key: 'l', kind: 'link', label: 'Slóð', required: false }, { href: 'https://x.is/XX' })).toBeNull();
  });

  it('names the items of a list that shows them without a field each, by the list\'s own names', () => {
    const lines: FieldDescriptor = { key: 'lines', kind: 'list', label: 'Línur', required: false, view: 'lines', of: { key: 'lines', kind: 'text', label: 'Lína', required: true } };
    const value = [{ _key: 'a', value: 'XX' }, { _key: 'b', value: 'Fyrsta' }, { _key: 'c', value: 'kl. XX' }];
    expect(placeholderNote(lines, value)).toBe(p.noteIn.replace('{places}', 'Lína 1, Lína 3'));
    expect(placeholderNote(lines, [{ _key: 'b', value: 'Fyrsta' }])).toBeNull();
  });

  it('says so in the frame of a list of lines and of a gallery, once', async () => {
    const lines: FieldDescriptor = { key: 'lines', kind: 'list', label: 'Línur', required: false, view: 'lines', of: { key: 'lines', kind: 'text', label: 'Lína', required: true } };
    await render(<FieldInput field={lines} id="field-lines" value={[{ _key: 'a', value: 'Fyrsta' }, { _key: 'b', value: 'kl. XX' }]} onChange={vi.fn()} />);
    expect([...container.querySelectorAll('#field-lines .fnote')].map((n) => n.textContent)).toEqual([p.noteIn.replace('{places}', 'Lína 2')]);
    const gallery: FieldDescriptor = { key: 'pics', kind: 'list', label: 'Myndir', required: false, view: 'gallery', of: { key: 'pics', kind: 'image', label: 'Mynd', required: true } };
    await render(<FieldInput key="gallery" field={gallery} id="field-pics" value={[{ _key: 'a', value: { _ref: A, _kind: 'asset', alt: 'XX' } }]} onChange={vi.fn()} />);
    expect([...container.querySelectorAll('#field-pics .fnote')].map((n) => n.textContent)).toEqual([p.noteIn.replace('{places}', 'Mynd 1')]);
  });

  it('leaves a rich text to its marks, and a group or a list of boxes to their own fields', () => {
    expect(placeholderNote({ key: 'b', kind: 'richText', label: 'Texti', required: false }, doc(para('XX')))).toBeNull();
    const group: FieldDescriptor = { key: 'g', kind: 'group', label: 'Hópur', required: false, fields: [TEXT] };
    expect(placeholderNote(group, { title: 'XX' })).toBeNull();
    expect(placeholderNote({ key: 'l', kind: 'list', label: 'Listi', required: false, of: group }, [{ _key: 'a', value: { title: 'XX' } }])).toBeNull();
  });
});
