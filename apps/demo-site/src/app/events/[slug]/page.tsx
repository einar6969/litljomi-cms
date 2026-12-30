import { notFound } from 'next/navigation';
import { cms, publishedCms } from '../../../lib/cms';
import { EventDetail, type EventItem } from '../event';

// Built from the published release: no request (and so no draft mode) exists at build time.
export async function generateStaticParams() {
  const events = await publishedCms().getEntries<EventItem['data']>('event');
  return events.flatMap((e) => (e.slug === null ? [] : [{ slug: e.slug }]));
}

/**
 * What a shared link and a search result show of an event: its own title and words, and its first photo. Tags of the
 * page itself and not `generateMetadata`, which the framework asks again when it draws the error of a page that
 * failed: with storage hanging, a visitor would wait the read's timeout twice.
 */
function EventHead({ event }: { event: EventItem }) {
  const { title, location, program } = event.data;
  const description = program?.intro ?? location ?? undefined;
  const photo = program?.gallery?.find(({ value }) => value !== null)?.value;
  return (
    <>
      <title>{title ?? ''}</title>
      <meta property="og:title" content={title ?? ''} />
      <meta property="og:site_name" content="Demo" />
      {description ? <meta name="description" content={description} /> : null}
      {description ? <meta property="og:description" content={description} /> : null}
      {photo ? <meta property="og:image" content={photo.url} /> : null}
    </>
  );
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await cms().getEntry<EventItem['data']>('event', slug);
  if (event === null) notFound();
  return (
    <main>
      <EventHead event={event} />
      <EventDetail event={event} />
    </main>
  );
}
