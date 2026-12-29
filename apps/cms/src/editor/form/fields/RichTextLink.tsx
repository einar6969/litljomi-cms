'use client';

import { useEditorState, type Editor } from '@tiptap/react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { LibraryPicker } from '@/editor/media/LibraryPicker';
import type { PickedFile } from '@/editor/media/picker-selection';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { EntryPicker } from '../lists/EntryPicker';
import { useReferenceOptionsIn } from '../lists/use-reference-options';
import { linkTarget, typedHref } from '../rich-text-links';
import { useOptionalEditorTenant } from '../tenant-context';

const r = t.editor.richText;

/** What a link leads to: one of the three, as `setLink` takes it. */
type LinkAttributes = { href: string } | { entry: { _ref: string; _kind: 'entry' } } | { asset: { _ref: string; _kind: 'asset' } };

/** Linked files' names, by id, as the editor's session can read them (RLS): one read per file per page. */
const fileNames = new Map<string, Promise<string | null>>();
function fileName(id: string): Promise<string | null> {
  let name = fileNames.get(id);
  if (!name) {
    name = Promise.resolve(createBrowserEditorClient().from('asset_list').select('filename').eq('id', id).maybeSingle())
      .then(({ data }) => (data as { filename?: string } | null)?.filename ?? null)
      .catch(() => null);
    fileNames.set(id, name);
  }
  return name;
}

type Props = {
  editor: Editor;
  /** The field's id: the control's own ids start with it. */
  id: string;
  /** The field's label, which the pickers are named by. */
  label: string;
  /** The field's text may link to PDFs of the library (LB-32). */
  documents: boolean;
  /** The content types a link may lead to an entry of: those with a page of their own. None, and no entry is offered. */
  links: readonly string[];
  /** Closes the control; the text takes the focus back. */
  onClose: () => void;
};

/**
 * „Tengill“, a rich text's link control (WR-01, WR-02): one panel with three targets, of which a link
 * has one (`setLink`'s rule): an address typed here, an entry chosen in the entries' picker, or, in a
 * field with `documents`, a PDF of the library. It is mounted as it opens, by its button or by ⌘K, and
 * reads the link at the caret then: the address input holds that link's address and takes the focus,
 * Enter sets the link, and Escape closes the control. With nothing selected and the caret outside a
 * link, the link brings its own words (the address, the entry's title, the file's name). A link to an
 * entry or a file says which, by its title or its file name, and an entry that is gone says so. An
 * entry is offered only of the types in `links`, and the entries are read as the control opens (the
 * reference fields' route), never with the form.
 */
