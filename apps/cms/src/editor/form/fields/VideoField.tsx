'use client';

// The kind's own parsing and limit, so the form and the publish rule cannot disagree. A deep import:
// the package's barrel loads node:crypto, which a browser cannot.
import { draftLimit } from '@litljomi/cms-schema/src/fields/text.ts';
import { MAX_VIDEO_TITLE_LENGTH, normaliseVideoUrl, parseVideoUrl, type VideoValue } from '@litljomi/cms-schema/src/fields/video.ts';
import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { describedByOf, Field, FieldGroup } from '@/ui/Field';
import { LostText, useLostPaste } from '@/ui/LostText';
import { useRefused } from '../FieldGuide';
import type { FieldProps } from '../field-registry';
import { isNearLimit, overLimit } from '../guide';
import { ImageField } from './ImageField';
import { Icon } from '@/ui/Icon';

const EMPTY: VideoValue = { url: '', title: '', still: null };

/** The most a draft's title holds: the bound a text of the same limit has (`draftLimit`). */
const TITLE_BOUND = draftLimit(MAX_VIDEO_TITLE_LENGTH);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The stored video, or null when the value is not one (the still is checked by the image field). */
function videoOf(value: unknown): VideoValue | null {
  if (!isObject(value)) return null;
  const { url, title, still } = value;
  if (typeof url !== 'string' || typeof title !== 'string' || (still !== null && !isObject(still))) return null;
  return { url, title, still: still as VideoValue['still'] };
}

const isEmpty = (v: VideoValue) => v.url === '' && v.title === '' && v.still === null;

/**
 * A video field (spec §5.2, A11): a link to a video on YouTube or Vimeo, its title and a still image.
 * The address is normalised as it is typed or pasted (`https://` added, `http:` raised); the stored
 * address is that normal form, and the input keeps the editor's own text until the value is replaced
 * from outside (a reloaded version). Under the input, a line says which provider and video were
 * recognised, or a plain error says it is not a known video address; an unknown address is still
 * stored, so the error is there again after a reload, and publishing refuses it. The still is the
 * image field's own component. The stored value always has all three parts; a field with nothing
 * left in it is cleared. The parts' ids derive from the field's (`<id>-url`, `<id>-title`,
 * `<id>-still`). A stored value that is not a video is named in an error and replaced only when the
 * editor fills in a part.
 */
export function VideoField({ id, label, required, value, onChange, still: stillOption = 'optional', help, notices }: FieldProps) {
  const v = t.editor.video;
  const stored = videoOf(value);
  const current = stored ?? EMPTY;
  const [storedInvalid, setStoredInvalid] = useState(value !== undefined && value !== null && stored === null);
  // The latest value, so a change from one part and an upload that finishes later both land.
  const latest = useRef<VideoValue>(current);
  useEffect(() => {
    latest.current = videoOf(value) ?? EMPTY;
  }, [value]);

  const [text, setText] = useState(current.url);
  // The address this input last stored: a different stored address came from outside, and replaces the text.
  const sent = useRef(current.url);
  useEffect(() => {
    if (current.url !== sent.current) {
      sent.current = current.url;
      setText(current.url);
    }
  }, [current.url]);

  const change = (patch: Partial<VideoValue>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setStoredInvalid(false);
    onChange(isEmpty(next) ? undefined : next);
  };

  const changeUrl = (next: string) => {
    setText(next);
    const url = next.trim() === '' ? '' : normaliseVideoUrl(next);
    sent.current = url;
    change({ url });
  };

  const urlId = `${id}-url`;
  const recognised = text.trim() === '' ? null : parseVideoUrl(normaliseVideoUrl(text));
  const urlError = text.trim() !== '' && recognised === null ? v.unknown : null;
  // A recognised address shows as a card (Phase C, Reitir): the provider and the video's id, from
  // what the address itself says; nothing is fetched from the provider.
  const urlHelp = recognised ? (
    <span className="vcard">
      <span className="vcard-play" aria-hidden="true">
        <Icon name="play" />
      </span>
      {v.recognised.replace('{provider}', v.providers[recognised.provider]).replace('{id}', recognised.id)}
    </span>
  ) : urlError ? null : (
    v.help
  );
  // A present video needs an address and a title on publish (and the still, when the option says so).
  const needed = required || !isEmpty(current);
  const groupError = storedInvalid ? t.editor.invalidStored : null;
  // The title's limit binds publishing, as a text's does (WR-03): the input takes more, up to a
  // bound of its own, and says how much is over, unless a refusal under the field says it.
  const titleId = `${id}-title`;
  const titlePaste = useLostPaste(TITLE_BOUND);
  const titleOver = overLimit(current.title.length, MAX_VIDEO_TITLE_LENGTH);
  const titleRefused = useRefused(titleId);
  const urlNotices = useRefused(urlId).described;
  const stillNotices = useRefused(`${id}-still`).described;
  const titleNotices = [...(titleOver && !titleRefused.excess ? [titleOver] : []), ...titleRefused.described];
  const titleHelp = isNearLimit(current.title.length, MAX_VIDEO_TITLE_LENGTH) ? (
    <span className="help-line help-count num" data-count="">
      {t.editor.guide.near.replace('{n}', String(current.title.length)).replace('{max}', String(MAX_VIDEO_TITLE_LENGTH))}
    </span>
  ) : undefined;

  return (
    <FieldGroup id={id} label={label} required={required} help={help} notices={notices} error={groupError} describedBy={describedByOf(id, { help, notices, error: groupError })}>
      <div className="grp">
        <Field label={v.url} htmlFor={urlId} required={needed} help={urlHelp} notices={urlNotices} error={urlError}>
          <input
            type="text"
            inputMode="url"
            id={urlId}
            name={urlId}
            required={needed}
            value={text}
            aria-invalid={urlError !== null}
            aria-describedby={describedByOf(urlId, { help: urlHelp, notices: urlNotices, error: urlError })}
            onChange={(e) => changeUrl(e.target.value)}
          />
        </Field>
        <Field label={v.title} htmlFor={titleId} required={needed} help={titleHelp} notices={titleNotices} after={<LostText text={titlePaste.lost} onDismiss={titlePaste.forget} testId={`${titleId}-lost`} />}>
          <input
            type="text"
            id={titleId}
            name={titleId}
            required={needed}
            maxLength={TITLE_BOUND}
            value={current.title}
            aria-describedby={describedByOf(titleId, { help: titleHelp, notices: titleNotices })}
            onPaste={titlePaste.taking((title) => change({ title }))}
            onChange={(e) => change({ title: e.target.value })}
          />
        </Field>
        <ImageField
          id={`${id}-still`}
          label={v.still}
          required={needed && stillOption === 'required'}
          notices={stillNotices}
          value={current.still ?? undefined}
          onChange={(next) => change({ still: next === undefined ? null : (next as VideoValue['still']) })}
        />
      </div>
    </FieldGroup>
  );
}
