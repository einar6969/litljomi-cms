'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import type { FieldDescriptor } from './descriptors';
import { captionOf, imageChanges, imagesDiffer, imagesLine, isPictures, lostLines, markChanges, valueText, type ImageChanges } from './version-differences';
import { refsOf, type Compared, type ImageUse } from './version-refs';
import { diffWords, excerpt, type Segment } from './word-diff';

const h = t.editor.history;
const r = t.editor.resolve;

type Files = Compared['files'];

/**
 * TM-13: what „Sækja bara þennan reit“ is for one field. `ready`: it can be pressed. `off`: not now
 * (edits are being saved, the comparison is read again, a restore runs). `done`: it was pressed, and the
 * field is in the form. `gone`: the field refers to something deleted, and is not offered.
 */
export type FieldFetch = { state: 'ready'; run: () => void } | { state: 'off' | 'done' | 'gone' };

/**
 * The button that puts one field of the version into the form, under that field. Off or done, it
 * keeps its place and the focus and does nothing. In place of it, for a field that refers to something
 * deleted, the sentence that says why there is none.
 */
export function FetchField({ label, fetch }: { label: string; fetch: FieldFetch | null }) {
  if (fetch === null) return null;
  if (fetch.state === 'gone') return <p className="vc-note" data-testid="field-fetch-gone">{h.fetchGone}</p>;
  const done = fetch.state === 'done';
  const words = done ? h.fetched : h.fetchField;
  return (
    <Button variant="quiet" size="sm" className="vc-fetch" data-testid="field-fetch" aria-label={`${words}: ${label}`} aria-disabled={fetch.state !== 'ready' || undefined} onClick={fetch.state === 'ready' ? fetch.run : undefined}>
      <Icon name={done ? 'check' : 'restore'} />
      {words}
    </Button>
  );
}

/**
 * One field that differs: the version's value over the other side's, with what differs marked in both.
 * `other`: what the other side is called. `onSite`: it is the version proven to be on the site, so the
 * count of a list's pictures, and what is marked in it, may speak of „á vefnum“.
 */
export function ComparedField({ field, a, b, other, onSite, compared, fetch = null }: { field: FieldDescriptor; a: unknown; b: unknown; other: string; onSite: boolean; compared: Pick<Compared, 'files' | 'entries'>; fetch?: FieldFetch | null }) {
  const refs = refsOf(a);
  const theirs = refsOf(b).images;
  const changes = imageChanges(refs.images, theirs);
  const pictures = imagesDiffer(changes);
  const [textA, textB] = [valueText(field, a, compared.entries), valueText(field, b, compared.entries)];
  const marks = markChanges(a, b);
  const documentIs = (state: 'gone' | 'trashed') => refs.documents.some((id) => compared.files[id]?.state === state);
  return (
    <section className="vc-field" data-testid="version-field" data-key={field.key}>
      <h3>{field.label}</h3>
      {pictures || isPictures(field) ? (
        <PictureChanges field={field} a={refs.images} b={theirs} changes={changes} other={other} onSite={onSite} files={compared.files} />
      ) : null}
      {isPictures(field) || (pictures && textA === textB) ? null : <TextChanges label={field.label} a={textA} b={textB} other={other} />}
      {marks.links ? <p className="vc-note">{h.linksDiffer}</p> : null}
      {marks.format ? <p className="vc-note">{h.formatDiffers}</p> : null}
      {documentIs('trashed') ? <p className="vc-note">{h.fileTrashed}</p> : null}
      {documentIs('gone') ? <p className="vc-note">{h.fileGone}</p> : null}
      <FetchField label={field.label} fetch={fetch} />
    </section>
  );
}

