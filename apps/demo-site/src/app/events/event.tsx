import Link from 'next/link';
import { CmsEntryMarker, type BundleEntry } from '@litljomi/cms-sdk';
import { RichText, linkAttributes } from '@litljomi/rich-text';
import type { EventEntry } from '../../types/cms';
import { SITE_URLS } from '../../lib/site';
import { VideoLink } from '../figure';
import { INSERTS } from './inserts';
import './rich-text.css';

export type EventItem = BundleEntry<EventEntry>;

/** The marker sits here, in the component that renders the event, so it comes from the data shown. */
export function EventSummary({ event }: { event: EventItem }) {
  return (
    <article>
      <CmsEntryMarker entry={event} />
      <h2>
        {/* As a client's site moves between its own pages: without loading them. */}
        <Link href={`/events/${event.slug}`}>{event.data.title}</Link>
      </h2>
      <p>{event.data.startDate}</p>
    </article>
  );
}

export function EventDetail({ event }: { event: EventItem }) {
  const { data } = event;
  return (
    <article>
      <CmsEntryMarker entry={event} />
      <h1>{data.title}</h1>
      <p>
        {data.startDate}
        {data.endDate ? ` – ${data.endDate}` : null}
      </p>
      {data.location ? <p>{data.location}</p> : null}
      {data.description ? <RichText doc={data.description} siteUrls={SITE_URLS} /> : null}
      {data.details ? <RichText doc={data.details} siteUrls={SITE_URLS} components={INSERTS} /> : null}
      {data.registration && 'href' in data.registration ? <a {...linkAttributes(data.registration.href, SITE_URLS)}>Skráning</a> : null}
      {data.program?.videos?.map((v) => (v.value === null ? null : <VideoLink key={v._key} video={v.value} />))}
      <p>
        <Link href="/events">Allir viðburðir</Link>
      </p>
    </article>
  );
}
