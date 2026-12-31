'use client';

import { createContext, useContext, useId, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { formatDayHeading } from '@/lib/icelandic-date';
import { Button } from '@/ui/Button';
import { FieldNotices } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { LabelEnds } from '@/ui/LabelEnd';
import { Menu, MenuItem } from '@/ui/Menu';
import { dayDistance, isDue, NOTE_MAX, todayOf, type Note } from '../../people';
import { goToField } from '../go-to-field';
import { lengthMarks, overLimit } from '../guide';
import { isSaveKey } from '../FormKeys';
import { canSave, NEW_ON_ENTRY, writingKey } from './use-notes';
import { authorOf, type useTogether } from './use-together';

const n = t.people.notes;

type Notes = ReturnType<typeof useTogether>['notes'];
const Here = createContext<Notes | null>(null);
/** The entry's notes, for the form's fields. Null where a form shows none (the introduction above a list). */
export const NotesProvider = Here.Provider;

/** „í dag“, „í gær“, „3. október“. */
export function dayWords(day: string, now: Date): string {
  const words = dayDistance(day, now);
  return words === t.overview.today || words === t.overview.yesterday ? words : formatDayHeading(`${day}T12:00:00Z`, now);
}
const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** The reminder's day: amber from the day itself on, until the note is removed or its day is moved (117.12). */
function Reminder({ note, now }: { note: Note; now: Date }) {
  if (note.remind_on === null) return null;
  const when = dayWords(note.remind_on, now);
  return (
    <span className="memo-day" data-due={isDue(note, todayOf(now)) ? '' : undefined} suppressHydrationWarning>
      <Icon name="calendar" />
      <span aria-hidden="true" suppressHydrationWarning>
        {capital(when)}
      </span>
      <span className="sr-only" suppressHydrationWarning>{n.remind.replace('{when}', when)}</span>
    </span>
  );
}

/** What can be done with a note: its author changes it, and anybody removes it. */
function NoteMenu({ notes, note }: { notes: Notes; note: Note }) {
  return (
    <span className="memo-menu">
      <Menu label={n.menu} triggerProps={{ 'data-memo-menu': note.id }} returnFocus={notes.returnFocus}>
        {note.author_id === notes.userId ? (
          <MenuItem icon="pencil" onSelect={() => notes.start({ field: note.field, note, fromMenu: true })}>
            {n.change}
          </MenuItem>
        ) : null}
        <MenuItem icon="trash" onSelect={() => void notes.remove(note)}>
          {n.remove}
        </MenuItem>
      </Menu>
    </span>
  );
}

function NotRemoved({ notes, note }: { notes: Notes; note: Note }) {
  const why = notes.removal(note);
  return why === null || why === 'busy' ? null : (
    <p role="alert" className="err">
      {why}
    </p>
  );
}

/** Writing a note, or changing one: no part of the draft, though it stands in the form's place. */
function NoteForm({ notes, at }: { notes: Notes; at: string }) {
  const id = useId();
  const held = notes.writing.get(at);
  if (held === undefined) return null;
  const count = lengthMarks({ max: NOTE_MAX }, held.text).count;
  const over = overLimit(held.text.length, NOTE_MAX);
  // ⌘S here is the note's: the form's own keys (FormKeys) would say „Vistað“ of the draft.
  const saveKey = (e: KeyboardEvent) => {
    if (!isSaveKey(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) void notes.save(at);
  };
  const described = [count ? `${id}-count` : null, over ? `${id}-notice` : null, `${id}-seen`].filter((x) => x !== null).join(' ');
  return (
    <div className="memo-form" role="group" aria-label={held.note === null ? n.addNamed : n.edit} data-memo-form={at} data-testid="note-form" onKeyDown={saveKey}>
      <span className="fld">
        <textarea id={id} aria-label={n.text} aria-describedby={described} rows={4} value={held.text} readOnly={held.busy} onChange={(e) => notes.write(at, { text: e.target.value })} />
        {count ? (
          <span id={`${id}-count`} className="help help-count num">
            {count}
          </span>
        ) : null}
        <FieldNotices id={id} notices={over ? [over] : []} />
      </span>
      <label className="fld">
        <span className="lab">
          {n.remindOn} <span className="memo-opt">{n.optional}</span>
        </span>
        <input type="date" value={held.remindOn} readOnly={held.busy} onChange={(e) => notes.write(at, { remindOn: e.target.value })} />
      </label>
      <p id={`${id}-seen`} className="memo-by">
        {n.seenBy}
      </p>
      {held.failed ? (
        <p role="alert" className="err">
          {held.failed}
        </p>
      ) : null}
      <div className="memo-acts">
        <Button variant="ink" size="sm" disabled={!canSave(held)} aria-disabled={held.busy || undefined} aria-busy={held.busy || undefined} onClick={() => void notes.save(at)}>
          {n.save}
        </Button>
        <Button variant="quiet" size="sm" aria-disabled={held.busy || undefined} onClick={() => notes.cancel(at)}>
          {n.cancel}
        </Button>
      </div>
    </div>
  );
}

const By = ({ children }: { children: ReactNode }) => (
  <span className="memo-by" suppressHydrationWarning>
    {children}
  </span>
);
const signed = (name: string, when: string): string => (name === '' ? when : `${name}, ${when}`);

/**
 * The card „Minnispunktar“ (PP-04, PP-05): the entry's own notes, the newest first, and the way to the fields that
 * have one. `place`: in the column of the controls, or under the title where there is no column (notes.css).
 */
export function EntryNotes({ notes, place, labels }: { notes: Notes; place: 'column' | 'under'; labels: Readonly<Record<string, string>> }) {
  const id = useId();
  const now = new Date();
  const writing = notes.writing.has(NEW_ON_ENTRY);
  const changing = (note: Note) => notes.writing.has(writingKey({ field: note.field, noteId: note.id }));
  // A new one takes the place of the notes, but of none that is being changed: the form of each is always there.
  const listed = writing ? notes.own.filter(changing) : notes.own;
  return (
    <section className="memos" data-place={place} aria-labelledby={id} data-testid="entry-notes">
      <div className="memos-h">
        <h2 id={id}>{writing ? n.addNamed : n.title}</h2>
        {writing ? null : (
          <button type="button" className="memo-new" data-memo-add="" aria-label={n.addNamed} disabled={!notes.made} onClick={() => notes.start({ field: null })}>
            <Icon name="plus" />
            {n.add}
          </button>
        )}
      </div>
      {writing ? <NoteForm notes={notes} at={NEW_ON_ENTRY} /> : null}
      {notes.read || writing ? null : (
        <p className="memo-unread" data-testid="notes-not-read">
          <Icon name="warning" />
          {n.notRead}
        </p>
      )}
      {listed.length > 0 ? (
        <ul>
          {listed.map((note) => {
            const at = writingKey({ field: note.field, noteId: note.id });
            return (
              <li key={note.id} className="memo" data-testid="note">
                {changing(note) ? (
                  <NoteForm notes={notes} at={at} />
                ) : (
                  <>
                    {note.field !== null && labels[note.field] === undefined ? <span className="memo-by">{n.goneField}</span> : null}
                    <p className="memo-text">{note.text}</p>
                    <span className="memo-foot">
                      <Reminder note={note} now={now} />
                      <By>{signed(authorOf(notes.people, notes.userId, note.author_id), dayWords(note.written_on, now))}</By>
                      <NoteMenu notes={notes} note={note} />
                    </span>
                    <NotRemoved notes={notes} note={note} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {!writing && notes.fields.length > 0 ? (
        <p className="memo-fields">
          {n.onFields}{' '}
          {notes.fields.map((key, i) => (
            <span key={key}>
              {i > 0 ? ', ' : null}
              <a href={`#field-${key}`} onClick={(e) => (e.preventDefault(), notes.show(key, true), goToField({ key }))}>
                {labels[key]}
              </a>
            </span>
          ))}
        </p>
      ) : null}
    </section>
  );
}

/** At a field's label: the mark of its notes, which opens them, and a quiet button to write one. */
function AtLabel({ notes, field, label }: { notes: Notes; field: string; label: string }) {
  const some = notes.ofField(field).length > 0;
  return (
    <>
      {some ? (
        <button type="button" className="icbtn memo-mark" data-memo-mark={field} aria-label={n.hasNote} aria-description={label} title={n.hasNote} aria-expanded={notes.isOpen(field)} onClick={() => notes.show(field, !notes.isOpen(field))}>
          <Icon name="note" />
        </button>
      ) : null}
      <button type="button" className="icbtn memo-add" data-memo-add={field} aria-label={n.addToField} aria-description={label} title={n.addToField} disabled={!notes.made} onClick={() => notes.start({ field })}>
        <Icon name="noteAdd" />
      </button>
    </>
  );
}

/**
 * A field of the form with its notes: their mark by its label, and under it, once the field has had the focus or the
 * mark was pressed, the notes themselves. They then stay until the mark is pressed again, so that nothing moves away
 * under a pointer on its way to what stands below.
 *
 * `locked`: the field's control is disabled, and what stands by its label with it. Notes are not a part of the draft,
 * so their mark then stands under the field.
 */
export function NotedField({ field, label, locked = false, children }: { field: string; label: string; locked?: boolean; children: ReactNode }) {
  const notes = useContext(Here);
  if (notes === null) return children;
  const now = new Date();
  const listed = notes.ofField(field);
  const at = writingKey({ field, noteId: null });
  const shown = notes.isOpen(field) ? listed : listed.filter((note) => notes.writing.has(writingKey({ field, noteId: note.id })));
  return (
    <>
      <LabelEnds value={locked ? null : { id: `field-${field}`, end: <AtLabel notes={notes} field={field} label={label} /> }}>{children}</LabelEnds>
      {locked && listed.length > 0 ? (
        <div className="memos-locked">
          <AtLabel notes={notes} field={field} label={label} />
        </div>
      ) : null}
      {shown.length > 0 || notes.writing.has(at) ? (
        <div className="memos-on" role="group" aria-label={n.hasNote} aria-description={label} data-testid="field-notes">
          {shown.map((note) => {
            const changing = writingKey({ field, noteId: note.id });
            return notes.writing.has(changing) ? (
              <NoteForm key={note.id} notes={notes} at={changing} />
            ) : (
              <div key={note.id} className="memo-on" data-testid="note">
                <Icon name="note" />
                <div className="memo-on-t">
                  <span className="memo-text">{note.text}</span> <By>{signed(authorOf(notes.people, notes.userId, note.author_id), dayDistance(note.written_on, now))}</By>
                  {note.remind_on !== null ? (
                    <span className="memo-foot">
                      <Reminder note={note} now={now} />
                    </span>
                  ) : null}
                  <NotRemoved notes={notes} note={note} />
                </div>
                <NoteMenu notes={notes} note={note} />
              </div>
            );
          })}
          <NoteForm notes={notes} at={at} />
        </div>
      ) : null}
    </>
  );
}

/** What became of a note, for a screen reader: heard once each time, politely, and never as the page's status. */
export const NotesSaid = ({ notes }: { notes: Notes }) => (
  <span className="sr-only" aria-live="polite" data-testid="notes-said">
    {notes.said.text === '' ? null : <span key={notes.said.count}>{notes.said.text}</span>}
  </span>
);
