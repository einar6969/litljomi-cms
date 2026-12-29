'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { confirmCopiedAction } from '@/app/(editor)/t/[tenant]/actions';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { locate, type Place } from '../publish/places';
import { sameValue } from './conflict';
import { valueAt, type OpenCheck } from './copy-checks';
import type { FieldDescriptor } from './descriptors';
import { goToField } from './go-to-field';

const c = t.editor.copied;

/** One place as the form shows it now. `text`: a rich text, whose note says what may hide in it. */
type Shown = Place & { place: string; open: boolean; text: boolean };
type Copied = {
  /** By the control's id, open or settled since the page was opened. */
  at: ReadonlyMap<string, Shown>;
  busy: ReadonlySet<string>;
  failed: ReadonlySet<string>;
  confirm: (place: string) => void;
};

const NOTHING: Copied = { at: new Map(), busy: new Set(), failed: new Set(), confirm: () => undefined };
const CopiedContext = createContext<Copied>(NOTHING);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const with_ = (set: ReadonlySet<string>, place: string) => new Set([...set, place]);
const without = (set: ReadonlySet<string>, place: string) => new Set([...set].filter((p) => p !== place));

/**
 * What a copied entry still has to have looked over (WR-10), as the form holds it. The page says which places
 * are open; from there one is open while the value on the screen is the one that was copied and it has not been
 * confirmed. Changing the value settles it with nothing sent, and changing it back opens it again, as the
 * server reads it too. A confirmation counts once the server has answered it, never before.
 */
export function useCopied({ entryId, checks, fields, data, initialData }: { entryId: string | null; checks: readonly OpenCheck[]; fields: readonly FieldDescriptor[]; data: Record<string, unknown>; initialData: Record<string, unknown> }) {
  const [copied] = useState(() => checks.map((check) => ({ ...check, value: valueAt(check.steps, initialData) })));
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(NOTHING.busy);
  const [busy, setBusy] = useState<ReadonlySet<string>>(NOTHING.busy);
  const [failed, setFailed] = useState<ReadonlySet<string>>(NOTHING.failed);
  const at = useMemo(() => {
    const shown = new Map<string, Shown>();
    for (const { place, steps, value } of copied) {
      const located = locate(fields, steps, data);
      if (located === null || located === 'gone') continue;
      const now = valueAt(steps, data);
      shown.set(located.controlId, { ...located, place, open: !confirmed.has(place) && (now === value || sameValue(now, value)), text: isObject(value) && value.type === 'doc' });
    }
    return shown;
  }, [copied, confirmed, fields, data]);
  const confirm = useCallback(
    (place: string) => {
      if (entryId === null) return;
      setBusy((now) => with_(now, place));
      setFailed((now) => without(now, place));
      confirmCopiedAction(entryId, [place])
        .catch(() => ({ ok: false }))
        .then(({ ok }) => {
          setBusy((now) => without(now, place));
          if (ok) setConfirmed((now) => with_(now, place));
          else setFailed((now) => with_(now, place));
        });
    },
    [entryId],
  );
  /** All of them were let go by a publish that went ahead without the review („Birta án yfirferðar“, AskFirst): the notes go, and nothing says that anything was looked over. */
  const confirmedAll = useCallback(() => setConfirmed(new Set(copied.map(({ place }) => place))), [copied]);
  const value = useMemo<Copied>(() => (copied.length === 0 ? NOTHING : { at, busy, failed, confirm }), [copied, at, busy, failed, confirm]);
  return { value, confirmedAll };
}

export const CopiedProvider = CopiedContext.Provider;

/** Over a copy's form: how much is left to look over, and the way to each. Gone once nothing is. */
export function CopiedList({ copied }: { copied: Copied }): ReactNode {
  const open = [...copied.at.values()].filter((shown) => shown.open);
  if (open.length === 0) return null;
  return (
    <section className="copied" aria-labelledby="copied-title" data-testid="copied">
      <h2 id="copied-title">{c.title.replace('{n}', String(open.length))}</h2>
      <p>{c.body}</p>
      <ul className="ready-list">
        {open.map((shown) => (
          <li key={shown.place}>
            <a
              href={`#field-${shown.key}`}
              className="ready-link"
              onClick={(e) => {
                e.preventDefault();
                goToField(shown);
              }}
            >
              {shown.name}
              <Icon name="arrowRight" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The line under a field whose value came with a copy, with „Á enn við“. Confirmed, the button goes from under
 * the focus: what stands in its place takes it and says what was confirmed, so the keyboard goes on from there.
 */
export function CopiedNote({ id }: { id: string }): ReactNode {
  const { at, busy, failed, confirm } = useContext(CopiedContext);
  const shown = at.get(id);
  const [pressed, setPressed] = useState(false);
  const done = useRef<HTMLParagraphElement>(null);
  const open = shown?.open ?? false;
  useEffect(() => {
    if (open || !pressed) return;
    if (document.activeElement === null || document.activeElement === document.body) done.current?.focus({ preventScroll: true });
  }, [open, pressed]);
  if (!shown) return null;
  if (!open)
    return (
      <p ref={done} tabIndex={-1} className="sr-only">
        {pressed ? c.confirmed.replace('{field}', () => shown.name) : null}
      </p>
    );
  const noteId = `${id}-copied`;
  return (
    <div className="copied-note" data-testid="copied-note">
      <p id={noteId}>{shown.text ? c.noteText : c.note}</p>
      <Button
        size="sm"
        aria-label={`${c.confirm}: ${shown.name}`}
        aria-describedby={noteId}
        aria-disabled={busy.has(shown.place) || undefined}
        onClick={() => {
          if (busy.has(shown.place)) return;
          setPressed(true);
          confirm(shown.place);
        }}
      >
        {c.confirm}
      </Button>
      {failed.has(shown.place) ? (
        <p className="err" role="alert">
          <Icon name="alert" />
          {c.failed}
        </p>
      ) : null}
    </div>
  );
}
