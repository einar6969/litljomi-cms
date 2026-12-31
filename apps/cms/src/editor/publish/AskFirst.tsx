'use client';

import Link from 'next/link';
import { useId } from 'react';
import type { AskedPlace, AskedPlaces } from '@/app/(editor)/t/[tenant]/publish-actions';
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

/** The places of one part of the question: a sentence, and the fields it is about. */
export function Places({ asked, one, many }: { asked: AskedPlaces; one: string; many: string }) {
  return (
    <div className="dlg-places">
      <p>{asked.places.length === 1 && asked.more === 0 ? one : many}</p>
      <ul>
        {asked.places.map((place, index) => (
          <li key={index}>{place.name}</li>
        ))}
      </ul>
      {asked.more > 0 ? <p>{t.publish.placeholder.more.replace('{n}', String(asked.more))}</p> : null}
    </div>
  );
}

/**
 * The question a publish asks first: when „XX“ still stands in the saved draft (WR-17), and when a copied
 * entry still holds what came with it and nobody has looked over (WR-10); one dialog for both, each named with
 * its fields. Its confirm publishes, as green as any „Birta“, and settles the copy's part; its other choice,
 * which holds the focus, goes to the first of them. Closing it publishes nothing. It asks and never refuses,
 * since either can be what the editor means.
 *
 * One for each `usePublication`: every control that publishes the entry (the bar, „Birting“, an
 * introduction's frame, a row of the start page) asks through it.
 */
export function AskFirst({ publication, go, href }: Props) {
  const { question } = publication;
  const bodyId = useId();
  if (question === null) return null;
  const { placeholder, copied } = question;
  const p = t.publish.placeholder;
  const all = [...(placeholder?.places ?? []), ...(copied?.places ?? [])];
  const first = all[0]!;
  const one = all.length === 1 && !placeholder?.more && !copied?.more;
  return (
    <Dialog
      // A new asking is a new dialog: one that is closing is not the one just asked for.
      key={question.id}
      title={placeholder && copied ? t.publish.askBoth : copied ? t.publish.copied.title : p.title}
      icon={{ name: 'pencil' }}
      describedBy={bodyId}
      returnFocus={question.returnFocus}
      onClosed={() => publication.dismissQuestion(question.id)}
      testId="ask-first"
    >
      {(close) => (
        <div className="dlg-ask">
          <div id={bodyId} className="dlg-parts">
            {placeholder ? <Places asked={placeholder} one={p.bodyOne} many={p.bodyMany} /> : null}
            {copied ? <Places asked={copied} one={t.publish.copied.bodyOne} many={t.publish.copied.bodyMany} /> : null}
          </div>
          {placeholder ? <p className="help">{p.about}</p> : null}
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
              {copied ? t.publish.copied.confirm : p.confirm}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
