import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entryContentHash } from '@litljomi/cms-schema';
import type { Bundle, BundleEntry, Pointer } from '@litljomi/cms-sdk';

// Writes the fixture bundle. Each contentHash is the §7.2 hash (the complete entry record minus
// contentHash), computed by entryContentHash, the helper the worker's release build uses.
// Run: pnpm --filter demo-site fixtures:gen
const dir = join(dirname(fileURLToPath(import.meta.url)), 'delivery', 'demo');
const stamp = '2026-11-02T09:00:00.000Z';
const paragraph = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

const records: Array<{ id: string; slug: string | null; sortAt: string | null; data: Record<string, unknown> }> = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'x',
    sortAt: '2026-12-01',
    data: {
      title: 'Opið hús',
      startDate: '2026-12-01',
      endDate: '2026-12-02',
      location: 'Reykjavík',
      description: paragraph('Allir velkomnir.'),
      registration: { href: 'https://example.is/skraning' },
      // Media library L3: a video whose still carries its file's caption and credit.
      program: {
        intro: null,
        highlights: null,
        videos: [
          {
            _key: 'k1',
            value: {
              provider: 'youtube',
              id: 'dQw4w9WgXcQ',
              url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              title: 'Upptaka frá opnun',
              still: {
                id: '33333333-3333-4333-8333-333333333333',
                url: 'https://media.example.test/storage/v1/object/public/media-public/demo/33333333-3333-4333-8333-333333333333/opnun.jpg',
                width: 1600,
                height: 900,
                mime: 'image/jpeg',
                alt: 'Kyrrmynd úr upptökunni',
                focal: null,
                caption: 'Gestir við opnun',
                credit: 'Anna Önnudóttir',
              },
            },
          },
        ],
      },
    },
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'jolamarkadur',
    sortAt: '2026-12-15',
    data: {
      title: 'Jólamarkaður',
      startDate: '2026-12-15',
      endDate: null,
      location: 'Hafnarfjörður',
      description: paragraph('Handverk og heitt súkkulaði.'),
      // Decision 122.4: inline code, a table and components, one of which the site has none of.
      details: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Sendu á ' }, { type: 'text', text: 'jol@example.is', marks: [{ type: 'code' }] }] },
          {
            type: 'table',
            attrs: { caption: 'Opnunartímar', headingRow: true, headingColumn: false },
            content: [
              ['Dagur', 'Tími'],
              ['Laugardagur', '12–18'],
            ].map((row) => ({ type: 'tableRow', content: row.map((text) => ({ type: 'tableCell', content: [{ type: 'text', text }] })) })),
          },
          { type: 'component', attrs: { name: 'attendance-chart', choice: 'line' } },
          { type: 'component', attrs: { name: 'not-on-this-site' } },
        ],
      },
      registration: null,
    },
  },
];

// Ordered by hand: the bundle lists them in the editors' order, which is neither by id nor by name.
const partners: typeof records = [
  { id: '55555555-5555-4555-8555-555555555555', slug: null, sortAt: null, data: { title: 'Miðbakki', website: { href: 'https://example.is/' } } },
  { id: '44444444-4444-4444-8444-444444444444', slug: null, sortAt: null, data: { title: 'Ægir', website: null } },
  { id: '66666666-6666-4666-8666-666666666666', slug: null, sortAt: null, data: { title: 'Austurvör', website: null } },
];

const toEntry = (r: (typeof records)[number], i: number): BundleEntry => {
  const record = {
    id: r.id,
    revisionId: `00000000-0000-4000-8000-00000000000${i + 1}`,
    slug: r.slug,
    title: String(r.data['title']),
    sortAt: r.sortAt,
    firstPublishedAt: stamp,
    lastPublishedAt: stamp,
    schemaVersion: 1,
    data: r.data,
  };
  const { id, revisionId, ...rest } = record;
  return { id, revisionId, contentHash: entryContentHash(record), ...rest };
};
const bundle: Bundle = { format: 1, tenant: 'demo', release: 1, generatedAt: stamp, entries: { event: records.map(toEntry), partner: partners.map((p, i) => toEntry(p, records.length + i)) } };
const pointer: Pointer = { format: 1, tenant: 'demo', release: 1, bundle: 'releases/1.json', generatedAt: stamp };

mkdirSync(join(dir, 'releases'), { recursive: true });
writeFileSync(join(dir, 'releases', '1.json'), JSON.stringify(bundle, null, 2) + '\n');
writeFileSync(join(dir, 'current.json'), JSON.stringify(pointer, null, 2) + '\n');
console.log(`wrote ${dir}`);