function PictureChanges({ field, a, b, changes, other, onSite, files }: { field: FieldDescriptor; a: ImageUse[]; b: ImageUse[]; changes: ImageChanges; other: string; onSite: boolean; files: Files }) {
  const sameSet = !changes.added.includes(true) && changes.removed === 0;
  const sideBySide = (row: (images: ImageUse[], marked?: boolean[]) => ReactNode) => (
    <>
      <p className="vc-label">{h.inThis}</p>
      {a.length === 0 ? <Empty /> : row(a, changes.added)}
      <p className="vc-label">{other}</p>
      {b.length === 0 ? <Empty /> : row(b)}
    </>
  );
  return (
    <>
      {field.kind === 'image' ? (
        // The same picture is shown once; what differs is then its alt text.
        sameSet ? <Pictures images={a} files={files} large /> : sideBySide((images) => <Pictures images={images} files={files} large />)
      ) : isPictures(field) && onSite ? (
        <>
          {sameSet ? null : (
            <p className="vc-label">
              {imagesLine(a.length, b.length)}
              {changes.added.includes(true) ? ` ${h.imagesMarked}` : ''}
            </p>
          )}
          {changes.reordered && sameSet ? <p className="vc-label">{h.imagesReordered}</p> : null}
          <Pictures images={a} files={files} marked={changes.added} markedAs={h.notOnSite} />
        </>
      ) : sameSet && !changes.reordered ? null : (
        <>
          {sameSet ? <p className="vc-label">{h.imagesReordered}</p> : null}
          {sideBySide((images, marked) => (
            <Pictures images={images} files={files} marked={marked} />
          ))}
        </>
      )}
      {changes.altered.map((use) => (
        <div key={use.index} className="vc-alt">
          <p className="vc-label">
            {t.editor.alt.label}
            {field.kind === 'image' ? '' : `, ${r.image} ${use.index + 1}`}
          </p>
          <TextChanges label={t.editor.alt.label} a={use.a.alt} b={use.b.alt} other={other} />
        </div>
      ))}
      {/* A caption (an image in a text), named as the alt text is. */}
      {changes.captioned.map((use) => (
        <div key={use.index} className="vc-alt">
          <p className="vc-label">
            {t.editor.caption.label}
            {field.kind === 'image' ? '' : `, ${r.image} ${use.index + 1}`}
          </p>
          <TextChanges label={t.editor.caption.label} a={captionOf(use.a)} b={captionOf(use.b)} other={other} />
        </div>
      ))}
    </>
  );
}

const Empty = () => <p className="vc-text vc-empty">{r.empty}</p>;

/**
 * A version's pictures in their order. Three things are told apart (decision 111.3): a file that is gone,
 * one in the trash, and one that is there but whose picture couldn't be shown just now.
 */
function Pictures({ images, files, marked, markedAs, large = false }: { images: ImageUse[]; files: Files; marked?: boolean[]; markedAs?: string; large?: boolean }) {
  // Signed addresses that didn't load.
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  let unshown = false;
  const items = images.map((use, i) => {
    const file = files[use.id] ?? { state: 'gone' as const };
    const name = `${r.image} ${i + 1}`;
    const url = file.state !== 'gone' && file.url !== null && !broken.has(file.url) ? file.url : null;
    if (file.state === 'gone')
      return (
        <li key={i} data-state="gone">
          <span className="vc-pic" role="img" aria-label={large ? h.imageGone : h.imageGoneLabel.replace('{n}', String(i + 1))}>
            <Icon name="image" />
          </span>
          {large ? <span className="vc-note" aria-hidden="true">{h.imageGone}</span> : null}
        </li>
      );
    if (url === null) unshown = true;
    const ringed = marked?.[i] === true;
    const label = file.state === 'trashed' ? h.imageTrashedLabel.replace('{n}', String(i + 1)) : `${name}${use.alt === '' ? '' : `: ${use.alt}`}`;
    return (
      <li key={i} data-state={file.state} data-ringed={ringed || undefined}>
        <span className="vc-pic" role="img" aria-label={`${label}${url === null ? `. ${t.editor.image.previewError}` : ''}${ringed && markedAs ? `. ${markedAs}` : ''}`}>
          {url === null ? <Icon name="image" /> : <img src={url} alt="" decoding="async" onError={() => setBroken((was) => new Set(was).add(url))} />}
          {file.state === 'trashed' ? (
            <span className="vc-bin">
              <Icon name="trash" />
            </span>
          ) : null}
        </span>
        {large && file.state === 'trashed' ? <span className="vc-note" aria-hidden="true">{t.entries.statuses.archived}</span> : null}
      </li>
    );
  });
  return (
    <>
      {/* No items is no list. */}
      <ul hidden={images.length === 0} className={`vc-pics${large ? ' vc-pics-lg' : ''}`}>{items}</ul>
      {unshown ? <p className="vc-note">{t.editor.image.previewError}</p> : null}
    </>
  );
}