export function RichTextLink({ editor, id, label, documents, links, onClose }: Props) {
  const active = useEditorState({ editor, selector: ({ editor: e }) => linkTarget(e) });
  const tenant = useOptionalEditorTenant();
  const offersEntries = tenant !== null && links.length > 0;
  const entries = useReferenceOptionsIn(tenant?.slug ?? null, links);
  const [href, setHref] = useState(active.href);
  const [invalid, setInvalid] = useState(false);
  const [picking, setPicking] = useState<'entry' | 'file' | null>(null);
  // A picker set the link: the control closes once the picker has.
  const linked = useRef(false);
  const linking = useRef<Promise<void>>(Promise.resolve());
  const input = useRef<HTMLInputElement>(null);
  const entryButton = useRef<HTMLButtonElement>(null);

  // As it opens, the address takes the focus, selected, so that typing or pasting replaces it.
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  // The caret came to another link while the control is open: its address is the one shown.
  useEffect(() => {
    setHref(active.href);
    setInvalid(false);
  }, [active.href]);

  // The selected file link's file name (LB-32), read once per file.
  const [linkedFile, setLinkedFile] = useState<{ id: string; name: string | null } | null>(null);
  useEffect(() => {
    if (!documents || active.file === null) return;
    const ref = active.file;
    let live = true;
    void fileName(ref).then((name) => live && setLinkedFile({ id: ref, name }));
    return () => {
      live = false;
    };
  }, [documents, active.file]);

  // Every way of setting a link goes through `setLink`, on the whole link when the caret is in one.
  // None of them gives the text the focus: closing the control does (`onClose`), once, with the
  // selection the link left, also after a picker, under which the text can take no focus.
  const onLink = () => editor.chain().extendMarkRange('link');
  /**
   * Sets the link to `target`. With words selected, or the caret in a link, they are the link. With
   * the caret in plain words and nothing selected there is nothing to link: `setLink` would only store
   * the mark, and the next letter typed would become a link nobody asked for. So `words` (the address
   * as written, the entry's title, the file's name) go in at the caret and are linked, as a pasted
   * address is a link of itself; the caret ends after them, outside the link. Where they went in is
   * read from where the insertion ended, not from where the caret was: at a gap cursor (above a
   * leading image, between two) they go into a paragraph made for them, one position further in.
   */
  const link = (target: LinkAttributes, words: string): boolean => {
    const attrs = target as unknown as { href: string };
    const { selection } = editor.state;
    if (!selection.empty || editor.isActive('link')) return onLink().setLink(attrs).run();
    if (words === '') return false;
    return editor
      .chain()
      .insertContentAt(selection.from, { type: 'text', text: words })
      .command(({ tr, commands }) => commands.setTextSelection({ from: tr.selection.to - words.length, to: tr.selection.to }))
      .setLink(attrs)
      .command(({ tr, commands }) => commands.setTextSelection(tr.selection.to))
      .run();
  };
  const applyAddress = () => {
    // setLink refuses an unsafe or empty href (the same rule as the schema).
    const target = typedHref(href);
    const ok = target !== null && link({ href: target }, href.trim());
    setInvalid(!ok);
    if (ok) onClose();
  };
  const linkEntry = (entry: string) => {
    linked.current = link({ entry: { _ref: entry, _kind: 'entry' } }, entries.loaded?.byId.get(entry)?.title ?? t.entries.untitled);
  };
  const linkFile = (file: PickedFile) => {
    if (file.filename) fileNames.set(file.id, Promise.resolve(file.filename));
    // A file chosen the moment it was uploaded has no name here yet: it is read, as a linked file's is.
    const named = file.filename ? Promise.resolve(file.filename) : fileName(file.id);
    const done = named.then((name) => {
      if (!editor.isDestroyed) linked.current = link({ asset: { _ref: file.id, _kind: 'asset' } }, name ?? t.library.pdf);
    });
    linking.current = done;
  };
  const pickerClosed = () => {
    setPicking(null);
    // A file's link may still be waiting for the file's name.
    void linking.current.then(() => {
      if (linked.current) onClose();
      // Nothing chosen: the focus is back on the button that opened the picker, or, when that is nowhere, on the address.
      else if (document.activeElement === null || document.activeElement === document.body) input.current?.focus();
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    // A picker is this control's child to React, though it stands beside it in the page: its Escape is its own.
    if (event.key !== 'Escape' || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  const entry = active.entry === null ? undefined : entries.loaded?.byId.get(active.entry);
  // Said only once the entries are read: an entry that is not among them is in the trash or deleted,
  // or, where the read was cut short, perhaps only past its limit. The reference fields' own sentences.
  const lost = active.entry === null || entry || !entries.loaded ? null : entries.loaded.truncated ? 'unlisted' : 'missing';
  return (
    <span className="rt-link" data-testid={`${id}-link`} onKeyDown={onKeyDown}>
      <label>
        {r.linkUrl}
        <input
          ref={input}
          type="text"
          inputMode="url"
          id={`${id}-link-url`}
          value={href}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-link-help ${id}-link-error` : `${id}-link-help`}
          onChange={(e) => setHref(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            applyAddress();
          }}
        />
      </label>
      <Button size="sm" onClick={applyAddress}>
        {r.setLink}
      </Button>
      {offersEntries ? (
        <Button ref={entryButton} size="sm" aria-haspopup="dialog" disabled={entries.loaded === null} onClick={() => setPicking('entry')}>
          <Icon name="newspaper" />
          {r.linkEntry}
        </Button>
      ) : null}
      {documents ? (
        <Button size="sm" aria-haspopup="dialog" onClick={() => setPicking('file')}>
          <Icon name="file" />
          {r.linkFile}
        </Button>
      ) : null}
      {active.linked ? (
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            onLink().unsetLink().run();
            onClose();
          }}
        >
          {r.removeLink}
        </Button>
      ) : null}
      {active.entry !== null ? (
        <span className="help w-full" data-testid={`${id}-entry-link`}>
          {entry?.title ? r.entryLinked.replace('{heiti}', () => `„${entry.title}“`) : r.entryLinkedOther}
        </span>
      ) : null}
      {entry?.status === 'draft' ? <span className="help w-full">{t.editor.reference.unpublished}</span> : null}
      {lost ? (
        <span className={lost === 'missing' ? 'err w-full' : 'help w-full'} data-testid={`${id}-entry-link-state`}>
          {lost === 'missing' ? t.editor.reference.missing : t.editor.reference.notListed}
        </span>
      ) : null}
      {documents && active.file !== null ? (
        <span className="help w-full" data-testid={`${id}-file-link`}>
          {r.fileLinked.replace('{heiti}', () => (linkedFile?.id === active.file && linkedFile.name ? `„${linkedFile.name}“` : ''))}
        </span>
      ) : null}
      <span id={`${id}-link-help`} className="help w-full">
        {t.editor.linkHelp}
      </span>
      {invalid ? (
        <span id={`${id}-link-error`} role="alert" className="err w-full">
          {t.editor.invalidUrl}
        </span>
      ) : null}
      {offersEntries && entries.failure !== null ? (
        <>
          <span role="alert" className="err w-full" data-testid={`${id}-link-entries-error`}>
            {entries.failure === 'auth' ? t.editor.signedOut : t.editor.reference.loadError}
          </span>
          <Button size="sm" onClick={entries.retry}>
            {t.editor.retry}
          </Button>
        </>
      ) : null}
      {picking === 'entry' && entries.loaded ? (
        <EntryPicker
          title={r.linkEntry}
          sub={label}
          words={t.editor.cards.words}
          options={entries.loaded.options}
          facets={entries.loaded.facets}
          truncated={entries.loaded.truncated}
          taken={active.entry === null ? [] : [active.entry]}
          room={1}
          returnFocus={entryButton}
          onPick={([chosen]) => {
            if (chosen) linkEntry(chosen);
          }}
          onClosed={pickerClosed}
        />
      ) : null}
      {documents && picking === 'file' ? (
        <LibraryPicker
          mode="one"
          kind="document"
          fieldLabel={label}
          onPick={([file]) => {
            if (file) linkFile(file);
          }}
          onClose={pickerClosed}
        />
      ) : null}
    </span>
  );
}
