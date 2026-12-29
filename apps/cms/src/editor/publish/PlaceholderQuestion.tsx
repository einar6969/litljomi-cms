'use client';

import Link from 'next/link';
import { useId } from 'react';
import type { AskedPlace } from '@/app/(editor)/t/[tenant]/publish-actions';
import { t } from '@/i18n/is';
import { Button, linkButtonClasses } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import type { Publication } from './use-publication';

type Props = {
  publication: Pick<Publication, 'question' | 'confirmQuestion' | 'dismissQuestion'>;
  /** In an entry's form: brings the first place into view and puts the focus in it. */
  go?: (place: AskedPlace) => void;
  /** Where there is no form (the start page): the entry's page, which the other choice opens at the first place. */
  href?: string;
};

/**
 * The question a publish asks first when „XX“ still stands in the saved draft (WR-17): a simple
 * dialog that names the fields. Its confirm publishes, as green as any „Birta“; its other choice,
 * which holds the focus, goes to the first of them. Closing it publishes nothing. It asks and never
 * refuses, since „XX“ can be what the editor means.
 *
 * One for each `usePublication`: every control that publishes the entry (the bar, „Birting“, an
 * introduction's frame, a row of the start page) asks through it.
 */
export function PlaceholderQuestion({ publication, go, href }: Props) {
  const { question } = publication;
  const bodyId = useId();
  if (question === null) return null;
  const p = t.publish.placeholder;
  const first = question.places[0]!;
  const one = question.places.length === 1 && question.more === 0;
  return (
    <Dialog
      // A new asking is a new dialog: one that is closing is not the one just asked for.
      key={question.id}
      title={p.title}
      icon={{ name: 'pencil' }}
      describedBy={bodyId}
      returnFocus={question.returnFocus}
      onClosed={() => publication.dismissQuestion(question.id)}
      testId="placeholder-question"
    >
      {(close) => (
        <div className="dlg-ask">
          <div id={bodyId} className="dlg-places">
            <p>{one ? p.bodyOne : p.bodyMany}</p>
            <ul>
              {question.places.map((place, index) => (
                <li key={index}>{place.name}</li>
              ))}
            </ul>
            {question.more > 0 ? <p>{p.more.replace('{n}', String(question.more))}</p> : null}
          </div>
          <p className="help">{p.about}</p>
          <div className="dlg-acts">
            {href !== undefined ? (
              <Link href={`${href}#field-${encodeURIComponent(first.key)}`} prefetch={false} className={linkButtonClasses('secondary')} data-autofocus="" onClick={close}>
                {p.open}
              </Link>
            ) : (
              <Button
                data-autofocus=""
                onClick={() => {
                  // Closed first: the page is no longer inert, and the field takes the focus last.
                  close();
                  go?.(first);
                }}
              >
                {one ? p.goOne : p.goMany}
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => {
                close();
                publication.confirmQuestion();
              }}
            >
              {p.confirm}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
