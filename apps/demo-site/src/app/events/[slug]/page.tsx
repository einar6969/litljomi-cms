import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cms, publishedCms } from '../../../lib/cms';
import { EventDetail, type EventItem } from '../event';

// Built from the published release: no request (and so no draft mode) exists at build time.
export async function generateStaticParams() {
  const events = await publishedCms().getEntries<EventItem['data']>('event');
  return events.flatMap((e) => (e.slug === null ? [] : [{ slug: e.slug }]));
}

/** What a shared link and a search result show of an event: its own title and words, and its first photo. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const event = await cms().getEntry<EventItem['data']>('event', (await params).slug);
  if (event === null) return {};
  const { title, location, program } = event.data;
  const description = program?.intro ?? location ?? undefined;
  const photo = program?.gallery?.find(({ value }) => value !== null)?.value;
  return {
    title: title ?? undefined,
    description,
    openGraph: { title: title ?? undefined, description, siteName: 'Demo', images: photo ? [{ url: photo.url, width: photo.width, height: photo.height }] : undefined },
  };
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await cms().getEntry<EventItem['data']>('event', slug);
  if (event === null) notFound();
  return (
    <main>
      <EventDetail event={event} />
    </main>
  );
}
