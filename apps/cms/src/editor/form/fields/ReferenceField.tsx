'use client';

import { useMemo, useRef, useState } from 'react';
import { AssetCrop } from '@/editor/media/asset-view';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { describedByOf, fieldErrorId, FieldUnder, RequiredMarker } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { LabelEnd } from '@/ui/LabelEnd';
import { withHelp } from '../FieldGuide';
import type { FieldProps } from '../field-registry';
import { CARD_RATIO, EntryName, EntryPicker } from '../lists/EntryPicker';
import { hasPictures, sharedTitles } from '../lists/reference-cards';
import { refOf, useReferenceOptions, type ReferenceValue } from '../lists/use-reference-options';
import { useEditorTenant } from '../tenant-context';
import { removedLine, useRemoved } from '../undo';
import { RemovedLine } from '../UndoLine';

/**
 * A reference to another entry (§5.2): the chosen entry as a card, with its picture when its type has
 * one, which opens the picker the lists of references use. Choosing one stores
 * `{ _ref, _kind: 'entry' }`; taking it out clears the field. A chosen entry that is not published gets
 * a hint: publishing refuses a reference to an unpublished entry (§6.2 step 5). A stored reference to
 * an entry that is gone says so and stays until the editor decides.
 * A failed read shows the error and a retry; nothing can be chosen until the entries are there.
 * A module may give the field its own words (`words`, SI-07), as a list of cards has them.
 */
export function ReferenceField({ id, label, required, value, onChange, to = [], words: given, help: guide, notices }: FieldProps) {
  const tenant = useEditorTenant();
  const words = given ?? t.editor.cards.words;
  const ref = refOf(value);
  const { loaded, failure, retry, keep } = useReferenceOptions(to, [ref]);
  // Judged with the entry held from past the first page.
  const [shared, pictured] = useMemo(() => {
    const known = [...(loaded?.byId.values() ?? [])];
    return [sharedTitles(known), hasPictures(known)];
  }, [loaded]);
  const [picking, setPicking] = useState(false);
  // One button, whether the field is empty or not, so the focus stays on it as that changes.
  const button = useRef<HTMLButtonElement>(null);
  // WR-15: taking the entry out can be taken back, until the field next changes.
  const removal = useRemoved(value, onChange);

  const chosen = ref === null ? undefined : loaded?.byId.get(ref);
  const lost = ref !== null && loaded?.isGone(ref) ? t.editor.reference.missing : null;
  // The entries, or one held from past the first page, are on their way.
  const waiting = failure === null && (loaded === null || (ref !== null && !chosen && lost === null));
  const help = withHelp(chosen?.status === 'draft' ? t.editor.reference.unpublished : null, guide);
  const error = failure === null ? null : failure === 'auth' ? t.editor.signedOut : t.editor.reference.loadError;
  const said = chosen ? (chosen.title ?? t.entries.untitled) : (lost ?? (waiting ? t.editor.reference.loading : null));

  return (
    <div className="fld" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="lab">
        {label}
        {required ? <RequiredMarker /> : null}
      </span>
      <div className="refc" data-empty={ref === null ? '' : undefined}>
        <button
          ref={button}
          id={id}
          type="button"
          className="refc-main"
          aria-haspopup="dialog"
          aria-label={[`${label}: ${ref === null ? words.choose : (said ?? words.replace)}`, ...(ref === null || said === null ? [] : [words.replace])].join('. ')}
          aria-describedby={describedByOf(id, { help, notices, error })}
          disabled={loaded === null}
          onClick={() => setPicking(true)}
        >
          {ref === null ? (
            <>
              <Icon name="plus" />
              {waiting ? t.editor.reference.loading : words.choose}
            </>
          ) : (
            <>
              {chosen && pictured ? (
                <span className="refc-picture">
                  <AssetCrop tenantSlug={tenant.slug} id={chosen.media ?? null} ratio={CARD_RATIO} />
                </span>
              ) : null}
              {chosen ? <EntryName option={chosen} shared={shared} withDetail lines={2} /> : <span className={`entry-name ${lost ? 'entry-gone' : 'entry-fact'}`}>{said ?? '–'}</span>}
              <span className="refc-do" aria-hidden="true">
                {words.replace}
              </span>
            </>
          )}
        </button>
        {ref === null ? null : (
          <button
            type="button"
            className="icbtn"
            aria-label={`${words.remove}: ${label}`}
            title={words.remove}
            onClick={() => {
              // Named by the entry's title where it is known, else by the field.
              removal.remove(removedLine(chosen?.title ?? label));
              button.current?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <LabelEnd id={id} />
      <FieldUnder id={id} help={help} notices={notices} />
      <RemovedLine removed={removal.removed} announcement={removal.announcement} onUndone={() => button.current?.focus()} />
      {error ? (
        <>
          <span id={fieldErrorId(id)} role="alert" className="err">
            {error}
          </span>
          <Button size="sm" className="self-start" onClick={retry}>
            {t.editor.retry}
          </Button>
        </>
      ) : null}
      {picking && loaded ? (
        <EntryPicker
          title={ref === null ? words.choose : words.replace}
          sub={label}
          words={words}
          types={to}
          loaded={loaded}
          taken={ref === null ? [] : [ref]}
          room={1}
          returnFocus={button}
          onClosed={() => setPicking(false)}
          onPick={([next]) => {
            keep([next!]);
            onChange({ _ref: next!.id, _kind: 'entry' } satisfies ReferenceValue);
          }}
        />
      ) : null}
    </div>
  );
}