/** Both sides' texts, the words that differ marked in each. A long one is cut around the first of them. */
function TextChanges({ label, a, b, other }: { label: string; a: string; b: string; other: string }) {
  const diff = useMemo(() => diffWords(a, b), [a, b]);
  return (
    <LongText label={label} sides={[diff.a, diff.b]} first={diff.first}>
      {([mine, theirs]) => (
        <>
          <p className="vc-label">{h.inThis}</p>
          <Marked parts={mine!} />
          <p className="vc-label">{other}</p>
          <Marked parts={theirs!} old />
        </>
      )}
    </LongText>
  );
}

/** Texts cut to an excerpt each, with the button that shows them whole; the focus then goes to the text. */
function LongText({ label, sides, first, children }: { label: string; sides: Segment[][]; first: number; children: (sides: Segment[][]) => ReactNode }) {
  const [whole, setWhole] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const cut = sides.map((side) => excerpt(side, first));
  const long = cut.some((side) => side !== null);
  return (
    <div ref={box} tabIndex={-1} className="vc-texts">
      {children(whole ? sides : cut.map((side, i) => side ?? sides[i]!))}
      {long && !whole ? (
        <button
          type="button"
          className="vc-more"
          aria-label={`${h.wholeText}: ${label}`}
          onClick={() => {
            setWhole(true);
            box.current?.focus();
          }}
        >
          {h.wholeText}
        </button>
      ) : null}
    </div>
  );
}

function Marked({ parts, old = false }: { parts: Segment[]; old?: boolean }) {
  if (parts.length === 0) return <Empty />;
  return <p className={`vc-text${old ? ' vc-old' : ''}`}>{parts.map((s, i) => (s.changed ? <mark key={i}>{s.text}</mark> : s.text))}</p>;
}

/** What a restore takes from one field of the draft: what was done to its pictures and its order, and its text as it is now, the unpublished words marked. */
export function LostField({ field, compared, fetch = null }: { field: FieldDescriptor; compared: Compared; fetch?: FieldFetch | null }) {
  const draft = compared.draft[field.key];
  const newest = compared.newest.data[field.key];
  const [text, was] = [valueText(field, draft, compared.entries), valueText(field, newest, compared.entries)];
  const diff = useMemo(() => diffWords(text, was), [text, was]);
  const lines = lostLines(draft, newest);
  const { altered: alts, captioned: captions } = imageChanges(refsOf(draft).images, refsOf(newest).images);
  return (
    <div data-testid="version-lost-field" data-key={field.key}>
      <dt>{field.label}</dt>
      <dd>
        {lines.length > 0 ? <p>{lines.join(' · ')}</p> : null}
        {alts.map((use) => (
          <p key={use.index}>
            {t.editor.alt.label}: {use.a.alt === '' ? r.empty : use.a.alt}
          </p>
        ))}
        {captions.map((use) => (
          <p key={use.index}>
            {t.editor.caption.label}: {captionOf(use.a) === '' ? r.empty : captionOf(use.a)}
          </p>
        ))}
        {isPictures(field) || (text === was && lines.length + alts.length + captions.length > 0) ? null : (
          <LongText label={field.label} sides={[diff.a]} first={diff.first}>
            {([mine]) => <Marked parts={mine!} />}
          </LongText>
        )}
        <FetchField label={field.label} fetch={fetch} />
      </dd>
    </div>
  );
}
